# Native tabletop client and distributable plan

## Scope and starting point

The native desktop distributable should support every player, spectator, and table-host workflow in the
browser—and also allow users to host a local or LAN server from the same package without installing
Node.js. Players in the browser and native clients must be able to share an invite and finish the same
game together, with identical rules, UI, audio, voice, visibility, and saved tables.

The core design principle is **maximum TypeScript reuse**:

- **Only 3D rendering is pure Rust.** Windowing, GPU management, 3D tabletop rendering, and final frame
  compositing live in Rust (`wgpu`, evaluating Bevy vs. direct `wgpu` in the rendering spike).
- **Everything else stays browser-based TypeScript.** The HTML/CSS UI, lobby, deck editor, card library,
  chat, radial and context menus, prompts and votes, WebSocket/HTTP session (`game.ts`), WebRTC voice
  with RNNoise WASM (`voice.ts`), Web Audio music/sounds/cries (`music.ts`, `orchestra.ts`, `cry.ts`),
  speech (`speech.ts`), and `shared/*` logic run unmodified inside **Offscreen Chromium (CEF OSR)**
  composited as a transparent overlay directly into the Rust `wgpu` render pass.
- **The existing TypeScript server runs unmodified.** Rather than rewriting server logic or re-implementing
  Node APIs in Rust, the distributable ships [server/main.ts](../server/main.ts) as a **bundled Node 24
  sidecar / Node Single Executable Application (SEA)** supervised by Rust.

The existing [terminal proof of concept](README.md) already creates and joins rooms, handles table
passwords, loads decks, and executes shared commands, plugin buttons, card menus, and picks through
QuickJS (`rquickjs`). Keep the terminal client and its smoke tests as a lightweight, GPU-free CLI and
protocol test harness, but do not try to expand QuickJS to cover the desktop client or server: QuickJS
lacks DOM/CSS, WebRTC, Web Audio, WASM (needed by `@dimforge/rapier3d-compat` and RNNoise), and Node 24
APIs (`node:http`, `node:fs`, `node:crypto`, `node:sqlite`, `ws`).

Target desktop mouse and keyboard on Linux (Wayland and X11), Windows, and macOS. Visual parity means
readable cards, recognizable table cues, and responsive controls; exact Three.js shader matching can be
evaluated per feature.

## Architecture

### 1. Rust host, `wgpu` 3D renderer, and CEF OSR compositor

- **Single compositor pass.** Rust owns the OS window (`winit`) and `wgpu` swapchain. Each frame renders
  the Rust 3D tabletop scene first, then composites the transparent RGBA UI surface produced by
  Offscreen Chromium (CEF OSR) on top in the same `wgpu` render pass.
- **Why CEF OSR.** [client/index.html](../client/index.html) already layers all DOM UI (`#top`, `#chat`,
  `#radial`, `#menu`, `#preview`, `#library`, `#lobby`, `#asked`, `#vote`, dialogs) above a single
  full-screen `<canvas id="table">`. Rendering that UI via CEF OSR avoids OS-specific transparent-WebView
  compositing bugs (especially WebKitGTK on Linux Wayland/X11), gives identical Chromium behavior on all
  three desktop OSes, and preserves WebRTC, `AudioWorklet` + RNNoise WASM, Web Audio, CSS, IME, and
  accessibility out of the box.
- **Input routing.** Rust receives native pointer, scroll, keyboard, and IME events from `winit` and
  routes them to CEF. DOM UI elements consume their own events normally; events landing on the
  transparent tabletop backdrop (`#table`) are forwarded to the Rust 3D scene for camera controls,
  raycasting, hovering, box selection, and card dragging.
- **Shared GPU texture path.** Prefer CEF's accelerated offscreen paint (`on_accelerated_paint` /
  platform shared texture import into `wgpu`) where supported, with a clean fallback to dirty-rect CPU
  texture upload (`on_paint`) so all GPUs and drivers remain supported.

### 2. Explicit `TableRenderer` seam in TypeScript

