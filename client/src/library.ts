import type { CardFront, PluginStatus } from '../../shared/types.ts'
import { makeServer } from './server.ts'
import { makeEditor } from './editor.ts'
import { fetchPicture } from './pictures.ts'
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
  const f = el('figure', { title: [front.text, ...front.explained ?? []].join('\n') }, el('div', { className: 'face' }, el('span', { textContent: front.name })), el('figcaption', {}, front.name, el('small', { textContent: note })))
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

/** What the library can do for the table it was opened at. */
export interface AtTable { play(name: string, text: string): void; zones: { key: string; label: string }[]; pack(title: string, zone: string): void }
export type Page = 'cards' | 'packs' | 'plugins' | 'server'

/** Search cards, build decks, open packs, and see to the plugins they come from. */
export function openLibrary(game: string, table: AtTable | null = null, first: Page = 'cards') {
  if (box.open) return
  let plugin = game, status: Status = { host: false, waiting: 0, plugins: [] }
  const pick = el('select', { ariaLabel: 'Game' }), list = el('div'), url = el('input', { type: 'url', placeholder: 'http://…/updatelist.txt', required: true, ariaLabel: 'Address of an update list' }), say = el('p', { className: 'note', role: 'status' })
  const add = el('form', { className: 'row' }, url, el('button', { textContent: 'Install' })), manage = el('section', { hidden: true }, list, add, say)
  const editor = makeEditor(box, table, () => { box.close() }), server = makeServer(), tabs: [Page, string, HTMLElement][] = [['cards', 'Cards and decks', editor.cards], ['packs', 'Booster packs', editor.packs], ['plugins', 'Plugins', manage], ['server', 'Server', server.page]]
  const buttons = tabs.map(([key, label]) => el('button', { textContent: label, onclick: () => show(key) }))
  const show = (page: Page) => { tabs.forEach(([key, , p], i) => { p.hidden = key !== page; buttons[i].ariaPressed = String(key === page) }); if (page === 'server') void server.show() }
  box.replaceChildren(el('header', { className: 'row' }, ...buttons, pick, el('button', { textContent: 'Close', onclick: () => box.close() })), ...tabs.map(t => t[2]))
  const post = async (body: object) => {
    const r = await fetch('/api/plugins', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null)
    say.textContent = r?.ok ? '' : ((await r?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'The server does not answer'
    await refresh(); return !!r?.ok
  }
  const loading = new Set<string>()
  function draw() {
    const ready = status.plugins.filter(p => p.cards)
    if (ready.map(p => p.id).join() !== [...pick.options].map(o => o.value).join()) { pick.replaceChildren(...ready.map(p => new Option(p.id, p.id, false, p.id === plugin))); if (!ready.some(p => p.id === plugin) && ready[0]) plugin = ready[0].id; if (ready.length) void editor.open(plugin) }
    const open = new Set([...list.querySelectorAll('details[open]')].map(d => (d as HTMLElement).dataset.url)), focus = (document.activeElement as HTMLElement | null)?.dataset.key
    list.replaceChildren(...status.plugins.map(p => {
      const { total, have, missing } = p.pictures, left = total - have - missing, notes = p.warnings.length
      const row = el('article', {}, el('h3', { textContent: p.id || 'New plugin' }), el('p', { className: 'note' }, p.busy ? `${p.busy.text}${p.busy.of ? `: ${p.busy.done} of ${p.busy.of}` : ''}…` : p.date ? `Version ${p.date}, checked ${new Date(p.checked).toLocaleString()}` : p.url))
      if (p.error) row.append(el('p', { className: 'bad', textContent: p.error }))
      if (p.message) row.append(el('p', { textContent: p.message }))
      if (p.cards) row.append(el('p', {}, `${number(p.cards)} cards. ${number(have)} of ${number(total)} pictures are here${missing ? `, ${number(missing)} cannot be found` : ''}.`))
      if (p.news) row.append(el('p', { textContent: `${number(p.news.cards)} of the cards are newer than the plugin or missing in it${p.news.previews ? `, ${number(p.news.previews)} of them not out yet` : ''}. They come from ${p.news.from}, checked ${new Date(p.news.checked).toLocaleString()}.` }))
      if (p.news?.error) row.append(el('p', { className: 'bad', textContent: `The newest cards could not be checked: ${p.news.error}` }))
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
    add.hidden = buttons[3].hidden = !status.host
  }
  let last = ''
  async function refresh() {
    const r = await fetch('/api/plugins').catch(() => null); if (!r?.ok) return
    const text = await r.text(); if (text === last) return
    last = text; status = JSON.parse(text) as Status; draw()
  }
  pick.onchange = () => { plugin = pick.value; void editor.open(plugin) }
  add.onsubmit = e => { e.preventDefault(); void post({ update: url.value.trim() }).then(ok => { if (ok) url.value = '' }) }
  show(first); box.showModal(); tabs.find(t => t[0] === first)![2].querySelector('input')?.focus(); void refresh(); timer = window.setInterval(refresh, 1500)
}
