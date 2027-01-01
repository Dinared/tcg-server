# Animations and sounds for common attacks

See [attack frequency](attack-frequency.md) for the counts and card-type splits, and [the Cute Bugs system](battle-animations.md) and [the Hammer Time and Squirtle Gang plan](battle-animation-expansion.md) for the playback system and the reusable parts it introduces.

This plan covers every attack name that appears on **more than 80 printings** in the installed catalog: **24 moves**, 3,392 attack appearances. Wing Attack has exactly 80 printings and is therefore out of scope. Five of these moves are already supported — Tackle as a shared prototype, and Ram, Gnaw, Water Gun and Collect through tuned printing keys; those printing keys keep their looks and gain a name-shared fallback for every other printing.

The implementation goes on to cover **every attack name with more than 20 printings** — 230 moves in all, grouped into 24 families:

- `shared/battle.ts` carries one `MOVE_KEYS` list of those 230 names (Tackle included) beside `ATTACK_KEYS` and `EFFECT_KEYS`; `battleKey` resolves a printing's exact tuned key first, then a printing-only effect key, then a shared move name. The registry is now 303 keys.
- `client/src/battle/moveCatalog.ts` assigns each move its family, palette, and any outcome flags (condition, self-damage, detach). `movePresets.ts` builds one frozen preset per move from a family preset factory, and `catalog.ts` merges those builders and presets into the registry.
- Families reuse existing builders where they fit — `charge`, `gnaw`, `cutting`, `blasting`, `waterJet`, `surfWave`, `gust`, `ray`, `starShot`, `cardLift`, `scanSearch`, `benchBounce`, `recovery`, `flop`, `dustBump` — and add seven generic ones in `builders.ts`: `fireBurst`, `flameJet`, `press`, `jab`, `roll`, `orb`, `status`. `charge` gains an optional `self` mark and `ray` an optional `heal` glow, both driven only by outcome records.
- Every move gets its own sound name `move:<name>`, synthesized in `sounds.ts` from a per-family timbre shifted by the move name, so all attack keys have distinct `MAIN` sounds.
- Shared moves also accept the optional type accent below: the plugin supplies an opaque token on the action, and the client retints only that family's accent slots.
- The move fixtures in `test/battle-keys.ts` are generated from the same catalog, with invented printing and card names. Tackle keeps its prototype, tuned printing keys, and sound.

- **Tackle, Bite and Scratch** stay art-only: no outcome gates beyond hit, condition, miss and prevention.
- **Effect text is never a cue.** Scale intensity from the resolved hit damage with a cap, and draw extra marks only from outcomes the server actually records (self-hit, switch, detach, bench, cards, recovery). A move with effect text on most printings does not mean every printing shows it.
- Keep the same geometry, timing and sound for every printing of a move; the only per-printing variation is the optional type accent below. Art settings live on the client.

## 1. Keys: one shared key per move, printing keys still win

Currently every attack key is `printing/line` (plus the name-only `Tackle`). Add a **`MOVE_KEYS`** list in `shared/battle.ts` of the 24 names, fold `Tackle` into it, and resolve in this order in `battleKey`:

1. Exact `printing/line` in `ATTACK_KEYS` — the tuned deck entries (`PGO_015/Water Gun`, `PGO_016/Water Gun`, `RCL_002/Ram`, `ASR_028/Ram`, `RCL_001/Gnaw`, `PAL_100/Collect` and the rest) still match first.
2. The line is in `MOVE_KEYS` — the shared key, looked up by attack name alone.
3. No line: the printing alone in `EFFECT_KEYS`.

`ATTACK_KEYS` and `EFFECT_KEYS` keep their entries; `TACKLE` is now `MOVE_KEYS` member `'Tackle'` (keep the `TACKLE` constant as its alias). The registry grows from 74 to **97 keys** (43 attacks + 30 effects + 24 moves). Keep `Hydro Tackle` out of `MOVE_KEYS`; it is not `Tackle`.

The checked-in move fixtures use invented printing codes and card names, one per move, with the representative outcome sample the art needs (see §3). No local card database is consulted.

### Type accent

