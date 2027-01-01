# Decoupling the tabletop platform from card games

Today the 3D social tabletop—rooms, seats, gaze and reaching arms, spatial WebRTC voice, Rapier3D physics dice, synchronized adaptive music, chat, saves and backups—is tightly coupled to card-game state, Lackey plugins, opposing playmats and Pokémon-shaped rule hooks. Before adding a third game genre (TTRPGs) and alongside [Magic automation](magic-automation.md), separate the codebase into a **reusable tabletop platform** and **pluggable game modes**, with the existing card table becoming the first mode.

Keep every step behavior-preserving. Existing saved rooms (`data/rooms/*.json`), backups, Lackey plugins, Pokémon rules and Magic manual play must keep working without manual migration. This plan complements [docs/maintainability.md](maintainability.md) (which splits Pokémon's internal grammar and execution files) and unblocks [docs/magic-automation.md](magic-automation.md) (whose first step requires keeping Pokémon-specific setup and `desk` assumptions out of Magic's adapter).

## Target boundaries

| Layer | Responsibility | Must NOT depend on |
|---|---|---|
| **Tabletop platform** (`server/rooms.ts`, `server/roll.ts`, `server/music.ts`, `server/sockets.ts`, `shared/platformMessages.ts`, `client/src/shell/`) | Room lifecycle, persistence and backups, passwords and moderation, seats and roles (`player`, `gm`, watchers), presence (`gaze`, `reach`, `bump`), WebRTC voice signaling, physics dice/coins, synchronized music timeline, chat/whispers/log/TTS, proposals/votes, and the 3D room/lighting/camera/avatar shell. | `Game`, `GameCard`, `CardDb`, `Fronts`, `Plugins`, `Lackey`, `Ours`, `CardTable`, `Holograms`, `CardSprites`, battle animations, or any game-specific rulebook. |
| **Genre mode engine** (`server/mode.ts`, `server/modes/card.ts`, `shared/cardMessages.ts`, `client/src/modes/card/`) | Owns authoritative mode state, per-viewer redaction, mode commands, table surface layout, dice bounds/obstacles, chat mention links, mode-specific saves serialization, and the 3D surface renderer. Starts with `card`; later hosts `ttrpg`. | Other genre modes. |
| **Game plugin** (`plugins/pokemon/`, `plugins/magic/`, Lackey plugins, future TTRPG systems) | Game-specific rules, setup gates, card text parsing, assets/sources, music observers and visual presets inside a single mode. | Core platform internals outside its mode's narrow adapter. |

## Current coupling inventory

| Area | Files today | What is coupled |
|---|---|---|
| Core card state & rule hooks | [server/game.ts](../server/game.ts), [server/rules/code.ts](../server/rules/code.ts) | `GameCard` and `GameData` hold Pokémon-only tracking (`grown`, `shrunk`, `rose`, `healed`, `spared`, `struck`, `worse`, `deep`, `fallen`, `held`, `chooser`, `binned`, `halted`, `came`, `lost`, `again`, `attacks`, `extraTurn`, `endAfterDraw`, `skipDraw`, `waiting`). `CONDITIONS` hardcodes Pokémon conditions. `PlayTable` and `GameCode` expose Pokémon-shaped verbs (`bench`, `prizes`, `mons`, `evolve`, `devolve`, `stadium`, `active`). |
| Room session host | [server/rooms.ts](../server/rooms.ts), [server/main.ts](../server/main.ts) | `Room` directly constructs `new Game(...)`, stores `CardDb`/`Fronts`/`Mentions`/`Plugins`/`Downloads`/`Ours`/`Voices` on `Services`, and handles both platform messages (`gaze`, `voice`, `say`, `roll`, `save`, `password`) and card commands (`deck`, `pack`, `spawn`, `tokens`, `Command`) in one switch. |
| Table geometry & dice physics | [shared/layout.ts](../shared/layout.ts), [server/roll.ts](../server/roll.ts) | Seat placement assumes two opposing rows of fixed `MAT_W × MAT_D` card mats. `RollRequest` and `simulate()` hardcode seat mat bounds and `CARD_W × CARD_H` deck-pile colliders. |
| Wire protocol & music inputs | [shared/messages.ts](../shared/messages.ts), [shared/types.ts](../shared/types.ts), [server/music.ts](../server/music.ts) | `ToServer`, `ToClient`, `RoomInfo`, `PlayerInfo` (`mat`, `deck`, `stats`, `damage`) and `TableInfo` (`attacks`, `attacking`, `types`) flatten platform and card-table fields into single unions. `MusicInput.update` takes card-specific `TableCard[]`, `Ours` and `Field['seat'][]`. |
| 3D client & lobby | [client/src/table.ts](../client/src/table.ts), [client/src/room.ts](../client/src/room.ts), [client/src/game.ts](../client/src/game.ts), [client/src/lobby.ts](../client/src/lobby.ts) | `openTable` unconditionally mounts `CardTable`, `Holograms`, `CardSprites`, `Effects`, `ActionCam`, `ActionPanel`, `RadialMenu`, `PokemonMusic`, deck/pile/spawn windows and opposing cloth mats. The lobby only creates tables from installed Lackey card plugins via `/api/games`. |

