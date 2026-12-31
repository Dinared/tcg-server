import { PCFShadowMap, Quaternion, Vector3, WebGLRenderer } from 'three'
import { action, parseLine, type Context as Lines, type Local } from '../../shared/commands.ts'
import { CARD_H, CARD_T, CARD_W, HOME, seats as makeSeats, toSeat, toTable, type Seat } from '../../shared/layout.ts'
import type { BattleAction, BattlePlace } from '../../shared/battle.ts'
import { type Button, asideOf, buttonsFor, homePlaces, tokenPlaces, type Done, type Field, isOn, PLAIN, pileButtons, press, vitalsOf } from '../../shared/ours.ts'
import type { MusicPong, MusicSnapshot, PlayerInfo, Profile, Proposal, RoomInfo, SavedGame, SeenCard, ToClient, ToServer } from '../../shared/messages.ts'
import { lifeStat, lostLife, unnamed, WATCHERS } from '../../shared/messages.ts'
import type { CardView, Gaze } from '../../shared/types.ts'
import { HAND, seatOf, SHARED, sharedName, TABLE } from '../../shared/zones.ts'
import { ActionCam, type CardPose } from './actionCam.ts'
import { animate } from './battle/animations.ts'
import { RadialMenu } from './radialMenu.ts'
import { Playback } from './battle/playback.ts'
import { Stage } from './battle/stage.ts'
import type { Cast } from './battle/types.ts'
import { ActionPanel } from './actionPanel.ts'
import { Background, loadMatches } from './background.ts'
import { Bumps, bumpSound, readyKiss } from './bumps.ts'
import { cry } from './cry.ts'
import { FlyCamera, SeatCamera } from './camera.ts'
import { CardTable } from './cards.ts'
import { CardSprites } from './cardSprites.ts'
import { dayAt, hourNow } from './daytime.ts'
import { Dice } from './dice.ts'
import { AURAS, Effects } from './effects.ts'
import { Figures } from './figures.ts'
import { type Change, RemoteGame, savedKey } from './game.ts'
import { rendererName, Resolution } from './resolution.ts'
import { Holograms } from './holograms.ts'
import { connect } from './input.ts'
import { openLibrary, type Page } from './library.ts'
import { remember } from './lobby.ts'
import { Marks } from './marks.ts'
import { detailed, options, setOption, sound, soundsOf } from './options.ts'
import { MusicConnection } from './musicSync.ts'
import { MusicTrace } from './musicTrace.ts'
import { HANDHELD, mood, Music, type Track } from './music.ts'
import { PokemonMusic } from '../../plugins/pokemon/music.ts'
import { NEUTRAL, themeAgainst, tuneOf } from './themes.ts'
import { profileForm, readPicture, sharePicture } from './profile.ts'
import { loadModels } from './models.ts'
import { Shy } from './reach.ts'
import { Room } from './room.ts'
import { setGrain } from './wood.ts'
import { loadSurroundings } from './surroundings.ts'
import { loadPicture, loadTexture, paint } from './textures.ts'
import { Speech } from './speech.ts'
import { spoken, suggestions } from './mentions.ts'
import { questionBox } from './question.ts'
import { ask, banner, clearLog, dialog, el, log, type MenuItem, picturesLeft, pinPreview, showPreview, toggleHelp, toolbar } from './ui.ts'
import { canned, deckWindow, optionsWindow, passing, passwordWindow, pileWindow, savesWindow, shownWindow, spawnWindow } from './windows.ts'
import { Voice } from './voice.ts'

const $ = (id: string) => document.getElementById(id)!
const GAZE_MS = 100, REACH_MS = 100

/** Sends a picture of yours to the table. When that fails you are told, as nobody else sees it then. */
const share = (id: string, kind: 'portrait' | 'mat', key = savedKey(id)!) => void sharePicture(id, key, kind).catch((e: Error) => { log(`Your ${kind === 'mat' ? 'playmat' : 'portrait'} was not changed at this table: ${e.message}. Press "Save" under "You" to send it again`); sound('error') })

/** Opens a table and stays there. With `watch` you fly around it instead of sitting down. */
export function openTable(id: string, profile: Profile | null, watch = false) {
  document.body.classList.add('playing')
  // Most of a table is made of these, so there is none without them.
  const models = loadModels(); models.catch(e => { console.error(e); banner('The table could not be loaded. Reload the page to try again.') })
  let started: ReturnType<typeof start> | null = null, begun = false, seated = !!savedKey(id)
  const waiting: (() => void)[] = [], later = (f: () => void) => { if (started) f(); else waiting.push(f) }
  const query = new URLSearchParams(location.search)
  const adaptive = import.meta.env.DEV && query.get('adaptive') === '1'
  const captureMusic = adaptive && query.get('musicTrace') === '1'
  const game: RemoteGame = new RemoteGame(id, profile, watch, {
    async welcome(room, you) {
      if (!seated && you !== null) { seated = true; for (const k of ['portrait', 'mat'] as const) if (readPicture(k)) share(id, k) }
      // Those who watch are forgotten as soon as they are gone, so it is sent each time.
      if (you === null && game.key && readPicture('portrait')) share(id, 'portrait', game.key)
      if (begun) return later(() => started!.again())
      begun = true; soundsOf(room.plugin); remember(id, room.plugin); if (location.search.includes('sit')) history.replaceState(null, '', `/t/${id}`)
      const back = await loadTexture(room.back).catch(() => paint(315, 440, g => { g.fillStyle = '#5b2333'; g.fillRect(0, 0, 315, 440) })); await models
      started = start(game, room, back, adaptive, captureMusic && room.ours?.themes ? new MusicTrace() : undefined); for (const f of waiting.splice(0)) f()
    },
    change: c => later(() => started!.change(c)),
    players: () => later(() => started!.players()),
    log: (lines, full) => { if (full) clearLog(); for (const l of lines) { log(l.text, { name: l.name, color: game.player(l.seat ?? -1)?.color }, l.chat, '', l.links); if (!full) { sound(l.sound); if (l.aloud) later(() => started!.speak(l.seat ?? -1, spoken(l.text, l.links), l.lang)) } } },
    gaze: (seat, g) => later(() => started!.gaze(seat, g)),
    reach: (seat, at) => later(() => started!.reach(seat, at)),
    bump: (seats, hard) => later(() => started!.bump(seats, hard)),
    music: (message, received) => { if (adaptive) later(() => started!.soundtrack(message, received)) },
    voice: m => later(() => started!.voice(m)),
    signal: (from, data) => later(() => started!.signal(from, data)),
    roll: (seat, text, r) => later(() => started!.roll(seat, text, r)),
    table: () => later(() => started!.table()),
    shown: m => { sound('revealingzone'); if (m.brief) passing(m.by, m.from, m.cards); else shownWindow(m.by, m.from, m.cards) },
    whisper: m => { const to = `${m.from} whispers to ${m.to}: `; log(to + m.text, undefined, true, 'whisper', m.links.map(l => ({ ...l, at: l.at + to.length }))); if (m.from !== game.player(game.me)?.name) sound('gamechat') },
    saves: l => later(() => started!.saves(l)),
    password: text => { const d = ask(text, '', p => { asked = true; game.enter(p) }, { type: 'password', required: true, autocomplete: 'off' }); let asked = false; d.addEventListener('close', () => { if (!asked) location.href = '/' }) },
    vote: m => later(() => started!.vote(m)),
    asked: m => later(() => started!.asked(m)),
    playable: () => later(() => started!.playable()),
    peek: f => showPreview(f),
    browse: (zone, cards, part) => later(() => started!.browse(zone, cards, part)),
    left: picturesLeft,
    notice: text => { log(text); sound('error') },
    offline: (text, trying) => { banner(text); if (trying) later(() => started!.disconnectMusic()); else { started?.gone(); $('banner').append(' ', el('a', { href: '/' }, 'To the start page')) } },
    online: () => banner(null),
  })
}

