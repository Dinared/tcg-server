# Third-Party Licenses

`tabletop-desktop` and its bundled sidecar (`tabletop-server`) include or link against the following third-party software and assets. Full license texts are supplied by each upstream distribution or npm/Cargo package registry.

## Runtime & Core Dependencies

| Component | License | Role |
| --- | --- | --- |
| Chromium / CEF (`cef` 158.1.1+158.0.7, `libcef.so` / `libcef.dll`) | BSD-3-Clause (plus bundled Chromium component licenses in `credits.html` / upstream archive) | Offscreen browser UI, WebRTC, Web Audio, CSS/IME |
| Node.js 24 (bundled SEA runtime in `tabletop-server`) | MIT (plus V8 BSD-3-Clause, OpenSSL Apache-2.0, ICU Unicode License, zlib) | Embedded local/LAN HTTP & WebSocket game server |
| `@dimforge/rapier3d-compat` | Apache-2.0 | Deterministic 3D dice physics WASM on server |
| RNNoise (bundled WASM in `client/`) | BSD-3-Clause | Client-side voice noise suppression |
| `wgpu` / `naga` / `winit` | MIT OR Apache-2.0 | Windowing, GPU rendering, WGSL shader compilation |
| `rquickjs` / QuickJS (`tabletop-client` CLI only) | MIT | Headless CLI command evaluation |
| `ruzstd` (`tabletop-bootstrapper` only) | MIT | Pure-Rust zstd decompression for Windows portable `.exe` |
| `image` (PNG/JPEG/WebP/GIF/BMP decoders) | MIT OR Apache-2.0 | Card face, portrait, hologram, and voxel sprite decoding |
| `serde` / `serde_json` / `bytemuck` / `anyhow` / `url` / `ureq` / `tungstenite` / `pollster` | MIT OR Apache-2.0 | Serialization, networking, async helpers |

## Bundled Assets

- **`client/src/models/*.glb`**: Project-authored low-poly room, chair, avatar figure, and crowd table meshes embedded via `include_bytes!`.
- **`client/src/textures/wood.jpg`**: Embedded wood grain texture bundled in the repository client assets.
- **Client audio & procedural synthesis**: Web Audio synthesized cues and any repository-bundled audio files follow the repository license unless noted alongside the asset.
- **Card plugins & downloaded card art**: User-installed plugins, databases, and card artwork downloaded at runtime live in `DATA_DIR` and remain outside the core distributable.

## Optional Runtime Downloads

- **`cloudflared` (Cloudflare Tunnel, Apache-2.0)**: Not bundled in the distributable. When a host explicitly opts into Cloudflare Quick Tunnel sharing, `tabletop-desktop` downloads a pinned official release (`2026.12.2`) on demand into the runtime cache and verifies its SHA-256 checksum before execution.