## Implementation order

Complete the phases in order. Each phase should land as one or more small, revertible commits that keep `npm run check`, `npm test` and `npm run build` green.

### Phase 1: Purge Pokémon-specific state and hooks from the card core

Unblocks [Magic automation](magic-automation.md) immediately and stops game-specific fields from accumulating on `GameData` and `PlayTable`. Pair with step 4 of [docs/maintainability.md](maintainability.md).

- [ ] Move Pokémon-only fields out of `GameData` and `GameCard` in [server/game.ts](../server/game.ts) into `GameData.saved.pokemon` and an opaque per-card plugin record (`card.ext?: Record<string, unknown>`). Keep a load-time upgrade path in `upgrade()` so existing rooms and saved fixtures with top-level legacy fields hydrate cleanly and round-trip without data loss.
- [x] Remove hardcoded `CONDITIONS = ['poisoned', 'burned', 'confused', 'asleep', 'paralyzed']` and Pokémon-named helpers from [server/game.ts](../server/game.ts); read condition lists from the plugin (`ours` or plugin code).
- [x] Narrow `GameCode` and `PlayTable` in [server/rules/code.ts](../server/rules/code.ts) to generic card-table operations (`CardTable`: zones, slots, counters, attachments, marks, questions, coin flips, turn flags, public log). Move Pokémon-specific convenience methods (`bench`, `benchMax`, `room`, `prizes`, `mons`, `evolve`, `devolve`, `stadium`, `discardStadium`, `ground`, `active`, `addPrizes`, `topToPrizes`, `prizesToHand`, `prizesToDeck`, `tradePrize`, `swapPrize`, `shufflePrizes`, `banish`) into a Pokémon adapter inside [plugins/pokemon/table.ts](../plugins/pokemon/table.ts) built on those primitives.
- [x] Expand the boundary test in [test/rulebooks.test.ts](../test/rulebooks.test.ts) so `server/rules/code.ts` stays free of Pokémon-specific adapter helpers alongside the existing `server/` word boundary check.

**Exit check** — All existing Pokémon, Magic, phase, knockout and compendium tests pass unchanged; `node tools/cardAudit.ts` shows zero reading regressions; a legacy saved-room fixture reloads identically; Magic's planned `plugins/magic/rules.ts` can implement `GameCode` without adding Magic fields to `GameData`.

### Phase 2: Generalize table layout, viewer roles and dice physics bounds

Removes the hardcoded "two rows of opposing card mats" and "symmetric peers only" assumptions from shared geometry and physics without changing how card tables look or feel.

- [x] Define a `TableLayout` interface in [shared/layout.ts](../shared/layout.ts) providing `seats(count)`, `tableBounds(taken, extras)` and `seatCamera(seat)`. Implement the existing 2-row opposing-mat layout as `opposingMatsLayout` (default for card tables) so future layouts (such as perimeter seats around a shared center map) plug in without touching `Room` or `Figures`.
- [x] Generalize `RollRequest` in [shared/types.ts](../shared/types.ts) and [server/roll.ts](../server/roll.ts) so callers pass an explicit drop `area` (center, half-extents, throw direction) and generic box `obstacles[]` instead of `seat`/`seats` + card-sized `piles` (`CARD_W`, `CARD_H`). Have the card table compute `area` and pile obstacles from its mat geometry before calling `roll()`.
- [x] Introduce an extensible seat role (`type SeatRole = 'player' | 'gm'`, defaulting to `'player'`) and a viewer descriptor (`type Viewer = { seat: number | null; role: SeatRole }`) in room state and state-projection helpers. All existing card rooms default every seat to `'player'` with identical visibility rules; asymmetric GM visibility can later be layered onto `Viewer` without refactoring `Room` connection handling.

**Exit check** — Card tables render with identical coordinates and dice behavior; unit tests exercise `roll()` and `TableLayout` with a synthetic non-mat table geometry and non-card obstacles.

### Phase 3: Split the wire protocol and music observer contract

