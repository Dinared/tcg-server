import assert from 'node:assert/strict'
import test from 'node:test'
import { MathUtils, Quaternion, Vector3 } from 'three'
import { ActionCam, HOLD_MS, TRAVEL_MS, type CardPose } from '../client/src/actionCam.ts'
import { SeatCamera } from '../client/src/camera.ts'
import { CARD_H, CARD_T, seats } from '../shared/layout.ts'
import type { ActionCue } from '../shared/messages.ts'

const UP = new Vector3(0, 1, 0), H = 900
const cue = (id = 'card'): ActionCue => ({ id, kind: 'play', name: 'Card', text: 'Some text' })
/** The id of the card being shown, read through a call so that TypeScript keeps the type. */
const shownId = (cam: ActionCam) => cam.shown?.id
const settle = (seat: SeatCamera) => { for (let i = 0; i < 400; i++) seat.update(1 / 60) }

/** A seat at rest with a card on its mat, and a shot camera of its own. */
function rig(yaw = 0) {
  const mine = seats(4)[0], seat = new SeatCamera(mine)
  const card: CardPose = { p: new Vector3(mine.x, CARD_T, mine.z), q: new Quaternion().setFromAxisAngle(UP, yaw), s: 1 }
  const cards = new Map<string, CardPose>([['card', card]])
  const cam = new ActionCam({ base: seat.cam, eligible: () => seat.ready, pose: id => cards.get(id) ?? null })
  return { seat, cards, cam, card }
}
/** Offers a card and runs it up to the moment it has been framed. */
function framed(r: ReturnType<typeof rig>, c = cue()) {
  r.cam.offer(c, 0); r.cam.update(0); r.cam.update(TRAVEL_MS)
  assert.equal(r.cam.phase, 'holding')
}
/** The card must sit in the right part of the window, with its middle at 70% across and the middle up. */
function assertFramed(r: ReturnType<typeof rig>, aspect: number, note: string) {
  const W = Math.round(H * aspect), box = r.cam.box(W, H)
  assert.ok(box, `${note}: the card is on screen`)
  assert.ok(box.left >= W * 0.5 - 1e-6 && box.right <= W * 0.95 + 1e-6, `${note}: across ${box.left} to ${box.right} of ${W}`)
  assert.ok(box.top >= H * 0.08 - 1e-6 && box.bottom <= H * 0.92 + 1e-6, `${note}: up ${box.top} to ${box.bottom} of ${H}`)
  const middle = r.card.p.clone().project(r.cam.view)
  assert.ok(Math.abs((middle.x + 1) / 2 - 0.7) < 0.001, `${note}: middle at ${(middle.x + 1) / 2} of the width`)
  assert.ok(Math.abs((middle.y + 1) / 2 - 0.5) < 0.001, `${note}: middle at ${(middle.y + 1) / 2} of the height`)
}

test('a shot goes in from extreme angles and frames the card at the right of the window', () => {
  for (const [dx, dy] of [[900, 600], [-900, -600], [900, -600]]) {
    const r = rig(); r.seat.look(dx, dy); settle(r.seat); assert.equal(r.seat.ready, true)
    r.cam.offer(cue(), 0); r.cam.update(0)
    assert.notEqual(r.cam.view, r.seat.cam, 'the shot has taken over')
    r.cam.update(TRAVEL_MS / 2); assert.ok(r.cam.view.position.distanceTo(r.seat.cam.position) > 0.01, 'the travel has begun')
    r.cam.update(TRAVEL_MS); assert.equal(r.cam.phase, 'holding')
    let t = TRAVEL_MS
    for (const aspect of [16 / 9, 4 / 3, 9 / 16]) { r.seat.cam.aspect = aspect; r.seat.cam.updateProjectionMatrix(); r.cam.update(t += 10); assertFramed(r, aspect, `${dx} ${dy} at ${aspect}`) }
  }
})

