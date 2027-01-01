# Tabletop Desktop (CEF OSR + wgpu Spike)

This crate is kept separate from `native/Cargo.toml` (`tabletop-client`) so headless CI builds stay fast and CEF-free.

## Build

Cache the CEF 158 minimal distribution outside the repository via `CEF_PATH`:

```sh
CEF_PATH="$HOME/.local/share/cef" cargo build --release --manifest-path native/desktop/Cargo.toml
CEF_PATH="$HOME/.local/share/cef" cargo test --manifest-path native/desktop/Cargo.toml
```

On Linux, `build.rs` sets `-Wl,-rpath,$ORIGIN` so `tabletop-desktop` loads `libcef.so` copied next to the binary without `LD_LIBRARY_PATH`.

## Run

Build the web client and Node SEA server sidecar first (`npm run build && node native/sidecar/build.mjs`), then launch:

```sh
./native/desktop/target/release/tabletop-desktop
```

### Flags

- `[URL]` — explicit server or `/t/<id>` invite URL (skips `server.txt` and local sidecar)
- `--server-bin PATH` — path to `tabletop-server`
- `--data-dir PATH` — persistent data directory for sidecar and CEF cache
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
