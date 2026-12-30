import { energyText } from './energy.ts'
import { type Box, CARD_H, CARD_W, handLimit, previewPlace } from '../../shared/layout.ts'
import type { Link } from '../../shared/messages.ts'
import type { CardFront } from '../../shared/types.ts'
import { options, setOption } from './options.ts'
import { fetchPicture } from './textures.ts'

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
export type MenuItem = [label: string, run: (() => void) | MenuItem[], key?: string] | Row
/** A line with minus and plus, which stays open so it can be pressed several times. */
export interface Row { label: string; minus: () => void; plus: () => void }

/** What a name in the chat shows, beside the element it belongs to. It goes away with that element. */
let shownBy: Element | null = null
export function linkPreview(f: CardFront | null, by: Element | null = null) { if (f) { shownBy = by; showPreview(f, '', by?.getBoundingClientRect()) } else if (shownBy) { shownBy = null; showPreview(null) } }
/** A text whose cards and mechanics show what they are when you point at them. */
function withLinks(text: string, links: Link[]): (Node | string)[] {
  let end = 0
  return [...links.flatMap(l => {
    let timer = 0; const before = text.slice(end, l.at); end = l.at + l.n
    const a = el('span', { className: 'link', textContent: text.slice(l.at, end), onmouseenter: () => { timer = window.setTimeout(() => linkPreview(l.front, a), 120) }, onmouseleave: () => { clearTimeout(timer); if (shownBy === a) linkPreview(null) } })
    return [before, a]
  }), text.slice(end)]
}

/** Old lines fade away and come back while the chat field is in use. */
export function log(text: string, who?: { name: string; color?: string }, chat = false, kind = '', links: Link[] = []) {
  const li = el('li', { className: `${chat ? 'said' : ''} ${kind}` })
  if (who?.name) { const b = el('b', { textContent: who.name }); if (who.color) b.style.setProperty('--who', who.color); li.append(b, chat ? ': ' : text.startsWith(':') ? '' : ' ') }
  li.append(...withLinks(text, links))
  const list = $('log'); list.append(li)
  while (list.children.length > 80) list.firstChild!.remove()
  list.scrollTop = list.scrollHeight
  if (shownBy && !shownBy.isConnected) linkPreview(null)
  // Not while somebody reads a card in it.
  const fade = () => { if (li.matches(':hover')) setTimeout(fade, 3000); else li.classList.add('old') }; setTimeout(fade, chat ? 60_000 : 30_000)
}
export const clearLog = () => { $('log').replaceChildren(); if (shownBy && !shownBy.isConnected) linkPreview(null) }

/** Lets the player drag the corner of the chat, or move it with the arrow keys. A double click sets it back. */
function resizableChat() {
  const chat = $('chat'), list = $('log'), grip = $('grip')
  const newest = () => { list.scrollTop = list.scrollHeight }
  const show = () => { for (const [i, name] of ['--chat-w', '--chat-h'].entries()) { const n = options.chat?.[i]; if (n) chat.style.setProperty(name, `${n}px`); else chat.style.removeProperty(name) } }
  const size = (w: number, h: number) => { options.chat = [Math.round(Math.max(180, Math.min(innerWidth - 48, w))), Math.round(Math.max(60, Math.min(innerHeight - 150, h)))]; show() }
  const keep = () => setOption('chat', options.chat)
  let from: { x: number; y: number; w: number; h: number } | null = null
  // Without this a click would leave the keyboard on the corner, or take it from the chat field.
  grip.onmousedown = e => e.preventDefault()
  grip.onpointerdown = e => { if (e.button) return; grip.setPointerCapture(e.pointerId); from = { x: e.clientX, y: e.clientY, w: chat.offsetWidth, h: list.offsetHeight } }
  grip.onpointermove = e => { if (from && (e.clientX !== from.x || e.clientY !== from.y)) size(from.w + from.x - e.clientX, from.h + e.clientY - from.y) }
  grip.onlostpointercapture = () => { if (from) { from = null; keep() } }
  grip.ondblclick = () => { options.chat = null; show(); keep() }
  grip.onkeydown = e => {
    const by = ({ ArrowLeft: [20, 0], ArrowRight: [-20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] } as Record<string, [number, number]>)[e.key]; if (!by) return
    e.preventDefault(); e.stopPropagation(); size(chat.offsetWidth + by[0], list.offsetHeight + by[1]); keep()
  }
  // The newest line stays just above the field, whatever changes the height.
  new ResizeObserver(newest).observe(list); chat.addEventListener('focusout', newest)
  show()
}
resizableChat()
export function hint(text: string | null) { const b = $('hint'); b.hidden = !text; b.textContent = text ?? '' }
export function banner(text: string | null) { const b = $('banner'); b.hidden = !text; b.textContent = text ?? '' }
export const picturesLeft = (n: number) => { $('left').textContent = n ? `${n} ${n === 1 ? 'picture' : 'pictures'} of your cards still to come` : '' }

