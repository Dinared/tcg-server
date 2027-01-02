import { cardAction, COLORS, counterName, parseScripts } from '../../shared/commands.ts'
import { allOnTable, CARD_H, CARD_W, tableTop, toSeat, toTable, type Seat } from '../../shared/layout.ts'
import { type Button, dropped, dropPlace, type Field, staying } from '../../shared/ours.ts'
import type { Point } from '../../shared/messages.ts'
import type { CardView } from '../../shared/types.ts'
import { HAND, SHARED, sharedName, TABLE } from '../../shared/zones.ts'
import { cardMenu as radialMenu, type CardMenuAction, type RadialCardMenu } from './cardActions.ts'
import type { RemoteGame } from './game.ts'
import { options } from './options.ts'
import type { Held } from './reach.ts'
import type { PickedCard, TableRenderer, Vec3 } from './tableRenderer.ts'
import { moveWindow } from './windows.ts'
import { ask, closeMenu, hideBox, hint, openMenu, selectionBox, showHandPlace, showPreview, type MenuItem } from './ui.ts'

export interface Context {
  canvas: HTMLCanvasElement; renderer: TableRenderer; game: RemoteGame; seats: Seat[]
  /** Opens a pile to look through it. */
  browse(seat: number, zone: string): void
  /** Puts cards on free places of your mat. */
  put(ids: string[], up: boolean): void
  free(n: number): { x: number; z: number }[]
  /** Runs a command line for these cards. */
  run(line: string, ids: string[]): void
  steps(what: ReturnType<typeof cardAction>): void
  /** What our plugin offers for a card, and doing it. */
  field(): Field | null; buttons(id: string): Button[]; press(b: Button, id: string): void
  /** What can be done with the table as a whole. */
  tableMenu(): MenuItem[]
  /** What can be done about somebody, a player or not. */
  personMenu(seat: number): MenuItem[]
  whisper(seat: number): void
  /** The selection changed. `open` is the one card whose menu should open; without it, that menu closes. */
  selected(open?: string): void
  /** A close look at a card, which the table must not pick through. A press dismisses it. */
  shot?: { active: boolean; dismiss(): boolean }
}
/** Without a shot there is nothing to dismiss. */
const NO_SHOT = { active: false, dismiss: () => false }
/** How high cards float above the place where they would come down. Low, so that from a slanted view they are seen where they will lie. */
const FLOAT = 0.1
/** Half a card plus a small gap, so cards two steps apart lie side by side. */
const GRID_X = CARD_W / 2 + 0.035, GRID_Z = CARD_H / 2 + 0.035

/** An entry of an ordinary menu, for the one around a card. */
function entry(item: MenuItem, id: string): CardMenuAction {
  if (!Array.isArray(item)) return { id, ...item }
  const [label, run, key] = item; return { id, label, ...(key ? { key } : {}), ...(Array.isArray(run) ? { items: run.map((q, i) => entry(q, `${id}:${i}`)) } : { run }) }
}

