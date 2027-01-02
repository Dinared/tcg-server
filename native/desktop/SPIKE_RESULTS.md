# Milestone 2 Spike Results (CEF OSR + wgpu + Node SEA Sidecar)

Measured on Linux x86_64 (Hyprland Wayland, `WAYLAND_DISPLAY=wayland-1`, `DISPLAY=:0`) with an AMD Radeon RX 9070 XT (`RADV GFX1201`, DiscreteGpu, Vulkan) using CEF `158.0.7` (`158.1.1+158.0.7`, Chromium `158.0.8127.108`), `wgpu 30.0.2`, `winit 0.30.13`, and the bundled `tabletop-server` Node SEA sidecar. All runs executed under `env -i ... PATH=""` (no system Node.js available).

## Architecture Decisions

### Direct `wgpu 30` + `winit 0.30` vs. Bevy
- **Selected:** direct `wgpu 30` + `winit 0.30` + `cef 158` (`accelerated_osr`).
- `cef 158` provides `SharedTextureHandle::import_texture(&device, &queue)` targeting `wgpu 30` directly (Vulkan DMA-BUF on Linux, D3D11/D3D12 on Windows, IOSurface/Metal on macOS) with clean fallback to `on_paint`.
- Avoids Bevy ECS overhead, extra crate compile time, and `wgpu` version lock-in for a single deterministic tabletop render pass.
- `tabletop-desktop` lives in a separate crate (`native/desktop/`) reusing `connection`, `server_config`, and `sidecar` from `tabletop-client`'s library target so headless CI builds of `native/Cargo.toml` stay fast and CEF-free.

### CEF OSR GPU Sharing vs. CPU Dirty-Rect Fallback
- On Linux/Vulkan (`RADV GFX1201`), `VULKAN_EXTERNAL_MEMORY_DMA_BUF` is supported and `on_accelerated_paint` (`gpu_dmabuf`) succeeded with `gpu_import_error: null`.
- `on_paint` (`cpu_dirty_rect`) uploads only dirty rects via `queue.write_texture`. For small frequent UI updates (such as the 240×24 px 60 Hz counter in Runs 4–5), CPU dirty-rect upload was faster per paint (`0.02 ms` p50 vs. `0.17 ms` p50 for full-viewport DMA-BUF import + copy wait in `SharedTextureHandle::import_texture`), while both modes easily sustained >10,000 FPS CPU-side in the unthrottled placeholder pass. Full-screen animated UI overlays and integrated GPUs still favor testing both paths during Milestone 5.
- sRGB correctness: CPU `on_paint` uploads into `Bgra8UnormSrgb` when the swapchain is sRGB, while `fs_overlay` applies premultiplied sRGB-to-linear conversion when importing non-sRGB shared textures onto an sRGB swapchain.
- Cross-platform status: Linux (Wayland/Vulkan) verified here; Windows (D3D11/D3D12 shared handles) and macOS (IOSurface/Metal) remain to be benchmarked on those OSes.

## Benchmark Results

