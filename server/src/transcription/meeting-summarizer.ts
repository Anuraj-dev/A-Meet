// AI meeting notes from the shared transcript: a short summary, key points,
// decisions and action items (with owners when the transcript names one).
// Uses the Groq account already configured for transcription.

interface SummaryEntry { speaker?: { name?: string }; text: string; ts: number }
export interface ParsedSummary {
  summary: string;
  keyPoints: string[];
  decisions: string[];
  actionItems: Array<{ owner: string | null; task: string }>;
}
interface ChatClient {
  chat: { completions: { create: (req: Record<string, unknown>) => Promise<{ choices?: Array<{ message?: { content?: string | null } }> }> } };
}

const MAX_TRANSCRIPT_CHARS = 60_000;
const MAX_ITEMS = 15;
const MAX_ITEM_CHARS = 400;

const SYSTEM_PROMPT = `You write concise, accurate meeting notes from a speaker-attributed transcript.
Respond with ONLY a JSON object of this shape:
{"summary": string (2-5 sentences), "keyPoints": string[], "decisions": string[], "actionItems": [{"owner": string | null, "task": string}]}
Rules: use only what the transcript says; never invent names, dates or numbers; owner is the person
who committed to the task, or null if unclear; keep each item under 25 words; empty arrays are fine.`;

function hhmm(ts: number) {
  const d = new Date(ts);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

export function buildSummaryPrompt(entries: SummaryEntry[], title: string | null): string {
  const lines = entries.map((e) => `[${hhmm(e.ts)}] ${e.speaker?.name || 'Participant'}: ${e.text}`);
  // Keep the most recent lines that fit; the tail is where conclusions land.
  const kept: string[] = [];
  let size = 0;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (size + lines[i].length + 1 > MAX_TRANSCRIPT_CHARS) break;
    kept.unshift(lines[i]);
    size += lines[i].length + 1;
  }
  const truncated = kept.length < lines.length;
  return [
    title ? `Meeting title: ${title}` : 'Meeting title: (untitled)',
    truncated ? '(The earlier part of the meeting was omitted for length.)' : '',
    'Transcript:',
    kept.join('\n'),
  ].filter(Boolean).join('\n');
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, MAX_ITEM_CHARS) : '');
const strList = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean).slice(0, MAX_ITEMS) : []);

export function parseSummary(raw: string): ParsedSummary | null {
  const cleaned = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  if (!cleaned) return null;
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      const obj = JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
      const actionItems = Array.isArray(obj.actionItems)
        ? obj.actionItems
          .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === 'object')
          .map((a) => ({ owner: str(a.owner) || null, task: str(a.task) }))
          .filter((a) => a.task)
          .slice(0, MAX_ITEMS)
        : [];
      return {
        summary: str(obj.summary).slice(0, 2000) || '',
        keyPoints: strList(obj.keyPoints),
        decisions: strList(obj.decisions),
        actionItems,
      };
    } catch { /* fall through to plain text */ }
  }
  return { summary: cleaned.slice(0, 2000), keyPoints: [], decisions: [], actionItems: [] };
}

export async function summarizeMeeting(
  { entries, title }: { entries: SummaryEntry[]; title: string | null },
  { client, model }: { client: ChatClient; model: string },
): Promise<ParsedSummary> {
  const res = await client.chat.completions.create({
    model,
    temperature: 0.2,
    max_tokens: 1200,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildSummaryPrompt(entries, title) },
    ],
  });
  const parsed = parseSummary(res.choices?.[0]?.message?.content ?? '');
  if (!parsed || (!parsed.summary && !parsed.keyPoints.length && !parsed.actionItems.length)) {
    throw new Error('The model returned an empty summary');
  }
  return parsed;
}