function start(game: RemoteGame, info: RoomInfo, back: Awaited<ReturnType<typeof loadTexture>>, adaptive: boolean, trace?: MusicTrace) {
  const canvas = $('table') as HTMLCanvasElement, me = game.me, watching = me < 0
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; 
  // Seats keep their place however many players there are, so the table can grow while playing.
  const seats = makeSeats(10), fly = watching ? new FlyCamera(Math.max(0, (game.head ?? 0) - WATCHERS)) : null
  const camera = fly ?? new SeatCamera(seats[me]), room = new Room(info.zones, info.ours?.slots), figures = new Figures(room.scene, seats, me)
  const cards = new CardTable(room.scene, seats, me, camera.cam, back, 6000, info, s => figures.hold(s))
  let awake = true
  const redraw = () => { awake = true }
  /** The cards with an aura now, and its look. One that stays as it is does not begin anew. */
  const effects = new Effects(room.scene, cards.cards), lit = new Map<string, string>()
  function shine() {
    const now = options.auras ? game.playable : {}
    for (const id of lit.keys()) if (!(id in now)) { effects.aura(id, null); lit.delete(id) }
    for (const [id, type] of Object.entries(now)) if (lit.get(id) !== type) { effects.aura(id, (AURAS[type] ?? AURAS.plain).look); lit.set(id, type) }
    redraw()
  }
  /** Quality and motion can be changed while playing. */
  const resolution = new Resolution()
  const look = () => {
    resolution.configure(options.quality, devicePixelRatio)
    gl.setPixelRatio(resolution.ratio)
    room.shadows = options.quality !== 'low'; document.body.classList.toggle('calm', options.calm); shine()
  }
  look()
  loadTexture(new URL('./wood.jpg', import.meta.url).href, undefined, detailed() ? 0 : 512).then(t => { setGrain(t); redraw() }, e => console.warn('wood', e))
  // The table can do without the room: until it is here there is a plain floor.
  loadSurroundings().then(m => { room.surround(m); redraw() }, e => console.warn('surroundings', e))
  // Outside of the windows it is as late as where you are.
  const daylight = () => { room.time = dayAt(hourNow()); redraw() }; daylight(); setInterval(daylight, 60_000)
  // A card with a sprite of its own has no art as a hologram, and its numbers are on a piece of paper.
  const sprites = new CardSprites(room.scene, redraw), holograms = new Holograms(room.scene, cards.cards, info.ours?.holograms?.stay ?? [], redraw, undefined, v => vitalsOf(info.ours, v), info.ours?.vitals?.unit, f => options.sprites && sprites.ready(f), { home: watching ? null : seats[me].yaw, of: holder => seats[holder]?.yaw }, (v, own) => asideOf(info.ours, seats[v.holder], v, own))
  // Off the table, or disconnected, no sprite is kept.
  let linked = true
  /** Draws the sprites for the picture that is drawn now. During a shot of an animation only its cards have one; during an ordinary close look none; without a shot all of them. */
  const drawSprites = () => sprites.update({ cards: linked ? cards.drawn() : [], eye: shot.view.position, reader: options.holograms ? holograms.reader : undefined, only: shot.active && shot.animated ? playback.participants : null, hidden: !linked || !options.sprites || (shot.active && !shot.animated), pointed: cards.dragged.keys().next().value ?? cards.pointed })
  cards.paperOf = id => holograms.noted(id) ? holograms.reader : null
  const others = new Background(room.scene, loadMatches)
  const dice = new Dice(room.scene, (_, seat, text) => {
    const p = game.player(seat); log(text, { name: p?.name ?? '', color: p?.color })
  })
  const marks = new Marks(room.scene), drawMarks = () => {
    const at = new Map(game.views().filter(c => c.zone === TABLE).map(c => [c.id, c])); marks.set(game.info.arrows, s => game.player(s)?.color ?? '#ffd36b', id => at.get(id) ?? null)
  }

  /** Those you do not want to hear, until you close the page. A seat can go to somebody else, who is then heard. */
  const quiet = new Set<string>(), whose = (seat: number) => game.watchers.find(w => w.seat === seat)?.id ?? `seat ${seat}`
  /** What can be done about one person, apart from the game. */
  const personMenu = (seat: number): MenuItem[] => {
    const id = whose(seat), who = game.person(seat), off = quiet.has(id); if (!who || seat === me) return []
    return [[off ? 'Hear their voice again' : 'Mute their voice for me', () => { if (off) quiet.delete(id); else quiet.add(id); voice.hush(); void players() }],
      ...(game.host === me && (!('online' in who) || who.online) ? [sendAway(who.name, who.id, seat < WATCHERS ? 'Their seat and their cards are taken off this table. ' : '')] : [])]
  }
  const sendAway = (name: string, id: string, more = ''): MenuItem => ['Send away…', () => { if (confirm(`Send ${name} away? ${more}They can neither watch nor sit down here until this table has been empty for a while.`)) game.send({ do: 'sendaway', id }) }]

  // Sound comes from the heads, so it follows their necks and yours.
  const voice = new Voice({ send: m => game.quietly(m), notice: text => log(text), name: s => game.person(s)?.name ?? 'someone', quiet: s => quiet.has(whose(s)), changed: () => { if (laid) void players() } })

  const speech = new Speech({ distance: s => (s === me || s < 0 ? 0 : figures.mouth(s, new Vector3()).distanceTo(camera.cam.position)), notice: text => log(text) })

  let heard: { seat: number; theme: string } | null = null
  /** What each player had in front last: in a fight that is still heard after it is beaten, until the next one comes. */
  const fronts = new Map<number, string>()
  const pilot = adaptive ? new PokemonMusic() : null
  function downloadTrace() {
    if (!trace) return
    const capture = trace.export()
    if (!capture.downbeats.length) return log('No shared downbeats yet. Start music and wait a few bars before downloading.')
    const blob = new Blob([JSON.stringify(capture)], { type: 'application/json' })
    const link = el('a', { href: URL.createObjectURL(blob), download: 'music-trace.json' })
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  let connection: MusicConnection<Track> | undefined
  function disconnectMusic() {
    if (!connection) return
    // Keep playing the last known timeline during a connection retry.
    connection.close()
  }
  function soundtrack(message: MusicSnapshot | MusicPong, received: number) {
    if (!info.ours?.themes || !linked) return
    if (message.t === 'music') {
      if (message.version !== 1 || message.position.version !== 1) return
      if (!connection) {
        connection = new MusicConnection(HANDHELD, request => game.send(request), trace)
        music.useSync(connection.sync)
      }
    }
    connection?.receive(message, received)
    music.updateSync()
  }
  const music = new Music(), hum = () => {
    if (!info.ours?.themes || connection) return
    const cues = pilot?.update(game.info, game.players, tuneOf) ?? []
    for (const cue of cues) {
      if (cue.kind === 'reset') { fronts.clear(); heard = null; music.reset(cue.game) }
      if (cue.kind === 'replace') { fronts.delete(cue.seat); if (heard?.seat === cue.seat) heard = null }
    }
    const { turn, attacks, attacking } = game.info, who = turn.seat === null ? null : game.player(turn.seat), shown = who && game.info.types?.[who.seat]
    for (const seat of seats.keys()) { const t = game.info.types?.[seat]; if (!t || game.info.out.includes(seat)) fronts.delete(seat); else if (t.length) fronts.set(seat, t[0]) }
    // The opponents, beginning with whoever is next.
    const foes = who ? [...fronts].filter(([s]) => s !== who.seat).sort(([a], [b]) => Number(a < who.seat) - Number(b < who.seat) || a - b).map(([, t]) => t) : []
    // Between two Active Pokémon the theme stays what it was.
    const theme = !shown ? NEUTRAL : shown.length ? themeAgainst(shown, foes) : heard?.seat === who.seat ? heard.theme : NEUTRAL; heard = who ? { seat: who.seat, theme } : null
    music.follow({ theme, ...(pilot && { seat: turn.seat }), fighting: !!shown && (!!attacking || !!info.ours.phases?.[info.phases[turn.phase]]?.attack), attacks, ...(shown ? mood(info.ours, game.views(), who.seat, seats[who.seat]) : { heat: 0, low: false }) })
    for (const cue of cues) music.cue(cue)
  }

  // ---- Players: figures, mats and counters follow the list the server sends.
  const pictures = new Map<string, Promise<ImageBitmap | null>>(), picture = (url: string) => { let p = pictures.get(url); if (!p) pictures.set(url, p = loadPicture(url, undefined, undefined, detailed() ? 0 : 1220).catch(() => null)); return p }
  let laid = '', round = 0
  /** Where those who watch are. This is often known before their portrait has come. */
  const gazes = new Map<number, Gaze>()
  async function players() {
    const mine = ++round, list = game.players, others = list.filter(p => p.seat !== me), heads = game.watchers.filter(w => w.seat !== game.head)
    for (const id of quiet) if (id.startsWith('seat ') && !list.some(p => whose(p.seat) === id)) quiet.delete(id)
    askOut(); drawStats(); drawTools(); drawTurn()
    const [faces, mats] = await Promise.all([Promise.all([...others, ...heads].map(p => picture(p.portrait ?? '/demo/portrait.png'))), Promise.all(list.map(p => (p.mat ? picture(p.mat) : null)))])
    if (mine !== round) return
    const names = [...others.map(label), ...heads.map(w => [w.name, 'watching', ...mics(w.seat)].join(' · '))]
    figures.seat([...others, ...heads].map((p, i) => ({ seat: p.seat, label: names[i], color: p.color, look: p.portrait ?? '', pic: faces[i] })))
    for (const w of heads) { const g = gazes.get(w.seat); if (g) figures.look(w.seat, g) }
    for (const p of others) if (!p.online) figures.look(p.seat, null)
    const want = JSON.stringify(list.map(p => [p.seat, p.color, p.mat]))
    if (want !== laid) {
      laid = want; const n = Math.max(2, ...list.map(p => p.seat + 1)), here = seats.slice(0, n)
      room.lay(here, here.map(s => { const i = list.findIndex(p => p.seat === s.index); return i < 0 ? null : { color: list[i].color, picture: mats[i] } })); if (cards.edge !== room.edge) { cards.edge = room.edge; cards.sync(game.views(), { instant: true }) }
    }
    redraw()
  }
  /** Counters our plugin adds show up once they are used. */
  const extra = new Set(info.ours?.stats?.map(s => s.label)), versus = info.ours?.versus, tax = info.ours?.tax
  // Older tables counted it for each player. What they have stays to be seen until it is put to 0.
  if (tax) extra.add(tax.label)
  let allStats = false
  const mics = (seat: number) => (quiet.has(whose(seat)) ? ['muted by you'] : voice.all.filter(v => v.seat === seat && !v.listens).map(v => (v.muted ? '🔇' : '🎤')))
  const label = (p: PlayerInfo) => [p.name, ...(game.info.out.includes(p.seat) ? ['out of the game'] : []), ...p.stats.flatMap((n, i) => (n || !extra.has(info.stats[i]) ? [`${info.stats[i]} ${n}`] : [])), ...(versus ? Object.entries(p.damage).map(([s, n]) => `${n} from ${game.player(Number(s))?.name ?? '?'}`) : []), ...(game.info.hidden.includes(p.seat) ? ['cards hidden'] : []), ...mics(p.seat), ...(p.online ? [] : ['away'])].join(' · ')
  /** When your life runs out, a button asks for a while whether you are out. Life can be typed wrong, and some cards keep you in. */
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
  /** Whose turn it is, and the phases to click through. */
  let setting = false
  function drawTurn() {
    const { turn, hidden, out } = game.info, who = turn.seat === null ? null : game.player(turn.seat), button = (label: string, run: () => void, more: Record<string, unknown> = {}) => el('button', { textContent: label, disabled: watching, onclick: (e: Event) => { run(); (e.currentTarget as HTMLElement).blur() }, ...more })
    const name = el('b', { textContent: `Turn ${turn.n}${who ? ` · ${turn.seat === me ? 'you' : who.name}` : ''}` }); if (who) name.style.color = `color-mix(in srgb, ${who.color} 45%, #fff)`
    $('turn').replaceChildren(name, ...(who ? [button('‹', () => game.send({ do: 'turnto', by: -1 }), { title: 'Previous turn', ariaLabel: 'Previous turn' })] : []),
      ...(who ? info.phases.map((p, i) => button(p, () => game.send({ do: 'phase', n: i }), i === turn.phase ? { ariaCurrent: 'step' } : {})) : []),
      ...(who && info.phases.length ? [button('Next phase', () => game.send({ do: 'phase', by: 1 }), { title: 'Goes on to the next phase in which you have something to decide. Click a phase itself to go there without anything happening by itself' })] : []), ...(setting ? [] : [button(who ? 'Next turn' : 'I begin', () => game.send({ do: 'turnto', by: 1 }), who ? { title: 'Ends the turn. It may still stop where cards or players have something to do' } : {})]),
      ...(hidden.includes(me) ? [button('Your cards are hidden from the others. Show them', () => game.send({ do: 'hide' }), { className: 'on' })] : []),
      ...(out.includes(me) ? [button('You are out of the game. Come back in', () => game.send({ do: 'out', on: false }), { className: 'on' })] : []))
  }

  // ---- Cards.
  /** Free places on your mat, for cards that are not dropped anywhere in particular. */
  let given: { x: number; z: number; until: number; /** The card on its way there, if its front is known. */ card?: CardView }[] = []
  function free(n: number): { x: number; z: number }[] {
    const seat = seats[me], now = Date.now(); given = given.filter(g => g.until > now)
    if (info.ours?.tokens && !watching) { const at = tokenPlaces(field()!, n, given); given.push(...at.map(p => ({ ...p, until: now + 1200 }))); return at }
    const taken = [...game.views().filter(c => c.zone === TABLE), ...given].map(c => toSeat(seat, c.x, c.z)), out: { x: number; z: number }[] = []
    // Places our plugin has a use for stay free as long as possible.
    const kept = (info.ours?.slots ?? []).flatMap(s => Array.from({ length: s.max }, (_, i) => ({ x: s.at[0] + i * (s.step?.[0] ?? 0), z: s.at[1] + i * (s.step?.[1] ?? 0) })))
    if (kept.length) for (const x of [0.66, -0.66, -1.32]) if (out.length < n && ![...taken, ...kept].some(t => Math.abs(t.x - x) < CARD_W && Math.abs(t.z + 0.72) < CARD_H)) out.push({ x, z: -0.72 })
    if (!kept.length) for (const z of [-0.95, 0.05, 1.05]) for (let x = -1.35; x < 1.5; x += CARD_W + 0.07) if (out.length < n && !taken.some(t => Math.abs(t.x - x) < CARD_W && Math.abs(t.z - z) < CARD_H)) out.push({ x, z })
    while (out.length < n) { const k = out.length; out.push({ x: -1.3 + (k % 12) * 0.12, z: -0.4 + (k % 12) * 0.05 }) }
    // Places given away a moment ago may not be filled yet.
    const all = out.map(p => toTable(seat, p.x, p.z)); given.push(...all.map(p => ({ ...p, until: now + 1200 }))); return all
  }
  /** `seen` are the fronts from a pile somebody looks through, which the view of the table does not have. */
  const put = (ids: string[], up: boolean, reveal = false, seen: SeenCard[] = []) => {
    const f = up && !game.info.hidden.includes(me) ? field() : null, at = new Map<string, { x: number; z: number }>()
    // Cards known to us go where cards of their kind go. Where others see only the back, that would tell what they are.
    if (f) {
      const now = Date.now(), there = new Set(f.views.filter(v => v.zone === TABLE).map(v => v.id)); given = given.filter(g => g.until > now && !(g.card && there.has(g.card.id)))
      const coming = given.flatMap(g => g.card ?? []), views = [...f.views.filter(v => !coming.some(c => c.id === v.id)), ...coming], cards = ids.map(id => ({ id, front: (seen.find(c => c.id === id) ?? f.views.find(v => v.id === id))?.front ?? null }))
      const homes = homePlaces({ ...f, views }, cards, given.filter(g => !g.card)).filter(h => h !== null)
      for (const { card } of homes) { const p = { x: card.x, z: card.z }; at.set(card.id, p); given.push({ ...p, card, until: now + 1200 }) }
      // With other cards among them, the server chooses all the places and says so itself.
      if (homes.length === ids.length) for (const n of new Set(homes.map(h => h.full))) if (n) log(n)
    }
    const rest = ids.filter(id => !at.has(id)); if (rest.length) free(rest.length).forEach((p, i) => at.set(rest[i], p))
    // Only the server knows what a hidden card is, and so which row it goes to.
    game.place(ids.map(id => ({ id, ...at.get(id)! })), up, reveal, false, up && rest.length > 0)
  }
  const browse = (seat: number, zone: string) => {
    const z = game.zone(zone)!, seen = game.open(seat, zone)
    if (seat === SHARED && watching && seen) return pileWindow(game, z.label, seen, null, put)
    // Piles that everybody can see need no question to the server. Looking into the others is told to all.
    if ((seat === me || seat === SHARED) && !(z.owner && seen)) return watching ? undefined : game.browse(zone)
    if (seen) pileWindow(game, seat === me ? z.label : seat === SHARED ? sharedName(z).replace(/^./, c => c.toUpperCase()) : `${z.label} of ${game.player(seat)?.name}`, seen, seat === me || seat === SHARED ? zone : null, put)
  }

  // ---- Commands: typed, from scripts and from the plugin's buttons.
  const context = (ids: string[]): Lines => ({ room: info, ids, me, spots: free })
  const local: Record<Local['local'], () => void> = {
    clear: clearLog, home: () => camera.reset(), beep: () => sound('alert'), spawn: () => spawnWindow(game, free), packs: () => library('packs'), 'hide-log': () => {},
    fullscreen: () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}),
  }
  const steps = (what: (ToServer | Local)[] | string) => { if (typeof what === 'string') log(what); else for (const s of what) if ('local' in s) local[s.local](); else game.send(s) }
  const run = (line: string, ids: string[]) => { const r = parseLine(line, context(ids)); steps(r.steps); for (const e of r.errors) log(e) }
  // ---- Our plugin: its buttons, and what they do.
  const own = (): Field | null => (watching ? null : { ours: info.ours ?? PLAIN, views: game.views(), me, seat: seats[me], hidden: game.info.hidden.includes(me), lines: context([]) }), field = () => (info.ours ? own() : null)
  function finish(d: Done, f: Field) {
    for (const s of d.steps) if (!('local' in s) && s.do === 'place' && s.up && s.moves.every(m => f.views.find(v => v.id === m.id)?.zone !== TABLE)) input.play(s.moves, true, s.free); else if (!('local' in s) && s.do === 'browse' && !s.n) browse(seatOf(s.zone, me), s.zone); else steps([s])
    for (const n of d.notes) log(n)
    if (d.pick) { const { hint, then } = d.pick; input.pickCard(hint, id => { const now = own()!; finish(then(id, now), now) }) }
  }
  const buttons = (id: string) => { const f = own(); return f ? [...buttonsFor(f, id), ...pileButtons(f, id)] : [] }
  const pushed = (b: Button, id: string | null) => { const f = own(); if (f) finish(press(b, f, id), f) }
  const barItem = (b: Button): MenuItem => [b.label, b.menu ? b.menu.map(barItem) : () => pushed(b, null), ...(b.do && 'run' in b.do ? ({ '/draw': ['D'], '/flip': ['C'] }[b.do.run] ?? []) : [])] as MenuItem

  /** The menu around a single card, and the card it is open for. It closes when that card goes to another zone. */
  let around: string | null = null, aroundIn = ''
  const radial = new RadialMenu($('radial'), { back: () => input.deselect(), hide: () => { around = null; pinPreview(null) }, grab: e => { const id = around; around = null; pinPreview(null); radial.hide(); if (id) input.grab(e, id) }, icons: !!info.ours?.energyIcons })
  function drawAround() {
    const zone = around ? cards.cards.get(around)?.view.zone : undefined, menu = around && zone === aroundIn ? input.menuOf(around) : null; if (menu) radial.show(menu); else { around = null; pinPreview(null); if (radial.open) radial.hide() }
    redraw()
  }
  /** Buttons for the pile or the prize that was clicked: those of our plugin. */
  function drawScripts() {
    drawAround()
    const id = cards.focus, v = id ? cards.cards.get(id)?.view : undefined, own = v && v.zone !== HAND && v.zone !== TABLE ? buttons(id!) : [], box = $('scripts'), rows = [...new Set(own.map(b => b.row ?? 0))].sort()
    const button = (b: Button) => el('button', { textContent: b.label, onclick: (e: Event) => { (e.currentTarget as HTMLElement).blur(); pushed(b, id) }, ...(isOn(b, v!) ? { className: 'on', ariaPressed: 'true' } : {}) }), taxed = tax && v?.tax ? [el('span', { textContent: `${tax.label} ${v.tax}` })] : []
    box.hidden = !own.length; box.replaceChildren(...rows.map((r, i) => el('div', {}, ...(i ? [] : taxed), ...own.filter(b => (b.row ?? 0) === r).map(button))))
  }
  /** Keeps the menu over its card, and the buttons at the top edge of theirs, wherever you look. */
  function placeScripts() {
    const box = $('scripts'), own = radial.open && around ? cards.cards.get(around) : undefined
    if (own) {
      const p = own.now.p.clone().project(camera.cam); radial.place((p.x + 1) / 2 * innerWidth, (1 - p.y) / 2 * innerHeight)
      // The picture of the card stays up while its menu is open. The disc's settled place is used, not its scaled one, which is still growing when the menu opens.
      const d = $('radial'), l = d.offsetLeft, t = d.offsetTop; pinPreview(own.view.front ?? null, { left: l, top: t, right: l + d.offsetWidth, bottom: t + d.offsetHeight })
    } else pinPreview(null)
    const c = box.hidden ? undefined : cards.cards.get(cards.focus!); if (!c) return
    const p = c.now.p.clone(), k = seats[me].yaw ? 1 : -1
    // Over the pile, also while its cards are being shuffled.
    if (!game.zone(c.view.zone)?.grid) { const at = cards.spot(c.view.holder, c.view.zone); p.x = at.x; p.z = at.z }
    p.z += k * CARD_H / 2
    p.project(camera.cam)
    const side = Math.max(120, box.offsetWidth / 2 + 4)
    box.style.left = `${Math.max(side, Math.min(innerWidth - side, (p.x + 1) / 2 * innerWidth))}px`; box.style.top = `${Math.max(60, Math.min(innerHeight - 20, (1 - p.y) / 2 * innerHeight))}px`; box.style.visibility = p.z < 1 ? '' : 'hidden'
  }
  const say = $('say') as HTMLInputElement
  const whisper = (seat: number) => { say.value = `/w ${seat + 1} `; say.focus() }
  const propose = (label: string, what: Proposal): MenuItem => [label, () => game.send({ do: 'propose', what })]
  const dieMenu = (): MenuItem[] => [
    ...[4, 6, 8, 10, 12, 20, 100].map((n): MenuItem => [`D${n}`, () => game.roll(n), n === 6 ? '6' : n === 20 ? '2' : undefined]), ['Coin', () => game.roll(2), 'C'],
    ['Several or other dice…', () => ask('Which dice? For example 3d6, 10d2 for coins, or d7', '2d6', t => { const m = /^\s*(\d*)\s*d\s*(\d+)\s*$/i.exec(t); if (m) run(`/roll d${m[2]} ${m[1] || 1}`, []); else log('Write dice like 3d6') })],
    ['Random number…', () => ask('Random number from … to …', '1,100', t => run(`/random ${t}`, []))], ['Pick a player by chance', () => game.send({ do: 'pick' })],
  ]
  const everybody = (): MenuItem[] => [propose('New game', 'new-game'), propose('Clear the table', 'clear-table'), propose('Shuffle all decks', 'shuffle-all'), propose('Pass all hands clockwise', 'swap-clockwise'), propose('Pass all hands counterclockwise', 'swap-counterclockwise')]
  const plain = info.actions.filter(a => a.kind !== 'SPAWNPLAYERICON'), act = (a: (typeof plain)[number]): MenuItem => [a.label, () => steps(action(a, context([]))), a.kind === 'DRAWCARD' ? 'D' : a.kind === 'ALLYOURCARDSMAKERIGHT0DEGREES' ? 'U' : undefined]
  const tableMenu = (): MenuItem[] => [
    ...(plain.some(a => a.kind === 'DRAWCARD') ? [] : [['Draw a card', () => game.draw(), 'D'] as MenuItem]), ...plain.map(act), ['Dice and chance…', dieMenu()],
    ...(plain.some(a => a.kind === 'SPAWNCARD') ? [] : [['Make a card or token…', local.spawn] as MenuItem]), [game.info.hidden.includes(me) ? 'Show my cards on the table again' : 'Hide my cards on the table', () => game.send({ do: 'hide' })],
    game.info.out.includes(me) ? ['Come back into the game', () => game.send({ do: 'out', on: false })] : ['I am out of the game', () => game.send({ do: 'out', on: true })],
    ...(game.info.arrows.length ? [['Wipe all arrows and marks', () => game.send({ do: 'erase' })] as MenuItem] : []), ['For everybody (all must agree)…', everybody()],
  ]
  // A close look at what just happened. Only for a seated player, and only while nothing else needs the screen.
  let asks = false, votes = false
  const panel = new ActionPanel($('action'), () => !!info.ours?.energyIcons)
  const shot = new ActionCam({ base: camera.cam, eligible: () => !watching && camera.ready && !options.calm && !document.hidden && !input.busy() && !asks && !votes && !document.querySelector('dialog[open]:not(.passing)') && !!$('menu').hidden, pose: id => { const c = cards.cards.get(id); return c && c.view.faceUp && !!c.view.front && c.view.zone !== HAND ? c.now : null } })
  // The animations of resolved actions, and the close looks that go with them. Only the camera is let go by a dismissal: the animations go on.
  const stage = new Stage(room.scene, effects), seatAt = (i: number) => seats[i] ?? seats[0], up = new Vector3(0, 1, 0)
  /** Where a place is in the world. A pile or a hand is a flat card on it; an unknown zone gives the hand's point. */
  const poseOf = (place: BattlePlace): CardPose => {
    if (place.at === 'card') {
      const seat = seatAt(place.seat), live = cards.cards.get(place.id)
      return { p: new Vector3(place.x, live?.view.zone === TABLE ? live.y : CARD_T / 2 + 0.004, place.z), q: new Quaternion().setFromAxisAngle(up, seat.yaw - place.turn * Math.PI / 2), s: 1 }
    }
    const owner = seatOf(place.zone, place.seat), seat = seatAt(owner === SHARED ? me : place.seat)
    const at = place.zone !== HAND && cards.hasZone(place.zone) ? cards.spot(owner, place.zone) : toTable(seat, 0, 1.55)
    return { p: new Vector3(at.x, CARD_T / 2 + 0.004, at.z), q: new Quaternion().setFromAxisAngle(up, seat.yaw), s: 1 }
  }
  /** What an action looks like with every place in the world. The positions are frozen by the server, so they are read once. */
  const castOf = (action: BattleAction): Cast | null => {
    if (action.source.at === 'card' && !action.source.front.url) return null
    const known = new Map<string, CardPose>(), at = (place: BattlePlace) => { const k = JSON.stringify(place); let p = known.get(k); if (!p) known.set(k, p = poseOf(place)); return p }
    return { action, source: at(action.source), at, calm: options.calm }
  }
  const playback = new Playback({ stage, camera: shot, cast: castOf, pretend: (id, pose, front) => cards.pretend(id, pose, front), live: id => cards.cards.get(id)?.now ?? null, gone: id => cards.cards.get(id)?.view.zone !== TABLE, animate })
  // Dismissing with a press or a key lets go of the camera only, and says whether there was a shot to dismiss.
  const input = connect({ canvas, camera, cards, game, figures, reach: ray => room.reach(ray), seats, marks, redraw, browse, put, free, run, steps, field, buttons, press: pushed, tableMenu, personMenu, whisper, selected: open => { around = open ?? null; aroundIn = open ? cards.cards.get(open)?.view.zone ?? '' : ''; drawScripts() }, shot: { get active() { return shot.active }, dismiss: () => { const was = shot.active; playback.release(); return was } } })

  // ---- Buttons.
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
        ['Dice', dieMenu()], [deck ? 'Decks' : 'Load a deck', () => void deckWindow(game, () => library())], ...(info.ours && !info.ours.tokens ? [] : [[info.ours ? 'Make a token' : 'Make a card', local.spawn] as MenuItem]),
      ] as MenuItem[]),
      ...(watching && game.head === null ? [] : voice.on ? [options.mic === 'push' ? [voice.muted ? 'Hold V to talk' : 'Talking', () => voice.mute()] : [voice.muted ? 'Unmute' : 'Mute', () => voice.mute(), 'V'], [options.mic === 'push' ? 'Use open mic' : 'Use push to talk', () => { setOption('mic', options.mic === 'push' ? 'open' : 'push'); voice.mode() }], [watching ? 'Stop talking' : 'Leave voice', () => voice.stop()]] : [[`${watching ? 'Talk' : 'Voice'}${voice.talkers ? ` (${voice.talkers} talking)` : ''}`, () => void voice.start()]]) as MenuItem[],
      ...(game.players.length < 2 ? [['Invite', () => void invite()] as MenuItem] : []),
      ['Menu', [['Cards and deck editor', () => library(), 'L'], ['Booster packs', () => library('packs')], ['Invite others', () => void invite()], ...(watching ? [] : [['Saved games', () => game.send({ do: 'saves' })]] as MenuItem[]), ...(game.host === me && !watching ? [[game.locked ? 'Change the password' : 'Set a password', () => passwordWindow(game)], [game.playersOnly ? 'Let people watch again' : 'Players only: nobody may watch', () => game.send({ do: 'playersonly', on: !game.playersOnly })]] as MenuItem[] : []),
        ...(trace ? [['Download music trace', downloadTrace] as MenuItem] : []),
        ...(heads.length + nameless.length ? [['People watching…', [...heads.map((w): MenuItem => [w.name, personMenu(w.seat)]), ...nameless.map((u): MenuItem => [unnamed(u.n), [sendAway(unnamed(u.n), u.id)]])]]] as MenuItem[] : []), ...(watching && game.head === null ? [] : [[watching ? 'You: name, portrait' : 'You: name, portrait, playmat', you]] as MenuItem[]), [watching ? 'Options' : 'Options and chat buttons', () => optionsWindow(game, drawCanned, look, voice, speech, music)], ['Help', () => toggleHelp(watching ? flying : help)]]],
    ])
    $('bar').querySelectorAll('button').forEach(b => { if (b.textContent === 'Load a deck' || b.textContent === 'Unmute' || b.textContent === 'Talking') b.classList.add('main') })
  }
  say.hidden = watching
  const enter = (line: string) => run(line, [...cards.selected])
  function drawCanned() { $('canned').replaceChildren(...(watching ? [] : canned(game)).map(l => el('button', { textContent: l, onmousedown: (e: Event) => e.preventDefault(), onclick: () => { enter(l); say.blur() } }))) }
  drawCanned()
  const suggesting = suggestions(say, info.plugin)
  say.onkeydown = e => { if (suggesting(e)) return; if (e.key === 'Enter') { enter(say.value); say.value = ''; say.blur() } else if (e.key === 'Escape') say.blur() }
  // Letting go counts wherever the focus is by then; in another window it would go unnoticed, so leaving counts too.
  let held = false; const release = () => { if (held) { held = false; voice.key(false) } }
  addEventListener('keyup', e => { if (e.key.toLowerCase() === 'v') release() }); addEventListener('blur', release)
  say.onfocus = () => { $('log').scrollTop = $('log').scrollHeight }
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).matches('select, input, textarea')) return
    if (e.key.toLowerCase() === 'l') { e.preventDefault(); library() } else if (e.key.toLowerCase() === 'v') { if (!e.repeat) { held = true; voice.key(true) } } else if (e.key === 'Enter' && !(e.target as HTMLElement).matches('button') && !watching) { e.preventDefault(); say.focus() }
  })

  if (fly) {
    addEventListener('keydown', e => {
      fly.fast = e.shiftKey; if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).matches('select, input, textarea')) return
      if (fly.key(e.code, true)) { e.preventDefault(); redraw() }
    })
    addEventListener('keyup', e => { fly.fast = e.shiftKey; fly.key(e.code, false) }); addEventListener('blur', () => fly.stop())
  }

  const QUESTIONS: Record<Proposal, string> = { 'swap-clockwise': 'pass all hands clockwise', 'swap-counterclockwise': 'pass all hands counterclockwise', 'clear-table': 'remove every card from the table for good', 'shuffle-all': 'shuffle all decks', 'new-game': 'start a new game with the same decks', load: 'go back to the saved game' }
  function vote(m: Extract<ToClient, { t: 'vote' }>) {
    votes = !!m.what && m.ask; if (votes) playback.release()
    const box = $('vote'); box.hidden = !m.what; if (!m.what) return
    const answer = (yes: boolean) => () => game.send({ do: 'agree', yes }), own = !watching && !m.ask && m.by === game.player(me)?.name
    box.replaceChildren(el('p', { textContent: `${own ? 'You want' : `${m.by} wants`} to ${QUESTIONS[m.what]}${m.name ? ` "${m.name}"` : ''}.` }), ...(m.ask ? [el('div', { className: 'row' }, el('button', { className: 'main', textContent: 'Agree', onclick: answer(true) }), el('button', { textContent: 'No', onclick: answer(false) }))]
      : [el('p', { textContent: `Waiting for ${m.waiting.join(', ')}` }), ...(own ? [el('button', { textContent: 'Never mind', onclick: answer(false) })] : [])]))
  }

  /** What the server asks for a card or while a game is set up, and whom everybody waits for. */
  function asked({ asked: a }: Extract<ToClient, { t: 'asked' }>) {
    asks = !!a?.question; if (asks) { playback.release(); around = null; drawAround() }
    const box = $('asked'), byHand = $('byhand'); box.hidden = !a; byHand.hidden = !a || !!a.card || watching; setting = !!a; drawTurn(); if (!a) return
    byHand.onclick = () => game.send({ do: 'byhand' })
    const parts = questionBox(a, watching, !!info.ours?.energyIcons, m => game.send(m)); box.replaceChildren(...parts); box.hidden = !parts.length
  }

  // An animated shot on a narrow window puts its panel along the bottom, so that the points keep the top.
  const showPanel = () => panel.show(shot.shown, shot.box(innerWidth, innerHeight), shot.animated && innerWidth < innerHeight)
  const resize = () => { gl.setSize(innerWidth, innerHeight, false); camera.cam.aspect = innerWidth / innerHeight; camera.cam.updateProjectionMatrix(); redraw(); showPanel() }
  addEventListener('resize', resize); resize()

  /** Tells the others where you look, if that changed. */
  function tellGaze(t: number) {
    const g = camera.gaze(), round3 = (n: number) => Math.round(n * 1000) / 1000, now = { eye: g.eye.map(round3), yaw: round3(g.yaw), pitch: round3(g.pitch) }, text = JSON.stringify(now)
    if (text !== told) { told = text; toldAt = t; game.gaze(now) }
  }
  const shy = new Shy(); let reached = 'null', reachedAt = 0
  /** Moves your own hand to what you drag, and tells the others where it is, as far as they may know. */
  function tellReach(t: number) {
    const held = input.held(); figures.reachFor(held && held.p)
    const at = shy.at(t, held && { ...held, p: toSeat(seats[me], held.p.x, held.p.z) }), text = JSON.stringify(at)
    if (text !== reached && (!at || t - reachedAt > REACH_MS)) { reached = text; reachedAt = t; game.reach(at) }
  }
  // Nothing is drawn in a hidden tab, so nothing would tell that the hand is back. Whoever still drags when they return, reaches again.
  if (!watching) document.addEventListener('visibilitychange', () => { if (document.hidden && reached !== 'null') { reached = 'null'; game.reach(null) } })
  // The server tells everybody, you too: so all hear the same, once, and both heads bounce or neither. It has to know first that you are there.
  const bumps = new Bumps((seat, hard) => { tellGaze(performance.now()); game.bump(seat, hard) }), faced = !watching || game.head !== null
  void readyKiss()

  /** Draws only while something changes, so an idle table costs next to nothing. */
  let last = performance.now(), told = '', toldAt = 0
  const speed = new URLSearchParams(location.search).has('fps') ? { frames: 0, work: 0, since: last, renderer: rendererName(gl.getContext()) } : null
  let rendered = false
  function frame(t: number) {
    if (options.adaptive && rendered) resolution.sample(t - last)
    rendered = false
    const dt = Math.min(0.05, (t - last) / 1000); last = t
    if (!watching) tellReach(t)
    if (figures.talk(s => Math.max(voice.level(s), speech.level(s)))) awake = true
    music.duck(voice.talking || speech.reading)
    const goal = input.raiseGoal(), lifting = Math.abs(goal - cards.raise) > 0.002
    // Of the other tables only a few steps are drawn each second. Nothing at ours changed then.
    const elsewhere = others.update(game.clock.now, shot.view)
    if (awake || cards.dirty || lifting || speed || shot.active || playback.busy) {
      rendered = true
      if (gl.getPixelRatio() !== resolution.ratio) gl.setPixelRatio(resolution.ratio)
      const before = performance.now()
      cards.raise = lifting ? cards.raise + (goal - cards.raise) * (1 - Math.exp(-dt * 11)) : goal
      const flying = camera.update(dt), face = faced ? figures.myFace(camera.gaze()) : null; figures.mineAt = face
      if (face) bumps.update(t, face, figures.faces(), camera)
      if (flying) input.follow()
      const posing = figures.update(dt, s => cards.handSize(s), camera.cam.position, camera.gaze()), moving = cards.update(dt), shining = holograms.update(dt, camera.cam.position, cards.dragged.keys().next().value ?? cards.pointed), rolling = dice.update(dt), glowing = effects.update(dt); shot.update(t)
      // Playback comes after the cards are placed, and its copies of cards are written over them.
      const playing = playback.update(t), shooting = shot.update(t); if (cards.dirty) cards.write()
      // Your hand and the holograms step aside while a close look is on, and are back in the frame it ends.
      if (cards.closeUp !== shot.active) { cards.closeUp = shot.active; holograms.hidden = shot.active; document.body.classList.toggle('shot', shot.active); if (shot.active) showPreview(null); cards.update(0) }
      showPanel()
      drawSprites(); room.draw(gl, shot.view); placeScripts()
      awake = flying || posing || moving || shining || rolling || glowing || lifting || shooting || playing
      if (speed) { speed.frames++; speed.work += performance.now() - before }
    } else if (elsewhere) { drawSprites(); room.draw(gl, shot.view) }
    voice.update(camera.cam, (s, to) => figures.mouth(s, to))
    if (t - toldAt > GAZE_MS && faced) tellGaze(t)
    if (speed && t - speed.since > 1000) { $('fps').textContent = `${Math.round(speed.frames * 1000 / (t - speed.since))} fps · ${(speed.work / speed.frames).toFixed(1)} ms per frame · ${gl.info.render.calls} draws · ${cards.cards.size} cards · ${canvas.width}×${canvas.height} · ${speed.renderer}`; Object.assign(speed, { frames: 0, work: 0, since: t }) }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  if (watching && game.head !== null) voice.listen()
  if (import.meta.env?.DEV) Object.assign(window, { __t: { press: (id: string, n: number) => pushed(buttons(id)[n], id), gl, game, cards, camera, figures, holograms, room, others, dice, voice, redraw, put, free, run, input, marks, info, shot, playback } })
  // Hidden tabs and nothing else: the shots stop, and the copies of cards go with them.
  document.addEventListener('visibilitychange', () => { if (document.hidden) playback.stop() })

  return {
    soundtrack, disconnectMusic,
    players() { hum(); void players() },
    change(c: Change) { hum(); cards.sync(game.views(), c); if (c.instant) playback.stop(); if (c.actions?.length && !document.hidden) playback.offer(c.actions, performance.now()); if (c.cue && !document.hidden) playback.cue(c.cue, performance.now()); for (const { seat, p } of cards.touched) figures.touch(seat, p); holograms.sync(c.played); if (c.cries) void cry(game.room!.plugin, c.cries); input.arrived(); if (game.info.arrows.length) drawMarks(); drawScripts(); redraw() },
    table() { hum(); drawTurn(); drawStats(); drawMarks(); void players(); redraw() },
    vote, asked, playable: () => { shine(); drawAround() },
    saves(l: SavedGame[]) { savesWindow(game, l) },
    gaze(seat: number, g: Gaze) { if (seat >= WATCHERS) gazes.set(seat, g); figures.look(seat, g); redraw() },
    reach(seat: number, at: [x: number, z: number] | null) { figures.reach(seat, at); redraw() },
    bump(seats: [number, number], hard: boolean) {
      const own = watching ? game.head : me
      // Heads you do not want to see are not there for you.
      if (options.hideHeads && seats.some(s => s !== own && s >= WATCHERS)) return
      void bumpSound(hard); if (hard && own !== null && seats.includes(own)) { camera.bounce(); redraw() }
    },
    voice(m: Parameters<Voice['list']>[0]) { voice.list(m) },
    signal(from: string, data: string) { voice.signal(from, data) },
    speak(seat: number, text: string, lang?: string) { if (!quiet.has(whose(seat))) speech.say(seat, text, lang) },
    /** Connected again. The server forgot where you look and reach, and tells who else does. */
    again() {
      if (connection) {
        connection = undefined
        music.useSync(null)
      }
      told = ''; reached = 'null'; linked = true; figures.letGo(); shine(); voice.again(); playback.stop()
    },
    gone() { linked = false; redraw(); voice.gone(); connection?.close(); music.close(); playback.stop() },
    roll(seat: number, text: string, r: Parameters<Dice['play']>[0]) { dice.play(r, seat, text); sound(r.dice[0].kind === 'coin' ? 'flipcoin' : 'rolldie'); redraw() },
    browse(zone: string, list: Parameters<typeof pileWindow>[2], part: boolean) { const z = game.zone(zone)!, name = zone === HAND ? 'your hand' : z.shared ? `the ${sharedName(z)}` : `your ${z.label}`; pileWindow(game, part ? `The top of ${name}` : name.replace(/^./, c => c.toUpperCase()), list, zone, put, part) },
  }
}
