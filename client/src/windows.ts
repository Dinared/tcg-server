import type { SavedGame, SeenCard } from '../../shared/messages.ts'
import type { CardFront, FoundCard } from '../../shared/types.ts'
import { HAND, sharedName, TABLE } from '../../shared/zones.ts'
import { deckChooser } from './editor.ts'
import type { RemoteGame } from './game.ts'
import { cardFigure, pictureLoader } from './library.ts'
import { isNativeClient, options, setOption, sound } from './options.ts'
import { fetchPicture } from './pictures.ts'
import { dialog, el } from './ui.ts'
import type { Speech } from './speech.ts'
import type { Music } from './music.ts'
import type { Voice } from './voice.ts'

/** Load a deck at the table, or go and build one. */
export function deckWindow(game: RemoteGame, build: () => void) {
  const pool = el('textarea', { rows: 5, placeholder: '2 Card Name\n1 Another Card', ariaLabel: 'Full card pool' })
  const again = game.player(game.me)?.deck, d = dialog('Load a deck', el('div', { className: 'row' }, el('button', { textContent: 'Build or change a deck', onclick: () => { d.close(); build() } }), ...(again ? [el('button', { textContent: `Start again with "${again}"`, onclick: () => { game.send({ do: 'restart' }); d.close() } })] : [])),
    ...(game.room.cardPools ? [el('details', {}, el('summary', { textContent: 'Draft or Sealed pool (optional)' }),
      el('p', { className: 'note', textContent: 'Paste your full pool before choosing a deck. Unused cards go into your sideboard. Leave blank to load just the deck.' }), pool)] : []),
    deckChooser(game.room.plugin, (name, text) => { game.send({ do: 'deck', name, text, pool: pool.value.trim() || undefined }); d.close() }), el('p', { className: 'note', textContent: 'This replaces all of your cards at this table.' }))
}

/** Look through a pile, or only its top. In your own you can pick cards and send them somewhere, in the order you click them. */
export function pileWindow(game: RemoteGame, title: string, cards: SeenCard[], own: string | null, toTable: (ids: string[], up: boolean, reveal: boolean, seen: SeenCard[]) => void, part = false) {
  const chosen: string[] = [], grid = el('div', { className: 'grid' }), bar = el('div', { className: 'row wrap' }), note = el('p', { className: 'note' }), show = el('input', { type: 'checkbox' }), revealing = el('label', { className: 'row' }, show, 'Reveal moving cards: everybody briefly sees what you move somewhere else, also in the chat')
  const d = dialog(title, ...(own ? [bar, revealing] : []), note, grid), look = pictureLoader(d), figures = new Map<string, HTMLElement>()
  const count = () => {
    note.textContent = `${figures.size} ${figures.size === 1 ? 'card' : 'cards'}, the top one first${own ? `. ${chosen.length ? `${chosen.length} chosen; number 1 will lie on top` : 'Click cards in the order you want them'}` : ''}`
    for (const b of bar.querySelectorAll('button')) b.disabled = !chosen.length && !b.dataset.always
    for (const [id, f] of figures) { const n = chosen.indexOf(id) + 1; f.ariaPressed = String(n > 0); f.dataset.n = n ? String(n) : '' }
  }
  const act = (f: (ids: string[]) => void) => () => { const ids = chosen.splice(0); if (!ids.length) return; f(ids); for (const id of ids) { figures.get(id)?.remove(); figures.delete(id) } count(); if (!figures.size) d.close() }
  for (const c of [...cards].reverse()) {
    const f = cardFigure(c.front); figures.set(c.id, f); grid.append(f); look.observe(f)
    if (own) { f.tabIndex = 0; f.role = 'button'; f.onclick = () => { const at = chosen.indexOf(c.id); if (at < 0) chosen.push(c.id); else chosen.splice(at, 1); count() }; f.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f.click() } } }
  }
  if (own) {
    const to = (label: string, f: (ids: string[]) => void) => el('button', { textContent: label, onclick: act(f) }), pile = (i: string[], zone: string, at: 'top' | 'bottom' = 'top') => game.toPile([...i].reverse(), zone, at, show.checked)
    bar.append(to('To the table', i => toTable(i, true, show.checked, cards)), to('Face down', i => toTable(i, false, show.checked, cards)), ...game.room.zones.filter(z => z.key !== own).map(z => to(z.key === HAND ? 'To hand' : `To ${z.label}`, i => pile(i, z.key))), to(part ? 'Back on top' : 'To the top', i => pile(i, own)), to(part ? 'Back to the bottom' : 'To the bottom', i => pile(i, own, 'bottom')))
    const mix = el('button', { textContent: 'Shuffle and close', onclick: () => { game.shuffle(own); d.close() } }); mix.dataset.always = 'yes'; bar.append(mix)
  }
  count()
}

