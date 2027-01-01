# TCG table: implementation plan

[Music over a whole match](docs/music-plan.md) covers musical memory, variation, harmonic transitions and synchronization between players.
[Decoupling the tabletop platform](docs/architecture-decoupling.md) plans separating the shared 3D room, presence, voice, dice and music platform from card-game state before adding TTRPGs.
[Fixing Pokémon Compendium issues](docs/compendium-fixes.md) sequences the 30 bugs and enhancements opened during the [Compendium test rollout](docs/compendium-tests.md).

A browser-based 3D card table for 2 to 10 players, hosted by one Node server. It installs any LackeyCCG plugin
from its `updatelist.txt`. Our own plugins sit on top of Lackey's and add placement buttons, playmat layouts and
game-specific animations. It is a table, not a rules engine: players decide everything, and the app helps with placement and routine work.

Magic and Pokemon are the two supported games. Other Lackey plugins should load and be playable as a plain table.

## 1. What I checked

- **Your Lackey install.** Magic: 70,765 cards and 70,526 images (3.5 GB), only 64 images missing.
  Pokemon: 21,666 cards but only 80 images, so 21,588 still have to come from pkmncards.com (about 3.4 GB if you ever fetch all).
- **All 52 update lists on lackeyccg.com.** 48 work and 4 are dead. I read the `plugininfo.txt` of all 48.
- **Lackey's own docs and program text**, for the command list and the features no plugin mentions.
- **claude-lackey.** Its zone, counter and stacking knowledge is reused in the Pokemon plugin (phase 5).

### What the 48 plugins need from us

| Area | What is out there |
|---|---|
| `plugininfo.txt` | 45 use the XML-like format, 3 use the old `PLUGINVERSION:"1.0"` format (Middle-earth, Babylon 5 twice) |
| Image sources | `CardGeneralURLs` (most), `CardURLFiles` (helper lists), `CardImageURLs` (one line per card, 11,000+ in Star Wars). One plugin may use several |
| General functions | draw, draw to table, fill hand, move card between zones, next/previous phase and turn, dice, coin, spawn, turn all cards |
| Card functions | turn 0/90/180/270, turn over, counters in 9 colours, note, clear, take control, hover, clone, ignore "turn all" |
| Other files | formats, booster packs, start positions, default chat buttons, sounds, phase images, card backs, clean-up lists |
| Card scripts | about 17,600 Magic script entries put buttons on a card: spawn its token, scry, look at the top N, set counters, roll |

### Traps found, which the parser must survive

- The files are not valid XML. Magic has a stray `</gamezone>` and a misspelled `PEREVIOUSTURN`; Pokemon has `//` comments.
  We need a tolerant tag reader, not an XML library.
- Line endings can be LF, CRLF or bare CR. Column headers vary (`Imagefile`, `Expansion`, `Set/Number`), so the first
  three columns are read by position: name, set, image.
- **Checksum:** add all bytes as signed values, skip CR and LF, subtract 1, keep the remainder after 100,000,000.
  This matches all 880 files listed for Magic and Pokemon. One local deck file differs, because Lackey saved 14 bytes of junk in its
  place; the copy on the site is fine.
- **Lackey's own folder contains bad files.** The same junk sits under two image names (one Pokemon, one Magic). The import
  therefore checks that every image really is one, and downloads the bad ones again.
- A failed download can look like a success (error page saved as a file). Never replace a good file with one that fails its
  checksum; keep the old one, report it, and do not retry forever.
- Update lists name their own destination paths, and one writes into Lackey's `secure/` folder. We only accept known
  folders and file types, and never `..`.
- Zone numbers differ by command: `/vp1` counts from 0, `/shuffle 2` counts from 1.
- `start.txt` refers to cards by their position in Lackey's sorted list. `claude-lackey/game.py` already has the sort rule.

## 2. Main decisions

| Topic | Choice | Why |
|---|---|---|
| Language | TypeScript everywhere | Client, server and plugins share the same types |
| Server | Node 26, `node:http` + `ws`, built-in SQLite | Few dependencies. SQLite's text search handles 92,000 cards |
| Client | Vite + Three.js, with Preact for menus and panels | 3D for the table, normal HTML for text-heavy screens |
| Truth | The server owns the game; clients send requests and receive events | Lackey sends hidden cards to everybody. We will not |
| Randomness | Server only | Shuffles, coins and dice cannot be faked. The roll lands on the server's result |
| Physics | Rapier, run on the server | Dice and coins really roll, and everybody sees the same roll |
| Images | They live in our server, linked from Lackey; missing ones download through one queue | No extra disk space, and Lackey keeps working |

