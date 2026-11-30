import { useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import {
  Badge, Box, Divider, IconButton, ListItemIcon, ListItemText,
  Menu, MenuItem, Popover as MuiPopover, Slider, Stack, Tooltip, Typography,
  useMediaQuery,
} from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import {
  CallEnd as CallEndIcon,
  Chat as ChatIcon,
  ChatOutlined as ChatOutlineIcon,
  Description as TranscriptIcon,
  DescriptionOutlined as TranscriptOffIcon,
  AutoAwesomeMosaic as AutoLayoutIcon,
  Check as CheckIcon,
  Interests as ActivitiesIcon,
  EmojiEmotions as EmojiEmotionsIcon,
  GridView as TiledIcon,
  KeyboardArrowDown as KeyboardArrowDownIcon,
  KeyboardArrowUp as KeyboardArrowUpIcon,
  Mic as MicIcon,
  MicOff as MicOffIcon,
  MoreVert as MoreVertIcon,
  PanTool as PanToolIcon,
  PeopleAlt as PeopleAltIcon,
  PresentToAll as PresentIcon,
  CancelPresentation as StopPresentIcon,
  Crop75 as SpotlightLayoutIcon,
  Tune as TuneIcon,
  Videocam as VideocamIcon,
  VideocamOff as VideocamOffIcon,
  ViewSidebar as SidebarLayoutIcon,
  ViewModule as LayoutIcon,
  VolumeUp as VolumeUpIcon,
} from '@mui/icons-material';

const LAYOUTS = [
  { key: 'auto', label: 'Auto', Icon: AutoLayoutIcon },
  { key: 'tiled', label: 'Tiled', Icon: TiledIcon },
  { key: 'spotlight', label: 'Spotlight', Icon: SpotlightLayoutIcon },
  { key: 'sidebar', label: 'Sidebar', Icon: SidebarLayoutIcon },
] as const;

type LayoutMode = 'auto' | 'tiled' | 'spotlight' | 'sidebar';
type CircleVariant = 'idle' | 'danger' | 'active' | 'warning';
interface CircleButtonProps {
  title: string;
  onClick?: MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  variant?: CircleVariant;
  badge?: number;
  // Accessibility (see docs/conventions.md → Accessibility):
  //  • `pressed` marks a toggle control and exposes aria-pressed = "is the
  //    feature currently engaged" (mic live, camera live, hand raised, panel
  //    open, presenting). The tooltip/label still describes the *action*.
  //  • `hasPopup` + `expanded` mark a control that opens a menu/popover so
  //    assistive tech announces "has menu, collapsed/expanded".
  pressed?: boolean;
  hasPopup?: 'menu' | 'dialog';
  expanded?: boolean;
  children: ReactNode;
}

export interface ControlBarProps {
  localAudioOn: boolean; hasMic: boolean; onToggleAudio: () => void;
  forcedMuteCount?: number;
  localVideoOn: boolean; onToggleVideo: () => void;
  isScreenSharing: boolean; onToggleShare: () => void;
  handRaised: boolean; onToggleHand: () => void;
  onReact: (anchor: HTMLElement | null) => void;
  showChat: boolean; unreadCount: number; onToggleChat: () => void;
  transcriptActive: boolean; transcriptAvailable: boolean; showTranscript: boolean; transcriptDisabled: boolean; onToggleTranscript: () => void;
  showPeople: boolean; peopleCount?: number; onTogglePeople: () => void;
  layoutMode?: LayoutMode; onLayoutChange: (mode: LayoutMode) => void;
  onLeave: () => void;
  micGain?: number; onMicGainChange: (value: number) => void;
  outputVolume?: number; onOutputVolumeChange: (value: number) => void;
  showPinToggle?: boolean; pinned?: boolean; onTogglePin?: () => void;
  /** Feature entries injected by the room (activities, tools) into the More menu. */
  moreItems?: MoreMenuItem[];
  showActivities?: boolean; activitiesBadge?: number; onToggleActivities?: () => void;
  /** Host controls: when set, the control is disabled and shows this reason. */
  shareDisabledReason?: string; reactDisabledReason?: string;
}

export interface MoreMenuItem {
  key: string;
  label: string;
  secondary?: string;
  icon: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Keep the menu open after clicking (for in-place toggles). */
  keepOpen?: boolean;
}

// One round control button. `variant` drives the Meet-style color states.
function CircleButton({ title, onClick, disabled = false, variant = 'idle', badge = 0, pressed, hasPopup, expanded, children }: CircleButtonProps) {
  const lift = { '&:hover': { transform: 'translateY(-1px)' }, '&:active': { transform: 'translateY(0) scale(0.96)' } };
  const styles = {
    idle: {
      background: 'linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0.05))',
      color: 'text.primary',
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
      '&:hover': { background: 'linear-gradient(180deg, rgba(255,255,255,0.16), rgba(255,255,255,0.08))', transform: 'translateY(-1px)' },
    },
    danger: {
      background: 'linear-gradient(180deg, #f05a4f, #d9443a)', color: '#fff',
      boxShadow: '0 6px 16px rgba(217,68,58,0.35), inset 0 1px 0 rgba(255,255,255,0.2)',
      ...lift,
    },
    active: {
      background: 'linear-gradient(180deg, #f07a55, #e2552f)', color: '#fff',
      boxShadow: '0 6px 18px rgba(232,98,61,0.40), inset 0 1px 0 rgba(255,255,255,0.22)',
      ...lift,
    },
    warning: {
      background: 'linear-gradient(180deg, #f8c35e, #f0a52f)', color: 'warning.contrastText',
      boxShadow: '0 6px 16px rgba(245,181,66,0.35), inset 0 1px 0 rgba(255,255,255,0.3)',
      ...lift,
    },
  }[variant];

  const btn = (
    <IconButton
      // Explicit accessible name so the control isn't reliant on the Tooltip
      // alone. A disabled control is wrapped in a focusable <span> that carries
      // the Tooltip's label instead (the button is inert), so we skip it there
      // to avoid labelling the same control twice.
      aria-label={disabled ? undefined : title}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      aria-haspopup={hasPopup}
      aria-expanded={hasPopup ? Boolean(expanded) : undefined}
      sx={{
        width: { xs: 44, sm: 50 },
        height: { xs: 44, sm: 50 },
        transition: 'transform 0.16s ease, box-shadow 0.2s ease, background 0.2s ease',
        '&.Mui-disabled': { background: 'rgba(255,255,255,0.05)', color: 'text.disabled', opacity: 0.55, boxShadow: 'none' },
        '& svg': { fontSize: { xs: 21, sm: 23 } },
        ...styles,
      }}
    >
      <Badge badgeContent={badge} color="error" max={9} overlap="circular">
        {children}
      </Badge>
    </IconButton>
  );

  // Tooltip needs a focusable wrapper around a disabled button.
  return (
    <Tooltip title={title}>{disabled ? <span style={{ display: 'inline-flex' }}>{btn}</span> : btn}</Tooltip>
  );
}

// Compact square action in the phone More menu (three per row).
function PhoneTile({ label, icon, onClick, disabled = false }: { label: string; icon: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <MenuItem
      data-tile="true"
      disabled={disabled}
      onClick={onClick}
      sx={{
        width: 'calc(33.333% - 8px)', m: '4px', flexDirection: 'column', gap: 0.5, py: 1.25,
        borderRadius: '14px', bgcolor: 'rgba(255,255,255,0.05)', fontSize: 12, fontWeight: 600,
        '& svg': { fontSize: 22 },
      }}
    >
      {icon}
      {label}
    </MenuItem>
  );
}

// Thin divider between control groups (desktop only).
function GroupSep() {
  return <Box aria-hidden sx={{ display: { xs: 'none', md: 'block' }, width: '1px', height: 28, mx: 0.5, bgcolor: 'rgba(255,255,255,0.10)' }} />;
}

export default function ControlBar({
  localAudioOn, hasMic, onToggleAudio,
  forcedMuteCount = 0,
  localVideoOn, onToggleVideo,
  isScreenSharing, onToggleShare,
  handRaised, onToggleHand,
  onReact,
  showChat, unreadCount, onToggleChat,
  transcriptActive, transcriptAvailable, showTranscript, transcriptDisabled, onToggleTranscript,
  showPeople, peopleCount = 0, onTogglePeople,
  layoutMode = 'auto', onLayoutChange,
  onLeave,
  micGain = 1, onMicGainChange,
  outputVolume = 1, onOutputVolumeChange,
  showPinToggle = false, pinned = false, onTogglePin,
  moreItems = [],
  showActivities = false, activitiesBadge = 0, onToggleActivities,
  shareDisabledReason, reactDisabledReason,
}: ControlBarProps) {
  const isMobile = useMediaQuery((t) => t.breakpoints.down('sm'));
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [audioAnchor, setAudioAnchor] = useState<HTMLElement | null>(null);
  const [layoutAnchor, setLayoutAnchor] = useState<HTMLElement | null>(null);
  const moreRef = useRef<HTMLButtonElement | null>(null);
  const audioRef = useRef<HTMLButtonElement | null>(null);
  const layoutRef = useRef<HTMLButtonElement | null>(null);
  const closeMore = () => setMoreAnchor(null);

  // Polite screen-reader announcements for the local user's own control-state
  // changes. A keyboard/SR user toggling a control hears the aria-pressed flip,
  // but state can also change *without* the button focused (e.g. the host mutes
  // you, or a hotkey toggles the camera) — this live region narrates those.
  // Implemented with the derived-state-during-render pattern (compare against
  // the previous render's values and update state during render) rather than an
  // effect, per react-hooks/set-state-in-effect.
  const [announcement, setAnnouncement] = useState('');
  const [prevState, setPrevState] = useState({ localAudioOn, localVideoOn, handRaised, isScreenSharing, forcedMuteCount });
  if (
    prevState.localAudioOn !== localAudioOn ||
    prevState.localVideoOn !== localVideoOn ||
    prevState.handRaised !== handRaised ||
    prevState.isScreenSharing !== isScreenSharing ||
    prevState.forcedMuteCount !== forcedMuteCount
  ) {
    const messages: string[] = [];
    const wasForcedMute = forcedMuteCount !== prevState.forcedMuteCount && prevState.localAudioOn && !localAudioOn;
    if (hasMic && localAudioOn !== prevState.localAudioOn && !wasForcedMute) messages.push(localAudioOn ? 'Microphone on' : 'Microphone muted');
    if (localVideoOn !== prevState.localVideoOn) messages.push(localVideoOn ? 'Camera on' : 'Camera off');
    if (handRaised !== prevState.handRaised) messages.push(handRaised ? 'Hand raised' : 'Hand lowered');
    if (isScreenSharing !== prevState.isScreenSharing) messages.push(isScreenSharing ? 'Presenting your screen' : 'Stopped presenting');
    setPrevState({ localAudioOn, localVideoOn, handRaised, isScreenSharing, forcedMuteCount });
    if (messages.length) setAnnouncement(messages.join('. '));
  }

  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: { xs: 0.75, sm: 1.25 },
        px: { xs: 1, sm: 2 },
        py: { xs: 1, sm: 1.25 },
        borderRadius: 999,
        background: 'linear-gradient(180deg, rgba(34,25,20,0.78), rgba(18,13,10,0.82))',
        backdropFilter: 'blur(18px) saturate(1.2)',
        WebkitBackdropFilter: 'blur(18px) saturate(1.2)',
        boxShadow: '0 18px 50px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.07)',
        border: '1px solid rgba(255,255,255,0.08)',
        maxWidth: '100%',
      }}
    >
      {/* Off-screen polite live region — narrates local control-state changes. */}
      <Box component="span" role="status" aria-live="polite" sx={visuallyHidden}>
        {announcement}
      </Box>

      <CircleButton
        title={!hasMic ? 'No microphone' : localAudioOn ? 'Turn off microphone' : 'Turn on microphone'}
        onClick={onToggleAudio}
        disabled={!hasMic}
        variant={localAudioOn ? 'idle' : 'danger'}
        pressed={localAudioOn}
      >
        {localAudioOn ? <MicIcon /> : <MicOffIcon />}
      </CircleButton>

      {!isMobile && (
        <CircleButton
          title={transcriptDisabled ? 'The meeting admin starts the shared transcript' : transcriptAvailable ? (showTranscript ? 'Hide transcript' : 'Show transcript') : 'Start shared transcript'}
          onClick={onToggleTranscript}
          disabled={transcriptDisabled}
          variant={transcriptActive ? 'active' : 'idle'}
          pressed={transcriptAvailable ? showTranscript : undefined}
        >
          {transcriptActive ? <TranscriptIcon /> : <TranscriptOffIcon sx={{ opacity: 0.5 }} />}
        </CircleButton>
      )}

      <CircleButton
        title={localVideoOn ? 'Turn off camera' : 'Turn on camera'}
        onClick={onToggleVideo}
        variant={localVideoOn ? 'idle' : 'danger'}
        pressed={localVideoOn}
      >
        {localVideoOn ? <VideocamIcon /> : <VideocamOffIcon />}
      </CircleButton>

      <GroupSep />

      {/* Screen share — desktop only (getDisplayMedia is unreliable on mobile) */}
      {!isMobile && (
        <CircleButton
          title={shareDisabledReason && !isScreenSharing ? shareDisabledReason : isScreenSharing ? 'Stop presenting' : 'Present now'}
          disabled={Boolean(shareDisabledReason) && !isScreenSharing}
          onClick={onToggleShare}
          variant={isScreenSharing ? 'active' : 'idle'}
          pressed={isScreenSharing}
        >
          {isScreenSharing ? <StopPresentIcon /> : <PresentIcon />}
        </CircleButton>
      )}

      {/* Reactions — desktop inline; on mobile lives in the More menu */}
      {!isMobile && (
        <CircleButton title={reactDisabledReason ?? 'Send a reaction'} disabled={Boolean(reactDisabledReason)} onClick={(e) => onReact(e.currentTarget)} variant="idle">
          <EmojiEmotionsIcon />
        </CircleButton>
      )}

      {/* Phones keep only the essentials in the bar; hand/people/activities live in More. */}
      {!isMobile && (
        <CircleButton
          title={handRaised ? 'Lower hand' : 'Raise hand'}
          onClick={onToggleHand}
          variant={handRaised ? 'warning' : 'idle'}
          pressed={handRaised}
        >
          <PanToolIcon />
        </CircleButton>
      )}

      <GroupSep />

      <CircleButton
        title={showChat ? 'Hide chat' : 'Show chat'}
        onClick={onToggleChat}
        variant={showChat ? 'active' : 'idle'}
        pressed={showChat}
        badge={!showChat ? unreadCount : 0}
      >
        {showChat ? <ChatIcon /> : <ChatOutlineIcon />}
      </CircleButton>

      {/* People panel toggle */}
      {onTogglePeople && !isMobile && (
        <CircleButton
          title={showPeople ? 'Hide people' : 'Show people'}
          onClick={onTogglePeople}
          variant={showPeople ? 'active' : 'idle'}
          pressed={showPeople}
          badge={peopleCount > 1 ? peopleCount : 0}
        >
          <PeopleAltIcon />
        </CircleButton>
      )}

      {onToggleActivities && !isMobile && (
        <CircleButton
          title={showActivities ? 'Hide activities' : 'Show activities'}
          onClick={onToggleActivities}
          variant={showActivities ? 'active' : 'idle'}
          pressed={showActivities}
          badge={!showActivities ? activitiesBadge : 0}
        >
          <ActivitiesIcon />
        </CircleButton>
      )}

      <GroupSep />

      {/* Layout chooser — desktop only (irrelevant on a phone-sized stage) */}
      {!isMobile && (
        <Box ref={layoutRef} sx={{ display: 'inline-flex' }}>
          <CircleButton
            title="Change layout"
            onClick={() => setLayoutAnchor(layoutAnchor ? null : layoutRef.current)}
            variant={layoutAnchor ? 'active' : 'idle'}
            hasPopup="menu"
            expanded={Boolean(layoutAnchor)}
          >
            <LayoutIcon />
          </CircleButton>
        </Box>
      )}

      {/* Audio settings (mic gain + speaker volume) — desktop inline; hidden on
          mobile, where it lives in the More menu instead so the bar stays
          uncluttered. On mobile the popover anchors to the More button (this box
          has no layout box while display:none) — see the More menu item below. */}
      <Box ref={audioRef} sx={{ display: isMobile ? 'none' : 'inline-flex' }}>
        <CircleButton
          title="Audio settings"
          onClick={() => setAudioAnchor(audioAnchor ? null : audioRef.current)}
          variant={audioAnchor ? 'active' : 'idle'}
          hasPopup="dialog"
          expanded={Boolean(audioAnchor)}
        >
          <TuneIcon />
        </CircleButton>
      </Box>

      {/* Pin controls toggle (only during screen share) */}
      {showPinToggle && (
        <CircleButton
          title={pinned ? 'Auto-hide controls' : 'Keep controls visible'}
          onClick={onTogglePin}
          variant={pinned ? 'active' : 'idle'}
          pressed={pinned}
        >
          {pinned ? <KeyboardArrowDownIcon /> : <KeyboardArrowUpIcon />}
        </CircleButton>
      )}

      <Box ref={moreRef} sx={{ display: 'inline-flex' }}>
        <CircleButton title="More options" onClick={() => setMoreAnchor(moreRef.current)} variant="idle" hasPopup="menu" expanded={Boolean(moreAnchor)}>
          <MoreVertIcon />
        </CircleButton>
      </Box>

      {/* End call — wider red pill, like Meet */}
      <Tooltip title="Leave call">
        <IconButton
          aria-label="Leave call"
          onClick={onLeave}
          sx={{
            ml: { xs: 0.25, sm: 0.5 },
            width: { xs: 58, sm: 76 },
            height: { xs: 44, sm: 50 },
            borderRadius: 999,
            background: 'linear-gradient(180deg, #f05a4f, #d33b31)',
            color: '#fff',
            boxShadow: '0 8px 22px rgba(211,59,49,0.45), inset 0 1px 0 rgba(255,255,255,0.22)',
            transition: 'transform 0.16s ease, filter 0.2s ease',
            '&:hover': { filter: 'brightness(1.08)', transform: 'translateY(-1px)' },
            '& svg': { fontSize: { xs: 22, sm: 24 } },
          }}
        >
          <CallEndIcon />
        </IconButton>
      </Tooltip>

      {/* Audio settings popover */}
      <MuiPopover
        open={Boolean(audioAnchor)}
        anchorEl={audioAnchor}
        onClose={() => setAudioAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        slotProps={{
          paper: {
            role: 'dialog',
            'aria-label': 'Audio settings',
            sx: { mb: 1.5, p: 2.5, borderRadius: 3, minWidth: 240, bgcolor: 'control.surface', backdropFilter: 'blur(12px)' },
          },
        }}
      >
        <Stack spacing={2.5}>
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', mb: 1 }}>
              Microphone volume
            </Typography>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <MicIcon sx={{ fontSize: 18, color: 'text.secondary', flexShrink: 0 }} />
              <Slider
                size="small"
                min={0} max={2} step={0.05}
                value={micGain}
                onChange={(_, v) => onMicGainChange?.(v)}
                sx={{ color: 'primary.main' }}
              />
              <Typography variant="caption" sx={{ minWidth: 30, textAlign: 'right', color: 'text.secondary' }}>
                {Math.round(micGain * 100)}%
              </Typography>
            </Stack>
          </Box>
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', mb: 1 }}>
              Speaker volume
            </Typography>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <VolumeUpIcon sx={{ fontSize: 18, color: 'text.secondary', flexShrink: 0 }} />
              <Slider
                size="small"
                min={0} max={1} step={0.05}
                value={outputVolume}
                onChange={(_, v) => onOutputVolumeChange?.(v)}
                sx={{ color: 'primary.main' }}
              />
              <Typography variant="caption" sx={{ minWidth: 30, textAlign: 'right', color: 'text.secondary' }}>
                {Math.round(outputVolume * 100)}%
              </Typography>
            </Stack>
          </Box>
        </Stack>
      </MuiPopover>

      {/* Layout chooser menu */}
      <Menu
        anchorEl={layoutAnchor}
        open={Boolean(layoutAnchor)}
        onClose={() => setLayoutAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        slotProps={{ paper: { sx: { mb: 1, minWidth: 200 } } }}
      >
        {LAYOUTS.map(({ key, label, Icon }) => (
          <MenuItem
            key={key}
            selected={layoutMode === key}
            onClick={() => { onLayoutChange?.(key); setLayoutAnchor(null); }}
          >
            <ListItemIcon><Icon fontSize="small" /></ListItemIcon>
            <ListItemText>{label}</ListItemText>
            {layoutMode === key && <CheckIcon fontSize="small" sx={{ ml: 2, color: 'primary.main' }} />}
          </MenuItem>
        ))}
      </Menu>

      <Menu
        anchorEl={moreAnchor}
        open={Boolean(moreAnchor)}
        onClose={closeMore}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        slotProps={{
          paper: { sx: { mb: 1, width: isMobile ? 'min(360px, calc(100vw - 24px))' : 280, maxHeight: 'calc(100dvh - 120px)', overflowY: 'auto' } },
          // Flex-wrap so phone tiles sit three to a row; DOM order (and arrow keys) unchanged.
          list: { sx: { display: 'flex', flexWrap: 'wrap', px: 0.5 } },
        }}
      >
        {isMobile && <PhoneTile label={handRaised ? 'Lower hand' : 'Raise hand'} icon={<PanToolIcon color={handRaised ? 'warning' : undefined} />} onClick={() => { closeMore(); onToggleHand(); }} />}
        {isMobile && onTogglePeople && <PhoneTile label="People" icon={<Badge badgeContent={peopleCount > 1 ? peopleCount : 0} color="error" max={9}><PeopleAltIcon /></Badge>} onClick={() => { closeMore(); onTogglePeople(); }} />}
        {isMobile && onToggleActivities && <PhoneTile label="Polls" icon={<Badge badgeContent={activitiesBadge} color="error" variant="dot"><ActivitiesIcon /></Badge>} onClick={() => { closeMore(); onToggleActivities(); }} />}
        {isMobile && <PhoneTile label="React" icon={<EmojiEmotionsIcon />} disabled={Boolean(reactDisabledReason)} onClick={() => { closeMore(); onReact(moreRef.current); }} />}
        {isMobile && <PhoneTile label="Transcript" icon={transcriptActive ? <TranscriptIcon /> : <TranscriptOffIcon sx={{ opacity: 0.5 }} />} disabled={transcriptDisabled} onClick={() => { closeMore(); onToggleTranscript(); }} />}
        {isMobile && <PhoneTile label="Audio" icon={<TuneIcon />} onClick={() => { closeMore(); setAudioAnchor(moreRef.current); }} />}
        {isMobile && moreItems.length > 0 && <Divider sx={{ width: '100%', my: 0.5 }} />}
        {moreItems.map((item) => (
          <MenuItem
            key={item.key}
            disabled={item.disabled}
            onClick={() => { if (!item.keepOpen) closeMore(); item.onClick(); }}
            sx={{ width: 'calc(100% - 12px)' }}
          >
            <ListItemIcon>{item.icon}</ListItemIcon>
            <ListItemText primary={item.label} secondary={item.secondary} />
          </MenuItem>
        ))}
      </Menu>
    </Box>
  );
}
