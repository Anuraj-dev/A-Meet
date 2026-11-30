import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/models/Room.js', () => ({ Room: { findOne: vi.fn() } }));
vi.mock('../src/rooms/room-admin.js', () => ({ isRoomAdmin: vi.fn() }));
vi.mock('../src/config/logger.js', () => ({ logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() } }));
vi.mock('../src/socket/transcript-manager.js', () => ({ getTranscriptSnapshot: vi.fn() }));
vi.mock('../src/transcription/meeting-summarizer.js', () => ({ summarizeMeeting: vi.fn() }));

import { clearSummary, emitSummarySnapshot, registerSummaryHandlers, setSummaryClientForTests } from '../src/socket/summary-handlers.js';
import { addUser, removeUser } from '../src/socket/room-manager.js';
import { Room } from '../src/models/Room.js';
import { isRoomAdmin } from '../src/rooms/room-admin.js';
import { getTranscriptSnapshot } from '../src/socket/transcript-manager.js';
import { summarizeMeeting } from '../src/transcription/meeting-summarizer.js';

const ROOM = 'sum-room';
const host = { id: 'u-host', name: 'Hana' };
const guest = { id: 'u-guest', name: 'Gil' };
const entry = (text) => ({ id: text, speaker: { name: 'Hana' }, text, ts: 0 });
const notes = { summary: 'We met.', keyPoints: [], decisions: [], actionItems: [] };

function makeIo() {
  const emits = [];
  return { emits, to: (target) => ({ emit: (event, payload) => emits.push({ target, event, payload }) }) };
}
function makeSocket(user, id) {
  const handlers = {};
  return { id, user, handlers, on: (e, cb) => { handlers[e] = cb; }, emit: vi.fn() };
}
const call = (sock) => new Promise((resolve) => sock.handlers['transcript-summarize']({}, resolve));

let io; let hostSock; let guestSock;
beforeEach(() => {
  vi.clearAllMocks();
  setSummaryClientForTests({ chat: { completions: { create: vi.fn() } } });
  vi.mocked(Room.findOne).mockReturnValue({ select: () => ({ lean: async () => ({ title: 'Weekly' }) }) });
  vi.mocked(isRoomAdmin).mockImplementation((_r, uid) => uid === 'u-host');
  vi.mocked(getTranscriptSnapshot).mockReturnValue({ entries: [entry('a'), entry('b')], revision: 2 });
  vi.mocked(summarizeMeeting).mockResolvedValue(notes);
  io = makeIo();
  hostSock = makeSocket(host, 's-host');
  guestSock = makeSocket(guest, 's-guest');
  registerSummaryHandlers(io, hostSock);
  registerSummaryHandlers(io, guestSock);
  addUser(ROOM, 's-host', host);
  addUser(ROOM, 's-guest', guest);
});
afterEach(() => { removeUser('s-host'); removeUser('s-guest'); clearSummary(ROOM); });

describe('transcript-summarize', () => {
  it('the admin generates notes; the whole room receives them', async () => {
    const ack = await call(hostSock);
    expect(ack.ok).toBe(true);
    expect(ack.summary).toMatchObject({ summary: 'We met.', entryCount: 2, transcriptRevision: 2, generatedBy: 'Hana' });
    expect(summarizeMeeting).toHaveBeenCalledWith({ entries: [entry('a'), entry('b')], title: 'Weekly' }, expect.anything());
    expect(io.emits).toContainEqual({
      target: ROOM, event: 'transcript-summary', payload: expect.objectContaining({ summary: 'We met.', transcriptRevision: 2 }),
    });
  });

  it('non-admins cannot spend the model budget', async () => {
    expect((await call(guestSock)).error).toMatch(/admin/i);
    expect(summarizeMeeting).not.toHaveBeenCalled();
  });

  it('needs a transcript first', async () => {
    vi.mocked(getTranscriptSnapshot).mockReturnValue({ entries: [] });
    expect((await call(hostSock)).error).toMatch(/transcript/i);
  });

  it('reuses the cached notes while the transcript has not grown', async () => {
    await call(hostSock);
    await call(hostSock);
    expect(summarizeMeeting).toHaveBeenCalledTimes(1);
    vi.mocked(getTranscriptSnapshot).mockReturnValue({ entries: [entry('a'), entry('b'), entry('c')], revision: 3 });
    await call(hostSock);
    expect(summarizeMeeting).toHaveBeenCalledTimes(2);
  });

  it('regenerates after a correction even though the entry count is unchanged', async () => {
    await call(hostSock);
    vi.mocked(getTranscriptSnapshot).mockReturnValue({ entries: [entry('a'), entry('B (corrected)')], revision: 3 });
    const ack = await call(hostSock);
    expect(summarizeMeeting).toHaveBeenCalledTimes(2);
    expect(ack.summary).toMatchObject({ entryCount: 2, transcriptRevision: 3 });
  });

  it('regenerates when new speech arrives at the rolling cap (count stays flat)', async () => {
    await call(hostSock);
    vi.mocked(getTranscriptSnapshot).mockReturnValue({ entries: [entry('b'), entry('c')], revision: 4 });
    await call(hostSock);
    expect(summarizeMeeting).toHaveBeenCalledTimes(2);
  });

  it('does not hand back an in-flight generation for an older revision', async () => {
    let releaseOld;
    vi.mocked(summarizeMeeting)
      .mockReturnValueOnce(new Promise((r) => { releaseOld = () => r({ ...notes, summary: 'old' }); }))
      .mockResolvedValueOnce({ ...notes, summary: 'new' });
    const first = call(hostSock);
    await vi.waitFor(() => expect(summarizeMeeting).toHaveBeenCalledTimes(1));
    vi.mocked(getTranscriptSnapshot).mockReturnValue({ entries: [entry('a'), entry('b2')], revision: 3 });
    const second = await call(hostSock);
    expect(second.summary).toMatchObject({ summary: 'new', transcriptRevision: 3 });
    releaseOld();
    await first;
    // The stale result must not replace the newer cached notes.
    emitSummarySnapshot(guestSock, ROOM);
    expect(guestSock.emit).toHaveBeenLastCalledWith('transcript-summary', expect.objectContaining({ summary: 'new' }));
  });

  it('concurrent requests share one model call', async () => {
    let release;
    vi.mocked(summarizeMeeting).mockReturnValue(new Promise((r) => { release = () => r(notes); }));
    const a = call(hostSock); const b = call(hostSock);
    await vi.waitFor(() => expect(summarizeMeeting).toHaveBeenCalledTimes(1));
    release();
    expect((await a).ok && (await b).ok).toBe(true);
    expect(summarizeMeeting).toHaveBeenCalledTimes(1);
  });

  it('reports a model failure without crashing', async () => {
    vi.mocked(summarizeMeeting).mockRejectedValue(new Error('boom'));
    expect((await call(hostSock)).error).toMatch(/couldn't generate/i);
  });

  it('reports when no AI provider is configured', async () => {
    setSummaryClientForTests(null);
    expect((await call(hostSock)).error).toMatch(/not configured/i);
  });

  it('joiners receive the latest notes', async () => {
    await call(hostSock);
    emitSummarySnapshot(guestSock, ROOM);
    expect(guestSock.emit).toHaveBeenCalledWith('transcript-summary', expect.objectContaining({ summary: 'We met.' }));
  });
});
