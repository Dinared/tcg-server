import { Plane, Raycaster, Vector2, Vector3 } from 'three'
import { CARD_H, CARD_W, toTable, type Seat } from '../../shared/layout.ts'
import type { Card, CardTable } from './cards.ts'
import type { SeatCamera } from './camera.ts'
import type { RemoteGame } from './game.ts'
import type { Figures } from './figures.ts'
import { closeMenu, hideBox, openMenu, selectionBox, showPreview, type MenuItem } from './ui.ts'
import type { DieKind } from '../../shared/types.ts'
import { HAND, TABLE } from '../../shared/zones.ts'

export interface Context {
  canvas: HTMLCanvasElement; camera: SeatCamera; cards: CardTable; game: RemoteGame; figures: Figures; seats: Seat[]
  roll(dice: DieKind[]): void
  /** Opens a pile to look through it. */
  browse(seat: number, zone: string): void
  /** Puts cards on free places of your mat. */
  put(ids: string[], up: boolean): void
  redraw(): void
}
const FLOAT = 0.4

export function connect({ canvas, camera, cards, game, figures, seats, roll, redraw, browse, put }: Context) {
  const ray = new Raycaster(), mouse = new Vector2(), at = { x: 0, y: 0 }, me = game.me, seat = seats[Math.max(0, me)], discard = game.room.discard, piles = game.room.zones.filter(z => z.key !== HAND)
  let press: { button: number; x: number; y: number; card: Card | null; moved: boolean } | null = null
  let drag: { ids: string[]; offsets: Vector3[] } | null = null
  let boxing = false, hoverTimer = 0, handOpen = false

  const aim = (x: number, y: number) => { at.x = x; at.y = y; ray.setFromCamera(mouse.set(x / innerWidth * 2 - 1, 1 - y / innerHeight * 2), camera.cam); handOpen = press?.button !== 2 && cards.overHand(mouse.x, mouse.y, handOpen) }
  const ground = (h: number) => ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -h), new Vector3())
  const mine = (c: Card) => c.view.owner === me
  const inHand = (c: Card) => mine(c) && c.view.zone === HAND
  const pick = () => cards.pick(ray.ray, c => cards.dragged.has(c.view.id))
  /** The player whose figure is under the mouse, unless a card is in front of it. */
  const behind = (c: Card | null) => {
    const hit = ray.intersectObjects(figures.roots, true)[0]
    return hit && (!c || hit.distance < c.now.p.distanceTo(ray.ray.origin)) ? { seat: hit.object.userData.seat as number } : null
  }
  const pileAt = (p: Vector3 | null) => {
    if (p) for (const { key: z, ...c } of piles) { const q = toTable(seat, c.x, c.z); if (Math.abs(p.x - q.x) < CARD_W * 0.7 && Math.abs(p.z - q.z) < CARD_H * 0.6) return z }
    return null
  }
  /** What a command applies to: the selection when the card is part of it, else the card. */
  const targets = (c: Card | null) => (c && !cards.selected.has(c.view.id) ? [c.view.id] : [...cards.selected])
  const underMouse = () => { const c = pick(); return c && mine(c) && c.view.zone === TABLE ? c : null }

  function hover(c: Card | null) {
    const id = c && inHand(c) ? c.view.id : null
    if (id !== cards.hovered) { const old = cards.hovered; cards.hovered = id; cards.nudge(old); cards.nudge(id) }
    clearTimeout(hoverTimer)
    const f = c?.view.front ?? null
    if (f) hoverTimer = window.setTimeout(() => { if (!press) showPreview(f, at.x) }, 220); else showPreview(null)
  }

  function beginDrag(c: Card) {
    const v = c.view
    let ids = v.zone === TABLE && cards.selected.has(v.id) ? [...cards.selected] : [v.id]
    if (v.zone !== TABLE && v.zone !== HAND) ids = [game.top(v.zone) ?? v.id]
    if (!cards.selected.has(ids[0])) cards.selected.clear()
    // Keep their stacking order, and their distances to the card being held.
    const all = [...cards.cards.values()].filter(q => ids.includes(q.view.id)); if (!all.length) return
    all.sort((a, b) => a.view.index - b.view.index)
    const lead = cards.cards.get(v.zone === TABLE ? v.id : ids[0])!; cards.holding = true
    drag = { ids: all.map(q => q.view.id), offsets: all.map((q, i) => (v.zone === TABLE ? new Vector3(q.now.p.x - lead.now.p.x, i * 0.008, q.now.p.z - lead.now.p.z) : new Vector3())) }
    hover(null); showPreview(null); moveDrag()
  }
  function moveDrag() {
    const p = ground(FLOAT); if (!p || !drag) return
    // Far away the plane runs off to the horizon; keep cards near the table.
    p.x = Math.max(-19, Math.min(19, p.x)); p.z = Math.max(-5.5, Math.min(5.5, p.z))
    cards.dragged = new Map(drag.ids.map((id, i) => [id, p.clone().add(drag!.offsets[i])]))
  }
  /** Lets go of the cards. They float until the server has answered; if nothing changes they go back by themselves. */
  function release() {
    drag = null; cards.holding = false
    const held = cards.dragged
    setTimeout(() => { if (cards.dragged === held && !cards.holding && held.size) { cards.dragged = new Map(); for (const id of held.keys()) cards.nudge(id, 0.25); redraw() } }, 600)
  }
  function drop() {
    const { offsets } = drag!, ids = drag!.ids.filter(id => cards.cards.has(id)), from = cards.cards.get(ids[0])?.view, p = ground(0)
    release(); if (!from) return
    if (handOpen) {
      const row = [...cards.cards.values()].filter(c => inHand(c) && !ids.includes(c.view.id)).sort((a, b) => a.view.index - b.view.index)
      const i = row.findIndex(c => c.now.p.clone().project(camera.cam).x > mouse.x)
      return game.toPile(ids, HAND, i < 0 ? 'top' : i)
    }
    const pile = pileAt(p)
    if (pile) return game.toPile(ids, pile)
    // Cards nobody can see yet arrive face down.
    if (p) game.place(ids.map((id, i) => ({ id, x: p.x + offsets[i].x, z: p.z + offsets[i].z })), from.zone === TABLE ? undefined : from.faceUp)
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
      for (const c of cards.cards.values()) if (mine(c) && c.view.zone === TABLE) {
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
  canvas.addEventListener('pointercancel', () => { press = null; boxing = false; hideBox(); if (drag) release(); redraw() })
  canvas.addEventListener('pointerleave', () => { if (!press) { handOpen = false; hover(null); redraw() } })
  canvas.addEventListener('dblclick', () => {
    const c = pick(); if (!c) return
    if (c.view.zone !== TABLE && c.view.zone !== HAND && (!mine(c) || c.view.zone !== game.room.deck)) return browse(c.view.owner, c.view.zone)
    if (!mine(c)) return
    if (c.view.zone === TABLE) game.turn(targets(c), 'next'); else if (c.view.zone === game.room.deck) game.draw()
  })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    camera.zoom(e.deltaY * (e.deltaMode === 1 ? 33 : 1)); redraw()
  }, { passive: false })

  function click(c: Card | null, add: boolean) {
    const face = behind(c)
    if (face) { cards.selected.clear(); return camera.visit(seats[face.seat]) }
    if (!add) cards.selected.clear()
    if (c && mine(c) && c.view.zone === TABLE) { if (add && cards.selected.has(c.view.id)) cards.selected.delete(c.view.id); else cards.selected.add(c.view.id) }
  }

  function menuFor(c: Card | null) {
    const show = (title: string, items: MenuItem[]) => openMenu(at.x, at.y, title, items)
    const face = behind(c), other = face ? face.seat : c && !mine(c) ? c.view.owner : null
    if (other !== null) {
      const p = game.player(other), z = c && !face && c.view.zone !== TABLE && c.view.zone !== HAND ? c.view.zone : null
      return show(p?.name ?? 'Player', [
        ['Look at their mat', () => camera.visit(seats[other])],
        ...(z && game.open(other, z) ? [[`Look through ${game.zone(z)!.label}`, () => browse(other, z)] as MenuItem] : []),
        ...(p && !p.online && game.host === me ? [['Remove from the table', () => game.send({ do: 'remove', seat: other })] as MenuItem] : []),
      ])
    }
    if (me < 0) return
    if (!c) return show('Table', [
      ['Draw a card', () => game.draw(), 'D'], ['Draw 7', () => game.draw(7)], ['Untap everything', () => game.untapAll(), 'U'],
      ['Roll a die', () => roll(['d6']), '6'], ['Roll a D20', () => roll(['d20']), '2'], ['Flip a coin', () => roll(['coin']), 'C'], ['Back to my mat', () => camera.reset(), 'Home'],
    ])
    const zone = c.view.zone
    const to = (ids: () => string[], start: string, keys = true): MenuItem[] => game.room.zones.filter(z => z.key !== zone).flatMap((z): MenuItem[] => {
      const go = (at: 'top' | 'bottom') => () => game.toPile(ids(), z.key, at), key = !keys ? undefined : z.key === discard ? 'X' : z.key === HAND ? 'H' : undefined
      if (z.key === game.room.deck) return [[`${start} the top of ${z.label}`, go('top')], [`${start} the bottom of ${z.label}`, go('bottom')]]
      return [[`${start} ${z.key === HAND ? 'hand' : z.label}`, go('top'), key]]
    })
    if (zone !== TABLE && zone !== HAND) {
      const n = game.count(me, zone), top = () => [game.top(zone)!], deck = zone === game.room.deck
      return show(`${game.zone(zone)!.label}, ${n} ${n === 1 ? 'card' : 'cards'}`, [
        ...(deck ? [['Draw a card', () => game.draw(), 'D'], ['Draw 7', () => game.draw(7)]] as MenuItem[] : []),
        ['Shuffle', () => game.shuffle(zone), ...(deck ? ['S'] : [])] as MenuItem, ['Look through', () => browse(me, zone)],
        ['Top card to the table', () => put(top(), true)], ['… face down', () => put(top(), false)],
        ...to(top, 'Top card to', false),
      ])
    }
    const ids = targets(c)
    if (zone === HAND) return show(c.view.front?.name ?? 'Card', [['Play', () => put([c.view.id], true)], ['Play face down', () => put([c.view.id], false)], ...to(() => [c.view.id], 'To', false), ['Shuffle my hand', () => game.shuffle(HAND)]])
    const step = game.room.step, what = step > 1 ? `${step} damage` : 'a counter'
    show(ids.length > 1 ? `${ids.length} cards` : c.view.front?.name ?? 'Face-down card', [
      ['Turn over', () => game.flip(ids), 'F'], ...(!c.view.front && game.room.peek ? [['Look at it (others are told)', () => game.peek(c.view.id)] as MenuItem] : []),
      ['Tap / untap', () => game.turn(ids, 'next'), 'T'], ['Upside down', () => game.turn(ids, 2)],
      [`Add ${what}`, () => game.damage(ids, 1), '+'], [`Remove ${what}`, () => game.damage(ids, -1), '-'], ...to(() => ids, 'To'),
    ])
  }

  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches('select, input, textarea') || document.querySelector('dialog[open]')) return
    const ids = targets(underMouse()), on = (f: (i: string[]) => void) => { if (ids.length) f(ids) }
    const keys: Record<string, () => void> = {
      d: () => game.draw(), s: () => game.shuffle(), u: () => game.untapAll(), 6: () => roll(['d6']), 2: () => roll(['d20']), c: () => roll(['coin']),
      home: () => camera.reset(), escape: () => { cards.selected.clear(); closeMenu(); showPreview(null) },
      f: () => on(i => game.flip(i)), t: () => on(i => game.turn(i, 'next')), x: () => on(i => { if (discard) game.toPile(i, discard) }), h: () => on(i => game.toPile(i, HAND)),
      '+': () => on(i => game.damage(i, 1)), '=': () => on(i => game.damage(i, 1)), '-': () => on(i => game.damage(i, -1)),
    }
    if (drag || e.repeat) return
    const key = e.key.toLowerCase(), run = Object.hasOwn(keys, key) && (me >= 0 || key === 'home' || key === 'escape') ? keys[key] : null; if (run) { run(); redraw() }
  })

  return {
    /** Your hand rises when you point at it and tucks away when you look up at the others. */
    raiseGoal: () => (handOpen ? 1 : 0.5 * Math.max(0, Math.min(1, (-0.12 - camera.pitch) / 0.2))),
    follow: () => { aim(at.x, at.y); if (drag) moveDrag() },
  }
}
