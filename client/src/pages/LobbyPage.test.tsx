import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { ThemeProvider } from '@mui/material/styles';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import theme from '../theme/theme';

// Capture router navigation without a real history. useParams stays real so the
// page still reads :roomId from the route.
const navigateMock = vi.fn();
vi.mock('react-router', async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => navigateMock,
}));

// A signed-in user, so the page renders its authenticated chrome.
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { name: 'Ada Lovelace', avatar: '' } }),
}));

// Presentational-only children that pull in canvas/video/animation internals —
// stubbed so the test stays about lobby behavior, not rendering effects.
vi.mock('../components/EtherealShadow', () => ({ default: () => null }));
vi.mock('../components/VideoTile', () => ({ default: () => null }));
vi.mock('../services/sounds', () => ({ playSound: vi.fn() }));

// Knock-to-join socket: admits by default; tests can switch it to "waiting".
const knock = vi.hoisted(() => {
  const handlers: Record<string, Array<(p: unknown) => void>> = {};
  const state = { ack: { ok: true, status: 'admitted' } as unknown, pending: [] as Array<(err: unknown, r: unknown) => void> };
  const socket = {
    connected: false,
    connect: () => { socket.connected = true; },
    disconnect: () => { socket.connected = false; },
    on: (e: string, fn: (p: unknown) => void) => { (handlers[e] ||= []).push(fn); },
    off: (e: string, fn: (p: unknown) => void) => { handlers[e] = (handlers[e] || []).filter((h) => h !== fn); },
    emit: vi.fn(),
    timeout: () => ({
      emit: (_e: string, _p: unknown, cb: (err: unknown, r: unknown) => void) => {
        if (state.ack === 'defer') { state.pending.push(cb); return; }
        cb(null, state.ack);
      },
    }),
  };
  return { socket, state, fire: (e: string, p: unknown) => (handlers[e] || []).forEach((fn) => fn(p)) };
});
vi.mock('../services/socket', () => ({ default: knock.socket }));

import LobbyPage from './LobbyPage';
import { RoomMetaContext } from '../components/RoomGuard';
import type { RoomMetadataDto } from '@a-meet/contracts';

const ROOM_ID = 'abc-defg-hij';

// Minimal MediaStream stand-in (jsdom has none): tracks-in, kind-filtered out.
class FakeMediaStream {
  _tracks: MediaStreamTrack[];
  constructor(tracks: MediaStreamTrack[] = []) { this._tracks = [...tracks]; }
  addTrack(t: MediaStreamTrack) { this._tracks.push(t); }
  removeTrack(t: MediaStreamTrack) { this._tracks = this._tracks.filter((x) => x !== t); }
  getTracks() { return this._tracks; }
  getVideoTracks() { return this._tracks.filter((t) => t.kind === 'video'); }
  getAudioTracks() { return this._tracks.filter((t) => t.kind === 'audio'); }
}

function track(kind: 'audio' | 'video', deviceId: string): MediaStreamTrack {
  return { kind, enabled: true, stop: vi.fn(), getSettings: () => ({ deviceId }) } as unknown as MediaStreamTrack;
}

const getUserMedia = vi.fn();
const enumerateDevices = vi.fn();

function exactDeviceId(constraint: boolean | MediaTrackConstraints | undefined, fallback: string) {
  if (!constraint || constraint === true) return fallback;
  const deviceId = constraint.deviceId;
  return typeof deviceId === 'object' && deviceId && 'exact' in deviceId
    ? String(deviceId.exact)
    : fallback;
}

// Two cameras + two mics, the default device set used by the happy-path tests.
function mockDeviceSet() {
  enumerateDevices.mockResolvedValue([
    { kind: 'videoinput', deviceId: 'cam-1', label: 'Cam One' },
    { kind: 'videoinput', deviceId: 'cam-2', label: 'Cam Two' },
    { kind: 'audioinput', deviceId: 'mic-1', label: 'Mic One' },
    { kind: 'audioinput', deviceId: 'mic-2', label: 'Mic Two' },
  ]);
  getUserMedia.mockImplementation(async (constraints: MediaStreamConstraints) => {
    if (constraints.audio) return new FakeMediaStream([track('audio', exactDeviceId(constraints.audio, 'mic-1'))]);
    if (constraints.video) return new FakeMediaStream([track('video', exactDeviceId(constraints.video, 'cam-1'))]);
    return new FakeMediaStream([]);
  });
}

function renderLobby(meta: Partial<RoomMetadataDto> | null = null) {
  return render(
    <ThemeProvider theme={theme}>
      <RoomMetaContext.Provider value={meta ? { roomId: ROOM_ID, active: true, ...meta } as RoomMetadataDto : null}>
        <MemoryRouter initialEntries={[`/lobby/${ROOM_ID}`]}>
          <Routes>
            <Route path="/lobby/:roomId" element={<LobbyPage />} />
          </Routes>
        </MemoryRouter>
      </RoomMetaContext.Provider>
    </ThemeProvider>,
  );
}