**Images belong to our server, Lackey links to them.** Both folders are on the same disk, so each image becomes one file
visible in both places (a hard link). It takes no extra space, and deleting either folder does not harm the other.

### Image downloads

- **At most 2 connections in total**, for the whole server, however many players or games there are. They are kept open and
  reused. Plugin updates and "download all" share the same 2.
- **Loading a deck queues all its missing images at once.** Each image is queued only once, even if several decks need it.
- The queue is re-sorted whenever cards move:

| Priority | Images |
|---|---|
| 1 | Cards on the table, face up or face down |
| 2 | Cards in a hand, and cards being shown to someone |
| 3 | Top cards of each deck and of every other zone (the next 10) |
| 4 | Cards someone is looking at in the deck editor |
| 5 | The rest of the loaded decks |
| 6 | "Download all", if an admin starts it |

- Within a priority, players take turns, so one large deck does not hold up the others.
- On errors we wait longer between tries. An image that does not exist (404) is marked missing and retried after the next plugin update.
- A card revealed before its image arrives shows its name and text on a plain front, then changes to the picture.
- Players see only "12 images left" for their own deck, never names or order: the order would give away the top of the deck.

### Hidden information

- A client only learns what a card is when that player may see it. For everything else it gets an id and a card back.
- A zone you may not look into is sent to you only as a number of cards. A card gets a **new id when it enters a hidden zone or the zone
  is shuffled**, so nobody can follow it through a shuffle, or tell which card of a hand was played.
- **The front of a face-down card is plain black**, for every player including its owner, and the client is not told which image
  belongs there. The front texture is requested only when the card is revealed to that player.
- Owners may look at their own face-down cards when the plugin allows it. That opens a separate preview; the card on the table stays black.
- During a game, image addresses are random and issued per revealed card, so they say nothing about the card and cannot be guessed.
- Every event is filtered per viewer before sending. Automated tests check that no hidden name reaches the wrong player.
- Looking at hidden cards (peek, search deck, look at top N) is always announced in the log, as in Lackey.

### Folders

```
server/     rooms, game state, permissions, updater, image cache, uploads
client/     3D table, animations, menus, deck editor
shared/     types, messages, Lackey parsers, command parser
plugins/    OUR plugins: pokemon/, magic/
data/       installed Lackey plugins, images, decks, uploads, database (not in git)
```

## 3. The table

- **Seats:** two rows facing each other, as in your drawing. 2 players sit opposite; more players fill in to the sides (up to 5 per side).
  Everyone's camera starts behind their own mat.
- **Your hand** is fixed to the bottom of the view, so it stays reachable wherever you look.
- **Players are 3D stick figures** with balls for hands, sitting behind their mats. Each wears its player's portrait as a paper mask and
  holds that player's cards, the correct number, in the direction the player is looking. The fronts of those cards are black.
- **The head follows the player's camera.** The mask looks at what the player looks at. When someone zooms into another mat, the neck stretches
  like a giraffe's until the head is where their camera is. From phase 3 on, each player's camera position is sent to the others.
- **Start view:** low behind your own mat, height and angle taken from a screenshot you liked.
- **Shared files:** the only files players can share are their own playmat and their own portrait. Everyone sees them. A default
  playmat and portrait are provided. Images are resized before upload and checked by the server; anything else is refused.


| Input | Action |
|---|---|
| Hold right button and drag | Look around |
| Right click without dragging | Menu for the card, zone or table |
| Wheel | Lean in straight ahead, whatever the mouse points at; rolling back always returns to your seat, which never moves |
| Click a player / press Home | Look at that player's mat / return to yours |
| Left drag | Move cards; drag on empty table selects several |
| Hover, or hold a key | Large readable card with its text |

Your request uses right-hold for the camera and Lackey uses right-click for card menus. Telling them apart by movement keeps both.

**Card sharpness.** Sharp bilinear only matters when a card is drawn larger than its image (312x445 for Magic, 350x480 for
Pokemon). When it is smaller, which is normal on the table, mipmaps and anisotropic filtering are needed or the text shimmers.
One shader does both:

