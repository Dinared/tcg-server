# Native tabletop client implementation plan

## Scope and starting point

The native desktop client should support the player, spectator, and table-host workflows in the browser.
Players in either client should be able to share an invite and finish the same game together, with the same
legal actions, prompts, visibility, and saved table. Keep the existing TypeScript server and its room format.
Keep the terminal client as a supported way to drive the session and test it without a GPU.

The [terminal proof of concept](README.md) already creates and joins rooms, handles table passwords,
loads decks, and runs shared slash commands, plugin buttons, card menus, and picks through QuickJS.
It can render a text snapshot, watch tables, and send answers and votes. The smoke tests exercise
a seated player and spectator, locked room creation and joining, and recovery from a missing invite.
Desktop rendering, persistent seat keys, reconnect, media, and the graphical flows below are future work.

Propose Bevy for native Rust rendering, windowing, input, and the scene. Validate that choice with the
rendering spike before adopting it for the full client. Start with desktop mouse and keyboard on Linux,
Windows, and macOS, subject to validating builds and GPU support. Visual parity means readable cards,
recognizable table cues, and equivalent controls. Exact shader, animation, and pixel matching can be
evaluated separately. Server operations such as backups and deployment remain covered by the hosting workflow. Open the server’s browser administration page for server-host tasks
such as plugin installation and updates, storage, and maintenance. Keep room-host controls in the native table.

## Architecture

- **Protocol and rules.** Keep [shared/messages.ts](../shared/messages.ts) as the wire contract and
  the server as the authority for legality, hidden information, questions, turns, dice, and saves.
  Keep shared TypeScript as the source of truth for card menus, plugin buttons, placement, slash commands,
  state deltas, and replay timing. Bundle the pure modules for QuickJS at build time. Keep browser
  rendering, DOM state, Node APIs, and network access out of the bundle.
- **Interaction reuse.** Extract browser orchestration into pure TypeScript as tests are added for each
  flow. Start with free placement and finish handling for plugin actions, including post-placement scripts.
  Then extract drag/drop, pile controls, selection, and action availability. Expose view data and typed
  intents for menus, inputs, picks, and effects. Browser and native adapters handle pointing, focus,
  text entry, dialogs, and rendering. Retain the existing fixture-backed CLI entry points.
- **Session worker.** Move HTTP, WebSocket, and QuickJS ownership to a Rust session worker with bounded
  channels. Keep the runtime and pending picks on that worker. The main thread sends intent messages and
  consumes ordered view updates and notices. Limit or coalesce ephemeral gaze/reach updates. Preserve order
  for commands, questions, state deltas, and action cues. Rebuild from a full snapshot on resync. Invalidate
  pending picks when a full reset or seat change replaces the context. Discard stale intents on disconnect.
  Never automatically resend a gameplay command whose outcome is unknown. Refresh state and surface the
  interruption to the player. Handle cancellation, timeouts, and clean shutdown from either frontend.
- **Rust-facing types.** Define typed Rust request/response and view structs at the bridge boundary,
  with fixtures checked against TypeScript. Parse the wire envelope needed for transport and session
  routing in Rust. Preserve plugin data for the TypeScript engine. Give the renderer stable card IDs
  and updates derived only from the current viewer's projection. Keep animation state out of the
  authoritative snapshot.
- **Compatibility.** Test the deployed server version range we intend to support before publishing it.
  Start with the current server and its existing protocol. Add optional fields or explicit capability
  negotiation for later changes when necessary. Accept unknown additive fields and tolerate unknown
  messages where safe. Show an actionable error for unsupported required features. Replay full and
  delta fixtures from each supported release against both clients. Keep desktop and CLI updates independent
  of a server upgrade wherever the existing protocol suffices.

## Milestones and acceptance

### 1. Session foundation

Extract reusable Rust session and lobby code from the CLI and introduce the worker boundary. Add recent
tables and profiles, direct links, plugin selection, passwords, anonymous and named spectators, and
persisted seat and watcher keys scoped by server and room. Follow the browser's rejoin semantics and
handle removed seats, refused joins, password retries, and server restarts. Store credentials through
platform facilities where available and keep them out of diagnostics. Use the existing HTTP API for
portraits, playmats, room metadata, and deck lists.

**Acceptance.** The headless smoke tests still pass through the worker. Join a locked table from each
client, disconnect during a question, restart the server, and recover the same seat, view, and question.
Verify password and seat loss paths, spectator restrictions, and no repeated command when reconnecting.

### 2. Renderer spike and static table

In parallel with milestone 1, load a recorded viewer snapshot into Bevy. Render seats, mats, the table,
stacks, shared zones, attachments, card backs and fronts, and the screen-space hand. Test seated/home
and spectator cameras, zoom, visible picking, a sharp text preview, and responsive overlays.
Prototype the UI toolkit alongside the renderer. Test text entry, IME, drag and focus, modal navigation,
high-DPI layout, and access to the platform accessibility tree before selecting it.
Measure startup, asset upload, frame times, and CPU/GPU memory with two players and a six-seat,
300-visible-card stress scene. Use a representative integrated GPU and record hardware and settings.
Use stable entities per card, batch identical backs, and retain the largest textures for cards in focus.

**Acceptance.** Demonstrate correct picking across stacked and attached cards, readable hand and table
cards, and stable controls while artwork streams. Target 60 FPS at 1080p on the agreed reference
machine and record frame-time percentiles and memory budgets. Record the Bevy and UI toolkit
decisions, including what passed on each supported platform, before building the full UI.

### 3. A playable table

