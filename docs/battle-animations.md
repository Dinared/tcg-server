# Battle animations for Cute Bugs

See the [Hammer Time and Squirtle Gang plan](battle-animation-expansion.md) for reusable parts and additional deck coverage.

Give every attack and activated effect a recognizable sequence of motion, visual effects and sound. Start with Koga’s Trap and Tackle, then use Ram to prove the movement works in the actual deck. **An automatic camera transition must never cut off the action it is showing.** The server continues resolving rules and accepting input during playback.

## First playable examples

Timings are starting points for playtesting, measured from when the camera finishes entering. Use the same timeline immediately in the table view if the viewer is ineligible for a shot.

| Time | Koga’s Trap | Tackle |
| --- | --- | --- |
| 0–250 ms | A purple point gathers above the face of the Trainer card. | Lift the attacking card just above the mat and slide it toward the defender. |
| 250–500 ms | Launch a thin purple dart from the card with a short hiss and a tapering violet trail. | Settle directly below the opponent’s Active in the shot, edges separated by a small gap. Pull back briefly. |
| 500–650 ms | Strike the affected Active with a sharp tick and a purple puff. | Accelerate into the near edge with a rising whoosh. At contact, play one low thump with a crisp snap, flash a starburst and recoil the defender slightly. |
| 650–1,200 ms | Violet bubbles and curling rings signal Poison and Confusion where applied. Fade the trail and particles. | Bounce off, ease back to the attacker’s slot and settle. Fade the impact ring and dust. |

Use the line from attacker to defender on the mat as the charge axis. Frame it with the attacker toward screen bottom from either seat. Calculate spacing from oriented card bounds, including rotated cards. Keep the approach, contact and return in frame. On a miss, veer away with a passing swish. Omit contact, recoil and hit sounds. A prevented hit can show a shield when the rules report prevention. Zero damage alone does not imply failure.

## 1. Deliver the resolved action

Today `plugins/pokemon/play.ts` announces attacks through `t.act` before confusion and other checks. `server/game.ts` selects one ranked cue in `cueFor`. The client cannot reliably tell which target was hit, whether a condition took effect, or which other activations occurred.

- Extend the plugin table interface and `Outcome` with ordered presentation records. Begin one record per committed attack, accepted ability, resolved Trainer use or Stadium activation. Carry its ID on the resolving effect through choices. Collect actual targets, hit or miss, prevention, damage and applied conditions at the points the rules commit them. Finish once, including early exits. Emit nothing for previews, rejected plays or declined optional abilities.
- Give each record a unique action ID, an animation key derived from the stable printing code and printed line, a panel cue, a source reference and ordered public outcomes. Separate identity from display text and runtime card IDs. Record the chosen Bench target for Assassin Flight and the final condition for Miracle Powder. Support actions with only a deck or hand destination. Never infer a target from the nearest card, current Active, chat or counter differences.
- For actions requiring a choice, show the prompt immediately. Publish the complete sequence after resolution without waiting for input inside a shot. Group incidental moves and the original play under their action ID to avoid duplicate shots. Keep independent triggered effects in resolution order. A manual play with scripts disabled gets the ordinary play cue until an effect actually runs.
- Add an optional ordered array to `StateMessage` in `shared/messages.ts`. In `server/rooms.ts`, send it even for an empty state diff. Check each source, target, outcome and public pose for that viewer. Use only public card backs or zone anchors for private draws and searches. Omit private identifiers, selections and unrevealed counts. Skip reconnects, full snapshots, restores and background replays. Preserve the existing single cue for unrelated actions.
- Pass records through `client/src/game.ts` into `Change`. Deduplicate by action ID within the session. For cards that leave play immediately, retain the last authorized public pose before `cards.sync`. For a Trainer played straight from hand to discard, use its publicly revealed face at a temporary play position on the acting mat. Never start from a private hand position. Capture public pre-switch and pre-KO positions at resolution when the client cannot observe them.

**Checkpoint** — A two-seat test delivers one Koga’s Trap sequence even if the Trainer is already discarded. An attack that fails its confusion check has no opponent impact. A chained ability survives alongside its originating play.

## 2. Build one playback clock for effects and Action Cam