```glsl
vec2 px   = uv * texSize;
vec2 seam = floor(px + 0.5);
vec2 w    = clamp(fwidth(px), 1e-5, 1.0);            // 1.0 = plain filtering when the card is small
px = seam + clamp((px - seam) / w, -0.5, 0.5);
color = textureGrad(map, px / texSize, dFdx(uv), dFdy(uv));
```

**Decks are real stacks.** Every card in a deck is a thin 3D card lying on the one below, slightly uneven like a real pile. The
stack gets lower as you draw, the top card lifts off it, and a shuffle visibly mixes it. Discard piles work the same way, face up.
All face-down cards look alike, so the graphics card draws them together in one go and this stays fast. In a face-up pile, only cards you can see
get a front texture.

**Dice and coins really roll.** They are thrown across the mat of the player who rolls, tumble, bounce off its edges and off the decks, and
come to rest on it. They never push cards around.
- The server picks the result first, then simulates the throw. The die's starting position is turned so the chosen
  number ends on top. Physics stays real and the result stays fair.
- The server sends the recorded path to all players, so everybody sees the same roll.
- A throw that ends leaning or on its edge is thrown out and simulated again before anyone sees it.
- D4, D6, D8, D10, D12 and D20 have their real shapes. D100 is two D10. D3 is a D6 with each number twice. Other sizes use
  a blank die that shows the number.
- They fade out after a few seconds; the result is also in the log.

**Memory.** Textures use about 0.8 MB each, so we keep roughly 400 recent ones and drop the rest.

**Animations** are driven by game events, so all players see the same thing. Each can be skipped or shortened, and never blocks
input. On reconnect the table appears in its final state with no replay.

## 4. How our plugins extend Lackey's

Our plugin is a small folder that names a Lackey plugin and adds to it. Cards, zones, buttons and images still come from Lackey
and still update by themselves. Without one of ours, a Lackey plugin just gets a generic mat and Lackey's own buttons.

```jsonc
// plugins/pokemon/plugin.json (sketch)
{
  "extends": "lackey:pokemon",
  "updateList": "https://pkmncards.com/lackey/updatelist.txt",
  "slots": {
    "active":  { "at": [0, 0.15], "max": 1 },
    "bench":   { "at": [0, 0.55], "max": 5, "arrange": "row" },
    "prizes":  { "zone": "Prizes", "at": [-0.8, 0.3], "arrange": "grid 2x3" },
    "discard": { "zone": "Discard", "at": [0.8, 0.6] }
  },
  "actions": [
    { "label": "Active, face down", "from": "Hand", "to": "active", "face": "down" },
    { "label": "Bench",             "from": "Hand", "to": "bench",  "face": "up" },
    { "label": "Attach to...",      "pick": "ownCard", "attach": "under" }
  ],
  "counters": { "white": { "model": "damage", "step": 10 }, "blue": { "model": "poison" } }
}
```

- Actions are **always started by the player**. The slot limit is a warning, not a lock, because some cards change it.
- The layout only decides where a button puts a card. You can still drag anything anywhere.
- **Attached cards** are a core feature: energy, tools, auras and equipment follow the card they are on.
- Plain settings cover nearly everything. A plugin may add a small TypeScript file for special 3D effects.

## 5. Phases

Each phase ends with something you can open and try.

### Phase 1: How it looks and feels (done)
The riskiest part is whether the table feels good, so it comes first, with a fake game and some local images.
- Project setup, table, two mats, portraits, opponent's hand, your hand
- Right-hold camera, card menu, dragging, multi-select, hover preview
- Sharp bilinear shader; black fronts on face-down cards; draw, place, flip, turn and shuffle animations
- Decks as real stacks of cards; a D6, a D20 and a coin rolling over the mat with physics
- A stress scene with 6 players and 300 visible cards

**Done when** you like the feel, and the stress scene runs smoothly on your PC.

### Phase 2: Lackey plugins and images (done)
- Tolerant parsers for all the file types above, both `plugininfo` formats and all three image sources
- Install and update from an `updatelist.txt` URL: download only files whose checksum changed, apply them together, keep the old version if it fails. Wrong checksums are common
  (24 of the 48 lists), so a file that looks sound is used anyway, unless the plugin would lose many cards
- Automatic daily check of the update list itself (small, and never forgotten by authors the way `version.txt` can be), plus a "check now" button. Running games keep the version they started with
- Bring the images over from your Lackey folder as links; the download queue with its 2 connections
- Searchable card database
- Compatibility report that loads every plugin on Lackey's list: [docs/compatibility.md](docs/compatibility.md)

