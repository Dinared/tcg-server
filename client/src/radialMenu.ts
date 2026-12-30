import { el } from './ui.ts'
import { energyText } from './energy.ts'
import type { CardMenuAction, RadialCardMenu } from './cardActions.ts'
import { COMPACT_DIAMETER, DIAMETER, clampCenter, compact as tooSmall, rows as boxesOf, titleBox, type Box, type Side } from './radialLayout.ts'

/** A list that is open: the id of its entry, and the key of the button that opened it, where focus goes back. */
interface Step { id: string; from: string }
/** One section of the disc, with the entries that get a button each. */
interface Part { side: Side; name: string; rows: CardMenuAction[] }

/** The name of each side, used for the groups and the compact buttons. */
const NAMES: Record<Side, string> = { top: 'Card', left: 'Status', right: 'Actions', bottom: 'Damage' }
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

/** The key of a button: the ids of the lists it is in, then its own id. Root buttons have no list ids. */
function keyOf(ids: string[], id: string) { return 'k' + ids.map(s => s + '/').join('') + id }

/** The More… row of a section, which opens the entries that do not fit, or the ones of `more`. Its id has the side, so that keys stay unique. */
function moreRow(items: CardMenuAction[], side: Side): CardMenuAction { return { id: 'radial:more:' + side, label: 'More…', items } }

/** The entries of a section that fit its rows. When they do not, the last row becomes More… with the rest, and `more` goes into it too. */
function fit(list: CardMenuAction[], more: CardMenuAction[], cap: number, side: Side): CardMenuAction[] {
  if (list.length + (more.length ? 1 : 0) <= cap) return more.length ? [...list, moreRow(more, side)] : list
  return [...list.slice(0, cap - 1), moreRow([...list.slice(cap - 1), ...more], side)]
}

/** The sections of the disc for a menu: the full layout, or the four compact buttons that open their entries as lists. Empty ones are left out. */
function sections(m: RadialCardMenu, small: boolean): Part[] {
  if (small) {
    const actions = [...m.movement, ...(m.more.length ? [moreRow(m.more, 'right')] : [])]
    const one = (side: Side, id: string, items: CardMenuAction[]): Part[] => items.length ? [{ side, name: NAMES[side], rows: [{ id, label: NAMES[side], items }] }] : []
    return [...one('top', 'radial:card', m.information), ...one('left', 'radial:status', m.status), ...one('right', 'radial:actions', actions), ...one('bottom', 'radial:damage', m.damage)]
  }
  const full = (side: Side, rows: CardMenuAction[]): Part => ({ side, name: NAMES[side], rows })
  return [full('top', fit(m.information, [], 3, 'top')), full('left', fit(m.status, [], 8, 'left')), full('right', fit(m.movement, m.more, 8, 'right')), full('bottom', fit(m.damage, [], 3, 'bottom'))].filter(p => p.rows.length)
}

/** Puts an element at a box from the middle of a disc of diameter `d`, shrunk by `inset` on each side. Null takes the position away. Writes only what changed. */
function at(e: HTMLElement, b: Box | null, d = 0, inset = 0) {
  const css = b ? `left:${d / 2 + b.x + inset}px;top:${d / 2 + b.y + inset}px;width:${b.w - 2 * inset}px;height:${b.h - 2 * inset}px` : ''
  if (e.dataset.at !== css) { e.dataset.at = css; e.style.cssText = css }
}
/** Sets a text, if it is not the same already. */
function text(e: HTMLElement, s: string) { if (e.textContent !== s) e.textContent = s }
/** Sets an attribute, or takes it away when the value is null, if it is not the same already. */
function attr(e: HTMLElement, name: string, v: string | null) {
  if (v === null) { if (e.hasAttribute(name)) e.removeAttribute(name) } else if (e.getAttribute(name) !== v) e.setAttribute(name, v)
}
/** The part of a button that holds the text of each kind, by its place: cost, name, damage, small text, key. */
const part = (e: HTMLElement, i: number) => e.children[i] as HTMLElement
const span = (cls: string) => el('span', { className: cls })

/**
 * The radial card menu: a disc of buttons round a card, with the main action in the centre.
 * Everything it does goes through the callbacks, and every event stops at its own edge so the table does not get it.
 */
export class RadialMenu {
  private shown = false
  private cardId: string | null = null
  private menu: RadialCardMenu | null = null
  private path: Step[] = []
  private small = false
  private els = new Map<string, HTMLElement>()
  private acts = new Map<string, CardMenuAction>()
  private seen = new Set<string>()
  /** The entries of each group in their order, as an entry that comes later may belong in the middle. */
  private order: [HTMLElement, HTMLElement[]][] = []
  private focusNext: string | null = null
  private skip = false
  private dropPress: (() => void) | null = null
  private through = 0
  private box: HTMLElement
  private on: { back(): void; hide(): void; grab(e: PointerEvent): void; icons: boolean }

