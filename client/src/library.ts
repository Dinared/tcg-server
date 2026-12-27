import type { CardFront, FoundCard, PluginStatus } from '../../shared/types.ts'
import { fetchPicture } from './textures.ts'
import { el } from './ui.ts'

const box = document.getElementById('library') as HTMLDialogElement
interface Status { host: boolean; waiting: number; plugins: PluginStatus[] }
const number = (n: number) => n.toLocaleString('en')

let timer = 0
box.addEventListener('close', () => clearInterval(timer))
box.addEventListener('click', e => { if (e.target === box) box.close() })
// The table has its own keys, which must not react to what is typed here.
box.addEventListener('keydown', e => e.stopPropagation())

export function cardFigure(front: CardFront, note = ''): HTMLElement {
  const f = el('figure', { title: front.text }, el('div', { className: 'face' }, el('span', { textContent: front.name })), el('figcaption', {}, front.name, el('small', { textContent: note })))
  f.dataset.url = front.url; return f
}
/** Pictures are only asked for once their place in the list is in view. */
export function pictureLoader(root: HTMLDialogElement): IntersectionObserver {
  const seen = new IntersectionObserver(all => {
    for (const { target, isIntersecting } of all) {
      const card = target as HTMLElement; card.dataset.seen = isIntersecting ? 'yes' : ''
      if (!isIntersecting || card.dataset.busy) continue
      card.dataset.busy = 'yes'
      fetchPicture(card.dataset.url!, () => root.open && card.isConnected && !!card.dataset.seen).then(r => {
        if (r.ok) card.querySelector('.face')!.replaceChildren(el('img', { src: card.dataset.url!, alt: '', draggable: false })); else card.querySelector('.face')!.classList.add('missing')
        seen.unobserve(card)
      }, () => { delete card.dataset.busy })
    }
  }, { root, rootMargin: '100px' })
  return seen
}