- Decouple 3D rendering from game/UI orchestration in [client/src/table.ts](../client/src/table.ts) and
  [client/src/input.ts](../client/src/input.ts) behind a typed `TableRenderer` interface so non-3D client
  modules have no direct `three` imports.
- **Browser implementation (`ThreeTableRenderer`).** Wraps the existing Three.js scene modules
  (`cards.ts`, `room.ts`, `figures.ts`, `dice.ts`, `effects.ts`, `holograms.ts`, `cardSprites.ts`,
  `cloth.ts`, `mat.ts`, `models.ts`, `camera.ts`, `actionCam.ts`, `background.ts`, `battle/stage.ts`,
  `marks.ts`, `bumps.ts`, `reach.ts`, `focus.ts`, `surroundings.ts`).
- **Native implementation (`NativeTableRenderer`).** Talks to Rust over a low-latency CEF IPC bridge:
  - *TS → Rust commands:* room/seat layout, card snapshots and deltas, drag/selection previews, marks and
    arrows, dice roll trajectories, battle animation cues, auras, gaze/reach updates, figure portraits and
    mats, quality/detail/reduced-motion options, and tabletop pointer/key gestures.
  - *Rust → TS events:* hovered/picked card or pile hits, drop targets, screen-space card anchor
    rectangles (so DOM `#radial`, `#preview`, and `#box` align accurately over 3D cards), and camera or
    seat mouth distances (for spatial voice and speech volume in `voice.ts` and `speech.ts`).
- **Stable contract.** Keep authoritative game state in the server and `game.ts`. Pass viewer-projected
  card views and stable card IDs across the bridge; keep animation state local to the renderer. Coalesce
  high-frequency ephemeral updates (pointer moves, gaze, reach, screen-space anchor tracks) so IPC never
  stalls the frame loop.

### 3. Bundled Node 24 server sidecar / SEA

- **Why Node 24 sidecar/SEA.** [server/main.ts](../server/main.ts) depends on Node 24 native TypeScript
  support, `node:sqlite` (`DatabaseSync` with `setReadBigInts(true)` and contentless FTS5 in
  [server/cardDb.ts](../server/cardDb.ts)), `node:http`, `node:fs`, `node:crypto`, `ws`, and
  `@dimforge/rapier3d-compat` WASM ([server/roll.ts](../server/roll.ts)). Bundling the server as a Node 24
  Single Executable Application (or shipping a bundled Node 24 binary alongside a `rolldown`-bundled
  server entrypoint and Rapier WASM) guarantees 100% behavioral parity with `npm start` with zero runtime
  shims.
- **Rust process supervision.** Rust starts and stops the local server on demand from the desktop app:
  - Sets `DATA_DIR` to the platform app-data directory so saved tables, plugins, card databases, and
    downloads survive app upgrades.
  - Binds to `127.0.0.1` by default; lets the host opt into LAN/external binding and optional `PUBLIC_URL`
    so remote browser or native players can join tables hosted from the desktop app.
  - Streams server logs into the desktop UI, monitors health/readiness, and guarantees clean termination
    (including parent-exit teardown so orphaned server processes are never left running).
- **Serving the client UI.** When connected to a remote server or the local sidecar, CEF loads the client
  UI cleanly while routing 3D rendering to Rust (`NativeTableRenderer` enabled via a lightweight host
  bridge injected into the page). Server administration (`/api/admin`, plugin install/updates, backups)
  continues to work directly in the UI when hosting locally.

### 4. Textures, assets, and visibility isolation

- The Rust 3D renderer loads card faces, backs, mats, portraits, and 3D models from the active server
  endpoint using scoped session credentials/cookies (or bytes forwarded over IPC when needed), backed by
  bounded disk and GPU texture caches.
- Prioritize hand, hovered, and previewed cards; cancel stale loads on room switch; show crisp fallback
  card backs/fronts while images stream.