Separates platform transport messages from card-table messages so a second genre does not pollute or break the shared WebSocket protocol.

- [x] Split [shared/messages.ts](../shared/messages.ts) into:
  - `shared/platformMessages.ts`: `Profile`, `PlayerBase`, `WatcherInfo`, `UnnamedInfo`, `SavedGame`, `LogLine`, `VoiceServer`, `MusicSnapshot`, `MusicPong`, `Proposal`, and platform `PlatformToServer` / `PlatformToClient` unions (`hello`, `welcome`, `players`, `log`, `gaze`, `reach`, `bump`, `voice`, `signal`, `roll`, `say`, `whisper`, `secret`, `reveal`, `profile`, `save`/`saves`/`unsave`, `propose`/`agree`, `password`, `playersonly`, `sendaway`, `remove`, `leave`, `notice`, `gone`, `music*`).
  - `shared/cardMessages.ts`: `Command`, `StateMessage`, `TableView`, `TableCard`, `SeenCard`, `CardActionAvailability`, `ActionCue`, `Asked`, `TableInfo`, `RoomCardInfo`, and `CardToServer` / `CardToClient` unions (`deck`, `pack`, `spawn`, `tokens`, `peek`, `browse`, `shown`, `playable`, etc.).
  - Re-export both from [shared/messages.ts](../shared/messages.ts) until all callers migrate.
- [x] Add `mode: string` (defaulting to `'card'`) to `RoomInfo` and isolate card-specific room metadata under `card` (or a discriminated `mode` union) while keeping existing fields working during transition.
- [x] Decouple `MusicInput` in [server/music.ts](../server/music.ts) from card-specific `TableCard[]` and `Ours`: let `RoomMusic` consume `{ input: Now; cues: MusicCue[] }` produced by the active mode's own music observer, so TTRPGs can drive the same synchronized music timeline from scenes, tension or combat state.

**Exit check** — `shared/platformMessages.ts` and `server/music.ts` have zero imports from `lackey/`, `ours.ts`, `zones.ts`, `battle.ts` or `cardMessages.ts`; all client/server protocol and music sync tests pass.

### Phase 4: Extract `TableMode` and `CardTableMode` from `Room`

Turns `Room` into a genre-agnostic multiplayer session host and makes the card game its first pluggable mode.

- [x] Define `TableMode` and `ModeFactory` in `server/mode.ts` with a narrow contract:
  - `kind` (e.g. `'card'`), `layout`, `create(config)`, `load(saved)` and `save()`.
  - `roomInfo()` and `playerMeta(seat)` for `welcome` and `players` broadcasts.
  - `sync(viewer, full)` returning mode-specific state messages for a connecting or updated client.
  - `onSeatJoin(seat)`, `onSeatLeave(seat)` and `onProposalPassed(what, name)` for lifecycle hooks.
  - `receive(viewer, message, ctx)` for mode-specific commands, using a small `ModeContext` (`log`, `whisper`, `roll`, `broadcast`, `sendTo`, `saveNow`, `record`).
  - Optional `resolveMentions(text)` (for `@card`/`#mechanic` chat links), `rollSurface(seat)` (for physics dice bounds/obstacles) and `musicObserver(saved)` (for `RoomMusic`).
- [x] Move card-table room orchestration (`Game`, `CardDb`, `Fronts`, `Mentions`, `Plugins`, `Downloads`, `Ours`, `Voices`, deck loading, booster packs, token spawning, card proposals) out of [server/rooms.ts](../server/rooms.ts) into `server/modes/card.ts` (`CardTableMode`).
- [x] Update `Saved` and `Aside` serialization in [server/rooms.ts](../server/rooms.ts) to include `mode?: string` (defaulting to `'card'` when absent) and store mode state under `state` (falling back to legacy `game` + `rules` + `plugin` fields on read). Existing `data/rooms/*.json` and `data/backups/` continue loading untouched.
- [x] Register modes in [server/main.ts](../server/main.ts) so `/api/games` and `POST /api/rooms` dispatch through the mode registry rather than assuming every room requires a Lackey `plugin`.

**Exit check** — `server/rooms.ts` has zero imports from `game.ts`, `cardDb.ts`, `fronts.ts`, `plugins.ts`, `ours.ts`, `decks.ts`, `editor.ts` or `lackey/`. Add a unit test spinning up a real `Room` with a minimal in-memory `StubMode` (join, gaze, voice roster, chat, physics dice roll, save and reload) with zero card plugins loaded.

### Phase 5: Separate the 3D client shell from the card surface

Mirrors the server split on the browser side so adding a TTRPG 3D surface (battlemap, standees, GM screen, sheets) reuses the entire room, lighting, avatar, voice, dice and music experience.

