import { useCallback, useContext, useEffect, useRef, useState, type ComponentProps, type FormEvent } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router';
import {
  Alert, Avatar, AvatarGroup, Box, Button, Chip, Dialog, DialogActions,
  DialogContent, DialogTitle, IconButton, Popover,
  Snackbar, Stack, Tooltip, Typography, useMediaQuery,
} from '@mui/material';
import type { TypographyProps } from '@mui/material';
import {
  ContentCopy as ContentCopyIcon,
  Keyboard as KeyboardIcon,
  Search as SearchIcon,
  SettingsOutlined as SettingsIcon,
  MicNone as MicNoneIcon,
  VideocamOutlined as VideocamOutlinedIcon,
  PresentToAll as PresentToAllIcon,
  PanToolOutlined as PanToolOutlinedIcon,
  ChatBubbleOutlined as ChatBubbleOutlineIcon,
  HowToVote as PollIcon,
  DescriptionOutlined as DescriptionOutlinedIcon,
  GridView as GridViewIcon,
  PictureInPictureAlt as PipIcon,
  CallEnd as CallEndIcon,
  AdminPanelSettings as HostControlsIcon,
  VideocamOff as NoIncomingVideoIcon,
  PersonOff as HideSelfIcon,
  MeetingRoom as BreakoutIcon,
  FactCheck as AttendanceIcon,
  BlurOn as BlurIcon,
  Lock as LockIcon,
  Draw as WhiteboardIcon,
  FiberManualRecord as RecordIcon,
  StopCircle as StopRecordIcon,
  NavigateBefore as NavigateBeforeIcon,
  NavigateNext as NavigateNextIcon,
  PeopleAlt as PeopleAltIcon,
  StopScreenShare as StopScreenShareIcon,
} from '@mui/icons-material';
import { useAuth } from '../context/AuthContext';
import { RoomMetaContext } from '../components/RoomGuard';
import socket from '../services/socket';
import api from '../api/axios';
import { useMediasoup, type PeerState } from '../hooks/useMediasoup';
import { usePictureInPicture } from '../hooks/usePictureInPicture';
import { isPcmCaptureSupported, usePcmCapture } from '../hooks/usePcmCapture';
import { useReactions } from '../hooks/useReactions';
import { useHostModeration } from '../hooks/useHostModeration';
import { useRoomLayout } from '../hooks/useRoomLayout';
import { useScreenShare } from '../hooks/useScreenShare';
import { useCallShortcuts } from '../hooks/useCallShortcuts';
import { useCollab } from '../hooks/useCollab';
import { formatDuration, useTalkTime } from '../hooks/useTalkTime';
import { useRecorder } from '../hooks/useRecorder';
import { shareBlockedReason } from '../utils/share-policy';
import { useHandQueue } from '../hooks/useHandQueue';
import { useAutoLowerHand } from '../hooks/useAutoLowerHand';
import { useMutedSpeechHint } from '../hooks/useMutedSpeechHint';
import { useFirstRunTip } from '../hooks/useFirstRunTip';
import BackgroundPicker from '../components/BackgroundPicker';
import {
  BACKGROUND_PREF_KEY, LEGACY_BLUR_KEY, parseBackgroundChoice, type BackgroundChoice,
} from '../utils/background-choice';
import KnockRequests, { type KnockAnswer } from '../components/KnockRequests';
import HostToolsDialog from '../components/HostToolsDialog';
import SettingsDialog from '../components/SettingsDialog';
import BreakoutDialog from '../components/BreakoutDialog';
import CommandPalette, { type PaletteCommand } from '../components/CommandPalette';
import { useBreakouts } from '../hooks/useBreakouts';
import { useChatAudience } from '../hooks/useChatAudience';
import { useDeferredAction } from '../hooks/useDeferredAction';
import { downloadAttendance } from '../utils/attendance-csv';
import { useConnectionQuality } from '../hooks/useConnectionQuality';
import ConnectionBars from '../components/ConnectionBars';
import ActivitiesPanel from '../components/ActivitiesPanel';
import { useWhiteboard } from '../hooks/useWhiteboard';
import WhiteboardBoard from '../components/WhiteboardBoard';
import ShortcutsDialog from '../components/ShortcutsDialog';
import VideoTile from '../components/VideoTile';
import RemoteAudio from '../components/RemoteAudio';
import RtcStatsOverlay from '../components/RtcStatsOverlay';
import ControlBar from '../components/ControlBar';
import ChatPanel from '../components/ChatPanel';
import PeoplePanel from '../components/PeoplePanel';
import MediaReconnectingAlert from '../components/MediaReconnectingAlert';
import TranscriptPanel from '../components/TranscriptPanel';
import CallNotifications from '../components/CallNotifications';
import ReactionsOverlay from '../components/ReactionsOverlay';
import type { ChatMessage } from '../components/ChatPanel';
import type { PersonItem } from '../components/PeoplePanel';
import type { NotificationNote } from '../components/CallNotifications';
import type {
  RoomMetadataDto,
  RoomUser,
  KnockDto,
  RoomPolicyDto,
  MeetingSummaryDto,
  TranscriptContributorState,
  TranscriptEntry,
  TranscriptState,
} from '@a-meet/contracts';
import {
  playSound, previewSound, isSoundEnabled, toggleSound, getSoundVolume, setSoundVolume,
  isCategoryEnabled, setCategoryEnabled, setFocus,
} from '../services/sounds';
import { SOUND_CATEGORIES, createPresenceChimer, type SoundCategory } from '../services/sound-policy';
import { appLogger } from '../utils/logger';
import { downloadTranscript, mergeTranscriptEntries } from '../utils/transcript';

// Video stage framed between the header and the control bar (rounded, lifted)
// instead of bleeding to the window edges.
const STAGE_FRAME_SX = {
  position: 'absolute',
  top: { xs: 60, sm: 68 },
  left: { xs: 8, sm: 16 },
  right: { xs: 8, sm: 16 },
  bottom: { xs: 84, sm: 100 },
  borderRadius: { xs: '18px', sm: '22px' },
  overflow: 'hidden',
  boxShadow: '0 24px 60px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.06)',
  bgcolor: 'tile.bg',
} as const;

const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '👏', '🎉'];
const TRANSCRIPT_CONSENT_KEY = 'ameet:transcription-consent-v2';

type ActivePanel = 'chat' | 'people' | 'transcript' | 'activities' | null;
type ContributorViewState = {
  status: 'idle' | TranscriptContributorState['status'];
  provider: string | null;
  error: string;
};
type TimedNotificationNote = Omit<NotificationNote, 'id'> & { duration?: number };
type RoomNotificationNote = Omit<NotificationNote, 'id'> & { id: number };
type CameraTile = ComponentProps<typeof VideoTile> & { key: string; audioStream?: MediaStream | null };
interface RoomLocationState {
  videoDeviceId?: string;
  audioDeviceId?: string;
  startVideoOn?: boolean;
  startAudioOn?: boolean;
}

function hasTranscriptConsent() {
  try { return localStorage.getItem(TRANSCRIPT_CONSENT_KEY) === 'accepted'; }
  catch { return false; }
}

// Local clock so the header time updates without re-rendering the call.
function LiveClock(props: TypographyProps) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(id);
  }, []);
  return (
    <Typography {...props}>
      {now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
    </Typography>
  );
}

// Elapsed time since the meeting started (server clock origin, local ticking).
function MeetingTimer({ startedAt, ...props }: TypographyProps & { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <Typography {...props} aria-label="Meeting duration" sx={{ fontVariantNumeric: 'tabular-nums', ...props.sx }}>
      {formatDuration(now - startedAt)}
    </Typography>
  );
}