- Key protected assets by server, room, and viewer permission. On seat loss, kick, visibility revocation,
  or room exit, cancel in-flight fetches and evict/release private GPU textures immediately so a spectator
  never renders or retains card faces after losing access.

### 5. Packaging formats and `server.txt` auto-connect

- **Linux (`AppImage`).** Ship a single portable `.AppImage` containing the Rust binary, CEF runtime
  (`libcef.so`, `*.pak`, `icudtl.dat`, `v8_context_snapshot.bin`, helper binary), and Node 24 server
  SEA/sidecar inside its SquashFS `AppDir`. Support both FUSE mounting and `--appimage-extract-and-run`
  on systems without FUSE.
- **Windows (single portable `.exe`).** Because Windows/CEF requires `libcef.dll`, `chrome_elf.dll`,
  `.pak`/`.dat` resources, and subprocess binaries on disk, ship a single portable `tabletop.exe` that
  embeds a zstd-compressed runtime payload (CEF runtime + Node 24 SEA). On first launch or version
  change, extract the payload into a build-hashed cache folder under
  `%LOCALAPPDATA%\Tabletop\runtime\<build-hash>\` (pruning old hashes), then load CEF via delay-loaded
  `libcef.dll` + `SetDllDirectoryW` with `resources_dir_path`, `locales_dir_path`, and
  `browser_subprocess_path` pointing at the cache. Subsequent launches reuse the cache immediately, and
  `tabletop.exe` remains the single main process. Code-sign the outer `.exe` and embedded binaries to
  avoid SmartScreen/Defender warnings.
- **`server.txt` auto-connect.** On startup (unless overridden by an explicit CLI URL argument), check
  for a `server.txt` file in the running folder:
  - *Windows single `.exe`:* directory of `std::env::current_exe()` (next to `tabletop.exe`), falling
    back to the current working directory.
  - *Linux `AppImage`:* `dirname($APPIMAGE)` when `$APPIMAGE` is set (since `current_exe()` points
    inside the temporary mount), falling back to `$OWD` / current working directory.
  - *Unpacked/dev runs:* current working directory, then executable directory.
  - Read UTF-8 (stripping any Windows UTF-8 BOM), ignore blank lines and `#` comments, and take the
    first non-empty line. Allow `http://` and `https://` URLs only (reject other schemes such as
    `file://` or `javascript:`).
  - A server origin (e.g. `https://table.example.com`) opens directly into that server's lobby; a
    table invite URL (e.g. `https://table.example.com/t/<id>`) auto-connects straight to that table.
    If `server.txt` is missing or empty, open the normal launcher/local-or-remote chooser; if the URL
    is invalid or unreachable, show a clear error with options to retry, choose another server, or start
    the local server.

### 6. Compatibility and headless CLI

- Keep [shared/messages.ts](../shared/messages.ts) as the wire contract. Because the desktop app runs the
  real browser client TypeScript and bundles the real TypeScript server, protocol drift between web and
  desktop is eliminated by construction.
- Keep the QuickJS terminal client (`native/src/main.rs`) and `native/smoke.test.ts` working for
  headless/CI smoke testing and terminal play.

## Milestones and acceptance

### 1. `TableRenderer` seam in TypeScript

Refactor [client/src/table.ts](../client/src/table.ts) and [client/src/input.ts](../client/src/input.ts)
so all 3D scene management, raycasting, and camera operations sit behind a typed `TableRenderer`
interface. Keep the browser running identically on `ThreeTableRenderer`. Ensure non-3D modules (`lobby`,
`library`, `editor`, `ui`, `windows`, `radialMenu`, `question`, `game`, `voice`, `music`, `speech`) have
zero direct `three` dependencies.

**Acceptance.** `npm run check` and `npm test` pass with zero browser regressions. A new unit/integration
test suite exercises `table.ts` and `input.ts` against a mock `TableRenderer` (verifying card sync,
picking, dragging, radial/preview anchors, and spatial audio distance queries).

### 2. CEF OSR + `wgpu` spike and Node 24 server sidecar

