import { action, parseLine, type Context as Lines, type Local } from '../../../../shared/commands.ts'
import { CARD_H, CARD_W, opposingMatsLayout, toSeat, toTable } from '../../../../shared/layout.ts'
import { lifeStat, lostLife, type MusicPong, type MusicSnapshot, type PlayerInfo, type Proposal, type RoomInfo, type SavedGame, type SeenCard, type ToClient, type ToServer, unnamed, WATCHERS } from '../../../../shared/messages.ts'
import { type Button, buttonsFor, type Done, type Field, homePlaces, isOn, pileButtons, PLAIN, press, tokenPlaces } from '../../../../shared/ours.ts'
import type { CardView, Gaze, RollResult } from '../../../../shared/types.ts'
import { HAND, seatOf, SHARED, sharedName, TABLE } from '../../../../shared/zones.ts'
import { ActionPanel } from '../../actionPanel.ts'
import { bumpSound, readyKiss } from '../../bumpSound.ts'
import { cry } from '../../cry.ts'
import type { Change, RemoteGame } from '../../game.ts'
import { connect } from '../../input.ts'
import { openLibrary, type Page } from '../../library.ts'
import { suggestions } from '../../mentions.ts'
import { mood, Music } from '../../music.ts'
import { openNativeHostDialog } from '../../nativeHostUi.ts'
import { getNativeHost } from '../../nativeRenderer.ts'
import { TableMusicRollout } from '../../musicRollout.ts'
import type { MusicTrace } from '../../musicTrace.ts'
import { options, setOption, sound } from '../../options.ts'
import { profileForm } from '../../profile.ts'
import { questionBox } from '../../question.ts'
import { RadialMenu } from '../../radialMenu.ts'
import { Shy } from '../../reach.ts'
import { Speech } from '../../speech.ts'
import type { TableRenderer } from '../../tableRenderer.ts'
import { NEUTRAL, themeAgainst } from '../../themes.ts'
import { ask, clearLog, dialog, el, log, type MenuItem, pinPreview, showPreview, toggleHelp, toolbar } from '../../ui.ts'
import { Voice } from '../../voice.ts'
import { canned, deckWindow, optionsWindow, passwordWindow, pileWindow, savesWindow, spawnWindow } from '../../windows.ts'

const $ = (id: string) => document.getElementById(id)!
const GAZE_MS = 100, REACH_MS = 100