- [x] Define a `TableSurface` interface in `client/src/surface.ts` that mounts onto a shared Three.js `Scene` and `TableShell`: receives `onMessage(m)`, `onPlayers()`, `onResize()`, `update(dt, now)` and exposes raycast/pointer handlers, surface overlay DOM, and disposal on leave.
- [x] Split [client/src/table.ts](../client/src/table.ts), [client/src/room.ts](../client/src/room.ts) and [client/src/game.ts](../client/src/game.ts) into:
  - **Platform shell** (`client/src/shell/`): `RoomConnection` (`client/src/shell/connection.ts`), `TableRoom` (`client/src/shell/room.ts`), and `TableShell` (`client/src/shell/tableShell.ts`).
  - **Card surface** (`client/src/modes/card/surface.ts`): mounted on `createTableShell` from the thin entrypoint in [client/src/table.ts](../client/src/table.ts).
- [x] Update [client/src/lobby.ts](../client/src/lobby.ts) so the start page renders entries from the mode registry (card plugins as today, plus any non-card mode) and does not block room creation on Lackey plugin downloads when non-card modes are available.

**Exit check** — Card tables behave and render identically (including `?fps`, `?hour=`, Action Cam, radial menu, adaptive music and reconnect). An import-boundary test verifies `client/src/shell/` imports nothing from `client/src/modes/card/`, `client/src/battle/`, `shared/cardMessages.ts`, `shared/ours.ts` or `plugins/`.

### Phase 6: Validate the boundary with a non-card smoke mode (TTRPG readiness gate)

Proves the platform is truly decoupled before writing real TTRPG features.

- [x] Implement a tiny, test-only (or dev-only) `SandboxMode` + `SandboxSurface` using a perimeter `TableLayout` around a shared center board, one GM seat (`role: 'gm'`), one movable token, and a secret GM roll visible only to the GM while the shared table stays synced. (`SandboxMode` server smoke test is in [test/platform-decoupling.test.ts](../test/platform-decoupling.test.ts); client `SandboxSurface` is in [client/src/modes/sandbox/surface.ts](../client/src/modes/sandbox/surface.ts).)
- [x] Verify that `SandboxMode` requires **zero edits** to `server/rooms.ts`, `server/roll.ts`, `server/music.ts`, `server/sockets.ts`, `shared/platformMessages.ts` or `client/src/shell/`. Any edit needed there marks a leaked card assumption to fix before starting TTRPG development.

**Exit check** — End-to-end test opens a `SandboxMode` room, connects a GM and two players, verifies GM-only visibility, rolls physics dice on the center board, saves, reloads and cleans up without touching any card-table code.

## Non-goals and sequencing

- **No TTRPG gameplay features in this plan.** Battlemaps, fog of war, character sheets, handouts, dice formula parsers and GM screens belong in their own plan once Phase 6 passes.
- **No Pokémon ruling or wording changes, and no UI redesign.** Keep behavior identical so regressions are immediately obvious.
- **Sequencing with Magic automation:** Finish **Phase 1** (and step 4 of [docs/maintainability.md](maintainability.md)) first—that immediately gives [docs/magic-automation.md](magic-automation.md) a clean `GameCode` and `GameData` boundary. **Phases 2–5** can proceed incrementally without blocking Magic work, and **Phase 6** serves as the gate before starting TTRPGs.

## Verification and rollback

Run the full verification suite on the baseline and after every phase:

```sh
npm run check
npm test
npm run build
git diff --check
```

When touching Phase 1 (`server/game.ts`, `server/rules/code.ts` or `plugins/pokemon/`), also verify rulebook docs and the Pokémon card corpus audit:

```sh
node tools/rulebooks.ts
node tools/cardAudit.ts decouple-before
# ...apply phase changes...
node tools/cardAudit.ts decouple-after decouple-before
```

Add and maintain two permanent guardrails in `test/`:

1. **Import-boundary test** (extending [test/rulebooks.test.ts](../test/rulebooks.test.ts)): fails if platform files (`server/rooms.ts`, `server/roll.ts`, `server/music.ts`, `shared/platformMessages.ts`, `client/src/shell/*`) import card-mode or plugin modules.
2. **Legacy save compatibility test**: loads a pre-decoupling saved-room JSON fixture (with no `mode` field and top-level `game`/`rules`/`plugin` keys) and verifies lossless upgrade, play and re-save.

Keep formatting, mechanical moves and interface extractions in separate commits so any phase can be reverted cleanly without losing characterization tests or saved-room compatibility fixtures.
