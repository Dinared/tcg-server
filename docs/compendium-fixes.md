# Plan for fixing Pokémon Compendium issues

Adding the [Pokémon Compendium test suite](compendium-tests.md) in PR #205 and correcting the first batch in PR #232 surfaced **30 open issues** (23 bugs and 7 enhancements: `#197–#204`, `#209–#227`, `#229–#231`), corresponding to **63 directly fixable backlog variants** in [backlog.json](../test/fixtures/compendium/backlog.json) (plus 3 non-copy-limit format/physical entries noted under `#204` and 1 regression-only bug `#231`).

This plan orders all 30 issues into seven phases so low-risk predicate and playability fixes land first, changes touching the same state machines are batched once instead of rewritten repeatedly, and new subsystems respect [docs/architecture-decoupling.md](architecture-decoupling.md) and [docs/maintainability.md](maintainability.md).

## Working rules

- **Close the loop on every fix:** reproduce with a failing scenario first, land the fix and its Compendium scenario(s) together, remove the resolved keys from [test/fixtures/compendium/backlog.json](../test/fixtures/compendium/backlog.json) and decrement the per-era `budget` by the exact number of newly covered variants.
- **One topic per commit:** keep formatting, grammar additions, engine fixes and refactors in separate commits, running `npm run check`, `npm test` and `npm run build` on each.
- **Guard existing rulings and the card corpus:** any edit to [plugins/pokemon/text.ts](../plugins/pokemon/text.ts) or shared matchers in [plugins/pokemon/play.ts](../plugins/pokemon/play.ts) must be checked with `node tools/cardAudit.ts` before and after to ensure zero unintended reading regressions across the 21k-card corpus.
- **Preserve platform boundaries and saves:** avoid adding new Pokémon-only top-level fields to `GameData` in [server/game.ts](../server/game.ts). Keep new Pokémon state (batched Knock Out queues, Tiebreaker state, rules-era context, tournament penalties) JSON-safe and under Pokémon-owned saved state (`GameData.saved.pokemon` or narrow `GameCode` hooks), with existing saved rooms (`data/rooms/*.json`) loading unchanged.

## Phase overview

| Phase | Focus | Issues | Kind | Primary files | Backlog variants |
|---:|---|---|---|---:|---:|
| 1 | Card classification, traits & multi-piece rules | `#216`, `#229`, `#217`, `#200`, `#220` | 5 bugs | `plugins/pokemon/play.ts`, `text.ts` | 7 |
| 2 | Playability gates, choice minimums, costs & ownership | `#199`, `#230`, `#212`, `#215`, `#198`, `#231` | 6 bugs | `plugins/pokemon/play.ts` | 10 (+ `#231`) |
| 3 | Damage math, protection scope & attack/copy execution | `#211`, `#218`, `#201`, `#202`, `#209`, `#213`, `#214`, `#219` | 7 bugs, 1 enh. | `plugins/pokemon/attack.ts`, `play.ts`, `text.ts` | 9 |
| 4 | Legacy wordings & Energy card-vs-unit counting | `#203`, `#221` | 1 bug, 1 enh. | `plugins/pokemon/text.ts`, `play.ts` | 3 |
| 5 | Checkup order, batched Knock Outs, Prizes & victory | `#210`, `#197`, `#223`, `#224`, `#222` | 4 bugs, 1 enh. | `server/game.ts`, `plugins/pokemon/play.ts`, `text.ts` | 9 |
| 6 | Deck-construction validation & newest-printing text | `#204`, `#227` | 2 enh. | `plugins/pokemon/`, `server/decks.ts`, `server/rules/code.ts` | 19 (+3 scoped out) |
| 7 | Rules-era context & tournament Prize Loss penalties | `#226`, `#225` | 2 enh. | `plugins/pokemon/play.ts`, `attack.ts`, `server/game.ts` | 6 |

Total: **30 issues**, **63 backlog variants** directly unlocked (+ `#231` regression coverage and 3 explicitly scoped-out metadata rulings under `#204`).

---

## Implementation order

### Phase 1: Card classification, traits and multi-piece rules

