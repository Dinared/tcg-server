import { PCFShadowMap, WebGLRenderer } from 'three'
import { CARD_H, CARD_W, GAP, MAT_D, seats as makeSeats, toSeat, toTable, type Seat } from '../../shared/layout.ts'
import type { PlayerInfo, Profile, RoomInfo } from '../../shared/messages.ts'
import type { DieKind, Gaze } from '../../shared/types.ts'
import { HAND, TABLE } from '../../shared/zones.ts'
import { SeatCamera } from './camera.ts'
import { CardTable } from './cards.ts'
import { Dice } from './dice.ts'
import { Figures } from './figures.ts'
import { RemoteGame, savedKey } from './game.ts'
import { connect } from './input.ts'
import { openLibrary } from './library.ts'
import { remember } from './lobby.ts'
import { profileForm, readPicture, sharePicture } from './profile.ts'
import { Room } from './room.ts'
import { loadPicture, loadTexture, paint } from './textures.ts'
import { banner, clearLog, dialog, el, log, picturesLeft, showPreview, toggleHelp, toolbar } from './ui.ts'
import { deckWindow, pileWindow } from './windows.ts'

const $ = (id: string) => document.getElementById(id)!
const GAZE_MS = 100

/** Opens a table and stays there. */
export function openTable(id: string, profile: Profile | null) {
  document.body.classList.add('playing')
  let started: ReturnType<typeof start> | null = null, begun = false, seated = !!savedKey(id)
  const waiting: (() => void)[] = [], later = (f: () => void) => { if (started) f(); else waiting.push(f) }
  const game: RemoteGame = new RemoteGame(id, profile, {
    async welcome(room, you) {
      if (!seated && you !== null) { seated = true; for (const k of ['portrait', 'mat'] as const) if (readPicture(k)) void sharePicture(id, savedKey(id)!, k) }
      if (begun) return
      begun = true; remember(id, room.plugin); if (location.search.includes('sit')) history.replaceState(null, '', `/t/${id}`)
      const back = await loadTexture(room.back).catch(() => paint(315, 440, g => { g.fillStyle = '#5b2333'; g.fillRect(0, 0, 315, 440) }))
      started = start(game, room, back); for (const f of waiting.splice(0)) f()
    },
    change: c => later(() => started!.change(c)),
    players: () => later(() => started!.players()),
    log: (lines, full) => { if (full) clearLog(); for (const l of lines) log(l.text, { name: l.name, color: game.player(l.seat ?? -1)?.color }, l.chat) },
    gaze: (seat, g) => later(() => started!.gaze(seat, g)),
    roll: (seat, name, r) => later(() => started!.roll(seat, name, r)),
    peek: f => showPreview(f),
    browse: (zone, cards) => later(() => started!.browse(zone, cards)),
    left: picturesLeft,
    notice: text => log(text),
    offline: (text, trying) => { banner(text); if (!trying) { $('banner').append(' ', el('a', { href: '/' }, 'To the start page')) } },
    online: () => banner(null),
  })
}

