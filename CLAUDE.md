# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Chor Dai Dee is a multiplayer Big 2 card game with a React frontend and Express/Socket.io backend. The project features comprehensive statistics tracking, heuristic bot AI, a skill-based rating system, and extensive accessibility options. The project is organized as a monorepo with separate `client/` and `server/` directories.

## Development Commands

### Client (React + Vite)
```bash
cd client/
npm run dev          # Start dev server at http://localhost:5173
npm run build        # Production build to dist/
npm run lint         # ESLint checks
npm test             # Node's built-in runner over test/*.test.js (pure utils only)
npm run preview      # Preview production build
```

### Server (Express + Socket.io)
```bash
cd server/
node index.js        # Start server on port 3000
```

Tests (server, uses Node's built-in runner):
```bash
cd server/
npm test             # regression tests (bot logic, game log, replay, export, activity feed)
npm run bench        # bot self-play benchmark + behavioural metrics
npm run bench:difficulty # difficulty-tier ladder + monotonicity gate
npm run bot:rl:train # train the candidate-value policy with canonical JS rules
npm run bot:rl:bench # held-out learned-vs-heuristic evaluation
npm run bot:rl:experience # generate canonical replay rows for batched training
npm run bot:rl:generation # parallel collect, CUDA-train, paired benchmark + diagnose
npm run bot:rl:human # convert exported human games to public-state replay rows
                     # (--include-guests to add guest seats as an anonymous pool)
npm run bot:rl:gpu   # optimize replay rows with project-local CUDA PyTorch
```

Browser tests (Playwright, the built client against the real server):
```bash
npm ci --prefix e2e && (cd e2e && npx playwright install chromium)  # once
npm run test:e2e                          # both projects, from the repo root
cd e2e && npx playwright test --project=mobile -g "auto-pass"       # a subset
E2E_SKIP_BUILD=1 npx playwright test      # reuse client/dist (stale after client edits)
npm run test:ui                           # watch and step through tests
```
Each worker boots its own production-mode server on a free port with a scratch
database, so runs never touch `server/database.sqlite`. `e2e/support/server-preload.js`
is loaded ahead of `server/index.js` and is what makes a card game testable:
it rigs deals (`server.rigDeals`), makes bots pass unless `server.setBots('real')`,
and shortens the pauses between bot moves. The server itself carries no test-only
code; if one of the names the preload patches moves, fix the preload. A test
also fails on any uncaught browser error and on any exception the server logs.

Game log tooling (all off unless `GAMELOG_ENABLED=1`):
```bash
npm run gamelog:verify                              # replay every logged round
npm run gamelog:export -- --out data/ --humans-only # JSONL training shards
npm run gamelog:archive -- --out archive/ --dry-run # archival + retention
```

Note: bot logic, the game-history store, the activity feed's SQL, and the
account/rename helpers are covered by tests; the socket layer and REST endpoints
have no unit tests and are exercised by the browser suite. Tests that need
`db.js` set `DATABASE_PATH` to a scratch file *before* requiring it.

### Deployment (Fly.io)
```bash
fly deploy           # Deploy to Fly.io (requires flyctl)
fly open             # Open the deployed app
fly logs             # View production logs
```
CI/CD is configured via GitHub Actions (`.github/workflows/fly-deploy.yml`) to auto-deploy on push to `main`.

## Running Multiple Instances

The codebase supports running multiple development instances simultaneously (e.g., for testing multiplayer locally or running different versions side-by-side).

### Environment Variable Support
- **Server port**: Use `PORT` environment variable (default: 3000)
- **Client API URL**: Use `VITE_SERVER_URL` environment variable (default: http://localhost:3000)
- **Client dev port**: Use `--port` flag with npm run dev (default: 5173)

### Example: Running Two Instances

#### Instance 1 (default ports)
```bash
# Terminal 1 - Server
cd server/
node index.js                    # Runs on port 3000

# Terminal 2 - Client
cd client/
npm run dev                      # Runs on port 5173, connects to localhost:3000
```

#### Instance 2 (custom ports)
```bash
# Terminal 3 - Server
cd server/
PORT=3001 node index.js          # Runs on port 3001

# Terminal 4 - Client
cd client/
VITE_SERVER_URL=http://localhost:3001 npm run dev -- --port 5174
                                 # Runs on port 5174, connects to localhost:3001
```

### Using .env Files

**Client only.** Vite loads `.env` natively, so this works:

`client/.env`:
```
VITE_SERVER_URL=http://localhost:3001
```

**The server does not read `.env` files.** `dotenv` is not a dependency and
nothing loads one, so a `server/.env` is silently ignored — `PORT=3001` in it
will leave the server on 3000. Pass server variables inline or export them:

```bash
cd server/
PORT=3001 node index.js
# or
export PORT=3001
```

In production these come from `fly.toml`'s `[env]` block (non-secret) or
`fly secrets set` (secret), not from a file.

### Database Isolation
Each instance uses its own SQLite database:
- Development: `server/database.sqlite` (relative to each clone)
- Production: `/data/database.sqlite` (Docker volume)

This means each instance has:
- Separate user accounts and authentication
- Independent game statistics
- Isolated user preferences
- No data conflicts between instances

### CORS Configuration
The server's CORS is configured to accept connections from any localhost port in development, so no additional configuration is needed for multiple instances.

## Architecture

### Data Flow
```
Browser (React) ◄──REST API + Socket.io──► Express Server ◄──► SQLite3 DB
```

### Frontend Structure (`client/src/`)

#### Core App Files
- `main.jsx` - Entry point
- `App.jsx` - Router with routes: `/` (Login), `/lobby`, `/game/:roomId`, `/stats`,
  `/profile` (account settings; guests are redirected, having no account row).
  Every route except Login and the game sits inside the `AppShell` layout route
  (`tableV2/AppShell.jsx`), which draws the persistent tab bar around the
  screen in its Outlet.
- Socket.io connection initialized in App and passed as prop to children

#### Navigation model: tabs + stacks
Home (`/lobby`), Leaders, Activity and Stats are peer **tabs**, drawn by
`AppShell` as a bottom bar on phones and a header strip from 768px up; which
tab a pathname lights up is `utils/appNav.js` (pure, tested — drill-ins map to
the tab they are conceptually under, e.g. `/review/:id` to Activity). Everything
else outside a game is a **drill-in**: it pushes onto history and its back
arrow means `navigate(-1)`, via `hooks/useBackNavigation.js` — never a
hardcoded `navigate('/lobby')`, which is what used to send "back" from a
leaderboard player's stats to the lobby. The hook's one wrinkle: on the first
history entry (`location.key === 'default'`, a deep link or fresh PWA launch)
it replaces to a per-screen fallback instead of leaving the app (the decision
itself is `resolveBackTarget` in `appNav.js`, pure and pinned by test). Tab
roots pass `onBack={null}`, and `tableV2/BackButton.jsx` — the one back-arrow
component every screen uses — renders nothing without an onClick, so the
tab-root rule cannot be bypassed per screen (`test/navWiring.test.js` scans
for hand-rolled arrows). Actions stayed out of the tab bar: How-to-play is a
`?` button in the home header, log out lives on the Profile page
(`hooks/useLogout.js`, shared with the guest Sign-in pill), and guests get a
Sign-in pill in the home header. One screen opts out of the chrome entirely:
Lobby's post-game rematch waiting room sets `setChromeHidden` (passed through
AppShell's Outlet context) while `roomLobbyData` is live, because the player
holds a real seat server-side and a tab tap would abandon it with no
`leave_room` — the explicit Leave button must stay the only way out.

Inside a live game, the browser's Back button (and the phone back gesture) opens
the leave confirmation instead of walking out, since leaving hands the seat to a
bot for good. `hooks/useBackGuard.js` does it by stacking a second history entry
for the same URL, because the router's own blocker needs a data router.

#### Components (`components/`)
- **Game Components:**
  - `Login.jsx` - User authentication. Owns the state, validation and network
    calls for all five auth flows; `tableV2/LoginV2.jsx` only says how they look.
  - `Profile.jsx` - Account settings (rename, password, Google link/unlink),
    split the same way against `tableV2/ProfileV2.jsx`. Each card is its own form
    with its own status line, so a success in one is not read as a success in the
    one below it. Reached from the username on the home screen — the tab bar
    holds destinations only, so account concerns (including Log out) live here.
  - `Lobby.jsx` - Room creation/joining, game mode selection
  - `GameRoom.jsx` - Owns all in-game state, socket wiring and player actions,
    then hands one prop bundle to a v2 table orchestrator. It renders no table
    chrome of its own.
  - `VoiceChat.jsx` - Owns the room's WebRTC lifecycle (uses simple-peer) and
    publishes voice state upward. Renders nothing; the v2 tables draw the
    controls (`VoiceControlBubble` in the HUD, `VoiceIndicator` per seat).

- **UI Helper Components:**
  - `Stats.jsx` - Comprehensive 3-tier statistics dashboard
    - Tier 1: Basic stats (games, wins, win rate, rating, placements, penalties)
    - Tier 2: Strategic stats (lead control, head-to-head records)
    - Tier 3: Advanced analytics (decision efficiency, consistency, behavioral profiling)
    - Mode switcher for Short vs Standard game stats

#### The v2 UI (`components/tableV2/`)

The whole client renders in one design system, defined by `theme/tableTheme.js`
(the standard felt-and-gold tokens and `useTableTheme`) and the `cdd*` keyframes
in `index.css`. There is no second, older UI: the legacy green/white Tailwind
screens were removed when desktop moved to v2.

The split is by **composition, not design**. `hooks/useMediaQuery.js` is the one
place breakpoints are defined — `useIsDesktop()` (768px width) picks the
composition, and `useIsShortViewport()` (760px height) switches the mobile table
to its compact layout tier for viewports with mobile-browser chrome visible.
There is deliberately **no second width breakpoint**: the desktop table used to
drop its rails below 1024px and fall back to the mobile affordances, which was a
third composition to keep honest. The rails are gone, and what replaced them
fits at 768px.

- `GameTableMobile.jsx` / `GameTableDesktop.jsx` - the two in-game orchestrators.
  They take an **identical prop bundle** (built once in `GameRoom.jsx`) and share
  every leaf component; only the arrangement differs. Mobile is a full-bleed
  stack. Desktop spends its extra room on the table rather than on chrome:
  - Opponents' hands are drawn as **fans of real cards** (`OpponentFanSeat`),
    one back per card held and no number — how close a seat is to going out is
    a shape rather than a digit. Spectators see the same fans face-up, from
    `spectatorHands`. The phone keeps `OpponentSeat`'s count badge.
  - The scoreboard is `ScoreCorner`, a corner panel that expands on hover (or
    click) to add cards left, Bot/rank and points-to-threshold. It replaced a
    244px rail, and it is why `HudBar` takes `showInfo={false}` on desktop —
    there is nothing left for the Info layer to reveal. It sits **top-left**,
    under the room block, leaving the right corner to the voice/spectator/
    settings cluster; both in one corner made that side read as the busy one.
    That is also why it is its own layer at `DESKTOP_LAYOUT.scoreboard.top`
    rather than part of the HUD row — it has to drop below whatever HUD block
    shares its corner.
  - The round log is `RoundLogDrawer`, a right slide-in opened by clicking the
    pile, in place of a permanent 304px rail.
- `fanGeometry.js` - the fan's geometry as pure functions of card count and
  available height, so its constraints are testable without a DOM
  (`test/desktopFan.test.js`). The side seats' step **compresses** when the band
  is short rather than letting a 13-card fan overflow onto the pile. A rotated
  card's vertical extent is the card's *width*, and its cards are placed by
  their centres — placing them by the unrotated box bleeds them past the width
  their seat reserved.
- `layout.js` - `MOBILE_LAYOUT` / `MOBILE_COMPACT_LAYOUT` / `DESKTOP_LAYOUT`:
  seat placements, pile frame and scale, banner placement, hand geometry caps.
  The v2 table was built with these offsets inline for a ~390x844 phone; they
  live here now so a second composition does not mean a second set of
  components. The compact tier (picked by `useIsShortViewport()`) shifts seats
  and pile up and shrinks the pile so the table also fits ~650px-tall
  viewports; the pile frame is anchored top *and* bottom (`maxHeight` restores
  the tall-viewport look) so it can never extend under the bottom controls.
  On desktop, `DESKTOP_UPPER_RESERVE` is the band at the top of the table area
  that the top seat and the corner scoreboard occupy; the side seats and the
  pile are centred in **what is left**, rather than each carrying its own offset
  from the viewport edge, so the composition holds at any height.
  The status banner renders in the bottom stack's normal flow on both tables
  (`placement=null`), so it cannot collide with the pile. **Every leaf still
  defaults to the mobile values**, so a component rendered without a placement
  prop looks exactly as it did before desktop existed.
- `RoundLogRows.jsx` - the log rows, shared by the mobile sheet
  (`RoundLogSheet`) and the desktop drawer (`RoundLogDrawer`) so the two can't
  drift.
- `RankPromotionSplash.jsx` / `RankBadge.jsx` - the promotion celebration, shown
  **before** the final scoreboard on a game a player ranked up (or completed
  placement) in. The badge is an SVG hex shield in the rank's colour, never a
  glyph, for the same reason `SuitWatermark` is.
  The ordering is the whole design problem: the server cannot know a rank until
  the game-over stats transaction, so `game_over` is emitted several hundred ms
  *before* the rank is decided. It therefore carries `pendingRankFor` - the seats
  a `rank_update` is coming for - and `GameRoom` holds `GameOverV2` back until
  that seat's result arrives or `RANK_RESULT_GRACE_MS` expires
  (`utils/rankSplash.js`, which owns every rule here and is the tested part).
  Consequences worth keeping straight: `rank_update` is emitted for **every**
  eligible seat, including the common no-change case, because that is the signal
  to stop waiting; only upward moves get the splash, a demotion keeps its toast;
  and a reconnect replays both events, so the splash is fired at most once per
  `gameId` via sessionStorage.
- `suitShapes.jsx` - the four suit paths, shared by `SuitWatermark` and the card
  back (`CardBackGlyph`).
- `SuitWatermark.jsx` - the oversized faded suit shapes every v2 screen
  background uses, drawn as **SVG paths, never text glyphs**. iOS resolves
  ♠ ♥ ♦ ♣ to Apple Color Emoji, and a colour font ignores `color` - as text
  these rendered on iPhone as full-opacity black and red emoji on top of the
  page. Anywhere a suit *must* stay text (card pips, hand-type chips) the
  symbol carries the U+FE0E text-presentation selector for the same reason;
  `SUIT_SYMBOLS` in `theme/tableTheme.js` is the canonical copy.
- `ScreenShell.jsx` - the shell every scrolling v2 screen sits in, and the one
  rule it exists to enforce: **the box carrying a screen's backdrop is never the
  box that scrolls.** It renders a non-scrolling root (the caller's position and
  height, plus `overflow-hidden`, carrying the base gradient) with the scroller
  as a child, and the backdrop layers as the scroller's *siblings*.
  Painted onto the scroller instead, the backdrop is sized to the scroll port -
  one viewport - while the content inside is `min-h-full` and free to be taller.
  Past one viewport the vignette tint (`inset-0`, so also one viewport) stops,
  *and* the base gradient starts tiling a second copy, because
  `background-repeat` defaults to `repeat` and a gradient is an image like any
  other. Both land on the same line and drew a hard horizontal seam across every
  screen long enough to scroll. The root's `overflow-hidden` is the other half:
  the glow and watermarks bleed past both edges on purpose, and on a scroller
  that bleed is horizontally *scrollable* rather than clipped - a per-screen
  `overflow-x-hidden` used to suppress it, and two of the ten screens had
  forgotten it.
  Ten screens go through it: `LoginV2`, `StatsV2`, `ActivityFeedV2`,
  `LeaderboardV2`, `ProfileV2`, `AvatarPickerV2`, `GameReviewV2`, `TrainingV2`,
  `WaitingRoomV2`, `GameOverV2`. `client/test/screenShellInvariant.test.js`
  fails if an eleventh screen rolls its own `overflow-y-auto`.
  Two consequences worth keeping straight: the caller supplies the root's
  position *and* a definite height, because two position utilities on one
  element are resolved by the cascade rather than by the order they are written
  in - a `relative` hardcoded in the shell silently outranked the `absolute` the
  waiting room passes. And because the backdrop no longer scrolls, a watermark
  placed below the fold can no longer be reached at all, which is why the lower
  one sits at `top: 460` on every screen rather than tracking content length.
  `ScreenBackdrop` (same file) is the tint + glow + watermark trio; it reads the
  theme itself, so a screen passes only its two suits, and `tint={false}` where
  it wants no vignette.
- `AppShell.jsx` - the layout route around every screen outside a game: the
  persistent tab bar (phone) / header strip (desktop) plus an Outlet the
  screens render into. The bar is the last row **in normal flow** of a
  full-height column, never `position: fixed` — the fixed version was measured
  landing one `safe-area-inset-top` above the physical bottom edge in the
  installed iOS PWA. See `docs/IOS-PWA-LAYOUT.md`, required reading before
  moving anything to a screen edge. Because the bar owns the bottom safe-area
  inset, the screens inside it use plain fixed bottom padding, never a
  safe-area calc — no `pb-safe-*` helper. `safeAreaHelpers.test.js` is a
  general orphan check on the safe-area helpers, so it would catch a screen
  referencing one that has been deleted. Also exports `NavIcon`, the stroke
  icon set the home header reuses.
- `HomeScreenV2.jsx` - the home screen. The logo is a corner mark, not a hero:
  the page opens on identity + the one button that starts a game, then a single
  Live/Recent switch over one hairline-separated list (joinable rooms in
  progress / finished games, the latter expanding in place via
  `GameSummaryCard`) instead of a stack of panels. Destinations live in
  AppShell's tab bar; this screen keeps only what is about *it* — the
  How-to-play `?`, the avatar/profile header, a guest's Sign-in pill. Still a
  hand-rolled **column shell** (non-scrolling backdrop root over a `flex-1
  min-h-0` scroller), the split ScreenShell enforces elsewhere.
- `GameSummaryCard.jsx` - one finished (or abandoned) game, expandable in place.
  Drawn by both the Activity feed and the home screen's Recent list, from the
  same `/api/activity` row via `utils/gameSummary.js`'s `buildGameCard` (pure,
  tested). The two surfaces request the *identical* row — home just asks for
  four — but home used to remap it into a legacy Tailwind score dialog, which
  silently dropped deal strength, rounds won, duration, the timestamp, the
  highlights count and the whole abandoned-game treatment, and was the last
  screen outside the v2 look. The `variant` is only the **collapsed header**:
  `feed` is a bordered card with the mode/QUIT/PRIVATE chip row, `compact` is a
  hairline row in the home shell whose meta line names the opponents ("beat Bot
  3, Bot 4") instead of the duration — home queries `status=completed`, so QUIT
  and PRIVATE could never fire there and a mode chip would repeat the "Short ·"
  already leading its line. The **expanded body is unconditional and shared**:
  standings, deal strength, `RoundReviewPanel`, and the route into
  `GameReviewV2` — that is the part that drifted, so nothing may branch on
  variant inside it. It is a div with hand-built button semantics, never a
  `<button>`: the expanded body contains buttons of its own. Expansion state is
  the parent list's (an accordion) and the review is fetched on expand by
  `hooks/useRoundReviews.js`, shared by both containers.
- `useHandGeometry.js` (in `hooks/`) - card size and overlap for the hand fan.
  Type scales only *above* the 75px mobile card (`typeScale`), so no mobile
  width can be altered by a desktop change.

#### Contexts (`contexts/`)
- `SuitColorContext.jsx` - Manages 2-color vs 4-color deck modes
- `VoiceContext.jsx` - Manages WebRTC connections and voice state
- `UserPreferencesContext.jsx` - User preferences with server sync
  - Four-color deck mode toggle
  - Auto-pass toggle
  - Syncs with server-side user_preferences table

#### Utils & Constants
- `handFinder.js` - Hand detection and validation, backing the quick-select
  chips in `tableV2/ControlsRow.jsx`
- `gameModes.js` - Game mode definitions (Short: 50pts, Standard: 100pts)
- `timeAgo.js` - Compact relative-time labels ("7mo ago"), shared by the
  activity feed and the home screen's recent-games list
- `gameSummary.js` - `buildGameCard`, the one derivation of an `/api/activity`
  row into what `tableV2/GameSummaryCard.jsx` draws, plus the pure formatting
  that copy needs (`formatDuration`, `ordinalSuffix`, `pluralize`). Both
  surfaces consuming that row build their view model here, which is what stops
  them interpreting it differently again. `when` is guarded on `nowTs`: this
  module is pure, and `timeAgo` against an undefined "now" renders the literal
  string "NaNy ago" rather than throwing.
- `joinErrors.js` - Pure predicate deciding whether a `join_room` error is
  worth a toast (the lobby's reconnect probes also miss with "Room not found")

### Backend Structure (`server/`)

#### Core Server Files
- `index.js` - Express server with REST endpoints and Socket.io event handlers
- `db.js` - SQLite database layer with comprehensive schema
- `username.js` - The username and password rules, shared by registration, the
  Google signup flow and the profile rename. They used to live inline in two
  endpoints and nowhere at all in a third, so which rules applied depended on
  which door you came through. Reserves the `Guest_` prefix: guest seats are
  auto-named `Guest_1234` and recorded in `game_participants` with a NULL
  `user_id`, sharing the `UNIQUE(game_id, username)` key with account rows, so an
  account allowed to hold that shape could collide with its own history on
  rename (and impersonate a guest besides).
- `gamelog.js` - Append-only game-history store for offline ML, in its own
  `gamelog.sqlite`. Every write is guarded so a store failure can never surface
  to a player or abort a round.
- `gamelogRecorder.js` - Glue between gameplay and the store; resolves seated
  players to account ids for attribution

#### Game Logic Modules (`game/`)
- `RoomManager.js` - Room creation, player management, game state, reconnection handling
- `Big2Rules.js` - Hand validation and comparison logic
- `Deck.js` - Card deck (ranks: 3→2, suits: Diamonds < Clubs < Hearts < Spades)
  (display can be remapped per-viewer; see the Pusoy Dos lens)
- `BotLogic.js` - Heuristic AI with decision reasoning. See
  `docs/BOT-HEURISTICS-REVIEW.md` for the design rationale.
  - **Retention-cost scoring** - every heuristic is denominated in one currency:
    a convex per-card cost (`RANK_RETENTION_COST`) for giving up a card,
    discounted by game phase and by combination size. Adding a new rule means
    pricing it against that scale, not inventing a fresh bonus magnitude.
  - **Separate lead and response scoring** (`scoreLeadMove` / `scoreResponseMove`).
    Most historic bot bugs were lead heuristics leaking into responses.
  - **Price of the trick** - a card is spent only when the lead it buys is worth
    more than the card (`evaluateTrickValue`, `shouldStrategicPass`)
  - "Poker First" hand organisation - preserves strong 5-card hands.
    `comboBreakPenalty` prices the **combination destroyed**, never the rank of
    the card pulled out of it: a flush is equally wrecked whether it is broken
    with its 8 or its Ace, and that card's rank is already charged in full by
    `moveRetentionCost`. Scaling by the departing card made the cheapest card
    the cheapest way to wreck the hand, so the model would break a flush to lead
    a pair. See `docs/BOT-HEURISTICS-REVIEW.md` § 16.
  - **A full house is never built out of a second triple** - `organizeHand`'s
    greedy five-card pass skips a full house whose *pair* half comes from a rank
    the hand holds exactly three of, so two triples stay two triples. Without
    that guard `organized.triples` came back empty in exactly those hands, and
    `comboBreakPenalty` then charged every alternative - including leading either
    triple whole - for breaking a combination that only existed because a triple
    had been dismantled to build it. The organizer's pick was the one move paying
    nothing, so it was scored twice. See `docs/BOT-HEURISTICS-REVIEW.md` § 17.
  - **2s are never "locked" in a combination** - `standaloneControlSurcharge`
    charges back the `COST_WEIGHT_BY_SIZE` discount for 2s, which can always be
    pulled out and played as an unbeatable single. Without it the bot dumped 2s
    inside full houses and quads (23.5% of all 2s played, now 12%). Lifts once
    `roundLostness` fires. See `docs/BOT-HEURISTICS-REVIEW.md` § 14.
  - **Phase is deliberately own-hand-only** - `getGamePhase` ignores opponents
    on purpose; it prices *our* control to *us*. Making it track the leader was
    measured and cost 3pp of win rate (§ 13). Round-ending risk is a separate
    question, answered by `dangerLevel` and `roundLostness`.
  - **Penalty-tier awareness** - `roundLostness` reads opponents' card counts to
    detect a round that cannot be won; once it fires, `penaltyTierValue` prices
    ducking under the 10-card (2x) and 13-card (3x) scoring tiers. Round points
    count *cards, not ranks*, so in a lost round retention cost is pricing an
    asset that no longer exists. Worth -0.069 round points per round (3.2 sigma).
  - **Opponent modelling** - `buildOpponentModels` replays the round's
    `trickHistory` (maintained by RoomManager, survives trick boundaries) to
    infer what each opponent cannot beat, and stops trusting that read once an
    opponent shows they pass strategically
  - **Per-bot personality** - `getBotProfile` derives stable variability,
    patience and aggression from the bot's name; `pickScoredMove` samples near
    the top move rather than always taking the argmax, so bots at one table do
    not play identically. Bots with no profile are fully deterministic.
  - **The heuristic is no longer the live policy.** Production runs the promoted
    generation-14 PPO actor (`fly.toml` sets `BOT_POLICY = "ppo"`), selected per
    room by `BotPolicy.createBotPolicy()`. Inference is pure JavaScript, so Fly
    needs no Python, CUDA or GPU. Setting `BOT_POLICY` back to `heuristic` and
    `COACH_POLICY` back to `move_quality` is a configuration-only rollback.
    An *earlier* advanced bot — a PPO network served by a Python worker — was
    removed for erroring on Fly.io and falling back to the heuristic anyway;
    `SOURCE.BOT_FALLBACK` is the one genuine fossil of it, reserved so old tapes
    decode and written by nothing. `bot_ppo` and `advanced_bots` are not
    fossils: they are written on every production game.
- `BotPolicy.js` - Chooses what plays a bot seat and how hard it tries.
  `createBotPolicy({ mode, difficulty })` returns one object exposing `getMove`,
  `profileFor` and its own provenance (`occupant`, `policyGen`, `policyRef`,
  `difficulty`); a Room snapshots exactly one, so nothing can dispatch on a
  different policy from the one it records. See `docs/BOT-DIFFICULTY.md`.
  - **Difficulty is one dial: the softmax temperature the PPO actor is sampled
    at.** `competitive` (the default) is argmax and byte-identical to the
    pre-difficulty bot; `balanced` and `casual` sample at rising temperature.
    Measured against a fixed full-strength reference seat, the three tiers give
    that reference 25% / 33% / 40% of rounds. Temperature below ~2 is
    indistinguishable from argmax, and the heuristic is only ~1.4pp weaker than
    PPO, so neither is a usable "easy" setting — both were measured, not assumed.
  - **`sample: true` also disables PPOBot's heuristic-override guard**, because
    `PPOBot` gates it on `!sample`. Deliberate: the guard pulls near-tie
    deviations back to the heuristic move, which is exactly what produces the
    weakening. It is worth ~0.1pp, so nothing is lost. Do not decouple them
    without re-running `npm run bench:difficulty`.
- `BotContext.js` - Builds the observation a bot reasons over. Shared by live
  play, the self-play benchmark, and the game-log replayer so all three see
  identical features. Takes plain seat-indexed state, never a Room.
- `PPOModel.js` / `PPOBot.js` - The live learned policy. Variable-action
  actor/critic over server-generated legal candidates, sharing `RLValueBot`'s
  `decisionOptions` encoder so live play, replay and grading see identical
  features. `PPOBot` takes `{ sample, temperature, overrideMargin }` — the knobs
  the difficulty tiers are built from.
- `RLValueModel.js` / `RLValueBot.js` - Experimental variable-action value
  policy, and the canonical candidate encoder the PPO path also uses. Server-
  generated legal candidates are scored from public information, with a
  margin-gated heuristic fallback. Training and promotion instructions are in
  `docs/RL-VALUE-BOT.md`; the value policy is a training/benchmark path and a
  distillation teacher, not the live bot.
- `TapeCodec.js` - Game-log encodings: 52-byte deal blob, 52-bit card masks
  (built with BigInt - JS bitwise operators truncate to 32 bits), action/source
  /flag codes, `think_ms` clamping
- `GameTape.js` - In-memory per-round tape buffer held by each Room
- `Replayer.js` - Reconstructs full game state from a logged tape using the same
  Big2Rules the server plays with, so training features cannot drift from the
  live rules
- `Scoring.js` - Winner scoring calculation with penalty multipliers
- `RatingSystem.js` - OpenSkill-based rating system
  - Formula: Display Rating = 1200 + (mu - 3*sigma) * 40
  - Updates based on game placement (not just win/loss)
  - Only updates ratings for human players
- `PublicRank.js` - The seven coarse tiers, and the only translation of the
  shadow OpenSkill estimate into something a player sees. Three separate rules
  that are easy to conflate:
  - **The settled ladder** (`PUBLIC_RANKS.entryScore`, read via
    `rankIndexForShadow`) governs the promotion and demotion series, on the real
    conservative `mu - 3 * sigma`. Its thresholds are fitted to a player whose
    sigma has decayed to ~4, which takes 50-100 games.
  - **Placement has its own ladder** (`placementRankIndex`,
    `PLACEMENT_ENTRY_SCORES`), because it fires at 5-10 games with sigma still
    at 7.5-7.9, where `3 * sigma` is a flat ~420-point tax - three whole tiers -
    on nothing but being new. Measured, a player winning 55% of games landed in
    Iron half the time and Platinum was unreachable. Placement therefore scores
    mu at `PLACEMENT_REFERENCE_SIGMA`, which also stops the tier depending on
    whether calibration happened to take 5 games or 10. Re-fit the entry scores
    and the reference sigma together, never one alone.
  - **A rank is per game mode; calibration is not.** `rating_mu` lives in
    `stats_short` / `stats_standard`, but `bot_calibration` is one row per
    player, so finishing placement in one mode used to place the other off a
    row one game old - which tops out below the Bronze line, making every
    player's second mode a guaranteed Iron. `MIN_PLACEMENT_MODE_GAMES` is the
    second gate. Anything reading a rank must read it for the mode in hand;
    `join_room` hardcoded `'standard'` and showed Short players the wrong badge.
- `DealStrength.js` - Scores a 13-card deal before play, so stats can separate
  card luck from skill. Control (2s/aces/kings) against the plays needed to shed,
  mapped to five tiers with a measured win-rate baseline. See
  `docs/HAND-STRENGTH-STATS.md`; regenerate the constants with
  `node test/dealStrength.bench.js`.
  - Deliberately separate from `DecisionAnalyzer.calculateHandStrength`, which
    scores *partial* hands mid-round and is entangled with hand size by design.
  - `rank` is derived from all four hands and must never reach a client
    mid-round - it leaks opponents' holdings. It surfaces in exactly one place:
    the game-over screen's "Deal luck by round" grid, fed by
    `Room.describeRoundReview()` (accumulated in `dealHistoryByName`, name-keyed
    and reset at `roundNumber === 0` like `roundsWonByName`). That method has
    one caller, the game-over handler, and is deliberately absent from
    `getGameState()` and `round_over`. The grid is primarily a
    *scoreboard* - points per round, winner's cell accent-tinted, Total column -
    with the deal percentile under each score as context, colour-banded on that
    percentile (67+ / 34-66 / under 34) rather than on rank, which is relative
    and would paint the best of four bad hands as a good one. An unscored round
    is `null`, never 0. The standings rows show the mean percentile. **Not a tier label** - averaged over a game, rounding the tier
    index prints "Average" 77% of the time and can never print the outer two,
    which is measured in `docs/HAND-STRENGTH-STATS.md`. **Edge is never shown
    per game** - at six to ten rounds it is noise, and it needs 50
    (`MIN_ROUNDS_FOR_EDGE`).
  - Bots do **not** use it: feeding own-hand strength into bot scoring was
    measured and made play worse. A *relative* signal (`BotLogic.roundLostness`)
    did work and shipped instead. See `docs/BOT-HEURISTICS-REVIEW.md` §§ 11-12.
- `DecisionAnalyzer.js` - Advanced analytics engine for Tier 3 stats
  - Hand strength calculation
  - Decision quality evaluation (optimal/suboptimal/risky)
  - Player archetype detection (Aggressive, Conservative, Balanced, Adaptive)
  - Lucky vs skilled win distinction
- `GameModes.js` - Game mode configuration (SHORT: 50pts, STANDARD: 100pts)
- `MoveQuality.js` - Grades one decision by ranking every legal option in
  BotLogic's cost model. `rankOptions` is the shared primitive: `evaluateMove`
  finds the played move inside the ranked list, and the coach takes the top of it.
- `MoveReview.js` - Picks the handful of graded decisions worth showing a person,
  as named situations (`missed_win`, `blunder`, `found_forced_win`, ...)
- `Coach.js` - The owl coach. **Decides nothing of its own**: a hint is the top of
  `MoveQuality.rankOptions`, and a live note is `MoveReview.classify` run on the
  grade RoomManager already computes for every human move. Sharing both means the
  coach can never recommend a move it would then call a mistake, and a mistake
  called out at the table is the same one the post-game review lists.
  - Live grading has **no outcome and no opponent hands**. `classify` is passed
    `outcome: null`, which drops the two gamble kinds (the trick has not resolved
    yet); the observation carries opponents' card *counts* only, so a hint can
    only ever be derived from what the player can already see.
  - **Coach prose never names a suit.** The Pusoy Dos lens remaps suits per
    viewer, so a server string saying "the 5 of diamonds" would be wrong for half
    the table. Moves are described in ranks and shapes ("the pair of Jacks");
    the client draws the cards themselves with the lens-aware `PileCardGlyph`.
    Pinned by test in `test/coach.test.js`.
  - Corrections are unlimited; praise is rationed to `COACH_CREDITS_PER_ROUND`
    (RoomManager) so the owl does not applaud every good move.

### REST API Endpoints

#### Authentication & User
- `POST /api/register` - User registration
- `POST /api/login` - User login
- `POST /api/auth/google` - Google sign-in; unknown Google accounts get
  `needsAction` and choose between creating an account and linking one
- `POST /api/auth/google/register` / `POST /api/auth/google/link` - the two
  arms of that choice

#### Account (profile page)
There are no sessions or tokens in this app — the client holds `{id, username}`
in localStorage — so **every account mutation carries its own proof of ownership
in the body**: the current password, or a Google ID token whose `sub` is already
on the row. The second form exists because a Google-only account has no password
to offer and would otherwise be locked out of its own settings.
- `GET /api/account/:userId` - username, whether a password exists, whether
  Google is linked. The email is **masked** here, since this GET is
  unauthenticated like `/api/preferences/:userId`.
- `POST /api/account/:userId/username` - rename + history backfill (below)
- `POST /api/account/:userId/password` - set a first password or change one.
  An account that *has* a password must prove it with that password, never with
  a Google token — otherwise linking Google would be a way to take over an
  account whose owner only wanted it as a second way in.
- `POST /api/account/:userId/google/link` - link from inside a session. Proof is
  the password specifically: the token being linked proves nothing about this
  account yet.
- `POST /api/account/:userId/google/unlink` - refused unless a password is set,
  or you would clear the account's only credential.

#### Statistics
- `GET /api/stats/:username` - Basic user stats
- `GET /api/stats/:username/detailed` - Detailed stats with mode filter (short/standard)
- `GET /api/stats/:username/rounds` - Recent round history
- `GET /api/stats/:username/head-to-head` - Head-to-head records vs other players
- `GET /api/stats/:username/tier3` - Advanced analytics (Tier 3)
- `GET /api/stats/:username/hand-strength` - Deal strength vs. outcome. Returns
  four scopes (`all`, `vsBots`, `vsCasualBots`, `vsHumans`) so beating bots and
  beating humans stay distinguishable — and so rounds against deliberately
  weakened bots do not silently inflate the `vsBots` baseline, which exists
  precisely so farming bots does not read as general strength. The client only
  offers the fourth chip once there are rounds in it. Each carries a per-tier
  win rate against the baseline,
  "Edge" (results minus what the deals were worth) and its confidence interval.

#### Preferences
- `GET /api/preferences/:userId` - Get user preferences (includes the chosen avatar)
- `POST /api/preferences/:userId` - Save user preferences

#### Avatars
- `POST /api/avatar/:userId` - Save the avatar picked in the Avatar Picker.
  Kept separate from the preferences POST so the periodic preference sync can
  never overwrite an avatar with a stale value. The emoji is validated against
  `server/avatars.js`.
- `GET /api/avatars?usernames=a,b,c` - Batch lookup keyed on **username**, since
  a username is the only identifier a client has for the other players at its
  table. Names with no chosen avatar are omitted from the response and the
  client falls back to a deterministic name-derived avatar (bots, guests, and
  anyone who never opened the picker).

### Socket.io Events

#### Client → Server
- `join_room` - Create/join a room
- `set_game_mode` - Set game mode (short/standard) before starting
- `start_game` - Begin game (auto-fills bots if < 4 players)
  Bot strength is automatic: the server averages every human player's saved
  placement calibration and snapshots that policy for the complete game.
- `set_max_bots` - Host-only, waiting-only. Pins the room to the strongest tier
  instead of the roster average, **and drops the hidden persona**: with
  `forceMaxBots` on, `Room.personasEnabled()` is false and every bot seat —
  roster and mid-game replacement alike — is dealt `classic`. `competitive` is
  argmax, but `BotStyle` shifts the logits *before* that argmax, so a persona
  seat will play a move the actor did not rate highest; the ceiling is the one
  place that trade is wrong. Keyed on the `forceMaxBots` flag, never on
  `difficulty === MAX_BOT_DIFFICULTY` — that string is also
  `DEFAULT_BOT_DIFFICULTY`, so it would strip personas from every bare
  `new Room()`. Worth +0.43pp ± 0.09pp of reference win rate, paired over 96k
  rounds per lineup (`npm run bench:maxbots`).
  These games **count toward placement**. `Room.recordsPlacementEvidence()` is
  true on `adaptive` and on `forceMaxBots`, never on the weakened tiers;
  `Room.placementOutcomeCounts()` is true only on `adaptive`, and rides through
  to `summarizeEvidence` as `outcomeCounts`. The split exists because
  `outcomeSkill` is table-relative — finishing 3rd against the strongest bots is
  not evidence of playing worse — so a Max Bots game buys real placement
  progress from its rounds while only decision quality (opponent-independent,
  0.7 of the weight) moves the skill estimate. The public rank was never
  suspended: `competitive` bots are `DEFAULT_MU`, the highest-rated bot seat, and
  `updatePublicRank` consults `placementMatchesComplete` only while a player is
  still unplaced.
  The activity feed's "MAX BOTS" chip is the only
  *per-game* difficulty label anything shows a viewer; the hand-strength stats'
  "Easy bots" scope also reflects difficulty, but as an aggregate over rounds
  that never names a game or a tier.
- `play_card` - Submit a hand
- `pass_turn` - Pass current turn
- `next_round` - Start the next round after round ends
- `get_room_state` - Request current room state (for reconnection)
- `set_coach` - Turn the coach on/off for this seat (re-sent after reconnect,
  since the server keys it on player id)
- `coach_hint` - Ask what to play. Read-only, and answered only for the asking
  seat on its own turn.

#### Server → Client
- `room_update` - Room state changes (players joining/leaving)
- `game_started` - Game has begun
- `hand_update` - Player's hand cards
- `game_update` - Game state changes (plays, turns, etc.)
- `round_over` - Round has ended with scores
- `game_over` - Game has ended with final results. `pendingRankFor` names the
  seats a `rank_update` is still coming for; their clients hold the scoreboard
  back for it.
- `dragon_win` - Dragon detected, instant game win (Hong Kong variation).
  Carries `pendingRankFor` too — a dragon ends a game and moves ranks like any
  other ending.
- `rank_update` - One seat's public rank after the game, to that seat only:
  `{ change, rank, previousRank }`. Emitted for every eligible human even when
  `change` is null, since it is also how the client learns to stop waiting.
  Stored on the room (`lastRankResults`) and replayed after `game_over` on every
  reconnect path, or a player who refreshes onto the game-over screen waits out
  the client's grace period for a result that already happened.
- `coach_hint` - The coach's suggested move + reasoning (to the asker only)
- `coach_note` - The coach's unprompted reaction to the move just made (to the
  player who made it only)
- `reconnected` - Client successfully reconnected
- `error` - Error messages

### Game History Store (ML)

Separate from `database.sqlite`. Records the deal, the seating, and the ordered
actions; every intermediate state is re-derived by replay rather than stored.
Keyed on **seat index, not socket id** - socket ids change mid-game on
reconnect and on bot/human swaps. See `docs/GAME-STATE-HISTORY-STORE.md`.

Tables: `mlog_game`, `mlog_seat` (occupancy segments), `mlog_round` (deal +
outcome labels), `mlog_action` (the tape).

Bot difficulty is recorded, not filtered out: `mlog_seat.difficulty` per seat
and `mlog_game.weakened_bots` per game (one weakened seat taints the whole
game's labels, since round utility is zero-sum). Games against easier bots are
still real data - the human moves in them are genuine human decisions and the
bot rows are valid league opponents. What is biased is the *outcome label*, so
the exporters emit everything by default and offer `--competitive-only` for the
clean subset. Labelling is the irreversible half; a filter can be applied later,
but data exported without provenance can never be sorted out.

**`gamelog.js` has no automatic migration.** `createSchema` only runs
`CREATE TABLE IF NOT EXISTS`, which is a no-op on an existing database, and
every write is wrapped in `guard()` - so a column added to the `SCHEMA` array
alone would leave production silently failing to record seats, with the error
caught and logged rather than raised. Anything added to a table after its first
release must also go in `ADDED_COLUMNS`. `test/gamelogMigration.test.js` builds
a v1 database on disk and asserts a real write survives.

Recording requires `GAMELOG_ENABLED=1` (there is no per-player opt-out).
Unsetting it is the kill switch.

Guest seats are recorded like any other - the tape is keyed on seat, not on who
occupies it - but anonymously: `occupant` is `guest`, with no `subject_key`,
`user_id` or rating. They are therefore selectable for training only as one
undifferentiated pool, via `--include-guests` on either human converter (off by
default). Their round labels are load-bearing regardless of whether you train on
them, because a four-seat zero-sum utility cannot be reconstructed without them.

### Database Schema

#### Activity Feed Tables
- `game_history` - One row per game, `status` in `completed` / `abandoned` /
  `in_progress`. A game is opened `in_progress` by `start_game` and reaches a
  terminal status two ways: `completed` at game over, or `abandoned` via
  `recordAbandonedGame()` (`index.js`) when the room is destroyed mid-play —
  the inactivity sweep, or the last human walking out. `in_progress` is
  therefore a *live* game and no feed filter selects it; a row stuck there is a
  bug, and `db.sweepAbandonedGames()` converts any survivors at boot.
  `bot_difficulty` is the frozen tier the game's bots ran, written from
  `room.botPolicy.difficulty`. The feed renders one thing from it — a gold
  "MAX BOTS" chip on games pinned to the ceiling that actually seated a bot —
  and never anything about Adaptive, whose strength is a hidden per-player
  calibration the public feed must not publish. `getActivityFeed` selects
  `page.*`, so **every column added to this table ships to every client** unless
  it is explicitly stripped from the row mapper, as `bot_difficulty` and
  `participants_json` both are; the derived `max_bots` boolean is what the
  endpoint publishes instead. Nothing continuous may be stored here. Its
  `ALTER TABLE` is deliberately issued inline in `db.serialize()` rather than
  from a `PRAGMA table_info` callback like its four neighbours — `saveGameHistory`
  names the column unconditionally, so losing the boot race would throw and roll
  back the opening `game_participants` rows rather than merely drop a badge.
  See `docs/BOT-DIFFICULTY.md`.
  Note this table, `game_participants` and `game_round_review` store the
  **username**, not just the id — they are the only three places in the schema
  that do, and therefore the only three a rename has to backfill
  (`game_round_review` holds it as a JSON *key*, so `db.renameUser` rewrites
  those blobs row by row rather than with an UPDATE) (`db.renameUser`, one transaction with the
  `users` update). Everything else — every `stats*` table, `round_stats`,
  `head_to_head_stats`, `placement_history`, the avatar lookup, the leaderboard —
  keys on `user_id` and joins the name at read time, so it follows a rename for
  free. The ML game log stores no username at all. A rename that landed in
  `users` but not here would be worse than one that never happened: the stale
  rows become indistinguishable from another player's.
- `game_round_review` - The game-over round-by-round review (per seat, per
  round: deal percentile, rank, points, cards left, winner flag), stored as
  versioned JSON so the activity feed can show the same summary the players saw.
  Deliberately **not** a column on `game_history`: `getActivityFeed` selects
  `page.*`, so anything there ships to every client on every page. Served by
  `GET /api/games/:gameId/round-review` and fetched only when a card is
  expanded — on the activity feed and the home screen's Recent list alike, both
  via `hooks/useRoundReviews.js`, which caches per game id so reopening a card
  is free while that screen stays mounted (the cache does not survive
  navigation). Covers every seat including bots and guests, which is why
  `round_stats` cannot serve it — that table holds registered humans only.
  Games predating it have no row; the endpoint answers 200 with null and the
  feed keeps its plain standings, since nothing can reconstruct the deals after
  the fact.
- `game_participants` - Who was in each game. Abandoned games carry rows too
  (scores at the moment the game died) but with a **NULL `final_placement`**,
  since an unfinished game has no standings. Anything reading placements must
  filter `final_placement IS NOT NULL` rather than assume abandoned games have
  no rows.
  Abandoned rows are attributed to whoever *owned* each seat, not to whoever sat
  in it at teardown: leaving mid-game swaps the seat for a bot
  (`replaceWithBot`, which stashes the displaced player on `replacedHuman`), so
  reading `room.players` recorded a rage quit containing four bots and nobody to
  attribute it to. `Room.describeParticipants()` resolves this and is the only
  place that should. Completed games deliberately keep the opposite rule — those
  rows carry a real placement, and someone who left half a game ago should not
  be credited with one a bot earned.

#### Core Tables
- `users` - User accounts (id, username, password_hash, google_id, google_email).
  A Google-created account has **no `password_hash`**; anything comparing one
  must guard for that, since bcrypt rejects on a null hash.
- `username_history` - One row per rename. Renaming rewrites the two columns that
  denormalize a username, so a retired name leaves no trace anywhere else — and
  once free it can be registered by somebody else. This is the record of which
  account used to hold it.
- `user_preferences` - Settings (four_color_mode, pusoy_mode, auto_pass,
  coach_enabled, reduced motion, sound, avatar_animal/avatar_tile). The legacy
  `table_theme`, `accent_color`, and `bot_difficulty` columns remain for migration
  compatibility but are no longer exposed or used.
- `stats` - Overall player statistics
- `stats_short` - Short game mode statistics
- `stats_standard` - Standard game mode statistics

#### Analytics Tables
- `round_stats` - Per-round granular stats (plays, passes, leads_won, combinations,
  plus deal strength: `deal_strength_raw`, `deal_tier`, `deal_rank`,
  `deal_baseline_version`, `human_opponents`, `bot_difficulty`). The deal columns are NULL on rows
  written before the feature - an unknown deal is not an average one, so every
  deal-strength query filters `IS NOT NULL` rather than treating them as zero.
- `head_to_head_stats` - Win/loss records against specific opponents
- `decision_tracking` - Decision quality tracking for Tier 3 analytics
- `card_awareness_stats` - Optimal/suboptimal decision counts
- `variance_stats` - Win streaks, lucky vs skilled wins
- `behavioral_stats` - Aggression, risk, adaptability scores and archetypes
- `placement_history` - Historical placement data for variance analysis

## Game Rules (Big 2)

### Basic Gameplay
- Player with 3♦ plays first (round 1 only)
- Subsequent rounds: previous round winner starts
- Valid hands: single, pair, triple, straight, flush, full house, quads, straight flush
- Must beat the table or pass
- When all other players pass, the last player who played gets free control
- First to empty hand wins the round
- **Hong Kong Dragon Rule:** If a player is dealt all 13 different ranks (3-4-5-6-7-8-9-10-J-Q-K-A-2), they instantly win the entire game. All other players receive 39 penalty points.
- **Highest single vs. a player on their last card:** when the seat that acts
  *next* holds exactly one card, any single you play must be your highest card,
  and a single on the pile you can beat may not be passed up. Only singles are
  constrained — a player on one card cannot beat a pair or a five-card hand at
  all, so any multi-card lead already blocks them, and the heuristic deliberately
  leads the *cheapest* such shape. Only the next seat counts: turn order is
  us → next → across → previous, so nobody else can be handed the lead by our
  move (`docs/BOT-HEURISTICS-REVIEW.md` §§ 15, 18).
  The rule lives in `Big2Rules` (`highestSingleRuleApplies`,
  `restrictToHighestSingle`, `mustBeatSingle`) and binds in three places: bots
  structurally via `BotLogic.legalCandidates`, humans via `RoomManager.playHand`
  and `passTurn`, and the client mirror in `utils/handChecker.js` which only
  disables and explains. **`Replayer` deliberately does not enforce it** — tapes
  written at `RULES_VERSION` 1 contain plays it forbids, and replay has to keep
  reproducing the game that was actually played.

### Game Modes
- **Short Game:** First to 50 points ends the game (~30 minutes)
- **Standard Game:** First to 100 points ends the game (~60 minutes)
- Players select mode before starting the game

### Scoring System
- Games consist of multiple rounds played until someone reaches the point threshold
- Winner of each round gets 0 points; other players get points based on cards remaining
- Penalty multipliers:
  - 1-9 cards: 1x (points = cards remaining)
  - 10-12 cards: 2x multiplier
  - 13 cards (no plays): 3x multiplier
- Player with lowest cumulative score when someone hits threshold wins the game
- Player stats, ratings, and analytics are persisted to SQLite database

### Rating System
- OpenSkill-based ratings (similar to TrueSkill)
- Starting rating: ~1200
- Updates based on final placement (1st/2nd/3rd/4th)
- Only human players receive rating updates
- Displayed in lobby and stats dashboard

## UI/UX Features

### Accessibility & Preferences
- **Four-Color Deck Mode:** Optional colorblind-friendly deck
  - 2-color mode: Red (Hearts/Diamonds), Black (Spades/Clubs)
  - 4-color mode: Red (Hearts), Blue (Diamonds), Black (Spades), Green (Clubs)
- **Pusoy Dos Suit Lens:** A per-user, **display-only** remap of every rendered
  suit glyph and colour from the underlying order (D < C < H < S) to the
  Filipino Pusoy Dos order (C < S < H < D).
  `client/src/utils/suitLens.js` holds the permutation and nothing else. Because
  both are total orders over the same four suits, aligning them position-for-
  position gives an order-preserving bijection — which is why no rule,
  comparison or flush check changes, and why the underlying 3♦ opener correctly
  displays as the 3♣ a Pusoy Dos player expects.
  The seam is exactly two leaf components — `tableV2/HandCardFaceV2.jsx` and
  `tableV2/PileCardGlyph.jsx` — plus a handful of user-facing strings
  (`StatusBanner`, `HowToPlay`, and the one card-naming server error, reworded
  on arrival by `lensServerMessage`). Both leaves key the symbol *and* the
  colour off the lensed suit, so a card shown as ♦ is drawn red; remapping only
  the symbol is the bug to watch for.
  **Hard rule: the lens must never reach card data.** `play_card` payloads, the
  `${rank}-${suit}` identity keys, the socket protocol, `SUITS_ORDER` in
  `cardUtils.js`, the bots, stats and the ML game log all keep seeing the
  underlying suit. A lensed suit in the 52-byte deal blob or the 52-bit card
  masks would corrupt stored tapes irreversibly.
- **Auto-Pass:** Automatically pass when no valid moves available
- **Coach (off by default):** Adds an owl button on the left edge of the
  Pass/Play row (`tableV2/CoachBubble.jsx`). Tapping it on your turn asks the
  server for the best move, auto-selects those cards, and explains the choice in
  a speech bubble; it suggests passing where passing is what the model prefers.
  The same owl speaks up unprompted after a misplay. See `server/game/Coach.js` —
  the client is purely presentational and never second-guesses the suggestion.
- **Avatars:** Emoji animal on a coloured tile, picked in the v2 Avatar Picker.
  Stored on the account so every player at the table sees the same avatar; the
  choice is mirrored into localStorage for instant render and for guests, who
  have no account to attach it to. `client/src/utils/avatars.js` holds the
  registry of looked-up avatars and `useAvatars()` (in `hooks/useAvatars.js`)
  loads the names a component renders.
- **Settings Panel:** In-game gear icon for preferences
  - Auto-pass and the optional owl coach
  - Two-/four-color suits and the display-only Pusoy Dos suit lens
  - Sound toggle/volume, table surface/accent and reduced motion

### Gameplay Helpers
- **Quick Select** (`tableV2/ControlsRow.jsx`, backed by `utils/handFinder.js`):
  - Chips for every pair, triple or five-card hand type present in the player's
    cards; single cards are selected directly from the hand
  - Playable types use the table accent. Types that cannot beat the pile stay
    visible in grey and remain clickable; every chip is grey between turns so
    the player can review their hand while waiting
  - The first click selects the lowest currently playable combination. Further
    clicks cycle through the rest, with non-playable lower previews ordered after
    the playable responses
  - At the start of a turn, the chip scroller aligns the first playable type to
    its left inset, bounded by the scroller's maximum position
  - Reset and Sort are pinned to the right of the chip row, outside its
    scrollable area, so they stay visible while the chips scroll
- **Drag & Drop Card Reordering:**
  - Tap cards to select them or reorder them by dragging (@dnd-kit); touch and
    mouse. There is deliberately no swipe-across selection gesture.

### Layout
- Card size and overlap come from `useHandGeometry`, driven by the active
  table layout: the fan fills a phone's width and spreads out on desktop.
- Seats are positioned relative to the viewer, so you are always at the bottom.
- Opponent card counts show as a number on each phone seat; on desktop the seat
  draws the cards themselves and there is no number, with the count repeated in
  the expanded corner scoreboard.
- **Low-card alert:** at or below `LOW_CARD_THRESHOLD` (3) cards an opponent's
  seat switches to `ALERT_RED` — warmed badge, red ring (`cddAlertRing`, off
  under reduced motion), and on the phone a "N LEFT" chip in place of the plain
  count — and the expanded scoreboard reddens their card line. The colour is
  deliberately fixed rather than accent-driven, so it never collides with the
  accent turn glow and never gets themed away. Only opponents alert: your own
  short hand is the goal, not a warning (`isLowCards` + the `!isMe` guard in
  `ScoreCorner`).

### Visual Features
- Custom logo and favicon
- Smooth card animations with Framer Motion plus the `cdd*` keyframes
- Accent colour, table surface and reduced-motion are user preferences
  (`useTableTheme`)
- Auto-reconnection with status indicators

## Technical Notes

### Technology Stack
- **Frontend:** React 19.2, React Router 7.10, Vite 7.2, Tailwind CSS 4.1, Framer Motion 12.23
- **Voice/WebRTC:** simple-peer 9.11
- **Backend:** Express 5.2, Socket.io 4.8, SQLite3 5.1
- **Libraries:** @dnd-kit (drag & drop), openskill (ratings), bcrypt 6.0 (auth)
- Client uses ES modules; server uses CommonJS

### Deployment & Environment
- **Platform:** Fly.io (Dockerized)
- **CI/CD:** GitHub Actions
- **Environment:** Environment-based CORS configuration
- **Database:** `/data/database.sqlite` (Fly.io Volume), `./database.sqlite` (Local)
- Dynamic API URL detection (production vs development)
- Database path: `/data/database.sqlite` in production (Docker volume), `./database.sqlite` in dev
- Hardcoded dev URLs: client expects server at `localhost:3000`, server accepts `localhost:5173`

#### Server environment variables

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `3000` | |
| `NODE_ENV` | — | `production` switches DB path to `/data` and tightens CORS |
| `DATABASE_PATH` | `/data/database.sqlite` prod, `server/database.sqlite` dev | Overrides both. Exists so tests can point `db.js` at a scratch file — requiring it opens and migrates whatever path it resolves. |
| `CLIENT_DIST_DIR` | `server/public` | Where the built client is served from. The browser tests point it at `client/dist`. |
| `IDLE_SHUTDOWN_MINUTES` | `360` (6h) | The process exits once it has been continuously idle — no rooms and no connected sockets — for this long. Any room or socket resets the clock. `0` disables it, which is what `fly.toml` sets: production scales to zero with Fly's `auto_stop_machines = 'suspend'` instead, which keeps in-memory rooms across the suspension and resumes much faster than a cold boot. A tick that arrives long overdue (a resumed suspension) restarts the idle window rather than counting the frozen time. |
| `CLIENT_URL` | — | Allowed CORS origin in production |
| `GOOGLE_CLIENT_ID` | — | Google OAuth |
| `GAMELOG_ENABLED` | off | Must be exactly `"1"`. Enabled in `fly.toml`. |
| `GAMELOG_PATH` | `/data/gamelog.sqlite` prod, `server/gamelog.sqlite` dev | |
| `GAMELOG_EXPORT_SECRET` | — | HMAC key for pseudonymizing user ids. Needed only to export, never to record. **Never rotate it** — doing so changes every `subject` and breaks joining a player across old and new shards. |
| `GIT_SHA` | falls back to `FLY_MACHINE_VERSION` | Recorded as `server_build` on every logged game |

Set non-secret values in `fly.toml`'s `[env]`; use `fly secrets set` for
secrets. `GAMELOG_*` are read at process start, so changing them needs a deploy
or `fly machine restart`.

### Game Implementation Details
- Rooms are stored in-memory (lost on server restart)
- A room outlives the games played in it (rematches, lobby restarts), so
  `room.createdAt` and `room.gameStartedAt` are different questions. Anything
  reporting a *game's* duration reads `gameStartedAt`, stamped by `startGame()`
  where `roundNumber === 0` — the one "a new game is starting" signal a room
  gets, and the same place both reuse paths mint a new `gameId`. Reading
  `createdAt` charged every game for the lobby wait before it and charged a
  rematch for the whole previous game.
- Card value encoding: `rankIndex * 4 + suitIndex` for comparison
- Reconnection handling: players can rejoin in-progress games
- Bot AI uses retention-cost heuristics, card counting, and per-round opponent
  modelling built from `Room.trickHistory`
- Stats calculated at round-end and persisted to multiple tables

### Key Design Patterns
- Context API for global state (preferences, suit colors)
- Socket.io for real-time bidirectional communication
- React Router for SPA navigation
- Component composition with prop drilling for socket connection
- Server-side game state management with client updates via socket events