Pure read-only classifiers and piece restrictions in [plugins/pokemon/play.ts](../plugins/pokemon/play.ts) and [plugins/pokemon/text.ts](../plugins/pokemon/text.ts). Zero save-format risk; fixing these first stops misclassified cards from skewing search, targeting and protection checks in later phases.

- [ ] **#216 — Old-style Pokémon Tools are not Items** (`modern/1814/a`): update `IS.item` in `plugins/pokemon/play.ts` so any card whose `Stage` matches `Pokemon Tool` (including legacy `Trainer - Item - Pokemon Tool`) is excluded from `item` while staying matched by `tool` and `trainer`.
- [ ] **#229 — Original EX-series Pokémon ex have no Rule Box** (`modern/1828/a#ruleBox`): narrow the `(ex)` branch of `RULE_BOX` in `plugins/pokemon/play.ts` so it checks for SV-era `RegMark` (or equivalent set/print metadata) rather than matching every `(ex)` Stage. Keep `"Pokémon ex"` name/tag matching identical across both eras.
- [ ] **#217 — Separate XY Mega Evolution from Mega Evolution ex** (`modern/2235/a`): split the single `Mega` trait in `plugins/pokemon/text.ts` and `fits()` in `plugins/pokemon/play.ts` so XY-era `"Mega Evolution Pokémon"` (`Stage` starting with `Mega` / `Mega -`) does not match SV-era Mega Evolution ex (`(Mega)`), and vice versa.
- [ ] **#200 — V-UNION pieces and LEGEND halves in stat searches and bench effects** (`modern/822/a`, `modern/1618/a`, `modern/1619/a`):
  - In `fits()`, exclude `V-UNION` pieces and `Legend` halves from stat-based predicates (`maxHp`, `fare` / Retreat Cost) regardless of printed fields on individual halves/pieces.
  - Block single `V-UNION` pieces from entering play via non-combine effects (`take` to bench, `come`, bench-from-discard), allowing only the four-piece `combine` step.
- [ ] **#220 — LEGEND half milled from deck is not "a Pokémon" in discard** (`modern/829/a`): in the milled-card condition check used by Primeape's Top Drop in `plugins/pokemon/play.ts`, treat a Stage `Legend` half as not a Pokémon. Keep `IS.pokemon` unchanged for normal deck/discard searches so ruling `modern/1109/a` stays green.

**Exit check** — `node tools/cardAudit.ts` reports only expected Mega-trait diffs (if any); all 7 backlog entries are registered and passing; `modern/1109/a` and `modern/1828/a` both pass with positive and negative controls.

---

### Phase 2: Playability gates, choice minimums, costs and attached-card ownership

Consolidates all `idle()`, choice-bound, attachment-limit and Ability-ownership fixes in [plugins/pokemon/play.ts](../plugins/pokemon/play.ts) so playability rules share one consistent model.

- [ ] **#199 & #230 — No-effect gates and cost-adjusted draw checks** (`modern/840/a`, `modern/924/a`, `modern/925/a`, `modern/2149/a`, `modern/2343/a#sevenCards`):
  - Extend `idle()` / `begin()` / `hinders()` so draw steps (and cost-gated draw Abilities like Reconstitute) are refused when the deck is empty, search Trainers that only search an empty deck are refused (`840`), and heal / `heal up to` / flip-gated heal Trainers are refused when no eligible target has damage or a removable Special Condition (`925`).
  - In `idle()` case `'draw up to'`, subtract the exact number of cards that a preceding hand-discard cost removes from hand before comparing against the target hand size (`2343`: 7 cards in hand with Basic Fire Energy discards to 6 and draws 1; 8 cards is still refused).
  - Verify existing passing Trainer/Ability scenarios that legitimately play into empty zones (e.g. mandatory-side-effect cards or cards with secondary effects) remain playable.
