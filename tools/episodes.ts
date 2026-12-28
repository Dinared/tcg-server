/** Turns episodes of Kaggle's Pokémon TCG AI Battle into matches for the background tables: node tools/episodes.ts <folder of episodes> <folder for matches> */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apply, begin, type Action, type Board, type Kind, type Match, type Move, type Spot } from '../shared/replay.ts'

export const LICENSE = 'CC0-1.0'
const GUESSED = 'How long each move took. The source has the order of all moves, hidden cards included, but no times a person would need.'

// ---- What is used of an episode. Its first step holds the whole game as the judge saw it: before each choice, what happened since the last one and what lies where.
interface Known { id: number; name: string; serial: number }
interface InPlay extends Known { energyCards: Known[]; tools: Known[]; preEvolution: Known[] }
interface Side { active: (InPlay | null)[]; bench: InPlay[]; deck: Known[]; hand: Known[]; discard: Known[]; prize: (Known | null)[] }
interface Log { type: string; playerIndex?: number; serial?: number; serialTarget?: number; serialAfter?: number; serialActive?: number; serialBench?: number; fromArea?: number; toArea?: number; result?: number }
interface Frame { current: { players: Side[]; stadium: (Known & { playerIndex: number })[] }; logs: Log[]; select: { option?: unknown[] } | null }
export interface Episode { info: { EpisodeId: number }; steps: { visualize?: Frame[] }[][] }

const DECK = 1, HAND = 2, DISCARD = 3, ACTIVE = 4, BENCH = 5, PRIZE = 6, STADIUM = 7, LOOKING = 12
/** Numbers of cards from here on are trainers in this source. It does not name the kind. */
const TRAINERS = 1079
/** Only a colour is kept of a name. */
function lookOf(c: Known): Match['looks'][number] {
  const kind = kindOf(c); if (kind === 'trainer') return [kind]
  if (kind === 'energy') { const by = /\{(\w)\}/.exec(c.name)?.[1] ?? { Grass: 'G', Psychic: 'P', Fighting: 'F' }[/Grass|Psychic|Fighting/.exec(c.name)?.[0] ?? '']; return by ? [kind, by] : [kind] }
  let h = 0; for (const q of c.name) h = (h * 31 + q.charCodeAt(0)) >>> 0; return [kind, h % 7]
}
const kindOf = (c: Known): Kind => (c.id >= TRAINERS ? 'trainer' : / Energy$/.test(c.name) ? 'energy' : 'pokemon')

/** The same numbers each time, so converting again changes nothing. */
function dice(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32 } }
/** How long the hands need for a move before the next one can begin, in seconds. */
const HANDLING: Record<Action, number> = { draw: 0.6, take: 0.8, return: 0.5, prize: 0.5, play: 1.4, attach: 1.2, evolve: 1.4, switch: 1.4, attack: 2.4, discard: 0.6, shuffle: 4, coin: 1.8, turn: 1.6, win: 3 }

/** Where each card lies, as text, to compare our board with what the source says. */
function places(b: Board): Map<number, string> {
  const at = new Map<number, string>(); b.piles.forEach((p, seat) => { for (const [spot, pile] of Object.entries(p)) for (const c of pile) at.set(c, `${spot} ${seat}`) })
  for (const [c, host] of b.on) at.set(c, `on ${host}`)
  return at
}

