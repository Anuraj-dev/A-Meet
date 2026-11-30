import { describe, expect, it } from 'vitest';
import { filterCommands } from './command-filter';

const cmds = [
  { id: 'mic', label: 'Turn on microphone', keywords: ['unmute', 'audio'] },
  { id: 'wb', label: 'Start a whiteboard', keywords: ['draw'] },
  { id: 'bg', label: 'Backgrounds and effects', keywords: ['blur', 'virtual background'] },
  { id: 'chat', label: 'Show chat', keywords: ['messages'] },
];

describe('filterCommands', () => {
  it('returns everything for an empty query', () => {
    expect(filterCommands(cmds, '  ').map((c) => c.id)).toEqual(['mic', 'wb', 'bg', 'chat']);
  });
  it('matches every word against label or keywords, case-insensitively', () => {
    expect(filterCommands(cmds, 'BLUR').map((c) => c.id)).toEqual(['bg']);
    expect(filterCommands(cmds, 'start white').map((c) => c.id)).toEqual(['wb']);
    expect(filterCommands(cmds, 'nothing here')).toEqual([]);
  });
  it('ranks label-prefix matches first', () => {
    const list = [...cmds, { id: 'x', label: 'Draw on screen', keywords: [] }];
    expect(filterCommands(list, 'draw').map((c) => c.id)).toEqual(['x', 'wb']);
  });
});