Each shared move takes an optional palette from the source card's printed type. The palette is client art; the server stays game-agnostic:

- The optional plugin hook on the table interface, `accent(card): string | undefined` in `server/rules/code.ts`, returns an opaque token for the printed type (first printed type when dual) or nothing. The Pokémon plugin maps the printed `Type` field to its letter token; the server never knows that vocabulary.
- In `server/game.ts`, the per-viewer action conversion carries the token on `BattleAction` as optional `accent?: string`. Actions are already dropped when the source card is not face up to that viewer, so the token only travels with a public source. It is never derived from the card name or text.
- `client/src/battle/movePresets.ts` holds the token-to-colour `ACCENTS` table (kept clear of the shared condition colours) and each family's accent slots: hit burst/ring, jaw arcs, blades, leaves, jet/crest, ray and strand, ember/flame highlight, press/jab/roll/spin, orb, stars, status swirl and glow, card/search/crumb, heal and dust colours. `accentedMovePreset` builds a fresh preset with only those slots retinted.
- `catalog.ts` wraps every shared move's definition in a lazy per-token variant cache, so the animation picks the accented preset from `cast.action.accent` at playback. Geometry, timings, markers, sounds and condition colours never change with accent. Unknown or absent tokens fall back to the default preset exactly; tuned printing keys and Tackle keep their own looks and ignore the accent.

## 2. Reusable parts and builders

Extend the existing reusable builders rather than writing one-off timelines. New builders are small and generic; presets carry every colour, time and rate as `vary`-able fields.

| Part / builder | Source | Used for |
| --- | --- | --- |
| `charge` (approach, wind-up, strike, bounce, return) | existing | Tackle, Ram, Headbutt, Quick Attack, Take Down |
| `jaws` (two closing tooth arcs) | existing | Gnaw, Bite |
| `cutting` (staggered blade sweeps) | existing | Scratch, Slash, Fury Swipes |
| `blasting` (ring + spinning leaf sweep) | existing | Razor Leaf |
| `waterJet` (jet, wake, spray; damage scale) | existing | Water Gun |
| `surfWave` (breaking-wave silhouette + foam rim) | existing | Wave Splash |
| `ray` (twisted strands / ray between source and target) | existing | Psychic |
| `scanSearch` + `benchBounce` (scan arc over deck, cards to new Bench spots) | existing, composed | Call for Family |
| `cardLift` (paper flick + cardback flow) | existing | Collect |
| `self` part (ring on the attacker, damage-scaled, own sound) | extracted from Hydro Tackle and shared | Take Down; Ram where the outcome is a source hit |
| `detach` chip part (falling chip on confirmed detach) | extracted from Crushing Blow / Crunch and shared | Flamethrower, Psychic |
| `switch` trails | existing from Spin Turn / Switch | Ram where the outcome is a switch |
| `press` (lift and slam a card edge down; compact dust ring) | new | Pound, Hammer In |
| `jab` (short pointed stab with a tip trail) | new | Peck |
| `roll` (charging tumble with rotation, ring and rebound) | new | Rollout |
| `orbShot` (gathering orb, streak, contact burst) | new | Hidden Power |
| `fireBurst` (ember petals, ring, smoke) | new | Flare, Combustion |
| `flameJet` (sustained fire column with ember/smoke spray) | new | Flamethrower |

Each builder keeps named times (launch, contact, finish) and the per-part clocks the existing plan requires. A miss always drops contact, recoil and impact burst: `charge`/`roll` veer past the defender; `waterJet`, `blade`, `leaf`, `orbShot`, `flameJet` and `fireBurst` send their projectile off the line with the shared swish. A prevented hit is replaced by the shared shield. Calm mode is the existing stationary glow plus the move's `MAIN` sound.

## 3. Outcome gates

Reuse the outcome records already delivered by `shared/battle.ts`; add nothing to the wire format except the optional accent token.