/** Moves a number of cards from one end of a pile, without looking at them. */
export function moveWindow(game: RemoteGame, zone: string, title: string, most: number, free: (n: number) => { x: number; z: number }[]) {
  const { deck, zones } = game.room, name = (z: (typeof zones)[number]) => (z.key === HAND ? 'your hand' : z.shared ? `the ${sharedName(z)}` : z.label)
  const goals = [...zones].sort((a, b) => Number(a.key === zone) - Number(b.key === zone)).flatMap((z): [typeof z, 'top' | 'bottom' | ''][] => (z.key === deck || z.key === zone ? [[z, 'top'], [z, 'bottom']] : [[z, '']]))
  const n = el('input', { type: 'number', min: '1', max: String(most), value: String(Math.min(most, 3)), required: true, className: 'small', ariaLabel: 'How many cards' })
  const pick = el('select', { ariaLabel: 'From where' }, new Option('top', 'top'), new Option('bottom', 'bottom'), new Option('random', 'random'))
  const to = el('select', { ariaLabel: 'Where to' }, new Option('the table, face up', 'up'), new Option('the table, face down', 'down'), ...goals.map(([z, at], i) => new Option(`${at ? `the ${at} of ` : ''}${name(z)}`, String(i))))
  const show = el('input', { type: 'checkbox' }), form = el('form', {}, el('div', { className: 'row wrap' }, 'Move', n, pick, 'cards to', to), el('label', { className: 'row' }, show, 'Reveal moving cards: everybody briefly sees them, also in the chat'), el('button', { className: 'main', textContent: 'Move' }))
  // Where nearly all of them go.
  const usual = goals.findIndex(([z]) => z.key === game.room.discard); if (usual >= 0) to.value = String(usual)
  const d = dialog(`Move cards from ${title}`, form); n.select()
  form.onsubmit = e => {
    e.preventDefault(); const k = Math.max(1, Math.min(most, Math.round(Number(n.value)) || 1)), goal = goals[Number(to.value)], base = { do: 'transfer' as const, from: zone, pick: pick.value as 'top' | 'bottom' | 'random', n: k, reveal: show.checked }
    game.send(goal ? { ...base, to: goal[0].key, at: goal[1] || 'top', up: true } : { ...base, to: TABLE, at: 'top', up: to.value === 'up', spots: free(k) }); d.close()
  }
}

/** Cards that are revealed while they move: they appear for a few seconds and go by themselves. */
export function passing(by: string, from: string, cards: CardFront[]) {
  const MOST = 10, box = el('aside', { className: 'passing', popover: 'manual', role: 'status' }, el('p', { textContent: `${by} reveals ${cards.length === 1 ? 'a card' : `${cards.length} cards`} from ${from}${cards.length > MOST ? `, the first ${MOST} are shown` : ''}` }))
  box.append(el('div', {}, ...cards.slice(0, MOST).map(c => {
    const f = cardFigure(c)
    fetchPicture(c.url, () => box.isConnected).then(r => { if (r.ok) f.querySelector('.face')!.replaceChildren(el('img', { src: c.url, alt: '' })) }, () => {}); return f
  })))
  // Above open windows too, below earlier ones that are still there.
  document.body.append(box); const others = [...document.querySelectorAll('.passing')].slice(0, -1); box.style.top = `${others.length ? others.at(-1)!.getBoundingClientRect().bottom + 8 : 96}px`; box.showPopover()
  const gone = () => { box.classList.add('old'); setTimeout(() => box.remove(), 500) }
  box.onclick = gone; setTimeout(gone, 3000 + 500 * Math.min(MOST, cards.length))
}

/** Cards somebody shows. */
export function shownWindow(by: string, from: string, cards: CardFront[]) {
  const grid = el('div', { className: 'grid' }), d = dialog(`${by} shows ${from || (cards.length === 1 ? 'a card' : `${cards.length} cards`)}`, grid), look = pictureLoader(d)
  for (const c of [...cards].reverse()) { const f = cardFigure(c); grid.append(f); look.observe(f) }
}