> **Caveats:** Hyprland tiled the requested `1920×1080` window to `1718×1398` (2,401,764 px, slightly larger than 1080p's 2,073,600 px). Runs used `--benchmark-secs 6` with `PresentMode::Immediate` (unthrottled) and a discrete RX 9070 XT rendering the instanced procedural placeholder tabletop/cards; integrated GPU measurements and textured Milestone 3–4 cards are still pending.

| Scenario | OSR mode | Sidecar ready (ms) | CEF init (ms) | First paint (ms) | Frames (6 s) | Mean FPS | Frame p50 / p95 / p99 (ms) | Render pass p50 / p95 (ms) | CEF paints | OSR upload p50 / p95 (ms) | RSS (MB) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | ---: | --- | ---: |
| 2 seats, 24 cards (static UI) | `gpu_dmabuf` | 526.43 | 586.79 | 712.84 | 77,232 | 12,872.07 | 0.07 / 0.09 / 0.27 | 0.07 / 0.09 | 2 | 0.69 / 0.69 | 322.28 |
| 6 seats, 300 cards (static UI) | `gpu_dmabuf` | 524.31 | 588.14 | 714.75 | 63,608 | 10,601.47 | 0.09 / 0.13 / 0.27 | 0.08 / 0.12 | 54 | 0.16 / 0.26 | 322.85 |
| 6 seats, 300 cards (static UI)* | `cpu_dirty_rect` | 500.73 | 560.24 | 695.76 | 68,988 | 11,498.12 | 0.08 / 0.11 / 0.26 | 0.08 / 0.11 | 16 | 0.03 / 0.67 | 323.82 |
| 6 seats, 300 cards (60 Hz 240×24 DOM repaint) | `gpu_dmabuf` | 514.11 | 579.20 | 709.90 | 61,396 | 10,232.76 | 0.09 / 0.13 / 0.30 | 0.09 / 0.12 | 327 | 0.17 / 0.23 | 321.77 |
| 6 seats, 300 cards (60 Hz 240×24 DOM repaint) | `cpu_dirty_rect` | 507.21 | 567.56 | 695.31 | 61,085 | 10,180.87 | 0.09 / 0.13 / 0.31 | 0.08 / 0.12 | 328 | 0.02 / 0.03 | 321.39 |

\* During the static `cpu_dirty_rect` run, pointer/UI interaction reached the window (`ipc_messages_received: 108`).

## End-to-End Acceptance Run (`PATH=""`, Seeded `smokegame`)

Executed with `--data-dir <temp> --temp-profile --fake-audio-device --benchmark-secs 8 --eval-js ...` (`1718×1398` tiled, `gpu_dmabuf`, `EXIT=0`):

- **Startup (warm OS cache):** `sidecar_ready_ms: 144.25`, `cef_init_ms: 212.02`, `first_paint_ms: 340.23`, `rss_mb: 326.8`
- **Lobby & deck editor:** `hasNativeHost: true`, `htmlNativeHost: true`, `lobbyVisible: true`, `GET /api/games` -> `[{"cards":1,"id":"smokegame","mode":"card"}]`, `#library` opened and rendered `Spark Bolt` via `node:sqlite` FTS5
- **Table join & transparent backdrop:** created room `O0F7ai7Z6xAo`, navigated to `/t/O0F7ai7Z6xAo?sit`, `bodyPlaying: true`, `bodyBg: "rgba(0, 0, 0, 0)"`, `canvasBg: "rgba(0, 0, 0, 0)"`, `ipc_messages_received: 9` (`sceneMode`, `setPlayers`, `syncCards`, telemetry)
- **Audio & WebRTC:** `AudioContext` `state: "running"` (`audioOk: true`), `AudioWorklet` `/assets/workletProcessor-CaIOMZQC.js` loaded (`workletOk: true`), RNNoise WASM `/assets/rnnoise-lVVwgm0Y.wasm` (152,656 bytes) compiled (`rnnoiseCompiled: true`), `navigator.mediaDevices.getUserMedia({ audio: true })` granted by CEF `PermissionHandler` (`micOk: true`, `micTracks: 1`)
- **Process cleanup:** zero leftover `tabletop-desktop` or `tabletop-server` processes after exit.

## Artifact Sizes

| Artifact | Size | Notes |
| --- | ---: | --- |
| `tabletop-desktop` (release binary) | 18 MB | `native/desktop/target/release/tabletop-desktop` |
| `tabletop-server` (Node SEA sidecar) | 80 MB (79.1 MB) | Includes bundled server + 85 embedded `dist/` & plugin assets |
| `libcef.so` (CEF 158 minimal archive) | 1.4 GB | Unstripped (`with debug_info, not stripped`); stripping is required for Milestone 5 packaging |
| `locales/` | 51 MB | All locales copied from CEF 158 minimal |
| `resources.pak` / `chrome_*.pak` / `icudtl.dat` / `v8_context_snapshot.bin` | 26 MB / 1.5 MB / 11 MB / 700 KB | CEF runtime data |
| `libvk_swiftshader.so` / `libvulkan.so.1` | 15 MB / 1.5 MB | Software Vulkan fallback and loader |
| Cached CEF minimal `.tar.bz2` | 325 MB | Unstripped Linux archive under `~/.local/share/cef/158.0.7/` |

## Follow-ups Noted for Milestones 3–5
1. Strip `libcef.so` and prune unused `locales/` when building the Milestone 5 `.AppImage` / Windows runtime payload.
2. Benchmark on an integrated GPU and at locked `1920×1080` floating window size, plus verify Windows (DX11/DX12) and macOS (IOSurface) builds.
3. Expand `NativeTableRenderer` IPC (Milestone 3) to replace the spike placeholder raycast/picking/hand geometry and stream card textures with permission-scoped eviction.
4. Implement real `host.close_browser` graceful quit confirmation when players are connected (Milestone 5) and wire non-mutating `desktop` hit-testing for transparent tabletop drags vs. DOM elements.

## Milestone 4 & 5 Verification & Packaging Results

Re-verified on Linux x86_64 (Hyprland Wayland, `AMD Radeon RX 9070 XT (RADV GFX1201)`, Vulkan, `CEF 158.0.7`, `wgpu 30.0.2`) using a freshly built `tabletop-server` Node SEA sidecar (`native/target/sidecar/tabletop-server`, 169.6 MB, 85 embedded assets, hash `6b2f99874790efd6`, built via official cached Node `v26.15.1` `--build-sea` because distro `/usr/bin/node` v24.22.3 is stripped/dynamically linked and incompatible with `postject`). All runs executed under `env -i ... PATH=""` with `--temp-profile` and exited with zero orphan `tabletop-*` processes.

### WGSL / Vulkan Fixes Applied During Live Verification
- Renamed reserved WGSL identifier `from` → `origin` in `gleam_room`, `fs_table_wood`, and `fs_figure`.
- Replaced non-uniform fragment sampling in `sample_shadow` (`textureSampleCompareLevel` with clamped UVs) and `fs_hologram` (`textureSampleLevel`).
- Split `shadow_camera_bind_group` (uniform bindings 0–1 only, `VERTEX` visibility) from `camera_bind_group` to eliminate the shadow depth map read/write hazard.

### Live M4 & M5 Acceptance Runs (`1271×1400` tiled, `PresentMode::Immediate`, `gpu_dmabuf`)

| Check | Result | Key Metrics / Output |
| --- | --- | --- |
| M4 6-seat / 300-card stress (`--auto-host --stress --benchmark-secs 6`) | Pass | `mean_fps: 13310.9`, `frames: 79865`, p50/p95/p99 `0.07 / 0.11 / 0.28 ms`, `render_pass` p50/p95 `0.06 / 0.11 ms`, `osr_mode: gpu_dmabuf`, `gpu_import_error: null`, `rss_mb: 415.1`, `sidecar_ready_ms: 135.25`, `cef_init_ms: 214.25`, `first_paint_ms: 437.81` |
| M4 Live room & host UI (`--auto-host --benchmark-secs 8`, seeded `smokegame`) | Pass (room entry/join prompt) | `POST /api/rooms` → `201`, `hasHost: true`, `hostBtn: true` ("Desktop host & server"), navigated to `/t/<id>` with `canvasBg: "rgba(0, 0, 0, 0)"`, `mean_fps: 11507.36`, `ipc_messages_received: 2`, `rss_mb: 411.26`, zero wgpu/WGSL errors. Note: `/t/<id>?sit` stayed at the name entry dialog (`playing: false`) during the automated JS probe; full seated/playing shadow-pass and live toggle behavior are covered in unit tests (`test/native-m4-presentation.test.ts`). |
| M5 Launcher (no `server.txt`, no `--auto-host`) | Pass | `document.title === "Tabletop Desktop Launcher"`, `host: true`, `startBtn: true`, `mean_fps: 10959.69`, `sidecar_ready_ms: null`, `rss_mb: 406.25` |
| M5 Invalid `server.txt` (`file:///etc/passwd`) | Pass | No crash; opened Launcher with `#errBox` visible (`Invalid server.txt: Invalid URL in server.txt: file:///etc/passwd`) |
| M5 Unreachable `server.txt` (`http://127.0.0.1:1`) | Pass | `on_load_error` (`-312 ERR_UNSAFE_PORT`) fell back to Launcher with `#errBox` and `#retryBtn` visible |
| M5 Valid `server.txt` auto-connect | Pass | Loaded loopback server lobby directly (`title: "Card table"`, `hasTable: true`, `hasLobby: true`) |
| M5 `AppDir/AppRun` (`PATH=""`, `APPIMAGE=...`, foreign cwd) | Pass | Pure POSIX shell `AppRun` discovered `server.txt` from `dirname($APPIMAGE)` and opened Launcher recovery without external `dirname`/`readlink` |
| M5 Bootstrapper self-extract (`tabletop-bootstrapper` + `build-windows.mjs`) | Pass | Cold run extracted zstd USTAR payload via `ruzstd`, wrote `.ready`, pruned stale `0000oldhash`, passed `TABLETOP_PORTABLE_EXE` + `TABLETOP_RUNTIME_DIR` + args; warm run reused cached hash |

### AppImage Packaging & Verification (`node native/package/build-appimage.mjs`)

| Component | Before | After |
| --- | ---: | ---: |
| `libcef.so` (`strip --strip-unneeded`) | 1424.30 MB | 271.63 MB |
| `locales/` (pruned to `en-US.pak`) | 49.63 MB | 0.57 MB |
| Total staged `AppDir` | — | 517.71 MB |
| Final `Tabletop-x86_64.AppImage` (zstd SquashFS + type2 runtime) | — | **198.65 MB** |

Built with `appimagetool` (`/usr/bin/appimagetool`, continuous build 370) and verified end-to-end (`846×1400` tiled, `PresentMode::Immediate`, `gpu_dmabuf`, zero wgpu/WGSL errors, zero orphan processes):

| AppImage Check | Result | Key Metrics / Output |
| --- | --- | --- |
| Direct FUSE launch (Launcher, no `server.txt`, `fusermount`-only `PATH`) | Pass | `FUSE_LAUNCHER {"title":"Tabletop Desktop Launcher","host":true}`, `14,836.08` mean FPS, `0.06 / 0.10 / 0.16 ms` p50/p95/p99, `376.17` MB RSS, `gpu_import_error: null` |
| `--appimage-extract-and-run` (no-FUSE mode, `PATH=""`) | Pass | `EXTRACT_RUN {"title":"Tabletop Desktop Launcher","host":true}`, `15,928.44` mean FPS, `0.06 / 0.09 / 0.15 ms` p50/p95/p99, `383.54` MB RSS, `gpu_import_error: null` |
| Invalid `server.txt` (`file:///etc/passwd`) next to `.AppImage`, foreign cwd | Pass | Opened Launcher recovery with `#errBox` visible (`Invalid server.txt: Invalid URL in server.txt: file:///etc/passwd`) |
| Valid `server.txt` next to `.AppImage`, foreign cwd | Pass | Auto-connected directly to loopback lobby (`title: "Card table"`, `hasTable: true`, `hasLobby: true`) |
| Live seated & playing table (`--auto-host`, seeded `smokegame`, `quality: "high"` + shadow pass + 10 background tables + figure) | Pass | `playing: true`, `bodyBg: "rgba(0, 0, 0, 0)"`, `canvasBg: "rgba(0, 0, 0, 0)"`, `setPlayers seats=[0, 1]`, `figures_rendered: 1`, `background_tables_rendered: 10`, `ipc_messages_received: 303`, `10,713.38` mean FPS (`0.09 / 0.11 / 0.20 ms` p50/p95/p99), `382.75` MB RSS, `gpu_import_error: null` |

Notes: `appimagetool` emitted a non-fatal warning that top-level `tabletop.png` / `.DirIcon` is missing (currently only `tabletop.svg` is copied). Cross-compilation and runtime testing of the Windows `.exe` and macOS bundle remain pending on those OSes.
