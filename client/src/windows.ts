import type { SeenCard } from '../../shared/messages.ts'
import { HAND } from '../../shared/zones.ts'
import type { RemoteGame } from './game.ts'
import { cardFigure, pictureLoader } from './library.ts'
import { dialog, el } from './ui.ts'

const nice = (file: string) => file.replace(/\.dek$/, '').split('/').map(p => p.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())).join(' / ')

/** Choose a deck: one that comes with the plugin, a file from this computer, or a pasted list. */
export async function deckWindow(game: RemoteGame) {
  const search = el('input', { type: 'search', placeholder: 'Search the decks that come with the game', ariaLabel: 'Search decks' }), list = el('div', { className: 'decks' })
  const file = el('input', { type: 'file', accept: '.dek,.txt', hidden: true }), paste = el('textarea', { rows: 6, placeholder: '4 Lightning Bolt\n20 Mountain\nSideboard:\n2 Smash to Smithereens', ariaLabel: 'Deck list' })
  const load = (name: string, from: { text?: string; file?: string }) => { game.send({ do: 'deck', name, ...from }); d.close() }
  const again = game.player(game.me)?.deck
  const d = dialog('Load a deck', el('div', { className: 'row' }, el('button', { textContent: 'Open a .dek file', onclick: () => file.click() }), ...(again ? [el('button', { textContent: `Start again with "${again}"`, onclick: () => { game.send({ do: 'restart' }); d.close() } })] : []), file),
    search, list, el('details', {}, el('summary', { textContent: 'Paste a list' }), paste, el('button', { textContent: 'Load this list', onclick: () => { if (paste.value.trim()) load('Pasted deck', { text: paste.value }) } })),
    el('p', { className: 'note', textContent: 'This replaces all of your cards at this table.' }))
  file.onchange = async () => { const f = file.files?.[0]; if (f && f.size < 250_000) load(f.name.replace(/\.\w+$/, ''), { text: await f.text() }) }
  const all = await fetch(`/api/rooms/${game.id}/decks`).then(r => r.json() as Promise<string[]>).catch(() => [])
  const show = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean), hits = all.filter(f => words.every(w => nice(f).toLowerCase().includes(w)))
    list.replaceChildren(...hits.slice(0, 200).map(f => el('button', { textContent: nice(f), onclick: () => load(nice(f).split(' / ').at(-1)!, { file: f }) })))
    if (!hits.length) list.append(el('p', { className: 'note', textContent: all.length ? 'No deck with that name' : 'This game comes without decks' }))
  }
  search.oninput = show; show()
}

/** Look through a pile. In your own you can pick cards and send them somewhere. */
export function pileWindow(game: RemoteGame, title: string, cards: SeenCard[], own: string | null, toTable: (ids: string[], up: boolean) => void) {
  const chosen = new Set<string>(), grid = el('div', { className: 'grid' }), bar = el('div', { className: 'row wrap' }), note = el('p', { className: 'note' })
  const d = dialog(title, ...(own ? [bar] : []), note, grid), look = pictureLoader(d), figures = new Map<string, HTMLElement>()
  const count = () => { note.textContent = `${figures.size} ${figures.size === 1 ? 'card' : 'cards'}, the top one first${own ? `. ${chosen.size ? `${chosen.size} chosen` : 'Click cards to choose them'}` : ''}`; for (const b of bar.querySelectorAll('button')) b.disabled = !chosen.size && !b.dataset.always }
  const act = (f: (ids: string[]) => void) => () => { const ids = [...chosen]; if (!ids.length) return; f(ids); for (const id of ids) { figures.get(id)?.remove(); figures.delete(id) } chosen.clear(); count() }
  for (const c of [...cards].reverse()) {
    const f = cardFigure(c.front); figures.set(c.id, f); grid.append(f); look.observe(f)
    if (own) { f.tabIndex = 0; f.role = 'button'; f.onclick = () => { if (!chosen.delete(c.id)) chosen.add(c.id); f.ariaPressed = String(chosen.has(c.id)); count() }; f.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f.click() } } }
  }
  if (own) {
    const to = (label: string, f: (ids: string[]) => void) => el('button', { textContent: label, onclick: act(f) })
    bar.append(to('To the table', i => toTable(i, true)), to('Face down', i => toTable(i, false)), ...game.room.zones.filter(z => z.key !== own).map(z => to(z.key === HAND ? 'To hand' : `To ${z.label}`, i => game.toPile(i, z.key))), to('To the top', i => game.toPile(i, own)), to('To the bottom', i => game.toPile(i, own, 'bottom')))
    const mix = el('button', { textContent: 'Shuffle and close', onclick: () => { game.shuffle(own); d.close() } }); mix.dataset.always = 'yes'; bar.append(mix)
  }
  count()
}