beforeAll(() => {
  // MUI + framer-motion poke at these in jsdom; provide inert stubs.
  window.matchMedia ||= vi.fn().mockImplementation((query) => ({
    matches: false, media: query, onchange: null,
    addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
  }));
  globalThis.ResizeObserver ||= class { observe() {} unobserve() {} disconnect() {} };
  globalThis.MediaStream = FakeMediaStream as unknown as typeof MediaStream;
});

beforeEach(() => {
  // Remembered devices persist in localStorage; isolate every test.
  try { localStorage.clear(); } catch { /* jsdom */ }
  vi.clearAllMocks();
  knock.state.ack = { ok: true, status: 'admitted' };
  knock.state.pending = [];
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia, enumerateDevices },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  navigateMock.mockReset();
});

describe('LobbyPage', () => {
  it('populates the camera + microphone pickers from enumerateDevices', async () => {
    mockDeviceSet();
    renderLobby();

    // The selected device labels render once getUserMedia + enumerate resolve.
    expect(await screen.findByText('Cam One')).toBeInTheDocument();
    expect(screen.getByText('Mic One')).toBeInTheDocument();

    // Both cameras are offered in the dropdown (open it via its current value).
    fireEvent.mouseDown(screen.getByText('Cam One'));
    const cameraList = await screen.findByRole('listbox');
    expect(within(cameraList).getByRole('option', { name: /Cam One/i })).toBeInTheDocument();
    expect(within(cameraList).getByRole('option', { name: /Cam Two/i })).toBeInTheDocument();
  });

  it('reflects a changed camera selection and carries it into the join', async () => {
    mockDeviceSet();
    renderLobby();
    await screen.findByText('Cam One');

    fireEvent.mouseDown(screen.getByText('Cam One'));
    fireEvent.click(await screen.findByRole('option', { name: /Cam Two/i }));

    // Selection is reflected in the closed picker...
    expect(await screen.findByText('Cam Two')).toBeInTheDocument();

    // ...and flows into the join navigation state.
    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledTimes(1));
    expect(navigateMock).toHaveBeenCalledWith(
      `/room/${ROOM_ID}`,
      expect.objectContaining({ state: expect.objectContaining({ videoDeviceId: 'cam-2' }) }),
    );
  });

  it('starts with camera and microphone off, and joins that way', async () => {
    mockDeviceSet();
    renderLobby();
    await screen.findByText('Cam One');

    expect(screen.getByText('Camera is off')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Turn on camera' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledTimes(1));
    expect(navigateMock).toHaveBeenCalledWith(`/room/${ROOM_ID}`, {
      state: {
        fromLobby: true,
        videoDeviceId: 'cam-1',
        audioDeviceId: 'mic-1',
        startVideoOn: false,
        startAudioOn: false,
      },
    });
  });

  it('keeps camera and mic off when the user only switches devices', async () => {
    mockDeviceSet();
    renderLobby();
    await screen.findByText('Cam One');

    fireEvent.mouseDown(screen.getByText('Cam One'));
    fireEvent.click(await screen.findByRole('option', { name: /Cam Two/i }));
    expect(await screen.findByText('Cam Two')).toBeInTheDocument();

    fireEvent.mouseDown(screen.getByText('Mic One'));
    fireEvent.click(await screen.findByRole('option', { name: /Mic Two/i }));
    expect(await screen.findByText('Mic Two')).toBeInTheDocument();

    expect(screen.getByText('Camera is off')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledTimes(1));
    expect(navigateMock).toHaveBeenCalledWith(
      `/room/${ROOM_ID}`,
      expect.objectContaining({
        state: expect.objectContaining({
          videoDeviceId: 'cam-2',
          audioDeviceId: 'mic-2',
          startVideoOn: false,
          startAudioOn: false,
        }),
      }),
    );
  });

  it('carries an explicit unmute + camera-on into the room', async () => {
    mockDeviceSet();
    renderLobby();
    await screen.findByText('Cam One');

    fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    fireEvent.click(screen.getByRole('button', { name: 'Turn on camera' }));
    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledTimes(1));
    expect(navigateMock).toHaveBeenCalledWith(
      `/room/${ROOM_ID}`,
      expect.objectContaining({
        state: expect.objectContaining({ startVideoOn: true, startAudioOn: true }),
      }),
    );
  });

  it('handles a getUserMedia denial gracefully (recoverable, still joinable)', async () => {
    const denied = Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    getUserMedia.mockRejectedValue(denied);
    enumerateDevices.mockResolvedValue([]); // no labels granted without permission

    renderLobby();

    // The page doesn't crash and shows its camera-off state.
    expect(await screen.findByText('Camera is off')).toBeInTheDocument();

    // Join still works, carrying the empty/off device state through.
    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledTimes(1));
    expect(navigateMock).toHaveBeenCalledWith(`/room/${ROOM_ID}`, {
      state: {
        fromLobby: true,
        videoDeviceId: '',
        audioDeviceId: '',
        startVideoOn: false,
        startAudioOn: false,
      },
    });
  });
});