- Add a client playback controller and a registry of animation definitions. Each definition supplies framing bounds, timed motion, particle and sound events, and a finite end time including recovery and fading effects. Reuse motion and emitter helpers across entries. Unregistered actions keep their existing presentation.
- In `client/src/table.ts`, enqueue resolved actions in order. Replace the single replaceable pending slot for animated actions with a FIFO owned by the controller. Ordinary movement cues may still coalesce. Do not let one overtake an animation. Keep rendering while playback is active even when the camera is idle.
- In `client/src/actionCam.ts`, fit the union of source, targets, travel path and effect margins in the area clear of the text panel. Refit on resize. Use a compact panel for wide shots on narrow screens. Keep the source title readable throughout. Preserve the ordinary single-card framing for other cues.
- Start playback when entry finishes. **Allow return or the next shot only when both the existing 4,000 ms reading hold and playback have finished.** The hold and animation run concurrently. Use the actual completion time for return travel so a long animation cannot skip the return. A 1.2 s animation holds for 4 s total after entry. A 5.5 s animation holds for 5.5 s. Detached audio tails and looping status auras never block completion.
- Preserve explicit dismissal and required prompts. Release the camera immediately and let remaining effects finish in the table view without reopening that shot. Spectators and zoomed viewers see table effects without forced camera travel. Calm mode uses stationary highlights and no camera motion. Clear playback, audio and temporary objects on disconnect, reset, hidden tab or disposal. If an anchor becomes unauthorized, remove it immediately and complete safely with the remaining public effects.

## 3. Render and sound

- In `client/src/cards.ts`, expose a temporary visual transform or a non-interactive render copy for the moving card. Suppress duplicate faces. Keep authoritative positions, picking, attachments and stack layout untouched. Sample normal poses after card updates, apply presentation motion, then frame and draw. Blend back to the live pose if the board changed. For a KO, finish at the saved impact point and retire the copy.
- Reuse `client/src/effects.ts` particles and add a small set of procedural meshes for projectiles, arcs and rings. Preview definitions in `effectsLab.ts` with replay, scrubbing and outcome selection. Vary particle density with quality. Release temporary resources on completion and cancellation.
- Route short original sound effects through the existing effects volume in `options.ts`. Schedule sounds on the same timeline as visual contact, once per crossed marker. Avoid duplicate log sounds and existing coin flips. Muted, missing or late audio must never delay playback.

## 4. Cover the deck

Inventory from `data/my-decks/pokemon/Cute_Bugs_Butterfree_Venomoth.dek` and the installed card data. There are 13 printed attack lines across eight Pokémon printings. Tackle is an additional prototype outside this list. Give each row a distinct registry entry and a matching sound cue.

| Printing | Attack | Animation and sound |
| --- | --- | --- |
| RCL_001 | Gnaw | Two tooth arcs close on the target with a short crunch. |
| RCL_002 | Ram | A heavy wind-up, straight shove and broad dust ring with a hollow knock. |
| FST_003 | Gust | A loose spiral of scales sweeps across the Active with a flutter. |
| RCL_003 | Panic Poison | A pulsing cloud bursts with a pop and separates into the applied condition marks. |
| RCL_003 | Cutting Wind | Two thin crossing air blades whistle past the defender. |
| DAA_001 | Dizzying Poison | Twin violet spirals coil around the target with bubbling audio. No damage flash. |
| DAA_001 | Blasting Wind | A widening pressure wave scatters leaves with a bass rush. |
| UNB_009 | Radar Eyes | A scanning ring pings over the user’s deck and a card back travels to hand. |
| UNB_009 | Flop | A short tumbling hop lands with a soft slap and rebounds. |
| UNB_011 | Assassin Flight | A narrow streak curves past the Active to the chosen Bench card with a sharp zip. |
| UNB_011 | Poison Powder | A drifting purple veil settles with a dry hiss and a poison bubble if applied. |
| SIT_002 | Miracle Powder | Prismatic dust strikes with a chime. On heads, tint the finish for the applied condition. On tails, retain the damage impact. |
| SIT_002 | Gust | Two tight wing-shaped vortices converge with a double air beat. |

| Printing | Effect | Animation and sound |
| --- | --- | --- |
| RCL_001 / RCL_002 | Adaptive Evolution | When the passive permission enables early evolution, outline the evolving card with a rising shimmer. Use a leaf curl for Caterpie and a splitting shell for Metapod. No extra activation prompt. |
| FST_003 | Tricolored Scales | On acceptance, three colored streams fan out from the evolution with a soft rattle. Show only conditions that land. |
| UNB_177 | Koga’s Trap | Purple dart sequence above. |
| SSH_178 | Professor’s Research | A paper sweep toward discard, then seven quick draw beats. |
| SSH_165 | Hop | Three staggered card-back hops with light taps. |
| UNB_176 | Janine | Four shadowed backs fan out and two slip away with a whisper. |
| LOT_187 | Net Ball | A green mesh closes over the deck with a click. |
| SSH_163 | Evolution Incense | A curling plume rises from the deck with an airy swell. |
| TWM_143 | Bug Catching Set | A net sweeps a leaf cloud with a rustle. Sparkle only on public reveals. |
| SSH_183 | Switch | Paired crossing trails follow the confirmed swap with a sliding sound. |
| SSH_171 | Ordinary Rod | A line reels public selections from discard toward the deck with a ratchet sound. |
| RCL_170 | Turffield Stadium | On use, a field of grass ripples from the Stadium toward the activating player’s deck with a breeze. |