**Done when** all 48 lists load without a parser error, and adding a changed test list makes its new cards appear without a restart.

### Phase 3: Multiplayer (done)
- Create a room, join by link, choose name, portrait, colour and mat; 2 to 10 seats and spectators
- Send each player's camera to the others, a few times per second, so the figures move
- Server-owned state with per-player filtering, reconnecting, and a saved game after every action
- Load an existing `.dek` file, which queues its missing images; re-sort the queue as cards move
- Shuffle, draw, drag between zones and table, turn, flip, chat, action log

**Done when** you can play a full game of Pokemon or Magic by hand in two browsers, survive a page reload and a server
restart, and the hidden-card tests pass.

### Phase 4: Everything Lackey can do (done)
- All general and card functions from section 1, as buttons and right-click menus built from the plugin
- All dice sizes and throws of several dice or coins at once
- Counters in all colours, notes, hover, clone, spawn and token list, take control, attached cards
- Player stats and shared stats, phases and turns, random player
- Zones: shared zones (one for the whole table, such as Magic's "Shared"), the other side of double-faced cards, visibility per player, reveal, search, look at top N and put them back on top or bottom in order, random discard
- Arrows and marks on the table, grid with snapping, whispers, secret message, hidden mode, swap hands
- Typed commands with their short forms, several joined by `;`, saved chat buttons, and the card scripts
- Sounds: your Lackey sounds plus the plugin's own

**Done when** each supported Lackey command has a test, and the script buttons on Magic cards work.

### Phase 5: Our Pokemon plugin (done)
- Mat: active, bench, prizes, deck, discard, lost zone, shared stadium
- Buttons: active or bench (face down or up), turn over at start, set prizes, take prize, evolve (keeps damage and energy), attach, switch active, knock out (moves everything attached)
- Damage as physical 10/50/100 counters that drop on the card and are exchanged; poison and burn markers; asleep, paralysed and confused as turned cards
- Large coin flip

**Done when** a full game can be played using only buttons, with cards landing in the right place.

### Phase 6: Our Magic plugin (done)
- Mat: lands, creatures, other permanents, library, graveyard, exile, command zone
- Buttons: play to the right row, tap and untap, untap all, attach, stack identical lands and tokens, mulligan, commander to and from its zone
- 20 or 40 life, commander damage per opponent, other player counters such as poison
- +1/+1 and loyalty counters as dice that roll to the new value; tokens fade in; tap turns with weight

**Done when** a 4-player Commander game is comfortable.

### Phase 7: Deck editor (done)
- Search by any column, format filter, image grid, zones such as sideboard and commander
- Read and write `.dek` files, without touching the Lackey folder; paste and copy plain text lists; import your current decks
- Open booster packs from the plugin's pack files, into a deck or straight into a game zone

**Done when** you can build a deck from nothing, and Lackey opens it.

### Phase 8: Hosting and finishing (done)
- Room passwords, upload limits, admin page for plugins and disk use, backups, clearing out old tables
- One-command start and a guide for playing over the internet: [docs/hosting.md](docs/hosting.md)
- Named saves, start positions, settings for graphics quality and reduced motion
- Second run of the compatibility report, playing the oddest plugins by hand: Middle-earth, both Star Trek games, Rage and Redemption

**Done when** a friend can join from their own home with only a link.

**Order.** 1 and 2 are independent; 3 needs both. 4 comes before 5 and 6 because our plugins reuse its counters and attached
cards. 7 can move earlier: until then decks come from Lackey's `.dek` files.

## 6. Left out on purpose

- **Lackey's file commands** (`/get`, `/send`, `/delete`, `/download`, `/getscreen`): they let players reach into each other's
  computers. The only shared files are a player's own playmat and portrait.
- **Joining real Lackey games**, Lackey's lobby server, skins, and bots.
- **Rules**: no complete ones. Routine work is done for the players and the limits on playing Pokémon cards are enforced (see the end of this file), but `/allow` always leaves a way for what the server does not know.
- **Sound Share**, unless you want it later.
- Touch screens and phones: not designed for, though nothing blocks adding them.

## 7. Risks

| Risk | What we do |
|---|---|
| Images are slow to arrive with only 2 connections | Priorities put visible cards first; the plain front with name and text keeps the game playable |
| Card text hard to read in 3D | Hover preview from phase 1; tune the camera angle before building on it |
| A card site goes offline or blocks us | Everything is cached locally; slow, limited downloads; Lackey folder as fallback |
| Hidden cards leak through a new feature | One filtering step that all events pass through, with tests on every message type |
| Our plugin breaks when Lackey's changes | We refer to zones by name and show a clear warning if one disappears |
| Copyright of card images | Keep the server private, for you and your friends |

### After phase 8: always up to date
`server/news.ts` lays newer cards, formats and boosters over a plugin without touching its files; they are kept in `news.json` beside it.
`plugins/magic/news.ts` (Scryfall, MTGJSON) and `plugins/pokemon/news.ts` (TCGdex, pokemontcg.io, Bulbapedia) are the two sources.
They also say what is wrong in the plugin's own cards (`fixes`). For Pokémon `plugins/pokemon/check.ts` decides that by a vote, in which Bulbapedia (`bulbapedia.ts`) settles texts that are in doubt, because the plugin and pokemontcg.io share many mistakes. A line of the plugin that can be read is not replaced by one that cannot, unless Bulbapedia has the same; `SEEN` there holds what was read off pictures of cards because every source is wrong.
When the way of voting changes, `WAY` in `news.ts` has to go up, so that servers compare all cards again. If one fails, everything stays as it was.

### After phase 8: reading what cards say (begun)
`plugins/pokemon/text.ts` turns the text of Pokémon cards into data, as a first step towards doing routine work for the players.
One line there is one wording, so each new one helps every card that has it. A line is read to its last word or not at all; whatever is not read stays with the players, and so would
every other decision. `node tools/cardrules.ts` reports [how much is read](docs/card-rules.md) and what changed since the last run.

The server itself knows no game. What only one game has, such as its setup, its cards and its words, is code in its plugin: `plugins/<game>/rules.ts` exports it as `code` (`GameCode` in `server/rules/code.ts`),
and the server loads it for the games that have one. Where news, better pictures and the sounds of cards come from is in `sources.ts` beside it (`GameSources` in `server/sources.ts`).
A test keeps words of a game out of `server/`.

What happens by itself is decided by rulebooks (`server/rules/rulebook.ts`): the game asks a question, such as what is added to a card between turns, and small rules with names answer it.
[docs/rulebooks.md](docs/rulebooks.md) lists them all. Each table has its own, and a trace of what each rule did, which only the recording gets because it can name hidden cards.
Poison, Burn, the commander tax and what a phase does by itself work this way. When a phase begins, the rules say what happens and whether it waits; a phase that waits for nobody is passed.
The [Magic automation plan](docs/magic-automation.md) covers the default actions and phases to revisit, priority, the stack and how to use rulebooks and gates for them.

The limits on playing cards (`limits` in the plugin, `server/rules/limits.ts`) are a rulebook as well. It is asked before a command changes anything (`act` in `server/game.ts`), but not for what a card does while it is carried out.

Whether a Pokémon is Knocked Out is not saved but seen from the table each time (`beaten` in `server/game.ts`), so that whatever changes the damage also changes the question.

Whatever has to wait for players is an event gate (`server/rules/gate.ts`): a map of places and ways, checked when it is made, with named guards that say why a way is closed. Only where each player
is on it is saved with the table. Setting up Pokémon (`plugins/pokemon/setup.ts`) is the first one.

`plugins/pokemon/attack.ts` works out what attacks cost and how much damage they do, and `play.ts` carries them out in the same way as Trainers. If the text is not understood, players do it by hand.
`plugins/pokemon/play.ts` carries out Trainers from what was read of their text. What is still to do is a list of steps, saved with the table, so a card can wait for an answer like the setup does. A card is carried out
as a whole or not at all: `can` lists the steps that are known, and one more there, with its part in `carry`, helps every card that has it. Everything goes through what players could do by hand as well (`desk` in `server/game.ts`).
Abilities that a player uses go the same way (`ability` and `arrives` in `play.ts`). What was used this turn or in this game is saved with the table, and a Pokémon that comes from the hand while another card is carried out waits its turn (`came`).
What a Stadium says about "that player" is said to that player first (`yours` in `text.ts`), and is then read and used like an ability.
What always counts (`always` in `play.ts`) is looked up in all open cards each time damage or a Retreat Cost is worked out, so nothing has to be kept up to date when cards come and go. What follows from damage (`react`) is carried out at once, and only if nobody has to be asked.
How much HP there is (`capacity`) is worked out in the same way whenever somebody looks, so a Pokémon also falls when the card that gave it HP goes away. An attack leaves its mark on the card it hits (`struck`), which tells how a Pokémon fell when Prize cards are taken; more damage from elsewhere makes that void.
Who has abilities (`hushed`) and which types are worked out from the open cards as well, never saved. These texts can lead back to one another, so while one is worked out the others see what is printed (`asPrinted`).
What is true for a whole turn is kept for the player and not for a card (`stand` in the engine, `stands` in `play.ts`). "It", "that Pokémon" and "the new Active Pokémon" are replaced by what they stand for right after reading (`resolve` in `text.ts`), so that nothing has to guess later.
What happened to a card in a turn is noticed after each command (`notice` in the engine), so it does not matter whether a button, a card or a player's hand moved it. "For each of your Pokémon" is done for one after the other (`each`), and `bars` says which cards cannot be played.
An attack belongs to the Pokémon that uses it, not always to the Active one (`by`). `again` keeps the turn open after the first of two attacks. A mark without a turn lasts until its card leaves its place.
What a card keeps from its earlier stage is put behind its own lines (`text` in `play.ts`), so nothing else has to know about it. What happens to a card later waits in `came`: `fed` when something was attached, `beaten` when an attack beat it. Only `beaten` is still done when the attack ends the turn.
When a Pokémon loses an ability that let it carry more Tools, the extra ones are discarded by hand.
One line of an attached card can say several things (`several`); `textOf` makes a line of each, with the same text. `given` says what an Energy provides where it is: the last `provides` line that is true counts, and if one of them is not read, the old guess from the words does. `tidy` runs after every command that leaves nothing open, and discards what cannot stay on its Pokémon. That also undoes an `/allow` for the wrong Pokémon.
`repeat` puts its steps on the list once for each heads. `moved` is the Pokémon that a switch sent to the Bench, `thrown` what was discarded for the card (`old` leaves those out). A sentence such as "If you can't, you can't play this card" becomes `must`, a step that is never carried out: `resolve` makes what came before it the `cost`. Since `did` is about the last thing done, "If you healed any damage" is asked for each Pokémon by itself (`each`).
Older cards say the same things in other words, so their wordings stand together in one section of `text.ts` and mostly give steps that were there before. New are `arrange`, which becomes `order` with one question for each place and ends in `PlayTable.sort`, and `every` on `take`, which takes all that fit without a question. A "+" that is missing behind the printed damage is forgiven if the text says that there is more.
An ability with `from` is used from the hand or the discard pile, never in play: `apart` finds these cards, `lies` tells where one is, and `come` brings it out. `but` on a kind is for "excluding" and "that isn't", `apart` on a choice for different types. A card that is named in a text becomes `named`; words that look like a name but are a mark, such as those printed beside the stage, are listed at `titledCard`. `GameData.sent` keeps what was played this turn, for "if you played X". Things that move `spread` give one question for each card.
Before a card is played, `foiled` may ask for a coin and throw the card away, and after it `heeds` tells who reacts to it. Both are asked by `act` in the engine, which still knows no game. A named marker is a lasting effect (`marker`) that stays until its card leaves,
and a Pokémon that evolves takes it along. A Pokémon that becomes a Tool stays the same card: `countsAs` says what it is now, and `tied` holds what it does while it is attached.
New wordings go where similar ones are in `text.ts`, and each thing has one form: `plant` puts cards of a player on their own Bench, `lose` is for the Lost Zone, `look` with `open` shows cards to everybody, `as many as` counts first and then does something that often, and `trait` is any mark on a card. Two wordings that fit the same text have to give the same data, or the card stays with the players.
`bond` ends a lasting effect when a Pokémon leaves its place. `ending` runs at the end of a turn before anything between turns, `twice` lets one more card be attached, `returns` sends a discarded card back to the hand, and `stand` without a turn lasts for the rest of the game.
`can` in `play.ts` says for each step whether it can be carried out, and one that is refused leaves the whole attack, ability or card to the players. [docs/remaining-cards.md](docs/remaining-cards.md) explains how to find these and how to go on with the wordings.
`doubts` compares each text with what was read of it. When it finds more after a change, read those lines: either something was lost, or it does not know a new rule yet.
Next come more wordings again: `docs/card-rules.md` lists them by how many cards they hold back.
