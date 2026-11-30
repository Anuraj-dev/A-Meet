import { describe, expect, it, vi } from 'vitest';
import { buildSummaryPrompt, parseSummary, summarizeMeeting } from '../src/transcription/meeting-summarizer.js';

const entries = [
  { speaker: { name: 'Ada' }, text: 'Let us ship on Friday.', ts: Date.UTC(2026, 0, 1, 10, 0) },
  { speaker: { name: 'Bob' }, text: 'I will write the release notes.', ts: Date.UTC(2026, 0, 1, 10, 1) },
];

describe('buildSummaryPrompt', () => {
  it('lists speaker-attributed lines and the meeting title', () => {
    const prompt = buildSummaryPrompt(entries, 'Release sync');
    expect(prompt).toContain('Release sync');
    expect(prompt).toContain('Ada: Let us ship on Friday.');
    expect(prompt).toContain('Bob: I will write the release notes.');
  });

  it('keeps the most recent part of very long transcripts within the budget', () => {
    const long = Array.from({ length: 5000 }, (_, i) => ({ speaker: { name: 'S' }, text: `line ${i} ${'x'.repeat(40)}`, ts: 0 }));
    const prompt = buildSummaryPrompt(long, null);
    expect(prompt.length).toBeLessThan(70_000);
    expect(prompt).toContain('line 4999');
    expect(prompt).not.toContain('line 0 ');
    expect(prompt).toMatch(/earlier part of the meeting was omitted/i);
  });
});

describe('parseSummary', () => {
  it('parses a well-formed JSON reply', () => {
    const out = parseSummary(JSON.stringify({
      summary: 'Shipping Friday.', keyPoints: ['Friday release'], decisions: ['Ship Friday'],
      actionItems: [{ owner: 'Bob', task: 'Write release notes' }],
    }));
    expect(out).toEqual({
      summary: 'Shipping Friday.', keyPoints: ['Friday release'], decisions: ['Ship Friday'],
      actionItems: [{ owner: 'Bob', task: 'Write release notes' }],
    });
  });

  it('tolerates think tags, code fences and missing/odd fields', () => {
    const raw = '<think>hmm</think>```json\n{"summary":"Ok","actionItems":[{"task":"Do it"},{"owner":"","task":"  "}, 5],"keyPoints":"nope"}\n```';
    expect(parseSummary(raw)).toEqual({
      summary: 'Ok', keyPoints: [], decisions: [], actionItems: [{ owner: null, task: 'Do it' }],
    });
  });

  it('falls back to plain text when the model ignored JSON mode', () => {
    expect(parseSummary('We agreed to ship.').summary).toBe('We agreed to ship.');
  });

  it('returns null for an empty reply', () => {
    expect(parseSummary('   ')).toBeNull();
  });
});

describe('summarizeMeeting', () => {
  it('asks the model for JSON and returns the parsed notes', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: '{"summary":"S","keyPoints":[],"decisions":[],"actionItems":[]}' } }] }));
    const client = { chat: { completions: { create } } };
    const out = await summarizeMeeting({ entries, title: 'T' }, { client, model: 'm' });
    expect(out.summary).toBe('S');
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ model: 'm', response_format: { type: 'json_object' } }));
  });

  it('throws when the model returns nothing usable', async () => {
    const client = { chat: { completions: { create: async () => ({ choices: [{ message: { content: '' } }] }) } } };
    await expect(summarizeMeeting({ entries, title: null }, { client, model: 'm' })).rejects.toThrow(/empty/i);
  });
});
