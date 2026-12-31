# Music over a whole match

A player who brings back an old lead should hear a familiar phrase. A player who spends ten minutes thinking should hear the arrangement develop. A spectator who joins during a fight should arrive on the same beat as the players.

Pokémon already plays at the table through [table.ts](../client/src/table.ts). Magic uses the same player in [the music lab](../client/src/manaLab.ts). Exercise both styles throughout the work. Connecting Magic to live game events is a separate milestone.

## Implementation status

The first delivery keeps the fixed A–B–A–C form. [Shared timing](../shared/music.ts) advances in eighths of a beat. An event at step 80 takes effect after ten elapsed beats. The step count keeps increasing when a theme loops or changes. [Regression fixtures](../test/music-timeline.test.ts) compare both styles with the original player.

Development Pokémon rooms now keep a [shared score](../server/music.ts). Listeners using `adaptive=1` follow it with a [clock estimate](../client/src/musicClock.ts) and [local scheduler](../client/src/musicSync.ts). Production and clients without the option keep local playback. Magic remains a lab scenario.

Run the timing, clock and existing player tests together with `node --test test/music*.test.ts test/room-music.test.ts test/mana-music.test.ts`.

### Trying the second delivery

In development, open `/mana-music.html?adaptive=1` or add `adaptive=1` to a Pokémon table’s query string. Leave it off for the original arrangements. Adaptive arrangements cover **Blue** and **White** in the lab and **Fire** and **Grass** at the table, including mixed teams with those leads.

- **Listen for the second A and the ending.** Start the Blue commander scenario. Enter combat halfway through the opening. After 32 beats of combat or at least half field intensity, the second A can thin out for eight bars. A light A separates sparse ones. The last bars of C alternate between a higher and a lower ending.
- **Try a callback.** In Idle, send the commander to the command zone and let Red take over. Return the commander and listen for the stronger accompaniment after the handoff. Confirm the winner while Red leads to hear Blue’s opening again. The lab fades to silence. Pokémon returns to the waiting theme.
- **Replay a decision.** Save during a handoff or partway through a section, change the board, then restore. The lab keeps one save in local browser storage, including the seed, both sides of a transition and the public cue history. Reset with a seed to start over. The same decisions can have slightly different instrument timing and room echo.
- **At the table**, a public lead returning after a different lead and at least 32 beats away can recall its opening for two bars. Another stage of the same musical family continues the phrase. A new game resets the seed and history. A replacement player starts with no history in that seat.

The development server supplies a match seed and confirmed winner. When a server lacks the room music protocol, the local player builds its cue history from the public board starting at page load.

### Comparing Grass and White

Start `npm run dev` and open `/music-review.html`. Under **Review**, choose **Pokémon · Grass** or **Magic · White**, then choose a passage and intensity. Alternate **Play baseline** and **Play adaptive**. The [presets](../client/src/musicPassages.ts) use the same match seed, tempo, intensity and starting beat for each comparison. Half field intensity makes a sparse return possible even in calm play.

- **Grass** keeps the offbeat replies in the light return. The sparse return leaves more room around the lead, with one bass note per bar. Listen for the last bar moving up or down an octave before the opening comes back.
- **White** keeps a half-bar march in the light return. The sparse return drops the marching percussion and holds the bass under the melody. Compare the high ending’s choir and raised lead with the quieter low answer.

Returns begin after a one-bar lead-in. Endings start three bars before the loop wraps. Clear **Skip to the last three bars** to hear the entire eight-bar ending with a one-bar lead-in. Let playback continue for three cycles to check whether the melody stays recognizable and when repetition becomes noticeable.

The same arrangements play in development with `adaptive=1`. At a Pokémon table, keep Grass in front through the second A. In the mana lab, choose White first and use the section controls to jump to the return or ending. The [variation tests](../test/music-variation.test.ts) cover twenty minutes of solo and mixed playback at both tempos for all four themes and restore the score partway through a section. Production playback keeps the original form.

### Reviewing the third delivery

Use the same development option for both styles. The lab displays the current handoff beside the arrangement. Omit `adaptive=1` to compare with the original player. Same-tune changes keep their position. For another tune, the [router](../shared/harmony.ts) checks the two overlapping bars and the outgoing notes still ringing at the change.

