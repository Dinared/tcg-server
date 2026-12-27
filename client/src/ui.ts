import type { CardFront } from '../../shared/types.ts'
import { fetchPicture } from './textures.ts'

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e
}
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
export type MenuItem = [label: string, run: () => void, key?: string]

/** Old lines fade away and come back while the chat field is in use. */
export function log(text: string, who?: { name: string; color?: string }, chat = false) {
  const li = el('li', { className: chat ? 'said' : '' })
  if (who?.name) { const b = el('b', { textContent: who.name }); if (who.color) b.style.setProperty('--who', who.color); li.append(b, chat ? ': ' : text.startsWith(':') ? '' : ' ') }
  li.append(text)
  const list = $('log'); list.append(li)
  while (list.children.length > 80) list.firstChild!.remove()
  list.scrollTop = list.scrollHeight
  setTimeout(() => li.classList.add('old'), chat ? 20_000 : 10_000)
}
export const clearLog = () => $('log').replaceChildren()
export function banner(text: string | null) { const b = $('banner'); b.hidden = !text; b.textContent = text ?? '' }
export const picturesLeft = (n: number) => { $('left').textContent = n ? `${n} ${n === 1 ? 'picture' : 'pictures'} of your cards still to come` : '' }

/** A window over the table. Keys typed in it do not reach the table. */
export function dialog(title: string, ...content: (Node | string)[]): HTMLDialogElement {
  const d = el('dialog', { ariaLabel: title }, el('header', { className: 'row' }, el('h2', { textContent: title }), el('button', { type: 'button', textContent: 'Close', onclick: () => d.close() })), ...content)
  d.addEventListener('keydown', e => e.stopPropagation()); d.addEventListener('close', () => d.remove())
  d.addEventListener('pointerdown', e => { if (e.target === d) d.close() })
  document.body.append(d); d.showModal(); return d
}

const menu = $('menu')
export const closeMenu = () => { menu.hidden = true }
export function openMenu(x: number, y: number, title: string, items: MenuItem[]) {
  const h = document.createElement('h2'); h.textContent = title
  menu.replaceChildren(h, ...items.map(([label, run, key]) => {
    const b = document.createElement('button'); b.role = 'menuitem'; b.textContent = label
    if (key) { const k = document.createElement('kbd'); k.textContent = key; b.append(k) }
    b.onclick = () => { closeMenu(); run() }
    return b
  }))
  menu.hidden = false
  const r = menu.getBoundingClientRect()
  menu.style.left = `${Math.min(x, innerWidth - r.width - 8)}px`; menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`
}
addEventListener('pointerdown', e => { if (!menu.contains(e.target as Node)) closeMenu() }, true)

const preview = $('preview')
let shown: CardFront | null = null
export function showPreview(f: CardFront | null, mouseX = 0) {
  if (f === shown) return
  shown = f; preview.hidden = !f
  if (!f) return
  preview.className = mouseX > innerWidth / 2 ? 'left' : 'right'
  const img = preview.querySelector('img')!; img.hidden = true
  fetchPicture(f.url, () => shown === f).then(r => { if (shown === f && r.ok) { img.src = f.url; img.hidden = false } }, () => {})
  preview.querySelector('b')!.textContent = f.name; preview.querySelector('p')!.textContent = f.text
}

export function selectionBox(x0: number, y0: number, x1: number, y1: number) {
  const b = $('box'); b.hidden = false
  Object.assign(b.style, { left: `${Math.min(x0, x1)}px`, top: `${Math.min(y0, y1)}px`, width: `${Math.abs(x1 - x0)}px`, height: `${Math.abs(y1 - y0)}px` })
}
export const hideBox = () => { $('box').hidden = true }

export function toolbar(items: MenuItem[]) {
  $('bar').replaceChildren(...items.map(([label, run, key]) => el('button', { textContent: label, title: key ? `Key: ${key}` : '', onclick: (e: Event) => { run(); (e.currentTarget as HTMLElement).blur() } })))
}
export function toggleHelp(rows: [string, string][]) {
  const h = $('help'); h.hidden = !h.hidden
  const dl = document.createElement('dl')
  for (const [k, v] of rows) { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; dl.append(a, b) }
  h.replaceChildren(dl)
}
export const fps = (text: string) => { $('fps').textContent = text }
