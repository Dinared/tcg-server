import type { Profile } from '../../shared/messages.ts'
import { openLibrary } from './library.ts'
import { profileForm } from './profile.ts'
import { el } from './ui.ts'

const page = document.getElementById('lobby')!
interface Recent { id: string; plugin: string; at: number }
const recent = (): Recent[] => { try { return JSON.parse(localStorage.getItem('tables') ?? '[]') as Recent[] } catch { return [] } }
export function remember(id: string, plugin: string) { localStorage.setItem('tables', JSON.stringify([{ id, plugin, at: Date.now() }, ...recent().filter(r => r.id !== id)].slice(0, 8))) }
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** The start page: a new table, or back to an earlier one. */
export async function lobby() {
  page.hidden = false
  const game = el('select', { ariaLabel: 'Game' }), note = el('p', { className: 'note', role: 'status' })
  const form = profileForm(() => void create(), 'Open a new table', [el('label', {}, 'Game', game)])
  const create = async () => {
    const r = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ plugin: game.value }) }).catch(() => null), b = await r?.json().catch(() => null) as { id?: string; error?: string } | null
    if (b?.id) location.href = `/t/${b.id}?sit`; else note.textContent = b?.error ?? 'The server does not answer'
  }
  const old = recent()
  page.replaceChildren(el('main', {}, el('h1', { textContent: 'Card table' }), form, note,
    ...(old.length ? [el('h2', { textContent: 'Your tables' }), el('ul', {}, ...old.map(t => el('li', {}, el('a', { href: `/t/${t.id}` }, title(t.plugin)), ` ${new Date(t.at).toLocaleString()}`)))] : []),
    el('p', {}, el('button', { textContent: 'Cards and plugins', onclick: () => openLibrary(game.value) }))))
  for (let last = ''; ;) {
    const games = await fetch('/api/games').then(r => r.json() as Promise<{ id: string }[]>).catch(() => []), now = games.map(g => g.id).join()
    if (now !== last) { const was = game.value; last = now; game.replaceChildren(...games.map(g => new Option(title(g.id), g.id, false, g.id === was))) }
    form.querySelector<HTMLButtonElement>('.main')!.disabled = !games.length; note.textContent = games.length ? '' : 'The server is installing the card plugins…'
    if (games.length) return
    await new Promise(ok => setTimeout(ok, 1500))
  }
}

/** What someone sees who opens a link to a table they do not sit at yet. Null means they only want to watch. */
export async function askToJoin(id: string): Promise<Profile | null | 'none'> {
  const r = await fetch(`/api/rooms/${id}`).catch(() => null)
  page.hidden = false
  if (!r?.ok) { page.replaceChildren(el('main', {}, el('h1', { textContent: r ? 'This table does not exist' : 'The server does not answer' }), el('p', {}, el('a', { href: '/' }, 'To the start page')))); return 'none' }
  const room = await r.json() as { plugin: string; players: Profile[] }
  return new Promise(ok => {
    const finish = (p: Profile | null) => { page.hidden = true; page.replaceChildren(); ok(p) }
    page.replaceChildren(el('main', {}, el('h1', { textContent: `${title(room.plugin)} table` }), el('p', { textContent: room.players.length ? `At the table: ${room.players.map(p => p.name).join(', ')}` : 'Nobody sits here yet' }),
      profileForm(p => finish(p), 'Sit down', [], room.players.map(p => p.color)), el('p', {}, el('button', { textContent: 'Only watch', onclick: () => finish(null) }))))
  })
}
