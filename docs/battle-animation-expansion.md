# Battle animation plan for Hammer Time and Squirtle Gang

See [attack frequency by name and card type](attack-frequency.md) for moves that can share animation parts.

Use the existing [Cute Bugs playback system](battle-animations.md). First make its 27 definitions (including Tackle) reusable without changing their defaults. Then add 19 Hammer Time attacks, 11 Squirtle Gang attacks, four abilities, 12 distinct new Trainer and Stadium entries and one conditional Energy effect. That brings the registry to 74 keys.

The inventory below uses the installed card text and `data/my-decks/pokemon/Hammer_Time_Tinkaton.dek` and `Squirtle_Squad.dek`. Treat Squirtle Squad as Squirtle Gang. Keep the deck files and game rules unchanged.

## 1. Make the parts reusable

Keep `Definition = (cast) => Timeline` at the playback boundary. In `client/src/battle/`, add typed builders that take a preset and return a definition. Inside each builder, compose smaller functions that add parts to a `Scene` and return named times such as launch, contact and end. A new attack can borrow just the fog, a complete charge or a multi-part sequence. Keep all art settings on the client.

Start with the fog in `attacks.ts`, registered as `UNB_011/Poison Powder`. This is the Poison Dust example. Proposed authoring syntax, with Fairy Dust as a lab example only, using the same travel path and no automatic Poison effect.

```ts
const poison = {
  puff:   { young: '#8d5cd6', old: '#4b2f7a', rate: 1 },
  cloud:  { color: '#9d6ad8', travelMs: 800, bobRate: 1, growMs: 500 },
  fade:   { startMs: 600, durationMs: 400 },
  sounds: { launch: 'hiss', contact: 'tick' },
} as const

const fairy = varyMist(poison, {
  puff:  { young: '#ffd4ef', old: '#dc629e', rate: 2 },
  cloud: { color: '#ff93d2', travelMs: 400, bobRate: 2, growMs: 250 },
  fade:  { startMs: 300, durationMs: 200 },
})
```

- Merge overrides per named part, preserving omitted fields. Use readonly defaults, fresh nested emitter data and typed color and sound slots. Reject invalid colors, nonfinite times, nonpositive rates and inverted intervals in tests and the lab. Never mutate `LOOKS`, `BURNS` or another attack's preset.
- Give every independently colored or timed element a setting, including secondary rims in `stage.ts`, gradient endpoints, individual trails, pulse and spin rates, stagger, particle drift, recoil, recovery and fades. Give repeated elements indexed overrides. Keep geometry and easing in reusable functions. Put condition colors, shields, misses and calm highlights in shared overridable defaults. Only actual outcomes select condition marks.
- Sample each part on its own clock. For a rate multiplier, divide its duration by the rate and sample the original path at elapsed time times rate. In `moves.ts` separate approach, wind-up, strike and return. Attach recoil, flash and impact audio to the resulting contact time. Anchor independent parts to launch or contact explicitly. In the example contact moves from 800 to 400 ms, even though fade overlaps travel. Changing only the puff leaves contact unchanged.
- Pass burst rate through `types.ts`, `stage.ts` and `effects.ts` to advance particle age in local seconds, including delayed emission and physics. Apply the same conversion to `burstEnd` in `parts.ts`. Recompute bounds, sorted markers and duration after all parts, including fallback shields in `animations.ts`. Preserve the existing minimum duration, calm policy and Action Cam hold. Audio tails never extend playback.
- Capture baseline timelines before extraction. Migrate fog first, then the remaining attacks and Tackle, then all of `abilities.ts` including Trainers and Stadiums. Compare default colors, sampled poses, opacity, markers, bounds and lifetimes. Verify the two mist variants side by side and alternating in one session. Require the same builders and per-part controls for all new definitions.

## 2. Supply the outcomes the art needs

Extend `ATTACK_KEYS` and `EFFECT_KEYS` in `shared/battle.ts` by printing and exact line, or by printing alone for unnamed effects. Keep generic Tackle separate from Hydro Tackle. Add each key with its definition, `MAIN` sound and tests in the same change.

Reuse hit, condition, switch and pile transfer outcomes. `server/game.ts` currently skips table moves in `moved()`, and `targets()` in `parts.ts` only groups hits and applied conditions. Implement the following before shipping dependent entries.