/** Search all cards, and see to the plugins they come from. */
export function openLibrary(game: string) {
  if (box.open) return
  let plugin = game, status: Status = { host: false, waiting: 0, plugins: [] }, total = 0, from = 0, asked = 0
  const pick = el('select', { ariaLabel: 'Plugin' }), search = el('input', { type: 'search', placeholder: 'Search cards, for example: charizard, or set:BS type:fire', ariaLabel: 'Search cards' })
  const found = el('p', { className: 'note' }), grid = el('div', { className: 'grid' }), more = el('button', { textContent: 'Show more', hidden: true })
  const list = el('div'), url = el('input', { type: 'url', placeholder: 'http://…/updatelist.txt', required: true, ariaLabel: 'Address of an update list' }), say = el('p', { className: 'note', role: 'status' })
  const add = el('form', { className: 'row' }, url, el('button', { textContent: 'Install' }))
  const cards = el('section', {}, el('div', { className: 'row' }, pick, search), found, grid, more), manage = el('section', { hidden: true }, list, add, say)
  const tabs = [['Cards', cards], ['Plugins', manage]] as const
  const buttons = tabs.map(([label, page]) => el('button', { textContent: label, onclick: () => show(page) }))
  const show = (page: HTMLElement) => tabs.forEach(([, p], i) => { p.hidden = p !== page; buttons[i].ariaPressed = String(p === page) })
  box.replaceChildren(el('header', { className: 'row' }, ...buttons, el('button', { textContent: 'Close', onclick: () => box.close() })), cards, manage)

  const inView = pictureLoader(box)

  async function find(next = false) {
    const mine = ++asked; from = next ? from : 0
    const r = await fetch(`/api/cards?${new URLSearchParams({ plugin, q: search.value, from: String(from) })}`).catch(() => null)
    if (mine !== asked) return
    if (!r?.ok) { found.textContent = 'This plugin is not ready yet'; grid.replaceChildren(); more.hidden = true; return }
    const got = await r.json() as { total: number; cards: FoundCard[] }
    if (mine !== asked) return
    if (!next) { inView.disconnect(); grid.replaceChildren() }
    total = got.total; from += got.cards.length; more.hidden = from >= total
    found.textContent = total ? `${number(total)} ${total === 1 ? 'card' : 'cards'}` : 'No cards found. Try fewer words, or only the start of a word'
    for (const c of got.cards) {
      const f = cardFigure(c.front, c.set); grid.append(f); inView.observe(f)
    }
  }
  const post = async (body: object) => {
    const r = await fetch('/api/plugins', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    say.textContent = r?.ok ? '' : ((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The server does not answer'
    await refresh(); return !!r?.ok
  }
  const loading = new Set<string>()
  function draw() {
    const ready = status.plugins.filter(p => p.cards)
    if (ready.map(p => p.id).join() !== [...pick.options].map(o => o.value).join()) { pick.replaceChildren(...ready.map(p => new Option(p.id, p.id, false, p.id === plugin))); if (!ready.some(p => p.id === plugin) && ready[0]) plugin = ready[0].id; void find() }
    const open = new Set([...list.querySelectorAll('details[open]')].map(d => (d as HTMLElement).dataset.url)), focus = (document.activeElement as HTMLElement | null)?.dataset.key
    list.replaceChildren(...status.plugins.map(p => {
      const { total, have, missing } = p.pictures, left = total - have - missing, notes = p.warnings.length
      const row = el('article', {}, el('h3', { textContent: p.id || 'New plugin' }), el('p', { className: 'note' }, p.busy ? `${p.busy.text}${p.busy.of ? `: ${p.busy.done} of ${p.busy.of}` : ''}…` : p.date ? `Version ${p.date}, checked ${new Date(p.checked).toLocaleString()}` : p.url))
      if (p.error) row.append(el('p', { className: 'bad', textContent: p.error }))
      if (p.message) row.append(el('p', { textContent: p.message }))
      if (p.cards) row.append(el('p', {}, `${number(p.cards)} cards. ${number(have)} of ${number(total)} pictures are here${missing ? `, ${number(missing)} cannot be found` : ''}.`))
      if (status.host) {
        const check = el('button', { textContent: p.cards ? 'Check for new cards' : 'Try again', disabled: !!p.busy, onclick: () => void post({ update: p.url }) }); check.dataset.key = `check ${p.url}`
        row.append(el('div', { className: 'row' }, check))
        if (left && p.cards) {
          const on = loading.has(p.id), all = el('button', { textContent: on ? 'Stop downloading all' : `Download all ${number(left)}`, onclick: () => { if (on) loading.delete(p.id); else loading.add(p.id); void post({ pictures: p.id, on: !on }) } })
          all.dataset.key = `all ${p.url}`; row.lastElementChild!.append(all)
        }
      }
      if (notes) { const d = el('details', { open: open.has(p.url) }, el('summary', { textContent: `${notes} ${notes === 1 ? 'note' : 'notes'}` }), el('ul', {}, ...p.warnings.slice(0, 50).map(w => el('li', { textContent: w })))); d.dataset.url = p.url; row.append(d) }
      return row
    }), el('p', { className: 'note', textContent: status.waiting ? `${number(status.waiting)} downloads left, two at a time` : 'Nothing is being downloaded' }))
    if (focus) [...list.querySelectorAll('button')].find(b => b.dataset.key === focus)?.focus()
    add.hidden = !status.host
  }
  let last = ''
  async function refresh() {
    const r = await fetch('/api/plugins').catch(() => null); if (!r?.ok) return
    const text = await r.text(); if (text === last) return
    last = text; status = JSON.parse(text) as Status; draw()
  }
  let typing = 0
  search.oninput = () => { clearTimeout(typing); typing = window.setTimeout(() => void find(), 180) }
  pick.onchange = () => { plugin = pick.value; void find() }
  more.onclick = () => void find(true)
  add.onsubmit = e => { e.preventDefault(); void post({ update: url.value.trim() }).then(ok => { if (ok) url.value = '' }) }
  show(cards); box.showModal(); search.focus(); void refresh(); timer = window.setInterval(refresh, 1500)
}