Build the lobby, profile and invite screens, reconnection and error states, chat and logs, and
seated and spectator HUDs. Connect the renderer to the session. Add hand and table dragging, box
and multi-select, context and radial menus, plugin bar, pile inspection, reveal and selection windows,
and deck loading. Cover movement between zones, counters, notes, marks, arrows, dice, random player,
turns and phases, stats, swap and reset votes, card scripts, slash commands, and the server's prompted
setups, attacks, abilities, and replay cues. Include table-host actions such as saved games, passwords,
players-only mode, removing seats, and sending people away. Follow server permissions for each view.

**Acceptance.** Complete a mixed browser-native Pokémon match from guided setup through a final
knockout and prize claim. Save and reload partway through and verify the pending question, board,
and hidden zones in both clients. Play a mixed four-player Commander session and exercise a generic
Lackey plugin without built-in rules. Compare emitted commands and visible changes for both clients from fixtures, including hidden mode, attached cards, canceled picks,
and answer prompts. A spectator must never render or retain card faces after losing access.

### 4. Library, deck editor, and distribution of assets

Port card search, format filters and legality, deck zones, list and image views, text and .dek import
and export, deck library, and pack opening into decks or table zones. Use the existing server endpoints
for card search, saved deck listing and import, and pack metadata. Write exports through the native
file picker. Use `/api/editor/legal` for format membership, banned cards, and singleton restrictions,
counting copies across deck zones as the web editor does. Use
`/api/editor/pack` to preview packs and add the results to an editor deck, and the WebSocket `pack`
command to open directly into a table zone. Show plugin readiness and missing-art status. Use native
file dialogs and retain user edits across errors.

Load card faces, backs, mats, portraits, and game assets through the server and the viewer projection.
Separate bounded disk and GPU caches. Reuse assets by server and URL or content identity, prioritize the
hand and preview, cancel obsolete work when the view changes, and use fallback artwork while data loads.
Key protected entries by room, account, and current viewer permissions. On seat loss, kick, visibility
change, or logout, invalidate private entries, cancel their requests, and release textures whose access
was revoked. Keep those entries out of persistent shared caches. Bundle only assets the project can
distribute and keep optional downloads separate from core startup.

**Acceptance.** Import a deck, edit and validate its format and zones, export and reopen it in the
browser and Lackey, then load it in a mixed-client room. Open a pack in both the editor and a table
zone. Test missing art, slow downloads, cache eviction, and switching rooms during asset loads.

### 5. Table presentation, voice, and accessibility

Add action and shuffle animation, dice trajectories, avatar gaze and reach, readable counters and
status, action cameras, battle effects, card holograms or creature sprites, and background replay tables.
Carry over music, game sounds and cries, themes, detail, sound levels, and reduced motion. Follow shared
replay timing, deduplicate action cues by event ID, and stop queued effects and audio on skip, full
resync, or reconnect. Render the latest table immediately after a skip. Keep background replay separate
from live state and surface essential live events in the log.

Integrate native WebRTC with the existing server signaling, device selection, microphone consent,
mute, listening-only mode, and per-player volume. Prototype mixed browser/native calls with ICE
and relay configurations early. Keep voice optional. Provide chat, whispers, linked cards, alerts,
and read-aloud controls in the desktop UI. Validate platform sound devices and permission changes.
Support keyboard focus, menu navigation and operation, readable scaling and contrast, and
screen-reader announcements for table turns, questions, and chat through the platform accessibility tree.

**Acceptance.** A web player and native player can talk, mute, reconnect, and restore the selected
devices. Replay recorded actions twice, skip mid-sequence, and reconnect. Check for duplicate animation
or sound, verify the final board, and toggle holograms, sprites, background replay, cries, and music.
Play the milestone 3 flows with keyboard only and reduced motion on. Test screen-reader navigation
and a readable interface at high display scaling with the chosen UI toolkit.

### 6. Packaging and release

Provide signed installers or packages for supported desktops and document install, invite handling,
and troubleshooting. Build the embedded TypeScript bundle in CI and test install and launch on clean
machines without Node.js or Cargo. Check asset licensing, keyboard and GPU behavior, TLS, media
permissions, very large tables, and failed updates. Provide an opt-in way to share diagnostics with
room credentials and private data removed. Keep data paths upgrade-safe and define supported server
versions and package rollback before distribution.

Run the headless checks from a clean CI checkout. Build the native debug binary before the smoke tests
so they exercise the same QuickJS bundle and protocol code as a regular build.

```sh
npm ci
npm run check
npm test
cargo test --locked --manifest-path native/Cargo.toml
cargo build --locked --manifest-path native/Cargo.toml
node --test native/smoke.test.ts
```

**Acceptance.** Run render, GPU, accessibility, voice, and installer checks before release. Use a
packaged build to join an invite from another network, reconnect, save a game, and reopen it in the browser.

## Delivery order and risks

The session worker and renderer spike can open in parallel. The playable client needs both.
The deck editor can start after the HTTP session interfaces stabilize. Prototype audio interoperability
and the accessibility tree before committing the full UI to a toolkit.

- **Visibility and parity.** Share acceptance fixtures for public, private, and spectator views. Keep
  rules in TypeScript and the server, and rerun mixed-client games after interaction changes.
- **GPU and asset load.** Use the spike to test frame, texture, and memory budgets before making
  presentation features mandatory. Preserve the low-detail and reduced-motion paths.
- **Platform and networking.** Track renderer, WebRTC, input, and accessibility behavior on supported OSes.
  Keep the CLI and text logs available when a platform capability is missing.
- **Bridge overhead.** Measure command latency and update sizes in the large scene. Batch incremental
  changes across the worker boundary before considering a different serialization format.

Start with three pull requests. Extract the session and add lifecycle fixtures. Build the standalone
renderer spike from a sanitized snapshot. Move free placement and plugin action completion from the
browser into shared TypeScript with fixtures exercised by both the browser and QuickJS.