export function connect(o: Context) {
  const { canvas, renderer, game, seats, browse, put, run } = o, shot = o.shot ?? NO_SHOT
  /** When a press was used up to dismiss a shot: a double click soon after does nothing. */
  let usedAt = -Infinity
  const at = { x: 0, y: 0 }, me = game.me, seat = seats[Math.max(0, me)], { room } = game, { discard } = room
  let press: { button: number; x: number; y: number; card: PickedCard | null; moved: boolean; from: { x: number; z: number } | null; /** Where the card was touched. */ hit: Vec3 | null } | null = null
  let drag: { ids: string[]; /** All can see where they were. */ open: boolean; offsets: { x: number; y: number; z: number }[]; lead: number; /** From the mouse to the middle of the card, when it was picked up at `start`. */ grab: Vec3; start: Vec3; /** Where it would come down now. */ goal: { p: Vec3; pile: string | null } | null } | null = null
  let boxing = false, drawing = false, hoverTimer = 0, handOpen = false, holding = false, dragToken = 0, picking: ((id: string) => void) | null = null

  /** Once a card is lifted out of the hand, the hand gives way: it would lie over the front row and take cards meant for that. Sideways the card only changes its place in it. */
  const lifted = () => !!drag && !!press && (!press.card || !inHand(press.card.view) || press.y - at.y > innerHeight * 0.06)
  /** The hand takes only what can go there: tokens would be gone, and cards of others would go to their owners. For cards you cannot see, the server decides. */
  const fits = (id: string) => { const v = renderer.card(id); return !!v && !v.token && (v.owner === me || v.owner === SHARED) }
  /** Not for the sake of what is attached to a dragged card: your aura on a token goes where the token goes. */
  const takes = () => !drag || drag.ids.some(id => fits(id) && !drag!.ids.includes(renderer.card(id)?.on ?? ''))
  const aim = (x: number, y: number) => { at.x = x; at.y = y; handOpen = !shot.active && press?.button !== 2 && takes() && renderer.overHand(x, y, handOpen && !lifted()) }
  const ground = (h: number) => renderer.groundAt(at.x, at.y, h)
  const mine = (v: CardView) => game.mine(v)
  const inHand = (v: CardView) => v.holder === me && v.zone === HAND
  /** A prize, for example: each one lies in its own place. */
  const spread = (v: CardView) => v.holder === me && !!room.ours?.spread[game.zone(v.zone)?.label ?? '']
  /** The zone of a card on a pile of yours, or a shared one, that has buttons as a whole. */
  const pileOf = (v: CardView) => (mine(v) && !inHand(v) && v.zone !== TABLE && !spread(v) ? v.zone : null)
  /** With a pile, the focus stays on whatever card is its top one. */
  let pile: string | null = null
  const focus = (id: string | null, of: string | null = null) => { pile = of; renderer.setFocus(id) }
  const pick = () => renderer.pickCard(at.x, at.y, handOpen && !drag, true)
  /** The player whose figure is under the mouse, unless a card is in front of it. Your hand always is. */
  const behind = (c: PickedCard | null) => {
    if (c && inHand(c.view)) return null
    const s = renderer.pickFigure(at.x, at.y, c ? c.distance : Infinity)
    return s === null ? null : { seat: s }
  }
  /** Somebody who watches, whose head is under the mouse. Cards come first, even behind it. */
  const headAt = (c: PickedCard | null) => renderer.pickWatcherHead(at.x, at.y, !!c)
  /** What a command applies to: the selection when the card is part of it, else the card. */
  const targets = (c: PickedCard | null) => (c && !renderer.selected.has(c.view.id) ? [c.view.id] : [...renderer.selected])
  const underMouse = () => { const c = pick(); return c && c.view.holder === me && c.view.zone === TABLE ? c : null }
  const snap = (p: { x: number; z: number }) => {
    if (!options.snap) return p
    const q = toSeat(seat, p.x, p.z); return toTable(seat, Math.round(q.x / GRID_X) * GRID_X, Math.round(q.z / GRID_Z) * GRID_Z)
  }

  function hover(c: PickedCard | null) {
    const v = c?.view
    renderer.setHovered(v && inHand(v) ? v.id : null)
    renderer.setPointed(v?.zone === TABLE ? v.id : null)
    clearTimeout(hoverTimer)
    const f = v?.front ?? null, limit = room.ours?.limit, on = v && f ? [...renderer.cards()].filter(q => q.on === v.id) : []
    const about = [...(v?.note ? [`Note: ${v.note}`] : []), ...(v && limit && f?.limit && v.zone === TABLE ? [`${limit.label} ${(v.counters[limit.counter] ?? 0) * (room.worth[limit.counter] ?? 1)} of ${f.limit}`] : []), ...(v?.tax && room.ours?.tax ? [`${room.ours.tax.label} ${v.tax}`] : []), ...(on.length ? [`With ${on.map(q => q.front?.name ?? 'a face-down card').join(', ')}`] : [])].join('\n')
    if (f) hoverTimer = window.setTimeout(() => { if (!press && !shot.active) showPreview(f, about, renderer.cardScreenBox(v!.id)) }, 220); else showPreview(null)
  }

  function beginDrag(c: PickedCard) {
    const v = c.view
    let ids = (v.zone === TABLE || v.zone === HAND) && renderer.selected.has(v.id) ? [...renderer.selected] : [v.id]
    focus(null)
    if (v.zone !== TABLE && v.zone !== HAND && !spread(v)) ids = [game.top(v.zone) ?? v.id]
    if (!renderer.selected.has(ids[0])) renderer.clearSelected(); o.selected()
    // Keep their stacking order, and their distances to the card being held. Attached cards come along.
    const all = [...renderer.cards()].filter(q => ids.includes(q.id) || (q.on && ids.includes(q.on))); if (!all.length) return
    // Hand cards go in the order they were selected: others must not learn how they lay in the hand.
    all.sort((a, b) => (v.zone === HAND ? ids.indexOf(a.id) - ids.indexOf(b.id) : a.index - b.index))
    const leadId = ids.includes(v.id) ? v.id : ids[0], leadView = renderer.card(leadId)!, first = all.findIndex(q => q.id === leadId), side = seat.yaw ? -1 : 1
    const leadPos = renderer.cardPosition(leadId) ?? [leadView.x, 0, leadView.z]
    dragToken++; holding = true; renderer.setHolding(true)
    drag = {
      ids: all.map(q => q.id),
      open: v.zone !== HAND && !spread(v),
      offsets: all.map((q, i) => {
        if (v.zone !== TABLE) return { x: (i - first) * 2 * GRID_X * side, y: i * 0.008, z: 0 }
        const qp = renderer.cardPosition(q.id) ?? [q.x, 0, q.z]
        return { x: qp[0] - leadPos[0], y: i * 0.008, z: qp[2] - leadPos[2] }
      }),
      lead: first,
      grab: v.zone === TABLE && press?.hit ? [leadPos[0] - press.hit[0], 0, leadPos[2] - press.hit[2]] : [0, 0, 0],
      start: press?.hit ?? [0, 0, 0],
      goal: null,
    }
    hover(null); showPreview(null); moveDrag()
  }
  /** With no cards to be seen in it, the hand shows where it takes the ones you drag. */
  const handPlace = () => showHandPlace(drag && renderer.handBare() && takes() ? renderer.handArea(handOpen && !lifted()) : null, handOpen)
  /** Dragged cards stay on the table as a whole. The server does the same. */
  const edges = () => tableTop(game.players.map(q => q.seat), room.zones)
  function moveDrag() {
    handPlace()
    // Towards the sky there is no such place; the last one stays, for the picture and for the drop.
    const to = drag && renderer.underPointer(at.x, at.y); if (!to || !drag) return
    // A card touched at its corner does not jump, but comes to lie with its middle under the mouse as it moves on.
    const k = Math.max(0, 1 - Math.hypot(to.p[0] - drag.start[0], to.p[2] - drag.start[2]) / CARD_H)
    const p: Vec3 = [to.p[0] + drag.grab[0] * k, to.p[1], to.p[2] + drag.grab[2] * k]
    const all = drag.offsets.map(q => ({ x: q.x + p[0], y: q.y + p[1], z: q.z + p[2] }))
    allOnTable(edges(), all).forEach((q, i) => { all[i].x = q.x; all[i].z = q.z })
    const lead = all[drag.lead]
    // A pile takes the cards where the mouse points, also where the others hold back the one it drags, or where that one is seen.
    drag.goal = { p: [lead.x, lead.y, lead.z], pile: to.pile ?? renderer.pileAt({ x: p[0], z: p[2] }) ?? renderer.pileAt({ x: lead.x, z: lead.z }) }
    const next = new Map<string, Vec3>()
    drag.ids.forEach((id, i) => next.set(id, [all[i].x, all[i].y + FLOAT, all[i].z]))
    renderer.setDragged(next)
  }
  /** The cards go back to where they were picked up. */
  function back() { renderer.clearDragged(true) }
  /** Lets go of the cards. They float until the server has answered; if nothing changes they go back by themselves. */
  function release() {
    drag = null; holding = false; renderer.setHolding(false); handPlace()
    const token = ++dragToken
    setTimeout(() => { if (dragToken === token && !holding && renderer.hasDragged()) back() }, 600)
  }
  function drop() {
    moveDrag()
    const d = drag!; let views = d.ids.flatMap((id, i) => { const v = renderer.card(id); return v ? [{ id, v, by: d.offsets[i] }] : [] }), ids = views.map(q => q.id); const from = views[0]?.v
    release(); if (!from) return
    if (handOpen) {
      const i = renderer.handDropIndex(at.x, ids)
      ids.sort((a, b) => (renderer.card(a)?.index ?? 0) - (renderer.card(b)?.index ?? 0))
      return game.toHand(ids, i)
    }
    if (!d.goal) return
    // Your hand does not take these cards. A pile or a card behind it is not what you point at.
    const covered = !renderer.handBare() && renderer.overHand(at.x, at.y, false)
    const p = { x: d.goal.p[0], z: d.goal.p[2] }, { pile } = d.goal; if (pile && covered) return back(); if (pile) return game.toPile(ids, pile)
    const host = room.ours && options.drop && views.length === 1 && !covered ? dropped(o.field()!, from.id, p.x, p.z) : null; if (host) return o.steps(host)
    // A small drag takes no attached card off, whatever the game and the options. The others still go where they were dropped.
    const stay = staying(game.views(), views.map(({ id, by }) => ({ id, x: p.x + by.x, z: p.z + by.z }))); views = views.filter(q => !stay.includes(q.id)); ids = views.map(q => q.id); if (!ids.length) return back()
    const goal = (room.ours && dropPlace(o.field()!, ids, d.ids[d.lead], p, game.players.map(q => q.seat))) || snap(p), moves = allOnTable(edges(), views.map(({ by }) => ({ x: goal.x + by.x, z: goal.z + by.z }))).map((q, i) => ({ id: ids[i], ...q }))
    // What cannot go to your hand must not get lost behind it either. Cards moved together stay together.
    if (moves.some(m => !fits(m.id) && renderer.behindHand(m))) return back()
    // Cards nobody can see yet arrive face down.
    if (from.zone === TABLE) game.place(moves); else play(moves, from.faceUp)
  }
  /** Puts new cards on the table and runs what their scripts say about being played. */
  function play(moves: { id: string; x: number; z: number }[], up: boolean, free = false) {
    // Only once they lie there: a script may need to know what is on the table.
    if (up && options.auto) for (const m of moves) for (const s of parseScripts(renderer.card(m.id)?.front?.script)) if (s.auto) waiting.push({ id: m.id, line: s.line, until: Date.now() + 5000 })
    game.place(moves, up, false, free)
  }
  let waiting: { id: string; line: string; until: number }[] = []
  function arrived() {
    if (pile) { renderer.setFocus(game.top(pile) ?? null); if (!renderer.focus) pile = null }
    const c = renderer.focus ? renderer.card(renderer.focus) : undefined
    if (renderer.focus && (!c || !(inHand(c) || spread(c) || pileOf(c)))) renderer.setFocus(null)
    const ready = waiting.filter(w => renderer.card(w.id)?.zone === TABLE); waiting = waiting.filter(w => !ready.includes(w) && w.until > Date.now())
    for (const w of ready) run(w.line, [w.id])
  }

  const point = (c: PickedCard | null, p: { x: number; z: number } | null): Point | null => (c?.view.zone === TABLE ? { id: c.view.id } : p)
  const flat = () => { const p = ground(0); return p && { x: p[0], z: p[2] } }
  const color = () => game.player(me)?.color ?? '#ffd36b'

  canvas.addEventListener('contextmenu', e => e.preventDefault())
  // Otherwise the middle button scrolls the page.
  canvas.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault() })
  const pressed = (e: PointerEvent) => {
    if (press) return
    // Dismissing comes first. A left or middle press that dismisses is used up, so it cannot play a card by accident.
    if (shot.dismiss() && e.button !== 2) { usedAt = performance.now(); return }
    canvas.setPointerCapture(e.pointerId); aim(e.clientX, e.clientY)
    const card = pick(); press = { button: e.button, x: e.clientX, y: e.clientY, card, moved: false, from: card?.view.zone === TABLE ? { x: card.view.x, z: card.view.z } : flat(), hit: card && ground(card.pos[1]) }
    showPreview(null)
  }
  canvas.addEventListener('pointerdown', pressed)
  canvas.addEventListener('pointermove', e => {
    aim(e.clientX, e.clientY); renderer.redraw()
    if (!press) { if (!shot.active) hover(pick()); return }
    if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return
    const first = !press.moved; press.moved = true
    // Who only watches has nothing to drag.
    if (press.button === 2 || me < 0) return renderer.cameraLook(e.movementX, e.movementY)
    if (first && me >= 0 && (press.button === 1 || (press.button === 0 && e.shiftKey))) drawing = true
    if (drawing) { const to = flat(); return renderer.sketchMark(press.from && to ? { from: press.from, to, color: color() } : null) }
    if (press.button !== 0) return
    if (first) { if (press.card && mine(press.card.view)) beginDrag(press.card); else boxing = true }
    if (drag) moveDrag()
    if (boxing) {
      selectionBox(press.x, press.y, e.clientX, e.clientY)
      renderer.setSelected(renderer.cardsInRect(press.x, press.y, e.clientX, e.clientY, v => mine(v) && v.zone === TABLE))
    }
  })
  canvas.addEventListener('pointerup', e => {
    if (!press || e.button !== press.button) return
    aim(e.clientX, e.clientY)
    const p = press; press = null
    if (drawing) { drawing = false; renderer.sketchMark(null); const from = point(p.card, p.from), to = point(pick(), flat()); if (from && to) game.send({ do: 'arrow', from, to }) } else if (drag) drop()
    else if (boxing) { boxing = false; hideBox(); const [one] = renderer.selected; o.selected(renderer.selected.size === 1 ? one : undefined) }
    else if (!p.moved && p.button === 2) menuFor(p.card)
    else if (!p.moved && p.button === 1 && me >= 0) ring(p.card)
    else if (!p.moved && p.button === 0) click(p.card, e.shiftKey || e.ctrlKey)
    renderer.redraw()
  })
  canvas.addEventListener('pointercancel', () => { press = null; boxing = drawing = false; renderer.sketchMark(null); hideBox(); if (drag) release(); renderer.redraw() })
  canvas.addEventListener('pointerleave', () => { if (!press) { handOpen = false; hover(null); renderer.redraw() } })
  canvas.addEventListener('dblclick', e => {
    if (performance.now() - usedAt < 600) return
    const c = pick(); if (!c || picking || (inHand(c.view) && (e.shiftKey || e.ctrlKey))) return
    // Its second click opened the menu again.
    o.selected()
    if (spread(c.view)) { const b = o.buttons(c.view.id)[0]; if (b) return o.press(b, c.view.id) }
    if (c.view.zone !== TABLE && c.view.zone !== HAND && (!mine(c.view) || c.view.zone !== room.deck)) return browse(c.view.holder, c.view.zone)
    if (!mine(c.view)) return
    if (inHand(c.view)) { const b = o.buttons(c.view.id)[0]; if (b) o.press(b, c.view.id); return }
    if (c.view.zone === TABLE) game.turn(targets(c), 'next'); else if (c.view.zone === room.deck) game.draw()
  })
  canvas.addEventListener('wheel', e => {
    e.preventDefault(); shot.dismiss()
    renderer.cameraZoom(e.deltaY * (e.deltaMode === 1 ? 33 : 1)); renderer.redraw()
  }, { passive: false })

  const ring = (c: PickedCard | null) => { const p = point(c, flat()); if (p) game.send({ do: 'arrow', from: p, to: p }) }
  /** The next click on a card of the table answers a question. */
  const pickCard = (text: string, then: (id: string) => void) => { picking = then; hint(text); o.selected() }
  const attachTo = (ids: string[]) => pickCard('Click the card it should be attached to. Escape stops.', to => game.send({ do: 'attach', ids, to }))
  const stopPicking = () => { picking = null; hint(null) }
  function click(c: PickedCard | null, add: boolean) {
    if (picking) { const then = picking; stopPicking(); if (c?.view.zone === TABLE) then(c.view.id); return }
    const face = behind(c), held = !!c && inHand(c.view), old = renderer.focus ? renderer.card(renderer.focus) : undefined
    const of = c && !face ? pileOf(c.view) : null
    if (of) focus(game.top(of) ?? null, of); else focus(c && !face && !(add && held) && (inHand(c.view) || spread(c.view)) ? c.view.id : null)
    if (face) { renderer.clearSelected(); o.selected(); return renderer.cameraVisit(seats[face.seat]) }
    if (!add) renderer.clearSelected()
    if (c && mine(c.view) && (c.view.zone === TABLE || (held && add))) {
      for (const id of [...renderer.selected]) if (renderer.card(id)?.zone !== c.view.zone) renderer.deleteSelected(id)
      // The hand card clicked before counts as the first one.
      if (held && old && old.id !== c.view.id && inHand(old) && !renderer.selected.size) renderer.addSelected(old.id)
      if (add && renderer.selected.has(c.view.id)) renderer.deleteSelected(c.view.id); else renderer.addSelected(c.view.id)
    }
    o.selected(!add && c && single(c.view) ? c.view.id : undefined)
  }
  /** Has a menu around it when it is the only one that is chosen. */
  const single = (v: CardView) => mine(v) && (v.zone === TABLE || v.zone === HAND)
  const deselect = () => { renderer.clearSelected(); focus(null); o.selected() }

  const context = (ids: string[]) => ({ room, ids, me, spots: o.free })
  const doTo = (kind: string, ids: string[]) => o.steps(cardAction({ kind, label: kind, button: false }, context(ids)))
  const note = (ids: string[]) => (o.selected(), ask('Note on the card', renderer.card(ids[0])?.note ?? '', text => game.send({ do: 'note', ids, text }), { maxLength: 120, placeholder: 'Leave empty to remove it' }))
  const others = () => game.players.filter(p => p.seat !== me)
  /** The colour that + and - work with: the first one the plugin has. */
  const mainColor = room.cardActions.find(a => a.kind === 'ADDCOUNTER')?.color ?? 'white'

  function menuFor(c: PickedCard | null) {
    const show = (title: string, items: MenuItem[]) => openMenu(at.x, at.y, title, items)
    const face = behind(c), other = face ? face.seat : c && !mine(c.view) ? c.view.holder : null
    const head = headAt(c); if (head !== null) return show(game.person(head)?.name ?? 'Watching', o.personMenu(head))
    if (other !== null && other !== SHARED) {
      const p = game.player(other), z = c && !face && c.view.zone !== TABLE && c.view.zone !== HAND ? c.view.zone : null, card = c && !face && c.view.zone === TABLE ? c.view.id : null, own = me < 0 ? [] : [...renderer.selected]
      return show(card ? c!.view.front?.name ?? 'Face-down card' : p?.name ?? 'Player', [
        ...(card && me >= 0 ? [['Point at it', () => ring(c)], ...(own.length ? [[`Attach the selected ${own.length === 1 ? 'card' : 'cards'} to it`, () => game.send({ do: 'attach', ids: own, to: card })]] : []), [`Take control (from ${p?.name})`, () => game.send({ do: 'control', ids: [card] })]] as MenuItem[] : []),
        ['Look at their mat', () => renderer.cameraVisit(seats[other])],
        ...(z && game.open(other, z) ? [[`Look through ${game.zone(z)!.label}`, () => browse(other, z)] as MenuItem] : []),
        ...(me >= 0 ? [['Whisper…', () => o.whisper(other)] as MenuItem, ...(card ? [] : room.stats.map((label, i): MenuItem => ({ label: `Their ${label}`, minus: () => game.stat(i, -1, other), plus: () => game.stat(i, 1, other) })))] : []),
        ...(card ? [] : o.personMenu(other)),
        ...(p && !card && game.host === me ? [game.info.out.includes(other) ? ['Bring back into the game', () => game.send({ do: 'out', on: false, seat: other })] : ['Take out of the game', () => game.send({ do: 'out', on: true, seat: other })]] as MenuItem[] : []),
        ...(p && !p.online && game.host === me ? [['Remove from the table', () => game.send({ do: 'remove', seat: other })] as MenuItem] : []),
      ])
    }
    if (me < 0) return c && c.view.holder === SHARED && game.open(SHARED, c.view.zone) ? browse(SHARED, c.view.zone) : undefined
    if (!c) { const p = flat(), pile = p && renderer.pileAt(p); return pile ? pileMenu(pile) : show('Table', [...o.tableMenu(), ...(p ? [['Mark this place', () => ring(null)] as MenuItem] : []), ['Back to my mat', () => renderer.cameraReset(), 'Home']]) }
    if (c.view.zone !== TABLE && c.view.zone !== HAND) return pileMenu(c.view.zone)
    const ids = targets(c)
    if (ids.length === 1) { const held = inHand(c.view); renderer.clearSelected(); if (!held) renderer.addSelected(c.view.id); focus(held ? c.view.id : null); return o.selected(c.view.id) }
    if (c.view.zone === HAND) {
      return show(`${ids.length} cards`, [
        ...(room.ours ? [] : [['Play', () => play(o.free(ids.length).map((p, i) => ({ id: ids[i], ...p })), true)] as MenuItem]), [room.ours ? 'Face down on free places' : 'Play face down', () => put(ids, false)], ...moveTo(ids, HAND), ['Show these cards to…', showTo(to => game.send({ do: 'show', ids, to }))],
        ['Whole hand…', handMenu()],
      ])
    }
    show(`${ids.length} cards`, cardMenu(c.view, ids))
  }
  const handMenu = (): MenuItem[] => [...wholeHand(), ['Show it to…', showTo(to => game.send({ do: 'show', zone: HAND, to }))], ['Shuffle it', () => game.shuffle(HAND)], ...(discard ? [[`Random card to ${game.zone(discard)!.label}`, () => game.send({ do: 'transfer', from: HAND, to: discard, pick: 'random', at: 'top', up: true })] as MenuItem] : []), ['Random card to the table', () => game.send({ do: 'transfer', from: HAND, to: TABLE, pick: 'random', at: 'top', up: true, spots: o.free(1) })]]
  const wholeHand = (): MenuItem[] => {
    const go = (to: string, at: 'top' | 'bottom' | 'shuffle') => () => game.send({ do: 'hand', to, at }), deck = game.zone(room.deck)!.label
    return [...(discard ? [[`Move it to ${game.zone(discard)!.label}`, go(discard, 'top')] as MenuItem] : []), [`Shuffle it into ${deck}`, go(room.deck, 'shuffle')], [`Put it on the bottom of ${deck}`, go(room.deck, 'bottom')]]
  }
  const showTo = (f: (to: number | null) => void): MenuItem[] => [['Everybody', () => f(null)], ...others().map((p): MenuItem => [p.name, () => f(p.seat)])]
  /** Ways to other zones. Hand and discard come first, because they are used most. */
  function moveTo(ids: string[], from: string): MenuItem[] {
    const rank = (k: string) => (k === HAND ? 0 : k === discard ? 1 : k === room.deck ? 2 : 3), zones = room.zones.filter(z => z.key !== from).sort((a, b) => rank(a.key) - rank(b.key)), key = (k: string) => (from !== TABLE ? undefined : k === discard ? 'X' : k === HAND ? 'H' : undefined)
    const items = zones.flatMap((z): MenuItem[] => {
      const go = (at: 'top' | 'bottom') => () => game.toPile(ids, z.key, at)
      return z.key === room.deck ? [[`To the top of ${z.label}`, go('top')], [`To the bottom of ${z.label}`, go('bottom')]] : [[`To ${z.key === HAND ? 'hand' : z.shared ? `the ${sharedName(z)}` : z.label}`, go('top'), key(z.key)]]
    })
    return items.length > 6 ? [...items.slice(0, 4), ['To another zone…', items.slice(4)]] : items
  }
  /** The menu around a single card, or null when it has none any more. */
  function menuOf(id: string): RadialCardMenu | null {
    const v = renderer.card(id); if (!v || !single(v) || me < 0) return null
    const ids = [id], menu = radialMenu({
      view: v, me, room, others: others(), buttons: o.buttons(id), available: game.options[id],
      do: {
        press: b => o.press(b, id), send: m => game.send(m), run: line => run(line, ids), act: (kind, color) => o.steps(cardAction({ kind, label: kind, button: false, ...(color ? { color } : {}) }, context(ids))),
        note: () => note(ids), attach: () => attachTo(ids), toPile: (zone, end) => game.toPile(ids, zone, end), faceDown: () => put(ids, false), faceUp: () => play(o.free(1).map(p => ({ id, ...p })), true), setCounter: color => setCounter(ids, color, v.counters[color] ?? 0),
      },
    })
    return v.zone === HAND ? { ...menu, more: [...menu.more, entry(['Whole hand…', handMenu()], 'hand')] } : menu
  }
  const setCounter = (ids: string[], color: string, now: number) => ask(`Number of ${color} counters`, String(now), t => { if (/^\d+$/.test(t)) game.send({ do: 'counter', ids, color, set: Math.min(9999, Number(t)) }) }, { inputMode: 'numeric' })
  function cardMenu(v: CardView, ids: string[]): MenuItem[] {
    const scripts = ids.length === 1 ? parseScripts(v.front?.script) : [], acts = room.cardActions, seen = new Set<string>(), items: MenuItem[] = scripts.map((s): MenuItem => [s.label, () => run(s.line, ids)])
    const row = (color: string, label: string): MenuItem => ({ label, minus: () => game.counter(ids, color, -1), plus: () => game.counter(ids, color, 1) })
    const keys: Record<string, string> = { TURNOVER: 'F', MAKERIGHT90DEGREES: 'T', EDITNOTE: 'N' }
    // The plugin's own words and order, with "add" and "remove" on one line.
    for (const a of acts) {
      const id = a.kind.replace('REMOVECOUNTER', 'ADDCOUNTER') + (a.color ?? ''); if (seen.has(id) || a.kind === 'PEEKATFACEDOWNCARD' || a.kind === 'CHANGEOWNER') continue
      seen.add(id)
      if (a.kind === 'ADDCOUNTER' || a.kind === 'REMOVECOUNTER') items.push(row(a.color ?? 'white', counterName(acts, a.color ?? 'white')))
      else items.push([a.label, a.kind === 'EDITNOTE' ? () => note(ids) : () => o.steps(cardAction(a, context(ids))), keys[a.kind]])
    }
    const tax = room.ours?.tax; if (tax && v.tax !== undefined) items.push({ label: tax.label, minus: () => game.send({ do: 'tax', ids: [v.id], by: -tax.by }), plus: () => game.send({ do: 'tax', ids: [v.id], by: tax.by }) })
    const more: MenuItem[] = [], add = (kind: string, label: string, f: () => void = () => doTo(kind, ids), key?: string) => { if (!seen.has(kind)) more.push([label, f, key]) }
    if (!seen.has('TURNOVER')) items.push(['Turn over', () => game.flip(ids), 'F'])
    if (!seen.has('MAKERIGHT90DEGREES')) items.push(['Tap / untap', () => game.turn(ids, 'next'), 'T'])
    if (!v.front && room.peek) items.push(['Look at it (others are told)', () => game.peek(v.id)])
    add('EDITNOTE', 'Write a note', () => note(ids), 'N'); add('MAKERIGHT0DEGREES', 'Upright'); add('MAKERIGHT180DEGREES', 'Upside down'); add('MAKERIGHT270DEGREES', 'Turned to the left'); add('HOVER', 'Hover / lie down'); add('TOGGLETURNALLIMMUNITY', 'Stays as it is when all turn (on/off)'); add('CLONE', 'Make a copy'); add('CLEARCARD', 'Clear counters and note')
    more.push(['Counters in other colours…', COLORS.filter(c => !seen.has(`ADDCOUNTER${c}`)).map(c => row(c, c.replace(/^./, q => q.toUpperCase())))], ['Set counters to…', COLORS.map((c): MenuItem => [c.replace(/^./, q => q.toUpperCase()), () => setCounter(ids, c, v.counters[c] ?? 0)])],
      ['Show to…', showTo(to => game.send({ do: 'show', ids, to }))], ['Point at it', () => game.send({ do: 'arrow', from: { id: v.id }, to: { id: v.id } })])
    items.push(['Attach to a card…', () => attachTo(ids), 'A'], ...(v.on ? [['Take it off', () => game.send({ do: 'attach', ids, to: null })] as MenuItem] : []), ...moveTo(ids, TABLE), ['More…', more])
    return items
  }
  function pileMenu(zone: string) {
    const z = game.zone(zone)!, holder = z.shared ? SHARED : me, n = game.count(holder, zone), top = () => [game.top(zone)!], deck = zone === room.deck, send = game.send.bind(game), title = `${z.shared ? sharedName(z).replace(/^./, q => q.toUpperCase()) : z.label}, ${n} ${n === 1 ? 'card' : 'cards'}`
    if (!n) return openMenu(at.x, at.y, title, [['There is nothing in it', () => {}]])
    const howMany = (what: string, f: (k: number) => void) => () => ask(what, '3', t => { if (/^\d+$/.test(t) && Number(t) > 0) f(Math.min(1000, Number(t))) }, { inputMode: 'numeric' })
    const random = (to: string, label: string): MenuItem => [label, () => send({ do: 'transfer', from: zone, to, pick: 'random', at: 'top', up: true, ...(to === TABLE ? { spots: o.free(1) } : {}) })]
    openMenu(at.x, at.y, title, [
      ...(deck ? [['Draw a card', () => game.draw(), 'D'], ['Draw several…', howMany('Draw how many cards?', k => game.draw(k))]] as MenuItem[] : []),
      ['Shuffle', () => game.shuffle(zone), ...(deck ? ['S'] : [])] as MenuItem, ['Look through', () => browse(holder, zone)], ['Look at the top cards…', howMany('Look at how many cards?', k => game.browse(zone, k))],
      ['Show to…', [['The top card…', showTo(to => send({ do: 'show', zone, n: 1, to }))], ['All of it…', showTo(to => send({ do: 'show', zone, to }))]]],
      ...(n > 1 ? [['Move several cards to…', () => moveWindow(game, zone, title, n, o.free)] as MenuItem] : []),
      ['Top card to the table', () => put(top(), true)], ['… face down', () => put(top(), false)], ['Top card…', moveTo(top(), zone)],
      ['Random card…', [random(TABLE, 'To the table'), ...room.zones.filter(q => q.key !== zone).map(q => random(q.key, `To ${q.key === HAND ? 'hand' : q.label}`))]],
    ])
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches('select, input, textarea') || document.querySelector('dialog[open]')) return
    const ids = targets(underMouse()), on = (f: (i: string[]) => void) => { if (ids.length) f(ids) }, lying = (f: (i: string[]) => void) => on(i => { if (renderer.card(i[0])?.zone === TABLE) f(i) })
    const keys: Record<string, () => void> = {
      d: () => game.draw(), s: () => game.shuffle(), u: () => game.untapAll(), 6: () => game.roll(6), 2: () => game.roll(20), c: () => game.roll(2),
      home: () => renderer.cameraReset(), escape: () => { deselect(); stopPicking(); closeMenu(); showPreview(null) },
      f: () => on(i => game.flip(i)), t: () => on(i => game.turn(i, 'next')), x: () => on(i => { if (discard) game.toPile(i, discard) }), h: () => on(i => game.toPile(i, HAND)), n: () => lying(note), a: () => on(attachTo),
      '+': () => lying(i => game.counter(i, mainColor, 1)), '=': () => lying(i => game.counter(i, mainColor, 1)), '-': () => lying(i => game.counter(i, mainColor, -1)),
    }
    if (drag || e.repeat) return
    const key = e.key.toLowerCase()
    // A key of the table ends a shot. Only Home goes on to what it does; the others are used up.
    if (Object.hasOwn(keys, key) && shot.dismiss() && key !== 'home') return renderer.redraw()
    const go = Object.hasOwn(keys, key) && (me >= 0 || key === 'home' || key === 'escape') ? keys[key] : null; if (go) { if (key === 'n') e.preventDefault(); go(); renderer.redraw() }
  }
  addEventListener('keydown', onKeyDown)

  return {
    /** Your hand rises when you point at it and tucks away when you look up at the others. */
    raiseGoal: () => (handOpen ? 1 : renderer.handRest()),
    /** Pressing, dragging, selecting, drawing or picking: the Action Cam waits for it to end. */
    busy: () => !!press || !!drag || boxing || drawing || !!picking,
    arrived, pickCard, menuOf, deselect,
    /** Goes on with a press that began on the menu in front of this card, to drag it. */
    grab(e: PointerEvent, id: string) { aim(e.clientX, e.clientY); if (pick()?.view.id === id) pressed(e) },
    /** The place on the table over which you hold cards. Over your hand there is none. */
    held: (): Held | null => (drag?.goal && lifted() && !handOpen ? { p: { x: drag.goal.p[0], z: drag.goal.p[2] }, open: drag.open } : null),
    follow: () => { aim(at.x, at.y); if (drag) moveDrag() },
    play,
    dispose: () => { clearTimeout(hoverTimer); removeEventListener('keydown', onKeyDown) },
  }
}