/** Make a card out of nothing: a token your deck needs, or any other card of the game. */
export function spawnWindow(game: RemoteGame, free: (n: number) => { x: number; z: number }[]) {
  const search = el('input', { type: 'search', placeholder: 'Search all cards, for example: type:token soldier', ariaLabel: 'Search cards' }), n = el('input', { type: 'number', min: '1', max: '50', value: '1', ariaLabel: 'How many', className: 'small' })
  const grid = el('div', { className: 'grid' }), note = el('p', { className: 'note' }), blank = el('button', { textContent: 'Blank card with this name', onclick: () => { if (search.value.trim()) make({ name: search.value.trim() }) } })
  const d = dialog('Make a card or token', el('div', { className: 'row' }, search, el('label', { className: 'row' }, 'How many', n), blank), note, grid), look = pictureLoader(d)
  const make = (what: { card?: number; name?: string }) => { game.send({ do: 'spawn', ...what, at: free(Math.max(1, Math.min(50, Math.round(Number(n.value)) || 1))) }); d.close() }
  const show = (cards: FoundCard[], text: string) => {
    note.textContent = text; look.disconnect()
    grid.replaceChildren(...cards.map(c => { const f = cardFigure(c.front, c.set); f.tabIndex = 0; f.role = 'button'; f.onclick = () => make({ card: c.id }); f.onkeydown = e => { if (e.key === 'Enter') f.click() }; look.observe(f); return f }))
  }
  let own: FoundCard[] = [], asked = 0
  const mine = () => show(own, own.length ? 'What the cards in your deck can make. Click one to put it on the table, or search for something else.' : 'Search for a card and click it to put it on the table.')
  const find = async () => {
    const q = search.value.trim(), turn = ++asked; blank.hidden = !q; if (!q) return mine()
    const r = await fetch(`/api/cards?plugin=${encodeURIComponent(game.room.plugin)}&q=${encodeURIComponent(q)}`).then(x => x.json() as Promise<{ total: number; cards: FoundCard[] }>).catch(() => null)
    if (turn === asked && r) show(r.cards, `${r.total} ${r.total === 1 ? 'card' : 'cards'}${r.total > r.cards.length ? `, the first ${r.cards.length} are shown` : ''}`)
  }
  let timer = 0; search.oninput = () => { clearTimeout(timer); timer = window.setTimeout(() => void find(), 200) }
  blank.hidden = true; mine(); void game.tokens().then(l => { own = l; if (!search.value) mine() })
}

const saidKey = (plugin: string) => `chat ${plugin}`
/** The buttons below the chat field: your own, or those of the plugin. */
export function canned(game: RemoteGame): string[] {
  const own = localStorage.getItem(saidKey(game.room.plugin)), known = own === null ? game.room.chat : own.split('\n')
  return known.map(l => l.trim()).filter(Boolean)
}
export function optionsWindow(game: RemoteGame, changed: () => void, look: () => void, voice: Voice, speech: Speech, music: Music) {
  const check = (label: string, k: 'snap' | 'auto' | 'drop') => { const i = el('input', { type: 'checkbox', checked: options[k], onchange: () => setOption(k, i.checked) }); return el('label', { className: 'row' }, i, label) }
  const volume = el('input', { type: 'range', min: '0', max: '100', value: String(options.volume * 100), onchange: () => { setOption('volume', Number(volume.value) / 100); sound('gamechat') } })
  const tunes = el('input', { type: 'range', min: '0', max: '100', value: String(options.music * 100), oninput: () => { setOption('music', Number(tunes.value) / 100); music.volume() } })
  const voices = el('input', { type: 'range', min: '0', max: '100', value: String(options.voices * 100), oninput: () => { setOption('voices', Number(voices.value) / 100); voice.volume() } })
  const aloud = el('input', { type: 'range', min: '0', max: '100', value: String(options.aloud * 100), oninput: () => { setOption('aloud', Number(aloud.value) / 100); speech.volume() } })
  const clean = el('input', { type: 'checkbox', checked: options.clean, onchange: () => { setOption('clean', clean.checked); void voice.renew() } })
  const mic = el('select', { onchange: () => { setOption('mic', mic.value as typeof options.mic); voice.mode() } }, new Option('Always open, V mutes', 'open'), new Option('Push to talk: only while V is held', 'push')); mic.value = options.mic
  const lines = el('textarea', { rows: 10, value: canned(game).join('\n'), ariaLabel: 'Chat buttons, one per line' })
  const quality = el('select', { onchange: () => { setOption('quality', quality.value as typeof options.quality); look() } }, ...(isNativeClient() ? [new Option('RTX: Vulkan ray-traced lighting and shadows', 'rtx')] : []), new Option('Very high: the other tables move in every frame', 'veryhigh'), new Option('High', 'high'), new Option('Medium: less sharp, for slower computers', 'medium'), new Option('Low: no shadows and no other tables either', 'low')); quality.value = !isNativeClient() && options.quality === 'rtx' ? 'veryhigh' : options.quality
  const adaptive = el('input', { type: 'checkbox', checked: options.adaptive, onchange: () => { setOption('adaptive', adaptive.checked); look() } })
  const calm = el('input', { type: 'checkbox', checked: options.calm, onchange: () => { setOption('calm', calm.checked); look() } })
  const heads = el('input', { type: 'checkbox', checked: options.hideHeads, onchange: () => { setOption('hideHeads', heads.checked); look() } })
  const holograms = el('input', { type: 'checkbox', checked: options.holograms, onchange: () => { setOption('holograms', holograms.checked); look() } })
  const sprites = el('input', { type: 'checkbox', checked: options.sprites, onchange: () => { setOption('sprites', sprites.checked); look() } })
  const auras = el('input', { type: 'checkbox', checked: options.auras, onchange: () => { setOption('auras', auras.checked); look() } })
  const others = el('input', { type: 'checkbox', checked: options.others, onchange: () => { setOption('others', others.checked); look() } })
  // Who only watches moves no cards and writes nothing.
  const plays = game.me >= 0, d = dialog('Options', el('label', { className: 'row' }, 'Graphics', quality),
    el('label', { className: 'row' }, adaptive, 'Lower resolution automatically when the frame rate drops (except on Low)'),
    el('label', { className: 'row' }, calm, 'Less movement: cards, dice and people go straight to where they end up'), el('label', { className: 'row' }, holograms, 'Show the art of cards as holograms over the table'), el('label', { className: 'row' }, sprites, 'Figures on cards: stand a picture of each creature on its card, where there is one'), el('label', { className: 'row' }, others, 'Show other tables in the background, where matches are played again'), el('label', { className: 'row' }, heads, 'Hide the heads of people who watch. You still hear them'), el('label', { className: 'row' }, 'Sounds', volume), el('label', { className: 'row' }, 'Music', tunes), el('label', { className: 'row' }, 'Voices of the others', voices), el('label', { className: 'row' }, 'Messages read aloud (/tts)', aloud), el('label', { className: 'row' }, 'Microphone', mic), el('label', { className: 'row' }, clean, 'Take noise such as fans and keyboards out of my microphone'), ...(plays ? [...(game.room.ours?.limits ? [el('label', { className: 'row' }, auras, 'Green light around the cards that you can play, attack with or use an ability of now')] : []), check('Cards snap to a grid when you put them down', 'snap'), check('Run the scripts of a card by themselves when you play it, where the card asks for that', 'auto'), ...(game.room.ours ? [check('Dropping a card onto another one attaches or evolves it, when it is that kind of card', 'drop')] : []),
    el('h3', { textContent: 'Chat buttons' }), el('p', { className: 'note', textContent: 'One per line. A line may also be a command such as /draw 7, or several like /roll d20; /say Good luck' }), lines,
    el('div', { className: 'row' }, el('button', { textContent: 'Save the buttons', onclick: () => { localStorage.setItem(saidKey(game.room.plugin), lines.value); changed(); d.close() } }), el('button', { textContent: 'Use those of the plugin', onclick: () => { localStorage.removeItem(saidKey(game.room.plugin)); changed(); d.close() } }))] : []))
}