Build two spikes in parallel and connect them end-to-end:

- **Compositor spike:** Rust `winit` + `wgpu` window (evaluating Bevy vs. direct `wgpu` for the 3D pass)
  compositing a transparent CEF OSR view of the real `client/index.html` UI over a static Rust 3D table
  scene. Validate pointer/keyboard/IME routing (DOM UI vs. transparent tabletop backdrop), high-DPI
  scaling, WebRTC microphone + RNNoise WASM, and Web Audio playback inside CEF OSR on Linux, Windows, and
  macOS.
- **Server sidecar spike:** Package [server/main.ts](../server/main.ts) as a Node 24 SEA (or bundled
  Node 24 + `rolldown` server bundle + Rapier WASM), supervised by Rust with configurable `DATA_DIR` and
  clean shutdown. Verify plugin installation, `node:sqlite` FTS5 card search, WebSocket play, and dice
  rolling (`@dimforge/rapier3d-compat`).

Measure startup time, CEF OSR compositing overhead, frame-time percentiles (2-player table and 6-seat,
300-visible-card stress scene on an integrated GPU), memory footprint, and package size. Record the
`wgpu` vs. Bevy decision and CEF OSR GPU-sharing results per platform.

**Acceptance.** Launch the native binary on a clean environment without system Node.js, start the bundled
local server from Rust, open the real TypeScript lobby and deck editor in CEF OSR, join a table rendered
over the static Rust 3D scene, and verify audio/voice works. Hit 60 FPS at 1080p on the reference machine
for the stress scene.

### 3. Core Rust 3D tabletop parity

Connect `NativeTableRenderer` to the Rust 3D renderer and implement core tabletop rendering and
interaction:

- Table, room lighting, seats, playmats, stacks, shared zones, attachments, card backs and fronts with
  bounded GPU texture cache, and screen-space hand.
- Seated and spectator fly cameras, smooth zoom, accurate raycast picking across stacked and attached
  cards, hand and table dragging, box/multi-select, marks/arrows, and screen-space card anchor projection
  for `#radial`, `#preview`, and drop cues.
- Because the entire DOM UI, `game.ts`, `editor.ts`, `library.ts`, `voice.ts`, and `music.ts` run in CEF
  OSR, lobby, invites, passwords, reconnects, chat, whispers, mentions, radial menus, plugin bars, pile
  inspection, reveal/pick windows, deck import/export, pack opening, saved games, host controls, voice,
  and music work automatically with browser parity.

**Acceptance.** Complete a mixed browser–native Pokémon match (hosted from the native app's bundled
server) from guided setup through knockout and prize claim, saving and reloading partway through. Play a
mixed four-player Commander session and exercise a generic Lackey plugin. Verify a spectator never renders
or retains card faces after losing visibility or being removed.

### 4. 3D presentation and visual effects parity

Port the remaining 3D-only presentation modules from Three.js to Rust, driven by the existing TypeScript
options (`quality`, `calm` / reduced motion, `auras`, `holograms`, `sprites`) and shared replay timing:

- Avatar figures (portraits, labels, gaze, reach, bumps, and mouth positions for spatial voice/speech).
- 3D dice animations driven by server roll trajectories.
- Card auras and battle effects, action camera, holograms, card sprites, cloth playmats, wood/porcelain
  materials, room surroundings and daylight, and background replay tables.
- Deduplicate action cues by event ID and stop queued 3D effects cleanly on skip, full resync, or
  reconnect.

**Acceptance.** Replay recorded battles twice, skip mid-sequence, and reconnect without duplicate effects
or desynced final boards. Toggle holograms, sprites, background replay, reduced motion, and quality
levels live while verifying frame-time and GPU memory budgets.

### 5. Local hosting UX, packaging, and release

- Add desktop launcher/host controls (start/stop local server, localhost vs. LAN binding, shareable invite
  URL, `DATA_DIR` location, server status/log viewer, and clean quit confirmation when players are
  connected to a hosted table), alongside `server.txt` auto-connect from the running folder.