- [ ] **#212 — Context-aware `'up to X'` minimums** (`modern/2301/a`): update `options()`, `outside()` and `toStrip()` so `'up to X'` uses minimum `0` during attack effects, minimum `1` for Trainer and Ability effects (when at least one legal target exists and the search is not a public-vs-hidden fail-to-find deck search), and minimum `1` for an unspecified deck/discard `"any card"` search.
- [ ] **#215 — Technical Machines stack separately from Pokémon Tools** (`modern/921/a`, `modern/923/a`, `modern/928/a`): distinguish legacy Technical Machine attachments from the `Pokemon Tool` attachment kind so multiple TMs (same or different names) can attach to one Pokémon without hitting the 1-Tool limit, and enforce that only one TM attack can be used in a turn (`923`). Verify modern `"Pokémon Tool"` TMs (SV-era `Technical Machine: ...` with Stage `Trainer - Pokemon Tool`) keep Tool behavior.
- [ ] **#198 — Retained once-per-turn Abilities stay used across BREAK evolution** (`modern/798/a`): when a Pokémon evolves into a stage that retains its previous stage's Abilities (BREAK), carry over per-turn usage keys for those retained Abilities instead of resetting them on the new card ID. Keep normal evolution resetting once-per-turn usage (`modern/317/a`).
- [ ] **#231 — Buzzap'd Electrode lends no Ability to its host**: filter converted-Energy cards (e.g. Buzzap'd Electrode) out of `toolPowers()` in `plugins/pokemon/play.ts` so a Pokémon with an Energy-converted Pokémon attached does not inherit its Abilities. Keep genuine Tool-lent and `"borrows"` Abilities working and add a regression test alongside `buzzapChosenType` in [test/compendium/energy-general.ts](../test/compendium/energy-general.ts).

**Exit check** — All 10 backlog entries plus the `#231` regression test pass; `modern/317/a`, `modern/667/a`, `bw/176/g`, `modern/2343/a` (full decision) and `words-*.test.ts` pass with zero regressions.

---

### Phase 3: Damage math, protection scope and attack/copy execution

Grouped into two clean sub-batches across [plugins/pokemon/attack.ts](../plugins/pokemon/attack.ts), [plugins/pokemon/play.ts](../plugins/pokemon/play.ts) and [plugins/pokemon/text.ts](../plugins/pokemon/text.ts).

#### 3a. Damage calculation and protection scope

- [ ] **#211 — `'ignores effects'` preserves Weakness and Resistance modifiers** (`modern/874/a`, `modern/876/a`): in `damage()` (`plugins/pokemon/attack.ts`) and `prepare()` (`plugins/pokemon/play.ts`), separate Weakness/Resistance-altering lasting effects (`no weakness`, `weakness is`, `no resistance`, `resistance is`, `weak times`, `resistance counts`) from the defense effects stripped when `ignore` includes `'effects'`.
- [ ] **#218 — Dual-type attacker against dual-Weakness defender multiplies per match** (`modern/823/a`): update `against()` / Weakness application in `plugins/pokemon/attack.ts` so every distinct Weakness entry matching one of the attacker's types applies (e.g. Lightning/Water attacker into Lightning/Water ×2 defender applies ×2 twice for ×4). Check additive (`+N`) Weaknesses and dual Resistance against the same loop.
- [ ] **#201 — Moving damage counters respects destination protection** (`modern/2257/a`): in the `drop` / `move counters` execution path of `plugins/pokemon/play.ts`, check destination `noCountersFrom` (Battle Cage and similar effects) when placing the moved counters — remove counters from the source as normal, and block placement onto a protected destination.
- [ ] **#202 — Mist Energy prevents attack effects only, not Abilities** (`modern/2310/a`): check how Mist Energy's wording is read in `plugins/pokemon/text.ts` and evaluated by `safe()` / `prevent` in `plugins/pokemon/play.ts` so attack-effect prevention ignores Ability sources (like Turtonator's Shell Spikes) while still blocking opponent's attack effects.

#### 3b. Attack launch, GX/VSTAR spend and copy attacks