let savesOpen: HTMLDialogElement | null = null
/** Games put aside under a name. Also useful as a start position to go back to. */
export function savesWindow(game: RemoteGame, saves: SavedGame[]) {
  savesOpen?.close()
  const name = el('input', { placeholder: 'Name', required: true, maxLength: 60, ariaLabel: 'Name of the saved game' }), form = el('form', { className: 'row' }, name, el('button', { className: 'main', textContent: 'Save the game as it is now' }))
  form.onsubmit = e => { e.preventDefault(); const n = name.value.trim(); if (n && (!saves.some(s => s.name === n) || confirm(`Replace "${n}"?`))) game.send({ do: 'save', name: n }) }
  const d = savesOpen = dialog('Saved games', form, el('p', { className: 'note', textContent: 'Going back needs everybody to agree. Each player gets the cards of their seat again.' }), el('div', { className: 'decks' }, ...saves.map(s => el('div', { className: 'row' },
    el('span', {}, el('b', { textContent: s.name }), el('br'), el('small', { textContent: `${new Date(s.at).toLocaleString()} · ${s.players.join(', ')}` })), el('button', { textContent: 'Go back to it', onclick: () => { d.close(); game.send({ do: 'propose', what: 'load', name: s.name }) } }),
    ...(game.host === game.me ? [el('button', { textContent: 'Delete', ariaLabel: `Delete ${s.name}`, onclick: () => { if (confirm(`Delete "${s.name}"?`)) game.send({ do: 'unsave', name: s.name }) } })] : [])))))
}
export function passwordWindow(game: RemoteGame) {
  const p = el('input', { type: 'password', maxLength: 100, autocomplete: 'off', required: true, ariaLabel: 'New password' }), form = el('form', { className: 'row' }, p, el('button', { className: 'main', textContent: 'Set it' }))
  const d = dialog('Password of this table', el('p', { className: 'note', textContent: 'Only people who are new here have to know it, also to watch. Everyone who sits here already can always come back.' }), form, ...(game.locked ? [el('button', { textContent: 'Take the password away', onclick: () => { game.send({ do: 'password', password: '' }); d.close() } })] : []))
  form.onsubmit = e => { e.preventDefault(); game.send({ do: 'password', password: p.value }); d.close() }
}