1. Extend `DraftOutcome` in `server/battle.ts` and `BattleOutcome` in `shared/battle.ts` for recovery (target, actual HP restored, conditions removed) and table changes (attach, detach, Bench, evolve with public host or destination pose and relevant pile). Record committed changes in the Pokémon effect path in `plugins/pokemon/play.ts` and the server table callbacks. Verify self-damage is recorded separately against the source for Hydro Tackle. Keep the opponent impact distinct even on a double KO.
2. Preserve the same action draft through choices. Capture poses before removal or swap and after placement. Group repeated attachments per recipient for drawing, retaining resolution order. Exclude unrelated moves and avoid counting transfers twice. For Therapeutic Energy, emit the printing-only effect once when attachment actually clears a condition. Integrate the recovery into an originating animated action if already present. No repeated shot while protection persists.
3. Filter new outcomes in the per-viewer conversion in `server/game.ts`. Use public poses and zone anchors only. Never transmit private search results, looked-at cards or hand contents for art. Use resolved damage for intensity, with a cap. Show a neutral source gesture when no visible result exists. Read ordered outcomes directly for transfers, swaps and recovery, including calm highlights and framing. Never guess a recipient from the current board.
4. Keep prompts immediate and emit once on resolution, including turn-ending abilities. A miss omits impact and uses a swish. Explicit prevention replaces contact with a shield. Zero damage, a failed bonus flip and an empty search are separate cases. Suppress duplicate coin, log and ordinary play cues.

## 3. Build the visual and sound library

Compose movement, arcs, clouds, rings, beams and bursts in `parts.ts` and family modules imported by `attacks.ts` and `abilities.ts`. Add procedural silhouettes in `stage.ts` where needed, starting with a hammer head and a breaking wave. Frame the full swing or crest as well as the endpoints. Use short synthesized voices in `sounds.ts`, with typed names in `types.ts`. Vary pitch sweeps, filters, envelope times and layers to give each key a distinct main recipe within its category, as required by `battle-art.test.ts`. Share secondary sounds. Schedule each sound once at its visual marker through the existing effects volume.

### Hammer Time

| Printing | Line | Motion and sound |
| --- | --- | --- |
| PAL_100 | Collect | Lift one back from deck to hand with a paper flick. |
| PAL_100 | Corkscrew Punch | Twist a pink helix into a tight jab with a winding snap. |
| PAL_101 | Scrap Pickup | Reel an Item from discard to hand with a metallic clink. |
| PAL_101 | Fairy Wind | Sweep a fast pink mist with glitter and a breathy trill. Reuse the fog builder. |
| PAR_084 | Alloy Aswing | Swing a steel arc sideways with a bright clang. |
| PAL_104 | Play Rough | Shake a dust cloud around contact with a rattling bump. Keep the base hit on tails. |
| PAL_104 | Pulverizing Press | Drop a compact hammer vertically with a flat smack. |
| PAL_105 | Special Hammer | Charge a violet rim and strike with a resonant bell. |
| PAR_085 | Crushing Blow | Crack the surface with a sharp clank. Follow a discarded Energy with a falling chip. |
| PAR_085 | Alloyed Hammer | Drag sparks into an overhead swing with an anvil ring. |
| PAL_240 | Big Hammer | Grow the head before a bass slam. Scale the shockwave by damage. |
| PAL_240 | Pulverizing Press | Use a slower, wider press with twin rings and a deep metal crash. |
| RCL_074 | Shining Fingers | Fan small stars with a soft twinkle. Show sleep only if applied. |
| RCL_074 | Magical Shot | Fire one small star with a high plink. |
| VIV_064 | Magical Shot | Focus a larger star through two halos with a layered pulse. |
| SSH_129 | Find a Friend | Send a scanning arc over the deck with a rising chirp. |
| SSH_129 | Crunch | Close steel jaws with a grinding bite. Show Energy loss only on detach. |
| PAF_036 | Minor Errand-Running | Hop between deck and hand with quick pattering taps for revealed Energy. |
| PAF_036 | Spin Turn | Spin into a whirling slap, then cross trails only for a confirmed swap. |
| PAL_105 | Gather Materials (ability) | Sweep the discard cost away, then drum out the draws. |
| VIV_064 | Lunar Blessing (ability) | Lower a crescent with a glassy swell. Separate healing light from cleared condition wisps. |

### Squirtle Gang