- [ ] **#209 — Failed Confusion check does not spend the GX/VSTAR attack** (`modern/857/a`): move `t.mean(seat, 'gx')` (and the VSTAR equivalent) in `begins()` / `launch()` so the once-per-game allowance is marked spent only after Confusion and pre-attack failure coin checks succeed (or refunded if the attack fails before executing).
- [ ] **#213 — Metronome / mimic excludes GX/VSTAR attacks once used** (`modern/318/a`): filter GX (and VSTAR) attacks out of `shown()` / `mimics()` candidate lists when `t.done(seat, 'gx')` (or VSTAR) is already set, so unplayable attacks are never offered.
- [ ] **#214 — Copied optional fixed-count discard costs require the full count** (`modern/327/a`): in optional `discard` / `strip` handling (`You may discard N ... If you do`), decline (`did = false`) and discard nothing when fewer than `N` eligible cards are available instead of paying a partial discard and granting the bonus.
- [ ] **#219 — Parse Mew's Re-creation and gate LEGEND discard attacks** (`modern/826/a`): add grammar support in `plugins/pokemon/text.ts` for copying an attack from a Pokémon in the opponent's discard pile, and exclude Stage `Legend` halves in the discard pile from copyable attack sources (since LEGEND attacks are only usable when both halves are in play).

**Exit check** — Corpus audit is clean (Re-creation moves from manual to read; Mist Energy changes only on attack-only prevent wordings); all 9 backlog entries pass; existing `words-damage*`, `words-copy*` and `test/compendium/attacks-general.ts` pass unchanged.

---

### Phase 4: Legacy wordings and Energy card-vs-unit counting

Focused grammar + runtime additions in [plugins/pokemon/text.ts](../plugins/pokemon/text.ts) and [plugins/pokemon/play.ts](../plugins/pokemon/play.ts). Keeping these separate from Phase 3 isolates corpus-audit diffs.

- [ ] **#203 — Legacy Energy Burn wording and card-versus-unit counting** (`bw/176/h`, `modern/666/a`):
  - Teach `plugins/pokemon/text.ts` Base Set Charizard's Energy Burn wording.
  - Add distinct card-count semantics (e.g. `count: 'energy cards'` or a `cards: true` flag on Energy counts) for wordings that explicitly say `"[T] Energy card(s) attached"` (both for damage scaling and `"flip a coin for each [T] Energy card"`), counting attached Energy cards that provide type `T` after type conversions (1 burned DCE = 1 card = 1 flip) while keeping `"[T] Energy attached"` counting Energy units (1 burned DCE = 2 units).
- [ ] **#221 — Legacy Trainer wordings and empty-hand deck shuffles** (`modern/930/a`):
  - Teach `plugins/pokemon/text.ts` and `play.ts` Pokémon Trader's trade wording (`trade a card in your hand for a card in your deck`, enforcing that a card is in hand to trade) and Lass's filtered Trainer-card shuffle (`shuffle all Trainer cards in your hand back into your deck`).
  - Fix `'shuffle your hand into your deck'` in `play.ts` so an empty hand still shuffles the deck (Gambler ruling).

**Exit check** — `node tools/cardAudit.ts` before/after diff is reviewed line by line (confirming Energy Burn, Pokémon Trader and Lass leave manual status and no unintended cards switch between unit and card counts); `bw/176/h`, `modern/666/a` and `modern/930/a` pass alongside `bw/176/g` and `modern/667/a`.

---

### Phase 5: Turn-order Checkup, batched Knock Outs, Prize selection and end-of-resolution victory

All five issues here modify the turn-end / Knock Out / Prize / Victory pipeline across [server/game.ts](../server/game.ts) and [plugins/pokemon/play.ts](../plugins/pokemon/play.ts). Landing them in sequence inside one planned architecture avoids rewriting `knockOut()`, `succeed()` and `victory()` multiple times.

Coordinate with Phase 1 of [docs/architecture-decoupling.md](architecture-decoupling.md): store any new Pokémon-specific batch/Tiebreaker state in Pokémon plugin saved state (or narrow `GameCode` callbacks) rather than adding Pokémon-only top-level fields to `GameData`.

1. [ ] **#210 — Checkup wake-up order is next-turn-player first** (`modern/867/a`): order `recovers` (between-turns Asleep / Burn recovery coins) starting from the player whose turn is next (`nextSeat(d.turn.seat)`) rather than ascending seat index.
2. [ ] **#197 — Batched simultaneous Knock Outs with next-turn-player-first Prizes and promotions** (`modern/815/a`):
   - Collect all Pokémon that reached lethal damage during an action/Checkup step into a single Knock Out batch before awarding any Prizes or prompting for promotions.
   - Discard/relocate every Knocked Out Pokémon in the batch first.
   - Award Prizes for the batch in next-turn-player-first order.
   - Prompt/resolve Active replacements (`fallen` / `promote`) in next-turn-player-first order after all Prizes for the batch have been taken.