/** A window over the table. Keys typed in it do not reach the table. */
export function dialog(title: string, ...content: (Node | string)[]): HTMLDialogElement {
  const d = el('dialog', { ariaLabel: title }, el('header', { className: 'row' }, el('h2', { textContent: title }), el('button', { type: 'button', textContent: 'Close', onclick: () => d.close() })), ...content)
  d.addEventListener('keydown', e => e.stopPropagation()); d.addEventListener('close', () => d.remove())
  // A press on the padding, the scroll bar or the space around the window all have the window as their target, so the place decides.
  // Both ends of the click have to be outside, as selecting text may end there.
  const outside = (e: MouseEvent) => { const r = d.getBoundingClientRect(); return e.target === d && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) }
  let began = false
  d.addEventListener('pointerdown', e => { began = outside(e) }); d.addEventListener('click', e => { if (began && outside(e)) d.close() })
  document.body.append(d); d.showModal(); return d
}

const menu = $('menu')
// The browser's own menu only opens in text fields, for pasting, and on links. Windows asks for it when the button is let go,
// and by then something else may be under the pointer: our menu, a window that just opened, or whatever the mouse was moved to. So both places count.
// A chat that opens moves its field away from the pointer, and the menu would be that of a chat line. So it opens after that.
let from: Element | null = null
const native = (e: Element) => !!e.closest('input:not([type=checkbox], [type=range]), textarea, a')
addEventListener('mousedown', e => { from = e.button === 2 ? e.target as Element : null; $('chat').classList.toggle('still', !!from?.matches('#say:not(:focus)')) }, true)
addEventListener('contextmenu', e => { const at = e.target as Element; if (!native(at) || !native(from ?? at)) e.preventDefault(); from = null; setTimeout(() => $('chat').classList.remove('still')) }, true)
export const closeMenu = () => { menu.hidden = true }
export function openMenu(x: number, y: number, title: string, items: MenuItem[]) {
  const h = document.createElement('h2'); h.textContent = title
  menu.replaceChildren(h, ...items.map(item => {
    if (!Array.isArray(item)) return el('div', { className: 'row' }, el('span', { textContent: item.label }), el('button', { textContent: '−', ariaLabel: `${item.label} minus 1`, onclick: item.minus }), el('button', { textContent: '+', ariaLabel: `${item.label} plus 1`, onclick: item.plus }))
    const [label, run, key] = item, b = document.createElement('button'); b.role = 'menuitem'; b.textContent = label
    const more = Array.isArray(run) ? '›' : key; if (more) { const k = document.createElement('kbd'); k.textContent = more; b.append(k) }
    b.onclick = () => { if (Array.isArray(run)) openMenu(x, y, label.replace('…', ''), [['‹ Back', () => openMenu(x, y, title, items)], ...run]); else { closeMenu(); run() } }
    return b
  }))
  menu.hidden = false; menu.scrollTop = 0
  const r = menu.getBoundingClientRect()
  menu.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`; menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`
}
addEventListener('pointerdown', e => { if (!menu.contains(e.target as Node)) closeMenu() }, true)

