# Tabletop Desktop (`wgpu` + CEF OSR)

This crate is kept separate from `native/Cargo.toml` (`tabletop-client`) so headless CI builds stay fast and CEF-free. It renders the 3D tabletop (room surroundings, lacquered wood table, stitched-hem cloth playmats, jointed figures & watcher heads, cards, dice, 12-style auras, battle props/particles, holograms, folded HP/PT papers, scraps, voxel sprites, and background replay tables) in `wgpu 30` and composites the transparent browser TypeScript UI via CEF 158 offscreen rendering.

## Build

Cache the CEF 158 minimal distribution outside the repository via `CEF_PATH`:

```sh
npm run build && node native/sidecar/build.mjs
CEF_PATH="$HOME/.local/share/cef" cargo build --release --locked --manifest-path native/desktop/Cargo.toml
CEF_PATH="$HOME/.local/share/cef" cargo test --locked --manifest-path native/desktop/Cargo.toml
```

On Linux, `build.rs` sets `-Wl,-rpath,$ORIGIN` so `tabletop-desktop` loads `libcef.so` copied next to the binary without `LD_LIBRARY_PATH`.

## Startup & `server.txt`

Without an explicit `[URL]` or `--auto-host`, startup checks in order:

1. Explicit CLI `[URL]` (invalid URLs open the built-in Launcher with an error banner).
2. `server.txt` discovery (`dirname($APPIMAGE)` / `$OWD` / cwd on AppImage; `TABLETOP_PORTABLE_EXE` or exe dir / cwd on Windows; cwd / exe dir on dev Unix). UTF-8 BOM, blank lines, and `#` comments are stripped; only `http://` and `https://` are allowed.
   - Valid URLs navigate directly into the server lobby or `/t/<id>` invite.
   - Invalid or unreachable URLs fall back cleanly to the Launcher error-recovery view with Retry, Start Local Server, and Choose Another Server actions.
3. `--auto-host`, `--benchmark-secs`, or `--eval-js` spawns a local `127.0.0.1` `tabletop-server` sidecar immediately.
4. Otherwise opens the built-in loopback Launcher (`127.0.0.1:0`).

## Local Hosting, Quit Confirmation & Diagnostics

- Inside the Launcher or via **Desktop host & server** in the lobby/table menu, hosts can start/stop the bundled `tabletop-server` sidecar, toggle localhost (`127.0.0.1`) vs. LAN (`0.0.0.0`), configure an optional `PUBLIC_URL`, view `DATA_DIR`, copy local/LAN URLs, inspect live logs, and copy opt-in **redacted diagnostics** (strips home paths, IPv4 addresses, room tokens, and `key=`/`token=`/`secret=` values).
- Closing the window while a local hosted server has connected players (`GET /api/admin` `here > 0`) opens a confirmation prompt (**Stay** vs. **Quit anyway**).

## Flags

- `[URL]` — explicit server or `/t/<id>` invite URL (skips `server.txt` and local sidecar)
- `--server-bin PATH` — path to `tabletop-server`
- `--runtime-dir PATH` — directory containing bundled CEF resources/`locales/` (also via `TABLETOP_RUNTIME_DIR`)
- `--data-dir PATH` — persistent data directory for sidecar and CEF cache
- `--auto-host` — start a local loopback sidecar immediately instead of the Launcher
- `--temp-profile` — isolated temporary CEF profile deleted on exit
- `--osr-mode auto|gpu|cpu` — prefer DMA-BUF/shared textures (`auto`/`gpu`) or CPU dirty-rect `on_paint` (`cpu`)
- `--stress` — render the 6-seat, 300-visible-card benchmark scene
- `--benchmark-secs SECS` — exit after `SECS` seconds and print JSON frame/compositor metrics
- `--eval-js JS` / `--eval-delay-ms MS` — run JavaScript once after initial load (used for smoke tests)
- `--fake-audio-device` — enable Chromium fake capture device for automated voice tests
- `--width PX` / `--height PX` — initial logical window size (default `1280×720`)

### Hotkeys

- `F9` — toggle the 6-seat / 300-card stress scene
- `F10` — print live JSON metrics
- `F11` — toggle borderless fullscreen

## Packaging

- **Linux `.AppImage`:** `node native/package/build-appimage.mjs` stages `native/target/package/AppDir/` with `AppRun`, `tabletop.desktop`, `tabletop.svg`, `tabletop.png` / `.DirIcon`, `tabletop-desktop`, `tabletop-server`, stripped `libcef.so` (`strip --strip-unneeded`), and pruned `locales/` (defaults to `en-US`; override via `LOCALES=en-US,pt-BR`). If `appimagetool` is installed, it builds `Tabletop-x86_64.AppImage`.
- **Windows single `.exe`:** build `native/bootstrapper` (`cargo build --release --locked --manifest-path native/bootstrapper/Cargo.toml`) and pack with `node native/package/build-windows.mjs`. Attaches a zstd-compressed USTAR tar payload and 64-byte `TTPACK01` trailer (CRC32 + build hash) that extracts atomically to `%LOCALAPPDATA%\Tabletop\runtime\<build-hash>\`, prunes stale hashes, and passes `TABLETOP_PORTABLE_EXE` + `TABLETOP_RUNTIME_DIR`. Set `SIGNTOOL_CMD` to code-sign embedded binaries and the final executable.
- **macOS `.app` / `.dmg`:** on macOS with `CEF_PATH` set, run `node native/package/build-macos.mjs` to assemble `Tabletop.app` (including `Chromium Embedded Framework.framework`, all 5 helper bundles, `tabletop-server`, pruned `.lproj` resources, microphone usage description, and ad-hoc or `APPLE_SIGN_IDENTITY` codesigning) and package `Tabletop-<arch>.dmg`.
- **GitHub Actions:** `.github/workflows/ci.yml` runs headless JS/Rust/sidecar CI on pushes and PRs; `.github/workflows/native-desktop.yml` builds Linux `.AppImage`, Windows `tabletop.exe`, and macOS `.dmg` artifacts on `workflow_dispatch` and `v*` tags.

See [../THIRD_PARTY_LICENSES.md](../THIRD_PARTY_LICENSES.md) for bundled software and asset licenses.
