import type { CardFront } from '../../shared/types.ts'
import { fetchPicture } from './textures.ts'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
export type MenuItem = [label: string, run: () => void, key?: string]

export function log(text: string) {
  const li = document.createElement('li'); li.textContent = text
  const list = $('log'); list.append(li)
  while (list.children.length > 8) list.firstChild!.remove()
  setTimeout(() => li.classList.add('old'), 9000); setTimeout(() => li.remove(), 9700)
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

export function toolbar(items: MenuItem[], scenes: [string, string][], current: string, pick: (s: string) => void) {
  const sel = document.createElement('select'); sel.ariaLabel = 'Scene'
  for (const [v, l] of scenes) sel.add(new Option(l, v, false, v === current))
  sel.onchange = () => pick(sel.value)
  $('bar').replaceChildren(sel, ...items.map(([label, run, key]) => {
    const b = document.createElement('button'); b.textContent = label; if (key) b.title = `Key: ${key}`
    b.onclick = () => { run(); b.blur() }
    return b
  }))
}
export function toggleHelp(rows: [string, string][]) {
  const h = $('help'); h.hidden = !h.hidden
  const dl = document.createElement('dl')
  for (const [k, v] of rows) { const a = document.createElement('dt'), b = document.createElement('dd'); a.textContent = k; b.textContent = v; dl.append(a, b) }
  h.replaceChildren(dl)
}
export const fps = (text: string) => { $('fps').textContent = text }
