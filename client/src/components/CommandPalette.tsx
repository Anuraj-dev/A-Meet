import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Box, Dialog, InputBase, Typography } from '@mui/material';
import { Search as SearchIcon } from '@mui/icons-material';
import { filterCommands } from '../utils/command-filter';

export interface PaletteCommand {
  id: string;
  label: string;
  keywords?: string[];
  shortcut?: string;
  icon?: ReactNode;
  run: () => void;
}

interface Props { open: boolean; commands: PaletteCommand[]; onClose: () => void }

/** Ctrl/Cmd+K: type to find and run any in-call action. */
export default function CommandPalette({ open, commands, onClose }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      slotProps={{ paper: { sx: { alignSelf: 'flex-start', mt: '12vh', overflow: 'hidden' } } }}
    >
      {open && <PaletteBody commands={commands} onClose={onClose} />}
    </Dialog>
  );
}

function PaletteBody({ commands, onClose }: { commands: PaletteCommand[]; onClose: () => void }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const results = filterCommands(commands, query);
  const selected = Math.min(active, Math.max(0, results.length - 1));

  const run = (c: PaletteCommand | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  // Keyboard moves keep the chosen option visible, so Enter never runs a
  // command scrolled out of sight.
  const moveTo = (index: number) => {
    setActive(index);
    const c = results[index];
    if (c) document.getElementById(`cmd-${c.id}`)?.scrollIntoView?.({ block: 'nearest' });
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveTo((selected + 1) % Math.max(1, results.length)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveTo((selected - 1 + results.length) % Math.max(1, results.length)); }
    else if (e.key === 'Enter') { e.preventDefault(); run(results[selected]); }
  };

  return (
    <>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2.5, py: 1.75, borderBottom: '1px solid', borderColor: 'divider' }}>
        <SearchIcon sx={{ color: 'text.secondary' }} />
        <InputBase
          autoFocus
          fullWidth
          placeholder="Type a command — mute, whiteboard, blur, record…"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
          inputProps={{
            role: 'combobox', 'aria-label': 'Search actions', 'aria-expanded': true,
            'aria-controls': 'palette-results', 'aria-activedescendant': results[selected] ? `cmd-${results[selected].id}` : undefined,
          }}
          sx={{ fontSize: 17 }}
        />
      </Box>
      <Box component="ul" id="palette-results" role="listbox" aria-label="Actions" sx={{ listStyle: 'none', m: 0, p: 1, maxHeight: '50vh', overflowY: 'auto' }}>
        {results.length === 0 && (
          <Typography component="li" sx={{ px: 2, py: 3, color: 'text.secondary', textAlign: 'center' }}>No matching actions</Typography>
        )}
        {results.map((c, i) => (
          <Box
            component="li"
            key={c.id}
            id={`cmd-${c.id}`}
            role="option"
            aria-selected={i === selected}
            onMouseEnter={() => setActive(i)}
            onClick={() => run(c)}
            sx={{
              display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, py: 1.1, borderRadius: '10px', cursor: 'pointer',
              bgcolor: i === selected ? 'rgba(232,98,61,0.14)' : 'transparent',
              color: 'text.primary',
            }}
          >
            <Box sx={{ width: 22, display: 'flex', justifyContent: 'center', color: i === selected ? 'primary.main' : 'text.secondary' }}>{c.icon}</Box>
            <Typography sx={{ flex: 1, fontWeight: 600, fontSize: 14.5 }}>{c.label}</Typography>
            {c.shortcut && (
              <Box component="kbd" sx={{ fontFamily: 'monospace', fontSize: 11.5, px: 0.75, py: 0.2, borderRadius: 1, border: '1px solid', borderColor: 'divider', color: 'text.secondary' }}>
                {c.shortcut}
              </Box>
            )}
          </Box>
        ))}
      </Box>
    </>
  );
}