export default function RoomPage() {
  const { roomId = '' } = useParams();
  const navigate = useNavigate();
  const { state: rawLocationState } = useLocation();
  const locationState = rawLocationState as RoomLocationState | null;
  const { user } = useAuth();
  const selfId = socket.id!;
  const isMobile = useMediaQuery((t) => t.breakpoints.down('sm'));
  const roomMeta = useContext(RoomMetaContext);
  const meetingTitle = roomMeta?.title || null;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [users, setUsers] = useState<RoomUser[]>([]);
  const [input, setInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatSendPending, setChatSendPending] = useState(false);
  const [pinnedMessage, setPinnedMessage] = useState<ChatMessage | null>(null);
  useEffect(() => {
    const onReactions = ({ messageId, reactions }: { messageId: string; reactions: ChatMessage['reactions'] }) => {
      setMessages((prev) => prev.map((m) => (m.type === 'chat' && m.id === messageId ? { ...m, reactions } : m)));
    };
    const onPinned = (msg: { id: string; sender: ChatMessage['sender']; text: string; sentAt: number } | null) => {
      setPinnedMessage(msg ? { type: 'chat', id: msg.id, sender: msg.sender, text: msg.text, ts: msg.sentAt } : null);
    };
    socket.on('chat-reactions', onReactions);
    socket.on('chat-pinned', onPinned);
    return () => { socket.off('chat-reactions', onReactions); socket.off('chat-pinned', onPinned); };
  }, []);
  // Single right rail: only one of Chat / People / Transcript is open at a time (Meet-style).
  const [activePanel, setActivePanel] = useState<ActivePanel>(null); // 'chat' | 'people' | 'transcript' | null
  const showChat = activePanel === 'chat';
  const showPeople = activePanel === 'people';
  const showTranscript = activePanel === 'transcript';
  const showActivities = activePanel === 'activities';
  const [transcriptState, setTranscriptState] = useState<TranscriptState>({
    active: false, startedAt: null, startedBy: null, stoppedAt: null,
  });
  const [transcriptEntries, setTranscriptEntries] = useState<TranscriptEntry[]>([]);
  const [transcriptConfigured, setTranscriptConfigured] = useState<boolean | null>(null);
  const [contributorState, setContributorState] = useState<ContributorViewState>({ status: 'idle', provider: null, error: '' });
  const [transcriptConsent, setTranscriptConsent] = useState(hasTranscriptConsent);
  const [transcriptConsentOpen, setTranscriptConsentOpen] = useState(false);
  const pendingTranscriptStartRef = useRef(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // Host asked us to unmute — surfaced as a one-tap prompt (never forced).
  const [unmuteRequestFrom, setUnmuteRequestFrom] = useState<string | null>(null);
  const [forcedMuteCount, setForcedMuteCount] = useState(0);
  const [outputVolume, setOutputVolume] = useState(1);
  const [peerVolumes, setPeerVolumes] = useState<Record<string, number>>({});
  const [controlsPinned, setControlsPinned] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [meetingEndedSnack, setMeetingEndedSnack] = useState(false);
  const endedRedirect = useDeferredAction();
  const [soundEnabled, setSoundEnabled] = useState(() => isSoundEnabled());
  const [soundVolume, setSoundVolumeState] = useState(() => getSoundVolume());
  const [soundCategories, setSoundCategories] = useState(
    () => Object.fromEntries(SOUND_CATEGORIES.map((c) => [c, isCategoryEnabled(c)])) as Record<SoundCategory, boolean>,
  );
  const [isHost, setIsHost] = useState(false);
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [joinedAt] = useState(() => Date.now());
  const joinedAtRef = useRef(joinedAt);
  // Bottom-left transient flashes: join/leave, chat previews, copy confirmation.
  const [notes, setNotes] = useState<RoomNotificationNote[]>([]);
  const noteIdRef = useRef(0);
  const noteTimers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  // Live refs so the mount-only socket effect always sees current values
  // (auth may resolve after mount; chat-open state changes over the call).
  const userIdRef = useRef(user?.id);
  useEffect(() => { userIdRef.current = user?.id; }, [user?.id]);
  const showChatRef = useRef(false);
  useEffect(() => { showChatRef.current = showChat; }, [showChat]);
  // Refs for stale-closure–safe reads inside the mount-only socket effect
  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);
  const peerStatesRef = useRef<Record<string, PeerState>>({});

  const [meetingSummary, setMeetingSummary] = useState<MeetingSummaryDto | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  useEffect(() => {
    const onSummary = (s: MeetingSummaryDto) => setMeetingSummary(s);
    socket.on('transcript-summary', onSummary);
    return () => { socket.off('transcript-summary', onSummary); };
  }, []);
  const requestSummary = () => {
    setSummarizing(true);
    setSummaryError('');
    // Model calls can take a while on long meetings.
    socket.timeout(90_000).emit('transcript-summarize', {}, (err, response) => {
      setSummarizing(false);
      if (err || !response) { setSummaryError("Couldn't reach the server — try again"); return; }
      if ('error' in response && response.error) { setSummaryError(response.error); return; }
      if ('summary' in response) setMeetingSummary(response.summary);
    });
  };
  // Meeting lock + people asking to join (admin sees the requests).
  const [roomLocked, setRoomLocked] = useState(false);
  const [knocks, setKnocks] = useState<KnockDto[]>([]);
  const knockIdsRef = useRef(new Set<string>());
  useEffect(() => {
    const onLock = ({ locked }: { locked: boolean }) => setRoomLocked(locked);
    const onKnocks = (list: KnockDto[]) => {
      if (list.some((k) => !knockIdsRef.current.has(k.requestId))) playSound('knock');
      knockIdsRef.current = new Set(list.map((k) => k.requestId));
      setKnocks(list);
    };
    const onDenied = () => navigate(`/lobby/${roomId}`, { replace: true });
    socket.on('room-lock-state', onLock);
    socket.on('knock-pending', onKnocks);
    socket.on('join-denied', onDenied);
    return () => {
      socket.off('room-lock-state', onLock);
      socket.off('knock-pending', onKnocks);
      socket.off('join-denied', onDenied);
    };
  }, [navigate, roomId]);
  // Settles once the server confirms; the row stays listed until then. A
  // rate-limited answer comes back with its wait so the card can send it again.
  const respondToKnock = (knock: KnockDto, admit: boolean) => new Promise<KnockAnswer>((resolve) => {
    const { socketId, requestId } = knock;
    socket.timeout(8000).emit('knock-respond', { socketId, requestId, admit }, (err, response) => {
      if (err || !response) {
        pushNote({ kind: 'event', variant: 'info', text: "Couldn't reach the server — try again" });
        return resolve({ ok: false });
      }
      if ('error' in response && response.error) {
        if (typeof response.retryAfterMs === 'number') return resolve({ ok: false, retryAfterMs: response.retryAfterMs });
        pushNote({ kind: 'event', variant: 'info', text: response.error });
        return resolve({ ok: false });
      }
      setKnocks((prev) => prev.filter((k) => k.requestId !== requestId));
      return resolve({ ok: true });
    });
  });
  const toggleRoomLock = () => {
    const next = !roomLocked;
    socket.emit('room-lock', { locked: next }, (response) => {
      if (response && 'error' in response && response.error) { pushNote({ kind: 'event', variant: 'info', text: response.error }); return; }
      pushNote({ kind: 'event', variant: 'info', text: next ? 'Meeting locked — new people must ask to join' : 'Meeting unlocked' });
    });
  };
  const [meetingStartedAt, setMeetingStartedAt] = useState<number | null>(null);
  useEffect(() => {
    const onClock = ({ startedAt }: { startedAt: number }) => setMeetingStartedAt(startedAt);
    socket.on('meeting-clock', onClock);
    return () => { socket.off('meeting-clock', onClock); };
  }, []);

  // Polls + Q&A (server-authoritative; per-user tailored state).
  const collab = useCollab(socket);
  const { markSeen: markActivitiesSeen } = collab;
  useEffect(() => { if (showActivities) markActivitiesSeen(); }, [showActivities, markActivitiesSeen, collab.unseen]);

  // Shared whiteboard. Anyone can start it; each viewer may hide it locally.
  const {
    state: wbState, strokes: wbStrokes, version: wbVersion,
    draw: wbDraw, undo: wbUndo, open: wbOpen, close: wbClose, clear: wbClear,
  } = useWhiteboard(socket, user?.id);
  const [wbHidden, setWbHidden] = useState(false);
  const wbOpenerId = wbState.active ? wbState.openedBy?.id ?? null : null;
  const [prevWbOpener, setPrevWbOpener] = useState<string | null>(null);
  if (prevWbOpener !== wbOpenerId) {
    // A (re)started board surfaces for everyone again.
    setPrevWbOpener(wbOpenerId);
    if (wbOpenerId) setWbHidden(false);
  }
  const showWhiteboard = wbState.active && !wbHidden;

  // Plays the join chime once for THIS user on their own entry. Guarded so the
  // re-`room-users` we receive on every reconnect (network blip) doesn't replay
  // it — Meet only chimes when you actually arrive, not on each reconnect.
  const selfJoinChimeRef = useRef(false);
  // Join/leave chimes: one per burst, none in large meetings (see sound-policy).
  const [presenceChime] = useState(() => createPresenceChimer((kind) => playSound(kind)));
  const userCountRef = useRef(0);
  useEffect(() => { userCountRef.current = users.length; }, [users.length]);

  // The backend persists the creator as the meeting's admin. Re-evaluate this
  // on every room/user change (including a leave + rejoin) instead of relying
  // on transient socket membership.
  useEffect(() => {
    let active = true;
    // Use the shared axios instance (honors VITE_SERVER_URL) — a raw relative
    // fetch only reaches the API in dev via the Vite proxy, and would miss the
    // separate API origin in production and the E2E preview harness.
    api.get<RoomMetadataDto>(`/rooms/${roomId}`)
      .then(({ data }) => {
        if (!active) return;
        const adminId = data?.admin?._id ?? data?.admin?.id ?? data?.host?._id ?? data?.host?.id;
        setIsHost(Boolean(user?.id && adminId && String(adminId) === String(user.id)));
      })
      .catch(() => { if (active) setIsHost(false); });
    return () => { active = false; };
  }, [roomId, user?.id]);

  // Push a transient notification; auto-dismisses after `duration` ms.
  const pushNote = useCallback((note: TimedNotificationNote) => {
    const id = (noteIdRef.current += 1);
    setNotes((prev) => {
      const next = [...prev, { id, ...note }];
      // Cap at the 4 most recent; clear timers for any we evict so they
      // don't linger and fire against a note that's no longer shown.
      while (next.length > 4) {
        const evicted = next.shift();
        if (!evicted) break;
        clearTimeout(noteTimers.current[evicted.id]);
        delete noteTimers.current[evicted.id];
      }
      return next;
    });
    noteTimers.current[id] = setTimeout(() => {
      setNotes((prev) => prev.filter((n) => n.id !== id));
      delete noteTimers.current[id];
    }, note.duration ?? 4500);
  }, []);

  const dismissNote = useCallback((id: string | number) => {
    const numericId = Number(id);
    clearTimeout(noteTimers.current[numericId]);
    delete noteTimers.current[numericId];
    setNotes((prev) => prev.filter((n) => n.id !== id));
  }, []);

  // Clear any pending note timers on unmount.
  useEffect(() => {
    const timers = noteTimers.current;
    return () => { Object.values(timers).forEach(clearTimeout); };
  }, []);

  const [policy, setPolicy] = useState<RoomPolicyDto>({ allowChat: true, allowScreenShare: true, allowReactions: true });
  const [hostControlsOpen, setHostControlsOpen] = useState(false);
  const policyRef = useRef(policy);
  useEffect(() => {
    const onPolicy = (next: RoomPolicyDto) => {
      const prev = policyRef.current;
      policyRef.current = next;
      setPolicy(next);
      const changes: string[] = [];
      if (prev.allowChat !== next.allowChat) changes.push(`chat ${next.allowChat ? 'on' : 'off'}`);
      if (prev.allowScreenShare !== next.allowScreenShare) changes.push(`presenting ${next.allowScreenShare ? 'on' : 'off'}`);
      if (prev.allowReactions !== next.allowReactions) changes.push(`reactions ${next.allowReactions ? 'on' : 'off'}`);
      if (changes.length) pushNote({ kind: 'event', variant: 'info', text: `The host turned ${changes.join(', ')}` });
    };
    socket.on('room-policy', onPolicy);
    return () => { socket.off('room-policy', onPolicy); };
  }, [pushNote]);
  const changePolicy = (patch: Partial<RoomPolicyDto>) => {
    socket.emit('room-policy-set', patch, (response) => {
      if (response && 'error' in response && response.error) pushNote({ kind: 'event', variant: 'info', text: response.error });
    });
  };

  // Backgrounds & effects (lazy-loads the segmentation model on first use).
  const [background, setBackground] = useState<BackgroundChoice>(() => {
    try { return parseBackgroundChoice(localStorage.getItem(BACKGROUND_PREF_KEY), localStorage.getItem(LEGACY_BLUR_KEY)); }
    catch { return { kind: 'none' }; }
  });

  // Reaction feature (per-tile + floating stream + sound + picker) lives in its
  // own hook, gated by the host's reactions policy.
  const canReact = isHost || policy.allowReactions;
  const {
    activeReactions, floatingReactions, sendReaction,
    pickerAnchor: reactionAnchor, openPicker: openReactionPicker, closePicker: closeReactionPicker,
  } = useReactions({
    socket,
    userRef,
    peerStatesRef,
    allowed: canReact,
  });

  const devices = {
    // A saved background holds the camera until it is ready: never publish raw first.
    videoEffectPending: background.kind !== 'none',
    videoDeviceId: locationState?.videoDeviceId,
    audioDeviceId: locationState?.audioDeviceId,
    startVideoOn: locationState?.startVideoOn ?? false,
    startAudioOn: locationState?.startAudioOn ?? false,
  };

  const {
    localStream, remoteStreams, remoteScreens, peerStates, peerConnectionStates,
    localVideoOn, localAudioOn, hasMic,
    toggleVideo, toggleAudio,
    isScreenSharing, localScreenStream, localScreenSurface, shareScreen, stopScreenShare,
    micGain, setMicGain,
    handRaised, toggleHand,
    activeSpeaker, socketConnected, mediaRecovery, retryMedia, permissionDenied, rtcStats,
    setVideoEffect, holdVideoForEffect, abandonVideoEffect, getConnectionStats, receiveVideo, setReceiveVideo,
  } = useMediasoup(roomId, devices);
  // Hide your own tile from your view (others still see you).
  const [hideSelf, setHideSelf] = useState(() => { try { return localStorage.getItem('ameet:hide-self') === '1'; } catch { return false; } });
  const toggleHideSelf = () => setHideSelf((v) => {
    try { localStorage.setItem('ameet:hide-self', v ? '0' : '1'); } catch { /* session only */ }
    return !v;
  });
  const connection = useConnectionQuality(getConnectionStats, {
    onPoor: () => pushNote({ kind: 'event', variant: 'info', text: 'Your connection is unstable — try turning off your camera', duration: 8000 }),
  });

  const [backgroundOpen, setBackgroundOpen] = useState(false);
  const [backgroundLoading, setBackgroundLoading] = useState(false);
  useEffect(() => {
    let cancelled = false;
    if (background.kind === 'none') { void setVideoEffect(null); return undefined; }
    holdVideoForEffect();
    const loadImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = src;
    });
    void import('../services/background-blur')
      .then(async ({ createBackgroundEffect, renderPreset }) => {
        if (background.kind === 'blur') return createBackgroundEffect({ mode: 'blur', blurPx: background.strength === 'light' ? 6 : 14 });
        const image = background.kind === 'preset' ? renderPreset(background.id) : await loadImage(background.dataUrl);
        if (!image) throw new Error('Unknown background');
        return createBackgroundEffect({ mode: 'image', image });
      })
      .then((effect) => { if (!cancelled) return setVideoEffect(effect); return undefined; })
      .catch(() => {
        if (cancelled) return;
        // No silent raw fallback: the camera stays (or goes) off.
        void abandonVideoEffect();
        setBackground({ kind: 'none' });
        pushNote({ kind: 'event', variant: 'info', text: "Background effects aren't available in this browser, so your camera is off" });
      })
      .finally(() => { if (!cancelled) setBackgroundLoading(false); });
    return () => { cancelled = true; };
  }, [background, setVideoEffect, holdVideoForEffect, abandonVideoEffect, pushNote]);
  const chooseBackground = (choice: BackgroundChoice) => {
    try {
      localStorage.setItem(BACKGROUND_PREF_KEY, JSON.stringify(choice));
      localStorage.removeItem(LEGACY_BLUR_KEY);
    } catch { /* too large (custom image) or storage blocked — session only */ }
    setBackgroundLoading(choice.kind !== 'none');
    setBackground(choice);
  };
  const talkTime = useTalkTime(activeSpeaker);

  // Breakout rooms: follow assignments; carry mic/camera state between rooms.
  const mediaSnapshot = useRef({ audioOn: false, videoOn: false, videoDeviceId: devices.videoDeviceId, audioDeviceId: devices.audioDeviceId });
  const breakoutNote = useCallback((text: string) => pushNote({ kind: 'event', variant: 'info', text, duration: 8000 }), [pushNote]);
  const breakouts = useBreakouts(socket, { navigate, onMessage: breakoutNote, media: mediaSnapshot });
  const [breakoutOpen, setBreakoutOpen] = useState(false);
  const parentRoomId = roomMeta?.parentRoomId ?? null;
  const goToRoom = (target: string) => {
    const m = mediaSnapshot.current;
    navigate(`/room/${target}`, { state: { fromLobby: true, startAudioOn: m.audioOn, startVideoOn: m.videoOn, videoDeviceId: m.videoDeviceId, audioDeviceId: m.audioDeviceId } });
  };

  // Local recording + room-wide "who is recording" transparency.
  const [recorders, setRecorders] = useState<Array<{ id: string; name: string }>>([]);
  const recordersRef = useRef<Array<{ id: string; name: string }>>([]);
  // Bumped on every confirmed join (room-users), including rejoins after a reconnect.
  const [joinEpoch, setJoinEpoch] = useState(0);
  useEffect(() => {
    const onRecording = ({ recorders: list }: { recorders: Array<{ id: string; name: string }> }) => {
      const prev = recordersRef.current;
      list
        .filter((r) => r.id !== userIdRef.current && !prev.some((p) => p.id === r.id))
        .forEach((r) => pushNote({ kind: 'event', variant: 'info', text: `${r.name} started recording this meeting` }));
      recordersRef.current = list;
      setRecorders(list);
    };
    socket.on('recording-update', onRecording);
    return () => { socket.off('recording-update', onRecording); };
  }, [pushNote]);
  const recorder = useRecorder({
    micTrack: localStream?.getAudioTracks()[0] ?? null,
    micMuted: !localAudioOn,
    fileBase: roomId,
    onStateChange: (recording) => socket.emit('recording-state', { recording }),
    joinEpoch,
  });
  const handleToggleRecording = async () => {
    if (recorder.recording) {
      recorder.stop();
      pushNote({ kind: 'event', variant: 'info', text: 'Recording saved to your downloads' });
      return;
    }
    pushNote({ kind: 'event', variant: 'info', text: 'Pick "This tab" and keep "Share tab audio" on to record everyone' });
    const err = await recorder.start();
    if (err) pushNote({ kind: 'event', variant: 'info', text: err });
  };

  const sendTranscriptAudio = useCallback((audio: ArrayBuffer) => {
    socket.emit('transcript-audio', audio);
  }, []);
  const audioTrack = localStream?.getAudioTracks()[0] ?? null;
  const shouldContributeTranscript = !!transcriptConfigured
    && transcriptState.active && transcriptConsent && localAudioOn;
  const pcmCapture = usePcmCapture({
    enabled: shouldContributeTranscript,
    audioTrack: localAudioOn ? audioTrack : null,
    onChunk: sendTranscriptAudio,
  });
  useEffect(() => {
    if (!shouldContributeTranscript || !pcmCapture.supported) return undefined;
    let cancelled = false;
    socket.emit('transcript-contributor-start', {}, (response) => {
      if (cancelled || !response?.error) return;
      setContributorState({ status: 'error', provider: null, error: response.error });
      appLogger.warn('transcript-contributor-start-failed', { error: response.error });
    });
    return () => {
      cancelled = true;
      socket.emit('transcript-contributor-stop');
    };
  }, [shouldContributeTranscript, pcmCapture.supported, roomId]);

  // Keep peerStatesRef in sync so the mount-only socket effect can read fresh state
  useEffect(() => { peerStatesRef.current = peerStates; }, [peerStates]);

  const remoteEntries = Object.entries(remoteStreams);
  const remoteScreenEntries = Object.entries(remoteScreens);
  const isSoloCall = remoteEntries.length === 1 && remoteScreenEntries.length === 0 && !isScreenSharing;
  const isAlone = remoteEntries.length === 0 && !isScreenSharing;

  // Screen-share / presentation concern (unified shares model, pinned-share
  // selection, infinity-mirror reveal) lives in useScreenShare.
  const {
    shares, pinnedShare, setPinnedShareKey, hasScreen,
    showScreenAnyway, setShowScreenAnyway,
  } = useScreenShare({
    remoteScreens, isScreenSharing, localScreenStream, localScreenSurface,
    peerStates, localName: user?.name ?? 'You',
  });

  // Host-moderation concern (spotlight state + host-action emitters).
  const {
    spotlightKey, handleSpotlight, handleHostMute, handleHostRemove,
  } = useHostModeration({ socket });

  // Layout / focus concern (local pin, layout-mode chooser, grid pagination)
  // plus the derived stage descriptor that decides which layout to render.
  const {
    pinnedKey, handlePin,
    layoutMode, setLayoutMode,
    gridPage, setGridPage,
    stage: stageLayout,
  } = useRoomLayout({
    selfKey: selfId,
    remoteKeys: Object.keys(remoteStreams),
    activeSpeaker,
    spotlightKey,
    hasScreen,
    isAlone,
    isSoloCall,
  });

  // Composite every camera tile into a Picture-in-Picture "mini player" so
  // participants stay visible after switching tabs.
  const camTiles = cameraTiles();
  const { pipSupported, pipActive, togglePiP } = usePictureInPicture(camTiles, { auto: true });

  // Controls auto-hide during screen share
  const controlsShown = !hasScreen || controlsPinned || controlsVisible;
  const handleStageMouseMove = () => {
    if (!hasScreen) return;
    setControlsVisible(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControlsVisible(false), 3000);
  };
  // Reset the auto-hide controls baseline when screen share ends, and cancel any
  // pending hide timer. This fires only on the hasScreen→false transition so the
  // next share session starts with controls shown; the setState is the intended
  // one-shot reset, not a per-render cascade.
  useEffect(() => {
    if (!hasScreen) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setControlsVisible(true);
      clearTimeout(hideTimer.current);
    }
  }, [hasScreen]);

  useEffect(() => {
    // Presence membership must be (re)claimed on EVERY connect, not just once.
    // After a dropped connection (network blip, server restart) Socket.IO
    // reconnects with a fresh socket; the server dropped us from the room on the
    // old socket's disconnect, so without re-emitting join-room we'd silently
    // vanish from everyone's participant list (and never receive theirs) — the
    // SFU media path rejoins on reconnect but plain presence did not. The server
    // bridges brief blips with a leave grace window, so a quick reconnect stays
    // seamless for peers. Emitting on `connect` covers the first join too.
    const joinRoom = () => socket.emit('join-room', roomId);
    socket.on('connect', joinRoom);
    if (socket.connected) joinRoom();
    socket.connect();

    socket.on('room-users', (list) => {
      setUsers(list);
      setJoinEpoch((n) => n + 1);
      // Chime for our own arrival (Meet plays the join sound when YOU enter too).
      // Only the joiner receives room-users, and we fire just once per visit.
      if (!selfJoinChimeRef.current) {
        selfJoinChimeRef.current = true;
        playSound('join');
      }
    });
    socket.on('user-joined', (u) => {
      setUsers((prev) => (prev.some((x) => x.id === u.id) ? prev : [...prev, u]));
      setMessages((prev) => [...prev, { type: 'event', text: `${u.name} joined`, ts: Date.now() }]);
      pushNote({ kind: 'event', variant: 'join', name: u.name, avatar: u.avatar });
      presenceChime('join', userCountRef.current + 1);
    });
    socket.on('user-left', (u) => {
      setUsers((prev) => prev.filter((x) => x.id !== u.id));
      setMessages((prev) => [...prev, { type: 'event', text: `${u.name} left`, ts: Date.now() }]);
      pushNote({ kind: 'event', variant: 'leave', name: u.name, avatar: u.avatar });
      presenceChime('leave', Math.max(0, userCountRef.current - 1));
    });
    socket.on('chat-message', (msg) => {
      setMessages((prev) => [...prev, {
        type: 'chat',
        id: msg.id,
        kind: msg.kind,
        sender: msg.sender,
        text: msg.text,
        ts: msg.sentAt,
        to: msg.to,
      }]);
      const fromOther = msg.sender?.id !== userIdRef.current;
      if (fromOther) playSound('message');
      // When the chat is closed, surface a Meet-style preview + unread badge.
      if (fromOther && !showChatRef.current) {
        setUnreadCount((n) => n + 1);
        pushNote({
          kind: 'chat',
          name: msg.sender?.name,
          avatar: msg.sender?.avatar,
          text: msg.to ? `(privately) ${msg.text}` : msg.text,
          duration: 6000,
        });
      }
    });
    socket.on('transcript-snapshot', (snapshot) => {
      setTranscriptState({
        active: !!snapshot.active,
        startedAt: snapshot.startedAt ?? null,
        startedBy: snapshot.startedBy ?? null,
        stoppedAt: snapshot.stoppedAt ?? null,
      });
      setTranscriptEntries((current) => mergeTranscriptEntries(current, snapshot.entries ?? []));
      setTranscriptConfigured(!!snapshot.configured);
      if (snapshot.active
          && !hasTranscriptConsent()
          && isPcmCaptureSupported()) {
        setTranscriptConsentOpen(true);
      }
    });
    socket.on('transcript-state', (state) => {
      setTranscriptState(state);
      if (state.active) {
        setActivePanel('transcript');
        if (!hasTranscriptConsent()
            && isPcmCaptureSupported()) {
          setTranscriptConsentOpen(true);
        }
      }
    });
    socket.on('transcript-segment', (entry) => {
      setTranscriptEntries((current) => mergeTranscriptEntries(current, [entry]));
    });
    socket.on('transcript-contributor-state', (state) => {
      setContributorState({
        status: state.status,
        provider: state.provider ?? null,
        error: state.message ?? '',
      });
    });
    socket.on('sfu-meeting-ended', () => {
      setMeetingEndedSnack(true);
      endedRedirect.schedule(() => navigate(`/left/${roomId}`, { replace: true, state: { reason: 'ended' } }), 1500);
    });
    // The `sfu-reaction` subscription lives in the useReactions hook.
    // Separate listener purely for the raise-hand cue (peers only; server
    // excludes the sender, so this never fires for our own toggle). Removed by
    // reference so we don't also detach useMediasoup's own listener.
    const onPeerHandRaise = ({ raised }: { raised: boolean }) => { if (raised) playSound('raiseHand'); };
    socket.on('sfu-hand-raise-update', onPeerHandRaise);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('room-users');
      socket.off('user-joined');
      socket.off('user-left');
      socket.off('chat-message');
      socket.off('transcript-snapshot');
      socket.off('transcript-state');
      socket.off('transcript-segment');
      socket.off('transcript-contributor-state');
      socket.off('sfu-meeting-ended');
      endedRedirect.cancel();
      socket.off('sfu-hand-raise-update', onPeerHandRaise);
      // Announce an intentional leave so peers see it instantly (this cleanup
      // runs on in-app navigation away — the "Leave call" button — not on a
      // reconnect blip, where the page stays mounted). A reload/tab-close skips
      // this and falls back to the server's leave grace window. Best-effort: if
      // the packet doesn't flush before disconnect, the grace window still covers it.
      socket.emit('leave-room', roomId);
      socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Host-moderation + spotlight listeners (M12). Separate from the mount-only
  // socket effect so they can close over fresh `localAudioOn` / `toggleAudio`.
  useEffect(() => {
    const onForceMuted = () => {
      setForcedMuteCount((count) => count + 1);
      if (localAudioOn) { playSound('toggleOff'); toggleAudio(); }
      pushNote({ kind: 'event', variant: 'info', text: 'You were muted by the meeting admin' });
    };
    const onUnmuteRequest = ({ by }: { by: string }) => setUnmuteRequestFrom(by ?? 'The meeting admin');
    const onHandLowered = ({ by }: { by: string }) => pushNote({ kind: 'event', variant: 'info', text: `${by} lowered your hand` });
    socket.on('sfu-hand-lowered', onHandLowered);
    const onRemoved = () => {
      playSound('callEnd');
      setMeetingEndedSnack(false);
      navigate(`/left/${roomId}`, { replace: true, state: { reason: 'removed' } });
    };
    socket.on('sfu-force-muted', onForceMuted);
    socket.on('sfu-unmute-request', onUnmuteRequest);
    socket.on('sfu-removed', onRemoved);
    return () => {
      socket.off('sfu-force-muted', onForceMuted);
      socket.off('sfu-unmute-request', onUnmuteRequest);
      socket.off('sfu-hand-lowered', onHandLowered);
      socket.off('sfu-removed', onRemoved);
    };
  }, [localAudioOn, toggleAudio, navigate, pushNote, roomId]);

  const handleToggleChat = () => {
    setActivePanel((p) => {
      const next = p === 'chat' ? null : 'chat';
      if (next === 'chat') setUnreadCount(0); // clear unread when opening
      return next;
    });
  };
  const handleTogglePeople = () => {
    setActivePanel((p) => (p === 'people' ? null : 'people'));
  };
  const handleChatReact = (messageId: string, emoji: string) => socket.emit('chat-react', { messageId, emoji });
  const handleChatPin = (messageId: string | null) => {
    socket.emit('chat-pin', { messageId }, (response) => {
      if (response && 'error' in response && response.error) pushNote({ kind: 'event', variant: 'info', text: response.error });
    });
  };
  const handleToggleActivities = () => {
    setActivePanel((p) => (p === 'activities' ? null : 'activities'));
  };
  const openChat = () => { setActivePanel('chat'); setUnreadCount(0); };

  // Private chat targets: everyone else currently in the room (one row per person).
  const chatRecipients = users
    .filter((u) => u.id !== user?.id)
    .map((u) => ({ id: u.id, name: u.name ?? 'Participant' }));
  const chatAudience = useChatAudience(chatRecipients);

  function sendMessage(e: FormEvent) {
    e.preventDefault();
    // A DM whose recipient left stays private: never fall back to everyone.
    const { target } = chatAudience;
    if (!input.trim() || chatSendPending || target.kind === 'departed') return;
    const sentText = input;
    setChatSendPending(true);
    const to = target.kind === 'private' ? target.recipient.id : null;
    socket.timeout(8000).emit('chat-message', to ? { text: sentText, to } : { text: sentText }, (err, response) => {
      setChatSendPending(false);
      if (err || !response) {
        setChatError("Couldn't send — try again");
        return;
      }
      if (response.ok) {
        setInput((current) => current === sentText ? '' : current);
        setChatError('');
        return;
      }
      setChatError(response.message);
    });
  }


  function requestTranscriptStart() {
    socket.emit('transcript-start', {}, (response) => {
      if (response?.error) {
        pushNote({ kind: 'event', variant: 'info', text: response.error });
        return;
      }
      setActivePanel('transcript');
    });
  }

  function handleToggleTranscript() {
    if (transcriptState.active || transcriptEntries.length > 0) {
      setActivePanel((p) => (p === 'transcript' ? null : 'transcript'));
      if (!transcriptConsent && pcmCapture.supported) setTranscriptConsentOpen(true);
      return;
    }
    if (!isHost) return;
    if (!transcriptConfigured) {
      pushNote({ kind: 'event', variant: 'info', text: 'The server transcription providers are not configured.' });
      return;
    }
    if (!pcmCapture.supported) {
      pushNote({ kind: 'event', variant: 'info', text: 'This browser cannot stream microphone audio for transcription.' });
      return;
    }
    if (!transcriptConsent) {
      pendingTranscriptStartRef.current = true;
      setTranscriptConsentOpen(true);
      return;
    }
    requestTranscriptStart();
  }

  function acceptTranscriptConsent() {
    try { localStorage.setItem(TRANSCRIPT_CONSENT_KEY, 'accepted'); } catch { /* session-only consent */ }
    setTranscriptConsent(true);
    setTranscriptConsentOpen(false);
    if (pendingTranscriptStartRef.current) requestTranscriptStart();
    pendingTranscriptStartRef.current = false;
  }

  function declineTranscriptConsent() {
    pendingTranscriptStartRef.current = false;
    setTranscriptConsentOpen(false);
  }

  function stopSharedTranscript() {
    socket.emit('transcript-stop', {}, (response) => {
      if (response?.error) pushNote({ kind: 'event', variant: 'info', text: response.error });
    });
  }

  function handleDownloadTranscript() {
    downloadTranscript({ entries: transcriptEntries, roomId, meetingTitle, summary: meetingSummary });
    pushNote({ kind: 'event', variant: 'info', text: 'Shared transcript downloaded' });
  }

  const handlePeerVolumeChange = useCallback((peerId: string, name: string, volume: number) => {
    setPeerVolumes((prev) => ({ ...prev, [peerId]: volume }));
    appLogger.info('peer-volume-changed', { peerId, name, pct: Math.round(volume * 100) });
  }, []);

  // --- Local-action wrappers that add sound feedback ---
  const handleToggleAudio = () => { playSound(localAudioOn ? 'toggleOff' : 'toggleOn'); toggleAudio(); };
  const handleToggleVideo = () => { playSound(localVideoOn ? 'toggleOff' : 'toggleOn'); toggleVideo(); };
  const handleToggleHand = () => { if (!handRaised) playSound('raiseHand'); toggleHand(); };
  useFirstRunTip(socketConnected, () => pushNote({
    kind: 'event',
    variant: 'info',
    text: isMobile
      ? 'Tip: everything else lives under More (⋮)'
      : 'Tip: press Ctrl+K to search every action · hold Space to talk while muted',
    duration: 10_000,
  }));
  const [mutedHint, setMutedHint] = useState(false);
  useMutedSpeechHint({
    track: hasMic ? localStream?.getAudioTracks()[0] ?? null : null,
    muted: !localAudioOn,
    onHint: () => setMutedHint(true),
  });
  // Soften chat/reaction sounds while you present or talk.
  const selfSpeaking = activeSpeaker === selfId && localAudioOn;
  useEffect(() => {
    setFocus({ presenting: isScreenSharing, speaking: selfSpeaking });
  }, [isScreenSharing, selfSpeaking]);
  useEffect(() => () => setFocus({ presenting: false, speaking: false }), []);
  useAutoLowerHand({
    handRaised,
    speaking: activeSpeaker === selfId && localAudioOn,
    lower: () => { toggleHand(); pushNote({ kind: 'event', variant: 'info', text: 'Your hand was lowered because you started speaking' }); },
  });
  const shareBlocked = shareBlockedReason({ isHost, allowScreenShare: policy.allowScreenShare });
  const handleToggleShare = () => {
    if (isScreenSharing) { playSound('shareStop'); stopScreenShare(); return; }
    // Shared by the control bar and the command palette: check before the picker opens.
    if (shareBlocked) { pushNote({ kind: 'event', variant: 'info', text: shareBlocked }); return; }
    playSound('shareStart'); shareScreen();
  };
  const doLeave = (endForAll = false) => {
    playSound('callEnd');
    if (endForAll) socket.emit('sfu-end-meeting');
    navigate(`/left/${roomId}`, {
      replace: true,
      state: {
        reason: endForAll ? 'ended' : 'left',
        durationMs: Date.now() - joinedAtRef.current,
        audioOn: mediaSnapshot.current.audioOn, // persistent choice, not a push-to-talk hold
        videoOn: localVideoOn,
      },
    });
  };
  const handleLeave = () => {
    if (isHost) { setLeaveDialogOpen(true); return; }
    doLeave(false);
  };
  const handleToggleSound = () => setSoundEnabled(toggleSound());
  const handleTogglePip = () => {
    togglePiP().catch(() =>
      pushNote({ kind: 'event', variant: 'info', text: "Couldn't open the mini player" }),
    );
  };

  const shortcuts = useCallShortcuts({
    audioOn: localAudioOn,
    onToggleAudio: () => { if (hasMic) handleToggleAudio(); },
    onToggleVideo: handleToggleVideo,
    onToggleChat: handleToggleChat,
    onTogglePeople: handleTogglePeople,
    onToggleHand: handleToggleHand,
    onShowHelp: () => setShortcutsOpen(true),
    onOpenPalette: () => setPaletteOpen(true),
  });
  // Mic/camera carried into breakout moves: the persistent mic choice, never a
  // push-to-talk hold (the next room can't see the key, so it would latch on).
  useEffect(() => {
    mediaSnapshot.current = { audioOn: localAudioOn && !shortcuts.isPushToTalkHeld(), videoOn: localVideoOn, videoDeviceId: devices.videoDeviceId, audioDeviceId: devices.audioDeviceId };
  });

  const reportWb = (error: string | null) => {
    if (error) pushNote({ kind: 'event', variant: 'info', text: error });
    return error;
  };
  const handleWhiteboardItem = async () => {
    if (!wbState.active) { reportWb(await wbOpen()); return; }
    setWbHidden((h) => !h);
  };

  const handleDownloadAttendance = () => {
    socket.timeout(8000).emit('attendance-report', {}, (err, response) => {
      if (err || !response) { pushNote({ kind: 'event', variant: 'info', text: "Couldn't reach the server — try again" }); return; }
      if ('error' in response && response.error) { pushNote({ kind: 'event', variant: 'info', text: response.error }); return; }
      if ('rows' in response) {
        downloadAttendance(response.rows, roomId);
        pushNote({ kind: 'event', variant: 'info', text: 'Attendance downloaded' });
      }
    });
  };

  // The More menu stays short: a few everyday actions, then one door each for
  // host tools and personal settings. Everything is also searchable (Ctrl+K).
  const moreItems: ComponentProps<typeof ControlBar>['moreItems'] = [
    {
      key: 'background',
      label: 'Backgrounds and effects',
      secondary: backgroundLoading ? 'Loading…' : undefined,
      icon: <BlurIcon fontSize="small" color={background.kind === 'none' ? undefined : 'primary'} />,
      onClick: () => setBackgroundOpen(true),
    },
    {
      key: 'whiteboard',
      label: !wbState.active ? 'Whiteboard' : showWhiteboard ? 'Hide whiteboard' : 'Show whiteboard',
      icon: <WhiteboardIcon fontSize="small" />,
      onClick: () => { void handleWhiteboardItem(); },
    },
    ...(recorder.supported && !isMobile ? [{
      key: 'record',
      label: recorder.recording ? 'Stop recording' : 'Record meeting',
      icon: recorder.recording ? <StopRecordIcon fontSize="small" color="error" /> : <RecordIcon fontSize="small" />,
      onClick: () => { void handleToggleRecording(); },
    }] : []),
    ...(pipSupported ? [{
      key: 'pip',
      label: pipActive ? 'Close picture-in-picture' : 'Picture-in-picture',
      icon: <PipIcon fontSize="small" />,
      onClick: handleTogglePip,
    }] : []),
    ...(isHost ? [{
      key: 'host-tools',
      label: 'Host tools',
      icon: <HostControlsIcon fontSize="small" />,
      onClick: () => setHostControlsOpen(true),
    }] : []),
    { key: 'settings', label: 'Settings', icon: <SettingsIcon fontSize="small" />, onClick: () => setSettingsOpen(true) },
    ...(!isMobile ? [{
      key: 'search',
      label: 'Search all actions',
      secondary: 'Ctrl + K',
      icon: <SearchIcon fontSize="small" />,
      onClick: () => setPaletteOpen(true),
    }] : []),
  ];

  // Ctrl/Cmd+K: every action, findable by typing (with everyday synonyms).
  const paletteCommands: PaletteCommand[] = [
    { id: 'mic', label: localAudioOn ? 'Turn off microphone' : 'Turn on microphone', keywords: ['mute', 'unmute', 'mic', 'audio'], shortcut: 'Ctrl+D', icon: <MicNoneIcon fontSize="small" />, run: () => { if (hasMic) handleToggleAudio(); } },
    { id: 'cam', label: localVideoOn ? 'Turn off camera' : 'Turn on camera', keywords: ['video', 'webcam'], shortcut: 'Ctrl+E', icon: <VideocamOutlinedIcon fontSize="small" />, run: handleToggleVideo },
    { id: 'present', label: isScreenSharing ? 'Stop presenting' : 'Present your screen', keywords: ['share', 'screen', 'present'], icon: <PresentToAllIcon fontSize="small" />, run: handleToggleShare },
    { id: 'hand', label: handRaised ? 'Lower hand' : 'Raise hand', keywords: ['question'], shortcut: 'Ctrl+Alt+H', icon: <PanToolOutlinedIcon fontSize="small" />, run: handleToggleHand },
    ...(canReact ? ['👍', '❤️', '😂', '🎉'] : []).map((emoji) => ({ id: `react-${emoji}`, label: `React ${emoji}`, keywords: ['reaction', 'emoji'], icon: <span>{emoji}</span>, run: () => sendReaction(emoji) })),
    { id: 'chat', label: showChat ? 'Hide chat' : 'Open chat', keywords: ['message', 'dm', 'private'], shortcut: 'Ctrl+Alt+C', icon: <ChatBubbleOutlineIcon fontSize="small" />, run: handleToggleChat },
    { id: 'people', label: showPeople ? 'Hide people' : 'Show people', keywords: ['participants', 'roster'], shortcut: 'Ctrl+Alt+P', icon: <PeopleAltIcon fontSize="small" />, run: handleTogglePeople },
    { id: 'activities', label: 'Polls and Q&A', keywords: ['activities', 'vote', 'question', 'poll'], icon: <PollIcon fontSize="small" />, run: () => setActivePanel('activities') },
    { id: 'transcript', label: 'Transcript and AI notes', keywords: ['captions', 'summary', 'notes', 'ai'], icon: <DescriptionOutlinedIcon fontSize="small" />, run: handleToggleTranscript },
    { id: 'whiteboard', label: wbState.active ? (showWhiteboard ? 'Hide whiteboard' : 'Show whiteboard') : 'Start a whiteboard', keywords: ['draw', 'sketch'], icon: <WhiteboardIcon fontSize="small" />, run: () => { void handleWhiteboardItem(); } },
    { id: 'background', label: 'Backgrounds and effects', keywords: ['blur', 'virtual background'], icon: <BlurIcon fontSize="small" />, run: () => setBackgroundOpen(true) },
    ...(recorder.supported ? [{ id: 'record', label: recorder.recording ? 'Stop recording' : 'Record meeting', keywords: ['record', 'save'], icon: <RecordIcon fontSize="small" />, run: () => { void handleToggleRecording(); } }] : []),
    { id: 'data-saver', label: receiveVideo ? 'Turn off incoming video' : 'Turn on incoming video', keywords: ['data saver', 'bandwidth', 'slow'], icon: <NoIncomingVideoIcon fontSize="small" />, run: () => { void setReceiveVideo(!receiveVideo); } },
    { id: 'hide-self', label: hideSelf ? 'Show self view' : 'Hide self view', icon: <HideSelfIcon fontSize="small" />, run: toggleHideSelf },
    ...(['auto', 'tiled', 'spotlight', 'sidebar'] as const).map((mode) => ({ id: `layout-${mode}`, label: `Layout: ${mode[0].toUpperCase()}${mode.slice(1)}`, keywords: ['layout', 'grid', 'view'], icon: <GridViewIcon fontSize="small" />, run: () => setLayoutMode(mode) })),
    { id: 'copy-link', label: 'Copy meeting link', keywords: ['invite', 'share link'], icon: <ContentCopyIcon fontSize="small" />, run: () => { void handleCopyLink(); } },
    ...(pipSupported ? [{ id: 'pip', label: pipActive ? 'Close mini player' : 'Open mini player', keywords: ['picture in picture', 'pip'], icon: <PipIcon fontSize="small" />, run: handleTogglePip }] : []),
    { id: 'settings', label: 'Settings', keywords: ['preferences', 'sound effects', 'self view'], icon: <SettingsIcon fontSize="small" />, run: () => setSettingsOpen(true) },
    { id: 'shortcuts', label: 'Keyboard shortcuts', keywords: ['help', 'keys'], shortcut: '?', icon: <KeyboardIcon fontSize="small" />, run: () => setShortcutsOpen(true) },
    ...(isHost ? [
      { id: 'host-controls', label: 'Host tools', keywords: ['host controls', 'disable chat', 'permissions'], icon: <HostControlsIcon fontSize="small" />, run: () => setHostControlsOpen(true) },
      { id: 'lock', label: roomLocked ? 'Unlock meeting' : 'Lock meeting', keywords: ['knock', 'admit', 'waiting room'], icon: <LockIcon fontSize="small" />, run: toggleRoomLock },
      { id: 'breakouts', label: 'Breakout rooms', keywords: ['groups', 'split'], icon: <BreakoutIcon fontSize="small" />, run: () => setBreakoutOpen(true) },
      { id: 'attendance', label: 'Download attendance', keywords: ['report', 'csv'], icon: <AttendanceIcon fontSize="small" />, run: handleDownloadAttendance },
      { id: 'mute-all', label: 'Mute everyone', keywords: ['mute all'], icon: <MicNoneIcon fontSize="small" />, run: () => handleMuteAll() },
    ] : []),
    { id: 'leave', label: 'Leave call', keywords: ['hang up', 'exit', 'end'], icon: <CallEndIcon fontSize="small" />, run: handleLeave },
  ];

  async function handleCopyLink() {
    const link = `${window.location.origin}/lobby/${roomId}`;
    try {
      await navigator.clipboard.writeText(link);
      pushNote({ kind: 'event', variant: 'info', text: 'Meeting link copied' });
    } catch {
      pushNote({ kind: 'event', variant: 'info', text: 'Press the link button to copy' });
    }
  }

  // --- Camera tiles (shared by presentation rail) ---
  function cameraTiles(): CameraTile[] {
    const all: Array<CameraTile | null> = [
      localStream && {
        key: 'local',
        stream: localStream,
        audioStream: localStream,
        muted: true,
        name: `${user?.name ?? 'You'} (You)`,
        avatar: user?.avatar,
        videoOn: localVideoOn,
        audioOn: localAudioOn,
        handRaised: handRaised,
        activeReaction: activeReactions[selfId],
        activeSpeaker: activeSpeaker === selfId,
        mirror: true,
        pinned: pinnedKey === selfId,
        onPin: () => handlePin({ id: selfId }),
        spotlighted: spotlightKey === selfId,
        canSpotlight: isHost,
        onSpotlight: () => handleSpotlight({ id: selfId }),
      },
      ...remoteEntries.map(([peerId, stream]) => {
        const ps = peerStates[peerId];
        return {
          key: peerId,
          stream,
          audioStream: stream,
          // Audio plays via the dedicated <RemoteAudio> sink, so the tile's
          // <video> is muted to avoid double audio.
          muted: true,
          name: ps?.name ?? 'Participant',
          avatar: ps?.avatar,
          videoOn: receiveVideo && (ps ? ps.video : stream.getVideoTracks().length > 0),
          audioOn: ps ? ps.audio : true,
        connectionState: peerConnectionStates[peerId],
          handRaised: ps?.handRaised ?? false,
          activeReaction: activeReactions[peerId],
          activeSpeaker: activeSpeaker === peerId,
          showVolumeControl: true,
          peerVolume: peerVolumes[peerId] ?? 1,
          onPeerVolumeChange: (v: number) => handlePeerVolumeChange(peerId, ps?.name ?? 'Participant', v),
          pinned: pinnedKey === peerId,
          onPin: () => handlePin({ id: peerId }),
          spotlighted: spotlightKey === peerId,
          canSpotlight: isHost,
          onSpotlight: () => handleSpotlight({ id: peerId }),
        };
      }),
    ];
    const present = all
      .filter((tile): tile is CameraTile => tile !== null)
      .filter((tile) => !(hideSelf && tile.key === 'local' && remoteEntries.length > 0));
    // Raised-hand participants pin to the top of the sidebar/grid (stable sort).
    return present.sort((a, b) => (b.handRaised ? 1 : 0) - (a.handRaised ? 1 : 0));
  }

  // --- Layouts ---

  // When the user is alone: show their own camera tile full-screen so the call
  // doesn't feel like an empty room. Overlay an invite prompt above the control bar.
  function renderAloneLayout() {
    return (
      <Box sx={STAGE_FRAME_SX}>
        {localStream ? (
          <VideoTile
            stream={localStream}
            audioStream={localStream}
            muted
            name={`${user?.name ?? 'You'} (You)`}
            avatar={user?.avatar}
            videoOn={localVideoOn}
            audioOn={localAudioOn}
            handRaised={handRaised}
            activeReaction={activeReactions[selfId]}
            activeSpeaker={activeSpeaker === selfId}
            mirror
            objectFit="cover"
          />
        ) : (
          <Box sx={{ width: '100%', height: '100%', bgcolor: 'background.paper' }} />
        )}
        {/* Invite nudge — floats above the control bar */}
        <Box
          sx={{
            position: 'absolute',
            bottom: { xs: 18, sm: 28 },
            left: '50%',
            transform: 'translateX(-50%)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 1.5,
            pointerEvents: 'none',
            width: 'max-content',
            maxWidth: '90vw',
          }}
        >
          <Box
            sx={{
              bgcolor: 'rgba(0,0,0,0.55)',
              backdropFilter: 'blur(12px)',
              borderRadius: 3,
              px: 3,
              py: 1.5,
            }}
          >
            <Typography variant="body1" sx={{ fontWeight: 600, color: '#fff' }}>
              You're the only one here
            </Typography>
            <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.65)', mt: 0.25 }}>
              Share the joining link to invite others to the call.
            </Typography>
          </Box>
          <Chip
            icon={<ContentCopyIcon sx={{ fontSize: 15 }} />}
            label={`Copy link · ${roomId}`}
            onClick={handleCopyLink}
            sx={{
              bgcolor: 'rgba(255,255,255,0.1)',
              color: '#fff',
              backdropFilter: 'blur(8px)',
              py: 2,
              px: 0.5,
              fontWeight: 500,
              pointerEvents: 'auto',
              cursor: 'pointer',
              '& .MuiChip-icon': { color: 'rgba(255,255,255,0.7)' },
              '&:hover': { bgcolor: 'rgba(255,255,255,0.18)' },
            }}
          />
        </Box>
      </Box>
    );
  }

  function renderPresentationLayout() {
    const tiles = cameraTiles();
    const showSwitcher = shares.length > 1;
    return (
      <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
        {/* Pinned screen */}
        <Box
          sx={{
            flex: 1,
            position: 'relative',
            p: { xs: 1, sm: 1.5 },
            minHeight: 0,
            minWidth: 0,
            // Reserve space for pinned control bar so screen isn't covered
            pb: controlsPinned ? { xs: 1, sm: '100px' } : { xs: 1, sm: 1.5 },
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
          }}
        >
          {/* Share switcher — shown when multiple people present */}
          {showSwitcher && (
            <Box sx={{ display: 'flex', gap: 1, flexShrink: 0 }}>
              {shares.map((s) => (
                <Box
                  key={s.key}
                  onClick={() => setPinnedShareKey(s.key)}
                  sx={{
                    cursor: 'pointer',
                    px: 1.5, py: 0.5,
                    borderRadius: 999,
                    fontSize: 12,
                    fontWeight: 500,
                    bgcolor: pinnedShare?.key === s.key ? 'primary.main' : 'control.surface',
                    color: pinnedShare?.key === s.key ? 'primary.contrastText' : 'text.primary',
                    backdropFilter: 'blur(8px)',
                    border: '1px solid',
                    borderColor: pinnedShare?.key === s.key ? 'primary.main' : 'glass.border',
                    transition: 'all 0.15s',
                    '&:hover': { bgcolor: pinnedShare?.key === s.key ? 'primary.main' : 'control.idleHover' },
                  }}
                >
                  {s.isLocal ? 'Your screen' : `${s.name}'s screen`}
                </Box>
              ))}
            </Box>
          )}

          <Box sx={{ flex: 1, borderRadius: 3, overflow: 'hidden', bgcolor: '#000', minHeight: 0, position: 'relative' }}>
            {pinnedShare ? (
              <>
                {/* Local monitor share → show warning card until user opts in */}
                {pinnedShare.isLocal && !showScreenAnyway ? (
                  <Box
                    sx={{
                      width: '100%', height: '100%',
                      display: 'flex', flexDirection: 'column',
                      alignItems: 'center', justifyContent: 'center',
                      gap: 3, px: 3,
                    }}
                  >
                    <Typography
                      variant="h5"
                      sx={{ fontWeight: 500, color: '#fff', fontFamily: '"Bricolage Grotesque", system-ui, sans-serif', textAlign: 'center' }}
                    >
                      You are presenting
                    </Typography>
                    <Typography
                      variant="body2"
                      sx={{ color: 'rgba(255,255,255,0.65)', textAlign: 'center', maxWidth: 460, lineHeight: 1.7 }}
                    >
                      To avoid an infinity mirror, don't share your entire screen or browser window.
                      Share just a tab or a different window instead.
                    </Typography>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                      <Button
                        variant="outlined"
                        onClick={() => setShowScreenAnyway(true)}
                        sx={{
                          borderRadius: 999, px: 3, color: '#fff',
                          borderColor: 'rgba(255,255,255,0.5)',
                          '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,0.08)' },
                        }}
                      >
                        Show my screen anyway
                      </Button>
                      <Button
                        variant="outlined"
                        onClick={handleToggleShare}
                        sx={{
                          borderRadius: 999, px: 3, color: '#fff',
                          borderColor: 'rgba(255,255,255,0.5)',
                          '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,0.08)' },
                        }}
                      >
                        Stop presenting
                      </Button>
                    </Stack>
                  </Box>
                ) : (
                  <>
                    {/* Shared tab/system audio plays through <RemoteAudio> so it
                        survives layout switches and unpinned shares; the stage
                        <video> stays muted to avoid playing it twice. */}
                    <VideoTile
                      stream={pinnedShare.stream}
                      muted
                      name={pinnedShare.isLocal ? 'Your screen' : `${pinnedShare.name}'s screen`}
                      videoOn
                      audioOn
                      objectFit="contain"
                    />
                    {pinnedShare.isLocal && (
                      <Box
                        component="button"
                        onClick={handleToggleShare}
                        sx={{
                          position: 'absolute', bottom: 14, left: '50%',
                          transform: 'translateX(-50%)',
                          display: 'flex', alignItems: 'center', gap: 0.75,
                          px: 2.5, py: 0.75, border: 'none', borderRadius: 999,
                          bgcolor: 'rgba(0,0,0,0.65)', color: '#fff', cursor: 'pointer',
                          fontSize: 13, fontWeight: 600,
                          backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
                          zIndex: 2, transition: 'background 0.15s',
                          '&:hover': { bgcolor: 'rgba(180,0,0,0.88)' },
                        }}
                      >
                        <StopScreenShareIcon sx={{ fontSize: 16 }} />
                        Stop presenting
                      </Box>
                    )}
                  </>
                )}
              </>
            ) : (
              <Box sx={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Typography color="text.disabled">No screen to display</Typography>
              </Box>
            )}
          </Box>
        </Box>

        {renderCameraRail(tiles)}
      </Box>
    );
  }

  function renderCameraRail(tiles: CameraTile[]) {
    return (
      <Box
        sx={{
          display: 'flex',
          gap: 1,
          p: 1,
          flexShrink: 0,
          order: { xs: -1, sm: 0 },
          width: { xs: '100%', sm: 184 },
          height: { xs: 92, sm: 'auto' },
          flexDirection: { xs: 'row', sm: 'column' },
          overflowX: { xs: 'auto', sm: 'visible' },
          overflowY: { xs: 'visible', sm: 'auto' },
          pt: { xs: 0, sm: 7 }, // clear the top overlay on desktop (M7.7)
          pb: { sm: 13 },       // clear the floating control bar on desktop
        }}
      >
        {tiles.map(({ key, audioStream: tileAudioStream, ...t }) => (
          <Box
            key={key}
            sx={{
              flexShrink: 0,
              width: { xs: 140, sm: '100%' },
              height: { xs: '100%', sm: 'auto' },
              aspectRatio: { sm: '16/9' },
              borderRadius: '16px',
              overflow: 'hidden',
            }}
          >
            <VideoTile {...t} audioStream={tileAudioStream} />
          </Box>
        ))}
      </Box>
    );
  }

  function renderWhiteboardLayout() {
    const tiles = cameraTiles();
    const canManage = isHost || wbState.openedBy?.id === user?.id;
    return (
      <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
        <Box sx={{ flex: 1, position: 'relative', minWidth: 0, minHeight: 0 }}>
          <WhiteboardBoard
            strokes={wbStrokes}
            version={wbVersion}
            canManage={canManage}
            openedByName={wbState.openedBy?.name}
            onDraw={wbDraw}
            onUndo={wbUndo}
            onClear={wbClear}
            onCloseForEveryone={wbClose}
            onHide={() => setWbHidden(true)}
          />
        </Box>
        {renderCameraRail(tiles)}
      </Box>
    );
  }

  function renderSoloLayout() {
    const [peerId, stream] = remoteEntries[0];
    const ps = peerStates[peerId];
    return (
      <Box sx={STAGE_FRAME_SX}>
        <VideoTile
          stream={stream}
          audioStream={stream}
          muted
          name={ps?.name ?? 'Participant'}
          avatar={ps?.avatar}
          videoOn={receiveVideo && (ps ? ps.video : stream.getVideoTracks().length > 0)}
          audioOn={ps ? ps.audio : true}
          connectionState={peerConnectionStates[peerId]}
          handRaised={ps?.handRaised ?? false}
          activeReaction={activeReactions[peerId]}
          activeSpeaker={activeSpeaker === peerId}
          objectFit="cover"
          showVolumeControl
          peerVolume={peerVolumes[peerId] ?? 1}
          onPeerVolumeChange={(v) => handlePeerVolumeChange(peerId, ps?.name ?? 'Participant', v)}
        />
        {localStream && !hideSelf && (
          <Box
            sx={{
              position: 'absolute',
              bottom: { xs: 10, sm: 14 },
              right: { xs: 10, sm: 14 },
              width: { xs: 116, sm: 220 },
              aspectRatio: '16/9',
              borderRadius: '14px',
              overflow: 'hidden',
              boxShadow: '0 14px 34px rgba(0,0,0,0.55)',
              border: '1px solid rgba(255,255,255,0.10)',
              zIndex: 2,
            }}
          >
            <VideoTile
              stream={localStream}
              audioStream={localStream}
              muted
              name={`${user?.name ?? 'You'} (You)`}
              avatar={user?.avatar}
              videoOn={localVideoOn}
              audioOn={localAudioOn}
              handRaised={handRaised}
              activeReaction={activeReactions[selfId]}
              activeSpeaker={activeSpeaker === selfId}
              mirror
            />
          </Box>
        )}
      </Box>
    );
  }

  function renderGridLayout() {
    const allTiles = cameraTiles();
    // Pagination — cap visible tiles per page so a big call doesn't shrink to
    // postage stamps; page through the rest (Meet-style). Grid still fits without
    // scrolling at any page size.
    const PAGE_SIZE = isMobile ? 6 : 9;
    const pageCount = Math.ceil(allTiles.length / PAGE_SIZE) || 1;
    const page = Math.min(gridPage, pageCount - 1);
    const tiles = pageCount > 1 ? allTiles.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE) : allTiles;
    const count = tiles.length;
    // Cap column count so a few people don't get tiny tiles.
    const maxCols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
    return (
      <Box
        sx={{
          position: 'absolute',
          inset: 0,
          overflowY: 'auto',
          px: { xs: 1.5, sm: 3 },
          pt: 9,
          pb: { xs: 12, sm: 13 },
        }}
      >
        {/* Pagination arrows + indicator (only when there's more than one page) */}
        {pageCount > 1 && (
          <>
            <IconButton
              aria-label="Previous page"
              onClick={() => setGridPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              sx={{
                position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', zIndex: 4,
                bgcolor: 'control.surface', backdropFilter: 'blur(12px)', color: 'text.primary',
                '&:hover': { bgcolor: 'control.idleHover' }, '&.Mui-disabled': { opacity: 0.3 },
              }}
            >
              <NavigateBeforeIcon />
            </IconButton>
            <IconButton
              aria-label="Next page"
              onClick={() => setGridPage((p) => Math.min(pageCount - 1, p + 1))}
              disabled={page >= pageCount - 1}
              sx={{
                position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', zIndex: 4,
                bgcolor: 'control.surface', backdropFilter: 'blur(12px)', color: 'text.primary',
                '&:hover': { bgcolor: 'control.idleHover' }, '&.Mui-disabled': { opacity: 0.3 },
              }}
            >
              <NavigateNextIcon />
            </IconButton>
            <Box
              sx={{
                position: 'absolute', top: 70, left: '50%', transform: 'translateX(-50%)', zIndex: 4,
                px: 1.5, py: 0.25, borderRadius: 999, fontSize: 12, fontWeight: 600,
                bgcolor: 'control.surface', backdropFilter: 'blur(12px)', color: 'text.secondary',
              }}
            >
              {page + 1} / {pageCount}
            </Box>
          </>
        )}
        {/* minHeight:100% centers when content fits, but lets it scroll (no clipping) when it overflows */}
        <Box sx={{ minHeight: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {remoteEntries.length === 0 && !isScreenSharing ? (
            <Box sx={{ textAlign: 'center', maxWidth: 420, animation: 'ameet-fade-in 0.4s ease-out' }}>
              <Box
                sx={{
                  width: 72, height: 72, mx: 'auto', mb: 2, borderRadius: '50%',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: (t) => t.palette.brand.gradient, color: '#202124',
                }}
              >
                <PeopleAltIcon sx={{ fontSize: 34 }} />
              </Box>
              <Typography variant="h6" sx={{ fontFamily: '"Bricolage Grotesque", system-ui, sans-serif', fontWeight: 600 }}>
                You're the only one here
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, mb: 2.5 }}>
                Share the joining link to invite others to the call.
              </Typography>
              <Chip
                icon={<ContentCopyIcon sx={{ fontSize: 16 }} />}
                label={`Copy link · ${roomId}`}
                onClick={handleCopyLink}
                sx={{ bgcolor: 'rgba(255,255,255,0.06)', py: 2, px: 0.5, fontWeight: 500, '&:hover': { bgcolor: 'rgba(255,255,255,0.12)' } }}
              />
            </Box>
          ) : (
            <Box
              sx={{
                display: 'grid',
                gap: { xs: 1, sm: 1.5 },
                width: '100%',
                maxWidth: 1320,
                gridTemplateColumns: {
                  xs: count <= 1 ? '1fr' : 'repeat(2, 1fr)',
                  sm: `repeat(${maxCols}, 1fr)`,
                },
              }}
            >
              {tiles.map(({ key, audioStream: tileAudioStream, ...t }) => (
                <Box
                  key={key}
                  sx={{
                    aspectRatio: '16/9', borderRadius: '18px', overflow: 'hidden',
                    boxShadow: '0 14px 36px rgba(0,0,0,0.45), 0 0 0 1px rgba(255,255,255,0.05)',
                    animation: 'ameet-pop-in 0.3s cubic-bezier(0.23,1,0.32,1)',
                  }}
                >
                  <VideoTile {...t} audioStream={tileAudioStream} />
                </Box>
              ))}
            </Box>
          )}
        </Box>
      </Box>
    );
  }

  // Focused layout (pin / spotlight / sidebar): one big tile + the rest in a rail
  // (right column on desktop, top strip on mobile — same shape as presentation).
  function renderFocusLayout(key: string, { showRail = true }: { showRail?: boolean } = {}) {
    const tiles = cameraTiles();
    const isFocus = (t: CameraTile) => t.key === key || (t.key === 'local' && key === selfId);
    const focus = tiles.find(isFocus);
    if (!focus) return renderGridLayout();
    const rest = tiles.filter((t) => !isFocus(t));
    // Strip `key` so it isn't forwarded as a prop to the single focus tile.
    const { key: _focusKey, ...focusProps } = focus;
    void _focusKey;
    return (
      <Box sx={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: { xs: 'column', sm: 'row' } }}>
        <Box sx={{ flex: 1, p: { xs: 1, sm: 1.5 }, minWidth: 0, minHeight: 0, pt: { xs: 8, sm: 9 }, pb: { sm: 13 } }}>
          <Box data-testid="stage-focus" sx={{ width: '100%', height: '100%', borderRadius: 3, overflow: 'hidden' }}>
            <VideoTile {...focusProps} objectFit="cover" />
          </Box>
        </Box>
        {showRail && rest.length > 0 && (
          <Box
            sx={{
              display: 'flex', gap: 1, p: 1, flexShrink: 0,
              order: { xs: -1, sm: 0 },
              width: { xs: '100%', sm: 184 },
              height: { xs: 92, sm: 'auto' },
              flexDirection: { xs: 'row', sm: 'column' },
              overflowX: { xs: 'auto', sm: 'visible' },
              overflowY: { xs: 'visible', sm: 'auto' },
              pt: { xs: 0, sm: 7 }, pb: { sm: 13 },
            }}
          >
            {rest.map(({ key: rk, audioStream: rAudio, ...t }) => (
              <Box
                key={rk}
                sx={{
                  flexShrink: 0,
                  width: { xs: 140, sm: '100%' },
                  height: { xs: '100%', sm: 'auto' },
                  aspectRatio: { sm: '16/9' },
                  borderRadius: '16px', overflow: 'hidden',
                }}
              >
                <VideoTile {...t} audioStream={rAudio} />
              </Box>
            ))}
          </Box>
        )}
      </Box>
    );
  }

  // --- People / focus / moderation (M12) ---
  const peopleBase: PersonItem[] = [
    {
      id: selfId, name: user?.name ?? 'You', avatar: user?.avatar,
      audioOn: localAudioOn, videoOn: localVideoOn, handRaised,
      isSpeaking: activeSpeaker === selfId, isLocal: true, isHost, pinned: pinnedKey === selfId,
      talkMs: talkTime[selfId],
    },
    ...remoteEntries.map(([sid, stream]) => {
      const ps = peerStates[sid];
      return {
        id: sid, name: ps?.name ?? 'Participant', avatar: ps?.avatar,
        audioOn: ps ? ps.audio : true,
        videoOn: ps ? ps.video : stream.getVideoTracks().length > 0,
        handRaised: ps?.handRaised ?? false,
        isSpeaking: activeSpeaker === sid, isLocal: false, isHost: false, pinned: pinnedKey === sid,
        talkMs: talkTime[sid],
      };
    }),
    // Presence-only peers: people in the room (from the socket presence roster)
    // whose SFU media stream hasn't arrived — or never will, on the SFU-off E2E
    // harness. Including them keeps the People panel and its host-moderation
    // targets in sync with who's actually here, not just who's sending media.
    // Keyed by socketId so moderation targets the right socket; peers already
    // listed above via their SFU stream are filtered out to avoid duplicates.
    ...users
      .filter((u) => u.socketId && u.socketId !== selfId && !remoteStreams[u.socketId!])
      .map((u) => ({
        id: u.socketId!, name: u.name, avatar: u.avatar,
        audioOn: true, videoOn: false, handRaised: false,
        isSpeaking: false, isLocal: false, isHost: false, pinned: pinnedKey === u.socketId,
      })),
  ];
  const handQueue = useHandQueue(peopleBase);
  const people: PersonItem[] = peopleBase.map((p) => (handQueue[p.id] ? { ...p, handOrder: handQueue[p.id] } : p));
  const handleLowerHand = (p: PersonItem) => socket.emit('sfu-lower-hand', { socketId: p.id });
  const handleLowerAllHands = () => socket.emit('sfu-lower-all-hands');

  const handleAskUnmute = (person: PersonItem) => socket.emit('sfu-request-unmute', { socketId: person.id });
  const handleMuteAll = () => {
    socket.emit('sfu-mute-all');
    pushNote({ kind: 'event', variant: 'info', text: 'Muted everyone' });
  };
  const handleAskUnmuteAll = () => {
    socket.emit('sfu-request-unmute-all');
    pushNote({ kind: 'event', variant: 'info', text: 'Asked everyone to unmute' });
  };

  // Map the derived stage descriptor (from useRoomLayout) to a rendered layout.
  let stage: React.ReactNode;
  if (showWhiteboard) stage = renderWhiteboardLayout();
  else switch (stageLayout.kind) {
    case 'presentation': stage = renderPresentationLayout(); break;
    case 'focus': stage = renderFocusLayout(stageLayout.focusKey, { showRail: stageLayout.showRail }); break;
    case 'alone': stage = renderAloneLayout(); break;
    case 'solo': stage = renderSoloLayout(); break;
    default: stage = renderGridLayout();
  }

  return (
    <Box
      sx={{
        height: '100vh',
        '@supports (height: 100dvh)': { height: '100dvh' },
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'background.default',
        // Warm ambient light from the top-left + a faint sage counterlight.
        backgroundImage: 'radial-gradient(1200px 700px at 10% -10%, rgba(232,98,61,0.10), transparent 60%), radial-gradient(900px 600px at 110% 110%, rgba(125,145,131,0.08), transparent 60%)',
        overflow: 'hidden',
      }}
    >
      {/* Remote audio: dedicated hidden <audio> per peer, mounted once outside
          the tile layout so audio survives layout switches and late tracks. */}
      <RemoteAudio
        streams={remoteStreams}
        screenStreams={remoteScreens}
        masterVolume={outputVolume}
        peerVolumes={peerVolumes}
      />

      {/* Dev-only WebRTC stats overlay (no-op in production builds). */}
      <RtcStatsOverlay stats={rtcStats} />

      {/* Floating status banners */}
      {(() => {
        // Media recovery only surfaces while the socket itself is up: a dropped
        // socket already shows its own "Connection lost" banner below, and the
        // media ladder pauses until it reconnects, so showing both would be noise.
        const mediaReconnecting = socketConnected && mediaRecovery.status === 'reconnecting';
        const mediaExhausted = socketConnected && mediaRecovery.status === 'exhausted';
        const showBanner = !socketConnected || mediaReconnecting || mediaExhausted || permissionDenied;
        if (!showBanner) return null;
        return (
        <Box sx={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 1400, width: 'min(92%, 520px)' }}>
          {!socketConnected && (
            <Alert severity="warning" variant="filled" sx={{ borderRadius: 2, mb: 1 }}>
              Connection lost — reconnecting…
            </Alert>
          )}
          {mediaReconnecting && (
            <MediaReconnectingAlert />
          )}
          {mediaExhausted && (
            <Alert
              severity="error"
              variant="filled"
              sx={{ borderRadius: 2, mb: 1, alignItems: 'center' }}
              action={
                <Button
                  size="small"
                  onClick={retryMedia}
                  sx={{
                    color: '#fff', borderColor: 'rgba(255,255,255,0.6)', fontWeight: 700,
                    '&:hover': { borderColor: '#fff', bgcolor: 'ember.soft' },
                  }}
                  variant="outlined"
                >
                  Retry
                </Button>
              }
            >
              Couldn’t connect your media. Check your connection and retry.
            </Alert>
          )}
          {permissionDenied && (
            <Alert severity="error" variant="filled" sx={{ borderRadius: 2 }}>
              Camera and microphone access denied. Check your browser permissions and reload.
            </Alert>
          )}
        </Box>
        );
      })()}

      {/* Stage + chat */}
      <Box sx={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* Stage (full-bleed) */}
        <Box
          sx={{ flex: 1, position: 'relative', minWidth: 0 }}
          onMouseMove={handleStageMouseMove}
        >
          {stage}

          {/* Bottom-left floating emoji stream (M7.5) */}
          <ReactionsOverlay reactions={floatingReactions} />

          {/* Top overlay: meeting info (left) + participants (right) */}
          <Box
            sx={{
              position: 'absolute', top: 0, left: 0, right: 0,
              p: { xs: 1.5, sm: 2 },
              display: 'flex', alignItems: 'center', gap: 1,
              pointerEvents: 'none',
            }}
          >
            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
                pointerEvents: 'auto',
                bgcolor: 'control.surface',
                backdropFilter: 'blur(12px)',
                border: '1px solid rgba(255,255,255,0.08)',
                boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
                borderRadius: 999,
                pl: 1.5, pr: 0.5, py: 0.5,
                maxWidth: '70%',
              }}
            >
              <LiveClock variant="body2" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }} />
              <ConnectionBars quality={connection.quality} sample={connection.sample} />
              {meetingStartedAt !== null && (
                <MeetingTimer startedAt={meetingStartedAt} variant="body2" color="text.secondary" sx={{ whiteSpace: 'nowrap', display: { xs: 'none', sm: 'block' } }} />
              )}
              {meetingTitle && (
                <>
                  <Box sx={{ width: '1px', height: 16, bgcolor: 'divider', flexShrink: 0 }} />
                  <Typography variant="body2" noWrap sx={{ fontWeight: 600, maxWidth: { xs: 100, sm: 200 } }}>
                    {meetingTitle}
                  </Typography>
                </>
              )}
              <Box sx={{ width: '1px', height: 16, bgcolor: 'divider', flexShrink: 0, display: { xs: 'none', sm: 'block' } }} />
              <Typography variant="body2" color="text.secondary" noWrap sx={{ fontFamily: 'monospace', display: { xs: 'none', sm: 'block' } }}>
                {roomId}
              </Typography>
              <Tooltip title="Copy joining link">
                <IconButton aria-label="Copy joining link" size="small" onClick={handleCopyLink} sx={{ color: 'text.secondary' }}>
                  <ContentCopyIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </Tooltip>
              {isScreenSharing && !isMobile && (
                <Chip
                  icon={<StopScreenShareIcon sx={{ fontSize: 14 }} />}
                  label="Stop presenting"
                  size="small"
                  onClick={handleToggleShare}
                  sx={{
                    height: 26, cursor: 'pointer',
                    bgcolor: 'error.main', color: '#fff', fontWeight: 600,
                    '& .MuiChip-icon': { color: 'rgba(255,255,255,0.85)' },
                    '&:hover': { bgcolor: 'error.dark' },
                  }}
                />
              )}
              {parentRoomId && (
                <Chip
                  icon={<BreakoutIcon sx={{ fontSize: 14 }} />}
                  label={isMobile ? 'Main room' : 'Breakout · Return to main room'}
                  size="small"
                  aria-label="Return to main room"
                  onClick={() => goToRoom(parentRoomId)}
                  sx={{ height: 26, cursor: 'pointer', bgcolor: 'rgba(161,66,244,0.85)', color: '#fff', fontWeight: 600, '& .MuiChip-icon': { color: '#fff' } }}
                />
              )}
              {roomLocked && (
                <Tooltip title={isHost ? 'Meeting locked — click to unlock' : 'Meeting locked by the host'}>
                  <IconButton
                    size="small"
                    aria-label={isHost ? 'Meeting locked — unlock' : 'Meeting locked'}
                    onClick={isHost ? toggleRoomLock : undefined}
                    sx={{ color: 'warning.main' }}
                  >
                    <LockIcon sx={{ fontSize: 16 }} />
                  </IconButton>
                </Tooltip>
              )}
              {recorders.length > 0 && (
                <Tooltip title={`Recording: ${recorders.map((r) => r.name).join(', ')}${recorder.recording ? ' — click to stop yours' : ''}`}>
                  <Chip
                    icon={<RecordIcon sx={{ fontSize: 12 }} />}
                    label={recorder.recording && recorder.startedAt ? <MeetingTimer component="span" startedAt={recorder.startedAt} variant="caption" sx={{ fontWeight: 700 }} /> : 'REC'}
                    size="small"
                    aria-label={recorder.recording ? 'You are recording — stop recording' : 'This meeting is being recorded'}
                    onClick={recorder.recording ? () => { void handleToggleRecording(); } : undefined}
                    sx={{
                      height: 26, color: '#fff', bgcolor: 'rgba(220,38,38,0.9)', fontWeight: 700,
                      '& .MuiChip-icon': { color: '#fff', animation: 'blink 1.6s ease-in-out infinite' },
                    }}
                  />
                </Tooltip>
              )}
              {transcriptState.active && (
                <Chip
                  label={isMobile ? 'Live' : 'Transcript live'}
                  size="small"
                  onClick={() => setActivePanel('transcript')}
                  sx={{
                    height: 26,
                    cursor: 'pointer',
                    color: '#fff',
                    bgcolor: 'rgba(239,68,68,0.88)',
                    '&::before': {
                      content: '""', width: 7, height: 7, borderRadius: '50%',
                      bgcolor: '#fff', ml: 1, mr: -0.25, animation: 'blink 1.6s ease-in-out infinite',
                    },
                    '&:hover': { bgcolor: 'error.main' },
                  }}
                />
              )}
            </Stack>

            <Box sx={{ flex: 1 }} />

            <Stack
              direction="row"
              spacing={1}
              sx={{
                alignItems: 'center',
                pointerEvents: 'auto',
                bgcolor: 'control.surface',
                backdropFilter: 'blur(12px)',
                border: '1px solid rgba(255,255,255,0.08)',
                boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
                borderRadius: 999,
                px: 1, py: 0.5,
              }}
            >
              {!isMobile && users.length > 0 && (
                <AvatarGroup data-testid="participant-roster" max={4} sx={{ '& .MuiAvatar-root': { width: 28, height: 28, fontSize: 12, borderColor: 'background.default' } }}>
                  {users.map((u) => (
                    <Avatar key={u.id} src={u.avatar} alt={u.name}>{u.name?.[0]}</Avatar>
                  ))}
                </AvatarGroup>
              )}
              <PeopleAltIcon sx={{ fontSize: 18, color: 'text.secondary', ml: isMobile ? 0 : 0.5 }} />
              <Typography variant="body2" sx={{ fontWeight: 600, pr: 0.5 }}>
                {users.length || 1}
              </Typography>
            </Stack>
          </Box>

          {/* Floating control bar — auto-hides during screen share */}
          <Box
            sx={{
              position: 'absolute',
              bottom: { xs: 12, sm: 20 },
              left: '50%',
              transform: controlsShown ? 'translateX(-50%)' : 'translateX(-50%) translateY(12px)',
              zIndex: 3,
              opacity: controlsShown ? 1 : 0,
              pointerEvents: controlsShown ? 'auto' : 'none',
              transition: 'opacity 0.25s ease, transform 0.25s ease',
              maxWidth: 'calc(100vw - 16px)',
              px: { xs: 0.5, sm: 0 },
            }}
          >
            <ControlBar
              localAudioOn={localAudioOn} hasMic={hasMic} onToggleAudio={handleToggleAudio}
              forcedMuteCount={forcedMuteCount}
              localVideoOn={localVideoOn} onToggleVideo={handleToggleVideo}
              isScreenSharing={isScreenSharing} onToggleShare={handleToggleShare}
              handRaised={handRaised} onToggleHand={handleToggleHand}
              onReact={openReactionPicker}
              showChat={showChat} unreadCount={unreadCount} onToggleChat={handleToggleChat}
              transcriptActive={transcriptState.active}
              transcriptAvailable={transcriptState.active || transcriptEntries.length > 0}
              showTranscript={showTranscript}
              transcriptDisabled={!transcriptState.active && transcriptEntries.length === 0 && !isHost}
              onToggleTranscript={handleToggleTranscript}
              showPeople={showPeople} peopleCount={people.length} onTogglePeople={handleTogglePeople}
              layoutMode={layoutMode} onLayoutChange={setLayoutMode}
              onLeave={handleLeave}
              micGain={micGain} onMicGainChange={setMicGain}
              outputVolume={outputVolume} onOutputVolumeChange={setOutputVolume}
              showPinToggle={hasScreen} pinned={controlsPinned} onTogglePin={() => setControlsPinned((v) => !v)}
              moreItems={moreItems}
              shareDisabledReason={shareBlocked}
              reactDisabledReason={!canReact ? 'Reactions are turned off by the host' : undefined}
              showActivities={showActivities}
              activitiesBadge={collab.unseen}
              onToggleActivities={handleToggleActivities}
            />
          </Box>

          {isHost && <KnockRequests knocks={knocks} onRespond={respondToKnock} />}

          {/* Join/leave flashes + chat-message previews (bottom-left) */}
          <CallNotifications
            notes={notes}
            onOpenChat={openChat}
            onDismiss={dismissNote}
          />
        </Box>

        {/* Right rail — single panel: Chat / People / Transcript (Meet-style) */}
        {showChat && (
          <ChatPanel
            messages={messages}
            input={input}
            setInput={(value) => {
              setInput(value);
              setChatError('');
            }}
            onSend={sendMessage}
            sendError={chatError}
            sending={chatSendPending}
            currentUserId={user?.id}
            onClose={() => setActivePanel(null)}
            recipients={chatRecipients}
            recipientId={chatAudience.target.kind === 'private' ? chatAudience.target.recipient.id : null}
            departedRecipient={chatAudience.target.kind === 'departed' ? chatAudience.target.recipient : null}
            onRecipientChange={chatAudience.choose}
            onReact={handleChatReact}
            pinned={pinnedMessage}
            canPin={isHost}
            onPin={handleChatPin}
            disabledReason={!isHost && !policy.allowChat ? 'The host has turned off chat' : undefined}
          />
        )}
        {showPeople && (
          <PeoplePanel
            people={people}
            currentUserIsHost={isHost}
            onClose={() => setActivePanel(null)}
            onPin={handlePin}
            onSpotlight={handleSpotlight}
            onMute={handleHostMute}
            onAskUnmute={handleAskUnmute}
            onRemove={handleHostRemove}
            onMuteAll={handleMuteAll}
            onAskUnmuteAll={handleAskUnmuteAll}
            onLowerHand={handleLowerHand}
            onLowerAllHands={handleLowerAllHands}
          />
        )}
        {showActivities && (
          <ActivitiesPanel
            polls={collab.polls}
            questions={collab.questions}
            isHost={isHost}
            currentUserId={user?.id}
            createPoll={collab.createPoll}
            vote={collab.vote}
            closePoll={collab.closePoll}
            ask={collab.ask}
            upvote={collab.upvote}
            markAnswered={collab.markAnswered}
            pin={collab.pin}
            deleteQuestion={collab.deleteQuestion}
            onClose={() => setActivePanel(null)}
          />
        )}
        <TranscriptPanel
          open={showTranscript}
          entries={transcriptEntries}
          active={transcriptState.active}
          contributorError={contributorState.error || pcmCapture.error}
          isHost={isHost}
          canContribute={transcriptConsent && pcmCapture.supported && !!transcriptConfigured}
          onEnableContribution={() => setTranscriptConsentOpen(true)}
          onStop={stopSharedTranscript}
          onDownload={handleDownloadTranscript}
          onClose={() => setActivePanel(null)}
          summary={meetingSummary}
          summarizing={summarizing}
          summaryError={summaryError}
          onSummarize={transcriptConfigured ? requestSummary : undefined}
        />
      </Box>

      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <CommandPalette open={paletteOpen} commands={paletteCommands} onClose={() => setPaletteOpen(false)} />
      {isHost && (
        <HostToolsDialog
          open={hostControlsOpen}
          onClose={() => setHostControlsOpen(false)}
          policy={policy}
          onPolicyChange={changePolicy}
          locked={roomLocked}
          onToggleLock={toggleRoomLock}
          breakoutsOpen={breakouts.state?.active ? breakouts.state.rooms.length : 0}
          onOpenBreakouts={() => setBreakoutOpen(true)}
          onDownloadAttendance={handleDownloadAttendance}
          onMuteAll={() => handleMuteAll()}
        />
      )}
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        receiveVideo={receiveVideo}
        onReceiveVideoChange={(on) => { void setReceiveVideo(on); }}
        showSelf={!hideSelf}
        onShowSelfChange={(on) => { if (on === hideSelf) toggleHideSelf(); }}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
        soundVolume={soundVolume}
        onSoundVolumeChange={(v, commit) => { setSoundVolumeState(setSoundVolume(v)); if (commit) previewSound('message'); }}
        soundCategories={soundCategories}
        onSoundCategoryChange={(cat, on) => setSoundCategories((prev) => ({ ...prev, [cat]: setCategoryEnabled(cat, on) }))}
        onPreviewSound={previewSound}
        onShowShortcuts={() => setShortcutsOpen(true)}
      />
      {isHost && breakoutOpen && (
        <BreakoutDialog
          open
          onClose={() => setBreakoutOpen(false)}
          people={users.filter((u) => u.id !== user?.id).map((u) => ({ id: u.id, name: u.name ?? 'Participant' }))}
          state={breakouts.state}
          currentRoomId={roomId}
          onOpenRooms={breakouts.open}
          onBroadcast={breakouts.broadcast}
          onCloseAll={breakouts.close}
          onJoinRoom={(target) => { setBreakoutOpen(false); goToRoom(target); }}
        />
      )}
      <BackgroundPicker open={backgroundOpen} value={background} onChange={chooseBackground} onClose={() => setBackgroundOpen(false)} />

      {/* Meeting-ended snackbar */}
      <Snackbar open={meetingEndedSnack} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <Alert severity="info" variant="filled" sx={{ width: '100%' }}>
          The meeting has been ended by the meeting admin.
        </Alert>
      </Snackbar>

      {/* Talking while muted — local-only detection, one-tap fix */}
      <Snackbar
        open={mutedHint && !localAudioOn}
        autoHideDuration={6000}
        onClose={() => setMutedHint(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: { xs: 90, sm: 112 } }}
      >
        <Alert
          severity="info"
          variant="filled"
          icon={false}
          sx={{ alignItems: 'center', bgcolor: 'rgba(36,26,20,0.96)', color: 'text.primary', border: '1px solid rgba(255,255,255,0.1)', boxShadow: '0 12px 32px rgba(0,0,0,0.5)' }}
          action={
            <Button size="small" variant="contained" onClick={() => { setMutedHint(false); handleToggleAudio(); }}>
              Unmute
            </Button>
          }
        >
          <strong>You&apos;re muted.</strong> Hold Space to talk, or press Ctrl+D.
        </Alert>
      </Snackbar>

      {/* Host asked you to unmute — one-tap prompt, never forced (M12) */}
      <Snackbar
        open={Boolean(unmuteRequestFrom)}
        onClose={() => setUnmuteRequestFrom(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: { xs: 90, sm: 110 } }}
      >
        <Alert
          severity="info"
          variant="filled"
          sx={{ width: '100%', alignItems: 'center' }}
          action={
            <Button
              size="small"
              color="inherit"
              onClick={() => {
                if (!localAudioOn && hasMic) { playSound('toggleOn'); toggleAudio(); }
                setUnmuteRequestFrom(null);
              }}
              sx={{ fontWeight: 700 }}
            >
              Unmute
            </Button>
          }
        >
          {unmuteRequestFrom} asked you to unmute
        </Alert>
      </Snackbar>

      {/* Host leave confirmation — non-hosts leave immediately (no dialog) */}
      <Dialog
        open={leaveDialogOpen}
        onClose={() => setLeaveDialogOpen(false)}
        slotProps={{ paper: { sx: { borderRadius: 3, minWidth: 320 } } }}
      >
        <DialogTitle sx={{ pb: 1 }}>Leave this meeting?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            You're the meeting admin. You can leave quietly and let others continue, or end the meeting for everyone.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
          <Button onClick={() => setLeaveDialogOpen(false)}>Cancel</Button>
          <Button onClick={() => { setLeaveDialogOpen(false); doLeave(false); }}>Leave call</Button>
          <Button
            variant="contained"
            color="error"
            onClick={() => { setLeaveDialogOpen(false); doLeave(true); }}
          >
            End for everyone
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={transcriptConsentOpen}
        onClose={declineTranscriptConsent}
        slotProps={{ paper: { sx: { borderRadius: 3, maxWidth: 500 } } }}
      >
        <DialogTitle sx={{ pb: 1 }}>Contribute to the shared transcript?</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              A Meet will stream only your microphone in English to the meeting server. Every participant's results are merged into one shared, speaker-labelled transcript.
            </Typography>
            <Alert severity="info" variant="outlined">
              Audio is sent to Deepgram Nova-3 for background meeting transcription. Completed speech turns may also be sent to Groq Whisper for accuracy and jargon correction. A Meet does not save the audio.
            </Alert>
            <Typography variant="caption" color="text.disabled">
              This choice is remembered on this browser. You can mute your microphone to pause your contribution.
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
          <Button onClick={declineTranscriptConsent}>Not now</Button>
          <Button variant="contained" onClick={acceptTranscriptConsent}>Allow transcription</Button>
        </DialogActions>
      </Dialog>

      {/* Emoji reaction picker */}
      <Popover
        open={Boolean(reactionAnchor)}
        anchorEl={reactionAnchor}
        onClose={closeReactionPicker}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        slotProps={{ paper: { sx: { mb: 1.5, p: 0.5, borderRadius: 999 } } }}
      >
        <Stack direction="row" spacing={0.25}>
          {REACTION_EMOJIS.map((emoji) => (
            <IconButton
              key={emoji}
              onClick={() => { sendReaction(emoji); closeReactionPicker(); }}
              sx={{
                fontSize: 26, width: 48, height: 48,
                transition: 'transform 0.12s ease',
                '&:hover': { transform: 'scale(1.25)', bgcolor: 'transparent' },
              }}
            >
              {emoji}
            </IconButton>
          ))}
        </Stack>
      </Popover>
    </Box>
  );
}