/** `fixes` counts places the log did not explain, which were taken from the board that the source shows after it. */
export function convert(e: Episode): { match: Match; fixes: number } {
  const frames = e.steps[0]?.[0]?.visualize; if (!frames?.length) throw new Error('No moves in this episode')
  const looks: Match['looks'] = [], decks: number[][] = [], numbers = new Map<number, number>(), kinds = new Map<number, number>()
  // Before the first move all cards are still in the decks.
  for (const p of frames[0].current.players) decks.push(p.deck.map(c => {
    numbers.set(c.serial, numbers.size); let k = kinds.get(c.id); if (k === undefined) { kinds.set(c.id, k = looks.length); looks.push(lookOf(c)) }
    return k
  }))
  if (decks.length !== 2 || decks.some(d => !d.length)) throw new Error('This episode does not start with two decks')
  const no = (serial: number | undefined) => { const n = numbers.get(serial!); if (n === undefined) throw new Error(`Unknown card ${serial}`); return n }
  const moves: Move[] = [], random = dice(e.info.EpisodeId), board = begin({ decks }); let at = 1, fixes = 0
  const add = (seat: number, action: Action, card?: number, target?: number | Spot) => {
    const m: Move = { at: Math.round(at * 10) / 10, seat, action, ...(card === undefined ? {} : { card }), ...(target === undefined ? {} : { target }) }
    moves.push(m); apply(board, m); at += HANDLING[action]
  }
  const trainer = (card: number) => looks[decks.flat()[card]][0] === 'trainer'
  frames.forEach((f, i) => {
    // The choice before this was a real one; how long somebody thinks about it is not known. More to choose from takes longer.
    const choices = frames[i - 1]?.select?.option?.length ?? 1
    if (f.logs.length && choices > 1) at += (1 + Math.log2(choices) * 1.3) * (0.5 + random())
    for (const l of f.logs) {
      const seat = l.playerIndex ?? 0
      switch (l.type) {
        case 'Draw': add(seat, 'draw', no(l.serial)); break
        case 'Shuffle': add(seat, 'shuffle'); break
        case 'Coin': add(seat, 'coin'); break
        case 'TurnStart': add(seat, 'turn'); break
        case 'Attack': add(seat, 'attack', no(l.serial)); break
        case 'Result': if (l.result === 0 || l.result === 1) add(l.result, 'win'); break
        case 'Evolve': add(seat, 'evolve', no(l.serial), no(l.serialTarget)); break
        case 'Attach': add(seat, 'attach', no(l.serial), no(l.serialTarget)); break
        case 'MoveAttached': add(seat, 'attach', no(l.serial), no(l.serialAfter)); break
        case 'Switch': add(seat, 'switch', no(l.serialActive), no(l.serialBench)); break
        case 'Play': { const c = no(l.serial), stadium = f.current.stadium.some(s => s.serial === l.serial); add(seat, 'play', c, stadium ? 'stadium' : trainer(c) ? 'aside' : 'bench'); break }
        case 'MoveCard': {
          const c = no(l.serial), from = l.fromArea
          // Cards somebody looks at stay on the deck here, until they go somewhere.
          if (l.toArea === LOOKING || (from === LOOKING && l.toArea !== HAND && l.toArea !== DISCARD && l.toArea !== ACTIVE && l.toArea !== BENCH)) break
          const to: Partial<Record<number, () => void>> = {
            [DECK]: () => add(seat, 'return', c), [HAND]: () => add(seat, from === DECK || from === LOOKING ? 'draw' : 'take', c), [DISCARD]: () => add(seat, 'discard', c), [PRIZE]: () => add(seat, 'prize', c),
            [ACTIVE]: () => add(seat, 'play', c, 'active'), [BENCH]: () => add(seat, 'play', c, 'bench'), [STADIUM]: () => add(seat, 'play', c, 'stadium'),
          }
          to[l.toArea!]?.(); break
        }
        // Damage, conditions and hands without a basic Pokémon move no card.
      }
    }
    // The log does not say when a used trainer goes to the discard pile. Anything else would be a mistake of ours.
    const now = places(board), want = new Map<number, [seat: number, action: Action, target?: number | Spot]>()
    f.current.players.forEach((p, seat) => {
      for (const c of p.deck) want.set(no(c.serial), [seat, 'return']); for (const c of p.hand) want.set(no(c.serial), [seat, 'take']); for (const c of p.discard) want.set(no(c.serial), [seat, 'discard'])
      for (const c of p.prize) if (c) want.set(no(c.serial), [seat, 'prize'])
      for (const [spot, row] of [['active', p.active], ['bench', p.bench]] as const) for (const c of row) if (c) {
        want.set(no(c.serial), [seat, 'play', spot]); for (const a of [...c.energyCards, ...c.tools, ...c.preEvolution]) want.set(no(a.serial), [seat, 'attach', no(c.serial)])
      }
    })
    for (const s of f.current.stadium) want.set(no(s.serial), [s.playerIndex, 'play', 'stadium'])
    const SPOT: Partial<Record<Action, Spot>> = { return: 'deck', take: 'hand', discard: 'discard', prize: 'prizes' }
    for (const [card, [seat, action, target]] of want) {
      const is = now.get(card); if (is === (action === 'attach' ? `on ${target}` : `${SPOT[action] ?? target} ${seat}`)) continue
      if (!is?.startsWith('aside') || action !== 'discard') fixes++
      add(seat, action, card, target)
    }
  })
  return { match: { id: `kaggle-${e.info.EpisodeId}`, game: 'pokemon', source: `Episode ${e.info.EpisodeId} of the Pokémon TCG AI Battle, a match between two computer players, published by Kaggle: https://www.kaggle.com/datasets/kaggle/pokemon-tcg-ai-battle-episodes-2026-08-15`, license: LICENSE, guessed: GUESSED, looks, decks, moves }, fixes }
}

/** One move in each line, so changes can be read. */
export const write = ({ moves, ...m }: Match) => `${JSON.stringify(m).slice(0, -1)},"moves":[\n${moves.map(v => JSON.stringify(v)).join(',\n')}\n]}\n`

if (import.meta.main) {
  const [from, to] = process.argv.slice(2); if (!from || !to) { console.error('Usage: node tools/episodes.ts <folder of episodes> <folder for matches>'); process.exit(1) }
  mkdirSync(to, { recursive: true })
  for (const f of readdirSync(from).filter(n => n.endsWith('.json')).sort()) {
    const { match, fixes } = convert(JSON.parse(readFileSync(join(from, f), 'utf8')) as Episode), text = write(match)
    writeFileSync(join(to, `${match.id}.json`), text)
    console.log(`${match.id}: ${match.moves.length} moves, ${Math.round(match.moves.at(-1)!.at / 60)} minutes, ${Math.round(text.length / 1000)} KB, ${fixes} fixes`)
  }
}