3. [ ] **#223 & #224 — End-of-resolution win-condition counting, Tiebreaker Game and Time Control** (`modern/1832/a`, `modern/245/a`, `modern/626/a`, `modern/640/a`, `modern/882/a`, `modern/884/a`):
   - Defer victory evaluation until the full attack/card effect and its Knock Out batch have finished resolving, so self-shuffling attacks like Lumineon V's Aqua Return do not declare an opponent's no-Pokémon win before the defender's Knock Out and last Prize are processed (`1832`).
   - Replace first-caller-wins `victory()` with a post-resolution evaluator that counts each player's satisfied win conditions (0 Prizes remaining; opponent has no Pokémon left in play). Highest count wins; equal non-zero counts trigger a **Tiebreaker Game** outcome/state.
   - Model Tiebreaker Game win evaluation (including the Prize-advantage win condition: having fewer remaining Prizes than the opponent after an action/Checkup resolves, for `626` and `640`).
   - Teach `plugins/pokemon/text.ts` Palkia & Dialga LEGEND's Time Control wording (`"Add the top 2 cards of your opponent's deck to his or her Prize cards"`).
4. [ ] **#222 — Sequential one-at-a-time Prize selection** (`modern/809/a`):
   - Replace bulk `transfer(pick: 'top', n)` in multi-Prize Knock Outs with sequential single-Prize takes.
   - When a player has face-up / known Prize cards (e.g. Blazer), prompt the player to pick each Prize one at a time so card-reveal / on-take effects and face-up choices are represented faithfully; keep face-down indistinguishable Prizes ergonomic (auto-take or default choice when all remaining Prizes are face down, verified against `modern/809/a` and existing `test/knockout.test.ts`).

**Exit check** — All 9 backlog entries pass; `test/knockout.test.ts`, `test/compendium/knockout.ts`, `test/compendium/ko-prizes.ts` and `test/compendium/gameplay-actions.ts` pass; saving and reloading mid-Knock-Out / mid-Prize-choice round-trips cleanly.

---

### Phase 6: Production deck-construction validation and newest-printing card text

Two self-contained enhancements that add new lookup/validation capabilities without altering in-match turn mechanics.

- [ ] **#204 — Production Pokémon deck-construction validator** (18 backlog variants: `modern/771/a`, `772/a`, `773/a`, `775/a`, `777/a`, `778/a`, `779/a`, `780/a`, `781/a`, `783/a`, `784/a`, `785/a`, `824/a`, `825/a`, `830/a`, `1520/a`, `1614/a`, `1989/a`):
  - Implement a pure, offline-testable `validatePokemonDeck(cards)` function in `plugins/pokemon/` (wired into deck loading/validation via `GameCode` / [server/decks.ts](../server/decks.ts) as warnings or opt-in strict mode so casual custom decks are not unexpectedly broken, while tests invoke the production validator directly per [docs/compendium-tests.md](compendium-tests.md)).
  - Rules covered:
    - Minimum Basic Pokémon requirement (`783`).
    - Four-copy limit per canonical card name, with Basic Energy exempt (`771`) and Special Metal/Darkness Energy subject to the 4-copy limit (`779`).
    - Canonical deck-name grouping rules: owner prefixes (`777`), Forme (`775`), Shellos East/West Sea (`781`), Unown (`778`), Electabuzz/Electivire & LV.X sharing the base name (`772`, `773`), BREAK as part of the name (`785`), Single Strike / Rapid Strike Urshifu V (`1520`), Ogerpon ex masks (`1989`), and permissive Team Magma/Aqua mixing (`780`).
    - One-per-name Prism Star limit (`784`).
    - LEGEND halves: `LEGEND` is part of the name (`830`), combined 4-copy limit across halves (`824`), and asymmetric splits like 3+1 are legal (`825`).
    - V-UNION deck composition: up to 4 total of the same V-UNION name, with incomplete sets permitted in a deck (`1614`).
  - **Explicit non-goals for this validator:** `modern/767/a` (promo legality by release category), `modern/1739/a` (set release date / reprint legality timing) and `modern/1740/a` (jumbo card physical size) depend on tournament-format / physical-card metadata absent from `CardDb`; keep them in the backlog with updated reasons until format metadata exists.