const preview = $('preview')
let shown: CardFront | null = null, told = '', aside = false, placed = { x: 0, y: 0 }
/** The card whose picture stays up while a menu is open for it: its front, and where its disc lies on the screen. */
let pinned: { front: CardFront; card: Box | null } | null = null
const sameBox = (a: Box | null, b: Box | null) => a === b || (!!a && !!b && a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom)
/** Shows the picture of a card for as long as its menu is open, wherever the pointer is. `null` unpins it and hides the preview. A call that changes nothing does no work. */
export function pinPreview(f: CardFront | null, card: Box | null = null) {
  if (!f) { if (pinned) { pinned = null; present(null) } return }
  if (pinned?.front === f) { if (!sameBox(pinned.card, card)) { pinned.card = card; placePreview(card) } return }
  pinned = { front: f, card }; present(f, '', card)
}
/** Callers that hover or pick other cards change nothing while a card is pinned. */
export function showPreview(f: CardFront | null, more = '', card: Box | null = null) { if (!pinned) present(f, more, card) }
/** `card` is where the card lies on the screen, which the preview then keeps clear of. */
function present(f: CardFront | null, more = '', card: Box | null = null) {
  if (f === shown && more === told) { if (f) placePreview(card); return }
  const had = shown?.url; shown = f; told = more; preview.hidden = !f
  if (!f) { aside = false; return }
  // A card that changed, such as by damage, comes as a new object with the same picture, which then stays.
  const img = preview.querySelector('img')!, wanted = () => shown?.url === f.url; if (!f.url || f.url !== had) img.hidden = true
  if (f.url && f.url !== had) fetchPicture(f.url, wanted).then(r => { if (wanted() && r.ok) { img.src = f.url; img.hidden = false; fitPreview() } }, () => {})
  preview.querySelector('b')!.textContent = f.name; preview.querySelector('p')!.replaceChildren(...(more ? [more + '\n'] : []), ...energyText(f.text, f.energyIcons))
  preview.querySelector('.explained')!.textContent = (f.explained ?? []).join('\n'); placePreview(card)
}
/** The width beside or below the chat, and the least on the left: the CSS default. */
const oldWidth = (w: number) => Math.min(330, w * 0.26)
/** The sizes of the preview for what it shows now, kept while that and the window stay as they are: the left place's width and height, and the height at the old width. */
let sized: { key: string; homeW: number; homeH: number; awayH: number } | null = null
/** Counts the picture before it is there, so that the preview does not move when it arrives. */
function placePreview(card: Box | null) {
  const text = preview.querySelector('div')!, chat = $('chat').getBoundingClientRect(), win = { width: innerWidth, height: innerHeight }
  const key = [shown?.url, shown?.name, shown?.text, (shown?.explained ?? []).join(), told, win.width, win.height, chat.left].join('|')
  if (sized?.key !== key) sized = { key, ...sizesOf(text, win, chat.left) }
  const old = oldWidth(win.width), hand = handLimit(win.width / win.height, win.height)
  const to = previewPlace({ window: win, width: old, height: sized.awayH, home: { width: sized.homeW, height: sized.homeH }, hand, card, chat, aside, at: placed })
  aside = to.aside; placed = { x: to.x, y: to.y }; preview.style.setProperty('--x', `${to.x}px`); preview.style.setProperty('--y', `${to.y}px`); preview.style.setProperty('--w', `${to.width}px`); preview.style.setProperty('--h', `${to.bottom - to.y}px`); fitPreview()
}
/** The height the preview has at a width: the text as it wraps there at 13px, the picture in the card's shape if there is one, and the padding. */
function heightAt(text: HTMLElement, width: number) {
  preview.style.setProperty('--w', `${width}px`); text.style.fontSize = '13px'
  return text.offsetHeight + (shown?.url ? (width - 16) * CARD_H / CARD_W : 0) + 16
}
/** The left place takes the widest whole width that fits from the top to the hand, from the old width up to 40% of the window, never into the chat. With a text too long for the old width it keeps that, and the picture gets smaller. */
function sizesOf(text: HTMLElement, win: { width: number; height: number }, chatLeft: number) {
  const old = oldWidth(win.width), room = handLimit(win.width / win.height, win.height) - 12, cap = Math.max(old, Math.min(win.width * 0.4, chatLeft - 24))
  const fits = (w: number) => heightAt(text, w) <= room
  // Finds the widest that fits, where `a` fits and `b` may not. Taller pictures go with wider ones, so this is a search by halves.
  const widest = (a: number, b: number) => { while (a < b) { const m = Math.ceil((a + b) / 2); if (fits(m)) a = m; else b = m - 1 } return a }
  const homeW = shown?.url && fits(old) ? widest(old, cap) : old
  const homeH = heightAt(text, homeW), awayH = heightAt(text, old)
  return { homeW, homeH, awayH }
}
/** Nobody can scroll here, so long text gets smaller until it fits. The picture has given up some of its room before. */
function fitPreview() { const text = preview.querySelector('div')!; for (let size = 13; size >= 8; size -= 0.5) { text.style.fontSize = `${size}px`; if (preview.scrollHeight <= preview.clientHeight) break } }

export function selectionBox(x0: number, y0: number, x1: number, y1: number) {
  const b = $('box'); b.hidden = false
  Object.assign(b.style, { left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` })
}
export const hideBox = () => { $('box').hidden = true }
/** Where an empty hand takes the cards you drag, as `handOnScreen` gives it. `over` while they would go there. */
export function showHandPlace(area: { half: number; top: number } | null, over = false) {
  const b = $('handplace'); b.hidden = !area; if (!area) return
  b.classList.toggle('over', over); Object.assign(b.style, { left: `${(1 - area.half) * 50}%`, width: `${area.half * 100}%`, height: `${(area.top + 1) * 50}%` })
}

/** Asks for a text or number. Nothing happens when the window is closed. */
export function ask(title: string, value: string, done: (text: string) => void, more: Record<string, unknown> = {}): HTMLDialogElement {
  const input = el('input', { value, ariaLabel: title, ...more }), form = el('form', { className: 'row' }, input, el('button', { className: 'main', textContent: 'OK' })), d = dialog(title, form)
  form.onsubmit = e => { e.preventDefault(); done(input.value); d.close() }; input.select(); return d
}
/** Buttons at the top. A button with a list opens it below itself. */
export function toolbar(items: MenuItem[]) {
  $('bar').replaceChildren(...items.flatMap(item => {
    if (!Array.isArray(item)) return []
    const [label, run, key] = item
    return [el('button', { textContent: Array.isArray(run) ? `${label} ▾` : label, title: key ? `Key: ${key}` : '', onclick: (e: Event) => { const b = e.currentTarget as HTMLElement, r = b.getBoundingClientRect(); if (Array.isArray(run)) openMenu(r.left, r.bottom + 6, label, run); else run(); b.blur() } })]
  }))
}
export function toggleHelp(rows: [string, string][]) {
  const h = $('help'); h.hidden = !h.hidden
  const dl = document.createElement('dl')
  for (const [k, v] of rows) { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; dl.append(a, b) }
  h.replaceChildren(dl)
}
export const fps = (text: string) => { $('fps').textContent = text }