| Printing | Line | Motion and sound |
| --- | --- | --- |
| PGO_015 | Water Gun | Send a short narrow jet with a squeeze and splash. |
| PGO_016 | Water Gun | Widen the jet and add a curling wake with a fuller spurt. |
| PGO_016 | Hydro Pump | Spiral one pressurized column forward with a rising rush. |
| TEU_025 | Hydro Tackle | Reuse the charge under a bow wave with a wet thud. Mark actual self-damage on return. |
| PGO_017 | Hydro Pump | Converge twin jets with a low cannon roar. Scale spray by damage. |
| ASR_028 | Spacing Out | Float a bubble above the user with a hollow bloop. Add a healing ring only for HP restored. |
| ASR_028 | Ram | Retune Cute Bugs Ram with a short wind-up, pale spray and a rubbery knock. |
| EVS_025 | Psybeam | Twist violet strands with a wavering buzz. Add confirmed Confusion. |
| EVS_025 | Surf | Sweep a quick diagonal crest across the target with a foamy swash. |
| PGO_023 | Ice Beam | Trace a cold ray with a crystalline crack. Keep damage on tails and show only applied Paralysis. |
| PGO_023 | Surf | Roll a slower broad wave forward with a deep breaker sound. |
| TEU_025 | Powerful Squall (ability) | Swirl rain above the deck with a gust and send drops to actual recipients. |
| PGO_017 | Vitality Spring (ability) | Fan fountain arcs to recipients with ascending water pops. Finish even after the turn changes. |

### Trainers, Stadiums and Energy

Both decks reuse Professor’s Research (SSH_178), Hop (SSH_165), Evolution Incense (SSH_163), Switch (SSH_183) and Ordinary Rod (SSH_171) unchanged after migration. Register the two new shared cards once. Trigger Stadiums on use by either seat. Basic Energy attachments and the ex Prize rule keep ordinary presentation.

| Deck | Printing | Card | Motion and sound |
| --- | --- | --- | --- |
| Both | CRZ_141 | Rare Candy | Spiral two bright bands up the evolving stack with a rising pop. |
| Both | RCL_159 | Full Heal | Wash away removed conditions with a clean sweep. |
| Hammer | SVI_175 | Jacq | Fan evolution silhouettes over the deck with a page riffle. |
| Hammer | SCR_133 | Crispin | Split sparks toward hand and attachment host with a sizzling split tone. |
| Hammer | TEF_144 | Buddy-Buddy Poffin | Bounce crumbs to newly occupied Bench spots with soft plops. |
| Hammer | CRE_140 | Fog Crystal | Gather violet mist into a prism with a glass ping. |
| Hammer | PAL_171 | Artazon | Sketch a bright trail from Stadium to Bench with a brush scratch. |
| Hammer | PAL_193 | Therapeutic Energy | Unwind cleared condition marks from the host with a soft release. |
| Squirtle | ASR_147 | Irida | Sweep a blue ribbon around public finds with an icy tinkle. |
| Squirtle | CRZ_136 | Nessa | Pull a tide from discard to hand with a receding wash. |
| Squirtle | BST_129 | Level Ball | Contract a measuring ring over the deck with a latch snap. |
| Squirtle | RCL_156 | Capacious Bucket | Tip droplets toward hand with a hollow slosh. |
| Squirtle | GRI_120 | Brooklet Hill | Run a stream from Stadium to the new Bench spot with a trickle. |

## 4. Delivery and acceptance

1. Land the baseline fixtures, mist proof and remaining migration in reviewable groups. Add temporary per-part color and timing overrides, reset and outcome presets to the Battle tab of `/effects.html` in `effectsLab.ts`. Confirm changing a single layer leaves its siblings and other keys intact.
2. Add the outcome extensions and verify both seats and a spectator in `test/battle-actions.test.ts`. Exercise a canceled choice, an empty search, a partial heal, a cure without healing, a transfer to multiple hosts, a swap, a KO and a turn change. Assert one completed action and no private data.
3. Ship Fairy Wind and Psyduck’s Ram first to prove reuse across decks. Follow with hammer and water families, remaining attacks, then abilities and support cards. For every batch add a checked-in printing and line fixture independent of the local database. Compare exact key sets instead of the hard-coded 27 in `test/battle-art.test.ts`. Replace the assumption that nearly every attack targets a defender with explicit outcome samples. Check each recipe, contact sound classification and calm cue.
4. In art and playback tests sample slow and fast variants, including a burst outlasting the motion. Verify bounds, restoration, no early camera return, once-only markers across skipped frames, muted scrubbing, cancellation and cleanup. Run `npm run check`, `npm test` and `npm run build`. Play both seats and spectate on wide and narrow screens with calm mode, mute, low frame rates, queued actions, prompt interruption and reconnect. Compare Cute Bugs defaults against the captured baseline before release.
