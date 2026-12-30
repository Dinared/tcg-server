# Directional sprites above cards

## Feasibility and scope

The [PokeAPI sprite catalog](https://github.com/PokeAPI/sprites) documents front and back variants. Its metadata is a plausible way to check coverage. Direct requests to the Pokémon endpoints returned HTTP 403 in this environment, so coverage for all five species remains unverified. The table can support this feature without a live API dependency.

Use original test art for the prototype and project-supplied, authorized sprite pairs for the game. Keep the art source separate from the renderer. Each species has two transparent images, front and back. Animated GIFs play on their figures, three times slower than the files say; the server gets them from PokeAPI's `versions/generation-v/black-white/animated`, which has both sides of all 1025 species in one style. `client/src/gif.ts` reads them, as browsers only give out the frames of a GIF on secure pages. No new battle events or server-side camera tracking are required.

**Expected view** — Stand a sprite upright near the printed top edge of each visible Active and Benched Pokémon. Face it toward the printed top. From your seat you normally see the backs of your own team and the fronts of the opposing team. Moving around the table or entering Action Cam can reverse either view independently.

## 1. Validate coverage and identity

- Check the five species against PokeAPI metadata for nonempty `sprites.front_default` and `sprites.back_default` references. Record paired, incomplete, absent or unreachable separately. A failed request means unknown coverage. Cache the result outside the match loop. The presence of a reference does not establish permission to use the image.
- Reuse the species mapping in `plugins/pokemon/cries.ts`. Factor it into a shared Pokémon plugin helper if needed so disabling sound has no effect on identification. Test these eight printings against the five expected identities.

| Species | Number | Cute Bugs printings |
| --- | ---: | --- |
| Caterpie | 10 | RCL_001 |
| Metapod | 11 | RCL_002 |
| Butterfree | 12 | FST_003, RCL_003, DAA_001 (Butterfree V) |
| Venonat | 48 | UNB_009 |
| Venomoth | 49 | UNB_011, SIT_002 |

- Start with a small local manifest keyed by species number. Each entry specifies front and back images, a shared display height and optional alignment offsets per side. Validate both images can decode and have visible pixels. Flag cropped or mismatched views for review. Defer ambiguous forms and multi-species cards to the existing hologram.
- Resolve identity only for a visible Pokémon front. If server resolution is needed, expose an optional species number on the already authorized front, including public battle copies. Avoid attaching identity to hidden card records or sending deck lists to a third party.

## 2. Attach the sprite to the rendered card

- Add a table-owned `CardSprites` layer in `client/src/cardSprites.ts`. Use the eligibility and resource management patterns in `holograms.ts`, without requiring a hologram art crop. Include only face-up, in-play Pokémon at the top of an evolution stack. Exclude attachments, hidden cards, hands, prizes, piles, Trainers and Energy. Preserve a sprite during a visible table drag. On evolution, replace the old sprite in the same frame.
- Extract a read-only rendered pose helper from `Cards.write()` in `client/src/cards.ts`. Use it for both card drawing and sprite positioning. Include `pretend()` overrides, host offsets and authorized temporary copies. Reading only `card.now` would leave the sprite behind during an attack. Keep one instance per card ID even when transitioning between a live card and its battle copy.
- Start the foot anchor at the local centerline, 40% of card height toward the printed top, just above the surface. Transform by the displayed scale, quaternion and position. Verify the sign against a printed card. Rotate the anchor with the card while keeping the figure upright in world space. Hide it during a flip once the face is no longer visible.
- Use a bottom-centered, camera-facing plane with transparency, depth testing and crisp texture filtering. Fit the opaque artwork within 1.6 card widths and 1.1 card heights, at height 1 (downloaded sprites have 0.6). Align both views to the same baseline and apparent size so changing sides never moves the feet. Keep the plane out of picking and fade it if it obscures a pointed card.

## 3. Choose the view each frame

Each picture becomes a solid figure (`client/src/solid.ts`): its outline is blown up like a skin held at the rim, so that every limb is round, and that shape is built of equal cubes, one for each pixel and more in front and behind where it is thick. The front and back show the plain colours of the picture, without any shading, as that would draw rings over the design. The sides take their colours from a little further in than the outline, and get darker towards their middle. The figure stands upright and looks the way its player does, never turned by the camera. It also keeps that when its card lies turned, as for Asleep, Confused and Paralyzed, and then stands at the edge furthest from its player. Across the table from the reader it stands at the back of the card, near its own player, so that the paper with its HP does not cover it.

The front and the back picture have different outlines, so they are two figures in the same place, and only the one whose picture you can see is drawn. Take the camera actually drawing the table, `shot.view`, and the dot product of the direction its player looks and the direction from the anchor to the camera.

| Result | Display |
| --- | --- |
| Greater than +0.03 | Front |
| Less than −0.03 | Back |
| Between, seen from the edge or from straight above | Keep the previous side |

For a new sprite between the thresholds, use the sign, and front at zero. The swap happens where both pictures are seen from their edge. No mirrored front substitute. This decision is local to each viewer, including spectators.

## 4. Integrate with the battle work in progress

- In `client/src/table.ts`, update the layer after `playback.update(t)`, the final `shot.update(t)` and any close-up card rewrite, immediately before `room.draw`. Recompute on camera changes even if no card is moving. Request a redraw when textures become ready.
- Suppress the corresponding art hologram only once both sprite views are ready. Keep existing labels and user visibility controls. When Action Cam hides ordinary holograms, keep battle participants visible and suppress unrelated sprites that block the shot. Hide sprites during ordinary card-reading close-ups.
- Expand `Timeline.bounds` in the battle framing helper to include the sprite height and half-width at the start, approach, contact, recoil and return poses. Reserve the full envelope before entry even if a texture is still loading. Check the panel margin on narrow screens. Leave playback duration, sound timing and the camera completion gate untouched.
- Share textures across copies and preload both views together on first eligible use. Fall back to normal hologram behavior for a missing pair or load error. Never wait for art during an action. Release resources on table disposal, cancel stale loads and remove temporary sprites when playback clears. Calm mode adds no idle movement.

## 5. Delivery and acceptance

1. **Prototype** with an original asymmetric front/back test pair on two opposite cards. Orbit the camera through 360°, cross the side threshold slowly and look straight down. Verify stable feet, legibility and one swap per crossing.
2. **Battle integration** with Ram and Switch. Step through approach, impact, recoil, return and camera dismissal. Compare the projected foot to the transformed anchor each frame. Test a KO copy after the live card leaves play. Require no duplicate, one-frame lag or lingering sprite.
3. **Deck rollout** after validating the supplied pairs. Check all eight printings, evolution, repeated copies, rotated conditions, Bench targeting, spectator views and a narrow Action Cam shot. Simulate an offline server and one missing back image. The table must remain playable.
4. **Regression tests** in `test/cardSprites.test.ts` for identity, eligibility, anchor transforms, side thresholds, overhead stability, cache reuse and cleanup. Extend battle framing tests for sprite bounds. Run `npm run check`, `npm test` and `npm run build`. Confirm other plugins and tables with sprites disabled render as before.