| Outcome | Mark drawn | Moves that rely on it |
| --- | --- | --- |
| `hit` on the defender | `Scene.contact`: impact burst, ring, recoil, damage-scaled parts, conditions | all targeted moves |
| `hit` on the source card | `self` ring on the attacker plus its sound, placed on the return; never on a prevented opponent hit | Take Down; Ram (a few printings) |
| `switch` | crossing trails from the two places | Ram (a few printings) |
| `condition` | shared condition visuals only | Psychic, Quick Attack, Hidden Power and any printing whose text applies one |
| `detach` | falling chip from the host | Flamethrower, Psychic |
| `cards` deck → hand | cardback flow to the hand, count only when public | Collect |
| `bench` from deck | cardback hop to each newly occupied Bench slot; nothing for an empty search | Call for Family |
| `recovery` | healing ring only when `healed > 0`; cured-only shows wisps | any printing that heals or cures |
| `missed` on the action | swish, no contact, no recoil, no burst | all |
| `prevented` on a hit | shield instead of contact | all targeted moves |

Damage scaling (resolved `hit.damage`, capped) applies to: **Water Gun** (jet length/spray), **Quick Attack** (streak length), **Rollout** (ring size and bounce), **Hidden Power** (orb size and burst), **Fury Swipes** (number of rakes, 3–5, capped), **Take Down** (impact ring) — matching the existing Play Rough, Big Hammer and Hydro Pump caps. Zero damage still contacts unless prevented; a failed coin flip is not a miss.

## 4. The 24 moves

"Printings" and "effect" are from the frequency table. Keys are name-shared; a printing-specific key already in `ATTACK_KEYS` stays.