/** Mounts the card-table UI and game orchestration behind a `TableRenderer`. */
export function startCardTable(
  game: RemoteGame,
  info: RoomInfo,
  renderer: TableRenderer,
  adaptive: boolean,
  share: (id: string, kind: 'portrait' | 'mat', key?: string) => void,
  trace?: MusicTrace,
) {
  const canvas = $('table') as HTMLCanvasElement, me = game.me, watching = me < 0
  const seats = opposingMatsLayout.seats(10)
  let linked = true
  const shine = () => { renderer.setAuras(game.playable) }
  const look = () => {
    renderer.applyOptions()
    document.body.classList.toggle('calm', options.calm)
    shine()
  }
  look()
  const drawMarks = () => {
    const at = new Map(game.views().filter(c => c.zone === TABLE).map(c => [c.id, c]))
    renderer.setMarks(game.info.arrows, s => game.player(s)?.color ?? '#ffd36b', id => at.get(id) ?? null)
  }

  /** Those you do not want to hear, until you close the page. A seat can go to somebody else, who is then heard. */
  const quiet = new Set<string>(), whose = (seat: number) => game.watchers.find(w => w.seat === seat)?.id ?? `seat ${seat}`
  const sendAway = (name: string, id: string, more = ''): MenuItem => ['Send away…', () => { if (confirm(`Send ${name} away? ${more}They can neither watch nor sit down here until this table has been empty for a while.`)) game.send({ do: 'sendaway', id }) }]
  /** What can be done about one person, apart from the game. */
  const personMenu = (seat: number): MenuItem[] => {
    const id = whose(seat), who = game.person(seat), off = quiet.has(id); if (!who || seat === me) return []
    return [[off ? 'Hear their voice again' : 'Mute their voice for me', () => { if (off) quiet.delete(id); else quiet.add(id); voice.hush(); void players() }],
      ...(game.host === me && (!('online' in who) || who.online) ? [sendAway(who.name, who.id, seat < WATCHERS ? 'Their seat and their cards are taken off this table. ' : '')] : [])]
  }

  let laid = false
  const voice = new Voice({ send: m => game.quietly(m), notice: text => log(text), name: s => game.person(s)?.name ?? 'someone', quiet: s => quiet.has(whose(s)), changed: () => { if (laid) void players() } })
  const speech = new Speech({ distance: s => (s === me || s < 0 ? 0 : renderer.mouthDistance(s)), notice: text => log(text) })

  let heard: { seat: number; theme: string } | null = null
  /** What each player had in front last: in a fight that is still heard after it is beaten, until the next one comes. */
  const fronts = new Map<number, string>()
  const music = new Music()
  const rollout = adaptive ? new TableMusicRollout(music, request => game.send(request), trace) : undefined
  let musicTableReady = !rollout
  function downloadTrace() {
    if (!trace) return
    const capture = trace.export()
    if (!capture.downbeats.length) return log('No shared downbeats yet. Start music and wait a few bars before downloading.')
    const blob = new Blob([JSON.stringify(capture)], { type: 'application/json' })
    const link = el('a', { href: URL.createObjectURL(blob), download: 'music-trace.json' })
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  const hum = () => {
    if (!info.ours?.themes || !linked || !musicTableReady) return
    const { turn, attacks, attacking } = game.info, who = turn.seat === null ? null : game.player(turn.seat), shown = who && game.info.types?.[who.seat]
    for (const seat of seats.keys()) { const t = game.info.types?.[seat]; if (!t || game.info.out.includes(seat)) fronts.delete(seat); else if (t.length) fronts.set(seat, t[0]) }
    const foes = who ? [...fronts].filter(([s]) => s !== who.seat).sort(([a], [b]) => Number(a < who.seat) - Number(b < who.seat) || a - b).map(([, t]) => t) : []
    const theme = !shown ? NEUTRAL : shown.length ? themeAgainst(shown, foes) : heard?.seat === who.seat ? heard.theme : NEUTRAL; heard = who ? { seat: who.seat, theme } : null
    music.follow({ theme, fighting: !!shown && (!!attacking || !!info.ours.phases?.[info.phases[turn.phase]]?.attack), attacks, ...(shown ? mood(info.ours, game.views(), who.seat, seats[who.seat]) : { heat: 0, low: false }) })
  }

  // ---- Players: figures, mats and counters follow the list the server sends.
  async function players() {
    const list = game.players, others = list.filter(p => p.seat !== me), heads = game.watchers.filter(w => w.seat !== game.head)
    for (const id of quiet) if (id.startsWith('seat ') && !list.some(p => whose(p.seat) === id)) quiet.delete(id)
    askOut(); drawStats(); drawTools(); drawTurn()
    const names = [...others.map(label), ...heads.map(w => [w.name, 'watching', ...mics(w.seat)].join(' · '))]
    const figures = [...others, ...heads].map((p, i) => ({
      seat: p.seat,
      label: names[i],
      color: p.color,
      portraitUrl: p.portrait ?? '/demo/portrait.png',
      online: 'online' in p ? Boolean(p.online) : true,
    }))
    const n = Math.max(2, ...list.map(p => p.seat + 1)), here = seats.slice(0, n)
    const mats = here.map(s => { const p = list.find(q => q.seat === s.index); return p ? { color: p.color, pictureUrl: p.mat ?? null } : null })
    laid = true
    await renderer.setPlayers({ figures, seats: here, mats, views: game.views() })
  }

  /** Counters our plugin adds show up once they are used. */
  const extra = new Set(info.ours?.stats?.map(s => s.label)), versus = info.ours?.versus, tax = info.ours?.tax
  if (tax) extra.add(tax.label)
  let allStats = false
  const mics = (seat: number) => (quiet.has(whose(seat)) ? ['muted by you'] : voice.all.filter(v => v.seat === seat && !v.listens).map(v => (v.muted ? '🔇' : '🎤')))
  const label = (p: PlayerInfo) => [p.name, ...(game.info.out.includes(p.seat) ? ['out of the game'] : []), ...p.stats.flatMap((n, i) => (n || !extra.has(info.stats[i]) ? [`${info.stats[i]} ${n}`] : [])), ...(versus ? Object.entries(p.damage).map(([s, n]) => `${n} from ${game.player(Number(s))?.name ?? '?'}`) : []), ...(game.info.hidden.includes(p.seat) ? ['cards hidden'] : []), ...mics(p.seat), ...(p.online ? [] : ['away'])].join(' · ')
  let lifeWas: number[] | undefined, asking: number | undefined
  function askOut() {
    const now = game.player(me)?.stats; if (now && lostLife(info, lifeWas, now)) { clearTimeout(asking); asking = window.setTimeout(() => { asking = undefined; drawStats() }, 30_000) }
    if (game.info.out.includes(me)) { clearTimeout(asking); asking = undefined }
    lifeWas = now
  }
  function drawStats() {
    const p = game.player(me), box = $('stats'); box.hidden = !(p && info.stats.length) && !info.globals.length
    const line = (label: string, n: number, change: (by: number) => void, set: (to: number) => void) => el('div', { className: 'row' }, el('span', { textContent: label }), ...(watching ? [el('b', { textContent: String(n) })] : [
      ...[-5, -1].map(k => el('button', { textContent: `−${-k}`, ariaLabel: `${label} minus ${-k}`, onclick: () => change(k) })),
      el('button', { className: 'stat', textContent: String(n), title: 'Click to type a number', ariaLabel: `${label}: ${n}. Set it`, onclick: () => ask(label, String(n), t => { if (/^-?\d+$/.test(t.trim())) set(Math.max(-999_999, Math.min(999_999, Number(t)))) }) }),
      ...[1, 5].map(k => el('button', { textContent: `+${k}`, ariaLabel: `${label} plus ${k}`, onclick: () => change(k) }))]))
    const life = lifeStat(info), ran = asking !== undefined && !watching && p && p.stats[life] <= 0
    box.replaceChildren(...(ran ? [el('button', { textContent: `${info.stats[life]} is ${p.stats[life]}. Are you out of the game?`, title: 'You get no more turns, but stay at the table. You can come back in', className: 'more', onclick: () => game.send({ do: 'out', on: true }) })] : []), ...(p ? info.stats.flatMap((s, i) => (extra.has(s) && (!allStats || s === tax?.label) && !p.stats[i] ? [] : [line(s, p.stats[i], n => game.stat(i, n), n => game.send({ do: 'stat', index: i, op: '=', n }))])) : []),
      ...(p && versus ? game.players.flatMap(q => {
        const n = p.damage[q.seat] ?? 0; if (q.seat === me || (!n && !allStats)) return []
        const row = line(`${versus.label} from ${q.name}`, n, by => game.damage(q.seat, by), to => game.damage(q.seat, to - n)); row.title = `Also goes off your ${versus.stat.toLowerCase()}. ${versus.limit} is the limit`; if (n >= versus.limit) row.classList.add('over'); return [row]
      }) : []),
      ...(p && !watching && (extra.size || versus) ? [el('button', { textContent: allStats ? 'Show less' : versus ? `${versus.label}, ${[...extra][0]?.toLowerCase()} and more` : 'More', className: 'more', onclick: () => { allStats = !allStats; drawStats() } })] : []),
      ...info.globals.map((s, i) => line(`${s} (shared)`, game.info.globals[i] ?? 0, n => game.send({ do: 'global', index: i, op: '+', n }), n => game.send({ do: 'global', index: i, op: '=', n }))))
  }
  let setting = false
  function drawTurn() {
    const { turn, hidden, out } = game.info, who = turn.seat === null ? null : game.player(turn.seat), button = (label: string, run: () => void, more: Record<string, unknown> = {}) => el('button', { textContent: label, disabled: watching, onclick: (e: Event) => { run(); (e.currentTarget as HTMLElement).blur() }, ...more })
    const guide = game.info.guide
    const name = el('b', { textContent: `${game.info.format ? game.info.format + ' · ' : ''}Turn ${turn.n}${who ? ` · ${turn.seat === me ? 'you' : who.name}` : guide ? ' · no active player' : ''}` }); if (who) name.style.color = `color-mix(in srgb, ${who.color} 45%, #fff)`
    if (guide) {
      const whose = (seat: number) => seat === me ? 'You' : game.player(seat)?.name ?? 'Player'
      const status = guide.winner === null ? 'Game drawn'
        : guide.winner !== undefined ? (guide.winner === me ? 'You win' : `${whose(guide.winner)} wins`)
        : guide.priority === undefined ? 'Awaiting a decision' : `${whose(guide.priority)} ${guide.priority === me ? 'have' : 'has'} priority`
      const pools = Object.entries(guide.mana).flatMap(([seat, pool]) => pool.length
        ? [el('span', { className: 'manaPool', textContent: `${whose(Number(seat))} · ${pool.map(m => `{${m}}`).join(' ')}` })] : [])
      const stack = guide.stack.map((item, i) => el('li', { title: item.id },
        el('span', { textContent: item.name }), el('small', { textContent: item.ability ? `${whose(item.controller)} · ability` : whose(item.controller) }),
        ...(i === guide.stack.length - 1 ? [el('strong', { textContent: 'Top' })] : [])))
      $('turn').replaceChildren(name, el('span', { textContent: guide.label }), el('b', { textContent: status }), ...pools,
        ...(guide.details?.length ? [el('ul', { className: 'spellStack', ariaLabel: 'Combat' },
          ...guide.details.map(textContent => el('li', { textContent })))] : []),
        ...(stack.length ? [el('ol', { className: 'spellStack', ariaLabel: 'Spell stack, bottom to top' }, ...stack)] : []))
      return
    }
    $('turn').replaceChildren(name, ...(who ? [button('‹', () => game.send({ do: 'turnto', by: -1 }), { title: 'Previous turn', ariaLabel: 'Previous turn' })] : []),
      ...(who ? info.phases.map((p, i) => button(p, () => game.send({ do: 'phase', n: i }), i === turn.phase ? { ariaCurrent: 'step' } : {})) : []),
      ...(who && info.phases.length ? [button('Next phase', () => game.send({ do: 'phase', by: 1 }), { title: 'Goes on to the next phase in which you have something to decide. Click a phase itself to go there without anything happening by itself' })] : []), ...(setting ? [] : [button(who ? 'Next turn' : 'I begin', () => game.send({ do: 'turnto', by: 1 }), who ? { title: 'Ends the turn. It may still stop where cards or players have something to do' } : {})]),
      ...(hidden.includes(me) ? [button('Your cards are hidden from the others. Show them', () => game.send({ do: 'hide' }), { className: 'on' })] : []),
      ...(out.includes(me) ? [button('You are out of the game. Come back in', () => game.send({ do: 'out', on: false }), { className: 'on' })] : []))
  }

  // ---- Cards.
  let given: { x: number; z: number; until: number; card?: CardView }[] = []
  function free(n: number): { x: number; z: number }[] {
    const seat = seats[me], now = Date.now(); given = given.filter(g => g.until > now)
    if (info.ours?.tokens && !watching) { const at = tokenPlaces(field()!, n, given); given.push(...at.map(p => ({ ...p, until: now + 1200 }))); return at }
    const taken = [...game.views().filter(c => c.zone === TABLE), ...given].map(c => toSeat(seat, c.x, c.z)), out: { x: number; z: number }[] = []
    const kept = (info.ours?.slots ?? []).flatMap(s => Array.from({ length: s.max }, (_, i) => ({ x: s.at[0] + i * (s.step?.[0] ?? 0), z: s.at[1] + i * (s.step?.[1] ?? 0) })))
    if (kept.length) for (const x of [0.66, -0.66, -1.32]) if (out.length < n && ![...taken, ...kept].some(t => Math.abs(t.x - x) < CARD_W && Math.abs(t.z + 0.72) < CARD_H)) out.push({ x, z: -0.72 })
    if (!kept.length) for (const z of [-0.95, 0.05, 1.05]) for (let x = -1.35; x < 1.5; x += CARD_W + 0.07) if (out.length < n && !taken.some(t => Math.abs(t.x - x) < CARD_W && Math.abs(t.z - z) < CARD_H)) out.push({ x, z })
    while (out.length < n) { const k = out.length; out.push({ x: -1.3 + (k % 12) * 0.12, z: -0.4 + (k % 12) * 0.05 }) }
    const all = out.map(p => toTable(seat, p.x, p.z)); given.push(...all.map(p => ({ ...p, until: now + 1200 }))); return all
  }
  const put = (ids: string[], up: boolean, reveal = false, seen: SeenCard[] = []) => {
    const f = up && !game.info.hidden.includes(me) ? field() : null, at = new Map<string, { x: number; z: number }>()
    if (f) {
      const now = Date.now(), there = new Set(f.views.filter(v => v.zone === TABLE).map(v => v.id)); given = given.filter(g => g.until > now && !(g.card && there.has(g.card.id)))
      const coming = given.flatMap(g => g.card ?? []), views = [...f.views.filter(v => !coming.some(c => c.id === v.id)), ...coming], cards = ids.map(id => ({ id, front: (seen.find(c => c.id === id) ?? f.views.find(v => v.id === id))?.front ?? null }))
      const homes = homePlaces({ ...f, views }, cards, given.filter(g => !g.card)).filter(h => h !== null)
      for (const { card } of homes) { const p = { x: card.x, z: card.z }; at.set(card.id, p); given.push({ ...p, card, until: now + 1200 }) }
      if (homes.length === ids.length) for (const n of new Set(homes.map(h => h.full))) if (n) log(n)
    }
    const rest = ids.filter(id => !at.has(id)); if (rest.length) free(rest.length).forEach((p, i) => at.set(rest[i], p))
    game.place(ids.map(id => ({ id, ...at.get(id)! })), up, reveal, false, up && rest.length > 0)
  }
  const browse = (seat: number, zone: string) => {
    const z = game.zone(zone)!, seen = game.open(seat, zone)
    if (seat === SHARED && watching && seen) return pileWindow(game, z.label, seen, null, put)
    if ((seat === me || seat === SHARED) && !(z.owner && seen)) return watching ? undefined : game.browse(zone)
    if (seen) pileWindow(game, seat === me ? z.label : seat === SHARED ? sharedName(z).replace(/^./, c => c.toUpperCase()) : `${z.label} of ${game.player(seat)?.name}`, seen, seat === me || seat === SHARED ? zone : null, put)
  }

  // ---- Commands: typed, from scripts and from the plugin's buttons.
  const context = (ids: string[]): Lines => ({ room: info, ids, me, spots: free })
  const local: Record<Local['local'], () => void> = {
    clear: clearLog, home: () => renderer.cameraReset(), beep: () => sound('alert'), spawn: () => spawnWindow(game, free), packs: () => library('packs'), 'hide-log': () => {},
    fullscreen: () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}),
  }
  const steps = (what: (ToServer | Local)[] | string) => { if (typeof what === 'string') log(what); else for (const s of what) if ('local' in s) local[s.local](); else game.send(s) }
  const run = (line: string, ids: string[]) => { const r = parseLine(line, context(ids)); steps(r.steps); for (const e of r.errors) log(e) }
  const own = (): Field | null => (watching ? null : { ours: info.ours ?? PLAIN, views: game.views(), me, seat: seats[me], hidden: game.info.hidden.includes(me), lines: context([]) }), field = () => (info.ours ? own() : null)
  function finish(d: Done, f: Field) {
    for (const s of d.steps) if (!('local' in s) && s.do === 'place' && s.up && s.moves.every(m => f.views.find(v => v.id === m.id)?.zone !== TABLE)) input.play(s.moves, true, s.free); else if (!('local' in s) && s.do === 'browse' && !s.n) browse(seatOf(s.zone, me), s.zone); else steps([s])
    for (const n of d.notes) log(n)
    if (d.pick) { const { hint, then } = d.pick; input.pickCard(hint, id => { const now = own()!; finish(then(id, now), now) }) }
  }
  const buttons = (id: string) => { const f = own(); return f ? [...buttonsFor(f, id), ...pileButtons(f, id)] : [] }
  const pushed = (b: Button, id: string | null) => { const f = own(); if (f) finish(press(b, f, id), f) }
  const barItem = (b: Button): MenuItem => [b.label, b.menu ? b.menu.map(barItem) : () => pushed(b, null), ...(b.do && 'run' in b.do ? ({ '/draw': ['D'], '/flip': ['C'] }[b.do.run] ?? []) : [])] as MenuItem

  let around: string | null = null, aroundIn = ''
  const radial = new RadialMenu($('radial'), { back: () => input.deselect(), hide: () => { around = null; pinPreview(null) }, grab: e => { const id = around; around = null; pinPreview(null); radial.hide(); if (id) input.grab(e, id) }, icons: !!info.ours?.energyIcons })
  function drawAround() {
    const zone = around ? renderer.card(around)?.zone : undefined, menu = around && zone === aroundIn ? input.menuOf(around) : null
    if (menu) radial.show(menu); else { around = null; pinPreview(null); if (radial.open) radial.hide() }
    renderer.redraw()
  }
  function drawScripts() {
    drawAround()
    const id = renderer.focus, v = id ? renderer.card(id) : undefined, own = v && v.zone !== HAND && v.zone !== TABLE ? buttons(id!) : [], box = $('scripts'), rows = [...new Set(own.map(b => b.row ?? 0))].sort()
    const button = (b: Button) => el('button', { textContent: b.label, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); pushed(b, id) }, ...(isOn(b, v!) ? { className: 'on', ariaPressed: 'true' } : {}) }), taxed = tax && v?.tax ? [el('span', { textContent: `${tax.label} ${v.tax}` })] : []
    box.hidden = !own.length; box.replaceChildren(...rows.map((r, i) => el('div', {}, ...(i ? [] : taxed), ...own.filter(b => (b.row ?? 0) === r).map(button))))
  }
  function placeScripts() {
    const box = $('scripts'), own = radial.open && around ? renderer.card(around) : undefined
    if (own && around) {
      const p = renderer.cardScreenPoint(around); if (p) radial.place(p.x, p.y)
      const d = $('radial'), l = d.offsetLeft, t = d.offsetTop
      pinPreview(own.front ?? null, { left: l, top: t, right: l + d.offsetWidth, bottom: t + d.offsetHeight })
    } else pinPreview(null)
    const focusId = renderer.focus, c = box.hidden || !focusId ? undefined : renderer.card(focusId); if (!c) return
    const p = renderer.scriptAnchor(focusId!, !!game.zone(c.zone)?.grid); if (!p) return
    const side = Math.max(120, box.offsetWidth / 2 + 4)
    box.style.left = `${Math.max(side, Math.min(innerWidth - side, p.x))}px`; box.style.top = `${Math.max(60, Math.min(innerHeight - 20, p.y))}px`; box.style.visibility = p.visible ? '' : 'hidden'
  }

  const say = $('say') as HTMLInputElement
  const whisper = (seat: number) => { say.value = `/w ${seat + 1} `; say.focus() }
  let startDialog: HTMLDialogElement | undefined
  function chooseFormat(m: Extract<ToClient, { t: 'chooseFormat' }>) {
    startDialog?.close()
    const select = el('select', { ariaLabel: 'Format' }, ...m.formats.map(f => el('option', { value: f, textContent: f })))
    select.value = m.selected
    const guided = el('select', { ariaLabel: 'Guidance' },
      el('option', { value: 'manual', textContent: 'Manual play' }),
      el('option', { value: 'setup', textContent: 'Opening hands and mulligans' }),
      ...(m.offerTurns ? [el('option', { value: 'turns', textContent: 'Opening hands and turn practice' })] : []))
    guided.value = m.guided === 'turns' ? 'turns' : m.guided ? 'setup' : 'manual'
    const practice = el('p', { textContent: 'Play basic lands, cast creatures without abilities, attack and block. Use manual play for card effects.' })
    const warning = el('div', { role: 'alert' }, el('strong', { textContent: 'Some decks may not match this format.' }), ...m.warnings.map(textContent => el('p', { textContent })))
    const note = el('p', {})
    const start = el('button', { className: 'main', onclick: () => {
      game.send({ do: 'propose', what: 'new-game', format: select.value, guided: guided.value === 'turns' ? 'turns' : guided.value === 'setup', confirmation: warning.hidden ? undefined : m.confirmation })
      startDialog?.close()
    } })
    const update = () => {
      practice.hidden = guided.value !== 'turns'
      warning.hidden = !m.warnings.length || select.value !== m.selected
      start.textContent = warning.hidden ? 'Start game' : 'Start anyway'
      note.textContent = m.hints[select.value] ?? ''
    }
    guided.onchange = update
    select.onchange = update
    update()
    startDialog = dialog('New game', el('label', { className: 'row' }, 'Format', select), note,
      ...(m.guided === undefined ? [] : [el('label', { className: 'row' }, 'Guidance', guided), practice]), warning,
      el('p', { textContent: 'Players at the table will be asked to agree before the game resets.' }),
      el('div', { className: 'row' }, start, el('button', { textContent: 'Cancel', onclick: () => startDialog?.close() })))
    select.focus()
  }

  const propose = (label: string, what: Proposal): MenuItem => [label, () => game.send({ do: 'propose', what })]
  const dieMenu = (): MenuItem[] => [
    ...[4, 6, 8, 10, 12, 20, 100].map((n): MenuItem => [`D${n}`, () => game.roll(n), n === 6 ? '6' : n === 20 ? '2' : undefined]), ['Coin', () => game.roll(2), 'C'],
    ['Several or other dice…', () => ask('Which dice? For example 3d6, 10d2 for coins, or d7', '2d6', t => { const m = /^\s*(\d*)\s*d\s*(\d+)\s*$/i.exec(t); if (m) run(`/roll d${m[2]} ${m[1] || 1}`, []); else log('Write dice like 3d6') })],
    ['Random number…', () => ask('Random number from … to …', '1,100', t => run(`/random ${t}`, []))], ['Pick a player by chance', () => game.send({ do: 'pick' })],
  ]
  const everybody = (): MenuItem[] => [...(info.chooseFormat && game.host !== me ? [] : [propose('New game', 'new-game')]), propose('Clear the table', 'clear-table'), propose('Shuffle all decks', 'shuffle-all'), propose('Pass all hands clockwise', 'swap-clockwise'), propose('Pass all hands counterclockwise', 'swap-counterclockwise')]
  const plain = info.actions.filter(a => a.kind !== 'SPAWNPLAYERICON'), act = (a: (typeof plain)[number]): MenuItem => [a.label, () => steps(action(a, context([]))), a.kind === 'DRAWCARD' ? 'D' : a.kind === 'ALLYOURCARDSMAKERIGHT0DEGREES' ? 'U' : undefined]
  const tableMenu = (): MenuItem[] => game.info.guide ? [
    ['Dice and chance…', dieMenu()],
    ...(game.info.guide.winner === undefined && !game.info.out.includes(me) ? [['Concede…', () => {
      const alive = game.players.filter(p => !game.info.out.includes(p.seat)).length
      const prompt = alive > 2 ? 'Concede and leave this game? The remaining players will continue.' : 'Concede this duel? Your opponent will win.'
      if (confirm(prompt)) game.send({ do: 'out', on: true })
    }] as MenuItem] : []),
    ...(game.host === me ? [propose('New game…', 'new-game')] : []),
  ] : [
    ...(plain.some(a => a.kind === 'DRAWCARD') ? [] : [['Draw a card', () => game.draw(), 'D'] as MenuItem]), ...plain.map(act), ['Dice and chance…', dieMenu()],
    ...(plain.some(a => a.kind === 'SPAWNCARD') ? [] : [['Make a card or token…', local.spawn] as MenuItem]), [game.info.hidden.includes(me) ? 'Show my cards on the table again' : 'Hide my cards on the table', () => game.send({ do: 'hide' })],
    game.info.out.includes(me) ? ['Come back into the game', () => game.send({ do: 'out', on: false })] : ['I am out of the game', () => game.send({ do: 'out', on: true })],
    ...(game.info.arrows.length ? [['Wipe all arrows and marks', () => game.send({ do: 'erase' })] as MenuItem] : []), ['For everybody (all must agree)…', everybody()],
  ]

  let asks = false, votes = false
  const panel = new ActionPanel($('action'), () => !!info.ours?.energyIcons)
  const input = connect({
    canvas, renderer, game, seats, browse, put, free, run, steps, field, buttons, press: pushed, tableMenu, personMenu, whisper,
    selected: open => { around = open ?? null; aroundIn = open ? renderer.card(open)?.zone ?? '' : ''; drawScripts() },
    shot: { get active() { return renderer.shotActive }, dismiss: () => renderer.dismissShot() },
  })

  const help: [string, string][] = [
    ['Hold right button', 'Look around'], ['Right click', 'Menu for a card, pile, player or the table'], ['Wheel', 'Lean straight ahead; rolling back returns to your seat'], ['Click a player', 'Look at that mat (Home goes back)'],
    ['Drag', 'Move cards; on empty table, select several'], ['Shift or Ctrl and click', 'Select several cards, on the table or in your hand. The keys, the menu and dragging then work on all of them'], ['Click a pile', 'Shows buttons for what you do most with it: draw, shuffle, look through'], ['Double click', 'Tap a card, draw from the deck, look through another pile'], ['Point at a card', `Read it. F turns it over, T taps, X discards, H takes it to your hand, N writes a note, A attaches it, + and - change counters`], ['Middle button, or Shift and drag', 'Draw an arrow; a click with the middle button draws a ring'], ['Click your card', `Opens the menu around it, on the table or in your hand. The big button in the middle plays it, uses its ability or attacks, when the rules allow that. Back or Escape closes it${info.ours ? '. A double click in your hand plays the card' : ''}`],
    ['D, S, U', 'Draw, shuffle, untap all'], ['V', 'After pressing Voice: mute or unmute your open microphone, or hold it to talk if you chose push to talk. You hear the others from where their heads are, so lean over to talk to somebody'], ['6, 2, C', 'Roll a D6, roll a D20, flip a coin'], ['Enter', 'Chat, or commands such as /draw 7, /roll d20 3, /p=20, /w 2 hello (whisper to player 2), /tts hello (read aloud to everybody), /secret text, /out (no more turns for you) and /in, several joined by ;'], ['@ and # in the chat', 'Name a card (@Name) or a mechanic (#Haste): pick it from the list with the arrow keys and Tab or Enter. Point at such a name to see the card or what it means'],
  ]
  const flying: [string, string][] = [
    ['W, A, S, D or arrows', 'Fly ahead, back and to the sides'], ['E, Q', 'Fly up, down'], ['Shift', 'Hold it to fly faster'], ['Hold a mouse button', 'Look around'], ['Wheel', 'Fly straight ahead or back'], ['Click a player', 'Look at that mat (Home goes back to where you started)'],
    ['Point at a card', 'Read it'], ['Talk', 'You hear everybody who talks, from where their heads are. Press Talk to answer: they hear you from where you fly. V mutes your microphone, or is held to talk'], ['L', 'Cards and deck editor'],
  ]
  const invite = async () => { const only = !info.address && /^(localhost|127\.|\[::1)/.test(location.hostname), url = `${info.address ?? location.origin}/t/${game.id}`; if (only) log('This link only works on this computer. README.md and docs/hosting.md tell how friends can reach you'); try { await navigator.clipboard.writeText(url); log(`Link copied. Send it to the people you want to play with${game.locked ? ', and tell them the password' : ''}`) } catch { dialog('Invite', el('p', { textContent: 'Send this link to the people you want to play with:' }), el('input', { value: url, readOnly: true })) } }
  const you = () => { const d = dialog('You', profileForm((p, unsent) => { game.send({ do: 'profile', profile: p }); for (const k of unsent) if (!watching) share(game.id, k); else if (k === 'portrait' && game.key) share(game.id, k, game.key); d.close() }, 'Save'), ...(watching ? [] : [el('p', {}, el('button', { textContent: 'Leave the table', onclick: () => leave() }))])) }
  const leave = () => { const d = dialog('Leave the table?', el('p', { textContent: 'Your seat and your cards are taken off this table. To come back later, just close the page instead.' }), el('div', { className: 'row' }, el('button', { textContent: 'Leave', onclick: () => { game.send({ do: 'leave' }); d.close() } }), el('button', { textContent: 'Stay', onclick: () => d.close() }))) }
  const library = (page?: Page) => openLibrary(info.plugin, watching ? null : {
    play: (name, text) => game.send({ do: 'deck', name, text }), zones: info.zones.filter(z => !z.shared).map(z => ({ key: z.key, label: z.key === HAND ? 'your hand' : z.label })), pack: (title, to) => game.send({ do: 'pack', title, to }),
  }, page)
  let tools = ''
  function drawTools() {
    const deck = !!game.player(me)?.deck, heads = game.watchers.filter(w => w.seat !== game.head), nameless = game.host === me && !watching ? game.unnamed : [], now = `${watching} ${deck} ${game.players.length < 2} ${game.host === me} ${game.locked} ${game.playersOnly} ${JSON.stringify(heads.map(w => [w.id, w.name, quiet.has(w.id)]))} ${JSON.stringify(nameless)} ${voice.on} ${voice.muted} ${options.mic} ${voice.talkers}`; if (now === tools) return
    tools = now
    const extra = plain.filter(a => a.button && a.kind !== 'SPAWNCARD' && !/^(ROLLD|FLIPCOIN)/.test(a.kind)).map(act)
    toolbar([
      ...(watching ? [] : [
        ...(deck && info.ours ? [...info.ours.bar.map(barItem), ['Shuffle', () => game.shuffle(), 'S'] as MenuItem] : deck ? [...(plain.some(a => a.button && a.kind === 'DRAWCARD') ? [] : [['Draw', () => game.draw(), 'D'] as MenuItem]), ...extra, ['Shuffle', () => game.shuffle(), 'S'] as MenuItem] : []),
        ...(info.chooseFormat && game.host === me ? [propose('New game…', 'new-game')] : []),
        ['Dice', dieMenu()], [deck ? 'Decks' : 'Load a deck', () => void deckWindow(game, () => library())], ...(info.ours && !info.ours.tokens ? [] : [[info.ours ? 'Make a token' : 'Make a card', local.spawn] as MenuItem]),
      ] as MenuItem[]),
      ...(watching && game.head === null ? [] : voice.on ? [options.mic === 'push' ? [voice.muted ? 'Hold V to talk' : 'Talking', () => voice.mute()] : [voice.muted ? 'Unmute' : 'Mute', () => voice.mute(), 'V'], [options.mic === 'push' ? 'Use open mic' : 'Use push to talk', () => { setOption('mic', options.mic === 'push' ? 'open' : 'push'); voice.mode() }], [watching ? 'Stop talking' : 'Leave voice', () => voice.stop()]] : [[`${watching ? 'Talk' : 'Voice'}${voice.talkers ? ` (${voice.talkers} talking)` : ''}`, () => void voice.start()]]) as MenuItem[],
      ...(game.players.length < 2 ? [['Invite', () => void invite()] as MenuItem] : []),
      ['Menu', [['Cards and deck editor', () => library(), 'L'], ['Booster packs', () => library('packs')], ['Invite others', () => void invite()], ...(watching ? [] : [['Saved games', () => game.send({ do: 'saves' })]] as MenuItem[]), ...(game.host === me && !watching ? [[game.locked ? 'Change the password' : 'Set a password', () => passwordWindow(game)], [game.playersOnly ? 'Let people watch again' : 'Players only: nobody may watch', () => game.send({ do: 'playersonly', on: !game.playersOnly })]] as MenuItem[] : []),
        ...(trace ? [['Download music trace', downloadTrace] as MenuItem] : []),
        ...(heads.length + nameless.length ? [['People watching…', [...heads.map((w): MenuItem => [w.name, personMenu(w.seat)]), ...nameless.map((u): MenuItem => [unnamed(u.n), [sendAway(unnamed(u.n), u.id)]])]]] as MenuItem[] : []), ...(watching && game.head === null ? [] : [[watching ? 'You: name, portrait' : 'You: name, portrait, playmat', you]] as MenuItem[]), [watching ? 'Options' : 'Options and chat buttons', () => optionsWindow(game, drawCanned, look, voice, speech, music)], ...(getNativeHost() ? [['Desktop host & server…', () => openNativeHostDialog()] as MenuItem] : []), ['Help', () => toggleHelp(watching ? flying : help)]]],
    ])
    $('bar').querySelectorAll('button').forEach(b => { if (b.textContent === 'Load a deck' || b.textContent === 'Unmute' || b.textContent === 'Talking') b.classList.add('main') })
  }
  say.hidden = watching
  const enter = (line: string) => run(line, [...renderer.selected])
  function drawCanned() { $('canned').replaceChildren(...(watching ? [] : canned(game)).map(l => el('button', { textContent: l, onmousedown: (e: Event) => e.preventDefault(), onclick: () => { enter(l); say.blur() } }))) }
  drawCanned()
  const suggesting = suggestions(say, info.plugin)
  say.onkeydown = e => { if (suggesting(e)) return; if (e.key === 'Enter') { enter(say.value); say.value = ''; say.blur() } else if (e.key === 'Escape') say.blur() }
  say.onfocus = () => { $('log').scrollTop = $('log').scrollHeight }

  let heldV = false; const releaseV = () => { if (heldV) { heldV = false; voice.key(false) } }
  const onKeyDown = (e: KeyboardEvent) => {
    if (watching) {
      renderer.cameraFlyFast(e.shiftKey)
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]') && !(e.target as HTMLElement).matches('select, input, textarea') && renderer.cameraFlyKey(e.code, true)) { e.preventDefault(); renderer.redraw() }
    }
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).matches('select, input, textarea')) return
    if (e.key.toLowerCase() === 'l') { e.preventDefault(); library() }
    else if (e.key.toLowerCase() === 'v') { if (!e.repeat) { heldV = true; voice.key(true) } }
    else if (e.key === 'Enter' && !(e.target as HTMLElement).matches('button') && !watching) { e.preventDefault(); say.focus() }
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (watching) { renderer.cameraFlyFast(e.shiftKey); renderer.cameraFlyKey(e.code, false) }
    if (e.key.toLowerCase() === 'v') releaseV()
  }
  const onBlur = () => { releaseV(); if (watching) renderer.cameraFlyStop() }
  addEventListener('keydown', onKeyDown)
  addEventListener('keyup', onKeyUp)
  addEventListener('blur', onBlur)

  const QUESTIONS: Record<Proposal, string> = { 'swap-clockwise': 'pass all hands clockwise', 'swap-counterclockwise': 'pass all hands counterclockwise', 'clear-table': 'remove every card from the table for good', 'shuffle-all': 'shuffle all decks', 'new-game': 'start a new game with the same decks', load: 'go back to the saved game' }
  function vote(m: Extract<ToClient, { t: 'vote' }>) {
    votes = !!m.what && m.ask; if (votes) renderer.stopPlayback()
    const box = $('vote'); box.hidden = !m.what; if (!m.what) return
    const answer = (yes: boolean) => () => game.send({ do: 'agree', yes }), own = !watching && !m.ask && m.by === game.player(me)?.name
    const action = m.what === 'new-game' && m.name ? `start a new game of ${m.name} with the same decks${m.guided === 'turns' ? ' and turn practice' : m.guided ? ' and guided setup' : ''}` : QUESTIONS[m.what] + (m.name ? ` "${m.name}"` : '')
    box.replaceChildren(el('p', { textContent: `${own ? 'You want' : `${m.by} wants`} to ${action}.` }), ...(m.ask ? [el('div', { className: 'row' }, el('button', { className: 'main', textContent: 'Agree', onclick: answer(true) }), el('button', { textContent: 'No', onclick: answer(false) }))]
      : [el('p', { textContent: `Waiting for ${m.waiting.join(', ')}` }), ...(own ? [el('button', { textContent: 'Never mind', onclick: answer(false) })] : [])]))
  }

  function asked({ asked: a }: Extract<ToClient, { t: 'asked' }>) {
    asks = !!a?.question; if (asks) { renderer.stopPlayback(); around = null; drawAround() }
    const box = $('asked'), byHand = $('byhand'); box.hidden = !a; byHand.hidden = !a || !!a.card || watching || (!!game.info.guide && game.info.out.includes(me)); setting = !!a; drawTurn(); if (!a) return
    byHand.textContent = game.info.guide ? 'Continue by hand' : 'Set up by hand instead'
    byHand.onclick = () => game.send({ do: 'byhand' })
    box.classList.toggle('guided', !!game.info.guide)
    const parts = questionBox(a, watching, !!info.ours?.energyIcons, m => game.send(m)); box.replaceChildren(...parts); box.hidden = !parts.length
  }

  const showPanel = () => { const p = renderer.actionPanelState(innerWidth, innerHeight); panel.show(p.cue, p.box, p.compact) }
  const resize = () => { renderer.resize(innerWidth, innerHeight); showPanel() }
  addEventListener('resize', resize); resize()

  let told = '', toldAt = 0
  function tellGaze(t: number) {
    const g = renderer.gaze(), round3 = (n: number) => Math.round(n * 1000) / 1000, now: Gaze = { eye: g.eye.map(round3), yaw: round3(g.yaw), pitch: round3(g.pitch) }, text = JSON.stringify(now)
    if (text !== told) { told = text; toldAt = t; game.gaze(now) }
  }
  const shy = new Shy(); let reached = 'null', reachedAt = 0
  function tellReach(t: number) {
    const held = input.held()
    renderer.setMyReach(held ? [held.p.x, 0, held.p.z] : null)
    const at = shy.at(t, held && { ...held, p: toSeat(seats[me], held.p.x, held.p.z) }), text = JSON.stringify(at)
    if (text !== reached && (!at || t - reachedAt > REACH_MS)) { reached = text; reachedAt = t; game.reach(at) }
  }
  const onVisibility = () => {
    if (!document.hidden) return
    if (!watching && reached !== 'null') { reached = 'null'; game.reach(null) }
    renderer.stopPlayback()
  }
  document.addEventListener('visibilitychange', onVisibility)
  const faced = !watching || game.head !== null
  void readyKiss()

  renderer.start({
    onBump: (seat, hard) => { tellGaze(performance.now()); game.bump(seat, hard) },
    onRollDone: (r, seat, text) => {
      const p = game.player(seat); log(text, { name: p?.name ?? '', color: p?.color })
      if (r.dice[0].kind === 'coin' && r.dice.length === 1) sound(r.dice[0].value ? 'heads' : 'tails')
    },
    onShotChange: active => { document.body.classList.toggle('shot', active); if (active) showPreview(null) },
    onAfterDraw: () => { showPanel(); placeScripts() },
    onCameraMoved: () => input.follow(),
    onFps: text => { $('fps').textContent = text },
    isShotEligible: () => !watching && !options.calm && !document.hidden && !input.busy() && !asks && !votes && !document.querySelector('dialog[open]:not(.passing)') && !!$('menu').hidden,
    talkLevel: s => Math.max(voice.level(s), speech.level(s)),
    clockNow: () => game.clock.now,
  }, t => {
    if (!watching) tellReach(t)
    music.duck(voice.talking || speech.reading)
    renderer.step(t, input.raiseGoal())
    voice.update(renderer.listenerPose(), s => renderer.mouthPosition(s))
    if (t - toldAt > GAZE_MS && faced) tellGaze(t)
  })
  if (watching && game.head !== null) voice.listen()
  if (import.meta.env?.DEV) Object.assign(window, { __t: { press: (id: string, n: number) => pushed(buttons(id)[n], id), game, renderer, voice, put, free, run, input, info, ...(renderer.devHandle?.() ?? {}) } })

  return {
    soundtrack(message: MusicSnapshot | MusicPong, received: number) { rollout?.receive(message, received) },
    disconnectMusic() { rollout?.disconnect() },
    musicMatch(seed?: string) { musicTableReady = true; if (rollout?.match(seed)) { fronts.clear(); heard = null } },
    players() { hum(); void players() },
    change(c: Change) {
      hum()
      renderer.syncCards(game.views(), { shuffled: c.shuffled, moves: c.moves, instant: c.instant, played: c.played })
      if (c.instant) renderer.stopPlayback()
      if (c.actions?.length && !document.hidden) renderer.offerActions(c.actions, performance.now())
      if (c.cue && !document.hidden) renderer.offerCue(c.cue, performance.now())
      if (c.cries) void cry(game.room!.plugin, c.cries)
      input.arrived()
      if (game.info.arrows.length) drawMarks()
      drawScripts()
      renderer.redraw()
    },
    table() { hum(); drawTurn(); drawStats(); drawMarks(); void players(); renderer.redraw() },
    vote,
    chooseFormat,
    asked,
    playable() { shine(); drawAround() },
    saves(l: SavedGame[]) { savesWindow(game, l) },
    gaze(seat: number, g: Gaze) { renderer.setGaze(seat, g) },
    reach(seat: number, at: [x: number, z: number] | null) { renderer.setReach(seat, at) },
    bump(pair: [number, number], hard: boolean) {
      const own = watching ? game.head : me
      if (options.hideHeads && pair.some(s => s !== own && s >= WATCHERS)) return
      void bumpSound(hard); if (hard && own !== null && pair.includes(own)) renderer.cameraBounce()
    },
    voice(m: Parameters<Voice['list']>[0]) { voice.list(m) },
    signal(from: string, data: string) { voice.signal(from, data) },
    speak(seat: number, text: string, lang?: string) { if (!quiet.has(whose(seat))) speech.say(seat, text, lang) },
    again() {
      if (rollout) { rollout.welcome(); musicTableReady = false; fronts.clear(); heard = null }
      told = ''; reached = 'null'; renderer.setConnected(true); renderer.resetFigures(); shine(); voice.again(); renderer.stopPlayback()
    },
    gone() { linked = false; renderer.setConnected(false); rollout?.disconnect(); voice.gone(); music.close(); renderer.stopPlayback() },
    roll(seat: number, text: string, r: RollResult) { renderer.playRoll(r, seat, text); sound(r.dice[0].kind === 'coin' ? 'flipcoin' : 'rolldie') },
    browse(zone: string, list: Parameters<typeof pileWindow>[2], part: boolean) { const z = game.zone(zone)!, name = zone === HAND ? 'your hand' : z.shared ? `the ${sharedName(z)}` : `your ${z.label}`; pileWindow(game, part ? `The top of ${name}` : name.replace(/^./, c => c.toUpperCase()), list, zone, put, part) },
    dispose() {
      clearTimeout(asking)
      removeEventListener('keydown', onKeyDown); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur)
      removeEventListener('resize', resize)
      document.removeEventListener('visibilitychange', onVisibility)
      input.dispose(); rollout?.disconnect(); voice.gone(); music.close(); renderer.dispose()
    },
  }
}