- [ ] **#227 — Use newest legal printing's card text for older printings** (`modern/770/a`):
  - Add a canonical text lookup in `plugins/pokemon/` that resolves an older printing's `text` to the newest printing of the same card (matching Trainer/card errata rules and using set-order/release metadata from `CardDb` or an injected catalog for offline tests).
  - Keep invented-card tests (which have no `CardDb` entry) falling back directly to the card's own `fields.text` so offline tests remain deterministic and fast.

**Exit check** — All 19 backlog entries pass offline without requiring the downloaded card database; deck-loading tests in `test/` confirm non-Pokémon plugins are unaffected.

---

### Phase 7: Rules-era context and tournament Prize Loss penalties

Optional game-context extensions that do not alter standard modern casual games. Phase 7 depends on Phase 5 (`#224` simultaneous-win counting and Tiebreaker Game).

- [ ] **#226 — Legacy rules-era context for WotC damage rules** (`modern/324/a`, `modern/811/a`):
  - Add an explicit `era` setting in Pokémon plugin state (`'modern' | 'wotc'`, defaulting to `'modern'`), selectable by room config and test fixtures (`duel` / `course`).
  - Under `'wotc'`:
    - Self-damage from an attack is treated as attack damage subject to Weakness, Resistance and Defender-style reduction (`324`).
    - Damage calculation follows the WotC phase order: existing status effects → Pokémon Powers → damage → new status effects from the attack (`811`).
  - This same `era` hook establishes the mechanism needed later in [docs/compendium-tests.md](compendium-tests.md) when expanding into the WotC, EX, LV.X and BW legacy sections.
- [ ] **#225 — Tournament Double/Quad Prize Loss penalties** (`modern/878/a`, `modern/879/a`, `modern/880/a`, `modern/881/a`):
  - Add per-seat Prize Loss penalty state in Pokémon plugin state (remaining Prize target adjustment, non-declinable benefit tracking for `880`).
  - Enforce immediate-win check whenever a player's Prize Loss penalty meets or exceeds their opponent's remaining Prizes needed to win (`881`), integrate with Prize-count-changing attacks like Stinger GX (`878`), and feed simultaneous penalty wins into Phase 5's win-condition counter and Tiebreaker Game (`879`).

**Exit check** — All 6 backlog entries pass; default `'modern'` games with zero penalties show identical behavior and logs to Phase 6.

---

## Complete issue index

