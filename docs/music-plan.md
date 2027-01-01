# Music over a whole match

**Pokémon Dragon and [both Colorless arrangements](https://github.com/Dinared/tcg-server/issues/190) are ready for listening review.** Enable each arrangement in development after approval. Dragon completes the base arrangements in phase 5. The first phase 6 motifs are available for listening review with `adaptive=1` in development.

In development, open `/music-review.html` and choose a solo or mixed team. **Three cycles · mid-phrase combat** starts calm and enters combat at beat 16 of the opening. Playback loops until stopped. Use **Theme transitions** to compare a new lead in calm with a change of instruments in combat.

For Dragon, listen for two short low notes followed by a longer high reply. The sparse return keeps only the reply over a sustained bass pulse. Compare the high ending’s held C♯ with the low ending over F♯. In **Theme transitions**, try Dragon → Water in calm and Dragon → Dragon team in combat.

Phases 1–4 established a [shared score](../shared/music.ts), seeded variation, musical memory, harmonic transitions and [room synchronization](../server/music.ts). In development, `adaptive=1` enables Fire, Grass, Water, Lightning, Psychic, Fighting, Darkness, Metal and Fairy at Pokémon tables and Blue, White, Green, Red and Black in the [Magic lab](../client/mana-music.html). Production keeps the original arrangements. Magic at a live table is a separate milestone in phase 10.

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
5. After listening approval, enable the theme with `adaptive=1` and update the list at the top of this plan. Keep the baseline available for A/B review.

## 6. Develop character and family motifs

The [Caterpie family](../client/src/themes.ts) opens with three rising steps. Caterpie repeats them in a warm voice, Metapod holds the third note and Butterfree climbs an octave higher with a narrow pulse. The lead keeps its voice when teammates or opponents supply the accompaniment. [Ozai](../client/src/ozai.ts) keeps his 128-beat procession. The opening horns have a quieter backing, borrowed drums drop out for the first four bars of the oath and the choir finishes an octave higher.

In **Theme transitions** at `/music-review.html`, compare Baseline and Adaptive. Try Caterpie → Metapod and Metapod → Butterfree at beat 12. In combat, listen for the same pulse through Metapod team → Butterfree team at beat 5.5. Compare Ozai → Ozai team in calm for the opening and in combat for the choir at beat 64.

The [Pokémon plugin](../plugins/pokemon/music.ts) recognizes stages from the public lead. A stage change keeps the phrase. After a distinct lead and at least 32 beats away, the returning family can recall two bars of its opening in the current voice. Magic remains in the lab.

**Automated coverage** includes solo and mixed voices, mid-phrase changes, hidden leads, saved callbacks and rematches. **Listening review is pending** for both motifs. Record observations separately with the playback version, mode and beat.

**Ready when** a listener can recognize the family across stages, an evolution never triggers a second entrance, and a genuine return plays its callback once. Verify solo and mixed playback, a mid-phrase lineup change, a saved callback and a rematch.

## 7. Refine long matches

Use listening notes to identify the first passage that feels repetitive. Add alternatives there first. Try different accompaniment patterns, compatible section successors and callbacks that reflect earlier public play. Leave space between callbacks and preserve the confirmed winner’s ending.

Keep [musical memory](../shared/musicMemory.ts) bounded per seat. Cache reusable sections and keep musical choices independent of deck shuffles and dice. A player taking over a seat starts with fresh history.

**Ready when** a twenty-minute static board and a match with frequent lead changes both develop without losing the opening motif. Compare two matches with the same current board and different public histories. Only intended callbacks should differ. Changing private hands alone must have no effect. Restoring a save must reproduce the same decisions.

## 8. Validate multiplayer playback on physical devices

Start this work alongside arrangement review as soon as devices are available. Complete both reviews before changing production defaults.

- [Handoffs by ear · #158](https://github.com/Dinared/tcg-server/issues/158). In **Theme transitions** at `/music-review.html`, compare White → Blue at beats 1, 4 and 7 and Grass → Fire at beat 8. Compare White’s low and high endings at beat 126.25. Include mixed teams, character motifs and combat. Record abrupt cuts, lingering pitches, doubled bass attacks and lost pulse. Use `node tools/musicTransitions.ts > transitions.csv` to investigate a pairing.
- [Cross-device session · #165](https://github.com/Dinared/tcg-server/issues/165). Run two players and a late spectator on separate devices for at least ten minutes. Open the same development Pokémon table with `?adaptive=1&musicTrace=1`. Include a tempo ramp, an attack ending a turn, a mid-transition join, mute and unmute, a network retry, tab suspension and a room restart.

Before reloading or closing each page, choose **Menu → Download music trace**. Give the files distinct names and compare them locally.

```sh
node tools/compareMusic.ts player1.json player2.json spectator.json
```

Check missing and duplicate downbeats inside the overlap, re-entry fades and recovery bars. The [comparison](../tools/compareMusic.ts) separates live room clocks across restarts. Clock estimation bias can hide skew and a beat missed by everyone is invisible. Measure audible skew separately and record browser and output type without player identifiers.

**Ready when** the [ten-minute simulation](../test/music-sync.test.ts) keeps the 95th-percentile spread of scheduled downbeats at or below 50 ms with up to 150 ms round trips and 30 ms jitter. Listeners should rejoin within two bars of a usable snapshot and available audio. Document device results and resolve audible synchronization problems before rollout.

## 9. Roll out adaptive playback

Enable adaptive music by default for supported Pokémon rooms after phase 8. Keep the original arrangement available as a fallback. Older servers without a room score must still support local playback. Keep volume, mute and speech ducking local. A slow listener must never delay a move.

**Ready when** fresh and restored rooms, older saves, reconnects, spectators and mixed client versions work with the default and fallback paths. Verify that disabling adaptive playback requires no changes to saved games. Run `npm run check`, `npm test` and `npm run build` on the release commit.

## 10. Connect Magic to live tables

Move from lab scenarios to spectator-visible Magic events. Start with public lead colors, combat and confirmed commander returns from the command zone. Skip cues the plugin cannot establish publicly. Use the shared room timeline and keep sample loading in the browser.

**Ready when** a live match and a lab replay of the same public events make the same musical decisions. Test late samples, a spectator joining during combat, a commander returning, a confirmed winner and a rematch. Repeat the privacy and device checks before enabling live Magic by default.

## Checks for each phase

Run `npm run check` and `node --test test/music*.test.ts test/room-music.test.ts test/mana-music.test.ts`. Record automated results separately from listening observations. Include the theme, mode, section or beat and the playback version for each listening note.
