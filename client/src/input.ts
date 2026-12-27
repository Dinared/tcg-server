import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import { CARD_H, CARD_W, HOME, PILES, toSeat, toTable } from '../../shared/layout.ts'
import type { Card, CardTable } from './cards.ts'
import type { SeatCamera } from './camera.ts'
import type { LocalGame } from './game.ts'
import type { Figures } from './figures.ts'
import { closeMenu, hideBox, openMenu, selectionBox, showPreview, type MenuItem } from './ui.ts'
import type { DieKind, Gaze } from '../../shared/types.ts'

export interface Context {
  canvas: HTMLCanvasElement; camera: SeatCamera; cards: CardTable; game: LocalGame; figures: Figures
  /** Players whose figure copies your camera, to test how you look to others. */
  copying: Set<number>
  roll(dice: DieKind[], seat?: number): void
  redraw(): void
}
const FLOAT = 0.4

export function connect({ canvas, camera, cards, game, figures, copying, roll, redraw }: Context) {
  const ray = new Raycaster(), mouse = new Vector2(), at = { x: 0, y: 0 }, me = game.me, seat = game.seats[me]
  let press: { button: number; x: number; y: number; card: Card | null; moved: boolean } | null = null
  let drag: { ids: string[]; offsets: Vector3[] } | null = null
  let boxing = false, hoverTimer = 0, handOpen = false

  const aim = (x: number, y: number) => { at.x = x; at.y = y; ray.setFromCamera(mouse.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera.cam); handOpen = press?.button !== 2 && cards.overHand(mouse.x, mouse.y, handOpen) }
  const ground = (h: number) => ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -h), new Vector3())
  const mine = (c: Card) => c.view.owner === me
  const inHand = (c: Card) => mine(c) && c.view.zone === 'hand'
  const pick = () => cards.pick(ray.ray, c => cards.dragged.has(c.view.id))
  /** The player whose figure is under the mouse, unless a card is in front of it. */
  const behind = (c: Card | null) => {
    const hit = ray.intersectObjects(figures.roots, true)[0]
    return hit && (!c || hit.distance < c.now.p.distanceTo(ray.ray.origin)) ? { seat: hit.object.userData.seat as number } : null
  }
  let visit = 0
  /** Test: a nosy player leans over, looks at your cards one by one, then at you, and snaps back. */
  async function snoop(who: number) {
    const turn = ++visit, wait = (ms: number) => new Promise(r => setTimeout(r, ms))
    const go = async (g: Gaze | null, ms: number) => { if (turn !== visit) return; figures.look(who, g); redraw(); await wait(ms) }
    copying.delete(who)
    const seen = [...cards.cards.values()].map(c => c.view).filter(c => c.owner === me && c.zone === 'table' && c.faceUp).sort((a, b) => a.z - b.z || a.x - b.x).slice(0, 5)
    for (const [i, c] of seen.entries()) await go(over(who, c.x, c.z), i ? 1000 : 1700)
    const last = seen.at(-1)
    if (last) {
      const g = over(who, last.x, last.z), c = camera.cam.position, p = toSeat(game.seats[who], c.x, c.z), dx = p.x - g.eye[0], dz = p.z - g.eye[2]
      await go({ eye: g.eye, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(c.y - g.eye[1], Math.hypot(dx, dz)) }, 1500)
    }
    await go(null, 0)
  }
  /** Someone's view from close above a spot on the table. */
  const over = (who: number, x: number, z: number): Gaze => { const p = toSeat(game.seats[who], x, z); return { eye: [p.x, 1.05, p.z + 0.7], yaw: 0, pitch: -0.95 } }
  const pileAt = (p: Vector3 | null) => {
    if (p) for (const z of ['deck', 'discard'] as const) { const q = toTable(seat, PILES[z].x, PILES[z].z); if (Math.abs(p.x - q.x) < CARD_W * 0.7 && Math.abs(p.z - q.z) < CARD_H * 0.6) return z }
    return null
  }
  /** What a command applies to: the selection when the card is part of it, else the card. */
  const targets = (c: Card | null) => (c && !cards.selected.has(c.view.id) ? [c.view.id] : [...cards.selected])
  const underMouse = () => { const c = pick(); return c && mine(c) && c.view.zone === 'table' ? c : null }

  function hover(c: Card | null) {
    const id = c && inHand(c) ? c.view.id : null
    if (id !== cards.hovered) { const old = cards.hovered; cards.hovered = id; cards.nudge(old); cards.nudge(id) }
    clearTimeout(hoverTimer)
    const f = c?.view.front ?? null
    if (f) hoverTimer = window.setTimeout(() => { if (!press) showPreview(f, at.x) }, 220); else showPreview(null)
  }

  function beginDrag(c: Card) {
    const v = c.view
    let ids = v.zone === 'table' && cards.selected.has(v.id) ? [...cards.selected] : [v.id]
    if (v.zone === 'deck' || v.zone === 'discard') ids = [game.top(me, v.zone)!]
    if (!cards.selected.has(ids[0])) cards.selected.clear()
    // Keep their stacking order, and their distances to the card being held.
    const all = [...cards.cards.values()].filter(q => ids.includes(q.view.id)).sort((a, b) => a.view.index - b.view.index)
    const lead = cards.cards.get(v.zone === 'table' ? v.id : ids[0])!
    drag = { ids: all.map(q => q.view.id), offsets: all.map((q, i) => (v.zone === 'table' ? new Vector3(q.now.p.x - lead.now.p.x, i * 0.008, q.now.p.z - lead.now.p.z) : new Vector3())) }
    hover(null); showPreview(null); moveDrag()
  }
  function moveDrag() {
    const p = ground(FLOAT); if (!p || !drag) return
    // Far away the plane runs off to the horizon; keep cards near the table.
    p.x = Math.max(-19, Math.min(19, p.x)); p.z = Math.max(-5.5, Math.min(5.5, p.z))
    cards.dragged = new Map(drag.ids.map((id, i) => [id, p.clone().add(drag!.offsets[i])]))
  }
  function drop() {
    const { ids, offsets } = drag!, from = cards.cards.get(ids[0])!.view.zone, p = ground(0)
    drag = null
    if (handOpen) {
      const row = [...cards.cards.values()].filter(c => inHand(c) && !ids.includes(c.view.id)).sort((a, b) => a.view.index - b.view.index)
      const i = row.findIndex(c => c.now.p.clone().project(camera.cam).x > mouse.x)
      return game.toPile(ids, 'hand', i < 0 ? 'top' : i)
    }
    const pile = pileAt(p)
    if (pile) return game.toPile(ids, pile)
    if (p) game.place(ids.map((id, i) => ({ id, x: p.x + offsets[i].x, z: p.z + offsets[i].z })), from === 'table' ? undefined : from !== 'deck')
  }

  canvas.addEventListener('contextmenu', e => e.preventDefault())
  canvas.addEventListener('pointerdown', e => {
    if (press) return
    canvas.setPointerCapture(e.pointerId); aim(e.clientX, e.clientY)
    press = { button: e.button, x: e.clientX, y: e.clientY, card: pick(), moved: false }
    showPreview(null)
  })
  canvas.addEventListener('pointermove', e => {
    aim(e.clientX, e.clientY); redraw()
    if (!press) return hover(pick())
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return
    const first = !press.moved; press.moved = true
    if (press.button === 2) return camera.look(e.movementX, e.movementY)
    if (press.button !== 0) return
    if (first) { if (press.card && mine(press.card)) beginDrag(press.card); else boxing = true }
    if (drag) moveDrag()
    if (boxing) {
      selectionBox(press.x, press.y, e.clientX, e.clientY); cards.selected.clear()
      const [x0, x1] = [press.x, e.clientX].sort((a, b) => a - b), [y0, y1] = [press.y, e.clientY].sort((a, b) => a - b), q = new Vector3()
      for (const c of cards.cards.values()) if (mine(c) && c.view.zone === 'table') {
        q.copy(c.now.p).project(camera.cam); const x = (q.x + 1) / 2 * innerWidth, y = (1 - q.y) / 2 * innerHeight
        if (q.z < 1 && x > x0 && x < x1 && y > y0 && y < y1) cards.selected.add(c.view.id)
      }
    }
  })
  canvas.addEventListener('pointerup', e => {
    if (!press || e.button !== press.button) return
    aim(e.clientX, e.clientY)
    const p = press; press = null
    if (drag) drop()
    else if (boxing) { boxing = false; hideBox() }
    else if (!p.moved && p.button === 2) menuFor(p.card)
    else if (!p.moved && p.button === 0) click(p.card, e.shiftKey || e.ctrlKey)
    redraw()
  })
  canvas.addEventListener('pointercancel', () => { press = null; boxing = false; hideBox(); if (drag) { drag = null; const ids = [...cards.dragged.keys()]; cards.dragged.clear(); ids.forEach(i => cards.nudge(i, 0.25)) } redraw() })
  canvas.addEventListener('pointerleave', () => { if (!press) { handOpen = false; hover(null); redraw() } })
  canvas.addEventListener('dblclick', () => {
    const c = pick(); if (!c || !mine(c)) return
    if (c.view.zone === 'table') game.turn(targets(c), 'next'); else if (c.view.zone === 'deck') game.draw(me)
  })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    camera.zoom(e.deltaY * (e.deltaMode === 1 ? 33 : 1)); redraw()
  }, { passive: false })

  function click(c: Card | null, add: boolean) {
    const face = behind(c)
    if (face) { cards.selected.clear(); return camera.visit(game.seats[face.seat]) }
    if (!add) cards.selected.clear()
    if (c && mine(c) && c.view.zone === 'table') { if (add && cards.selected.has(c.view.id)) cards.selected.delete(c.view.id); else cards.selected.add(c.view.id) }
  }

  function menuFor(c: Card | null) {
    const show = (title: string, items: MenuItem[]) => openMenu(at.x, at.y, title, items)
    const face = behind(c), other = face ? face.seat : c && !mine(c) ? c.view.owner : null
    if (other !== null) return show(`Player ${other + 1} (test buttons)`, [
      ['Look at their mat', () => camera.visit(game.seats[other])], ['Make them draw', () => game.draw(other)],
      ['Snoop at my cards', () => void snoop(other), 'N'],
      ['Inspect my active card', () => { visit++; copying.delete(other); const p = toTable(seat, 0.2, -0.9); figures.look(other, over(other, p.x, p.z)) }],
      ['Look at me', () => { visit++; copying.delete(other); const s = game.seats[other], p = toSeat(s, camera.cam.position.x, camera.cam.position.z); figures.look(other, { eye: [0, HOME.y, HOME.back], yaw: Math.atan2(-p.x, HOME.back - p.z), pitch: 0 }) }],
      ['Sit back', () => { visit++; copying.delete(other); figures.look(other, null) }],
      [copying.has(other) ? 'Stop copying me' : 'Copy how I look around', () => { visit++; if (!copying.delete(other)) copying.add(other) }],
      ['Make them play a card', () => game.playFor(other, true)], ['… face down', () => game.playFor(other, false)],
      ['Turn their cards face up', () => game.flipFor(other)], ['Make them shuffle', () => game.shuffle(other)], ['Make them roll a die', () => roll(['d6'], other)],
    ])
    if (!c) return show('Table', [
      ['Draw a card', () => game.draw(me), 'D'], ['Draw 7', () => game.draw(me, 7)], ['Untap everything', () => game.untapAll(me), 'U'],
      ['Roll a die', () => roll(['d6']), '6'], ['Roll a D20', () => roll(['d20']), '2'], ['Flip a coin', () => roll(['coin']), 'C'], ['Back to my mat', () => camera.reset(), 'Home'],
    ])
    if (c.view.zone === 'deck') return show(`Your deck, ${game.count(me, 'deck')} cards`, [
      ['Draw a card', () => game.draw(me), 'D'], ['Draw 7', () => game.draw(me, 7)], ['Shuffle', () => game.shuffle(me), 'S'],
    ])
    if (c.view.zone === 'discard') return show(`Discard pile, ${game.count(me, 'discard')} cards`, [['Take the top card', () => game.toPile([game.top(me, 'discard')!], 'hand')]])
    const ids = targets(c), pile: MenuItem[] = [
      ['To discard pile', () => game.toPile(ids, 'discard'), 'X'], ['To top of deck', () => game.toPile(ids, 'deck')], ['To bottom of deck', () => game.toPile(ids, 'deck', 'bottom')],
    ]
    if (c.view.zone === 'hand') return show(c.view.front!.name, [
      ['Play', () => game.place([{ id: c.view.id, ...toTable(seat, 0.2, -0.2) }], true)], ['Play face down', () => game.place([{ id: c.view.id, ...toTable(seat, 0.2, -0.2) }], false)],
      ...pile.map((m): MenuItem => [m[0], () => game.toPile([c.view.id], m[0].includes('discard') ? 'discard' : 'deck', m[0].includes('bottom') ? 'bottom' : 'top')]),
    ])
    const hidden = game.peek(c.view.id)
    show(ids.length > 1 ? `${ids.length} cards` : c.view.front?.name ?? 'Face-down card', [
      ['Turn over', () => game.flip(ids), 'F'], ...(!c.view.front && hidden ? [['Look at it', () => showPreview(hidden, at.x)] as MenuItem] : []),
      ['Tap / untap', () => game.turn(ids, 'next'), 'T'], ['Upside down', () => game.turn(ids, 2)],
      ['Add 10 damage', () => game.damage(ids, 1), '+'], ['Remove 10 damage', () => game.damage(ids, -1), '-'],
      ['To hand', () => game.toPile(ids, 'hand'), 'H'], ...pile,
    ])
  }

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches('select, input')) return
    const ids = targets(underMouse()), on = (f: (i: string[]) => void) => { if (ids.length) f(ids) }
    const keys: Record<string, () => void> = {
      d: () => game.draw(me), s: () => game.shuffle(me), u: () => game.untapAll(me), n: () => void snoop(1), 6: () => roll(['d6']), 2: () => roll(['d20']), c: () => roll(['coin']),
      home: () => camera.reset(), escape: () => { cards.selected.clear(); closeMenu(); showPreview(null) },
      f: () => on(i => game.flip(i)), t: () => on(i => game.turn(i, 'next')), x: () => on(i => game.toPile(i, 'discard')), h: () => on(i => game.toPile(i, 'hand')),
      '+': () => on(i => game.damage(i, 1)), '=': () => on(i => game.damage(i, 1)), '-': () => on(i => game.damage(i, -1)),
    }
    if (drag || e.repeat) return
    const run = keys[e.key.toLowerCase()]; if (run) { run(); redraw() }
  })

  return {
    snoop,
    /** Your hand rises when you point at it and tucks away when you look up at the others. */
    raiseGoal: () => (handOpen ? 1 : 0.5 * Math.max(0, Math.min(1, (-0.12 - camera.pitch) / 0.2))),
    follow: () => { aim(at.x, at.y); if (drag) moveDrag() },
  }
}
