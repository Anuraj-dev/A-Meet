import { BACKGROUND_PRESETS } from '../services/background-blur';

export type BackgroundChoice =
  | { kind: 'none' }
  | { kind: 'blur'; strength: 'light' | 'strong' }
  | { kind: 'preset'; id: string }
  | { kind: 'custom'; dataUrl: string };

export const BACKGROUND_PREF_KEY = 'ameet:background';
export const LEGACY_BLUR_KEY = 'ameet:background-blur';

/** Parse a saved choice (and migrate the earlier on/off blur flag). */
export function parseBackgroundChoice(saved: string | null, legacyBlur: string | null): BackgroundChoice {
  if (saved) {
    try {
      const v = JSON.parse(saved) as Partial<BackgroundChoice> & Record<string, unknown>;
      if (v.kind === 'none') return { kind: 'none' };
      if (v.kind === 'blur' && (v.strength === 'light' || v.strength === 'strong')) return { kind: 'blur', strength: v.strength };
      if (v.kind === 'preset' && BACKGROUND_PRESETS.some((p) => p.id === v.id)) return { kind: 'preset', id: v.id as string };
      if (v.kind === 'custom' && typeof v.dataUrl === 'string' && v.dataUrl.startsWith('data:image/')) return { kind: 'custom', dataUrl: v.dataUrl };
    } catch { /* fall through */ }
    return { kind: 'none' };
  }
  return legacyBlur === 'on' ? { kind: 'blur', strength: 'strong' } : { kind: 'none' };
}

export function sameChoice(a: BackgroundChoice, b: BackgroundChoice) {
  return JSON.stringify(a) === JSON.stringify(b);
}
