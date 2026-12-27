import { type Deck, parseDeck, writeDeck, writeList } from '../../shared/lackey/files.ts'
import type { DeckAnswer, EditorCard, EditorInfo } from '../../shared/types.ts'
import { type AtTable, cardFigure, pictureLoader } from './library.ts'
import { fetchPicture } from './textures.ts'
import { dialog, el } from './ui.ts'

const number = (n: number) => n.toLocaleString('en'), MOST = 400_000
const api = (what: string, plugin: string, more: Record<string, string> = {}) => `/api/editor/${what}?${new URLSearchParams({ plugin, ...more })}`
async function ask<T>(url: string, body?: object): Promise<T & { error?: string; status: number }> {
  const r = await fetch(url, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null), b = await r?.json().catch(() => null) as T | null
  return { ...(b ?? {} as T), status: r?.status ?? 0, ...(r?.ok ? {} : { error: (b as { error?: string } | null)?.error ?? 'The server does not answer' }) }
}

// ---- Decks kept in this browser, as deck files.
const key = (plugin: string) => `decks ${plugin}`
const kept = (plugin: string): Record<string, string> => { try { return JSON.parse(localStorage.getItem(key(plugin)) ?? '{}') as Record<string, string> } catch { return {} } }
const keep = (plugin: string, decks: Record<string, string>) => { try { localStorage.setItem(key(plugin), JSON.stringify(decks)); return true } catch { return false } }
/** The deck that was being built when the page was last open. */
const drafted = (plugin: string) => { try { return JSON.parse(localStorage.getItem(`draft ${plugin}`) ?? 'null') as { name: string; saved: string; text: string } | null } catch { return null } }
const nice = (file: string) => file.replace(/\.dek$/, '').split('/').map(p => p.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase())).join(' / ')

/** All decks there are to choose from: kept here, with the game, from a file, or pasted. */
export function deckChooser(plugin: string, chosen: (name: string, text: string) => void): HTMLElement {
  const search = el('input', { type: 'search', placeholder: 'Search decks', ariaLabel: 'Search decks' }), list = el('div', { className: 'decks' }), file = el('input', { type: 'file', accept: '.dek,.txt', hidden: true }), note = el('p', { className: 'bad', role: 'alert' })
  const paste = el('textarea', { rows: 6, placeholder: '4 Lightning Bolt\n20 Mountain\nSideboard:\n2 Smash to Smithereens', ariaLabel: 'Deck list' })
  file.onchange = async () => { const f = file.files?.[0]; if (!f) return; if (f.size > MOST) note.textContent = 'That file is too large for a deck'; else chosen(f.name.replace(/\.\w+$/, ''), await f.text()) }
  let from: { plugin: string[] } = { plugin: [] }
  const fetchDeck = async (f: string) => { const r = await ask<{ text: string }>(api('deck', plugin, { file: f })); if (r.error) note.textContent = r.error; else chosen(nice(f).split(' / ').at(-1)!, r.text) }
  const show = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean), fits = (n: string) => words.every(w => n.toLowerCase().includes(w)), own = kept(plugin)
    const part = (title: string, names: [string, () => void, (() => void)?][]) => {
      const hits = names.filter(n => fits(n[0])); return hits.length ? [el('h3', { textContent: title }), ...hits.slice(0, 200).map(([n, go, forget]) => (forget ? el('div', { className: 'row' }, el('button', { textContent: n, onclick: go }), el('button', { textContent: 'Delete', ariaLabel: `Delete ${n}`, onclick: forget })) : el('button', { textContent: n, onclick: go })))] : []
    }
    list.replaceChildren(
      ...part('Kept in this browser', Object.keys(own).sort((a, b) => a.localeCompare(b)).map(n => [n, () => chosen(n, own[n]), () => { if (confirm(`Delete "${n}" from this browser?`)) { const all = kept(plugin); delete all[n]; keep(plugin, all); show() } }])),
      ...part('With the game', from.plugin.map(f => [nice(f), () => void fetchDeck(f)])))
    if (!list.children.length) list.append(el('p', { className: 'note', textContent: search.value ? 'No deck with that name' : 'There are no decks yet' }))
  }
  search.oninput = show; show(); void ask<typeof from>(api('decks', plugin)).then(r => { if (!r.error) { from = r; show() } })
  return el('div', {}, el('div', { className: 'row' }, search, el('button', { textContent: 'Open a file', onclick: () => file.click() }), file), note, list,
    el('details', {}, el('summary', { textContent: 'Paste a list' }), paste, el('button', { textContent: 'Use this list', onclick: () => { if (paste.value.trim()) chosen('Pasted deck', paste.value) } })))
}

