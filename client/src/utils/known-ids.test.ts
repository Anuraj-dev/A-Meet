import { describe, expect, it } from 'vitest';
import { KnownIds } from './known-ids';

describe('KnownIds', () => {
  it('reports an id as new only the first time it is seen', () => {
    const known = new KnownIds();
    expect(known.noteNew('q1')).toBe(true);
    expect(known.noteNew('q1')).toBe(false);
  });

  it('treats snapshot ids as already seen', () => {
    const known = new KnownIds();
    known.reset(['q1', 'q2']);
    expect(known.noteNew('q1')).toBe(false);
    expect(known.noteNew('q3')).toBe(true);
  });

  it('stays bounded when items are repeatedly created and deleted', () => {
    const known = new KnownIds();
    for (let i = 0; i < 1000; i += 1) {
      known.noteNew(`q${i}`);
      known.forget(`q${i}`);
    }
    expect(known.size).toBe(0);
  });

  it('rebuilds from an authoritative snapshot, dropping ids the server no longer has', () => {
    const known = new KnownIds();
    known.noteNew('gone');
    known.noteNew('kept');
    known.reset(['kept']);
    expect(known.size).toBe(1);
    expect(known.noteNew('kept')).toBe(false);
  });
});