function start(game: RemoteGame, info: RoomInfo, back: Awaited<ReturnType<typeof loadTexture>>) {
  const canvas = $('table') as HTMLCanvasElement, me = game.me, watching = me < 0
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; gl.setPixelRatio(Math.min(devicePixelRatio, 2))
  // Seats keep their place however many players there are, so the table can grow while playing.
  const seats = makeSeats(10), spectator: Seat = { index: -1, x: 0, z: (MAT_D + GAP) / 2 + 0.6, yaw: 0 }
  const camera = watching ? new SeatCamera(spectator, 2.4) : new SeatCamera(seats[me]), room = new Room(info.zones), figures = new Figures(room.scene, seats)
  const cards = new CardTable(room.scene, seats, me, camera.cam, back, 6000, info.zones, info.step, s => figures.hold(s))
  let awake = true
  const redraw = () => { awake = true }
  const dice = new Dice(room.scene, (r, seat, name) => {
    const coin = r.dice[0].kind === 'coin', show = r.dice.map(d => (d.kind === 'coin' ? (d.value ? 'heads' : 'tails') : String(d.value))).join(', ')
    log(`${coin ? 'flips' : 'rolls'} ${coin ? (r.dice.length > 1 ? `${r.dice.length} coins` : 'a coin') : r.dice.map(d => d.kind.toUpperCase()).join(' and ')}: ${show}`, { name, color: game.player(seat)?.color })
  })

  // ---- Players: figures, mats and counters follow the list the server sends.
  const pictures = new Map<string, Promise<ImageBitmap | null>>(), picture = (url: string) => { let p = pictures.get(url); if (!p) pictures.set(url, p = loadPicture(url).catch(() => null)); return p }
  let laid = '', round = 0
  async function players() {
    const mine = ++round, list = game.players, others = list.filter(p => p.seat !== me)
    drawStats(); drawTools()
    const [faces, mats] = await Promise.all([Promise.all(others.map(p => picture(p.portrait ?? '/demo/portrait.png'))), Promise.all(list.map(p => (p.mat ? picture(p.mat) : null)))])
    if (mine !== round) return
    figures.seat(others.map((p, i) => ({ seat: p.seat, label: label(p), color: p.color, look: p.portrait ?? '', pic: faces[i] })))
    for (const p of others) if (!p.online) figures.look(p.seat, null)
    const want = JSON.stringify(list.map(p => [p.seat, p.color, p.mat]))
    if (want !== laid) {
      laid = want; const n = Math.max(2, ...list.map(p => p.seat + 1)), here = seats.slice(0, n)
      room.lay(here, here.map(s => { const i = list.findIndex(p => p.seat === s.index); return i < 0 ? null : { color: list[i].color, picture: mats[i] } }))
    }
    redraw()
  }
  const label = (p: PlayerInfo) => [p.name, ...p.stats.map((n, i) => `${info.stats[i]} ${n}`), ...(p.online ? [] : ['away'])].join(' · ')
  function drawStats() {
    const p = game.player(me), box = $('stats'); box.hidden = !p || !info.stats.length; if (!p) return
    box.replaceChildren(...info.stats.map((s, i) => el('div', { className: 'row' }, el('span', { textContent: s }), ...[-5, -1].map(n => el('button', { textContent: `−${-n}`, ariaLabel: `${s} minus ${-n}`, onclick: () => game.stat(i, n) })), el('b', { textContent: String(p.stats[i]) }), ...[1, 5].map(n => el('button', { textContent: `+${n}`, ariaLabel: `${s} plus ${n}`, onclick: () => game.stat(i, n) })))))
  }

  // ---- Cards.
  /** Free places on your mat, for cards that are not dropped anywhere in particular. */
  function free(n: number): { x: number; z: number }[] {
    const seat = seats[me], taken = game.views().filter(c => c.zone === TABLE).map(c => toSeat(seat, c.x, c.z)), out: { x: number; z: number }[] = []
    for (const z of [-0.95, 0.05]) for (let x = -1.35; x < 1.5; x += CARD_W + 0.07) if (out.length < n && !taken.some(t => Math.abs(t.x - x) < CARD_W && Math.abs(t.z - z) < CARD_H)) out.push({ x, z })
    while (out.length < n) { const k = out.length; out.push({ x: -1.3 + (k % 12) * 0.12, z: -0.4 + (k % 12) * 0.05 }) }
    return out.map(p => toTable(seat, p.x, p.z))
  }
  const put = (ids: string[], up: boolean) => { const at = free(ids.length); game.place(ids.map((id, i) => ({ id, ...at[i] })), up) }
  const browse = (seat: number, zone: string) => {
    const z = game.zone(zone)!, seen = game.open(seat, zone)
    // Piles that everybody can see need no question to the server. Looking into the others is told to all.
    if (seat === me && !(z.owner && seen)) return game.browse(zone)
    if (seen) pileWindow(game, seat === me ? z.label : `${z.label} of ${game.player(seat)?.name}`, seen, seat === me ? zone : null, put)
  }
  const roll = (kinds: DieKind[]) => game.roll(kinds)
  const input = connect({ canvas, camera, cards, game, figures, seats, roll, redraw, browse, put })

  // ---- Buttons.
  const help: [string, string][] = [
    ['Hold right button', 'Look around'], ['Right click', 'Menu for a card, pile, player or the table'], ['Wheel', 'Lean straight ahead; rolling back returns to your seat'], ['Click a player', 'Look at that mat (Home goes back)'],
    ['Drag', 'Move cards; on empty table, select several'], ['Double click', 'Tap a card, draw from the deck, look through another pile'], ['Point at a card', `Read it. Press F to turn it over, T to tap, X to discard, H for hand, + and - for ${info.step > 1 ? 'damage' : 'counters'}`],
    ['D, S, U', 'Draw, shuffle, untap all'], ['6, 2, C', 'Roll a D6, roll a D20, flip a coin'], ['Enter', 'Chat'],
  ]
  const invite = async () => { const url = `${location.origin}/t/${game.id}`; try { await navigator.clipboard.writeText(url); log('Link copied. Send it to the people you want to play with') } catch { dialog('Invite', el('p', { textContent: 'Send this link to the people you want to play with:' }), el('input', { value: url, readOnly: true })) } }
  const you = () => { const d = dialog('You', profileForm((p, changed) => { game.send({ do: 'profile', profile: p }); for (const k of changed) void sharePicture(game.id, savedKey(game.id)!, k); d.close() }, 'Save'), el('p', {}, el('button', { textContent: 'Leave the table', onclick: () => leave() }))) }
  const leave = () => { const d = dialog('Leave the table?', el('p', { textContent: 'Your seat and your cards are taken off this table. To come back later, just close the page instead.' }), el('div', { className: 'row' }, el('button', { textContent: 'Leave', onclick: () => { game.send({ do: 'leave' }); d.close() } }), el('button', { textContent: 'Stay', onclick: () => d.close() }))) }
  const library = () => openLibrary(info.plugin)
  let tools = ''
  function drawTools() {
    const deck = !!game.player(me)?.deck, now = `${watching} ${deck}`; if (now === tools) return
    tools = now
    toolbar([
      ...(watching ? [] : deck ? [['Draw', () => game.draw(), 'D'], ['Shuffle', () => game.shuffle(), 'S'], ['Untap all', () => game.untapAll(), 'U']] as [string, () => void, string][] : []),
      ...(watching ? [] : [['D6', () => roll(['d6']), '6'], ['2 × D6', () => roll(['d6', 'd6'])], ['D20', () => roll(['d20']), '2'], ['Coin', () => roll(['coin']), 'C'], [deck ? 'Decks' : 'Load a deck', () => void deckWindow(game)]] as [string, () => void, string?][]),
      ['Library', library, 'L'], ['Invite', () => void invite()], ...(watching ? [] : [['You', you]] as [string, () => void][]), ['Help', () => toggleHelp(help)],
    ])
    $('bar').querySelectorAll('button').forEach(b => { if (b.textContent === 'Load a deck') b.classList.add('main') })
  }
  const say = $('say') as HTMLInputElement; say.hidden = watching
  say.onkeydown = e => { if (e.key === 'Enter') { const text = say.value.trim(); if (text) game.send({ do: 'say', text }); say.value = ''; say.blur() } else if (e.key === 'Escape') say.blur() }
  say.onfocus = () => { $('log').scrollTop = $('log').scrollHeight }
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).matches('select, input, textarea')) return
    if (e.key.toLowerCase() === 'l') { e.preventDefault(); library() } else if (e.key === 'Enter' && !(e.target as HTMLElement).matches('button') && !watching) { e.preventDefault(); say.focus() }
  })

  const resize = () => { gl.setSize(innerWidth, innerHeight, false); camera.cam.aspect = innerWidth / innerHeight; camera.cam.updateProjectionMatrix(); redraw() }
  addEventListener('resize', resize); resize()

  /** Draws only while something changes, so an idle table costs nothing. */
  let last = performance.now(), told = '', toldAt = 0
  const speed = new URLSearchParams(location.search).has('fps') ? { frames: 0, work: 0, since: last } : null
  function frame(t: number) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t
    const goal = input.raiseGoal(), lifting = Math.abs(goal - cards.raise) > 0.002
    if (awake || cards.dirty || lifting || speed) {
      const before = performance.now()
      cards.raise = lifting ? cards.raise + (goal - cards.raise) * (1 - Math.exp(-dt * 11)) : goal
      const flying = camera.update(dt); if (flying) input.follow()
      const posing = figures.update(dt, s => cards.handSize(s)), moving = cards.update(dt), rolling = dice.update(dt)
      gl.render(room.scene, camera.cam)
      awake = flying || posing || moving || rolling || lifting
      if (speed) { speed.frames++; speed.work += performance.now() - before }
    }
    if (t - toldAt > GAZE_MS && !watching) { const g = camera.gaze(), round3 = (n: number) => Math.round(n * 1000) / 1000, now = { eye: g.eye.map(round3), yaw: round3(g.yaw), pitch: round3(g.pitch) }, text = JSON.stringify(now); if (text !== told) { told = text; toldAt = t; game.gaze(now) } }
    if (speed && t - speed.since > 1000) { $('fps').textContent = `${Math.round(speed.frames * 1000 / (t - speed.since))} fps · ${(speed.work / speed.frames).toFixed(1)} ms per frame · ${gl.info.render.calls} draws · ${cards.cards.size} cards`; Object.assign(speed, { frames: 0, work: 0, since: t }) }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  if (import.meta.env?.DEV) Object.assign(window, { __t: { gl, game, cards, camera, figures, room, dice, redraw, put } })

  return {
    players: () => void players(),
    change(c: Parameters<CardTable['sync']>[1]) { cards.sync(game.views(), c); redraw() },
    gaze(seat: number, g: Gaze) { figures.look(seat, g); redraw() },
    roll(seat: number, name: string, r: Parameters<Dice['play']>[0]) { dice.play(r, seat, name); redraw() },
    browse(zone: string, list: Parameters<typeof pileWindow>[2]) { pileWindow(game, zone === HAND ? 'Your hand' : `Your ${game.zone(zone)?.label}`, list, zone, put) },
  }
}