| Attack (printings, effect) | Key | Motion | Sound (main · secondary) | Kind / gates |
| --- | --- | --- | --- | --- |
| Tackle (372, 0) | `Tackle` — existing prototype | Lift, settle, pull back, straight charge, bounce, return | `thump` · `whoosh` · `swish` | `charge`; accent tints hit burst/ring |
| Bite (278, 0) | `Bite` (new) | Two heavy tooth arcs clamp from a wider gap, faster close than Gnaw, bite flash at contact | `chomp` · launch `snap` · miss `swish` | `jaws` preset (bigger spread), accent tint |
| Ram (227, 3) | `Ram` (new; `RCL_002/Ram`, `ASR_028/Ram` stay) | Shared heavy charge: long wind-up, broad dust ring, hard rebound | `knock` · `whoosh` · `swish` | `charge`; `self` ring and `switch` trails only on those outcomes |
| Scratch (210, 0) | `Scratch` (new) | Three thin claw rakes in parallel, quick stagger | `scritch` · launch `swish` | `cutting` preset (3 blades), accent tint |
| Slash (172, 0) | `Slash` (new) | One bold diagonal blade sweep with a trailing edge | `slash` · launch `whistle` · miss `swish` | `cutting` preset (1 wide blade), accent tint |
| Headbutt (170, 0) | `Headbutt` (new) | Short pull-back then fast straight header; tight contact ring and a small daze ring above the defender | `bonk` · `whoosh` · `swish` | `charge` preset (short wind-up, low lift), accent tint |
| Quick Attack (151, 149) | `Quick Attack` (new) | Dash: near-instant launch, high lift, long speed streak behind the card, sharp stop, quick return | `dash` · `whoosh` · `swish` | `charge` preset (shortest timing) + speed `trail`; intensity from resolved damage only |
| Gnaw (141, 0) | `Gnaw` (new; `RCL_001/Gnaw` stays) | Same two tooth arcs as Cute Bugs Gnaw | `crunch` · miss `swish` | `jaws` preset (`GNAW`) |
| Call for Family (138, 138) | `Call for Family` (new) | Scanning ring sweeps the source's deck, then card backs arc out to each newly filled Bench slot with a small landing bounce; no defender motion | `call` · deck `rustle` · landing `paper` | composed `scanSearch` + `benchBounce`; driven by `bench` outcomes; miss/shield never apply |
| Water Gun (125, 32) | `Water Gun` (new; `PGO_015`, `PGO_016` stay) | One narrow jet from the source to the defender, wake curl, spray at contact; jet length and spray scale with resolved damage | `splash` · launch `squeeze` · miss `swish` | `waterJet` preset; accent tints jet for the few non-Water printings |
| Pound (123, 0) | `Pound` (new) | Card lifts slightly and slams its edge straight down on the defender with a compact dust ring and a small rebound | `pound` · `whoosh` · `swish` | `press` builder (light), accent tint |
| Collect (122, 122) | `Collect` (new; `PAL_100/Collect` stays) | Paper flick above the deck, card back lifts to the hand; count follows public `cards` | `flick` · `paper` | `cardLift` preset (`COLLECT`); no defender motion |
| Peck (120, 0) | `Peck` (new) | Short straight downward jab with a thin tip trail and two quick beats | `peck` · `swish` | `jab` builder; accent tint |
| Rollout (120, 1) | `Rollout` (new) | Card tumbles forward around its long axis, strikes as a rolling ring, bounces back; a couple of extra half-turns on higher damage | `rollout` · `whoosh` · `swish` | `roll` builder; ring/bounce scale with resolved damage |
| Hammer In (116, 0) | `Hammer In` (new) | Overhead wind-up then a heavy downward drive of the card itself (no hammer silhouette), wide dust ring and rebound | `hammerin` · launch `coil` · `swish` | `press` builder (heavy), accent tint |
| Razor Leaf (97, 0) | `Razor Leaf` (new) | A fan of small sharp spinning leaves streaks to the defender, tight scatter past on a miss | `razor` · launch `whoosh` · `swish` | `blasting` leaf-sweep preset (smaller, faster leaves); accent tints leaves for the few non-Grass printings |
| Psychic (93, 93) | `Psychic` (new) | Violet ring gathers above the source, a twisted strand/ray clamps the defender with concentric pressure rings; condition wisps, falling chip on detach, healing ring on recovery only when those outcomes exist | `psychic` · launch `coil` · `swish` | `ray` preset + rings; accent shifts the strand hue; `detach` and `recovery` parts |
| Flare (92, 0) | `Flare` (new) | A bright ember petal burst opens at contact with a quick warm ring | `flare` · launch `whoosh` · `swish` | `fireBurst` builder (small, fast); accent tints the highlight |
| Combustion (91, 0) | `Combustion` (new) | A larger expanding fireball at the defender: ember burst, pressure ring, smoke that lingers and fades | `combust` · launch `whoosh` · `swish` | `fireBurst` builder (large, smoke); accent tints the highlight |
| Hidden Power (90, 50) | `Hidden Power` (new) | A shifting orb gathers above the source, fires as a streak, bursts with a tinted ring; burst size follows resolved damage | `surge` · launch `whoosh` · `swish` | `orbShot` builder; hue from type accent (Psychic default); effect only from outcomes |
| Wave Splash (90, 0) | `Wave Splash` (new) | A compact breaking crest rolls diagonally across the defender with a foam rim and quick spray | `wave` · launch `swash` · `swish` | `surfWave` preset (smaller, faster); accent tints the crest |
| Take Down (88, 87) | `Take Down` (new) | Full-body reckless charge with a heavier bounce and a sturdier ring than Ram; on a source hit a `self` ring and its sound land on the return, distinct from the opponent impact | `takedown` · `whoosh` · `swish` | `charge` preset (heaviest bounce) + shared `self` part; accent tint |
| Fury Swipes (85, 85) | `Fury Swipes` (new) | Three to five rapid alternating claw rakes staggered across the defender, count and intensity capped by resolved damage | `flurry` · per-rake `scritch` tick · `swish` | `cutting` preset driven by resolved damage; accent tint |
| Flamethrower (81, 77) | `Flamethrower` (new) | A sustained fire column streams from the source to the defender with ember and smoke spray; a falling ember chip only on a confirmed `detach` | `torch` · launch `whoosh` · `swish` | `flameJet` builder; accent tints the ember highlight |

Note on counting "effect text": a printing counted with effect text may still resolve with no extra outcome (for example a coin flip that fails, or a discard that has nothing to discard). The gates above only ever draw what the outcome list contains.

## 5. New sounds

All are short synthesized recipes in `client/src/battle/sounds.ts` (under 0.9 s, through the existing effects volume), with these names added to `SoundName`. Existing mains reused: `thump`, `knock`, `crunch`, `flick`, `splash`. Shared secondaries reused: `whoosh`, `swish`, `coil`, `swash`, `rustle`, `paper`, `tick`, `snap`, `whistle`, `squeeze`.