- Produce single-file portable artifacts: a signed single `.exe` (version-cached bootstrapper) for
  Windows and a portable `.AppImage` for Linux (plus signed macOS app bundle when targeting macOS), each
  bundling the Rust executable, CEF runtime/helper processes, and Node 24 server SEA/sidecar.
- Verify cold and warm launch (including Windows `%LOCALAPPDATA%` runtime cache reuse and old-version
  pruning, and Linux AppImage both with FUSE and `--appimage-extract-and-run`), `server.txt` auto-connect,
  local hosting, remote joining, TLS, microphone/audio permissions, firewall prompts, upgrade-safe
  `DATA_DIR` migrations, and opt-in redacted diagnostics on clean machines without Node.js, Cargo, or an
  external browser.

Run headless checks from a clean CI checkout alongside desktop/sidecar build verification:

```sh
npm ci
npm run check
npm test
cargo test --locked --manifest-path native/Cargo.toml
cargo build --locked --manifest-path native/Cargo.toml
node --test native/smoke.test.ts
```

**Acceptance.** Drop the single Windows `.exe` and Linux `.AppImage` onto clean machines and verify:
(1) without `server.txt`, host a table from the native app, join it from a remote browser on another
machine, talk over voice, save the game, restart the app, and resume the match; (2) with `server.txt`
next to the `.exe` or `.AppImage`, the app auto-connects to the configured server origin or invite URL,
and degrades cleanly with a retry/switch prompt when the address is unreachable.

## Delivery order and risks

Milestones 1 and 2 can start in parallel; Milestone 3 depends on both.

- **CEF OSR performance and packaging.** Validate GPU shared-texture import (`on_accelerated_paint`) vs.
  CPU dirty-rect uploads early on Vulkan, DX12, and Metal, and test CEF helper subprocess packaging and
  sandboxing on all three OSes before building full 3D features.
- **IPC latency on interactive paths.** Dragging, hovering, and anchoring DOM menus (`#radial`,
  `#preview`) to moving 3D cards happen at frame rate. Keep the `TableRenderer` IPC binary or tightly
  batched per frame, coalesce ephemeral updates, and avoid synchronous round-trips on the render thread.
- **Node 24 SEA compatibility.** Verify `@dimforge/rapier3d-compat` WASM loading, `node:sqlite` FTS5,
  and relative asset paths (`plugins/`, static files) under SEA packaging early; if SEA hits any edge
  case with dynamic asset loading or native addons, fall back cleanly to shipping a bundled Node 24
  binary + `rolldown` server bundle with the same Rust supervisor interface.
- **Distributable size, Windows signing, and licensing.** Bundling CEF and Node 24 puts the single-file
  artifact around ~100–160 MB compressed (~150–250 MB unpacked in `%LOCALAPPDATA%` on Windows). Code-sign
  the Windows single `.exe` and embedded binaries to minimize Defender/SmartScreen friction, track
  third-party licenses (Chromium/CEF, Node.js, fonts/models), keep optional plugin/card downloads
  outside core startup, and share one client build between web and desktop.
- **Security of embedded hosting.** Default the bundled server to `127.0.0.1`, require explicit user
  opt-in for LAN/external binding, preserve `sameSite` and host-only guards on `/api/admin` and
  `/api/plugins`, and enforce immediate GPU texture revocation when viewer permissions change.

Start with three pull requests:

1. Extract the `TableRenderer` interface from [client/src/table.ts](../client/src/table.ts) and
   [client/src/input.ts](../client/src/input.ts) with `ThreeTableRenderer` and mock-renderer tests.
2. Spike the Rust `wgpu` + CEF OSR compositor loading the real `client/index.html` UI over a placeholder
   3D table with pointer/keyboard routing.
3. Package [server/main.ts](../server/main.ts) as a Node 24 sidecar/SEA supervised by Rust and verify it
   with the existing smoke test suite.
