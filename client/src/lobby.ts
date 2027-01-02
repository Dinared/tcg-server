import type { Profile } from '../../shared/messages.ts'
import { setPassword } from './game.ts'
import { openLibrary } from './library.ts'
import { openNativeHostDialog } from './nativeHostUi.ts'
import { getNativeHost } from './nativeRenderer.ts'
import { profileForm } from './profile.ts'
import { el } from './ui.ts'

const page = document.getElementById('lobby')!
interface Recent { id: string; plugin: string; at: number }
const recent = (): Recent[] => { try { return JSON.parse(localStorage.getItem('tables') ?? '[]') as Recent[] } catch { return [] } }
export function remember(id: string, plugin: string) { localStorage.setItem('tables', JSON.stringify([{ id, plugin, at: Date.now() }, ...recent().filter(r => r.id !== id)].slice(0, 8))) }
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

interface GameEntry { id: string; mode?: string; title?: string; cards?: number }
/** The start page: a new table, or back to an earlier one. */
export async function lobby() {
  page.hidden = false
  const game = el('select', { ariaLabel: 'Game' }), note = el('p', { className: 'note', role: 'status' })
  let catalog: GameEntry[] = []
  const password = el('input', { type: 'password', maxLength: 100, autocomplete: 'off', placeholder: 'none', title: 'New people at your table then have to know it' })
  const form = profileForm(() => void create(), 'Open a new table', [el('label', {}, 'Game', game), el('label', {}, 'Password', password)])
  const create = async () => {
    const picked = catalog.find(g => g.id === game.value)
    const r = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ game: game.value, plugin: game.value, ...(picked?.mode ? { mode: picked.mode } : {}), password: password.value }) }).catch(() => null), b = await r?.json().catch(() => null) as { id?: string; error?: string } | null
    if (b?.id) setPassword(b.id, password.value)
    if (b?.id) location.href = `/t/${b.id}?sit`; else note.textContent = b?.error ?? 'The server does not answer'
  }
  const old = recent()
  page.replaceChildren(el('main', {}, el('h1', { textContent: 'Card table' }), form, note,
    ...(old.length ? [el('h2', { textContent: 'Your tables' }), el('ul', {}, ...old.map(t => el('li', {}, el('a', { href: `/t/${t.id}` }, title(t.plugin)), ` ${new Date(t.at).toLocaleString()}`)))] : []),
    el('p', {}, el('button', { textContent: 'Cards and plugins', onclick: () => openLibrary(game.value) }),
      ...(getNativeHost() ? [' ', el('button', { textContent: 'Desktop host & server', onclick: () => openNativeHostDialog() })] : []))))
  for (let last = ''; ;) {
    const games = await fetch('/api/games').then(r => r.json() as Promise<GameEntry[]>).catch(() => []), now = games.map(g => `${g.mode ?? 'card'}:${g.id}`).join()
    if (now !== last) { const was = game.value; last = now; catalog = games; game.replaceChildren(...games.map(g => new Option(g.title ?? title(g.id), g.id, false, g.id === was))) }
    form.querySelector<HTMLButtonElement>('.main')!.disabled = !games.length; note.textContent = games.length ? '' : 'The server is installing the card plugins…'
    if (games.length) return
    await new Promise(ok => setTimeout(ok, 1500))
  }
}

/** What someone sees who opens a link to a table they do not sit at yet. Who only watches has a name and a portrait too. */
export async function askToJoin(id: string): Promise<{ profile: Profile; watch: boolean } | 'none'> {
  const r = await fetch(`/api/rooms/${id}`).catch(() => null)
  page.hidden = false
  if (!r?.ok) { page.replaceChildren(el('main', {}, el('h1', { textContent: r ? 'This table does not exist' : 'The server does not answer' }), el('p', {}, el('a', { href: '/' }, 'To the start page')))); return 'none' }
  const room = await r.json() as { plugin: string; locked: boolean; playersOnly: boolean; players: Profile[] }
  return new Promise(ok => {
    const password = el('input', { type: 'password', maxLength: 100, autocomplete: 'off', required: true, ariaLabel: 'Password of the table' })
    let watch = false
    const finish = (profile: Profile) => { if (room.locked && password.value) setPassword(id, password.value); page.hidden = true; page.replaceChildren(); ok({ profile, watch }) }
    const form = profileForm(p => finish(p), 'Sit down', room.locked ? [el('label', {}, 'Password', password)] : [], room.players.map(p => p.color))
    page.replaceChildren(el('main', {}, el('h1', { textContent: `${title(room.plugin)} table` }), el('p', { textContent: room.locked ? 'This table has a password. Ask whoever sent you the link' : room.players.length ? `At the table: ${room.players.map(p => p.name).join(', ')}` : 'Nobody sits here yet' }),
      form, el('p', {}, room.playersOnly ? 'This table is for players only, so nobody can watch.' : el('button', { textContent: 'Only watch', title: 'You fly around as a head with your portrait, and hear those who talk', onclick: () => { watch = true; form.requestSubmit(); watch = false } }))))
  })
}
