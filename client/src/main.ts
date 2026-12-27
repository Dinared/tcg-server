import { PCFShadowMap, WebGLRenderer } from 'three'
import { seats as makeSeats, CARD_T, PILES, toTable } from '../../shared/layout.ts'
import type { DemoData, DieKind } from '../../shared/types.ts'
import { SeatCamera } from './camera.ts'
import { CardTable } from './cards.ts'
import { Dice } from './dice.ts'
import { LocalGame } from './game.ts'
import { connect } from './input.ts'
import { Figures } from './figures.ts'
import { Room } from './room.ts'
import { openLibrary } from './library.ts'
import { loadPicture, loadTexture, paint } from './textures.ts'
import { fps, log, toggleHelp, toolbar } from './ui.ts'

const SCENES = {
  pokemon: { label: 'Pokémon, 2 players', game: 'pokemon', players: 2, size: 60, each: 0 },
  magic: { label: 'Magic, 4 players', game: 'magic', players: 4, size: 60, each: 0 },
  six: { label: 'Pokémon, 6 players', game: 'pokemon', players: 6, size: 60, each: 0 },
  stress: { label: 'Stress test: 6 players, 300 cards', game: 'magic', players: 6, size: 100, each: 50 },
} as const
const asked = new URLSearchParams(location.search).get('scene') ?? '', name = (Object.hasOwn(SCENES, asked) ? asked : 'pokemon') as keyof typeof SCENES
const scene = SCENES[name]

// On the very first start the server is still installing the plugins.
const load = async () => {
  for (let told = false; ; told = true) {
    const r = await fetch(`/api/demo?game=${scene.game}&players=${scene.players}&size=${scene.size}`)
    if (r.ok) return r
    if (!told) { log(r.status === 503 ? 'The server is installing the card plugins. The table opens when they are ready' : 'The server could not load the cards'); toolbar([['Library', () => openLibrary(scene.game)]], Object.entries(SCENES).map(([k, v]) => [k, v.label]), name, s => { location.search = `?scene=${s}` }) }
    if (r.status !== 503) throw new Error('demo failed')
    await new Promise(ok => setTimeout(ok, 1500))
  }
}
const res = await load()
const data = await res.json() as DemoData
const canvas = document.getElementById('table') as HTMLCanvasElement
const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; gl.setPixelRatio(Math.min(devicePixelRatio, 2))

const seats = makeSeats(scene.players), game = new LocalGame(seats, data.decks), camera = new SeatCamera(seats[game.me])
const [back, ...faces] = await Promise.all([loadTexture(data.back).catch(() => paint(315, 440, g => { g.fillStyle = '#5b2333'; g.fillRect(0, 0, 315, 440) })), ...seats.map(s => (s.index ? loadPicture(data.portraits[(s.index - 1) % data.portraits.length]).catch(() => null) : null))])
const room = new Room(seats), figures = new Figures(room.scene, seats, game.me, faces), copying = new Set<number>()
const cards = new CardTable(room.scene, seats, game.me, camera.cam, back, scene.players * scene.size, s => figures.hold(s))
const dice = new Dice(room.scene, (r, seat) => {
  const show = r.dice.map(d => (d.kind === 'coin' ? (d.value ? 'heads' : 'tails') : String(d.value))).join(', '), coin = r.dice[0].kind === 'coin'
  log(`${seat === game.me ? 'You' : `Player ${seat + 1}`} ${seat === game.me ? (coin ? 'flip' : 'roll') : coin ? 'flips' : 'rolls'} ${coin ? 'a coin' : r.dice.map(d => d.kind.toUpperCase()).join(' and ')}: ${show}`)
})

