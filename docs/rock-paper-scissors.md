# Rock-Paper-Scissors at the table

Seven cards share the same simultaneous choice and reveal. Build one round controller and one shared animation sequence. Pokémon needs one decisive round. Magic's Face to Face needs the first player to win two rounds.

## Cards and effects

The local catalog has six matching Pokémon prints out of 21,713 and one Magic print out of 80,605. All seven have different names. To repeat the count, run this query against the populated `data/cards.db`. The wildcards allow for both hyphens and commas. Check the returned text for false positives.

```sql
SELECT plugin, name, faces, json_extract(fields, '$.Text') AS rules
FROM card JOIN edition ON edition.id = card.edition
WHERE live = 1 AND lower(json_extract(fields, '$.Text')) LIKE '%rock%paper%scissor%'
ORDER BY card.id;
```

| Card | Print | What the round controls |
| --- | --- | --- |
| Misty's Duel | G1_123 | Only the winner shuffles their hand into their deck and draws five. |
| Team Galactic's Wager | MT_115 | Both shuffle their hands into their decks before playing. The card's player draws first. The winner can draw up to six and the loser up to three. |
| Xatu | LTR_056 | Fortunate Draw gives the winner three cards. The loser discards the top three cards of their deck. |
| Pyukumuku | UNB_053 | Surprise Fist deals 60 extra damage if the attacker wins. |
| Dan | RCL_158 | Draw two before playing. Draw two more if you win. |
| Mr. Mime | LOR_067 | Winning Tricky Slap protects Mr. Mime from attack damage and effects during the opponent's next turn. |
| Face to Face | unh/76 | Play against the targeted opponent. If the caster wins the match, the spell deals five damage to that opponent. |

## 1. Resolve both choices on the server

- Add a shared move type and a pure comparison function. In `server/game.ts`, keep the match ID, two seat IDs, wins needed, score, round number, private picks and an optional suspended card effect. Use the initiating seat and the opponent, independent of camera position or submission order.
- Extend `asked(viewer)` to give both unanswered seats a question at the same time. In `client/src/question.ts`, show the card or challenge title, opponent, score when relevant, and three keyboard-accessible buttons labeled Rock, Paper and Scissors. After acceptance, lock the buttons and show “Waiting for your opponent”. Spectators get no controls.
- Validate the submitting seat, move, match and round. Accept one pick per seat. Keep the round identifier valid for the second player after the first answer. Exclude private picks from public snapshots, logs, animations and replay data. On reconnect restore the pending question or locked state. Clear pending picks on cancellation and invalidate old answers.
- After both picks arrive, publish one reveal with both seats and moves, round ID, result, updated score and playback time. Ties score nothing and prompt both players again. This also applies to Surprise Fist per the May 2, 2019 Unbroken Bonds FAQ in the local Pokémon Compendium. Start each new round with empty picks. Never repeat pre-round card effects.
- Queue the next prompt or resulting card visuals behind the reveal. Resume the suspended effect exactly once at the winning score, without waiting for client animation acknowledgements. Record revealed rounds so spectators and replays see the same sequence.

## 2. Connect the cards

Replace the Rock-Paper-Scissors coin substitutes in `plugins/pokemon/text.ts` with a dedicated step and winner condition. Teach `plugins/pokemon/play.ts` to suspend at that step and branch on the winning seat. Keep coin modifiers, rerolls and coin counters separate. Verify the original punctuation and pronouns on both older Trainers. Preserve Xatu's unrelated Miracle Wing coin flip.

For manual Magic tables, add a Face to Face action that lets the caster select a target opponent and starts a first-to-two match. Show the match winner on either outcome. Only on a caster win, prompt the table to apply five damage manually. Keep other seats out of the prompts.

## 3. Challenge another player with `/rps`

1. Register `/rps` as a local command in `shared/commands.ts`. In `client/src/table.ts`, open a cancellable picker listing other connected, seated players by name and seat number. If nobody is eligible, explain why. Selecting a player sends a private invitation through `shared/messages.ts` and `server/rooms.ts`.
2. Show only the chosen opponent “Alex challenges you to Rock-Paper-Scissors” using the challenger's actual name, with **Accept** and **Decline** buttons. Show the challenger a waiting message and a cancel button. Keep the table playable while the invitation is pending.
3. On decline, notify the challenger privately and clear the invitation. Cancellation, timeout or either player leaving also closes it for both sides. No move prompts, animation or public result should appear unless the opponent accepts.
4. On acceptance, start one decisive round using the same private picks, tie retries and doll animations as the cards. Announce the winner without changing cards, turn order or scores in the underlying game. Only voluntary challenges have the invitation step.

Give each invitation a unique ID. On the server, verify the sender and target are distinct eligible players in the same room, and accept an answer only from the original invitee. Recheck eligibility on acceptance. Reject overlapping invitations for either player and prevent challenges from interrupting a card question or another match. Consume the invitation once so a late or repeated response cannot start a second match.

## 4. Choreograph the dolls

In `client/src/figures.ts`, the hands currently swap between resting and holding meshes. Add a right hand with a poseable thumb and fingers for the sequence. Reuse the arm solver and materials. Apply the override to the local player's separate body and the visible remote figures, once per seat. Leave the card-holding hand alone.

1. **Approach, 0–350 ms.** After the reveal event, move both neutral right hands toward opposite sides of a common point above table center. Use the line between the seats to orient the pair. Keep wrists clear of the cards and leave room for contact.
2. **Reveal, 350–700 ms.** Pose both hands on the same beat. Curl a tight fist for rock, flatten all fingers for paper, or extend and spread the index and middle fingers for scissors. Hold briefly so both choices read clearly.
3. **Outcome, 700–1,300 ms.** Mirror the winning motion for either seat. On a tie, pause with matching poses, then withdraw without contact.

   | Winner | Motion |
   | --- | --- |
   | Scissors over paper | Straddle the edge of the flat hand with the two extended fingers. Snip twice while advancing along the edge as paper pulls away. |
   | Paper over rock | Sweep the open palm over the fist, curl the fingers and thumb around opposite sides, hold the grip briefly, then release. |
   | Rock over scissors | Draw back, drive the fist hard into the side of the scissors hand, pause briefly at impact, then recoil as the struck fingers fold and the wrist snaps back. |

4. **Recover, 1,300–1,650 ms.** Blend back to normal tracking. Restore mesh, reach and hit testing on completion or interruption. Use the reveal time to skip elapsed frames on late join. Always display both moves and the result in text, including when reduced motion is enabled or figures are hidden.

## 5. Verify before shipping

- Test `/rps` with no eligible opponent and with multiple opponents. Verify only the selected player can respond. Cover decline, cancellation, expiry, disconnect, simultaneous invitations and a late acceptance. Confirm an accepted challenge plays through a tie and a win without changing the game. Confirm card effects skip the invitation.
- Test all nine ordered pairs, both answer orders, repeated ties, 2–0 and 2–1 matches. Inspect both player views, a spectator view and the recording after only one answer. Test duplicate, stale and third-seat answers, reconnect and cancellation.
- Replace the coin-based assertions in `test/words-trainer-rules.test.ts`. Exercise every row above for either winner and a tie followed by a win. Check that Dan draws the first two only once and Wager preserves draw order and optional counts.
- Review all three contacts from both seats and a spectator camera, including adjacent Magic seats. Check silhouettes, hand intersections, card clearance, interruption during contact, replay, reduced motion and normal card dragging after recovery.