| Issue | Phase | Kind | Backlog keys | Summary |
|---:|---:|---|---|---|
| `#197` | 5 | bug | `modern/815/a#rule` | Batch simultaneous Knock Outs; next-turn player takes Prizes and promotes first |
| `#198` | 2 | bug | `modern/798/a#rule` | Retained once-per-turn Ability (BREAK) stays used after evolving |
| `#199` | 2 | bug | `modern/840/a#rule`, `924/a#rule`, `925/a#rule`, `2149/a#rule` | Refuse Trainers/Abilities with no possible effect (empty deck draw/search, zero heal) |
| `#200` | 1 | bug | `modern/822/a#rule`, `1618/a#rule`, `1619/a#rule` | Exclude V-UNION pieces / LEGEND halves from stat searches and single-piece benching |
| `#201` | 3 | bug | `modern/2257/a#rule` | Moving damage counters respects Battle Cage / `noCountersFrom` at destination |
| `#202` | 3 | bug | `modern/2310/a#rule` | Mist Energy blocks attack effects only, not Ability effects |
| `#203` | 4 | bug | `bw/176/h#rule`, `modern/666/a#rule` | Read legacy Energy Burn wording and separate Energy card count from unit count |
| `#204` | 6 | enh. | 18 copy-limit keys (`771`–`785`, `824`, `825`, `830`, `1520`, `1614`, `1989`); `767`, `1739`, `1740` scoped out | Add production deck-construction validator for copy limits and V-UNION/LEGEND rules |
| `#209` | 3 | bug | `modern/857/a#rule` | Failed Confusion check does not spend the GX/VSTAR attack |
| `#210` | 5 | bug | `modern/867/a#rule` | Both Active Pokémon Asleep wake up next-turn-player first |
| `#211` | 3 | bug | `modern/874/a#rule`, `876/a#rule` | `'ignores effects'` keeps Weakness/Resistance-altering effects |
| `#212` | 2 | bug | `modern/2301/a#rule` | `'up to X'` requires ≥1 outside attacks and ≥1 for unspecified deck/discard search |
| `#213` | 3 | bug | `modern/318/a#rule` | Metronome / mimic excludes GX/VSTAR attacks after GX/VSTAR was used |
| `#214` | 3 | bug | `modern/327/a#rule` | Copied optional fixed-size discard cost declines when fewer than N cards exist |
| `#215` | 2 | bug | `modern/921/a#rule`, `923/a#rule`, `928/a#rule` | Legacy Technical Machines stack separately from Tools; at most one TM attack per turn |
| `#216` | 1 | bug | `modern/1814/a#rule` | Old-style `Trainer - Item - Pokemon Tool` cards do not match Item searches |
| `#217` | 1 | bug | `modern/2235/a#rule` | Separate XY `Mega Evolution Pokémon` from SV `Mega Evolution ex` |
| `#218` | 3 | bug | `modern/823/a#rule` | Dual-type attacker vs dual-Weakness defender multiplies once per matching Weakness |
| `#219` | 3 | enh. | `modern/826/a#rule` | Parse Mew's Re-creation and exclude LEGEND halves in discard from copied attacks |
| `#220` | 1 | bug | `modern/829/a#rule` | Milled LEGEND half is not "a Pokémon" for Top Drop while staying searchable |
| `#221` | 4 | enh. | `modern/930/a#rule` | Parse Pokémon Trader and Lass; still shuffle deck when shuffling an empty hand |
| `#222` | 5 | enh. | `modern/809/a#rule` | Take multi-Prize awards one at a time, allowing choice among face-up Prizes |
| `#223` | 5 | bug | `modern/1832/a#rule` | Defer win check until Aqua Return finishes resolving damage and Knock Out |
| `#224` | 5 | bug | `modern/245/a#rule`, `626/a#rule`, `640/a#rule`, `882/a#rule`, `884/a#rule` | Count simultaneous win conditions, add Tiebreaker Game, parse Time Control |
| `#225` | 7 | enh. | `modern/878/a#rule`, `879/a#rule`, `880/a#rule`, `881/a#rule` | Model tournament Double/Quad Prize Loss penalties and immediate-win threshold |
| `#226` | 7 | enh. | `modern/324/a#rule`, `811/a#rule` | Add rules-era context for WotC self-damage and damage-calculation order |
| `#227` | 6 | enh. | `modern/770/a#rule` | Resolve older printings' card text from the newest legal printing of the same name |
| `#229` | 1 | bug | `modern/1828/a#ruleBox` | Original EX-series Pokémon ex do not have a Rule Box |
| `#230` | 2 | bug | `modern/2343/a#sevenCards` | Subtract hand-discard cost before checking `draw up to` hand size |
| `#231` | 2 | bug | *(regression in `energy-general.ts`)* | Buzzap'd Electrode attached as Energy lends no Ability to its host Pokémon |

## Verification per phase

Run after every phase (and before each PR):

```sh
npm run check
npm test
npm run build
git diff --check
```

When touching [plugins/pokemon/text.ts](../plugins/pokemon/text.ts) or shared matchers in [plugins/pokemon/play.ts](../plugins/pokemon/play.ts) (Phases 1, 3, 4, 5), compare the Pokémon card corpus before and after:

```sh
node tools/cardAudit.ts phase-N-before
# ...apply changes...
node tools/cardAudit.ts phase-N-after phase-N-before
```

When touching [server/game.ts](../server/game.ts) or [server/rules/code.ts](../server/rules/code.ts) (Phases 5–7), also run `node tools/rulebooks.ts` and confirm [test/rulebooks.test.ts](../test/rulebooks.test.ts) and Magic tests pass unchanged.