test('the hold lasts exactly four seconds, not counting the travel', () => {
  const r = rig(), start = r.seat.cam.position.clone()
  r.cam.offer(cue(), 1000)
  assert.equal(r.cam.update(1000), true); assert.equal(r.cam.phase, 'entering'); assert.equal(r.cam.shown, null)
  assert.equal(r.cam.update(1000 + TRAVEL_MS - 1), true); assert.equal(r.cam.phase, 'entering')
  assert.equal(r.cam.update(1000 + TRAVEL_MS), true); assert.equal(r.cam.phase, 'holding'); assert.equal(shownId(r.cam), 'card')
  assert.equal(r.cam.update(1000 + TRAVEL_MS + HOLD_MS - 1), true); assert.equal(shownId(r.cam), 'card', 'still shown just before the end')
  assert.equal(r.cam.update(1000 + TRAVEL_MS + HOLD_MS), true); assert.equal(r.cam.shown, null, 'hidden at the end of the hold')
  assert.equal(r.cam.phase, 'returning')
  assert.equal(r.cam.update(1000 + TRAVEL_MS + HOLD_MS + TRAVEL_MS), false); assert.equal(r.cam.view, r.seat.cam)
  assert.deepEqual(r.seat.cam.position, start)
})

test('the return is exact: the seat camera is back where it was, and it was never changed', () => {
  const r = rig(); r.seat.look(-400, 200); settle(r.seat)
  const at = r.seat.cam.position.clone(), turn = r.seat.cam.quaternion.clone()
  framed(r); r.cam.update(TRAVEL_MS + HOLD_MS)
  assert.equal(r.cam.phase, 'returning'); assert.equal(r.cam.view, r.cam.cam)
  r.cam.update(TRAVEL_MS + HOLD_MS + TRAVEL_MS / 2)
  assert.equal(r.cam.update(TRAVEL_MS + HOLD_MS + TRAVEL_MS), false)
  assert.equal(r.cam.view, r.seat.cam); assert.equal(r.cam.active, false)
  assert.deepEqual(r.seat.cam.position.toArray(), at.toArray()); assert.deepEqual(r.seat.cam.quaternion.toArray(), turn.toArray())
})

for (const [name, at] of [['entering', 100], ['holding', 900], ['returning', HOLD_MS + TRAVEL_MS + 50]] as const) test(`dismissing while ${name} puts the seat back at once`, () => {
  const r = rig(); r.cam.offer(cue(), 0); r.cam.update(0); r.cam.update(at)
  assert.equal(r.cam.phase, name)
  assert.equal(r.cam.dismiss(), true); assert.equal(r.cam.phase, 'idle'); assert.equal(r.cam.view, r.seat.cam); assert.equal(r.cam.shown, null)
  assert.equal(r.cam.dismiss(), false); assert.equal(r.cam.update(at + 1), false)
})

test('losing eligibility mid-shot dismisses at once', () => {
  const r = rig(); framed(r)
  r.seat.zoom(-100)
  assert.equal(r.cam.update(1500), false); assert.equal(r.cam.view, r.seat.cam); assert.equal(r.cam.shown, null)
})

test('an offer that cannot be shown is forgotten and never shown later', () => {
  const r = rig(); r.seat.zoom(-100)
  r.cam.offer(cue(), 0); assert.equal(r.cam.update(0), false)
  settle(r.seat); assert.equal(r.cam.update(10), false); assert.equal(r.cam.shown, null)
  r.cam.offer(cue('nowhere'), 20); assert.equal(r.cam.update(20), false)
  assert.equal(r.cam.update(TRAVEL_MS + 40), false); assert.equal(r.cam.phase, 'idle')
})

test('a card that leaves the table ends the shot from where the camera is', () => {
  const r = rig(); framed(r)
  r.cards.delete('card')
  assert.equal(r.cam.update(1000), true); assert.equal(r.cam.phase, 'returning'); assert.equal(r.cam.shown, null)
  assert.equal(r.cam.update(1000 + TRAVEL_MS), false); assert.equal(r.cam.view, r.seat.cam)
})

test('a card that leaves the table while another waits goes to that card', () => {
  const r = rig(); framed(r)
  r.cards.set('next', { ...r.card, p: r.card.p.clone().add(new Vector3(0.5, 0, 0)) })
  r.cam.offer(cue('next'), 1000)
  r.cards.delete('card')
  assert.equal(r.cam.update(1000), true); assert.equal(r.cam.phase, 'entering')
  assert.equal(r.cam.update(1000 + TRAVEL_MS), true); assert.equal(shownId(r.cam), 'next')
})

test('resizing the window refits the card, while it is shown', () => {
  const r = rig(); framed(r)
  let t = TRAVEL_MS
  for (const aspect of [16 / 9, 4 / 3, 9 / 16, 16 / 9]) { r.seat.cam.aspect = aspect; r.seat.cam.updateProjectionMatrix(); r.cam.update(t += 100); assertFramed(r, aspect, `aspect ${aspect}`) }
})