| Sound | Character sketch | Main for |
| --- | --- | --- |
| `chomp` | Deeper, wetter jaw close than `crunch`: low bandpass burst ~900 Hz + short falling triangle | Bite |
| `scritch` | Three quick high scratch ticks (bandpass ~3.2 kHz) with a bright transient | Scratch |
| `slash` | One longer claw sweep: bandpass gliding 1.6 → 3.2 kHz + falling sawtooth | Slash |
| `bonk` | Hollow head knock: sine 220 → 120 Hz + short wooden triangle | Headbutt |
| `dash` | Fast air streak: bandpass sweep 600 → 4.2 kHz with a quick tail | Quick Attack |
| `call` | Two rising chirp notes ending in a light paper flick | Call for Family |
| `pound` | Soft low drop: sine 150 → 70 Hz + lowpass thud + tiny tick | Pound |
| `peck` | Sharp short tap with a lighter second tap | Peck |
| `rollout` | Rhythmic low rumble that wobbles as the card rolls, with a low tone under it | Rollout |
| `hammerin` | Heavy downward drive: falling sawtooth + lowpass body + wooden knock transient | Hammer In |
| `razor` | Thin slicing whistle: high narrow bandpass gliding up, very short | Razor Leaf |
| `psychic` | Detuned resonant hum with a rising filtered overtone | Psychic |
| `flare` | Bright quick fwoosh: warming bandpass sweep + rising sine | Flare |
| `combust` | Low explosion with crackling pops after | Combustion |
| `surge` | Rising energy swirl with a shimmering high tail | Hidden Power |
| `wave` | Compact crest: foamy bandpass over a short low surge | Wave Splash |
| `takedown` | Deep heavy collision with a longer wobble than `thump` / `slam` | Take Down |
| `flurry` | Rapid run of rising scratch ticks ending in one slightly longer rake | Fury Swipes |
| `torch` | Sustained fire stream: lowpass roar with crackling high bursts | Flamethrower |

`MAIN` values stay distinct across all 24 move keys and the existing attack keys, as `battle-art.test.ts` requires.

## 6. Delivery and verification

1. **Registry and parts first.** Add `MOVE_KEYS`, the resolution order, the optional accent token path and the extracted `self`, `detach`, `switch` parts; update the fixture count to 97 and add invented-printing move fixtures. Land the name-shared presets for the five existing moves (Tackle, Ram, Gnaw, Water Gun, Collect) to prove printing-key precedence and name fallback.
2. **Builder reuse wave.** Bite, Scratch, Slash, Fury Swipes, Razor Leaf, Wave Splash, Psychic, Call for Family — all on existing builders with new presets and sounds.
3. **New builders wave.** Headbutt, Quick Attack, Take Down (charge presets + self), Pound, Hammer In (`press`), Peck (`jab`), Rollout (`roll`), Hidden Power (`orbShot`), Flare, Combustion (`fireBurst`), Flamethrower (`flameJet`). Add the corresponding sounds in the same batch as each definition, per the existing plan.
4. **Tests** in `test/battle-art.test.ts` and the lab (`effects.html`): 97-key registry, distinct `MAIN` within attacks, name fallback through `battleKey` for a non-deck printing of every move and precedence for the tuned printing keys; every move key finite and in bounds from both seats, restored at start/end, calm glow + main sound; no outcome marks for zero-effect moves; damage-scaled parts (Water Gun, Quick Attack, Rollout, Hidden Power, Fury Swipes, Take Down) monotonic and capped; `self`, `switch`, `detach`, `bench`, `cards`, `recovery` drawn only on their outcomes; miss omits contact/recoil/burst and emits swish; prevented uses shield; accent tint changes only colour slots, not timings; per-part overrides via `vary` leave siblings intact.
5. Finish with `npm run check`, `npm test` and `npm run build`, and play the shared moves from both seats and as a spectator with calm, mute and narrow screens. Keep `server/` free of game type vocabulary; only the plugin supplies the accent token.
