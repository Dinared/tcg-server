# Native tabletop client

An experimental Rust terminal client for creating and joining TCG tables. It
uses the same server as the browser. An embedded QuickJS runtime executes
bundled TypeScript shared with the browser for commands and plugin actions.

See the [native desktop implementation plan](PLAN.md), the
[desktop client README](desktop/README.md) (CEF OSR + `wgpu` GUI, local/LAN
sidecar hosting, `server.txt` auto-connect, and packaging), and
[third-party licenses](THIRD_PARTY_LICENSES.md).

## Packaging & `server.txt`

- Linux AppImage staging: `node native/package/build-appimage.mjs`
- Windows single-`.exe` packer: `node native/package/build-windows.mjs` (uses
  `native/bootstrapper/` and `native/src/runtime_cache.rs` with `TTPACK01`
  trailer + zstd payload and `TABLETOP_PORTABLE_EXE` discovery for `server.txt`)
- Place a `server.txt` file containing an `http://` or `https://` server origin
  or `/t/<id>` invite URL next to the executable (or `$APPIMAGE`) to
  auto-connect on launch. Invalid or unreachable URLs open the built-in
  Launcher error-recovery screen.

## Build

Use Node.js 24 or later, a Rust toolchain with Cargo, and a C compiler for QuickJS.
From the repository root, install the JavaScript dependencies and build the client.

```sh
npm ci
cargo build --manifest-path native/Cargo.toml
```

## Create a table

For a local server, run `npm run dev` in another terminal. Once the server
has installed a card plugin, pass its base URL and your player name. The
client lists the games and prompts you to choose one.

```sh
cargo run --manifest-path native/Cargo.toml -- http://127.0.0.1:3000 --name Alice
```

To choose Pokémon directly, run this once Pokémon is installed on the
server.

```sh
cargo run --manifest-path native/Cargo.toml -- http://127.0.0.1:3000 --name Alice --plugin pokemon
```

The client prints a shareable URL on the `Created table` line and then joins
as a player. Add `--password` followed by a password to lock the new table.

## Join a table

Copy the full invitation URL from the browser's Invite button or from the
native client that opened the table. The following example prompts for that
URL. Leave off `--name Alice` to watch anonymously.

```sh
printf 'Table invitation URL: '
IFS= read -r invite
cargo run --manifest-path native/Cargo.toml -- "$invite" --name Alice
```

If an invitation points to a missing table, an interactive session with a
player name asks whether to open a new table on that server. Choose no if you
want to get a current invite from the host. With `--name` and `--plugin`,
the client creates a new table after the server reports that the invite is
missing. An invite to an existing table joins that table.

For a password-protected table, type `password YOUR_PASSWORD` when prompted.
Type `help` for the available terminal commands, `view` for the current table
snapshot, and `players` for the people at the table. When seated, use `actions`
to list the available table actions and `action ID` to run one. Use
`menu CARD_ID` to inspect a card menu and `press CARD_ID ACTION_ID` to run an
action from it. Type shared slash commands such as `/draw` and `/say Hello`
directly. Type `quit` to disconnect.

Use `deck /path/to/deck.txt` to load a UTF-8 deck file in a format the server
supports. This replaces your cards at the table. Run `/draw` and then `cards`
to get the IDs of cards in your hand.

On a Pokémon table, use `cards` to find an Energy card and the Pokémon you want
to attach it to. If `menu ENERGY_ID` lists `attach:pick`, run
`press ENERGY_ID attach:pick` and then `pick POKEMON_ID` with the IDs from
`cards`. Run `pick` on its own to cancel.

The CLI does not save seat keys or reconnect automatically. A new connection
with `--name` requests a new seat. The server can keep your previous seat after
you disconnect. Commands for browser-local actions appear as `local:` messages
in the terminal.

## Smoke test

After building the debug binary as shown above, run this from the repository root.

```sh
node --test native/smoke.test.ts
```

The tests use the real room and WebSocket code on temporary loopback ports.
They cover loading and drawing from a deck, running a plugin action and a
slash command, and observing the table as an anonymous watcher. They also
cover creating a password-protected table, joining via the printed invite,
and opening a new table after a missing invite when a plugin is specified.
