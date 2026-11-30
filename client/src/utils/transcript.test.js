import { describe, expect, it } from 'vitest';
import { formatTranscript, mergeTranscriptEntries, summaryToMarkdown } from './transcript';

describe('transcript utilities', () => {
  it('merges snapshots and live entries into canonical server order', () => {
    const first = { id: 'room:1', sequence: 1, text: 'First' };
    const second = { id: 'room:2', sequence: 2, text: 'Second' };
    expect(mergeTranscriptEntries([second], [first, second])).toEqual([first, second]);
  });

  it('formats speaker-labelled plain text for download', () => {
    const output = formatTranscript({
      roomId: 'abc-defg-hij',
      meetingTitle: 'Design review',
      entries: [{
        id: 'room:1', sequence: 1, ts: new Date('2026-06-20T10:00:00Z').getTime(),
        speaker: { name: 'Raja' }, text: 'Ship the transcript.',
      }],
    });
    expect(output).toContain('Design review');
    expect(output).toContain('Raja: Ship the transcript.');
  });
});

describe('summaryToMarkdown', () => {
  it('renders notes as Markdown with owned action items', () => {
    const md = summaryToMarkdown({
      summary: 'Ship Friday.', keyPoints: ['QA green'], decisions: [],
      actionItems: [{ owner: 'Bob', task: 'Notes' }, { owner: null, task: 'Retro' }],
      generatedAt: 0, entryCount: 1, generatedBy: 'A',
    });
    expect(md).toContain('# Meeting notes\n\nShip Friday.');
    expect(md).toContain('## Key points\n- QA green');
    expect(md).not.toContain('Decisions');
    expect(md).toContain('- **Bob** — Notes\n- Retro');
  });
});

describe('formatTranscript with AI notes', () => {
  it('prepends the notes when provided', () => {
    const out = formatTranscript({
      entries: [], roomId: 'abc', meetingTitle: null,
      summary: { summary: 'Short.', keyPoints: [], decisions: [], actionItems: [], generatedAt: 0, entryCount: 0, generatedBy: 'A' },
    });
    expect(out).toContain('# Meeting notes\n\nShort.');
    expect(out.indexOf('Meeting notes')).toBeLessThan(out.indexOf('# Transcript'));
  });
});
