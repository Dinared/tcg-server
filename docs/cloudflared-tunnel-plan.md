# Cloudflare Quick Tunnel Implementation Plan

## Scope

Add opt-in, on-demand **Cloudflare Quick Tunnel** (`cloudflared`) support to the Rust desktop distributable so hosts can expose a local sidecar over HTTPS without accounts, router changes, or Node.js. Tailscale is intentionally out of scope.

## Architecture & Security Alignment

The existing server (`server/limits.ts`, `server/main.ts`, `server/sockets.ts`) already supports loopback HTTP tunnels safely:

- **Host protection:** `isHost()` blocks `/api/admin` and `/api/plugins` whenever `Host` is not loopback or proxy headers (`x-forwarded-for`, `x-forwarded-host`, `forwarded`, `x-real-ip`, `cf-connecting-ip`) are present. `whoIs()` trusts `X-Forwarded-For` from loopback so per-client rate limits continue to distinguish remote players.
- **CSRF / Origin check:** `sameSite()` compares the `Origin` host against `Host`, which Cloudflare Tunnel preserves.
- **WebSocket keepalive:** `server/sockets.ts` sends ping heartbeats every 20 seconds, well below Cloudflare's ~100-second idle WebSocket timeout.
- **WebRTC voice:** Cloudflare terminates HTTPS, satisfying browser `getUserMedia` requirements for remote players.

## Design

### 1. Live `PUBLIC_URL` updates without restarting the sidecar

Quick Tunnel URLs (`https://<slug>.trycloudflare.com`) are only assigned after `cloudflared` connects. Restarting the sidecar would drop connected players.

- `server/limits.ts`: add `parsePublicUrl(raw)` validating `null`/empty or `http:`/`https:` origins without embedded credentials.
- `server/rooms.ts`: add `Rooms.setAddress(address)` and `Room.tellAddress(address)` to update the address for both new joins and currently connected clients via `{ t: 'address', address }`.
- `server/main.ts`: extend host-only, `sameSite`-guarded `POST /api/admin` to accept `{ publicUrl: string | null }`.
- `shared/platformMessages.ts` & `client/src/shell/connection.ts`: handle `{ t: 'address' }` by updating `this.room.address` in place so Invite links update immediately.

### 2. HTTP picture concurrency limiter (instead of WebSocket card downloads)

Moving `/img/*` onto the room WebSocket would forfeit browser `immutable` HTTP caching, introduce head-of-line blocking with gameplay/music frames, leave the lobby/editor uncovered, and still require HTTP `/img/*` for `native/desktop/src/textures.rs`.

Instead, `client/src/pictures.ts` wraps `fetchPicture` in a configurable `createPictureFetcher` limiter:

- **Max 6 concurrent in-flight fetches** per tab (keeping multiple simultaneous players below Quick Tunnel's 200 concurrent-request ceiling).
- **In-flight URL deduplication** using `Response.clone()` so multiple callers can read response bodies independently.
- **Cancellation via `wanted()`** checked before slot acquisition and after retry delays.
- **Backoff & retry** for `202` (polling, slot released while sleeping) and `429`/`503` (respecting numeric `Retry-After` or exponential jittered backoff).

### 3. Verified on-demand `cloudflared` downloader & process manager

- `native/src/tunnel.rs` (exported from `native/src/lib.rs`) pins `cloudflare/cloudflared` release `2026.12.2` with hardcoded SHA-256 checksums for:
  - `linux/x86_64` (`cloudflared-linux-amd64`)
  - `linux/aarch64` (`cloudflared-linux-arm64`)
  - `windows/x86_64` (`cloudflared-windows-amd64.exe`)
  - `macos/aarch64` (`cloudflared-darwin-arm64.tgz`)
  - `macos/x86_64` (`cloudflared-darwin-amd64.tgz`)
- Cached under `<runtime_cache_root>/cloudflared/2026.12.2/` with atomic `.ready` marker, stale version pruning, and `TABLETOP_CLOUDFLARED_BIN` override.
- Streaming download via `ureq` with cancellation, throttled progress reporting, SHA-256 verification before install/extract (`flate2` + safe `extract_ustar_tar` for macOS `.tgz`), and `chmod 0755` on Unix.
- `CloudflareTunnel` spawns `cloudflared tunnel --no-autoupdate --url http://127.0.0.1:<port>` (`CREATE_NO_WINDOW` on Windows), parses `https://*.trycloudflare.com` from stderr, optionally polls `<public_url>/api/games` for DNS readiness, invokes `on_exit` on unexpected termination, and terminates cleanly on `stop()`/`Drop`.
- `native/src/sidecar.rs` adds `set_sidecar_public_url(base, public_url)` calling `POST /api/admin` with matching `Origin`.
- `native/THIRD_PARTY_LICENSES.md` documents the optional runtime download (Apache-2.0, not bundled).

### 4. Desktop host integration & UI controls

- `native/desktop/src/cef_host.rs`: add `UserEvent::TunnelChanged`, `HostCommand::HostStartTunnel`, `HostCommand::HostStopTunnel`, and optional `tunnel: bool` on `HostCommand::HostStartLocal`.
- `native/desktop/src/main.rs`: add a generation-guarded `TunnelController` running download/startup off the UI thread, pushing live state (`stopped`, `downloading`, `starting`, `running`, `error`) in `hostState`, restoring the manual `PUBLIC_URL` when the tunnel stops or crashes, including redacted tunnel logs in diagnostics, and stopping `cloudflared` before the sidecar on shutdown.
- `native/desktop/src/launcher.rs`: redact `*.trycloudflare.com` subdomains in diagnostics and add tunnel checkbox/status/controls to the Launcher HTML.
- `client/src/nativeRenderer.ts` & `client/src/nativeHostUi.ts`: add typed `NativeTunnelState` and a dedicated `.native-host-tunnel` section inside the desktop host dialog (noting the one-time download when uncached, showing progress, live URL, Copy, and Stop controls).

## Verification

1. `npm run check` and `npm run build`.
2. `npm test` (including `test/hosting.test.ts`, `test/pictures.test.ts`, and `test/native-host-ui.test.ts`).
3. `cargo test --locked --manifest-path native/Cargo.toml` (covering SHA-256 verification, `.tgz` extraction, cancellation, stderr URL parsing, and fake-binary tunnel spawn/stop).
4. `CEF_PATH="$HOME/.local/share/cef" cargo test --locked --manifest-path native/desktop/Cargo.toml` (including `*.trycloudflare.com` log redaction).
5. `node native/sidecar/build.mjs && node --test native/sidecar/smoke.test.ts` when Node SEA build is available.