  /**
   * `box` is the root element, `#radial`. `on.back` is Back at the root and `on.hide` says the menu hid itself before a run.
   * `on.grab` gets the pointerdown when the centre is dragged, and `on.icons` says whether energy costs show as icons.
   */
  constructor(box: HTMLElement, on: { back(): void; hide(): void; grab(e: PointerEvent): void; icons: boolean }) {
    this.box = box; this.on = on
    for (const t of ['pointerdown', 'pointerup', 'pointermove', 'click', 'dblclick', 'wheel'] as const) box.addEventListener(t, e => e.stopPropagation())
    box.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation() })
    box.addEventListener('keydown', e => this.keydown(e))
    box.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation() })
  }

  /** Whether the menu is open. */
  get open() { return this.shown }
  /** The id of the card the menu is for, or null when it is closed. */
  get card() { return this.cardId }

  /** Opens the menu for a card, or updates it in place when it is the same card. For another card it starts at the root. */
  show(menu: RadialCardMenu) {
    if (!this.shown || this.cardId !== menu.card) {
      this.path = []; this.focusNext = null; this.cardId = menu.card; this.shown = true; this.skip = false
      this.box.hidden = false
      this.box.classList.add('through')
      clearTimeout(this.through)
      this.through = window.setTimeout(() => this.box.classList.remove('through'), 350)
      this.box.setAttribute('aria-label', `Actions for ${menu.title}`)
    }
    this.menu = menu
    this.render()
  }

  /** Puts the middle of the disc on the card, on the screen, and keeps it inside the window. Called every frame. */
  place(x: number, y: number) {
    if (!this.shown) return
    if (tooSmall(innerWidth, innerHeight) !== this.small) this.render()
    const d = this.small ? COMPACT_DIAMETER : DIAMETER
    const c = clampCenter(x, y, d, innerWidth, innerHeight, 8)
    const left = `${c.x - d / 2}px`, top = `${c.y - d / 2}px`
    if (this.box.style.left === left && this.box.style.top === top) return
    this.box.style.left = left
    this.box.style.top = top
  }

  /** Closes the menu. It does not call back: the owner knows it closed. */
  hide() {
    if (!this.shown) return
    this.shown = false; this.cardId = null; this.menu = null; this.path = []; this.focusNext = null
    this.box.hidden = true
    this.box.classList.remove('through')
    clearTimeout(this.through)
  }

  /** Shows the menu's lists and buttons for the current state. Keeps every element it can, so the one under the pointer and the focus stay. */
  private render() {
    const m = this.menu
    if (!m) return
    this.small = tooSmall(innerWidth, innerHeight)
    this.box.classList.toggle('compact', this.small)
    const d = this.small ? COMPACT_DIAMETER : DIAMETER
    const had = this.focused()
    this.seen.clear(); this.order = []
    const center = m.primary ? (m.primary.options.length === 1 ? m.primary.options[0] : { id: 'radial:primary', label: m.primary.label, items: m.primary.options }) : null
    const parts = sections(m, this.small)
    // Find the open lists. Ids that are gone cut the path short, so the nearest list left stays open.
    const chain: CardMenuAction[] = []
    let pool = [...(center?.items ? [center] : []), ...parts.flatMap(p => p.rows)]
    for (const s of this.path) {
      const a = pool.find(x => x.id === s.id)
      if (!a?.items) break
      chain.push(a); pool = a.items
    }
    this.path = this.path.slice(0, chain.length)
    if (chain.length) this.list(chain.at(-1)!)
    else this.root(parts, center, m, d)
    this.sweep()
    this.restore(had)
  }

  /** The root view: the sections around the centre, and the title. */
  private root(parts: Part[], center: CardMenuAction | null, m: RadialCardMenu, d: number) {
    const wrap = this.node('c:wrap', 'div', this.box, 'center' + (center ? ' split' : ''))
    wrap.onpointerdown = e => this.press(e)
    const main = center ? [this.item('c:primary', wrap, center, null, d, m.primary!.label, 'c-primary')] : []
    this.order.push([wrap, [...main, this.backButton(wrap, 'c-back')]])
    for (const p of parts) {
      const g = this.node('g:' + p.side, 'div', this.box, 'grp')
      attr(g, 'role', 'group'); attr(g, 'aria-label', p.name)
      const boxes = boxesOf(p.side, p.rows.length, this.small)
      this.order.push([g, p.rows.map((a, i) => this.item(keyOf([], a.id), g, a, boxes[i], d))])
    }
    // The card's name runs round the top of the full disc. The compact disc has no room for it, so it is not made there.
    if (!this.small) {
      const t = this.node('R:title', 'div', this.box, 'ttl-root')
      text(t, m.title)
      at(t, titleBox(), d)
    }
  }

  /** An open list: its title, a scrolling column of entries, and Back at the bottom. */
  private list(open: CardMenuAction) {
    const ids = this.path.map(s => s.id)
    const panel = this.node('L:panel', 'div', this.box, 'panel')
    at(panel, null)
    text(this.node('L:title', 'div', panel, 'ttl'), open.label)
    const col = this.node('L:col:' + ids.join('>'), 'div', panel, 'col')
    attr(col, 'role', 'group'); attr(col, 'aria-label', open.label)
    this.order.push([col, open.items!.map(a => this.item(keyOf(ids, a.id), col, a, null, 0))])
    this.backButton(panel, 'back')
  }

  /** The Back button of the centre, or of a list. Its key is the same in both, so focus can find it. */
  private backButton(parent: HTMLElement, cls: string) {
    const back = this.node('c:back', 'button', parent, cls)
    back.type = 'button'
    back.onclick = e => this.back(e.detail === 0)
    text(part(back, 1), 'Back')
    attr(back, 'aria-label', 'Back')
    return back
  }

  /** A button or a minus-and-plus line for one entry. `b` is its box in the root, or null in a list. */
  private item(key: string, parent: HTMLElement, a: CardMenuAction, b: Box | null, d: number, label = a.label, cls = 'r-btn'): HTMLElement {
    this.acts.set(key, a)
    if (a.minus || a.plus) return this.line(key, parent, a, b, d)
    const e = this.node(key, 'button', parent, cls + (a.items ? ' sub' : ''))
    e.type = 'button'
    e.onclick = ev => this.click(key, ev)
    e.disabled = !(a.run || a.items)
    const icons = this.on.icons
    const costKey = a.cost ? (icons ? '1' : '0') + a.cost : ''
    const cost = part(e, 0)
    if (cost.dataset.sig !== costKey) { cost.dataset.sig = costKey; cost.replaceChildren(...(a.cost ? energyText(a.cost, icons) : [])) }
    text(part(e, 1), label)
    text(part(e, 2), a.damage ?? '')
    text(part(e, 3), a.text ?? '')
    text(part(e, 4), a.key ?? '')
    attr(e, 'title', a.text ? `${label}: ${a.text}` : label)
    attr(e, 'aria-pressed', a.on === undefined ? null : String(a.on))
    at(e, b, d, b ? 1 : 0)
    return e
  }

  /** A line with minus and plus: the value between them. Its buttons stay the same, so repeated presses keep working. */
  private line(key: string, parent: HTMLElement, a: CardMenuAction, b: Box | null, d: number): HTMLElement {
    const g = this.node(key, 'div', parent, 'r-line')
    if (!g.childElementCount) g.append(el('button', { type: 'button', className: 'step' }), el('span', { className: 'val' }), el('button', { type: 'button', className: 'step' }))
    const [minus, val, plus] = [...g.children] as [HTMLButtonElement, HTMLElement, HTMLButtonElement]
    minus.onclick = () => this.acts.get(key)?.minus?.()
    plus.onclick = () => this.acts.get(key)?.plus?.()
    minus.disabled = !a.minus; plus.disabled = !a.plus
    text(minus, '−'); text(plus, '+')
    // A line that is only a larger step says so in words.
    const step = a.label.startsWith('± ') ? a.label.slice(2) : ''
    attr(minus, 'aria-label', step ? `Minus ${step}` : [a.label, a.value ?? '', 'minus'].filter(Boolean).join(' '))
    attr(plus, 'aria-label', step ? `Plus ${step}` : [a.label, a.value ?? '', 'plus'].filter(Boolean).join(' '))
    attr(g, 'role', 'group'); attr(g, 'aria-label', a.label)
    text(val, a.value === undefined ? a.label : `${a.label} ${a.value}`)
    at(g, b, d, b ? 1 : 0)
    return g
  }

  /** Gets the element with this key, or makes it, and keeps it in the given parent. */
  private node<K extends 'div' | 'button'>(key: string, tag: K, parent: HTMLElement, cls: string): HTMLElementTagNameMap[K] {
    this.seen.add(key)
    let e = this.els.get(key) as HTMLElementTagNameMap[K] | undefined
    if (!e || e.localName !== tag) {
      e?.remove()
      e = el(tag, { className: cls })
      if (tag === 'button') e.append(span('cost'), span('name'), span('dmg'), span('txt'), el('kbd'))
      this.els.set(key, e)
    }
    if (e.className !== cls) e.className = cls
    if (e.parentElement !== parent) parent.append(e)
    return e
  }

  /** Removes the elements that were not used in this render, and their actions. */
  private sweep() {
    for (const [k, e] of this.els) if (!this.seen.has(k)) { e.remove(); this.els.delete(k); this.acts.delete(k) }
    // Only what is out of place moves, as an element that moves loses the focus.
    for (const [parent, all] of this.order) all.forEach((e, i) => { if (parent.children[i] !== e) parent.insertBefore(e, parent.children[i] ?? null) })
  }

  /** Puts focus where it was asked to go, or on the Back button when the focused control went away. */
  private restore(had: boolean) {
    const want = this.focusNext ? this.els.get(this.focusNext) : undefined
    this.focusNext = null
    if (want) want.focus()
    else if (had && !this.focused()) this.els.get('c:back')?.focus()
  }

  /** Whether focus is on a control inside the menu. */
  private focused() {
    const a = document.activeElement
    return !!a && a !== this.box && this.box.contains(a)
  }

  /** A press on the centre. Dragged more than 5 px, it is a grab, and the click that follows does nothing. */
  private press(e: PointerEvent) {
    if (e.button !== 0) return
    this.dropPress?.()
    this.skip = false
    const x = e.clientX, y = e.clientY
    // The release is heard on the box, or on the window when the pointer let go outside the menu.
    const up = () => this.dropPress?.()
    const move = (m: PointerEvent) => {
      if (Math.hypot(m.clientX - x, m.clientY - y) <= 5) return
      this.dropPress?.()
      this.skip = true
      this.on.grab(e)
    }
    this.dropPress = () => {
      this.box.removeEventListener('pointermove', move)
      this.box.removeEventListener('pointerup', up)
      window.removeEventListener('pointerup', up)
      this.dropPress = null
    }
    this.box.addEventListener('pointermove', move)
    this.box.addEventListener('pointerup', up)
    window.addEventListener('pointerup', up)
  }

  /** A click on a button: a press of its action, unless it was the end of a grab. */
  private click(key: string, e: MouseEvent) {
    if (this.skip) { this.skip = false; return }
    const a = this.acts.get(key)
    if (a) this.run(a, key, e.detail === 0)
  }

  /** Runs an entry: opens its list, changes a value, or runs it and hides the menu first unless it stays open. */
  private run(a: CardMenuAction, key: string, byKeyboard: boolean) {
    if (a.items) {
      this.path = [...this.path, { id: a.id, from: key }]
      if (byKeyboard && a.items.length) this.focusNext = keyOf(this.path.map(s => s.id), a.items[0].id)
      this.render()
      return
    }
    if (a.minus || a.plus || !a.run) return
    if (a.keep) { a.run(); return }
    this.hide()
    this.on.hide()
    a.run()
  }

  /** Back: up one list, or at the root closes the menu and tells the owner. */
  private back(byKeyboard: boolean) {
    if (!this.path.length) { this.hide(); this.on.back(); return }
    const s = this.path.pop()!
    if (byKeyboard) this.focusNext = s.from
    this.render()
  }

  /** Arrows move to the nearest control in that direction, Home and End to the first and last. Escape and letters go on to the table. */
  private keydown(e: KeyboardEvent) {
    if (e.key === 'Escape') return
    if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); return }
    const step = ARROWS[e.key]
    if (!step && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault(); e.stopPropagation()
    const controls = [...this.box.querySelectorAll<HTMLElement>('button:not(:disabled)')].filter(c => c.getClientRects().length)
    if (!controls.length) return
    if (e.key === 'Home' || e.key === 'End') { (e.key === 'Home' ? controls[0] : controls.at(-1)!).focus(); return }
    const cur = document.activeElement as HTMLElement | null
    if (!cur || !this.box.contains(cur)) { this.els.get('c:back')?.focus(); return }
    const [dx, dy] = step!
    const from = centre(cur)
    let best: HTMLElement | null = null, score = Infinity
    for (const c of controls) {
      if (c === cur) continue
      const p = centre(c), ex = p.x - from.x, ey = p.y - from.y
      const along = ex * dx + ey * dy
      if (along <= 0) continue
      const s = along + 2 * Math.abs(ex * dy - ey * dx)
      if (s < score) { score = s; best = c }
    }
    best?.focus()
  }
}

/** The middle of an element on the screen. */
function centre(e: HTMLElement) {
  const r = e.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}
