# Music over a whole match

**Adaptive playback is the default in supported Pokémon rooms.** Players and spectators can switch to the original local arrangement with `?adaptive=0`. The phase 6 motifs and phase 7 backing patterns passed listening review. Live Magic tables are the next milestone in phase 10.

In development, open `/music-review.html` and choose a solo or mixed team. **Three cycles · mid-phrase combat** starts calm and enters combat at beat 16 of the opening. Playback loops until stopped. Use **Theme transitions** to compare a new lead in calm with a change of instruments in combat.

For Dragon, listen for two short low notes followed by a longer high reply. The sparse return keeps only the reply over a sustained bass pulse. Compare the high ending’s held C♯ with the low ending over F♯. In **Theme transitions**, try Dragon → Water in calm and Dragon → Dragon team in combat.

Phases 1–4 established a [shared score](../shared/music.ts), seeded variation, musical memory, harmonic transitions and [room synchronization](../server/music.ts). Fire, Grass, Water, Lightning, Psychic, Fighting, Darkness, Metal and Fairy use the adaptive arrangements at Pokémon tables. Dragon and [both Colorless arrangements](https://github.com/Dinared/tcg-server/issues/190) retain their original sections outside listening review. In development, `adaptive=1` enables Blue, White, Green, Red and Black in the [Magic lab](../client/mana-music.html).

## 5. Expand the base arrangements

**Author each arrangement once per lead theme.** The lead supplies the melody and form. Teammates and opponents can change the accompaniment. For example, Water should keep its place in the phrase when a Bench change replaces the percussion or combat brings in a different bass. Use the same arrangement across those combinations.

| Order | Pokémon | Magic |
| --- | --- | --- |
| 1 | Water | Green |
| 2 | Lightning | Red |
| 3 | Psychic | Black |
| 4 | Colorless | Colorless |
| 5 | Fighting, Darkness, Metal, Fairy and Dragon, one at a time | Base set complete |

For each lead, keep the opening recognizable. Write a lighter second A, a sparse eight-bar return after sustained activity and two distinct endings for C. Give each theme its own rhythmic or instrumental character. Keep the calm and combat melodies aligned. Put the section choices in [shared variation](../shared/musicVariation.ts) and the changes to individual parts in the [arranger](../client/src/musicVariation.ts).

### Review each theme before enabling it

1. Run `npm run dev` and open `/music-review.html`. Add the new theme alongside the existing [passage comparisons](../client/src/musicPassages.ts). Keep earlier themes available for comparison. Match the starting beat, seed, tempo and intensity across versions.
2. Compare light and sparse returns and both endings in calm and combat. Listen through at least three cycles, entering combat halfway through a phrase. Record when repetition becomes noticeable and whether the bass or register changes obscure the melody.
3. Try a handoff during the sparse return, at both endings and just after a section boundary. Check the notes still ringing from the outgoing arrangement. A different tune uses its original pickup. A change of instruments on the same tune keeps the beat and section choice.
4. Extend the [twenty-minute simulations](../test/music-variation.test.ts) for solo and representative mixed teams at slow and fast tempos. Check for missing beats, repeated endings and changes in decisions after a mid-section restore. Verify the original playback still works without the option.
5. After listening approval, remove the theme from the review-only list and update the list at the top of this plan. Keep the baseline available for A/B review.

## 6. Develop character and family motifs

The [Caterpie family](../client/src/themes.ts) opens with three rising steps. Caterpie repeats them in a warm voice, Metapod holds the third note and Butterfree climbs an octave higher with a narrow pulse. The lead keeps its voice when teammates or opponents supply the accompaniment. [Ozai](../client/src/ozai.ts) keeps his 128-beat procession. The opening horns have a quieter backing, borrowed drums drop out for the first four bars of the oath and the choir finishes an octave higher.

In **Theme transitions** at `/music-review.html`, compare Baseline and Adaptive. Try Caterpie → Metapod and Metapod → Butterfree at beat 12. In combat, listen for the same pulse through Metapod team → Butterfree team at beat 5.5. Compare Ozai → Ozai team in calm for the opening and in combat for the choir at beat 64.

The [Pokémon plugin](../plugins/pokemon/music.ts) recognizes stages from the public lead. A stage change keeps the phrase. After a distinct lead and at least 32 beats away, the returning family can recall two bars of its opening in the current voice. Magic remains in the lab.

**Automated coverage** includes solo and mixed voices, mid-phrase changes, hidden leads, saved callbacks and rematches. The phase 6 listening review found no noticeable repetition.

**Ready when** a listener can recognize the family across stages, an evolution never triggers a second entrance, and a genuine return plays its callback once. Verify solo and mixed playback, a mid-phrase lineup change, a saved callback and a rematch.

## 7. Refine long matches

The first cycle keeps its familiar sound. In the next two cycles, the opening and bridge take turns emphasizing the offbeats or the two half-bar pulses. The match seed chooses their order in each group of three cycles. The lead melody, chords and note onsets stay in place. Each bridge still leads to a light or sparse return, followed by one of the two alternating endings. Character scores retain their own forms.

In `/music-review.html`, choose a base theme, then **Second cycle · opening and bridge** or **Third cycle · opening and bridge**. Compare Baseline and Adaptive in calm and combat. The opening starts after one bar and the bridge follows 32 beats later. Listen for the bass and percussion accents under the melody.

A public lead return waits at least 32 elapsed beats after the previous return, even across a change of tune or seat. The winner’s ending takes priority. A replacement player starts with fresh lead history. [Musical memory](../shared/musicMemory.ts) retains up to four departures per seat and one room-wide beat for return spacing. [The arranger](../client/src/musicVariation.ts) caches sections by track and pattern. Decisions use the music seed independently of shuffles and dice.

[Twenty-minute simulations](../test/music-long-match.test.ts) cover static play and frequent changes, including a save during a handoff. Separate comparisons check the effect of public lead history and changes to private hands.

**Ready when** a twenty-minute static board and a match with frequent lead changes both develop without losing the opening motif. Compare two matches with the same current board and different public histories. Only intended callbacks should differ. Changing private hands alone must have no effect. Restoring a save must reproduce the same decisions.

## 8. Validate multiplayer playback on physical devices

**Review status** — [Handoffs by ear](https://github.com/Dinared/tcg-server/issues/158) was approved and [cross-device listening](https://github.com/Dinared/tcg-server/issues/165) was closed as completed. The issue has no device measurements attached. The timing figures below come from simulations.

- [Handoffs by ear · #158](https://github.com/Dinared/tcg-server/issues/158). In **Theme transitions** at `/music-review.html`, compare White → Blue at beats 1, 4 and 7 and Grass → Fire at beat 8. Compare White’s low and high endings at beat 126.25. Include mixed teams, character motifs and combat. Record abrupt cuts, lingering pitches, doubled bass attacks and lost pulse. Use `node tools/musicTransitions.ts > transitions.csv` to investigate a pairing.
- [Cross-device session · #165](https://github.com/Dinared/tcg-server/issues/165). Run two players and a late spectator on separate devices for at least ten minutes. Open the same development Pokémon table with `?adaptive=1&musicTrace=1`. Include a tempo ramp, an attack ending a turn, a mid-transition join, mute and unmute, a network retry, tab suspension and a room restart.

Before reloading or closing each page, choose **Menu → Download music trace**. Give the files distinct names. On one computer open [the development comparison page](../client/music-devices.html) at `/music-devices.html` or follow **Compare device traces** from the listening review. Choose a file for each role, add the browser and output type and record how long you played, what you tried and what you heard. **Download report** saves a local text summary with your notes. Omit player names and room links.

For a command-line comparison of the same files, run the following.

```sh
node tools/compareMusic.ts player1.json player2.json spectator.json
```

Check missing and duplicate downbeats inside the overlap, re-entry fades and recovery bars. The [comparison](../tools/compareMusic.ts) separates live room clocks across restarts. Clock estimation bias can hide skew and a beat missed by everyone is invisible. Measure audible skew separately and record browser and output type without player identifiers.

**Automated results** — The [ten-minute simulations](../test/music-sync.test.ts) measured a p95 spread of 25.8 ms across 317 Pokémon downbeats and 25.9 ms across 262 Magic lab downbeats. A [recovery test](../test/music-device-recovery.test.ts) covers reconnection, local mute, a suspended tab, delayed sample readiness and a room restart. A retry inside the scheduling window can record the same downbeat twice when the old audio queue is cancelled. Compare that timestamp with listening notes before concluding a beat sounded twice. Shared deadline spans can include interruptions and exclude time before the spectator joined.

**Ready when** the [ten-minute simulation](../test/music-sync.test.ts) keeps the 95th-percentile spread of scheduled downbeats at or below 50 ms with up to 150 ms round trips and 30 ms jitter. Listeners should rejoin within two bars of a usable snapshot and available audio. Document device results and resolve audible synchronization problems before rollout.

## 9. Roll out adaptive playback

Supported Pokémon rooms now run a shared score in development and production. New clients advertise support in the WebSocket greeting. They start locally and switch after receiving a matching score and a usable clock estimate. Older servers continue to work locally. If snapshots stop for 15 seconds on a connected table, the local arrangement resumes until the room score returns.

Use `?adaptive=0` on a table URL to stay local, or remove it to follow the room again. The choice does not change saved games or other listeners. Volume, mute and speech ducking stay local. Trace collection requires `musicTrace=1` in development.

The server skips music packets for older clients, listeners who opt out and sockets with a backlog of at least 64 KiB. Gameplay never waits for a listener to acknowledge a beat. Reopening a room restores its score. A room saved before music support starts a score from its public board. Loading a named save or starting a rematch begins a fresh timeline.

**Ready when** fresh and restored rooms, older saves, reconnects, spectators and mixed client versions work with the default and fallback paths. Verify that disabling adaptive playback requires no changes to saved games. Run `npm run check`, `npm test` and `npm run build` on the release commit.

## 10. Connect Magic to live tables

Move from lab scenarios to spectator-visible Magic events. Start with public lead colors, combat and confirmed commander returns from the command zone. Skip cues the plugin cannot establish publicly. Use the shared room timeline and keep sample loading in the browser.

**Ready when** a live match and a lab replay of the same public events make the same musical decisions. Test late samples, a spectator joining during combat, a commander returning, a confirmed winner and a rematch. Repeat the privacy and device checks before enabling live Magic by default.

## Checks for each phase

Run `npm run check` and `node --test test/music*.test.ts test/room-music.test.ts test/mana-music.test.ts`. Record automated results separately from listening observations. Include the theme, mode, section or beat and the playback version for each listening note.