describe('LobbyPage — locked meetings', () => {
  afterEach(() => { knock.state.ack = { ok: true, status: 'admitted' }; });

  it('asks to join, waits, and enters once admitted', async () => {
    mockDeviceSet();
    knock.state.ack = { ok: true, status: 'waiting', requestId: 'req-1' };
    renderLobby();
    await screen.findByText('Cam One');

    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    expect(await screen.findByText(/asking to be let in/i)).toBeInTheDocument();
    expect(navigateMock).not.toHaveBeenCalled();

    knock.fire('knock-result', { admitted: true, roomId: ROOM_ID, requestId: 'req-1' });
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(`/room/${ROOM_ID}`, expect.anything()));
  });

  it('tells the user when they were not let in', async () => {
    mockDeviceSet();
    knock.state.ack = { ok: true, status: 'waiting', requestId: 'req-1' };
    renderLobby();
    await screen.findByText('Cam One');

    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    await screen.findByText(/asking to be let in/i);
    knock.fire('knock-result', { admitted: false, roomId: ROOM_ID, requestId: 'req-1' });

    expect(await screen.findByText(/denied your request/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /ask again/i })).toBeInTheDocument();
  });
});

describe('LobbyPage — leaving while asking to join', () => {
  it('does not enter the room when a late admission arrives after Leave', async () => {
    mockDeviceSet();
    knock.state.ack = 'defer';
    knock.state.pending = [];
    renderLobby();
    await screen.findByText('Cam One');

    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Leave$/i }));
    act(() => knock.state.pending[0](null, { ok: true, status: 'admitted' }));

    expect(navigateMock).toHaveBeenCalledWith('/');
    expect(navigateMock).not.toHaveBeenCalledWith(`/room/${ROOM_ID}`, expect.anything());
  });

  it('withdraws a waiting request from the host\'s list on Leave', async () => {
    mockDeviceSet();
    knock.state.ack = { ok: true, status: 'waiting', requestId: 'req-1' };
    renderLobby();
    await screen.findByText('Cam One');

    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    await screen.findByText(/asking to be let in/i);
    fireEvent.click(screen.getByRole('button', { name: /^Leave$/i }));

    expect(knock.socket.emit).toHaveBeenCalledWith('knock-cancel', { requestId: 'req-1' });
    knock.fire('knock-result', { admitted: true, roomId: ROOM_ID, requestId: 'req-1' });
    expect(navigateMock).not.toHaveBeenCalledWith(`/room/${ROOM_ID}`, expect.anything());
  });
});

describe('LobbyPage — who is here', () => {
  it('says who is already in the call', async () => {
    mockDeviceSet();
    renderLobby({ presentCount: 2, present: [{ name: 'Ada', avatar: '' }, { name: 'Bob', avatar: '' }] });
    expect(await screen.findByText('Ada and Bob are in this call')).toBeInTheDocument();
  });

  it('says when nobody is there yet', async () => {
    mockDeviceSet();
    renderLobby({ presentCount: 0, present: [] });
    expect(await screen.findByText('No one else is here yet')).toBeInTheDocument();
  });
});

describe('LobbyPage — remembered devices', () => {
  afterEach(() => { try { localStorage.removeItem('ameet:devices'); } catch { /* jsdom */ } });

  it('picks the camera and microphone you chose last time', async () => {
    localStorage.setItem('ameet:devices', JSON.stringify({ videoId: 'cam-2', audioId: 'mic-2' }));
    mockDeviceSet();
    renderLobby();
    expect(await screen.findByText('Cam Two')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Join now/i }));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith(
      `/room/${ROOM_ID}`,
      expect.objectContaining({ state: expect.objectContaining({ videoDeviceId: 'cam-2', audioDeviceId: 'mic-2' }) }),
    ));
  });

  it('remembers a device you pick', async () => {
    mockDeviceSet();
    renderLobby();
    await screen.findByText('Cam One');
    fireEvent.mouseDown(screen.getByText('Cam One'));
    fireEvent.click(await screen.findByRole('option', { name: /Cam Two/i }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem('ameet:devices') ?? '{}').videoId).toBe('cam-2'));
  });

  it('falls back to the default when the saved device is gone', async () => {
    localStorage.setItem('ameet:devices', JSON.stringify({ videoId: 'unplugged-cam' }));
    mockDeviceSet();
    const real = getUserMedia.getMockImplementation()!;
    getUserMedia.mockImplementation(async (c: MediaStreamConstraints) => {
      if (exactDeviceId(c.video, '') === 'unplugged-cam') throw Object.assign(new Error('gone'), { name: 'OverconstrainedError' });
      return real(c);
    });
    renderLobby();
    expect(await screen.findByText('Cam One')).toBeInTheDocument();
  });
});