for (const yaw of [0, Math.PI, Math.PI / 2, -Math.PI / 2]) test(`the printed top of a card turned ${MathUtils.radToDeg(yaw).toFixed(0)} degrees points up on the screen`, () => {
  const r = rig(yaw); framed(r)
  const top = new Vector3(0, 0, -CARD_H / 2).applyQuaternion(r.card.q).add(r.card.p).project(r.cam.view)
  const bottom = new Vector3(0, 0, CARD_H / 2).applyQuaternion(r.card.q).add(r.card.p).project(r.cam.view)
  const dx = (top.x - bottom.x) * H, dy = (top.y - bottom.y) * H
  assert.ok(dy > 0, `the top edge is above the bottom edge by ${dy} px`)
  assert.ok(Math.abs(dx) < 0.25 * dy, `the top edge leans ${dx} px sideways over ${dy} px`)
})

test('the shot follows a card that is still settling, and is still when the card rests', () => {
  const r = rig(); framed(r)
  r.card.p.x += 0.2; r.cam.update(1500)
  const middle = r.card.p.clone().project(r.cam.view)
  assert.ok(Math.abs((middle.x + 1) / 2 - 0.7) < 0.001, 'the card stays framed as it moves')
  r.cam.update(2000); const at = r.cam.view.position.clone()
  r.cam.update(3000); assert.deepEqual(r.cam.view.position, at, 'a resting card holds the camera still')
})

test('rapid offers keep only the latest', () => {
  const r = rig(); const a = cue('card'), b = cue('b'), c = cue('c'), d = cue('d')
  r.cards.set('b', r.card); r.cards.set('c', r.card); r.cards.set('d', r.card)
  r.cam.offer(a, 0); r.cam.update(0); r.cam.update(100)
  r.cam.offer(b, 100); r.cam.offer(c, 150); r.cam.offer(d, 200)
  r.cam.update(TRAVEL_MS); assert.equal(shownId(r.cam), 'card')
  r.cam.update(TRAVEL_MS + HOLD_MS - 1); assert.equal(shownId(r.cam), 'card')
  r.cam.update(TRAVEL_MS + HOLD_MS); assert.equal(r.cam.phase, 'entering'); assert.equal(r.cam.shown, null)
  r.cam.update(TRAVEL_MS + HOLD_MS + TRAVEL_MS); assert.equal(shownId(r.cam), 'd')
})

test('a waiting card goes straight to the next shot, without returning first', () => {
  const r = rig(); r.cards.set('next', r.card)
  framed(r)
  r.cam.offer(cue('next'), 1000); r.cam.update(1000)
  r.cam.update(TRAVEL_MS + HOLD_MS); assert.equal(r.cam.phase, 'entering'); assert.notEqual(r.cam.view, r.seat.cam)
  r.cam.update(2 * TRAVEL_MS + HOLD_MS); assert.equal(shownId(r.cam), 'next')
})

test('the same cue offered again is ignored, so it is not shown twice', () => {
  const r = rig(), a = cue(); framed(r, a)
  r.cam.offer(a, 1000)
  r.cam.update(TRAVEL_MS + HOLD_MS); assert.equal(r.cam.phase, 'returning')
})

test('a card offered while returning starts at once from where the camera is', () => {
  const r = rig(); framed(r); r.cam.update(TRAVEL_MS + HOLD_MS)
  r.cards.set('next', r.card)
  r.cam.offer(cue('next'), TRAVEL_MS + HOLD_MS + 50)
  r.cam.update(TRAVEL_MS + HOLD_MS + 50); assert.equal(r.cam.phase, 'entering')
  r.cam.update(2 * TRAVEL_MS + HOLD_MS + 50); assert.equal(shownId(r.cam), 'next')
})

test('a long pause does not stretch the hold', () => {
  const r = rig(); framed(r)
  assert.equal(r.cam.update(20000), false); assert.equal(r.cam.active, false); assert.equal(r.cam.shown, null)
})

test('nothing is framed without a shot', () => {
  const r = rig()
  assert.equal(r.cam.box(1600, H), null); assert.equal(r.cam.shown, null); assert.equal(r.cam.view, r.seat.cam)
})
