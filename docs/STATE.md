# A-Meet — State

> Google Meet clone (MERN + TypeScript strict + Material UI + Socket.io + mediasoup SFU), built in
> staged milestones as a learning/portfolio project. · Last checkpoint: 2026-11-29

## 🚧 In progress / next

- **2026-11-29 "beyond Meet" feature run — on branch `claude/dazzling-archimedes-l97tap`, not
  yet merged/deployed.** Shipped (each with unit + two-browser E2E): keyboard shortcuts +
  hold-Space push-to-talk; polls + audience Q&A (Activities panel); shared whiteboard; meeting
  clock + per-person talk time; local recording with room-wide REC indicator; AI meeting notes
  (Groq, admin-triggered); raised-hand queue + host lower hand(s); meeting lock + ask-to-join;
  background blur + virtual backgrounds (MediaPipe, self-hosted); private chat messages;
  breakout rooms; attendance CSV; connection-quality indicator. Real-SFU E2E now also covers
  connection quality, host lower-hands and a remote peer receiving a virtual background.
  Later the same run: chat reactions + admin-pinned message, data saver (stop incoming video),
  hide self view, auto-lower hand, host controls (chat/present/reactions), PWA install, lobby
  "who's in the call", and a visual overhaul (framed stage, muted peer palette, grouped
  control bar, unified warm panels/dialogs, landing feature strip). Two real bugs found by
  E2E and fixed: camera-on-after-join black self tile (play() on srcObject swap) and early
  camera click dropped before media setup.
  UX round: "You're muted" hint (local clone of the mic, speech detector), post-call screen
  /left/:roomId with Rejoin, command palette (Ctrl/Cmd+K + More > Search all actions), lobby
  remembers camera/mic (exact saved id, falls back if unplugged), phone control bar (5 buttons;
  hand/people/activities move into More), one-time first-call tip.
  Menu simplification: the More menu is ~6 items (backgrounds, whiteboard, record, PiP, Host
  tools, Settings, search). Host tools = one dialog (permissions, lock, breakouts, attendance,
  mute all); Settings = one dialog (incoming video, self view, sound effects, shortcuts). Copy
  link lives only in the header. Phones get a 3-column tile row (hand, people, polls, react,
  transcript, audio) at the top of More.
  Sound design: `client/src/services/sound-engine.ts` renders every cue sample-by-sample in
  code (no files, no APIs): bell / marimba / FM-Rhodes / air models, 8-line FDN room reverb,
  BS.1770 loudness matching per tier (knock -20, notify -23, subtle -27 LUFS), look-ahead
  limiter at -1.5 dBFS, all in D major pentatonic. `sounds.ts` only plays: renders on first
  use, caches, pre-renders the rest in idle time, rotates 3 takes for message/reaction,
  drops repeats within 120 ms, volume slider in Settings (`ameet:sfxvol`, squared taper).
  `sound-policy.ts` decides when: join/leave chime once per 2 s burst and not at all above
  10 people; chat/reaction sounds drop to 35% while you present or speak (`setFocus` from
  RoomPage); per-category switches people/chat/social (`ameet:sfxcat`) with preview buttons
  in Settings. Knock and your own controls follow only the main switch.
  Gotcha: keep the AudioContext closing ~3s after the last cue (an always-open context
  crackles with WebRTC on Linux/PipeWire). `SOUND_WAV_DIR=dir npx vitest run
  src/services/sound-engine.test.ts` writes WAV previews; `e2e/tests/sound-design.spec.js`
  listens to real Chromium output.
  Also: npm audit fix (main's audit gate was red) and
  restored the TURN-over-TLS README section (coturn doc test was red on main).
  Next candidates: chat reactions/pins, PWA install, noise-cancellation toggle, dial-in is out
  of scope. Live captions UI is intentionally NOT coming back (decision); transcripts stay
  ephemeral (no Mongo recaps) by the same privacy decision.
- **Chat + transcription rework: COMPLETE.** All six tickets #192–#197 merged and closed
  (PRs #205, #198, #199, #200, #207, #208); prod backend deployed and healthy on the chat-
  contract build, client ships via Vercel. Benchmark artifact with per-model routing verdicts:
  `docs/model-benchmark-2026-07-30.md` (668c867). Nothing in flight.
- Pending decision (Raja): resize ameet EBS 8→16/20GB — box ~88% after bot image; AWS credits
  plan ($58.41 left, expires 2026-11-30) means resize just draws credits (~$0.70/mo equiv).
  Note: deploy-time image pruning (PR #206) relieved the immediate pressure but the box is small.
- Raja: one-click close epics #31/#33/#35/#37/#38 — all acceptance criteria merged; agent
  closing was permission-blocked.
- Remaining manual (Raja): browser-level three-path TURN force-relay verification (README);
  M9.7 / M10.12 / M12.11 manual verifies; `/journal M12` after verify.

## Status

- **2026-07-30 (evening): chat/transcription rework SHIPPED as the model-benchmark run.**
  #192 acked chat wire contract (16k reject, server-minted identity, size-weighted rate
  limit, 8s ack timeout composer) · #193 copy button · #194 background-only transcription
  (LiveCaptions deleted, `transcript-interim` removed end-to-end) · #195 icon/wording ·
  #196 pre-wrap + collapse with Show more · #197 tokenizer-based clickable links (http/https
  allowlist, token-level scheme guard). Two escalations to Opus 5 per the 3-try ladder
  (#192 test-design tail, #197 linkifier design); 15 Sol review rounds; every merge on
  READY TO MERGE + green CI. Driver infra en route: PR #203 react-router v8 migration
  (audit remediation — no clean 7.x existed), PR #206 deploy ENOSPC prune fix.
- **2026-07-23:** Discord bot v1 LIVE IN PROD, verified in Raja's guild (`/meet link` +
  `/meet create`, bot `ameet#2608`). Bot container on EC2 via `--profile bot`; secrets in
  SSM `/a-meet/prod/bot/*`. Shipped via #185/PR#187 and #186/PR#188.
- **M0–M9, M11 done; M10/M12 code-complete pending manual verify.** History: `docs/old_plan.md`.
- **Platform/infra:** strict TS, CI/CD gates (axe-core a11y + npm audit), prod deploy +
  observability (self-healing EC2, SSM, CloudWatch→SNS→Telegram), TURN over TLS.

## Architecture map

- `client/src/` — React+Vite+MUI strict TS. New-feature hooks: `useCallShortcuts`,
  `useCollab`, `useWhiteboard`, `useTalkTime`, `useRecorder`, `useHandQueue`, `useKnock`;
  blur `services/background-blur.ts` (+ `VideoEffect` / `setVideoEffect` in useMediasoup);
  MediaPipe wasm served by the Vite plugin in `client/vite.config.js`. Chat (bubbles, copy, collapse, linkify)
  `components/ChatPanel.tsx`; composer/send state `pages/RoomPage.tsx`; transcript panel
  (finals-only) `components/TranscriptPanel.tsx`; room UI `components/room/`; SFU hooks `hooks/`.
- `server/src/` — Express + Socket.io + mediasoup. Chat + transcript socket handlers
  `socket/handlers.ts`; polls/Q&A/whiteboard/recording presence `socket/collab-handlers.ts`
  (+ `poll-manager`, `qa-manager`, `whiteboard-manager`); AI notes `socket/summary-handlers.ts`
  + `transcription/meeting-summarizer.ts`; lock/knock `socket/access-handlers.ts` +
  `rooms/room-access.ts`; rate limiting `socket/rate-limit.ts`; transcript store
  `socket/transcript-manager.ts`; SFU `socket/sfu-handlers.ts`; transcription `transcription/`.
- `shared/src/` — `@a-meet/contracts` (chat ack union + transcript events in `events.ts`).
- `bot/src/` — discord.js bot workspace.
- `e2e/` — Playwright: `tests/` (SFU-off, sharded 3×; chat e2e in `chat-reactions.spec.js`)
  + `tests-sfu/` (serial).
- `deploy/` — prod scripts; TURN TLS setup + renew hook.
- `docs/specs/` — approved feature specs · `docs/agents/coder-loop.md` — review-loop convention
  · `docs/model-benchmark-2026-07-30.md` — model routing verdicts from the rework run.

## Stack & run

- MERN · strict TS (4 workspaces: server/client/shared/bot) · MUI only · Socket.io ·
  mediasoup SFU · Vitest 4 · client router: react-router v8 (`react-router` package, NOT
  react-router-dom — retired in v8).
- Ports: server 5000 · client 5173 · Mongo 27017 · mongo-express 8081.
- Dev `npm run dev` · unit `npm test` · types `npm run typecheck` · E2E in CI only.

## Key decisions (top 5)

- **Chat rework (2026-07-30): never truncate.** 16k-char cap enforced by REJECTION with a
  structured send-ack (draft kept, error shown), server-minted id/kind/sentAt, room derived
  from socket membership, size-weighted rate-limit tokens (whole serialized payload, cost
  clamped to bucket capacity — intentional), 64 KiB backstop + 128 KiB maxHttpBufferSize.
- **Linkification (#197): the whitespace-token is the unit of trust.** A token is swept for
  foreign schemes across all segments (segment boundaries = candidate terminators, by
  construction) before any candidate in it links; http/https + dotted hostname only.
- **Transcription is background-only (2026-07-30):** overlay deleted AND `transcript-interim`
  removed end-to-end; panel shows finals only.
- **Vitest-4 coverage floors are measurement-driven** (server branches 62, client 37) — do
  NOT "restore" old numbers; the meter changed, not the tests.
- **Host mute is consent-based** — server-side producer pause, no force-unmute.

## Gotchas (don't re-break these)

- **Running server tests / E2E in a sandbox that blocks fastdl.mongodb.org:** pull `mongo:7`
  with Docker, `docker cp` its `/usr/bin/mongod` out, and set `MONGOMS_SYSTEM_BINARY` to it.
  If the pinned Playwright can't find its browser, point `launchOptions.executablePath` at the
  preinstalled Chromium via a local (untracked) config override.
- **Theme radius trap:** `shape.borderRadius` is 16, so `borderRadius: 2` in sx = 32px (pill).
  Use explicit px strings for small cards.
- **E2E video sampling must use the largest on-screen `<video>`** — the hidden PiP composite
  video draws every tile and will fool colour/edge checks.
- **Heavy MediaPipe E2E flakes with many workers on a 4-core box**; run with `--workers=1`
  (CI already does).
- **Chrome's default fake mic is a sparse beep** — the muted-speech detector rightly ignores it;
  E2E for that feature launches Chrome with a speech-like WAV (`--use-file-for-fake-audio-capture`).
- **Lobby tests must clear localStorage** (remembered devices persist between tests).
- **Collab state is in-memory** (polls, Q&A, whiteboard, recorders, AI notes, lock/knocks): a
  server restart clears it and re-opens locked rooms. Intentional for now.
- **Poll/Q&A broadcasts are per-recipient** (`getRoomSockets` fan-out) — never `io.to(room)`
  a PollDto/QuestionDto, it would leak `myVote`/`mine`.
- **Camera producers use `stopTracks: false`** — mediasoup's replaceTrack would otherwise stop
  the raw camera when a background effect swaps tracks (froze remote video). Never remove it.
- **Breakout rooms are real Room docs** with `parentRoomId`; closing sets them `active:false`.
- **`useHandQueue` uses arrival sequence numbers, not `Date.now()`** — render must stay pure
  (react-hooks/purity lint).

- **A PR with merge conflicts (CONFLICTING/DIRTY) triggers NO GitHub Actions at all** —
  `pull_request` workflows build the merge commit, which doesn't exist. Checks silently show
  only Vercel. Fix: merge main into the branch; close/reopen does nothing.
- **Deploy prune is `-af` BEFORE pull** (PR #206): releases are immutable tagged `:sha` images;
  dangling-only prune never removes them (caused the 2026-07-30 ENOSPC deploy failure). The
  running container pins the rollback target through the prune.
- **npm hoisting after lockfile merges:** merging main into a deps branch then `npm install`
  keeps the OLD tree shape. Fix = delete ROOT package-lock.json + all node_modules, one clean
  root `npm install`.
- **Per-workspace `package-lock.json` files are CI cache keys** — don't delete; CI installs
  from the ROOT lockfile.
- **mongodb-memory-server first run in a fresh worktree** hook-times-out downloading the
  binary — rerun with `--hookTimeout=180000` once; not a real failure.
- **Codex sandbox can't write `.git` in worktrees** — driver does all git ops after a dispatch.
  Also: build codex prompt files and dispatch in SEPARATE Bash calls (combined heredoc+exec
  leaves codex reading stdin, 10-min hang ×2 this run).
- **Grok one-shot (`-p`) has no reasoning-effort dial**; `-c` resume + `--prompt-file` silently
  no-oped once — prefer fresh one-shot dispatches with self-contained prompts.
- **Vitest (oxc transform) is transpile-only — it does NOT typecheck.** A green test run can
  hide TS errors; always run `npm run typecheck` too.
- **Toast chat preview 2-line clamp (CallNotifications) is INTENTIONAL** — don't "fix" it.
- **Audio routing:** nothing connects to `audioCtx.destination` (AnalyserNode-only metering).
- **Instant-join marker:** `RoomGuard` checks navigation state, not identity — don't "fix" it.
- **Discord integration routes intentionally skip the room rate-limiter** (bot-key gate is the
  protection). Empty `DISCORD_BOT_API_KEY` disables the integration (all 401).
- **`iam-telegram-lambda-policy.json` incomplete vs live role** — never blind-apply.
- **Playwright "Stop presenting" matches 3 elements** — scope via `shareControl` helper.
- Secrets: git-ignored `.env` locally; SSM SecureStrings in prod. Never commit values.