interface Line { n: number; card: EditorCard }
/** The pages of the library where cards are searched, decks are built and packs are opened. */
export function makeEditor(box: HTMLDialogElement, table: AtTable | null, leave: () => void) {
  let plugin = '', info: EditorInfo = { columns: [], formats: [], zones: ['Deck'], packs: [] }, zones: { name: string; cards: Line[] }[] = [], into = 0, total = 0, from = 0, asked = 0, opened = 0
  /** The line whose card is about to get another picture. */
  let swap: { zone: number; line: Line } | null = null, illegal = new Set<string>(), saved = ''

  // ---- Searching.
  const search = el('input', { type: 'search', placeholder: 'Search cards. The filters below write themselves in here', ariaLabel: 'Search cards' }), format = el('select', { ariaLabel: 'Format' }), one = el('input', { type: 'checkbox', checked: true }), oneLabel = el('label', { className: 'row' }, one, 'One printing of each')
  const column = el('select', { ariaLabel: 'Column' }), test = el('select', { ariaLabel: 'Comparison' }, new Option('contains', ':'), new Option('is', '='), new Option('is at least', '>='), new Option('is at most', '<='), new Option('does not contain', '-')), values = el('datalist', { id: 'column-values' }), value = el('input', { ariaLabel: 'Value', placeholder: 'value' })
  value.setAttribute('list', 'column-values')
  const filter = el('form', { className: 'row wrap filter' }, column, test, value, values, el('button', { textContent: 'Add filter' }), format, oneLabel)
  const found = el('p', { className: 'note', role: 'status' }), grid = el('div', { className: 'grid' }), more = el('button', { textContent: 'Show more', hidden: true }), look = pictureLoader(box)
  column.onchange = () => values.replaceChildren(...(info.columns.find(c => c.name === column.value)?.values ?? []).map(v => new Option(v, v)))
  filter.onsubmit = e => {
    e.preventDefault(); const v = value.value.trim().replaceAll('"', ''); if (!v) return
    const name = column.value.replace(/[^\p{L}\p{N}_#.]/gu, ''), op = test.value; search.value = `${search.value.trim()} ${op === '-' ? '-' : ''}${name}${op === '-' ? ':' : op}${/\s/.test(v) || !v ? `"${v}"` : v}`.trim(); value.value = ''; void find()
  }
  let typing = 0; search.oninput = () => { swap = null; clearTimeout(typing); typing = window.setTimeout(() => void find(), 180) }
  format.onchange = () => { void find(); void check() }; one.onchange = () => void find(); more.onclick = () => void find(true)

  const counts = (id: number) => zones.reduce((n, z) => n + z.cards.reduce((k, l) => k + (l.card.id === id ? l.n : 0), 0), 0)
  function figure(c: EditorCard): HTMLElement {
    const f = cardFigure(c.front, c.preview ? `${c.set}, out ${new Date(`${c.preview}T12:00`).toLocaleDateString()}` : c.set); if (c.preview) f.classList.add('preview'); f.tabIndex = 0; f.role = 'button'; f.dataset.id = String(c.id); f.dataset.n = String(counts(c.id) || '')
    f.onclick = () => { if (swap) { const { zone, line } = swap, n = line.n; swap = null; put(zone, line.card, -n); put(zone, c, n); search.value = ''; void find() } else put(into, c, 1) }
    f.oncontextmenu = e => { e.preventDefault(); put(into, c, -1) }; f.onkeydown = e => { if (e.key === 'Enter' || e.key === '+') { e.preventDefault(); f.click() } else if (e.key === '-') put(into, c, -1) }
    f.onpointerenter = () => show(c); look.observe(f); return f
  }
  async function find(next = false) {
    const mine = ++asked; from = next ? from : 0
    const got = await ask<{ total: number; cards: EditorCard[] }>(`/api/cards?${new URLSearchParams({ plugin, q: search.value, from: String(from), format: format.value, ...(one.checked && !swap ? { one: '' } : {}) })}`)
    if (mine !== asked) return
    if (got.error) { found.textContent = 'This plugin is not ready yet'; grid.replaceChildren(); more.hidden = true; return }
    if (!next) { look.disconnect(); grid.replaceChildren(); for (const f of draw.children) look.observe(f) }
    total = got.total; from += got.cards.length; more.hidden = from >= total
    found.textContent = swap ? `Click the picture you want for ${swap.line.card.front.name}` : total ? `${number(total)} ${total === 1 ? 'card' : 'cards'}. Click one to add it to ${zones[into]?.name ?? 'the deck'}, right-click to take one out` : 'No cards found. Try fewer words, or only the start of a word'
    grid.append(...got.cards.map(figure))
  }

  // ---- The deck.
  const name = el('input', { ariaLabel: 'Name of the deck', placeholder: 'Name of the deck', maxLength: 80 }), body = el('div', { className: 'lines' }), say = el('p', { className: 'note', role: 'status' }), problems = el('p', { className: 'bad' }), big = el('img', { className: 'big', alt: '', hidden: true })
  const plain = (): Deck & { game: string } => ({ game: plugin, zones: zones.map(z => ({ name: z.name, cards: z.cards.map(l => ({ name: l.card.front.name, set: l.card.set, image: l.card.image, count: l.n })) })) }), size = () => zones.reduce((n, z) => n + z.cards.reduce((k, l) => k + l.n, 0), 0)
  let wanted = ''
  function show(c: EditorCard) { wanted = c.front.url; fetchPicture(wanted, () => wanted === c.front.url && box.open).then(r => { if (wanted === c.front.url) { big.hidden = !r.ok; if (r.ok) big.src = c.front.url } }, () => {}) }
  function put(zone: number, c: EditorCard, by: number) {
    const z = zones[zone]; if (!z) return
    const l = z.cards.find(q => q.card.id === c.id); if (l) l.n = Math.min(999, l.n + by); else if (by > 0) z.cards.push({ n: Math.min(999, by), card: c })
    z.cards = z.cards.filter(q => q.n > 0); changed()
  }
  /** By kind of card, then by name. */
  const kind = (c: EditorCard) => c.front.kind ?? (c.front.text.split('\n')[0] ?? '').split(/ [-—–] /)[0]
  function lines() {
    body.replaceChildren(...zones.flatMap((z, i) => {
      const n = z.cards.reduce((k, l) => k + l.n, 0), kinds = new Map<string, number>(); for (const l of z.cards) kinds.set(kind(l.card), (kinds.get(kind(l.card)) ?? 0) + l.n)
      const head = el('button', { className: 'zone', ariaPressed: String(i === into), title: 'New cards go here', onclick: () => { into = i; lines(); void find() } }, `${z.name}: ${n}`)
      return [head, ...(kinds.size > 1 ? [el('p', { className: 'note', textContent: [...kinds].filter(([k]) => k.length < 24).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, m]) => `${k || 'other'} ${m}`).join(' · ') })] : []),
        ...[...z.cards].sort((a, b) => kind(a.card).localeCompare(kind(b.card)) || a.card.front.name.localeCompare(b.card.front.name)).map(l => {
          const button = (t: string, label: string, go: () => void) => el('button', { textContent: t, ariaLabel: `${label}: ${l.card.front.name}`, title: label, onclick: go })
          const move = el('select', { ariaLabel: `More for ${l.card.front.name}`, title: 'Move it, or choose another picture' }, new Option('⋯', ''), ...zones.flatMap((q, k) => (k === i ? [] : [new Option(`One to ${q.name}`, `1 ${k}`), new Option(`All to ${q.name}`, `${l.n} ${k}`)])), new Option('Other picture…', 'swap'))
          move.onchange = () => {
            if (move.value === 'swap') { swap = { zone: i, line: l }; search.value = `name="${l.card.front.name.replaceAll('"', '')}"`; return void find() }
            const [k, to] = move.value.split(' ').map(Number); put(i, l.card, -k); put(to, l.card, k)
          }
          const row = el('div', { className: `line${illegal.has(l.card.front.name) ? ' bad' : ''}` }, button('−', 'One less', () => put(i, l.card, -1)), el('b', { textContent: String(l.n) }), button('+', 'One more', () => put(i, l.card, 1)), el('span', { textContent: l.card.front.name, title: l.card.front.text }), move)
          row.onpointerenter = () => show(l.card); return row
        })]
    }))
    for (const f of [...grid.children, ...draw.children] as HTMLElement[]) f.dataset.n = String(counts(Number(f.dataset.id)) || '')
    play.disabled = !size()
  }
  /** Redraws, and remembers the deck being built. */
  function changed() { lines(); say.textContent = ''; try { localStorage.setItem(`draft ${plugin}`, JSON.stringify({ name: name.value, saved, text: size() ? writeDeck(plain()) : '' })) } catch { say.textContent = 'This browser has no room left to remember the deck. Save it as a file' } clearTimeout(checking); checking = window.setTimeout(() => void check(), 400) }
  let checking = 0
  async function check() {
    const names = [...new Set(zones.flatMap(z => z.cards.map(l => l.card.front.name)))], f = format.value, now = plugin
    const r = f && names.length ? await ask<{ illegal: string[]; banned: string[]; single: string[] }>(api('legal', plugin), { format: f, names }) : { illegal: [], banned: [], single: [] }; if (f !== format.value || now !== plugin) return
    const banned = new Set(r.banned ?? []), out = (r.illegal ?? []).filter(n => !banned.has(n)), many = (r.single ?? []).filter(n => zones.reduce((k, z) => k + z.cards.reduce((q, l) => q + (l.card.front.name === n ? l.n : 0), 0), 0) > 1), say = (n: string[], one: string, more: string) => (n.length ? [`${n.length} ${n.length === 1 ? one : more}`] : [])
    illegal = new Set([...(r.illegal ?? []), ...many]); const all = [...say(out, `card is not in ${f}`, `cards are not in ${f}`), ...say([...banned], `is banned in ${f}`, `are banned in ${f}`), ...say(many, 'may be there only once', 'may be there only once each')]
    problems.textContent = all.length ? `${all.join(', ')}. Shown in red` : ''; lines()
  }
  const empty = () => { zones = info.zones.map(n => ({ name: n, cards: [] })); into = 0; illegal = new Set(); saved = '' }
  async function load(title: string, text: string, was = '') {
    const now = plugin, r = await ask<DeckAnswer>(api('read', plugin), { text }); if (now !== plugin) return
    if (r.error) { say.textContent = r.error; return }
    if (r.game && r.game !== plugin && !r.zones.some(z => z.cards.length)) { say.textContent = `That is a deck for ${r.game}`; return }
    empty(); for (const z of r.zones) { const to = zones.find(q => q.name.toLowerCase() === z.name.toLowerCase()); if (to) to.cards = z.cards; else zones.push(z) }
    name.value = title; saved = was; changed(); void find(); if (r.missing.length) say.textContent = `Not found: ${r.missing.slice(0, 12).join(', ')}${r.missing.length > 12 ? ` and ${r.missing.length - 12} more` : ''}`
  }
  const lose = () => !size() || saved === writeDeck(plain()) || confirm('The deck you are building is not saved. Go on without it?')
  const button = (t: string, go: () => void) => el('button', { textContent: t, onclick: go })
  const title = () => { const n = name.value.trim(); if (!n) { say.textContent = 'Give the deck a name first'; name.focus() } else if (!size()) say.textContent = 'There are no cards in this deck yet'; else return n; return null }
  const done = (text: string, t: string) => { saved = t; changed(); say.textContent = text }
  const save = () => {
    const n = title(); if (!n) return; const all = kept(plugin), text = writeDeck(plain()); if (all[n] && all[n] !== text && all[n] !== saved && !confirm(`There is another deck called "${n}" in this browser. Replace it?`)) return
    if (keep(plugin, { ...all, [n]: text })) done('Saved in this browser', text); else say.textContent = 'This browser has no room left. Download the deck as a file instead'
  }
  const download = () => { const n = title(); if (!n) return; const text = writeDeck(plain()), a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/xml' })), download: `${n.replace(/[\\/:*?"<>|]/g, '_')}.dek` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); done('Saved as a file', text) }
  const copy = async () => { const t = writeList(plain()); try { await navigator.clipboard.writeText(t); say.textContent = 'The list is copied' } catch { dialog('The list', el('textarea', { value: t, rows: 16, readOnly: true })) } }
  const play = button('Play with it', () => { table!.play(name.value.trim() || 'New deck', writeDeck(plain())); leave() }); play.className = 'main'; play.hidden = !table
  name.onchange = changed
  const deck = el('aside', { className: 'deck' }, name, el('div', { className: 'row wrap' }, button('New', () => { if (lose()) { empty(); name.value = ''; changed(); void find() } }), button('Open…', () => { if (lose()) { const d = dialog('Open a deck', deckChooser(plugin, (n, t) => { d.close(); void load(n, t, same(t)) })) } }), button('Save', save), button('Download .dek', download), button('Copy list', () => void copy()), play), say, problems, body, big)
  /** A deck opened from a file counts as saved, as long as nothing changes. */
  const same = (t: string) => { try { return /<deck\b/i.test(t) ? writeDeck({ ...parseDeck(t), game: plugin }) : '' } catch { return '' } }

  // ---- Booster packs.
  const packs = el('div', { className: 'packs' }), packSearch = el('input', { type: 'search', placeholder: 'Search packs', ariaLabel: 'Search packs' }), draw = el('div', { className: 'grid' }), about = el('p', { className: 'note', role: 'status' }), after = el('div', { className: 'row wrap' })
  const goal = el('select', { ariaLabel: 'Where packs go' }, new Option('Look at the cards here', ''), ...(table?.zones ?? []).map(z => new Option(`Put them into ${z.label} at the table`, z.key)))
  async function openPack(t: string) {
    if (goal.value) { table!.pack(t, goal.value); about.textContent = `Opened ${t}. The cards are in ${table!.zones.find(z => z.key === goal.value)!.label}`; draw.replaceChildren(); after.replaceChildren(); return }
    const mine = ++opened, r = await ask<{ cards: EditorCard[]; short: number }>(api('pack', plugin), { title: t }); if (mine !== opened) return
    if (r.error) { about.textContent = r.error; return }
    about.textContent = `${t}: ${r.cards.length} cards${r.short ? `. For ${r.short} more the plugin has no fitting card` : ''}. Click a card to add it to the deck`; draw.replaceChildren(...r.cards.map(figure))
    after.replaceChildren(button('Add all to the deck', () => { for (const c of r.cards) put(into, c, 1); about.textContent = `${r.cards.length} cards added to ${zones[into].name}` }), button('Open another', () => void openPack(t)))
  }
  function packList() {
    const words = packSearch.value.toLowerCase().split(/\s+/).filter(Boolean)
    packs.replaceChildren(...info.packs.filter(p => (p.open ? words.every(w => p.title.toLowerCase().includes(w)) : !words.length)).map(p => (p.open ? button(p.title, () => void openPack(p.title)) : el('h3', { textContent: p.title.replaceAll('#', '').trim() }))))
    if (!packs.children.length) packs.append(el('p', { className: 'note', textContent: info.packs.length ? 'No pack with that name' : 'This game comes without booster packs' }))
  }
  packSearch.oninput = packList

  return {
    cards: el('section', { className: 'editor' }, el('div', {}, search, filter, found, grid, more), deck),
    packs: el('section', { className: 'editor packing' }, el('div', {}, packSearch, packs), el('div', {}, ...(table ? [goal] : []), about, after, draw)),
    async open(id: string) {
      plugin = id; info = { columns: [], formats: [], zones: ['Deck'], packs: [] }; swap = null; search.value = ''; draw.replaceChildren(); after.replaceChildren(); about.textContent = ''; empty(); name.value = ''; lines(); packList()
      const r = await ask<EditorInfo>(api('info', id)); if (plugin !== id) return
      if (r.error) { say.textContent = r.error; return }
      info = r; column.replaceChildren(...['Name', 'Set', ...info.columns.map(c => c.name)].map(n => new Option(n, n))); const type = info.columns.find(c => /^type$/i.test(c.name)); if (type) column.value = type.name; column.dispatchEvent(new Event('change'))
      format.replaceChildren(new Option('All formats', ''), ...info.formats.map(f => new Option(f, f))); format.hidden = !info.formats.length; packList(); empty(); lines(); void find()
      const draft = drafted(id)
      if (draft?.text && !size()) await load(draft.name, draft.text, draft.saved)
    },
  }
}