- **Stagger** keeps the usual blend when both chord pairs share pitches without a semitone clash and the pickup is safe. The old bass fades at the switch.
- **Common** releases the old pitched parts and holds a shared note over percussion. **Pulse** leaves percussion alone when no note fits, the change is too late for a sustained note, or information is missing. Pitched parts enter on the next downbeat or at the opening if that last bar needs a pickup.
- **Replay** a saved handoff to check the route. Change the lead several times before it finishes to hear only the last destination.

Run `node tools/musicTransitions.ts > transitions.csv` for the [matrix](../test/music-matrix.test.ts). Bars start at one and beats at zero. Each row tests a possible change at that beat, independently of whether live play would defer it until after combat. Filter `conflicting_midi` for outgoing notes that may clash with the original pickup. Release times conservatively include written sample envelopes. Instrument timing, sample clipping and room echo can change what is audible.

With `npm run dev`, open [the transition review](../client/music-review.html) at `/music-review.html`. Under **Theme transitions**, choose a scenario and alternate **Play baseline** and **Play adaptive**. Both start one bar before the loop wraps and send the same change at the selected beat. Stop playback or choose another scenario to end the comparison. The review uses its own volume setting.

To check a transition during a variation, choose **Sparse return**, **Low ending** or **High ending** under White → Blue or Grass → Fire. These six presets play one bar before changing themes. Compare White’s two endings at beat 126.25. The low ending allows a staggered handoff, while the high ending leaves the pulse to percussion. The [router tests](../test/music-varied-handoffs.test.ts) check the outgoing notes still ringing across section and loop boundaries. A new melody uses its original pickup.