Keep basic Grass Energy attachments, standard Trainer restrictions and the Pokémon V prize rule on their normal game paths. They have no separate activated line in this deck.

## 5. Delivery and verification

1. Ship the event path, camera gate and Koga’s Trap together. Verify public source placement, status outcomes and the dart from both seats.
2. Add Tackle and Ram. Test rotated defenders, changed positions, a miss and a knockout. Confirm one impact sound and exact visual restoration.
3. Add the remaining entries in groups of targeted attacks, choices and searches, then triggered and passive effects. Keep a checked-in coverage fixture keyed by printing and line so tests run without the local card database.
4. Extend `test/actionCam.test.ts` with a fake clock for short and long timelines, three queued actions, delayed frames, dismissal, prompt interruption, resize and exact camera return. Test cue filtering for both seats and a spectator, empty diffs, multi-step answers, duplicates and resets. Assert no lingering render objects or sound callbacks.
5. Run `npm run check`, `npm test` and `npm run build`. Play through both seats and a spectator on desktop and a narrow viewport. Check panel overlap, timing at low frame rates, mute, calm mode, rapid actions and reconnects. Confirm other decks and ordinary table actions retain their existing camera behavior.

## 6. Gentle Dragons Dragonite

The deck's remaining attacks and effects reuse the existing builders and presets with their colours retuned; no new animation builder or sound recipe is added. Keys are still printing-and-line entries, and each gets its own `MAIN` sound from the existing recipes.

| Printing | Line | Reused builder | Retuned look |
| --- | --- | --- | --- |
| OBF_157 | Tail Snap | `cutting` | one quick teal blade |
| ASC_151 | Tail Snap | `cutting` | wider gold blade |
| SIT_131 | Energy Hurricane | `gust` | teal and gold leaves and spiral |
| UNM_151 | Dragon Impact | `jaws` | purple and gold jaws, gold chip on a confirmed detach |
| PGO_049 | Buster Tail | `cutting` | two large purple and gold blades |
| SSP_134 | Humming Charge | `attachFlow` | green rain, gold drops and landing ring |
| SSP_134 | Cotton Wings | `gust` | white and pink leaves and spiral |
| MEW_131 | Hop on My Back | `scanSearch` | blue scan and revealed-card sparkle |
| MEW_131 | Aqua Edge | `waterJet` | aqua jet and spray |
| SSP_148 | Disarming Voice | `status` | pink swirl and ring, Confusion only when applied |
| ASC_151 | Evolutionary Guidance | `scanSearch` | teal scan and gold ring |
| EVS_106 | Tempting Tune | `incense` | pink and gold plume |
| UNM_151 | Hurricane Charge | `attachFlow` | blue and yellow fountain arcs |
| SIT_159 | Lance | `fanFlow` | dark purple fan with a gold rim |
| EVS_144 | Crystal Cave | `recovery` | crystal-blue healing sweep and light |

Basic Water and Lightning Energy keep their ordinary game paths.

## 7. Every other card

Any printed attack, ability, Trainer or Stadium line that has no key of its own resolves to `FALLBACK` (`*`) in `battleKey` and gets an animation that reuses the existing builders and presets; no new animation builder or sound recipe is added.

- **Attacks.** The client classifies the attack name into one of the existing move families and palettes (`classifyMove` in `client/src/battle/fallback.ts`) and builds it through the same family presets as shared moves, with the move name's deterministic variation and the source card's printed type accent retinting its accent slots. Each family uses an existing sound as its main cue.
- **Abilities, Trainers, Stadiums and other effects.** Their recorded outcomes choose an existing effect builder first (attach flows, healing, evolution, switch, Bench, card flows, searches, conditions); otherwise the line text picks one, and a deterministic fallback picks a source-only existing effect. The printed type accent retints the chosen preset.
- `MAIN` and the tuned registry entries stay as before; tuned keys still win over shared move names and over the fallback. Calm mode shows the same still glows with the fallback's existing main sound.
- Miss and prevention keep the shared swish and shield behaviour through the reused builders.
