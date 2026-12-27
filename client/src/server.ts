import type { AdminStatus } from '../../shared/types.ts'
import { el } from './ui.ts'

const size = (n: number) => (n > 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n > 1e6 ? `${Math.round(n / 1e6)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`)
/** The page for whoever runs the server: disk use, tables and backups. */
export function makeServer(): { page: HTMLElement; show(): Promise<void> } {
  const say = el('p', { className: 'note', role: 'status' }), body = el('div'), page = el('section', { hidden: true, className: 'server' }, say, body)
  async function post(what: object, done: string) {
    const r = await fetch('/api/admin', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(what) }).catch(() => null), b = await r?.json().catch(() => null) as { error?: string; tables?: number } | null
    await show(); say.textContent = r?.ok ? b?.tables === undefined ? done : `${b.tables} ${b.tables === 1 ? 'table is' : 'tables are'} back` : b?.error ?? 'The server does not answer'
  }
  async function show() {
    if (!body.children.length) say.textContent = 'Counting…'
    const r = await fetch('/api/admin').catch(() => null); if (!r?.ok) { say.textContent = 'Only for the host, at the computer that runs the server'; body.replaceChildren(); return }
    const s = await r.json() as AdminStatus, row = (...c: (Node | string)[]) => el('tr', {}, ...c.map(q => el('td', {}, q))); say.textContent = ''
    const plugins = s.use.flatMap(u => /^(.+): pictures and files$/.exec(u.label)?.[1] ?? [])
    body.replaceChildren(
      el('h3', { textContent: 'Disk' }), el('table', {}, ...s.use.map(u => {
        const id = /^(.+): pictures and files$/.exec(u.label)?.[1], tables = s.tables.filter(t => t.plugin === id).length
        return row(u.label, size(u.size), u.shared > 1e6 ? `${size(u.shared)} of it shared with Lackey` : '', id && plugins.length > 1 ? el('button', { textContent: 'Remove this game', disabled: !!tables, title: tables ? 'Delete its tables first' : '', onclick: () => { if (confirm(`Remove ${id} with all its cards and pictures from this server? Pictures in your Lackey folder stay there.`)) void post({ plugin: id }, `${id} is removed`) } }) : '')
      }), row('Free', size(s.free), '', '')),
      el('h3', { textContent: `Tables: ${s.tables.length}` }), el('p', { className: 'note', textContent: s.days ? `Tables nobody opened for ${s.days} days are deleted by themselves` : 'Old tables are kept until you delete them' }),
      el('table', {}, ...s.tables.map(t => row(el('a', { href: `/t/${t.id}` }, t.plugin), t.players.join(', ') || 'nobody yet', t.here ? `${t.here} here now` : new Date(t.used).toLocaleString(), t.locked ? 'password' : '', size(t.size), el('button', { textContent: 'Delete', ariaLabel: `Delete the ${t.plugin} table of ${t.players.join(', ') || 'nobody'}`, onclick: () => { if (confirm(`Delete this ${t.plugin} table${t.players.length ? ` of ${t.players.join(', ')}` : ''}, with its saved games?${t.here ? ' People are playing there now.' : ''}`)) void post({ table: t.id }, 'The table is deleted') } })))),
      el('h3', { textContent: 'Backups' }), el('p', { className: 'note', textContent: 'Tables, saved games and shared pictures. Made every day; the newest ten are kept, in the folder data/backups.' }), el('button', { textContent: 'Back up now', onclick: () => void post({ backup: true }, 'Done') }),
      el('table', {}, ...s.backups.map(b => row(b.replace(/ (\d\d)-(\d\d)-(\d\d)$/, ' $1:$2:$3'), el('button', { textContent: 'Bring back deleted tables', onclick: () => void post({ putBack: b }, '') })))))
  }
  return { page, show }
}