Start with White to Blue in calm at beats 1, 4 and 7 (common, pulse and stagger), then Grass to Fire at beat 8 (pulse). Try the mixed teams, combat and same-tune evolution too. For [the listening review](https://github.com/Dinared/tcg-server/issues/158), record the scenario, version and any abrupt cut, lingering pitch, doubled bass attack or lost pulse. Chromium produced non-silent audio before and after the four example changes in both versions. A by-ear comparison is still pending.

### Trying multiplayer synchronization

Start the development server and open the same Pokémon table with `?adaptive=1` in two browser profiles. Enable music and interact with each page to allow audio. Keep the pages visible. Join from a third profile as a spectator during a lead change. Mute one player, let an attack end a turn, then unmute. Hide a tab for several bars and bring it back. Check for a fade on a downbeat and listen for duplicated entrances. Close all listeners, restart the server, and rejoin to check that the empty room stayed paused.

- **Shared decisions.** The room observes spectator-visible cards and public cues. It sends a versioned position on join, after each change and about every five seconds. The position includes both sides of a handoff. The timestamp gives the next unsounded step in seconds on the server's monotonic clock. Pending changes carry absolute step numbers and take effect at least 1.25 seconds after observation, leaving time for delivery and audio scheduling. Moves proceed immediately.
- **Recovery.** A listener takes four initial round trips and refreshes the estimate every two seconds. Small timing corrections are limited to one millisecond per step. Late listeners skip expired notes. A gap requests a fresh snapshot. A large jump, suspended audio or unavailable samples causes a fade back in on a downbeat. Mute and speech ducking change local gain only.
- **Persistence.** The room saves the remaining time to its next step, pending changes and public musical history. A process restart uses a fresh clock origin. Rooms without a saved score start from the public board. A new game or loading a named board save starts a new music stream.

The [ten-minute simulation](../test/music-sync.test.ts) uses two players, a late spectator, independent clock drift and round trips of 120–150 ms. The 95th-percentile spread of scheduled downbeats was 25.8 ms for Pokémon and 25.9 ms for the Magic lab. Both listeners joining or recovering from suspension returned within two bars. These measurements exclude speaker latency. A longer listening session across physical devices is still needed before rollout.

### Comparing live listeners

Run `npm run dev` for a local check. For separate devices on a trusted network, set `HOST` to the computer’s LAN address before starting the development server. On each device open the same Pokémon table with `?adaptive=1&musicTrace=1`. Interact with the page, enable music and keep the tab open. Have a spectator join late. Include an attack, mute and unmute, a connection retry and a suspended tab. Before closing or reloading each page, choose **Menu → Download music trace** and give each file a distinct name.

```sh
node tools/compareMusic.ts player1.json player2.json spectator.json
```

The [comparison](../tools/compareMusic.ts) groups listeners by a random identifier for the live score. A rematch or restored score gets a fresh identifier. Compare files in pairs to examine the time before a third listener joined.

- **Coverage** counts steps where any listener scheduled a downbeat. Check missing steps inside the overlap separately from late joins and early exits. A downbeat skipped by everyone is invisible. Duplicates are counted and excluded from the spread.
- **Spread** measures the range of scheduled deadlines for the same step, projected onto the room clock using each listener’s estimate. A biased clock estimate can conceal skew. These numbers cannot establish the 50 ms target on physical devices. Measure speaker output separately.
- **Fades** include the initial entrance. Recovery bars count from the first ready, unexpired score step to the scheduled entrance. Time spent waiting for samples or a usable clock is excluded. A recovery that never reaches a downbeat contributes no fade.

The [capture](../client/src/musicTrace.ts) stays in memory and keeps the last 4,096 downbeats. The file contains timing, public tune labels and anonymous stream and connection markers. It omits names, room addresses, match seeds, board state and audio. Older servers without trace identifiers still play but produce no records.

For [the device review](https://github.com/Dinared/tcg-server/issues/165), record browser, output type, audible skew, missed or doubled entrances and recovery bars. During a longer match, also note the first distracting repetition and whether the returning lead was recognizable. Keep listener notes separate from timing measurements.

## What to keep

[Score and Medley](../client/src/music.ts) already carry the melody through changes of instrumentation, blend calm and combat on the same beat, and let an attack ring out for twelve beats after the attack phase. The current handoff brings in percussion and chords, switches bass, then introduces the new lead. Keep these behaviours as the baseline.

Both [Pokémon](../client/src/themes.ts) and [Magic](../client/src/manaThemes.ts) use four eight-bar sections in A–B–A–C order. Pokémon synthesizes its voices. Magic plays samples. Both should agree on when a musical change happens without needing to know how the other produces sound.

## First step — separate musical decisions from playback

Extract the timing and arrangement decisions into a deterministic TypeScript module shared by the server, browser and tests. Given a saved musical position and dated public events, it should produce the same next section, transition and tempo curve anywhere. Keep note rendering, sample loading, volume and speech ducking in the browser. Never delay a move for a musical boundary.

Start by feeding recorded sequences of public musical inputs through the current player and the new module. Compare beat positions, tempo, combat mix and handoffs before adding variation. Keep fixtures small and synthetic. The full server recorder includes hidden cards.

## 1. Musical structure and repetition

Give each theme a short list of authored alternatives. Start with one Pokémon theme and one mana color. Keep the opening A recognizable, write a lighter second A, provide two endings for C and allow a sparse eight-bar passage after sustained activity. Retain the original sequence for themes without alternatives.

- Describe each section by length, entry and exit harmony, compatible successors and available calm and combat parts. Both parts must have the same duration and agree on the melody's position.
- Choose once at a section boundary using a public match seed, theme, section number and recent choices. Avoid repeating the same ending on consecutive cycles when another fits. Keep this randomness independent of the deck and dice.
- Change intensity immediately within a section. A Bench change or combat entry must preserve the phrase. If a different lead takes over, use the transition rules below.
- Bound the variation history and cache reusable sections. Avoid materializing every combination of opponents, instruments and past events.

**Acceptance.** Run a fixed board for twenty minutes at slow and fast tempos. Check for missing beats, identical consecutive cycles where alternatives exist, and divergent choices after restoring a save. Listen through at least three cycles of each pilot theme with combat entering halfway through a phrase.

## 2. Long-term musical memory

Remember a few public events over the course of one game. The first version should remember the opening theme, each seat's last distinct lead, its last departure and the last section that used a callback. Keep a bounded record per seat and clear it on a new game or seat replacement.

| Public event | Musical response | Limit |
|---|---|---|
| An earlier Pokémon lead returns after another took its place | Recall its opening phrase in the current arrangement | Once per return, after at least one full section away |
| A Pokémon evolves within a recognized family | Develop its motif with the new voice | Keep the current beat and avoid a second entrance |
| A commander returns from the command zone in a Magic lab scenario | Give its motif a fuller accompaniment | Cap the intensity after the second entrance |
| A game has a confirmed winner | Reprise the winner's first public theme in a short ending | Play once, then release to the waiting theme |

Use only cues that every spectator is entitled to hear. A repeated theme identifies a musical return, never proof that a particular hidden card came back. Skip a cue if the game cannot establish it publicly. Leave game-specific event recognition in the plugin.

Allow one callback per section. A confirmed ending takes precedence over a return. During an attack preserve the combat phrase, then discard a queued return if its lead has already left. Persist the last processed event number so reconnects cannot repeat an entrance.

**Acceptance.** Compare two games with identical current boards and different public histories. Only the intended callback should differ. Repeat with different private hands and identical public histories and require identical music. Test duplicate events, seat replacement, a restart during a callback and a rematch in the same room.

## 3. Harmonic transitions

Use the outgoing harmony at the actual handoff and the incoming harmony at its entry point. A key label alone misses sustained notes and changes within a phrase. Export bar-level chord information from both arrangers and mark safe entry beats, held notes and release lengths.

1. For the same melody, keep its position and change the accompaniment.
2. For compatible harmonies, retain the current staggered handoff. Let shared tones ring and keep a single bass line.
3. For a difficult pairing, try an authored connecting bar or a sustained common tone. Fit it inside the existing transition window.
4. If neither fits, release pitched parts and carry the pulse with percussion into the next downbeat. Use this fallback when harmonic metadata is missing.

Choose the route deterministically. Keep only the latest pending destination during rapid turn changes. Account for ringing sample tails when fading the old harmony.

**Acceptance.** Exercise every ordered pair of base themes within each style at each outgoing bar, in calm and combat. Include representative mixed teams, character motifs and rapid changes. Flag conflicting sustained notes for listening review. Compare difficult transitions with the original player by ear, including the percussion fallback. Intentional tension is a musical decision.

## 4. Multiplayer musical synchronization

Give each room a shared musical timeline. Send compact decisions and timing anchors over the existing room connection. Clients render locally. A slow listener must never hold up the table.

- **Server.** Number public music events within a game. Send a versioned snapshot on join, reconnect and periodically during play. Include the game ID, sequence, server time, absolute beat, section and offset, tempo curve, combat tail, current and pending transitions, variation seed and memory. Include both positions during a handoff.
- **Client.** Estimate server clock offset from several timed round trips, favouring low-latency samples. Map the result to Web Audio time. Schedule shared changes far enough ahead for the normal audio buffer. Late arrivals enter at the current position and skip expired notes.
- **Recovery.** Ignore stale updates and request a snapshot on a gap. Correct small drift gradually. After tab sleep, blocked audio or a large jump, fade in on the next downbeat. If samples are late, join when ready. Muting and speech ducking affect only local gain.
- **Persistence.** Save the musical position alongside the room. Pause it when the room empties. On server restart restore that position with a fresh time anchor. Old rooms without music state start from their current public board. Keep local playback available if a server lacks the new protocol.

**Acceptance.** Run two players and a late spectator with simulated latency, jitter and clock drift. Test a tempo ramp, an attack ending a turn, a mid-transition join, mute and unmute, tab suspension and server restart. Start with a target of 50 ms or less between scheduled downbeats at the 95th percentile over ten minutes with up to 150 ms round-trip latency and 30 ms of jitter. Aim to rejoin within two bars of receiving a usable snapshot and audio becoming available. Measure speaker output separately because device latency varies.

## Delivery order

1. Establish the shared timing module and regression fixtures. Prototype clock alignment with the existing fixed form before adding new decisions.
2. Ship the two pilot arrangements and match memory behind a development option. Make saved decisions reproducible in the music lab.
3. Add harmonic routing and review the transition matrix. Keep the original arrangement available for listening comparisons.
4. Complete room synchronization and recovery. Run a long multiplayer listening session, then expand the approved arrangements theme by theme.

At each step run the [shared player tests](../test/music.test.ts), [Magic music tests](../test/mana-music.test.ts) and type checks. Before enabling the changes by default, run the full suite and build. Record which transitions felt abrupt, when repetition became noticeable, whether callbacks were recognizable and how often listeners had to resynchronize.
