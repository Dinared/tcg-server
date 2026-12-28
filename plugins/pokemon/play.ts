import { randomInt } from 'node:crypto'
import { field } from '../../server/cardDb.ts'
import type { GameCard } from '../../server/game.ts'
import type { Carried, PlayQuestion, PlayTable } from '../../server/rules/code.ts'
import type { Amount, Kind, Line, Mon, Pick, Place, Special, Step, Test, Who } from './text.ts'

/**
 * Carries out what a card says, step by step. What is still to do is plain data that is saved with the table, so a card can wait for a player
 * for as long as it takes. A card with a single step that is not known here is left to the players as a whole: half a card is worse than none.
 */
type Todo = Step | { do: 'attach'; ids: string[]; to: Mon } | { do: 'leap'; id: string }
interface Entry { /** Who does it. */ as: number; step: Todo; /** Pokémon that were chosen for it. */ ids?: string[]; /** It belongs to the one before: "if you do" is about both. */ more?: true; /** It may be done for less, or not at all. */ free?: true }
/** Saved with the table while a card is being carried out. */
export interface Effect extends Carried { todo: Entry[]; heads: number; coins: number; did: boolean; looked: string[] }
// ---- Which cards are meant.
const TYPES: Record<string, string> = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy', N: 'Dragon', C: 'Colorless' }
const IS: Record<Kind['is'], (stage: string, hp: string) => boolean> = {
  card: () => true, energy: s => /^Energy/.test(s), pokemon: (s, hp) => !!hp && !/^(Trainer|Supporter|Item|Stadium|Energy)/.test(s), trainer: s => /^(Trainer|Supporter|Item|Stadium)/.test(s),
  // Before there were Items, cards that are nothing but "Trainer" were what Items are now.
  supporter: s => /^(Trainer - )?Supporter/.test(s), item: s => /^((Trainer - )?Item|Trainer( \(|$))/.test(s), tool: s => /Pokemon Tool/.test(s), stadium: s => /^(Trainer - )?Stadium/.test(s),
}
const STAGES = { basic: /^(Basic|Baby)/, stage1: /^Stage 1/, stage2: /^Stage 2/, evolution: /\S - \S/ }
export function fits(k: Partial<Kind>, p: { name: string; fields: Record<string, string> }): boolean {
  const s = field(p, 'stage'), hp = field(p, 'hp'), energy = IS.energy(s, hp), special = /^Energy - Special/.test(s)
  if (k.is && !IS[k.is](s, hp)) return false
  if (k.type && (energy ? special || !new RegExp(`\\b${TYPES[k.type]}\\b.*\\bEnergy`).test(p.name) : !field(p, 'type').split('/').includes(TYPES[k.type]))) return false
  if (k.basic && special || k.special && !special || k.stage && !STAGES[k.stage].test(s) || k.maxHp !== undefined && !(Number(hp) <= k.maxHp)) return false
  return !k.tag || (k.tag === 'V' ? /\(V\)|^(VMAX|VSTAR|V-UNION)/ : new RegExp(`\\(${k.tag}\\)|^${k.tag}\\b`)).test(s)
}

// ---- What can be carried out.
interface Scene { /** Inside of what another or every player does. */ by?: true }
const known = (k: Partial<Kind>) => !k.evolvesFrom, picks = (l: Pick[]) => l.every(p => p.of.every(known))
/** Cards of whoever does it: nobody can be asked about cards they do not hold. */
const own = (w: Who, s: Scene) => w === (s.by ? 'them' : 'you'), amount = (n: Amount) => typeof n === 'number' || n.per.count === 'heads'
const mon = (m: Mon) => 'side' in m && (m.side === 'you' || m.side === 'opponent') && known(m) && !m.other && !m.spread
const tests = (t: Test) => 'coins' in t || 'did' in t || 'stadium' in t
export function can(steps: Step[], s: Scene = {}): boolean {
  return steps.every(q => {
    switch (q.do) {
      case 'flip': case 'draw up to': case 'rest': case 'discard stadium': return true
      case 'skip stage': return !s.by
      case 'draw': return amount(q.n)
      case 'if': return tests(q.test) && can(q.steps, s)
      case 'may': return can(q.steps, s)
      case 'by': return !s.by && q.who !== 'turn' && can(q.steps, { by: true })
      case 'choose': return q.of.length <= 3 && q.of.every(l => can(l, s))
      case 'shuffle': case 'mill': case 'discard hand': return own(q.who, s)
      case 'reveal': return own(q.hand, s)
      case 'look': return own(q.of, s)
      case 'shuffle in': return own(q.from.who, s) && (q.take ? q.from.zone !== 'deck' && pile(q.from) && picks(q.take) : q.from.zone === 'hand')
      case 'discard': return q.from.zone === 'hand' && own(q.from.who, s) && picks(q.take)
      case 'take': return (q.from === 'looked' || pile(q.from) && own(q.from.who, s)) && picks(q.take) && ('zone' in q.to ? own(q.to.who, s) && ['hand', 'top', 'bottom', 'bench', 'discard'].includes(q.to.zone) : mon(q.to) && 'side' in q.to && q.to.side === 'you' && (q.to.pick === 1 || q.to.at === 'active') && q.take.every(p => p.of.every(k => k.is === 'energy')))
      case 'heal': return q.n !== 'damage done' && mon(q.on)
      case 'cure': return mon(q.on)
      case 'condition': return q.which !== 'chosen' && q.counters === undefined && mon(q.on) && 'at' in q.on && q.on.at === 'active'
      case 'switch': return !s.by && !q.what && (q.who === 'you' || q.who === 'opponent') && (q.by === 'you' || q.by === 'opponent')
      default: return false
    }
  })
}
const pile = (p: Place) => p.zone === 'deck' || p.zone === 'hand' || p.zone === 'discard'
/** The part of a Trainer that is carried out when it is played, or null if the players have to do it: something in the text is not read, or cannot be done here. */
export interface Playable { cost: Step[]; steps: Step[] }
export function playable(lines: Line[]): Playable | null {
  const plays = lines.filter(l => l.kind === 'play'); if (plays.length !== 1 || lines.some(l => l.kind !== 'play' && l.kind !== 'rule')) return null
  const { cost = [], steps } = plays[0]; return can(cost) && can(steps) ? { cost, steps } : null
}

// ---- Carrying it out.
const opponents = (e: { seat: number }, t: PlayTable) => t.seats().filter(s => s !== e.seat)
const mentions = (v: unknown, w: string): boolean => v === w || (!!v && typeof v === 'object' && Object.values(v).some(q => mentions(q, w)))
/** Stage 2 cards in the hand, with the Basic Pokémon in play that each can go on now. */
function leaps(t: PlayTable, seat: number): { card: GameCard; onto: GameCard[] }[] {
  if (t.early()) return []
  const stage = (c: GameCard) => field(t.print(c), 'stage'), plain = (c: GameCard) => t.print(c).name.replace(/ \([^()]*\)$/, '').trim().toLowerCase(), hosts = t.mons(seat).map(m => m.card).filter(c => !t.fresh(c) && STAGES.basic.test(stage(c)))
  return t.pile(seat, 'hand').flatMap(card => { const first = STAGES.stage2.test(stage(card)) ? t.from(card).flatMap(t.before) : [], onto = hosts.filter(h => first.includes(plain(h))); return onto.length ? [{ card, onto }] : [] })
}
/** The cards one can choose from, and how many it takes. */
function options(e: Effect, q: Entry, p: Pick, from: Place | 'looked', t: PlayTable, limit = Infinity) {
  const all = from === 'looked' ? t.pile(q.as, 'deck').filter(c => e.looked.includes(c.id)).reverse() : [...t.pile(q.as, from.zone as 'deck')].reverse(), ok = all.filter(c => p.of.some(k => fits(k, t.print(c))))
  const most = Math.min(ok.length, limit, typeof p.n === 'number' ? p.n : Infinity)
  // Nobody can check whether a certain kind of card is in a deck, so one may always say that there is none.
  const unsure = (from === 'looked' || from.zone === 'deck') && !p.of.some(k => k.is === 'card' && !k.type && !k.stage)
  return { all, ok, most, least: q.free || p.upTo || p.n === 'any' || unsure ? 0 : most, hidden: from === 'looked' || from.zone === 'deck' }
}
function targets(e: Effect, m: Mon, t: PlayTable): GameCard[] {
  if (!('side' in m)) return []; const seats = m.side === 'you' ? [e.seat] : opponents(e, t), { side: _, at, pick: _n, spread: _s, damaged, other: _o, ...kind } = m
  return seats.flatMap(s => t.mons(s)).filter(q => (at === 'active' ? q.slot === 'active' : at === 'bench' ? q.slot !== 'active' : true) && (!damaged || q.damage > 0) && fits(kind, t.print(q.card))).map(q => q.card)
}
const subsets = (n: number, least: number, more: boolean) => Array.from({ length: 2 ** n - 1 }, (_, i) => i + 1).filter(b => { const k = [...b.toString(2)].filter(c => c === '1').length; return more ? k >= least : k === least }).sort((a, b) => a.toString(2).replace(/0/g, '').length - b.toString(2).replace(/0/g, '').length || a - b)
const PICK = 'pick', count = (least: number, most: number, what: string) => (most ? `Choose ${least === most ? least : `up to ${most}`} ${what}.` : 'There is no card that fits.')

/** The question the first thing to do needs an answer to, or null if it needs none. */
export function asks(e: Effect, t: PlayTable): PlayQuestion | null {
  const q = e.todo[0]; if (!q) return null
  const s = q.step, choose = (seat: number, hint: string, cards: PlayQuestion['cards'], least: number, most: number): PlayQuestion => ({ seat, text: hint, cards, least, most, choices: [{ port: PICK, label: least ? 'Choose' : 'Done' }] })
  const from = (p: Pick, place: Place | 'looked', what: string, limit?: number) => { const o = options(e, q, p, place, t, limit); return !o.most && !o.hidden || !o.all.length || !o.hidden && o.least === o.most && o.ok.length === o.most ? null : choose(q.as, count(o.least, o.most, what), [...o.ok.map(card => ({ card, ok: true })), ...(o.hidden ? o.all.filter(c => !o.ok.includes(c)).map(card => ({ card, ok: false })) : [])], o.least, o.most) }
  const on = (m: Mon) => { const all = targets(e, m, t), n = 'pick' in m && typeof m.pick === 'number' ? m.pick : Infinity; return q.ids || all.length <= n ? null : choose(q.as, count(n, n, 'Pokémon'), all.map(card => ({ card, ok: true })), n, n) }
  switch (s.do) {
    case 'may': return { seat: q.as, text: 'Do you want to?', choices: [{ port: 'yes', label: 'Yes' }, { port: 'no', label: 'No' }] }
    case 'choose': {
      const parts = e.text.split(/(?:^|[.:]) - /).slice(1), name = (i: number) => (parts.length === s.of.length ? parts[i].replace(/\.$/, '') : `Choice ${i + 1}`)
      return { seat: q.as, text: 'What do you choose?', choices: subsets(s.of.length, s.n, !!s.orMore).map(b => ({ port: 'choose', value: b, label: s.orMore && b === 2 ** s.of.length - 1 ? s.of.length === 2 ? 'Both' : 'All' : s.of.flatMap((_, i) => (b >> i & 1 ? [name(i)] : [])).join(' and ') })) }
    }
    case 'take': return from(s.take[0], s.from, s.from === 'looked' ? 'of these cards' : `from your ${s.from.zone === 'discard' ? 'discard pile' : s.from.zone}`, 'zone' in s.to && s.to.zone === 'bench' ? t.room(q.as) : undefined)
    case 'shuffle in': return s.take ? from(s.take[0], s.from, 'to shuffle into your deck') : null
    case 'discard': return s.random ? null : from(s.take[0], s.from, 'from your hand to discard')
    case 'heal': case 'cure': case 'condition': return on(s.on)
    case 'attach': return on(s.to)
    case 'skip stage': { const all = leaps(t, q.as); return all.length <= 1 ? null : choose(q.as, 'Choose the Stage 2 card from your hand.', all.map(l => ({ card: l.card, ok: true })), 1, 1) }
    case 'leap': { const all = leaps(t, q.as).find(l => l.card.id === s.id)?.onto ?? []; return q.ids || all.length <= 1 ? null : choose(q.as, 'Choose the Pokémon that evolves.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'switch': {
      const [side, by] = [s.who, s.by].map(w => (w === 'you' ? e.seat : opponents(e, t)[0])), all = t.mons(side).filter(m => m.slot !== 'active'), active = t.mons(side).some(m => m.slot === 'active')
      return q.ids || !active || all.length <= 1 ? null : choose(by, side === by ? 'Choose the new Active Pokémon.' : 'Choose the new Active Pokémon of your opponent.', all.map(m => ({ card: m.card, ok: true })), 1, 1)
    }
    default: return null
  }
}
/** One entry for each kind of card to take, so that each is asked for by itself. */
const split = (q: Entry): Entry[] => { const s = q.step; return (s.do === 'take' || s.do === 'discard' || s.do === 'shuffle in') && s.take && s.take.length > 1 ? s.take.map((p, i) => ({ ...q, step: { ...s, take: [p] }, ...(i ? { more: true as const } : {}) })) : [q] }
const entries = (as: number, steps: Step[], free = false): Entry[] => steps.flatMap(step => split({ as, step, ...(free ? { free: true as const } : {}) }))
/** "You may take a card" is asked together with which one. */
function open(e: Effect) {
  for (;;) {
    const q = e.todo[0], s = q?.step; if (s?.do !== 'may' || s.steps.length !== 1 || !['take', 'discard', 'shuffle in'].includes(s.steps[0].do) || !('take' in s.steps[0])) return
    // What costs something is all or nothing, so it is asked first.
    if (s.steps[0].do === 'discard') return
    e.todo.splice(0, 1, ...entries(q.as, s.steps, true))
  }
}

/** Begins with a card. Says why not, if it cannot be paid for or is about one opponent where there are several. */
export function begin(card: { seat: number; id: string; name: string; text: string }, play: Playable, first: number, t: PlayTable): Effect | string {
  const { cost, steps } = play, e: Effect = { seat: card.seat, card: card.id, name: card.name, text: card.text, step: first, heads: 0, coins: 0, did: false, looked: [], todo: [...entries(card.seat, cost), ...entries(card.seat, steps)] }
  if (opponents(e, t).length !== 1 && mentions(play, 'opponent')) return 'there is not exactly one opponent'
  // "Discard 2 cards. If you do" at the beginning is a price as well.
  const price = [...entries(card.seat, cost), ...(steps[0]?.do === 'discard' && steps[1]?.do === 'if' ? entries(card.seat, steps.slice(0, 1)) : [])]
  for (const q of price) if (q.step.do === 'discard' && !q.step.take[0].upTo && options(e, q, q.step.take[0], q.step.from, t).ok.length < (typeof q.step.take[0].n === 'number' ? q.step.take[0].n : 0)) return 'you do not have the cards to discard for it'
  if (steps[0]?.do === 'skip stage' && !leaps(t, card.seat).length) return 'no Stage 2 card in your hand can go on a Basic Pokémon that was in play before this turn'
  return e
}
/** Goes on until somebody has to be asked, and says whether it is over. */
export function run(e: Effect, t: PlayTable): boolean {
  for (let n = 0; e.todo.length; n++) { if (n > 500) throw new Error(`"${e.name}" goes on forever`); open(e); if (asks(e, t)) return false; carry(e, t, null) }
  return true
}
/** Takes an answer. Null if it does not fit the question. */
export function answer(e: Effect, seat: number, a: { port: string; value?: number; ids?: string[] }, t: PlayTable): true | null {
  open(e); const q = asks(e, t), first = e.todo[0]; if (!q || q.seat !== seat || !q.choices.some(c => c.port === a.port && c.value === a.value)) return null
  e.step++; const s = first.step
  if (a.port === PICK) {
    const ids = [...new Set(a.ids ?? [])]; if (ids.length < q.least! || ids.length > q.most! || !ids.every(id => q.cards!.some(c => c.ok && c.card.id === id))) { e.step--; return null }
    if ('take' in s && s.take || s.do === 'skip stage') carry(e, t, ids); else first.ids = ids
  } else if (s.do === 'may') { e.todo.shift(); e.did = a.port === 'yes'; if (e.did) e.todo.unshift(...entries(first.as, s.steps)) }
  else if (s.do === 'choose') { e.todo.shift(); e.todo.unshift(...s.of.flatMap((l, i) => (a.value! >> i & 1 ? entries(first.as, l) : []))) }
  return true
}
/** Does the first thing. `ids` are the cards chosen for it; without them it needs no choice, and takes all it can. */
function carry(e: Effect, t: PlayTable, chosen: string[] | null) {
  const q = e.todo.shift()!, s = q.step, { as } = q, did = (b: boolean) => { e.did = b || !!q.more && e.did }
  const cards = (p: Pick, from: Place | 'looked', limit?: number) => { if (chosen) return chosen; const o = options(e, q, p, from, t, limit); return o.ok.slice(0, o.least).map(c => c.id) }
  const on = (m: Mon) => { const all = targets(e, m, t); return q.ids ? all.filter(c => q.ids!.includes(c.id)) : all }
  switch (s.do) {
    case 'flip': { const r = t.flip(as, s.coins, e.name); e.heads = r.heads; e.coins = r.coins; break }
    case 'if': {
      const c = s.test, tails = e.coins - e.heads, yes = 'did' in c ? e.did : 'stadium' in c ? t.stadium() : 'coins' in c && { heads: e.heads > 0, tails: tails > 0 && !e.heads, 'all heads': !tails && e.heads > 0, 'all tails': !e.heads, 'any tails': tails > 0 }[c.coins]
      if (yes) e.todo.unshift(...entries(as, s.steps)); break
    }
    case 'by': e.todo.unshift(...(s.who === 'each' ? [e.seat, ...opponents(e, t)] : opponents(e, t)).flatMap(p => entries(p, s.steps))); break
    case 'draw': { const n = typeof s.n === 'number' ? s.n : s.n.each * e.heads; if (n) t.draw(as, n); break }
    case 'draw up to': { const n = s.n - t.pile(as, 'hand').length; if (n > 0) t.draw(as, n); did(n > 0); break }
    case 'take': {
      const { to } = s, bench = 'zone' in to && to.zone === 'bench', ids = cards(s.take[0], s.from, bench ? t.room(as) : undefined); did(ids.length > 0); if (!ids.length) { t.say(as, 'takes no card'); break }
      e.looked = e.looked.filter(id => !ids.includes(id))
      if (!('zone' in to)) e.todo.unshift({ as, step: { do: 'attach', ids, to } }); else if (bench) t.bench(as, ids)
      else t.move(as, ids, to.zone === 'top' ? 'deck' : to.zone as 'hand', !!s.reveal); break
    }
    case 'attach': { const to = on(s.to)[0]; did(!!to); if (to) t.attach(as, s.ids, to.id); break }
    case 'skip stage': { const all = leaps(t, as), l = chosen ? all.find(q => q.card.id === chosen[0]) : all[0]; did(!!l); if (l) e.todo.unshift({ as, step: { do: 'leap', id: l.card.id } }); break }
    case 'leap': { const to = leaps(t, as).find(l => l.card.id === s.id)?.onto.find(c => !q.ids || q.ids.includes(c.id)); did(!!to); if (to) t.evolve(as, s.id, to.id); break }
    case 'look': e.looked = t.pile(as, 'deck').slice(-s.top).map(c => c.id); t.say(as, `looks at the top ${e.looked.length === 1 ? 'card' : `${e.looked.length} cards`} of their deck`); break
    case 'rest': { const ids = e.looked; e.looked = []; if (s.to === 'shuffle') t.shuffle(as); else if (ids.length) t.move(as, ids, s.to); break }
    case 'shuffle': t.shuffle(as); break
    case 'shuffle in': {
      if (!s.take) { did(t.pile(as, 'hand').length > 0); t.hand(as, 'deck'); break }
      const ids = cards(s.take[0], s.from); did(ids.length > 0); if (ids.length) { t.move(as, ids, 'deck'); t.shuffle(as) } break
    }
    case 'discard': {
      const p = s.take[0]; let ids = cards(p, s.from)
      if (s.random) { const all = options(e, q, p, s.from, t).ok.map(c => c.id); ids = []; for (let n = Math.min(all.length, typeof p.n === 'number' ? p.n : all.length); n > 0; n--) ids.push(...all.splice(randomInt(all.length), 1)) }
      // "Discard 2 cards. If you do" needs both of them.
      did(ids.length > 0 && (typeof p.n !== 'number' || !!p.upTo || ids.length === p.n)); if (ids.length) t.move(as, ids, 'discard'); break
    }
    case 'discard hand': did(t.pile(as, 'hand').length > 0); t.hand(as, 'discard'); break
    case 'mill': t.mill(as, s.n); break
    case 'reveal': t.show(as); break
    case 'discard stadium': did(t.stadium()); t.discardStadium(); break
    case 'heal': { const l = on(s.on); did(l.length > 0); for (const c of l) t.heal(c, s.n as number | 'all'); break }
    case 'cure': for (const c of on(s.on)) t.cure(c); break
    case 'condition': for (const c of on(s.on)) for (const w of s.which as Special[]) t.afflict(c, w); break
    case 'switch': {
      const side = s.who === 'you' ? e.seat : opponents(e, t)[0], all = t.mons(side), active = all.find(m => m.slot === 'active'), to = all.find(m => m.slot !== 'active' && (!q.ids || q.ids.includes(m.card.id)))
      did(!!active && !!to); if (active && to) t.swap(side, active.card, to.card); break
    }
    default: throw new Error(`"${e.name}" has a step that nobody can carry out: ${s.do}`)
  }
}
/** When it is stopped half way: whoever has looked through their deck still has to shuffle it. */
export const shuffles = (e: Effect) => [...new Set(e.todo.filter(q => mentions(q.step, 'shuffle')).map(q => q.as))]