let awake = true
const redraw = () => { awake = true }
const roll = (kinds: DieKind[], seat = game.me) => {
  const piles = seats.flatMap(s => (['deck', 'discard'] as const).map(z => ({ ...toTable(s, PILES[z].x, PILES[z].z), h: game.count(s.index, z) * (CARD_T + 0.0004) })))
  dice.roll({ dice: kinds, seat, seats: seats.length, piles }).then(redraw, e => log(String(e.message ?? e)))
}
game.onLog = log
game.setup(scene.game, scene.each)
figures.update(0, s => game.count(s, 'hand'))
cards.sync(game.views(), { instant: true })
game.onChange = c => { cards.sync(game.views(), c); redraw() }
const input = connect({ canvas, camera, cards, game, figures, copying, roll, redraw })

const help: [string, string][] = [
  ['Hold right button', 'Look around'], ['Right click', 'Menu for a card, deck, player or the table'], ['Wheel', 'Lean straight ahead; rolling back returns to your seat'], ['Click a player', 'Look at that mat (Home goes back)'],
  ['Drag', 'Move cards; on empty table, select several'], ['Double click', 'Tap a card, or draw from the deck'], ['Point at a card', 'Read it. Press F to turn it over, T to tap, X to discard, H for hand, + and - for damage'],
  ['D, S, U', 'Draw, shuffle, untap all'], ['N', 'Player 2 comes to look at your cards'], ['6, 2, C', 'Roll a D6, roll a D20, flip a coin'],
]
toolbar([
  ['Draw', () => game.draw(game.me), 'D'], ['Shuffle', () => game.shuffle(game.me), 'S'], ['Untap all', () => game.untapAll(game.me), 'U'],
  ['D6', () => roll(['d6']), '6'], ['2 × D6', () => roll(['d6', 'd6'])], ['D20', () => roll(['d20']), '2'], ['Coin', () => roll(['coin']), 'C'], ['Snoop', () => void input.snoop(1), 'N'], ['Library', () => openLibrary(scene.game), 'L'], ['Help', () => toggleHelp(help)],
], Object.entries(SCENES).map(([k, v]) => [k, v.label]), name, s => { location.search = `?scene=${s}` })

addEventListener('keydown', e => { if (e.key.toLowerCase() === 'l' && !e.ctrlKey && !e.metaKey && !e.altKey && !(e.target as HTMLElement).matches('select, input')) { e.preventDefault(); openLibrary(scene.game) } })
const resize = () => { gl.setSize(innerWidth, innerHeight, false); camera.cam.aspect = innerWidth / innerHeight; camera.cam.updateProjectionMatrix(); redraw() }
addEventListener('resize', resize); resize()

/** Draws only while something changes, so an idle table costs nothing. The stress test always draws, to measure speed. */
let last = performance.now(), frames = 0, since = last, work = 0
function frame(t: number) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t
  const goal = input.raiseGoal(), lifting = Math.abs(goal - cards.raise) > 0.002
  if (awake || cards.dirty || lifting || name === 'stress') {
    const start = performance.now()
    cards.raise = lifting ? cards.raise + (goal - cards.raise) * (1 - Math.exp(-dt * 11)) : goal
    const flying = camera.update(dt); if (flying) input.follow()
    for (const s of copying) figures.look(s, camera.gaze())
    const posing = figures.update(dt, s => cards.handSize(s)), moving = cards.update(dt), rolling = dice.update(dt)
    gl.render(room.scene, camera.cam)
    awake = flying || posing || moving || rolling || lifting
    work += performance.now() - start; frames++
  }
  if (t - since > 1000) {
    fps(name === 'stress' ? `${Math.round(frames * 1000 / (t - since))} fps · ${(work / Math.max(1, frames)).toFixed(1)} ms per frame · ${gl.info.render.calls} draws · ${cards.cards.size} cards` : '')
    since = t; frames = work = 0
  }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
// Test only: the player in front of you gets curious shortly after the start.
if (name !== 'stress') setTimeout(() => void input.snoop(1), 2500)
if (import.meta.env?.DEV) Object.assign(window, { __t: { gl, game, cards, camera, figures, copying, room, roll, redraw } })
