import { randomInt } from 'node:crypto'
import { field } from '../../server/cardDb.ts'
import type { GameCard } from '../../server/game.ts'
import type { Carried, PlayQuestion, PlayTable } from '../../server/rules/code.ts'
import { countUnits, damage, label, mayMatter, pays, provides, spare, TYPES } from './attack.ts'
import { type Amount, type Attack, type Count, type Kind, type Lasting, type Line, type Mon, type Pick, type Place, put, readAttacks, readPokemon, type Special, type Step, type Test, type Who } from './text.ts'

/**
 * Carries out what a card says, step by step. What is still to do is plain data that is saved with the table, so a card can wait for a player
 * for as long as it takes. A card with a single step that is not known here is left to the players as a whole: half a card is worse than none.
 */
type Todo = Step | { do: 'attach'; ids: string[]; to: Mon; /** Where they were. */ not?: string } | { do: 'leap'; id: string } | { /** Cards of a deck that somebody puts in order. */ do: 'order'; of: number; left: string[]; done: string[] } | { do: 'drop'; from: string; most: number; n?: number; to: Mon } | { do: 'power' } | { do: 'retreat' } | { do: 'use'; line: number } | { do: 'attack' } | { do: 'hit' } | { do: 'by hand' }
interface Entry { /** Who does it. */ as: number; step: Todo; /** Pokémon that were chosen for it. */ ids?: string[]; /** It belongs to the one before: "if you do" is about both. */ more?: true; /** It may be done for less, or not at all. */ free?: true }
/** Saved with the table while a card is being carried out. */
export interface Effect extends Carried { todo: Entry[]; heads: number; coins: number; did: boolean; looked: string[]; /** How many cards were discarded for it. */ gone?: number; /** The Pokémon that does it. */ by?: string; /** What something was attached to last. */ that?: string; /** What was switched to the Bench last. */ moved?: string; /** Cards from a deck that were discarded for it. */ milled?: string[]; /** Cards that were discarded for it. */ thrown?: string[]; /** Whose attack did damage, for what follows from that. */ attacker?: string; /** The card that was attached, for what follows from that. */ fed?: string; /** It is an ability of a Pokémon. */ power?: true; /** Only for abilities to choose from: those of one card, or of all of them. */ only?: string; free?: boolean; /** Only for an attack. */ hit?: { to: string | null; cost: string[]; name: string; n: number; ignore: string[]; done: number } }
// ---- Which cards are meant.
const IS: Record<Kind['is'], (stage: string, hp: string) => boolean> = {
  card: () => true, energy: s => /^Energy/.test(s), pokemon: (s, hp) => !!hp && !/^(Trainer|Supporter|Item|Stadium|Energy)/.test(s), trainer: s => /^(Trainer|Supporter|Item|Stadium)/.test(s),
  // Before there were Items, cards that are nothing but "Trainer" were what Items are now.
  supporter: s => /^(Trainer - )?Supporter/.test(s), item: s => /^((Trainer - )?Item|Trainer( \(|$))/.test(s), tool: s => /Pokemon Tool/.test(s), stadium: s => /^(Trainer - )?Stadium/.test(s),
}
const STAGES = { basic: /^(Basic|Baby)/, stage1: /^Stage 1/, stage2: /^Stage 2/, evolution: /\S - \S/ }
const RULE_BOX = /\((ex|EX|GX|V|Radiant|Prism Star)\)|^(VMAX|VSTAR|V-UNION|Mega|Break|Legend)/
export function fits(k: Partial<Kind>, p: { name: string; fields: Record<string, string> }): boolean {
  const s = field(p, 'stage'), hp = field(p, 'hp'), energy = IS.energy(s, hp), special = /^Energy - Special/.test(s)
  if (k.is && !IS[k.is](s, hp)) return false
  if (k.type && (energy ? special || !new RegExp(`\\b${TYPES[k.type]}\\b.*\\bEnergy`).test(p.name) : !field(p, 'type').split('/').includes(TYPES[k.type]))) return false
  if (k.basic && special || k.special && !special || k.stage && !STAGES[k.stage].test(s) || k.maxHp !== undefined && !(Number(hp) <= k.maxHp)) return false
  if (k.trait && !s.includes(`(${k.trait})`) || k.able !== undefined && k.able !== /(^|\| )Ability: /.test(field(p, 'text')) || k.box !== undefined && k.box !== RULE_BOX.test(s)) return false
  if (k.unlike && field(p, 'type').split('/').includes(TYPES[k.unlike]) || k.titled && !p.name.replace(/ \([^()]*\)$/, '').includes(k.titled)) return false
  // Whether something is attached can only be said of a card in play, see `fitsNow`.
  if (k.fed || k.but?.some(q => fits(q, p))) return false
  if (k.named && p.name.replace(/ \([^()]*\)$/, '') !== k.named) return false
  if (k.knows && !new RegExp(`(^|\\| )(\\[.\\])+ ?${k.knows.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ?:`).test(field(p, 'text'))) return false
  if (k.whose && !p.name.startsWith(`${k.whose} `)) return false
  return !k.tag || (k.tag === 'V' ? /\(V\)|^(VMAX|VSTAR|V-UNION)/ : new RegExp(`\\(${k.tag}\\)|^${k.tag}\\b`)).test(s)
}

// ---- What can be carried out.
interface Scene { /** Inside of what another or every player does. */ by?: true; /** It is an attack, so there is a card that does it and one that it is aimed at. */ attack?: true; /** It is an ability, so there is a card that has it. */ ability?: true; /** It follows from damage of an attack. */ hurt?: true; /** It is a card that is attached, so it can be discarded by itself. */ tied?: true }
const known = (k: Partial<Kind>): boolean => !k.evolvesFrom && !k.same && !k.but?.some(q => !known(q) || q.fed), picks = (l: Pick[]) => l.every(p => p.of.every(k => known(k) && !k.fed))
/** Whether a Pokémon does it. */
const live = (s: Scene) => !!s.attack || !!s.ability
/** Cards of whoever does it: nobody can be asked about cards they do not hold. */
const own = (w: Who, s: Scene) => w === (s.by ? 'them' : 'you')
const mon = (m: Mon, s: Scene = {}): boolean => ('side' in m ? (m.side === 'you' || m.side === 'opponent' || !s.by && m.side === 'both') && known(m) && !m.other && !m.spread && (!m.not || live(s)) : m.who === 'that' || m.who === 'one' || m.who === 'moved' && !s.by || (m.who === 'attacking' ? !!s.hurt : m.who === 'attached' ? !!s.ability : m.who === 'this' ? live(s) : m.who === 'defending' && live(s)))
/** What is true for "your Pokémon" is also true for those that come later, so it is not put on each of them. */
const stands = (e: Lasting) => e.rule === 'cannot play' || 'on' in e && 'side' in e.on && (e.rule === 'prizes' || !!e.on.sick || e.on.side === 'you' && e.on.at !== 'active' && typeof e.on.pick !== 'number')
/** Your own Pokémon, among which something is shared out. */
const shares = (m: Mon, s: Scene) => { if (!('side' in m) || !m.spread) return false; const { other: _, spread: _s, ...rest } = m; return m.side === 'you' && mon(rest, s) }
/** Another one than where it comes from. */
const onto = (m: Mon, s: Scene) => { if (!('side' in m)) return single(m, s); const { other: _, ...rest } = m; return (m.pick === 1 || m.at === 'active' && m.side !== 'both') && mon(rest, s) }
/** One that is known without asking. */
const single = (m: Mon, s: Scene) => mon(m, s) && (!('side' in m) || m.at === 'active' && m.side !== 'both')
const amount = (n: Amount, s: Scene) => typeof n === 'number' || counts(n.per, s)
function counts(c: Count, s: Scene): boolean {
  if (c.count === 'heads' || c.count === 'prizes left') return true; if (s.by) return false
  switch (c.count) {
    case 'energy': return mon(c.on, s) && (!c.extra || !!s.attack && 'who' in c.on && c.on.who === 'this')
    case 'counters': case 'retreat': case 'hp over': case 'conditions': case 'types': case 'tools': return mon(c.on, s)
    case 'pokemon': return mon(c.which, s)
    // What is in the hand of somebody else is a secret, but not how much.
    case 'cards': return pile(c.zone) && c.zone.zone !== 'deck' && known(c.of) && (c.zone.who === 'you' || c.zone.who === 'opponent' && (c.zone.zone === 'discard' || c.of.is === 'card'))
    case 'prizes': return true
    case 'taken': return live(s); case 'discarded': return !c.of || known(c.of); case 'found': return known(c.of)
  }
}
const tests = (t: Test, s: Scene): boolean => 'not' in t ? tests(t.not, s) : 'both' in t ? t.both.every(q => tests(q, s)) : 'coins' in t || 'heads' in t || 'deck' in t && !s.by || 'struck' in t && !!s.attack || 'did' in t || 'stadium' in t || 'early' in t || !s.by && ('lost' in t && (!t.of || known(t.of)) || 'cards' in t && t.zone.who === 'you' && t.zone.zone === 'discard' && known(t.of) || 'ground' in t || 'beaten' in t && !!s.attack || 'prizes' in t || 'hands' in t || 'hand' in t || 'have' in t || 'inPlay' in t && (!t.of || known(t.of)) || 'all' in t && known(t.all) || 'benched' in t || 'energyInPlay' in t || 'played' in t && known(t.played)) || !!s.ability && 'used' in t || !s.by && (('on' in t && mon(t.on, s) && (!('is' in t) || t.is.every(known)) && ('at' in t || 'has' in t || 'is' in t || 'hp' in t || 'units' in t || 'without' in t || 'was' in t || 'counters' in t || 'fuel' in t || 'stuck' in t || 'others' in t && !!s.ability)) || 'extraEnergy' in t && !!s.attack)
const LASTS: Lasting['rule'][] = ['no healing', 'no retreat', 'no attack', 'no weakness', 'no conditions', 'attacks need heads', 'takes less', 'deals less', 'deals more', 'prevent', 'prevent on heads', 'prizes', 'strikes back', 'retreat changes', 'cost changes', 'ignores effects', 'free retreat', 'hurts later', 'types']
const lasts = (e: Lasting, s: Scene) => e.rule === 'cannot play' ? e.who === 'opponent' && e.of.every(known) : LASTS.includes(e.rule) && 'on' in e && mon(e.on, s) && !(e.rule === 'deals more' && e.to && !mon(e.to, s)) && !(e.rule === 'prevent' && e.from && !e.from.every(known)) && (!('n' in e) || e.n === 'none' || amount(e.n, s))
export function can(steps: Step[], s: Scene = {}): boolean {
  return steps.every(q => {
    switch (q.do) {
      case 'end turn': return !s.by
      case 'each': return !s.by && mon(q.on, s) && !!q.steps.length && can(q.steps, s)
      case 'draw up to': return amount(q.n, s) && (!q.or || amount(q.or.n, s) && tests(q.or.if, s))
      case 'flip': return q.coins === 'until tails' || amount(q.coins, s)
      case 'rest': case 'discard stadium': return true
      case 'shed': return !!s.tied
      case 'skip stage': return !s.by
      case 'exchange': return !s.by && !!s.ability
      case 'draw': return amount(q.n, s) && (!q.or || amount(q.or.n, s) && tests(q.or.if, s))
      case 'if': return tests(q.test, s) && can(q.steps, s)
      case 'may': return can(q.steps, s)
      case 'by': return !s.by && can(q.steps, { ...s, by: true })
      case 'repeat': return amount(q.n, s) && can(q.steps, s)
      case 'choose': return q.of.length <= 3 && q.of.every(l => can(l, s))
      case 'shuffle': case 'mill': case 'discard hand': return (own(q.who, s) || !s.by && q.who === 'opponent') && (q.do !== 'mill' || amount(q.n, s))
      case 'reveal': return own(q.hand, s) || !s.by && q.hand === 'opponent'
      case 'look': return own(q.of, s)
      case 'arrange': return !s.by && (q.of === 'you' || q.of === 'opponent')
      case 'shuffle in': return own(q.from.who, s) && (q.take ? q.from.zone !== 'deck' && pile(q.from) && picks(q.take) : q.from.zone === 'hand')
      case 'discard': return q.from.zone === 'hand' && (!!q.seen && !s.by && q.from.who === 'opponent' || own(q.from.who, s) || !s.by && !!q.random && q.from.who === 'opponent') && picks(q.take)
      case 'take': return (q.from === 'looked' || pile(q.from) && own(q.from.who, s)) && q.take.every(p => p.of.every(k => k.same ? live(s) && !s.by : known(k))) && ('zone' in q.to ? own(q.to.who, s) && ['hand', 'top', 'bottom', 'bench', 'discard'].includes(q.to.zone) : places(q.to, s) && q.take.every(p => p.of.every(k => k.is === 'energy')))
      case 'heal': return (q.n !== 'damage done' || !!s.attack) && mon(q.on, s)
      case 'cure': return mon(q.on, s) && (!q.one || single(q.on, s))
      case 'stack': return !s.by && picks(q.take)
      case 'trade top': return !s.by
      case 'devolve': return !s.by && mon(q.on, s)
      case 'come': return !s.by && !!s.ability
      case 'condition': return mon(q.on, s) && ('who' in q.on || q.on.at === 'active')
      case 'switch': return !s.by && (!q.of || known(q.of)) && (!q.out || known(q.out)) && (!q.what || live(s)) && (q.who === 'you' || q.who === 'opponent') && (q.by === 'you' || q.by === 'opponent')
      case 'base': case 'more': case 'less': return !!s.attack && !s.by && amount(q.n, s)
      case 'nothing': case 'ignore': return !!s.attack && !s.by
      case 'damage': return !!s.attack && !s.by && amount(q.n, s) && mon(q.to, s)
      case 'counters': return !s.by && amount(q.n, s) && (mon(q.on, s) || spread(q.on))
      case 'strip': return !s.by && (single(q.from, s) || !q.cost && (source(q.from, q.take, s) || 'side' in q.from && q.from.pick === 'all' && mon(q.from, s))) && q.take.length === 1 && q.take[0].of.every(k => known(k) && (k.is === 'energy' || k.is === 'tool'))
      case 'move energy': return !s.by && source(q.from, q.take, s) && q.take.length === 1 && q.take[0].of.every(k => k.is === 'energy') && sideOf(q.to) === sideOf(q.from) && (onto(q.to, s) || shares(q.to, s))
      case 'move counters': return !s.by && onto(q.from, s) && onto(q.to, s)
      case 'knock out': return !s.by && (single(q.on, s) || 'side' in q.on && q.on.pick === 1 && mon(q.on, s))
      case 'copy': return !!s.attack && !s.by && mon(q.from, s); case 'forbid': return !!s.attack && !s.by && single(q.on, s)
      case 'evolve': return !s.by && (!q.of || known(q.of)) && mon(q.on, s) && (!('side' in q.on) || q.on.side === 'you' && (q.on.pick === 1 || q.on.at === 'active'))
      case 'pick up': return !s.by && (q.to.who === 'you' || q.to.who === 'opponent' && (q.from ? sideOf(q.from) : !Array.isArray(q.take) && sideOf(q.take)) === 'opponent') && (q.to.zone === 'hand' || q.to.zone === 'deck' || q.to.zone === 'top' || q.to.zone === 'discard' && !Array.isArray(q.take)) && (Array.isArray(q.take) ? !!q.from && source(q.from, q.take, s) && q.take.length === 1 && q.take[0].of.every(known) : 'who' in q.take ? q.take.who === 'this' && mon(q.take, s) : q.take.side === (q.to.who === 'you' ? 'you' : 'opponent') && (q.take.pick === 1 || q.to.who === 'opponent' && q.take.at === 'active') && mon(q.take, s))
      case 'lasting': return !s.by && lasts(q.effect, s) && (stands(q.effect) || !!s.attack || 'on' in q.effect && ('who' in q.effect.on || q.effect.on.at === 'active' || typeof q.effect.on.pick === 'number'))
      default: return false
    }
  })
}
const sideOf = (m: Mon) => ('side' in m ? m.side : m.who === 'defending' ? 'opponent' : 'you')
/** Where attached cards are taken from: one Pokémon, several, or one that is chosen with the card itself. */
const source = (m: Mon, take: Pick[], s: Scene) => single(m, s) || 'side' in m && m.side !== 'both' && mon(m, s) && (m.pick === 'all' || m.pick === 1 && take[0].n === 1)
const spread = (m: Mon) => 'side' in m && !!m.spread && (m.side === 'you' || m.side === 'opponent') && known(m) && !m.other
/** Where cards can be attached: one Pokémon for all of them, or one after the other in any way. */
const places = (m: Mon, s: Scene) => ('side' in m ? m.side === 'you' && (mon(m, s) && (m.pick === 1 || m.at === 'active') || live(s) && spread(m)) : single(m, s))
const pile = (p: Place) => p.zone === 'deck' || p.zone === 'hand' || p.zone === 'discard'
/** The part of a Trainer that is carried out when it is played, or null if the players have to do it: something in the text is not read, or cannot be done here. */
export interface Playable { cost: Step[]; steps: Step[]; needs?: Test }
export function playable(lines: Line[]): Playable | null {
  const plays = lines.filter(l => l.kind === 'play'); if (plays.length !== 1 || lines.some(l => l.kind !== 'play' && l.kind !== 'rule')) return null
  const { cost = [], steps, needs } = plays[0]; return can(cost) && can(steps) && (!needs || tests(needs, {})) ? { cost, steps, ...(needs ? { needs } : {}) } : null
}

// ---- Carrying it out.
const opponents = (e: { seat: number }, t: PlayTable) => t.seats().filter(s => s !== e.seat)
const mentions = (v: unknown, w: string): boolean => v === w || (!!v && typeof v === 'object' && Object.values(v).some(q => mentions(q, w)))
/** Whether something is about the opponent, so that there has to be exactly one. */
const aimed = (v: unknown) => ['opponent', 'defending', 'equal', 'you are behind'].some(w => mentions(v, w))
/** Stage 2 cards in the hand, with the Basic Pokémon in play that each can go on now. */
function leaps(t: PlayTable, seat: number): { card: GameCard; onto: GameCard[] }[] {
  if (t.early()) return []
  const stage = (c: GameCard) => field(t.print(c), 'stage'), plain = (c: GameCard) => t.print(c).name.replace(/ \([^()]*\)$/, '').trim().toLowerCase(), hosts = t.mons(seat).map(m => m.card).filter(c => !t.fresh(c) && STAGES.basic.test(stage(c)))
  return t.pile(seat, 'hand').flatMap(card => { const first = STAGES.stage2.test(stage(card)) ? t.from(card).flatMap(t.before) : [], onto = hosts.filter(h => first.includes(plain(h))); return onto.length ? [{ card, onto }] : [] })
}
/** The cards one can choose from, and how many it takes. */
function options(e: Effect, q: Entry, p: Pick, from: Place | 'looked', t: PlayTable, limit = Infinity) {
  const all = from === 'looked' ? t.pile(q.as, 'deck').filter(c => e.looked.includes(c.id)).reverse() : [...t.pile(q.step.do === 'discard' && q.step.seen ? opponents(e, t)[0] : q.as, from.zone as 'deck')].reverse(), me = p.of.some(k => k.same) && t.all().find(c => c.id === e.by), ok = all.filter(c => p.of.some(k => fits(k, t.print(c)) && (!k.same || !!me && plain(t, me) === plain(t, c))) && !('old' in q.step && q.step.old && e.thrown?.includes(c.id)))
  const most = Math.min(ok.length, limit, typeof p.n === 'number' ? p.n : Infinity)
  // Nobody can check whether a certain kind of card is in a deck, so one may always say that there is none.
  const unsure = (from === 'looked' || from.zone === 'deck') && !p.of.some(k => k.is === 'card' && !k.type && !k.stage)
  return { all, ok, most, least: q.free || p.apart || p.upTo || p.n === 'any' || unsure ? 0 : most, hidden: from === 'looked' || from.zone === 'deck' }
}
function targets(e: Effect, m: Mon, t: PlayTable): GameCard[] {
  if (!('side' in m)) { const id = m.who === 'one' ? m.id : m.who === 'this' || m.who === 'attached' ? e.by : m.who === 'attacking' ? e.attacker : m.who === 'defending' ? e.hit ? e.hit.to : opponents(e, t).flatMap(t.mons).find(q => q.slot === 'active')?.card.id : m.who === 'that' ? e.that : m.who === 'moved' ? e.moved : null, c = t.seats().flatMap(s => t.mons(s)).find(q => q.card.id === id); return c ? [c.card] : [] }
  const seats = m.side === 'you' ? [e.seat] : m.side === 'both' ? [e.seat, ...opponents(e, t)] : opponents(e, t), { side: _, at, pick: _n, spread: _s, damaged, whole, other: _o, not, powered, except, only, upTo: _u, left, bears, of, sick, ...kind } = m, mine = (except || only) && t.all().find(c => c.id === e.by)
  return seats.flatMap(s => t.mons(s)).filter(q => (at === 'active' ? q.slot === 'active' : at === 'bench' ? q.slot !== 'active' : true) && (!damaged || q.damage > 0) && (!whole || !q.damage) && (!sick || t.has(q.card, sick)) && (!not || q.card.id !== e.by) && !(mine && (plain(t, mine) === plain(t, q.card)) !== !!only) && (left === undefined || (capacity(q.card, t) || Infinity) - q.damage <= left) && (bears === undefined || (capacity(q.card, t) || Infinity) - q.damage > bears) && (!powered || countUnits(unitsOn(t, q.card), powered) > 0) && fitsNow(kind, q.card, t) && (!of || of.some(k => fitsNow(k, q.card, t)))).map(q => q.card)
}
const subsets = (n: number, least: number, more: boolean) => Array.from({ length: 2 ** n - 1 }, (_, i) => i + 1).filter(b => { const k = [...b.toString(2)].filter(c => c === '1').length; return more ? k >= least : k === least }).sort((a, b) => a.toString(2).replace(/0/g, '').length - b.toString(2).replace(/0/g, '').length || a - b)
const PICK = 'pick', count = (least: number, most: number, what: string) => (most ? `Choose ${least === most ? least : `up to ${most}`} ${what}.` : 'There is no card that fits.')

// ---- What an attack looks at.
/** Cards that were read already: a few of them are looked at again and again. */
const cache = new Map<string, Read>(), read = new WeakMap<object, Read>()
interface Read { lines: Line[]; /** The lines as printed. */ texts: string[]; attacks: Attack[]; /** It has what is on its earlier stage as well. */ keeps: boolean; /** What always counts of it, once somebody asked. */ always?: Always[] }
const splits = (text: string) => text.split(' | ').map(l => l.trim()).filter(Boolean)
/** What a card says, with the attacks and abilities of its earlier stage if it keeps them. */
const BLANK: Read = { lines: [], texts: [], attacks: [], keeps: false }
function text(t: PlayTable, c: GameCard): Read {
  if (c.on && !c.under && IS.tool(field(t.print(c), 'stage'), '') && t.all().some(q => !q.on && textOf(t.print(q)).lines.some(l => l.kind === 'always' && l.effect.rule === 'no tools'))) return BLANK
  const own = textOf(t.print(c)); if (!own.keeps || c.under) return own
  const from = t.from(c), below = t.attached(c).filter(q => q.under && from.includes(plain(t, q).toLowerCase())).map(t.print); if (!below.length) return own
  const key = JSON.stringify([t.print(c), ...below].map(p => [p.name, field(p, 'text'), field(p, 'hp')])), had = cache.get(key); if (had) return had
  // What happens when it comes into play is over.
  const more = below.map(textOf).flatMap(r => r.lines.flatMap((line, i) => (/^\[|^(Ability|Poke-Power|Poke-Body)/.test(r.texts[i]) && !COMES.bench.test(r.texts[i]) && !COMES.evolve.test(r.texts[i]) ? [{ line, text: r.texts[i] }] : [])))
  const now: Read = { keeps: true, lines: [...own.lines, ...more.map(m => m.line)], texts: [...own.texts, ...more.map(m => m.text)], attacks: [...own.attacks, ...below.flatMap(p => textOf(p).attacks)] }; cache.set(key, now); return now
}
function textOf(p: { name: string; fields: Record<string, string> }): Read {
  const done = read.get(p); if (done) return done
  const card = { name: p.name, text: field(p, 'text'), hp: field(p, 'hp') }, key = JSON.stringify(card), had = cache.get(key); if (had) { read.set(p, had); return had }
  // One line of an attached card can say several things. Each is looked at by itself, with the text of all of them.
  if (cache.size > 500) cache.clear(); const said = splits(card.text), each = readPokemon(card).flatMap((l, i) => (l.kind === 'several' ? l.parts : [l]).map(line => ({ line, text: said[i] }))), lines = each.map(q => q.line), now: Read = { lines, texts: each.map(q => q.text), attacks: readAttacks(card), keeps: lines.some(l => l.kind === 'rule' && l.rule === 'inherits') }; cache.set(key, now); read.set(p, now); return now
}
const energy = (t: PlayTable, c: GameCard) => t.attached(c).filter(q => IS.energy(field(t.print(q), 'stage'), field(t.print(q), 'hp')))
/** What a card needs is being looked at, and that may ask for Energy once more. */
let weighing = false
/** What an Energy card provides where it is now. The last thing it says about that which is true counts. */
function given(t: PlayTable, c: GameCard): ReturnType<typeof provides> {
  const r = text(t, c), says = r.lines.flatMap(l => (l.kind === 'provides' ? [l] : [])), p = t.print(c)
  if (!c.on || !says.length || r.lines.some((l, i) => l.kind === 'manual' && /\bprovides?\b/i.test(r.texts[i])) || !says.every(l => !l.needs || tests(l.needs, { ability: true }))) return provides(p)
  const was = [weighing, asPrinted]; if (weighing) asPrinted = true; weighing = true
  try { const units = says.findLast(l => !l.needs || holdsTrue(tie(c, t), l.needs, t))?.units ?? []; return { units, most: units, sure: true } } finally { [weighing, asPrinted] = was }
}
/** An attached card does something for the one it is on. */
const tie = (c: GameCard, t: PlayTable, first = 0): Effect => ({ ...blank(c.holder, c, plain(t, c), first), by: t.host(c).id })
function unitsOn(t: PlayTable, c: GameCard, most = false): string[] {
  const l = energy(t, c).flatMap(q => given(t, q)[most ? 'most' : 'units']); if (!l.length) return l
  const [as] = lasting(blankOf(c), c, t, ['energy is']).map(q => q.effect); return as?.rule === 'energy is' ? l.map(() => as.types[0]) : l
}
const blankOf = (c: GameCard): Effect => ({ ...blank(c.holder, c, '', 0), by: c.id })
/** While it is worked out who has abilities, everybody has the types that are printed, and abilities that guard against others work: otherwise one would wait for the other. */
let asPrinted = false
/** A card in play as it is now, with the types that texts give it. */
function face(t: PlayTable, c: GameCard): ReturnType<PlayTable['print']> {
  const p = t.print(c); if (asPrinted || !IS.pokemon(field(p, 'stage'), field(p, 'hp'))) return p
  const l = lasting(blankOf(c), c, t, ['types']); if (!l.length) return p
  let now = field(p, 'type').split('/').filter(Boolean); for (const { effect: f } of l) if (f.rule === 'types') now = [...new Set([...(f.also ? now : []), ...f.types.map(q => TYPES[q])])]
  return { ...p, fields: { ...Object.fromEntries(Object.entries(p.fields).filter(([k]) => k.toLowerCase() !== 'type')), Type: now.join('/') } }
}
const fitsNow = ({ fed, ...k }: Partial<Kind>, c: GameCard, t: PlayTable): boolean => { if (fed && !stuck(t, c, { n: 1, of: [{ is: 'energy', special: true }] }).length) return false; const p = k.type || k.unlike ? face(t, c) : t.print(c); return fits(k, /^(Trainer|Item)/.test(field(p, 'stage')) && /as if it were a/.test(field(p, 'text')) ? { ...p, fields: { HP: field(p, 'hp'), Text: field(p, 'text'), Type: field(p, 'type') || TYPES.C, Stage: 'Basic' } } : p) }
/** Whether something beats the Pokémon that does it. */
const fatal = (v: unknown): boolean => !!v && typeof v === 'object' && ((v as Step).do === 'knock out' && 'who' in (v as Step & { on: Mon }).on && ((v as Step & { on: Mon }).on as { who: string }).who === 'this' || Object.values(v).some(fatal))
/** What takes this ability away from its card, or null. One that takes abilities away itself loses only to other kinds of card. */
function hushed(c: GameCard, label: string, name: string, itself: boolean, t: PlayTable): string | null {
  const was = asPrinted; asPrinted = true
  try { return lasting(blankOf(c), c, t, ['no abilities'], itself).find(({ effect: f }) => f.rule === 'no abilities' && f.labels.includes(label) && f.but !== name && (!f.fatal || text(t, c).lines.some(l => l.kind === 'ability' && l.name === name && fatal([l.cost, l.steps]))) && !f.unless?.some(k => fits(k, t.print(c))))?.why ?? null } finally { asPrinted = was }
}
/** Attached cards that fit, by what they provide and not by their names. */
const stuck = (t: PlayTable, c: GameCard, p: Pick) => t.attached(c).filter(q => !q.under && p.of.some(k => { const { type, ...rest } = k; return fits(rest, t.print(q)) && (k.is !== 'energy' || !type || countUnits(given(t, q).most, type) > 0) }))
/** As many cards as it takes for so many Energy, since one card can be worth more. */
function fewest(t: PlayTable, l: GameCard[], n: number): number { let left = n, k = 0; for (const v of l.map(c => Math.max(1, IS.energy(field(t.print(c), 'stage'), '') ? given(t, c).units.length : 1)).sort((a, b) => b - a)) { if (left <= 0) break; left -= v; k++ } return k }
/** Whether the chosen cards are worth as much as asked for, or as there is. */
function enough(ok: GameCard[], ids: string[], p: Pick, t: PlayTable): boolean {
  if (typeof p.n !== 'number' || p.upTo || !p.of.every(k => k.is === 'energy')) return true
  const worth = (l: GameCard[]) => l.reduce((n, c) => n + given(t, c).most.length, 0); return worth(ok.filter(c => ids.includes(c.id))) >= Math.min(p.n, worth(ok))
}
function toStrip(e: Effect, t: PlayTable, from: Mon, p: Pick) {
  const ok = targets(e, from, t).flatMap(c => stuck(t, c, p)), most = p.n === 'all' || p.n === 'any' ? ok.length : Math.min(ok.length, p.n); return { ok, most, least: p.n === 'any' || p.upTo ? 0 : p.n === 'all' ? ok.length : fewest(t, ok, p.n) }
}
/** Where something can go. "Another one" is not the one it comes from. */
const goals = (e: Effect, m: Mon, from: string | undefined, t: PlayTable) => targets(e, m, t).filter(c => !('side' in m && m.other) || c.id !== from)
/** Pokémon whose damage counters can be moved. */
const hurting = (e: Effect, m: Mon, t: PlayTable) => targets(e, m, t).filter(c => harm(t, c) > 0)
/** Pokémon that can evolve by it, or the one that was chosen. */
/** Who evolves. A table saved by an older version has the word 'this' here. */
const growing = (e: Effect, q: Entry, s: Step & { do: 'evolve' }, t: PlayTable) => targets(e, (s.on as unknown) === 'this' ? { who: 'this' } : s.on, t).filter(c => (!q.ids || q.ids.includes(c.id)) && !(s.late && (t.early() || t.fresh(c))))
/** Cards that this Pokémon evolves into by what its text says. */
const grows = (e: Effect, q: Entry, s: Step & { do: 'evolve' }, t: PlayTable) => {
  const [c] = growing(e, q, s, t), all = [...t.pile(q.as, s.from)].reverse(); if (!c) return { all, ok: [] }
  return { all, ok: all.filter(k => (!s.of || fits(s.of, t.print(k))) && (s.by ? plain(t, k) === s.by && IS.pokemon(field(t.print(k), 'stage'), field(t.print(k), 'hp')) : t.from(k).includes(plain(t, c).trim().toLowerCase()))) }
}
function number(e: Effect, n: Amount, t: PlayTable, /** Whoever does it. */ as = e.seat): number {
  if (typeof n === 'number') return n
  const c = n.per, sum = (m: Mon, f: (c: GameCard) => number) => targets(e, m, t).reduce((k, q) => k + f(q), 0), side = (w: Who) => (w === 'you' ? e.seat : opponents(e, t)[0])
  const k = () => { switch (c.count) {
    case 'heads': return e.heads
    case 'energy': return sum(c.on, q => (c.extra ? spare(unitsOn(t, q), e.hit!.cost, c.type) : countUnits(unitsOn(t, q), c.type)))
    case 'counters': return sum(c.on, q => harm(t, q) / 10)
    case 'retreat': return sum(c.on, q => Number(field(t.print(q), 'retreat cost')) || 0)
    case 'pokemon': return targets(e, c.which, t).length
    case 'conditions': return sum(c.on, q => SPECIAL.filter(w => t.has(q, w)).length); case 'tools': return sum(c.on, q => stuck(t, q, { n: 1, of: [c.special ? { is: 'energy', special: true } : { is: 'tool' }] }).length)
    case 'types': return new Set(targets(e, c.on, t).flatMap(q => field(face(t, q), 'type').split('/').filter(Boolean))).size
    case 'prizes': return t.prizes(side(c.takenBy)).taken
    case 'prizes left': return t.prizes(as).left; case 'hp over': return sum(c.on, q => Math.max(0, Math.ceil((capacity(q, t) - harm(t, q) - c.hp) / 10)))
    case 'taken': return targets(e, { who: 'this' }, t).reduce((n, q) => n + t.hitBefore(q), 0); case 'discarded': return e.milled ? t.pile(e.seat, 'discard').concat(...opponents(e, t).map(o => t.pile(o, 'discard'))).filter(q => e.milled!.includes(q.id) && (!c.of || fits(c.of, t.print(q)))).length : e.gone ?? 0; case 'found': return t.pile(side('opponent'), 'hand').filter(q => fits(c.of, t.print(q))).length
    case 'cards': { const l = t.pile(side(c.zone.who), c.zone.zone as 'hand'); return c.of.is === 'card' ? l.length : l.filter(q => fits(c.of, t.print(q))).length }
  } }
  return n.each * k() + (n.plus ?? 0)
}
/** Its name and where it is, as there can be several with one name. */
const placed = (t: PlayTable, c: GameCard) => `${plain(t, c)} (${lies(t, c) === 'discard' ? 'discard pile' : lies(t, c) ?? (t.mons(c.holder).find(m => m.card.id === c.id)?.slot === 'active' ? 'Active' : 'Bench')})`
/** The pile of its player where it is, or null if it is somewhere else. */
const lies = (t: PlayTable, c: GameCard) => (t.seats().includes(c.holder) && (['discard', 'hand'] as const).find(z => t.pile(c.holder, z).some(q => q.id === c.id))) || null
const harm = (t: PlayTable, c: GameCard) => t.mons(c.holder).find(q => q.card.id === c.id)?.damage ?? 0
function holdsTrue(e: Effect, c: Test, t: PlayTable): boolean {
  const tails = e.coins - e.heads
  if ('not' in c) return !holdsTrue(e, c.not, t); if ('both' in c) return c.both.every(q => holdsTrue(e, q, t)); if ('all' in c) return t.mons(e.seat).every(m => fitsNow(c.all, m.card, t)); if ('benched' in c) return t.mons(e.seat).filter(m => m.slot !== 'active').length <= c.benched; if ('played' in c) return Object.keys(c.played).length === 1 && c.played.is === 'supporter' ? t.played('Supporter') : t.sent().some(p => fits(c.played, p))
  if ('heads' in c) return c.least ? e.heads >= c.heads : e.heads === c.heads; if ('deck' in c) return t.pile(e.seat, 'deck').length <= c.deck; if ('struck' in c) return !!e.hit?.done
  if ('did' in c) return e.did; if ('used' in c) return true; if ('lost' in c) return t.lost(e.seat).some(l => (!c.attack || l.attack) && (!c.of || fits(c.of, l.print))); if ('ground' in c) return t.all().some(q => !q.under && plain(t, q) === c.ground)
  if ('beaten' in c) { const to = t.all().find(q => q.id === e.hit?.to && !q.under), cap = to ? capacity(to, t) : 0; return !!to && e.hit!.done > 0 && cap > 0 && harm(t, to) >= cap } if ('inPlay' in c) return (c.who ? opponents(e, t).flatMap(t.mons) : t.mons(e.seat)).filter(m => (!c.of || fitsNow(c.of, m.card, t)) && !(c.bench && m.slot === 'active')).length >= c.inPlay; if ('have' in c) return c.have.every(n => t.mons(e.seat).some(m => plain(t, m.card) === n)); if ('early' in c) return t.early() && !(c.second && t.opening()); if ('stadium' in c) return c.mine ? stadium(t).some(q => q.owner === e.seat) : t.stadium() === c.stadium
  if ('hand' in c) { const n = t.pile(c.who ? opponents(e, t)[0] : e.seat, 'hand').length; return c.most ? n <= c.hand : c.least ? n >= c.hand : n === c.hand } if ('energyInPlay' in c) return t.mons(e.seat).reduce((n, m) => n + countUnits(unitsOn(t, m.card), c.type), 0) >= c.energyInPlay
  if ('coins' in c) return { 'one heads': e.heads === 1, heads: e.heads > 0, tails: tails > 0 && !e.heads, 'all heads': !tails && e.heads > 0, 'all tails': !e.heads, 'any tails': tails > 0 }[c.coins]
  if ('extraEnergy' in c) return spare(unitsOn(t, targets(e, { who: 'this' }, t)[0]), e.hit!.cost, c.type) >= c.extraEnergy
  const [foe] = opponents(e, t); if ('hands' in c) { const [a, b] = [e.seat, foe].map(q => t.pile(q, 'hand').length); return c.hands === 'more' ? a > b : a === b }
  if ('atMost' in c) { const { left } = t.prizes(c.prizes === 'you' ? e.seat : foe); return left > 0 && (c.exactly ? left === c.atMost : left <= c.atMost) } if ('prizes' in c) return t.prizes(e.seat).left > t.prizes(foe).left
  if ('cards' in c) return t.pile(e.seat, c.zone.zone as 'discard').filter(q => fits(c.of, t.print(q))).length >= c.cards
  if (!('on' in c)) return false
  return targets(e, c.on, t).some(q => {
    if ('was' in c) return c.was === 'moved up' ? t.rose(q) : c.was === 'healed' ? t.healed(q) : t.hitBefore(q) > 0
    if ('others' in c) return t.attached(q).some(k => !k.under && k.id !== e.card && fits({ is: 'energy', special: true }, t.print(k)))
    if ('stuck' in c) return t.attached(q).some(k => !k.under && plain(t, k) === c.stuck)
    if ('counters' in c) return c.least ? harm(t, q) >= c.counters * 10 : harm(t, q) === c.counters * 10
    if ('fuel' in c) { const [a, b] = [q, targets(e, { who: 'defending' }, t)[0]].map(k => (k ? unitsOn(t, k).length : 0)); return c.fuel === 'less' ? a < b : a === b }
    if ('hp' in c) { const n = harm(t, q); return c.hp === 'full' ? !n : (capacity(q, t) || Infinity) - n <= c.hp } if ('without' in c) return c.without === 'damage' ? !harm(t, q) : !unitsOn(t, q).length; if ('units' in c) return countUnits(unitsOn(t, q), c.type) >= c.units
    if ('is' in c) return c.is.some(k => fitsNow(k, q, t)); if ('at' in c) return (t.mons(q.holder).find(m => m.card.id === q.id)?.slot === 'active') === (c.at === 'active'); if (!('has' in c)) return false
    if (c.has === 'damage') return harm(t, q) > 0; if (c.has === 'energy') return countUnits(unitsOn(t, q), c.type) > 0
    if (c.has === 'tool' || c.has === 'special energy') return stuck(t, q, { n: 1, of: [c.has === 'tool' ? { is: 'tool' } : { is: 'energy', special: true }] }).length > 0
    return (c.has === 'condition' ? SPECIAL : [c.has]).some(w => t.has(q, w))
  })
}
const SPECIAL: Special[] = ['asleep', 'burned', 'confused', 'paralyzed', 'poisoned']
interface Lasts { effect: Lasting; why: string; ability?: boolean; /** The Pokémon whose text it is, or that has the card. */ host?: string; /** The card itself. */ card?: string }
const plain = (t: PlayTable, c: GameCard) => t.print(c).name.replace(/ \([^()]*\)$/, '')
/** What is true for a card for now: from attacks before, and from what is in play and always counts. */
function lasting(e: Effect, c: GameCard, t: PlayTable, only?: Lasting['rule'][], /** Leaves out abilities. */ cards = false): Lasts[] {
  const once = new Set<string>()
  const out: Lasts[] = (t.marks(c) as Lasting[]).filter(q => !only || only.includes(q.rule)).map(effect => ({ effect, why: 'something before' }))
  for (const s of t.standing()) { const effect = s.effect as Lasting; if ((only ? only.includes(effect.rule) : !ASIDE.includes(effect.rule)) && 'on' in effect && targets({ ...e, seat: s.seat, by: s.by }, effect.on, t).some(q => q.id === c.id)) out.push({ effect, why: s.why, host: s.by }) }
  for (const from of t.all()) if (!from.under) for (const l of always(from, t)) {
    if (only ? !only.includes(l.effect.rule) : ASIDE.includes(l.effect.rule)) continue
    const effect = l.effect, on = 'on' in effect ? effect.on : null, host = t.host(from), as: Effect = { ...e, seat: from.holder, by: from.id }
    if (!on || ('who' in on ? !(on.who === 'this' ? from.id === c.id : on.who === 'attached' && from.on === c.id && fitsNow((({ who: _, ...kind }) => kind)(on), c, t)) : !targets(as, on, t).some(q => q.id === c.id)) || l.needs && !holdsTrue({ ...as, by: host.id }, l.needs, t) || l.weak && l.weak.some(w => t.has(host, w))) continue
    // While it is worked out who has abilities, only what takes them away is looked at once more. Two of them would ask each other for ever.
    const silences = effect.rule === 'no abilities'; if (l.ability && (cards || (silences || !asPrinted) && hushed(from, l.label, l.name, silences, t) || from.holder !== c.holder && untouched(c, t))) continue
    if (l.once) { if (once.has(l.once)) continue; once.add(l.once) }
    out.push({ host: host.id, card: from.id, effect: 'n' in effect && typeof effect.n !== 'string' ? { ...effect, n: number({ ...as, by: host.id }, effect.n, t) } : effect, ability: l.ability, why: plain(t, from) })
  }
  return out
}
/** How much damage a Pokémon can take, with all that changes it, or 0 if that is not printed. */
export function capacity(c: GameCard, t: PlayTable): number {
  const n = Number(field(t.print(c), 'hp')) || 0; if (!n) return 0
  const l = lasting({ ...blank(c.holder, c, '', 0), by: c.id }, c, t, HP).map(q => q.effect), sure = (q: Lasting) => ('n' in q && typeof q.n === 'number' ? q.n : 0), fixed = l.find(q => q.rule === 'hp becomes')
  return Math.max(1, (fixed ? sure(fixed) : n) + l.reduce((k, q) => k + (q.rule === 'hp changes' ? sure(q) : 0), 0))
}
/** How many Prize cards are taken for a Pokémon, when `n` is printed on it. `by` is whoever beat it with an attack. */
export function spoils(c: GameCard, by: GameCard | null, n: number, t: PlayTable): number {
  let out = n
  for (const { effect: f, why, host, ability } of lasting({ ...blank(c.holder, c, '', 0), by: c.id }, c, t, ['prizes'])) {
    if (f.rule !== 'prizes' || !out || f.attack && !by || f.mine && host !== by?.id || f.foe && by?.holder === c.holder || f.from && !f.from.some(k => fitsNow(k, by!, t))) continue
    if (f.coin && !t.flip(t.all().find(q => q.id === host)?.holder ?? c.holder, 1, why).heads) continue
    const now = f.n === 'none' ? 0 : Math.max(0, out + f.n); if (now !== out) t.say(c.holder, `: ${now} Prize card${now === 1 ? '' : 's'} instead of ${out} for ${plain(t, c)}, because of ${why}`); out = now
    const look = ability ? stoppers(t) : []; if (look.length) t.say(c.holder, `: look at ${look.join(' and ')}, whose text may change that`)
  }
  return out
}
/** What cards in play do between turns, if nobody has to be asked for it. */
export function checkup(t: PlayTable) {
  for (const { card } of t.seats().flatMap(s => t.mons(s))) for (const { effect: f } of lasting(blankOf(card), card, t, ['hurts later'])) if (f.rule === 'hurts later') t.hurt(card, f.n * 10, 'from an attack before')
  const once = new Set<string>(), turn = t.whose()
  for (const c of t.all().filter(q => !q.under)) for (const l of text(t, c).lines) {
    if (l.kind === 'leaves') { if (c.on && turn !== null && (turn === c.holder) === (l.after === 'your turn')) shed(c.id, t); continue }
    if (l.kind !== 'checkup' && !(l.kind === 'ability' && l.when === 'checkup' && !l.cost) || !l.steps?.every(alone) || !can(l.steps, { ability: true, ...(c.on ? { tied: true as const } : {}) }) || l.needs && !tests(l.needs, { ability: true })) continue
    if (l.kind === 'ability' && hushed(c, l.label, l.name, false, t)) continue
    const host = t.host(c), name = l.kind === 'ability' ? l.name : plain(t, c), e: Effect = { ...blank(c.holder, c, name, 0), by: host.id, ...(l.kind === 'ability' ? { power: true } : {}) }; if (l.needs && !holdsTrue(e, l.needs, t) || l.kind === 'ability' && l.notSpecial && (l.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(host, w))) continue
    if (!l.steps.some(s => works(e, s, t))) continue
    if (l.kind === 'ability' && l.oncePerName) { const key = `${c.holder} ${l.name}`; if (once.has(key)) continue; once.add(key) }
    t.say(c.holder, `: ${name === plain(t, c) ? name : `${name} of ${plain(t, c)}`}`); e.todo = entries(e.seat, l.steps); run(e, t)
  }
}
/** Whether something would come of it. */
const works = (e: Effect, s: Step, t: PlayTable): boolean => s.do === 'if' ? holdsTrue(e, s.test, t) && s.steps.some(q => works(e, q, t)) : s.do === 'heal' ? targets(e, s.on, t).some(c => harm(t, c) > 0) : s.do === 'counters' ? targets(e, s.on, t).length > 0 : true
/** Whether something that always counts can be worked out: whom it is about, how much it is, and against what. */
const lastsHere = (e: Lasting, s: Scene) => e.rule === 'no tools' ? true : e.rule === 'cannot play' ? e.who === 'opponent' && e.of.every(known) : 'on' in e && mon(e.on, s) && !('side' in e.on && typeof e.on.pick === 'number') && (!('n' in e) || e.n === 'none' || amount(e.n, s)) && !(e.rule === 'borrows' ? !e.from.every(m => mon(m, s)) || !!e.pile?.some(k => !known(k)) : 'from' in e && e.from && !e.from.every(known)) && !(e.rule === 'deals more' && e.to && !mon(e.to, s))
/** Lines of a card that always count and can be worked out here. */
const ALWAYS: Lasting['rule'][] = ['takes less', 'deals less', 'deals more', 'prevent', 'prevent on heads', 'no healing', 'no weakness', 'no conditions', 'no retreat', 'no attack', 'free retreat', 'retreat costs', 'retreat changes', 'hp changes', 'hp becomes', 'survives', 'prizes', 'no abilities', 'no ability effects', 'types', 'weakness is', 'energy is', 'cost changes', 'ignores effects', 'strikes back', 'cannot play', 'attacks twice', 'attacks need heads', 'attacks at once', 'costs nothing', 'tools', 'no card effects', 'borrows', 'evolves at once', 'no tools'], HP: Lasting['rule'][] = ['hp changes', 'hp becomes'], /** Only looked at when asked for. */ ASIDE: Lasting['rule'][] = [...HP, 'prizes', 'no abilities', 'no ability effects', 'types', 'energy is', 'cost changes', 'strikes back', 'hurts later', 'attacks twice', 'attacks at once', 'costs nothing', 'tools', 'no card effects', 'borrows', 'evolves at once'], TURNED: Special[] = ['asleep', 'confused', 'paralyzed']
interface Always { effect: Lasting; needs?: Test; /** It does not count while its Pokémon has one of these. */ weak?: Special[]; /** Counts only once, however many there are. */ once?: string; ability: boolean; label: string; name: string; text: number }
function always(c: GameCard, t: PlayTable): Always[] {
  const all = text(t, c); return all.always ??= all.lines.flatMap((l, text) => {
    const first = l.kind === 'always' ? l.effect : l.kind === 'ability' ? l.always : undefined, all = first ? [first, ...('also' in l && l.also || [])] : [], once = l.kind === 'ability' && l.oncePerName ? l.name : undefined, needs = l.kind === 'ability' || l.kind === 'always' ? l.needs : undefined, s: Scene = { ability: true }, weak = l.kind === 'ability' && l.notSpecial ? l.notSpecial === 'turned' ? TURNED : SPECIAL : undefined
    // How much HP there is cannot depend on how much is left.
    const fits = (q: Lasting) => ALWAYS.includes(q.rule) && !(q.rule === 'no tools' && l.kind !== 'always') && lastsHere(q, s) && !((HP.includes(q.rule) || q.rule === 'no abilities') && needs && JSON.stringify(needs).includes('"hp"')) && !(q.rule === 'types' && 'type' in q.on && q.on.type)
    return all.length && all.every(fits) && (!needs || tests(needs, s)) ? all.map(effect => ({ effect, ...(needs ? { needs } : {}), ...(weak ? { weak } : {}), ...(once ? { once } : {}), ability: l.kind === 'ability', label: l.kind === 'ability' ? l.label : '', name: l.kind === 'ability' ? l.name : '', text })) : []
  })
}
/** An attached card goes to the discard pile by itself. */
function shed(id: string, t: PlayTable) { const c = t.all().find(q => q.id === id); if (c?.on) t.move(c.holder, [id], 'discard') }
/** Whether an attached card may be on this one. */
const suits = (lines: Line[], host: GameCard, t: PlayTable) => lines.every(l => l.kind !== 'only' || l.of.some(k => fitsNow(k, host, t)))
/** What has to be so whenever nothing else is going on: cards leave whom they cannot be attached to, and conditions go away where there cannot be any. */
export function tidy(t: PlayTable) {
  for (const c of t.all()) if (c.on && !c.under) { const host = t.host(c); if (!suits(text(t, c).lines, host, t)) { t.say(c.holder, `: ${plain(t, c)} can't be on ${plain(t, host)}`); shed(c.id, t) } }
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) if (SPECIAL.some(w => t.has(c, w)) && lasting(blankOf(c), c, t, ['no conditions']).some(({ effect: f }) => f.rule === 'no conditions' && f.cure)) t.cure(c)
}
/** Why somebody cannot play a card from the hand now, or null. `to` is what it would be attached to. */
export function bars(seat: number, card: { name: string; fields: Record<string, string> }, t: PlayTable, to?: GameCard): string | null {
  if (to && !suits(textOf(card).lines, to, t)) return `${card.name.replace(/ \([^()]*\)$/, '')} can't be attached to ${plain(t, to)}, by what it says`
  const stops = (f: Lasting, by: number) => f.rule === 'cannot play' && by !== seat && f.of.some(k => fits(k, card)), says = (why: string) => `${why} keeps you from playing ${card.name.replace(/ \([^()]*\)$/, '')}`
  for (const s of t.standing()) if (stops(s.effect as Lasting, s.seat)) return says(s.why)
  for (const c of t.all()) if (!c.under) for (const l of always(c, t)) if (stops(l.effect, c.holder) && (!l.needs || holdsTrue({ ...blankOf(c), by: t.host(c).id }, l.needs, t)) && !l.weak?.some(w => t.has(t.host(c), w)) && !(l.ability && hushed(c, l.label, l.name, false, t))) return says(plain(t, c))
  return null
}
/** Cards whose text may change the damage in a way that is not worked out here. */
function unread(e: Effect, to: GameCard, t: PlayTable): string[] {
  const near = [e.by!, to.id]
  return [...new Set(t.all().filter(c => {
    const known = [...always(c, t).map(l => l.text), ...reactions(c, t).map(r => r.i), ...text(t, c).lines.flatMap((l, i) => (['provides', 'only', 'leaves', 'attached', 'beaten', 'rule'].includes(l.kind) ? [i] : []))], lines = linesOf(t, c)
    // What is attached to others, or lies under a card, says nothing about this attack.
    if (c.under || c.on && !near.includes(c.on)) return false
    return lines.some((l, i) => !known.includes(i) && !/^\[/.test(l) && mayMatter(l) && !/As long as this Pokemon is on your Bench, prevent all damage/.test(l))
  }).map(c => plain(t, c)))]
}
const applies = (e: Effect, q: Lasts, by: GameCard, to: GameCard, t: PlayTable) => { const f = q.effect
  if (f.rule === 'deals more') return (!f.attack || f.attack === e.hit!.name) && (!f.to || targets({ ...e, seat: by.holder }, f.to, t).some(c => c.id === to.id))
  if (f.rule === 'survives') return !f.foe || by.holder !== to.holder
  if (f.rule !== 'prevent' && f.rule !== 'takes less' || !f.from && !f.foe) return true
  return (!f.foe || by.holder !== to.holder) && (!f.from || f.from.some(k => fitsNow(k, by, t))) }
/** Abilities of others do nothing to it. */
const untouched = (c: GameCard, t: PlayTable) => t.all().some(q => always(q, t).some(l => l.effect.rule === 'no ability effects')) && lasting(blankOf(c), c, t, ['no ability effects']).length > 0
/** Cards that the opponent plays do nothing to it. */
const ignores = (e: Effect, c: GameCard, t: PlayTable) => { const by = t.all().find(q => q.id === e.card); return !!by && lasting(blankOf(c), c, t, ['no card effects']).some(({ effect: f }) => f.rule === 'no card effects' && f.of.some(k => fits(k, t.print(by)))) }
/** Whether effects of this attack, other than damage, do nothing to a card. */
const safe = (e: Effect, c: GameCard, t: PlayTable) => { if (!e.hit) return c.holder !== e.seat && (e.power ? untouched(c, t) : ignores(e, c, t)); const [by] = targets(e, { who: 'this' }, t); return !!by && by.id !== c.id && lasting(e, c, t).some(q => q.effect.rule === 'prevent' && q.effect.what !== 'damage' && applies(e, q, by, c, t)) }
const immune = (e: Effect, c: GameCard, w: Special, t: PlayTable) => lasting(e, c, t).some(q => q.effect.rule === 'no conditions' && (!q.effect.which || q.effect.which.includes(w)))
/** Damage from this attack to one card. */
function strike(e: Effect, to: GameCard, n: number, t: PlayTable): number {
  const [by] = targets(e, { who: 'this' }, t), slot = t.mons(to.holder).find(m => m.card.id === to.id)?.slot; if (!by || n <= 0) return 0
  // What it does to itself is not changed by anything.
  if (by.id === to.id) { t.hurt(to, n); return n }
  const active = slot === 'active' && to.holder !== by.holder
  if (!active && /As long as this Pokemon is on your Bench, prevent all damage done to this Pokemon by attacks/i.test(field(t.print(to), 'text'))) { t.say(to.holder, `: ${plain(t, to)} takes no damage on the Bench`); return 0 }
  const l = (c: GameCard) => lasting(e, c, t).filter(q => applies(e, q, by, to, t)), [mine, theirs] = [l(by), l(to)], ignore = [...e.hit!.ignore, ...(active && mine.some(q => q.effect.rule === 'ignores effects') ? ['effects'] : [])], r = damage({ by: face(t, by), to: face(t, to), n, active, ignore, mine, theirs })
  const luck = r.n && !ignore.includes('effects') && theirs.find(q => q.effect.rule === 'prevent on heads'); if (luck && t.flip(to.holder, 1, luck.why).heads) { r.n = 0; r.how.push(`prevented by ${luck.why}`) }
  const had = harm(t, to), cap = capacity(to, t), spent = ignore.includes('effects') || r.how.some(h => h.startsWith('prevented')) ? [] : theirs.flatMap(q => (q.effect.rule === 'takes less' && q.effect.once && q.card ? [q.card] : []))
  if (cap && had < cap && had + r.n >= cap && !ignore.includes('effects')) for (const q of theirs) if (q.effect.rule === 'survives' && !(q.effect.full && had) && (!q.effect.coin || t.flip(to.holder, 1, q.why).heads)) { r.n = Math.max(0, cap - q.effect.hp - had); r.how.push(`${q.effect.hp} HP left because of ${q.why}`); if (q.effect.once) spent.push(q.card!); break }
  const how = r.how.length ? [n, ...r.how].join(' ') : ''
  if (r.n) t.hurt(to, r.n, how, by); else t.say(to.holder, `: ${plain(t, to)} takes no damage${how ? ` (${how})` : ''}`)
  const look = [...new Set([...unread(e, to, t), ...([...mine, ...theirs].some(q => q.ability) ? stoppers(t) : [])])]; if (look.length) t.say(to.holder, `: look at ${look.join(' and ')}, whose text may change that`)
  if (r.n && active) react(to, by, t)
  for (const id of spent) shed(id, t)
  if (r.n && cap && had + r.n >= cap && by.holder !== to.holder && text(t, to).lines.some(l => l.kind === 'ability' && l.when === 'beaten')) t.later(to, 'beaten', by)
  if (r.n && cap && had + r.n >= cap && by.holder !== to.holder) for (const c of t.attached(to)) if (!c.under && text(t, c).lines.some(l => l.kind === 'beaten')) t.later(c, 'beaten', by)
  if (r.n && by.holder !== to.holder) for (const { effect: f, why } of lasting(blankOf(to), to, t, ['strikes back'])) if (f.rule === 'strikes back') t.hurt(by, f.n * 10, why)
  return r.n
}
const WHEN_HURT: Scene = { ability: true, hurt: true }
/** What a card does when its Pokémon is damaged in the Active Spot, if nobody has to be asked for it. */
function reactions(c: GameCard, t: PlayTable): { steps: Step[]; name: string; i: number }[] {
  const s: Scene = c.on ? { ...WHEN_HURT, tied: true } : WHEN_HURT
  return text(t, c).lines.flatMap((l, i) => (l.kind === 'damaged' || l.kind === 'ability' && l.when === 'damaged' && !l.cost && !l.notSpecial) && l.steps && l.steps.every(alone) && can(l.steps, s) ? [{ steps: l.steps, name: l.kind === 'ability' ? l.name : plain(t, c), i }] : [])
}
const alone = (s: Step): boolean => s.do === 'flip' || s.do === 'shed' || s.do === 'draw' || (s.do === 'if' ? s.steps.every(alone) : (s.do === 'counters' || s.do === 'condition' || s.do === 'heal' || s.do === 'cure') && ('who' in s.on || s.on.pick === 'all' || s.on.at === 'active' && s.on.pick === undefined))
function react(hurt: GameCard, by: GameCard, t: PlayTable) {
  for (const c of t.all().filter(q => q.id === hurt.id || q.on === hurt.id && !q.under)) for (const r of reactions(c, t)) {
    const l = text(t, c).lines[r.i]; if (l.kind === 'damaged' && 'who' in l.on && l.on.who === 'attached' && !fitsNow((({ who: _, ...kind }) => kind)(l.on), hurt, t) || l.kind === 'ability' && hushed(c, l.label, l.name, false, t)) continue
    t.say(hurt.holder, `: ${r.name} of ${plain(t, c.id === hurt.id ? c : hurt)}`); const e: Effect = { ...blank(hurt.holder, c, r.name, 0), by: hurt.id, attacker: by.id, ...(l.kind === 'ability' ? { power: true } : {}) }; e.todo = entries(e.seat, r.steps); run(e, t)
  }
}

/** Who can leave the Active Spot by it, and who can come there. */
function swaps(e: Effect, s: Step & { do: 'switch' }, t: PlayTable) {
  const mons = t.mons(s.who === 'you' ? e.seat : opponents(e, t)[0]), me = t.all().find(c => c.id === e.by), can = (c: GameCard) => s.who === 'you' || !safe(e, c, t), front = mons.find(m => m.slot === 'active' && (!s.out || fitsNow(s.out, m.card, t)))
  const some = mons.filter(m => m.slot !== 'active' && (!s.of || fitsNow(s.of, m.card, t)) && !(s.except && me && plain(t, me) === plain(t, m.card)) && (s.left === undefined || (capacity(m.card, t) || Infinity) - m.damage <= s.left)), all = some.filter(m => can(m.card))
  return { active: front && can(front.card) ? front : undefined, all, guarded: front && !can(front.card) ? front.card : some.find(m => !can(m.card))?.card }
}

/** The question the first thing to do needs an answer to, or null if it needs none. */
export function asks(e: Effect, t: PlayTable): PlayQuestion | null {
  const q = e.todo[0]; if (!q) return null
  const s = q.step, choose = (seat: number, hint: string, cards: PlayQuestion['cards'], least: number, most: number): PlayQuestion => ({ seat, text: hint, cards, least, most, choices: [{ port: PICK, label: least ? 'Choose' : 'Done' }] })
  const from = (p: Pick, place: Place | 'looked', what: string, limit?: number) => { const o = options(e, q, p, place, t, limit); return !o.most && !o.hidden || !o.all.length || !o.hidden && o.least === o.most && o.ok.length === o.most ? null : choose(q.as, count(o.least, o.most, what), [...o.ok.map(card => ({ card, ok: true })), ...(o.hidden ? o.all.filter(c => !o.ok.includes(c)).map(card => ({ card, ok: false })) : [])], o.least, o.most) }
  const on = (m: Mon) => { const all = targets(e, m, t), n = 'pick' in m && typeof m.pick === 'number' ? m.pick : Infinity, few = 'upTo' in m && !!m.upTo, most = Math.min(n, all.length); return q.ids || !all.length || !few && all.length <= n ? null : choose(q.as, count(few ? 0 : n, most, 'Pokémon'), all.map(card => ({ card, ok: true })), few ? 0 : n, most) }
  switch (s.do) {
    case 'may': return { seat: q.as, text: 'Do you want to?', choices: [{ port: 'yes', label: 'Yes' }, { port: 'no', label: 'No' }] }
    case 'choose': {
      const parts = e.text.split(/(?:^|[.:]) - /).slice(1), name = (i: number) => (s.names?.[i] ? s.names[i] : parts.length === s.of.length ? parts[i].replace(/\.$/, '') : `Choice ${i + 1}`)
      return { seat: q.as, text: 'What do you choose?', choices: subsets(s.of.length, s.n, !!s.orMore).map(b => ({ port: 'choose', value: b, label: s.orMore && b === 2 ** s.of.length - 1 ? s.of.length === 2 ? 'Both' : 'All' : s.of.flatMap((_, i) => (b >> i & 1 ? [name(i)] : [])).join(' and ') })) }
    }
    case 'order': return choose(q.as, s.done.length ? 'Which card comes next?' : 'Which card comes on top?', s.left.flatMap(id => { const card = t.pile(s.of, 'deck').find(c => c.id === id); return card ? [{ card, ok: true }] : [] }), 1, 1)
    case 'take': if (s.every) return null; return from(s.take[0], s.from, s.from === 'looked' ? 'of these cards' : `from your ${s.from.zone === 'discard' ? 'discard pile' : s.from.zone}`, 'zone' in s.to && s.to.zone === 'bench' ? t.room(q.as) : undefined)
    case 'exchange': case 'stack': return from(s.take[0], { zone: 'deck', who: 'you' }, 'from your deck')
    case 'trade top': { const all = t.pile(q.as, 'hand'); return all.length <= 1 ? null : choose(q.as, 'Choose the card of your hand that goes on top.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'shuffle in': return s.take ? from(s.take[0], s.from, 'to shuffle into your deck') : null
    case 'discard': return s.random ? null : from(s.take[0], s.from, s.seen ? 'to discard' : 'from your hand to discard')
    case 'condition': if (s.which === 'chosen') return { seat: q.as, text: 'Which Special Condition?', choices: SPECIAL.map((w, value) => ({ port: 'special', value, label: `${w[0].toUpperCase()}${w.slice(1)}` })) }; return on(s.on)
    case 'cure': { const [c] = s.one ? targets(e, s.on, t) : [], has = c ? SPECIAL.filter(w => t.has(c, w)) : []; if (has.length > 1) return { seat: q.as, text: 'Which Special Condition goes away?', choices: has.map(w => ({ port: 'special', value: SPECIAL.indexOf(w), label: `${w[0].toUpperCase()}${w.slice(1)}` })) }; return on(s.on) }
    case 'heal': case 'each': case 'knock out': case 'devolve': return on(s.on)
    case 'damage': return on(s.to)
    case 'counters': return on(s.on)
    case 'lasting': return 'on' in s.effect && !stands(s.effect) ? on(s.effect.on) : null
    case 'copy': case 'forbid': { const all = moves(e, s.do === 'copy' ? s.from : s.on, t), several = new Set(all.map(q => q.c.id)).size > 1; return all.length <= 1 ? null : { seat: q.as, text: s.do === 'copy' ? 'Which attack do you use?' : "Which attack can't be used?", choices: all.map(({ c, a }, value) => ({ port: 'move', value, label: several ? `${label(a)} – ${placed(t, c)}` : label(a) })) } }
    case 'strip': case 'move energy': { const o = toStrip(e, t, s.from, s.take[0]); return !o.ok.length || o.least === o.ok.length ? null : choose(q.as, `Choose ${o.least === o.most ? o.least : o.least ? `${o.least} to ${o.most}` : `up to ${o.most}`} ${s.do === 'strip' ? 'to discard' : 'to move'}.`, o.ok.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), o.least, o.most) }
    case 'move counters': { const all = hurting(e, s.from, t); return q.ids || all.length <= 1 ? null : choose(q.as, 'Choose the Pokémon to move damage counters from.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'drop': {
      if (s.n === undefined && s.most > 1) return { seat: q.as, text: 'How many damage counters?', choices: Array.from({ length: s.most }, (_, i) => ({ port: 'n', value: i + 1, label: String(i + 1) })) }
      const all = goals(e, s.to, s.from, t); return q.ids || all.length <= 1 ? null : choose(q.as, 'Choose the Pokémon to move them to.', all.map(card => ({ card, ok: true })), 1, 1)
    }
    case 'evolve': { const hosts = growing(e, q, s, t); if (hosts.length > 1) return choose(q.as, 'Choose the Pokémon that evolves.', hosts.map(card => ({ card, ok: true })), 1, 1); const { all, ok } = grows(e, q, s, t), deck = s.from === 'deck'; return !(deck ? all : ok).length || !deck && ok.length === 1 ? null : choose(q.as, count(deck ? 0 : 1, Math.min(1, ok.length), `from your ${s.from}`), [...ok.map(card => ({ card, ok: true })), ...(deck ? all.filter(c => !ok.includes(c)).map(card => ({ card, ok: false })) : [])], deck ? 0 : 1, Math.min(1, ok.length)) }
    case 'power': { const all = ready(e, t); return { seat: q.as, text: all.length > 1 ? 'Which one do you use?' : 'Do you use it?', choices: [...all.map((p, value) => ({ port: 'power', value, label: all.length > 1 ? p.line.label === STADIUM ? p.line.name : `${p.line.name} – ${placed(t, p.card)}` : 'Use it' })), { port: 'no', label: all.length > 1 ? 'None' : 'No' }] } }
    case 'retreat': { const n = fare(e, t); return { seat: q.as, text: n ? `It costs ${n} Energy. Do you want to?` : 'It costs nothing. Do you want to?', choices: [{ port: 'yes', label: 'Retreat' }, { port: 'no', label: 'No' }] } }
    case 'use': return { seat: q.as, text: 'Do you use it?', choices: [{ port: 'yes', label: 'Use it' }, { port: 'no', label: 'No' }] }
    case 'pick up': { if (!Array.isArray(s.take)) return on(s.take); const o = toStrip(e, t, s.from!, s.take[0]); return !o.ok.length || o.least === o.ok.length ? null : choose(q.as, count(o.least, o.most, 'to take'), o.ok.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), o.least, o.most) }
    case 'attack': return { seat: q.as, text: 'Which attack?', choices: [...attacks(e, t).map((a, value) => ({ port: 'attack', value, label: a.by ? `${label(a)} – ${placed(t, t.all().find(c => c.id === a.by)!)}` : label(a) })), { port: 'no', label: 'No attack' }] }
    case 'attach': { const all = goals(e, s.to, s.not, t), [one, two] = s.ids.flatMap(id => [t.all(), t.pile(q.as, 'hand'), t.pile(q.as, 'deck'), t.pile(q.as, 'discard')].flatMap(l => l.filter(c => c.id === id))); return q.ids || all.length <= 1 ? null : choose(q.as, one && !two ? `Choose the Pokémon for ${plain(t, one)}.` : count(1, 1, 'Pokémon'), all.map(card => ({ card, ok: true })), 1, 1) }
    case 'skip stage': { const all = leaps(t, q.as); return all.length <= 1 ? null : choose(q.as, 'Choose the Stage 2 card from your hand.', all.map(l => ({ card: l.card, ok: true })), 1, 1) }
    case 'leap': { const all = leaps(t, q.as).find(l => l.card.id === s.id)?.onto ?? []; return q.ids || all.length <= 1 ? null : choose(q.as, 'Choose the Pokémon that evolves.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'switch': {
      if (s.what === 'this up') return null
      const [side, by] = [s.who, s.by].map(w => (w === 'you' ? e.seat : opponents(e, t)[0])), { active, all } = swaps(e, s, t)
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
  const { cost, steps, needs } = play, e: Effect = { seat: card.seat, card: card.id, name: card.name, text: card.text, step: first, heads: 0, coins: 0, did: false, looked: [], todo: [...entries(card.seat, cost), ...entries(card.seat, steps)] }
  if (opponents(e, t).length !== 1 && aimed(play)) return 'there is not exactly one opponent'
  if (needs && !holdsTrue(e, needs, t)) return "what it asks for is not so, and it can't be played then"
  // "Discard 2 cards. If you do" at the beginning is a price as well.
  const price = [...entries(card.seat, cost), ...(steps[0]?.do === 'discard' && steps[1]?.do === 'if' ? entries(card.seat, steps.slice(0, 1)) : [])]
  for (const { step: s, ...q } of price) if ((s.do === 'discard' || s.do === 'take' || s.do === 'shuffle in') && s.take && typeof s.from === 'object' && s.from.zone === 'hand' && !s.take[0].upTo && options(e, { ...q, step: s }, s.take[0], s.from, t).ok.length < (typeof s.take[0].n === 'number' ? s.take[0].n : 0)) return s.do === 'discard' ? 'you do not have the cards to discard for it' : 'you do not have the cards for it in your hand'
  if (steps[0]?.do === 'skip stage' && !leaps(t, card.seat).length) return 'no Stage 2 card in your hand can go on a Basic Pokémon that was in play before this turn'
  return e
}
/** Goes on until somebody has to be asked, and says whether it is over. */
export function run(e: Effect, t: PlayTable): boolean {
  for (let n = 0; e.todo.length; n++) { if (n > 500) throw new Error(`"${e.name}" goes on forever`); open(e); if (asks(e, t)) return false; carry(e, t, null) }
  return true
}
/** Whether all of them have a type of their own. */
const varied = (ids: string[], l: GameCard[], t: PlayTable) => { const seen = new Set<string>(); return ids.every(id => { const p = t.print(l.find(c => c.id === id)!), own = IS.energy(field(p, 'stage'), '') ? [Object.values(TYPES).find(w => new RegExp(`\\b${w}\\b`).test(p.name)) ?? p.name] : field(p, 'type').split('/').filter(Boolean), free = own.every(w => !seen.has(w)); own.forEach(w => seen.add(w)); return free }) }
/** Takes an answer. Null if it does not fit the question. */
export function answer(e: Effect, seat: number, a: { port: string; value?: number; ids?: string[] }, t: PlayTable): true | string | null {
  open(e); const q = asks(e, t), first = e.todo[0]; if (!q || q.seat !== seat || !q.choices.some(c => c.port === a.port && c.value === a.value)) return null
  e.step++; const s = first.step
  if (a.port === PICK) {
    const ids = [...new Set(a.ids ?? [])]; if (ids.length < q.least! || ids.length > q.most! || !ids.every(id => q.cards!.some(c => c.ok && c.card.id === id))) { e.step--; return null }
    if (s.do === 'strip' && !enough(q.cards!.filter(c => c.ok).map(c => c.card), ids, s.take[0], t)) { e.step--; return 'That is too little Energy. Choose more' }
    if ('take' in s && Array.isArray(s.take) && s.take[0]?.apart && !varied(ids, q.cards!.map(c => c.card), t)) { e.step--; return 'No two of them can have the same type' }
    if ('take' in s && Array.isArray(s.take) || s.do === 'trade top' || s.do === 'order' || s.do === 'skip stage' || s.do === 'evolve' && growing(e, first, s, t).length <= 1) carry(e, t, ids); else first.ids = ids
  } else if (s.do === 'may') { e.todo.shift(); e.did = a.port === 'yes'; if (e.did) e.todo.unshift(...entries(first.as, s.steps)) }
  else if (s.do === 'attack') { e.todo.shift(); if (a.port === 'attack') launch(e, attacks(e, t)[a.value!], t) }
  else if (s.do === 'drop') s.n = a.value
  else if (s.do === 'cure') { e.todo.shift(); for (const c of targets(e, s.on, t)) t.cure(c, SPECIAL[a.value!]) }
  else if (s.do === 'condition') first.step = { ...s, which: [SPECIAL[a.value!]] }
  else if (s.do === 'copy' || s.do === 'forbid') { e.todo.shift(); pickMove(e, s, a.value!, t) }
  else if (s.do === 'power') { e.todo.shift(); if (a.port === 'power') { const p = ready(e, t)[a.value!]; employ(e, p, t) } }
  else if (s.do === 'retreat') {
    const n = fare(e, t); e.todo.shift(); if (a.port !== 'yes') return true
    t.use(`${seat} retreat`); t.say(seat, `: ${e.name} retreats`); e.todo = entries(seat, [...(n ? [{ do: 'strip', take: [{ n, of: [{ is: 'energy' }] }], from: { who: 'this' }, cost: true } as Step] : []), { do: 'switch', who: 'you', by: 'you', what: 'this' }])
  } else if (s.do === 'use') { e.todo.shift(); const p = a.port === 'yes' && powers(t, targets(e, { who: 'this' }, t)).find(l => l.i === s.line); if (p) employ(e, p, t) }
  else if (s.do === 'choose') { e.todo.shift(); e.todo.unshift(...s.of.flatMap((l, i) => (a.value! >> i & 1 ? entries(first.as, l) : []))) }
  return true
}
/** Does the first thing. `ids` are the cards chosen for it; without them it needs no choice, and takes all it can. */
function carry(e: Effect, t: PlayTable, chosen: string[] | null) {
  const q = e.todo.shift()!, s = q.step, { as } = q, theirs = 'who' in s && s.who === 'opponent' && as === e.seat ? opponents(e, t)[0] : as, did = (b: boolean) => { e.did = b || !!q.more && e.did }
  const cards = (p: Pick, from: Place | 'looked', limit?: number) => { if (chosen) return chosen; const o = options(e, q, p, from, t, limit); return o.ok.slice(0, o.least).map(c => c.id) }
  const on = (m: Mon) => { const all = targets(e, m, t); return q.ids ? all.filter(c => q.ids!.includes(c.id)) : all }
  switch (s.do) {
    case 'flip': { const n = s.coins === 'until tails' ? s.coins : number(e, s.coins, t); if (!n) { e.heads = e.coins = 0; break } const r = t.flip(as, n, e.name); e.heads = r.heads; e.coins = r.coins; break }
    case 'if': {
      if (holdsTrue(e, s.test, t)) e.todo.unshift(...entries(as, s.steps)); break
    }
    case 'each': { const l = on(s.on), apart = JSON.stringify(s.steps).includes('"did"'); did(false); e.todo.unshift(...l.flatMap(c => entries(as, put(s.steps, 'that', { who: 'one', id: c.id }))).map((x, i) => (i && !apart ? { ...x, more: true as const } : x))); break }
    case 'repeat': { const n = Math.min(60, number(e, s.n, t, as)); did(false); e.todo.unshift(...Array.from({ length: n }, () => entries(as, s.steps)).flat().map(x => ({ ...x, more: true as const }))); break }
    case 'by': e.todo.unshift(...(s.who === 'each' ? [e.seat, ...opponents(e, t)] : opponents(e, t)).flatMap((p, i) => entries(p, s.steps).map(x => (i ? { ...x, more: true as const } : x)))); break
    case 'draw': { const n = number(e, s.or && holdsTrue(e, s.or.if, t) ? s.or.n : s.n, t, as); did(n > 0 && t.pile(as, 'deck').length > 0); if (n) t.draw(as, n); break }
    case 'draw up to': { const n = number(e, s.or && holdsTrue(e, s.or.if, t) ? s.or.n : s.n, t) - t.pile(as, 'hand').length; if (n > 0) t.draw(as, n); did(n > 0); break }
    case 'take': {
      const { to } = s, bench = 'zone' in to && to.zone === 'bench', ids = s.every ? options(e, q, s.take[0], s.from, t).ok.map(c => c.id) : cards(s.take[0], s.from, bench ? t.room(as) : undefined); did(ids.length > 0); if (!ids.length) { t.say(as, 'takes no card'); break }
      e.looked = e.looked.filter(id => !ids.includes(id))
      if (!('zone' in to)) if ('side' in to && to.spread) { const { spread: _, ...one } = to; e.todo.unshift(...ids.map((id): Entry => ({ as, step: { do: 'attach', ids: [id], to: { ...one, pick: 1 } } }))) } else e.todo.unshift({ as, step: { do: 'attach', ids, to }, more: true }); else if (bench) t.bench(as, ids)
      else t.move(as, ids, to.zone === 'top' ? 'deck' : to.zone as 'hand', !!s.reveal); break
    }
    case 'attach': { const to = goals(e, s.to, s.not, t).find(c => !q.ids || q.ids.includes(c.id)); did(!!to); if (to) { t.attach(to.holder, s.ids, to.id); e.that = to.id } break }
    case 'skip stage': { const all = leaps(t, as), l = chosen ? all.find(q => q.card.id === chosen[0]) : all[0]; did(!!l); if (l) e.todo.unshift({ as, step: { do: 'leap', id: l.card.id } }); break }
    case 'leap': { const to = leaps(t, as).find(l => l.card.id === s.id)?.onto.find(c => !q.ids || q.ids.includes(c.id)); did(!!to); if (to) t.evolve(as, s.id, to.id); break }
    case 'look': e.looked = t.pile(as, 'deck').slice(-s.top).map(c => c.id); t.say(as, `looks at the top ${e.looked.length === 1 ? 'card' : `${e.looked.length} cards`} of their deck`); break
    case 'arrange': {
      const of = s.of === 'you' ? as : opponents(e, t)[0], left = t.pile(of, 'deck').slice(-s.top).map(c => c.id).reverse(); t.say(as, `looks at the top ${left.length === 1 ? 'card' : `${left.length} cards`} of ${of === as ? 'their' : 'the other'} deck and puts them back in any order`)
      if (left.length > 1) e.todo.unshift({ as, step: { do: 'order', of, left, done: [] } }); break
    }
    case 'order': { const [id] = chosen ?? s.left, done = [...s.done, id], left = s.left.filter(c => c !== id); if (left.length > 1) e.todo.unshift({ as, step: { ...s, left, done } }); else t.sort(s.of, [...done, ...left]); break }
    case 'end turn': e.ends = true; break
    case 'stack': { const ids = cards(s.take[0], { zone: 'deck', who: 'you' }); did(ids.length > 0); if (ids.length) t.stack(as, ids); else t.shuffle(as); break }
    case 'trade top': { const top = t.pile(as, 'deck').at(-1), id = (chosen ?? t.pile(as, 'hand').map(c => c.id))[0]; did(!!top && !!id); if (top && id) { t.move(as, [top.id], 'hand'); t.move(as, [id], 'deck') } break }
    case 'devolve': {
      const l = on(s.on).filter(c => t.attached(c).some(q => q.under)); did(l.some(c => !safe(e, c, t)))
      for (const c of l) if (safe(e, c, t)) t.say(c.holder, `: ${plain(t, c)} is not affected`); else { const now = t.devolve(c, s.to); if (e.by === c.id && now) e.by = now } break
    }
    case 'come': { const ok = (['hand', 'discard'] as const).some(z => t.pile(as, z).some(c => c.id === e.card)) && (s.to !== 'bench' || t.room(as) > 0); did(ok); if (ok) if (s.to === 'bench') t.bench(as, [e.card]); else t.move(as, [e.card], s.to); break }
    case 'rest': { const ids = e.looked; e.looked = []; if (s.to === 'shuffle') t.shuffle(as); else if (ids.length) t.move(as, s.mixed ? mixed(ids) : ids, s.to); break }
    case 'shuffle': t.shuffle(theirs); break
    case 'shuffle in': {
      if (!s.take) { const ids = t.pile(as, 'hand').map(c => c.id); did(ids.length > 0); if (!s.bottom) t.hand(as, 'deck'); else if (ids.length) t.move(as, mixed(ids), 'bottom'); break }
      const ids = cards(s.take[0], s.from); did(ids.length > 0); if (ids.length) { t.move(as, ids, 'deck'); t.shuffle(as) } break
    }
    case 'discard': {
      if (s.from.who === 'opponent' && !s.seen) { e.todo.unshift({ ...q, as: opponents(e, t)[0], step: { ...s, from: { ...s.from, who: 'them' } } }); break }
      const p = s.take[0]; let ids = cards(p, s.from)
      if (s.random) { const all = options(e, q, p, s.from, t).ok.map(c => c.id); ids = []; for (let n = Math.min(all.length, typeof p.n === 'number' ? p.n : all.length); n > 0; n--) ids.push(...all.splice(randomInt(all.length), 1)) }
      // "Discard 2 cards. If you do" needs both of them.
      did(ids.length > 0 && (typeof p.n !== 'number' || !!p.upTo || ids.length === p.n)); e.gone = (e.gone ?? 0) + ids.length; if (ids.length) { t.move(s.seen ? opponents(e, t)[0] : as, ids, s.into ?? 'discard', !!s.into); if (s.into === 'deck') t.shuffle(as); if (!s.into) (e.thrown ??= []).push(...ids) } break
    }
    case 'discard hand': did(t.pile(theirs, 'hand').length > 0); t.hand(theirs, 'discard'); break
    case 'mill': { const n = number(e, s.n, t); e.milled = [...e.milled ?? [], ...(n ? t.pile(theirs, 'deck').slice(-n).map(c => c.id) : [])]; if (n) t.mill(theirs, n); break }
    case 'reveal': t.show(s.hand === 'opponent' && as === e.seat ? opponents(e, t)[0] : as); break
    case 'shed': shed(e.card, t); break
    case 'discard stadium': did(t.stadium()); t.discardStadium(); break
    case 'heal': { const all = on(s.on), l = all.filter(c => !fixed(c, t)); for (const c of all) if (!l.includes(c)) t.say(c.holder, `: ${plain(t, c)} can't be healed`); did(l.some(c => harm(t, c) > 0)); for (const c of l) if (s.n !== 'damage done') t.heal(c, s.n); else if (e.hit?.done) t.heal(c, e.hit.done); break }
    case 'cure': for (const c of on(s.on)) t.cure(c); break
    case 'condition': for (const c of on(s.on)) {
      if (safe(e, c, t) || s.which !== 'chosen' && s.which.every(w => immune(e, c, w, t))) t.say(c.holder, `: ${plain(t, c)} is not affected`)
      // Whoever was switched to the Bench since cannot have one.
      else if (t.mons(c.holder).some(m => m.card.id === c.id && m.slot === 'active')) for (const w of s.which as Special[]) if (!immune(e, c, w, t)) t.afflict(c, w, s.counters && s.counters * 10)
    } break
    case 'switch': {
      const side = s.who === 'you' ? e.seat : opponents(e, t)[0], { active, all, guarded } = swaps(e, s, t), to = all.find(m => (s.what === 'this up' ? m.card.id === e.by : !q.ids || q.ids.includes(m.card.id)))
      did(!!active && !!to); if (active && to) e.moved = active.card.id; if (active && to) t.swap(side, active.card, to.card); else if (guarded) t.say(side, `: ${plain(t, guarded)} is not affected`); break
    }
    case 'base': e.hit!.n = number(e, s.n, t); break
    case 'more': e.hit!.n += Math.min(s.most ?? Infinity, number(e, s.n, t)); break
    case 'less': e.hit!.n = Math.max(0, e.hit!.n - number(e, s.n, t)); break
    case 'nothing': e.todo = []; t.say(as, `: ${e.name} does nothing`); break
    case 'ignore': e.hit!.ignore.push(...s.what); break
    case 'hit': { const [to] = targets(e, { side: 'opponent', at: 'active' }, t); if (!to) break; e.hit!.to = to.id; e.hit!.done = strike(e, to, e.hit!.n, t); if (!e.hit!.n) t.say(as, `: ${e.name} does no damage`); break }
    case 'damage': { const n = number(e, s.n, t); for (const c of on(s.to)) strike(e, c, n, t); break }
    case 'counters': {
      const n = number(e, s.n, t); did(n > 0 && targets(e, s.on, t).length > 0); if ('side' in s.on && s.on.spread) { const { spread: _, ...one } = s.on; e.todo.unshift(...Array.from({ length: n }, (): Entry => ({ as, step: { do: 'counters', n: 1, on: { ...one, pick: 1 } } }))); break }
      if (n) for (const c of on(s.on)) if (safe(e, c, t)) t.say(c.holder, `: ${plain(t, c)} is not affected`); else t.hurt(c, n * 10); break
    }
    case 'strip': { const o = toStrip(e, t, s.from, s.take[0]), all = chosen ?? o.ok.map(c => c.id).slice(0, o.least), hosts = new Map(o.ok.map(c => [c.id, t.host(c)])), ids = all.filter(id => !safe(e, hosts.get(id)!, t)), from = ids.length ? hosts.get(ids[0])! : null; for (const c of new Set(all.filter(id => !ids.includes(id)).map(id => hosts.get(id)!))) t.say(c.holder, `: ${plain(t, c)} is not affected`); did(ids.length > 0); e.gone = (e.gone ?? 0) + ids.length; if (from) t.move(from.holder, ids, 'discard'); break }
    case 'move energy': {
      const from = targets(e, s.from, t), o = toStrip(e, t, s.from, s.take[0]); if (!from.length || from.some(c => safe(e, c, t))) { did(false); break }
      const ids = chosen ?? o.ok.map(c => c.id).slice(0, o.least), of = o.ok.find(c => ids.includes(c.id)), not = of && t.host(of).id; did(ids.length > 0); if (!ids.length) break
      // Shared out, each of them goes its own way, but not back to where it was.
      if ('side' in s.to && s.to.spread) { const { spread: _, ...one } = s.to; e.todo.unshift(...ids.map((id): Entry => ({ as, more: true, step: { do: 'attach', ids: [id], to: { ...one, pick: 1 }, not: t.host(o.ok.find(c => c.id === id)!).id } }))); break }
      e.todo.unshift({ as, step: { do: 'attach', ids, to: s.to, ...(not ? { not } : {}) } }); break
    }
    case 'move counters': {
      const [c] = hurting(e, s.from, t).filter(c => !q.ids || q.ids.includes(c.id)); if (!c || !goals(e, s.to, c.id, t).length || safe(e, c, t)) { did(false); break }
      const has = Math.floor(harm(t, c) / 10), most = typeof s.n === 'number' ? Math.min(has, s.n) : has, fixed = !s.upTo && s.n !== 'any'; did(most > 0); if (most) e.todo.unshift({ as, step: { do: 'drop', from: c.id, most, to: s.to, ...(fixed || most === 1 ? { n: most } : {}) } }); break
    }
    case 'drop': { const from = t.mons(e.seat).concat(...opponents(e, t).map(t.mons)).find(m => m.card.id === s.from)?.card, to = goals(e, s.to, s.from, t).find(c => !q.ids || q.ids.includes(c.id)); did(!!from && !!to); if (from && to) if (safe(e, to, t)) t.say(to.holder, `: ${plain(t, to)} is not affected`); else t.carry(from, to, (s.n ?? s.most) * 10); break }
    case 'knock out': { const l = on(s.on); did(l.some(c => !safe(e, c, t))); for (const c of l) if (safe(e, c, t)) t.say(c.holder, `: ${plain(t, c)} is not affected`); else t.beat(c); break }
    case 'copy': case 'forbid': pickMove(e, s, 0, t); break
    case 'evolve': { const [c] = growing(e, q, s, t), id = (chosen ?? grows(e, q, s, t).ok.slice(0, s.from === 'deck' ? 0 : 1).map(k => k.id))[0]; did(!!c && !!id); if (c && id) { t.evolve(as, id, c.id); if (e.by === c.id) e.by = id } else t.say(as, 'takes no card'); break }
    case 'exchange': { const [c] = targets(e, { who: 'this' }, t), [id] = cards(s.take[0], { zone: 'deck', who: 'you' }); did(!!c && !!id); if (c && id) t.exchange(c, id); else t.say(as, 'takes no card'); break }
    case 'pick up': {
      if (Array.isArray(s.take)) { const o = toStrip(e, t, s.from!, s.take[0]), [from] = targets(e, s.from!, t), ids = from && safe(e, from, t) ? [] : chosen ?? o.ok.map(c => c.id).slice(0, o.least); did(ids.length > 0); if (ids.length) { t.move(from.holder, ids, s.to.zone === 'top' ? 'deck' : s.to.zone as 'hand'); if (s.to.zone === 'deck') t.shuffle(from.holder) } break }
      const [c] = on(s.take), kept = !!c && safe(e, c, t); did(!!c && !kept); if (kept) t.say(c.holder, `: ${plain(t, c)} is not affected`); else if (c) { t.leave(c, s.to.zone === 'top' ? 'deck' : s.to.zone as 'hand', s.alone); if (s.to.zone === 'deck') t.shuffle(c.holder) } break
    }
    case 'lasting': {
      const { effect: f } = s, after = s.until === 'it leaves' ? null : s.until === 'end of turn' ? 0 : s.until === 'your next turn' ? 2 : 1, fuel = t.all().find(c => c.id === e.fed), effect = 'n' in f && typeof f.n === 'object' ? { ...f, n: number(e, f.n, t) } : f.rule === 'types' && f.same ? { ...f, types: (fuel ? given(t, fuel).units : []).filter(u => TYPES[u]).slice(0, 1) } : f
      if (effect.rule === 'types' && !effect.types.length) break
      if (stands(f)) { t.stand(e.seat, after ?? 0, effect, e.name, e.by); if (f.rule !== 'prizes') t.say(as, `: what ${e.name} says counts ${after ? 'in the next turn' : 'this turn'}`); break }
      if (!('on' in f)) break
      for (const c of on(f.on)) {
      if (safe(e, c, t)) { t.say(c.holder, `: ${plain(t, c)} is not affected`); continue }
      // Two turns on it is the turn of the same player again.
      t.mark(c, after, { ...effect, on: { who: 'this' } }); t.say(c.holder, `: ${plain(t, c)} ${SAYS(effect as Lasting)} ${s.until === 'it leaves' ? 'until it leaves its place' : s.until === 'end of turn' ? 'this turn' : s.until === 'your next turn' ? 'in the next turn of whoever attacked' : 'in the next turn'}`)
      } break
    }
    case 'by hand': t.say(as, `: do what ${e.name} says by hand, then go on with the next phase`); delete e.ends; break
    default: throw new Error(`"${e.name}" has a step that nobody can carry out: ${s.do}`)
  }
}
const mixed = <T>(l: T[]) => { const from = [...l], out: T[] = []; while (from.length) out.push(...from.splice(randomInt(from.length), 1)); return out }
/** When it is stopped half way: whoever has looked through their deck still has to shuffle it. */
export const shuffles = (e: Effect) => [...new Set(e.todo.filter(q => mentions(q.step, 'shuffle')).map(q => q.as))]

/** Whether its damage stays as it is, by what a card says. */
const fixed = (c: GameCard, t: PlayTable) => lasting(blankOf(c), c, t, ['no healing']).length > 0

// ---- Attacks.
const SAYS = (e: Lasting): string => { switch (e.rule) {
  case 'no healing': return "can't be healed"; case 'prevent on heads': return 'may take no damage from attacks'; case 'no retreat': return "can't retreat"; case 'no attack': return e.attack ? `can't use ${e.attack}` : "can't attack"; case 'no weakness': return 'has no Weakness'; case 'no conditions': return 'gets no Special Conditions'; case 'attacks need heads': return 'needs heads to attack'
  case 'takes less': return typeof e.n === 'number' && e.n < 0 ? `takes ${-e.n} more damage from attacks` : `takes ${e.n} less damage from attacks`; case 'deals less': return `does ${e.n} less damage`; case 'deals more': return `does ${e.n} more damage${e.attack ? ` with ${e.attack}` : ''}`; case 'strikes back': return `puts ${e.n} damage counters on whoever hits it`; case 'free retreat': return 'has no Retreat Cost'; case 'types': return `is ${e.types.map(q => TYPES[q]).join(' and ')} now`; case 'hurts later': return `gets ${e.n} damage counters at the end`
  case 'prevent': return `is safe from ${e.what === 'all' ? 'damage and effects' : e.what} of attacks`; default: return 'is changed'
} }
const changes = (v: unknown): boolean => !!v && typeof v === 'object' && (['base', 'more', 'less', 'nothing', 'ignore'].includes((v as Step).do) || Object.values(v).some(changes))
/** What is done for an attack: all of it, or only the printed damage if the rest of the text surely has nothing to do with that. */
export function planned(a: Attack): { steps: Todo[]; whole: boolean } {
  const l = a.line, hit: Todo[] = a.damage || l.kind === 'attack' && changes(l.steps) ? [{ do: 'hit' }] : []
  if (l.kind === 'attack' && can(l.steps, { attack: true }) && (!l.needs || tests(l.needs, { attack: true }))) {
    // Everything that says how much damage it is comes before the damage, and the rest after it.
    // What it ignores is true for all of its damage, also if it is said last.
    const steps = [...l.steps.filter(q => q.do === 'ignore'), ...l.steps.filter(q => q.do !== 'ignore')], first = steps.findLastIndex(q => changes(q) || q.do === 'strip' && (q.cost || q.first)) + 1; return { steps: [...steps.slice(0, first), ...hit, ...steps.slice(first)], whole: true }
  }
  const apart = !!a.damage && !a.damage.op && !/\bdamage\b(?! counters?)|nothing|Weakness|Resistance|only if|can't use this attack|\bcopy\b|as this attack|in order to/i.test(a.text)
  return { steps: [...(apart ? hit : []), { do: 'by hand' }], whole: false }
}
/** Attacks of a card in play, with those of the earlier stage if it says that it keeps them. */
function printed(c: GameCard, t: PlayTable): Attack[] {
  return text(t, c).attacks
}
/** Attacks of others that it can use as its own. */
function lent(e: Effect, c: GameCard, t: PlayTable): Attack[] {
  return lasting(e, c, t, ['borrows']).flatMap(({ effect: f, card }) => (f.rule !== 'borrows' ? [] : [
    ...f.from.flatMap(m => targets({ ...e, seat: c.holder, by: c.id }, m, t)).filter(q => q.id !== c.id).flatMap(q => printed(q, t)), ...(f.stages ? t.attached(c).filter(q => q.under).flatMap(q => printed(q, t)) : []),
    ...(f.own ? t.all().filter(q => q.id === card).flatMap(q => printed(q, t)) : []),
    ...(f.pile ? t.pile(c.holder, 'discard').map(t.print).filter(p => f.pile!.some(k => fits(k, p))).flatMap(p => textOf(p).attacks) : []),
  ]))
}
/** Those that can be used now. */
function attacks(e: Effect, t: PlayTable): Mine[] {
  const [c] = targets(e, { who: 'this' }, t); if (!c) return []
  const rest = t.mons(e.seat).filter(m => m.slot !== 'active').flatMap(m => attacksOf({ ...e, by: m.card.id }, m.card, t).filter(a => a.line.kind === 'attack' && a.line.bench).map(a => ({ ...a, by: m.card.id })))
  return [...(!e.free && dazed(c, t) ? [] : attacksOf(e, c, t)), ...rest]
}
/** An attack, and whose it is if it is used from the Bench. */
type Mine = Attack & { by?: string }
const dazed = (c: GameCard, t: PlayTable) => ['asleep', 'paralyzed'].find(w => t.has(c, w))
function attacksOf(e: Effect, c: GameCard, t: PlayTable): Attack[] {
  const twice = t.used(`${e.seat} twice`), all = [...printed(c, t), ...lent(e, c, t)].filter((a, i, l) => l.findIndex(b => b.name === a.name && b.text === a.text) === i); if (e.free) return all
  const l = lasting(e, c, t), have = unitsOn(t, c, true), costs = lasting(e, c, t, ['cost changes', 'costs nothing']), once = t.opening() && lasting(e, c, t, ['attacks at once']).length > 0
  return all.map(a => ({ ...a, cost: priced(a, costs) })).filter(a => {
    if (twice && !t.used(`${e.seat} twice ${a.name}`) && !t.used(`${e.seat} twice *`)) return false
    if (l.some(q => q.effect.rule === 'no attack' && (!q.effect.attack || q.effect.attack === a.name)) || !pays(have, a.cost) || t.opening() && !once && !FIRST.test(a.text)) return false
    return allowed({ ...e, hit: { ...e.hit!, cost: a.cost } }, a, t)
  })
}
/** What it costs with all that changes that. Only what any Energy pays for can become less. */
function priced(a: Attack, l: Lasts[]): string[] {
  if (l.some(({ effect: f }) => f.rule === 'costs nothing' && (!f.attack || f.attack === a.name))) return []
  const by = l.reduce((n, { effect: f }) => n + (f.rule === 'cost changes' && !f.type && typeof f.n === 'number' && (!f.attack || f.attack === a.name) ? f.n : 0), 0), any = a.cost.filter(c => c === 'C').length
  let cost = by ? [...a.cost.filter(c => c !== 'C'), ...Array<string>(Math.max(0, any + by)).fill('C')] : a.cost
  // Or only one type of Energy does.
  for (const { effect: f } of l) if (f.rule === 'cost changes' && f.type && typeof f.n === 'number' && (!f.attack || f.attack === a.name)) { let less = -f.n; cost = less > 0 ? cost.filter(c => c !== f.type || less-- <= 0) : [...cost, ...Array<string>(-less).fill(f.type)] }
  return cost
}
/** Whether what its own text asks for is so. */
function allowed(as: Effect, { line }: Attack, t: PlayTable): boolean {
  if (line.kind !== 'attack') return true
  return !(line.gx && t.done(as.seat, 'gx')) && !(line.vstar && t.done(as.seat, 'vstar')) && !(line.needs && tests(line.needs, { attack: true }) && !holdsTrue(as, line.needs, t)) && !line.steps.some(q => q.do === 'strip' && q.cost && typeof q.take[0].n === 'number' && (o => !o.ok.length || (o.ok.reduce((n, x) => n + (q.take[0].of.some(k => k.is === 'energy') ? given(t, x).most.length : 1), 0) < (q.take[0].n as number)))(toStrip(as, t, q.from, q.take[0])))
}
/** Attacks of others that one can choose from. */
const moves = (e: Effect, m: Mon, t: PlayTable) => targets(e, m, t).flatMap(c => printed(c, t).map(a => ({ c, a })))
function pickMove(e: Effect, s: Step & { do: 'copy' | 'forbid' }, i: number, t: PlayTable) {
  const m = moves(e, s.do === 'copy' ? s.from : s.on, t)[i]; if (!m) return t.say(e.seat, `: there is no attack to choose for ${e.name}`)
  if (s.do === 'forbid') {
    if (safe(e, m.c, t)) return t.say(m.c.holder, `: ${plain(t, m.c)} is not affected`)
    t.mark(m.c, s.until === 'your next turn' ? 2 : 1, { rule: 'no attack', on: { who: 'this' }, attack: m.a.name }); return t.say(m.c.holder, `: ${plain(t, m.c)} can't use ${m.a.name} in the next turn`)
  }
  t.say(e.seat, `: uses ${m.a.name} of ${plain(t, m.c)} as this attack`); if (!allowed(e, m.a, t)) return t.say(e.seat, `: ${m.a.name} does nothing`)
  begins(e, m.a, t); e.todo.unshift(...planned(m.a).steps.flatMap(q => entries(e.seat, [q as Step])))
}
/** From here on it is this attack, with nothing counted yet. */
function begins(e: Effect, a: Attack, t: PlayTable) {
  Object.assign(e.hit!, { name: a.name, n: a.damage && a.damage.op !== 'x' ? a.damage.n : 0 }); Object.assign(e, { name: a.name, text: a.text, heads: 0, coins: 0, did: false, gone: 0 })
  if (a.line.kind === 'attack' && a.line.gx || /more than 1 GX attack/.test(a.text)) t.mean(e.seat, 'gx'); if (a.line.kind === 'attack' && a.line.vstar || /more than 1 VSTAR Power/.test(a.text)) t.mean(e.seat, 'vstar')
}
const FIRST = /if you go first, you can use this attack|can use this attack during your first turn/i
/** Begins an attack with the Active Pokémon, or says why there is none. Which one is asked first. */
export function attack(seat: number, first: number, free: boolean, t: PlayTable): Effect | string {
  const by = t.mons(seat).find(m => m.slot === 'active')?.card, others = t.seats().filter(s => s !== seat); if (!by) return 'You have no Active Pokémon'
  if (others.length !== 1) return 'Attacks are only worked out between two players'
  const to = t.mons(others[0]).find(m => m.slot === 'active')?.card; if (!to) return 'Your opponent has no Active Pokémon'
  const name = plain(t, by), e: Effect = { seat, card: by.id, name, text: '', step: first, heads: 0, coins: 0, did: false, looked: [], todo: [{ as: seat, step: { do: 'attack' } }], stays: true, by: by.id, free, hit: { to: to.id, cost: [], name: '', n: 0, ignore: [], done: 0 } }
  if (attacks(e, t).length) return e
  if (!printed(by, t).length) return `${name} has no attack`
  const w = !free && dazed(by, t); if (w) return `${name} is ${w[0].toUpperCase()}${w.slice(1)} and can't attack`
  return t.opening() ? 'Whoever begins cannot attack in the first turn' : lasting(e, by, t).some(q => q.effect.rule === 'no attack') ? `${name} can't attack this turn` : `${name} has no attack it can use now with the Energy it has`
}
/** The attack that was chosen: from here on it counts, whatever comes of it. */
function launch(e: Effect, a: Mine, t: PlayTable) {
  if (a.by) { e.by = a.by; e.card = a.by }
  const [by] = targets(e, { who: 'this' }, t), plan = planned(a); e.hit!.cost = a.cost; Object.assign(e, { attacked: true, ends: true })
  t.say(e.seat, `: ${plain(t, by)} uses ${a.name}`); begins(e, a, t)
  const twice = lasting(e, by, t, ['attacks twice']).map(q => q.effect), any = twice.some(f => f.rule === 'attacks twice' && f.any)
  if (!t.used(`${e.seat} twice`) && twice.length) { t.use(`${e.seat} twice`); t.use(`${e.seat} twice ${any ? '*' : a.name}`); e.again = true; t.say(e.seat, `: ${plain(t, by)} may ${any ? 'attack' : `use ${a.name}`} once more. Attack again, or go on with the next phase`) }
  if (t.has(by, 'confused') && !t.flip(e.seat, 1, `${plain(t, by)}, which is Confused`).heads) { t.hurt(by, 30, 'Confused'); return }
  if (lasting(e, by, t).some(q => q.effect.rule === 'attacks need heads') && !t.flip(e.seat, 1, a.name).heads) { t.say(e.seat, `: ${a.name} does nothing`); return }
  e.todo = plan.steps.flatMap(q => entries(e.seat, [q as Step]))
}

// ---- Abilities.
type Ability = Line & { kind: 'ability' }
interface Power { card: GameCard; line: Ability; /** Which line of the card. */ i: number; text: string }
const HERE: Scene = { ability: true }, unwrap = (l: Step[]): Step[] => (l[0]?.do === 'may' ? [...l[0].steps, ...l.slice(1)] : l)
/** Whether all of an ability that somebody uses can be carried out. */
export const usable = (l: Line): l is Ability | (Line & { kind: 'stadium' }) => (l.kind === 'stadium' || l.kind === 'ability' && l.when !== 'damaged' && l.when !== 'checkup') && !!l.steps && [HERE].every(s => { const here = l.kind === 'ability' && l.when === 'beaten' ? { ...s, hurt: true as const } : s; return can(l.cost ?? [], here) && can(l.steps!, here) && (!l.needs || tests(l.needs, here)) }) && !(l.kind === 'ability' && l.fed && !l.fed.of.every(known))
const linesOf = (t: PlayTable, c: GameCard) => text(t, c).texts
const STADIUM = 'Stadium', titled = (t: PlayTable, p: Power) => (p.line.label === STADIUM ? p.line.name : `${p.line.name} – ${plain(t, p.card)}`)
/** The Stadium in play, which everybody can use. */
const stadium = (t: PlayTable) => t.all().filter(c => IS.stadium(field(t.print(c), 'stage'), ''))
const powers = (t: PlayTable, cards: GameCard[]): Power[] => cards.flatMap(card => text(t, card).lines.flatMap((line, i) => (usable(line) && ((line.kind === 'ability' && line.from) || null) === (card.on ? null : lies(t, card)) ? [{ card, line: line.kind === 'stadium' ? { ...line, kind: 'ability' as const, label: STADIUM, name: plain(t, card) } : line, i, text: linesOf(t, card)[i].replace(/^[^:]*: ?/, '') }] : [])))
/** Whether the first thing it does would do nothing, and all the rest only follows from that. */
function idle(e: Effect, steps: Step[], t: PlayTable): boolean {
  const [s, ...rest] = steps, q: Entry = { as: e.seat, step: s }; if (!s || rest.some(r => !(r.do === 'if' && ('did' in r.test || 'used' in r.test)) && r.do !== 'shuffle' && r.do !== 'rest')) return false
  switch (s.do) {
    case 'take': return s.from !== 'looked' && s.take.every(p => !options(e, q, p, s.from, t).ok.length) && s.from.zone !== 'deck' || 'zone' in s.to && s.to.zone === 'bench' && !t.room(e.seat) || !('zone' in s.to) && !targets(e, s.to, t).length
    case 'draw up to': return t.pile(e.seat, 'hand').length >= number(e, s.n, t)
    case 'discard': return s.from.who === 'you' && !s.random && options(e, q, s.take[0], s.from, t).ok.length < (typeof s.take[0].n === 'number' && !s.take[0].upTo ? s.take[0].n : 1)
    case 'heal': return !targets(e, s.on, t).some(c => harm(t, c) > 0)
    case 'strip': case 'move energy': return !toStrip(e, t, s.from, s.take[0]).ok.length || s.do === 'move energy' && !targets(e, s.to, t).length
    case 'move counters': return !hurting(e, s.from, t).some(c => goals(e, s.to, c.id, t).length)
    case 'counters': case 'condition': case 'each': return !targets(e, s.on, t).length
    case 'switch': { const { active, all } = swaps(e, s, t); return !active || !all.length || s.what === 'this up' && !all.some(m => m.card.id === e.by) }
    case 'come': return s.to === 'bench' && !t.room(e.seat)
    case 'devolve': return !targets(e, s.on, t).some(c => t.attached(c).some(q => q.under))
    case 'trade top': return !t.pile(e.seat, 'hand').length || !t.pile(e.seat, 'deck').length
    case 'evolve': return s.from === 'hand' && !grows(e, q, s, t).ok.length
    default: return false
  }
}
/** Why an ability cannot be used now, or null. */
function hinders(e: Effect, p: Power, t: PlayTable): string | null {
  const { line: l, card } = p, as: Effect = { ...e, by: card.id }, name = l.label === STADIUM ? l.name : `${l.name} of ${plain(t, card)}`, steps = unwrap(l.steps!)
  if (aimed(l) && opponents(e, t).length !== 1) return `${name} is only worked out between two players`
  if (!e.free) {
    const why = l.label === STADIUM ? null : hushed(card, l.label, l.name, false, t); if (why) return `${plain(t, card)} can't use ${l.name}, because of ${why}`
    if (l.use === 'once' && t.used(once(p))) return `${name} has been used this turn`
    if (l.oncePerName && t.used(sort(e, p))) return `Another ${l.name} has been used this turn`
    if (l.perGame && t.done(e.seat, l.perGame)) return `You have used a ${l.perGame.toUpperCase()} Power in this game already`
    if (l.first && !t.early()) return `${name} can only be used in your first turn`
    if (l.notSpecial && (l.notSpecial === 'turned' ? ['asleep', 'confused', 'paralyzed'] : SPECIAL).some(w => t.has(card, w))) return `${plain(t, card)} has a Special Condition, so ${l.name} can't be used`
    if (l.needs && !holdsTrue(as, l.needs, t)) return `${name} can't be used now, by what it says`
  }
  return idle(as, l.cost ?? [], t) || idle(as, steps, t) || steps[0]?.do === 'discard' && steps[1]?.do === 'if' && idle(as, steps.slice(0, 1), t) ? `${name} would do nothing now` : null
}
const once = (p: Power) => `${p.card.id} ${p.i}`
/** What works once for all with this name: in a turn, or for each card that is attached. */
const sort = (e: Effect, p: Power) => `${e.seat} ${p.line.shares ? `~${p.line.shares}` : p.line.name}${p.line.when === 'fed' ? ` ${e.fed}` : ''}`
/** Abilities that can be used now. */
/** Cards that say what they do from the discard pile or the hand. */
const apart = (seat: number, t: PlayTable) => [...t.pile(seat, 'hand'), ...t.pile(seat, 'discard')].filter(c => /Pok|Ability/.test(field(t.print(c), 'text')) && text(t, c).lines.some(l => l.kind === 'ability' && l.from))
const ready = (e: Effect, t: PlayTable) => powers(t, [...t.mons(e.seat).map(m => m.card), ...stadium(t), ...apart(e.seat, t)].filter(c => !e.only || c.id === e.only)).filter(p => !p.line.when && !hinders(e, p, t))
const blank = (seat: number, card: GameCard, name: string, first: number): Effect => ({ seat, card: card.id, name, text: '', step: first, heads: 0, coins: 0, did: false, looked: [], todo: [], stays: true })
/** Texts of abilities that a player uses, also if they are not understood. */
const ASKS = /^(Ability|Poke-Power|Pokemon Power)\b.*\b(during your (first )?turn|as often as you like)\b|^(Once |As often as .*)?during each player's turn/i, COMES = { bench: /when you (play|put) this Pokemon from your hand onto your Bench/i, evolve: /when you (play|put) this Pokemon from your hand (to evolve|onto|on) (?!your Bench)/i, fed: /when(ever)? you attach an? [^.]*Energy[^.]* to this Pokemon/i, beaten: /(?!)/, front: /when this Pokemon moves from your Bench to/i }
/** Begins with an ability of one card, or of any of them: which one is asked first. Or says why there is none. */
export function ability(seat: number, id: string | null, first: number, free: boolean, t: PlayTable): Effect | string {
  const cards = [...t.mons(seat).map(m => m.card), ...stadium(t), ...apart(seat, t)].filter(c => !id || c.id === id), all = powers(t, cards).filter(p => !p.line.when), [c] = cards; if (!c) return id ? 'That card is not in play, or not yours' : 'You have no Pokémon in play'
  const e: Effect = { ...blank(seat, c, id ? plain(t, c) : 'Abilities', first), free, ...(id ? { only: id } : {}), todo: [{ as: seat, step: { do: 'power' } }] }, now = ready(e, t)
  if (now.length === 1) Object.assign(e, { card: now[0].card.id, name: titled(t, now[0]), text: now[0].text }); if (now.length) return e
  if (all.length) return all.length === 1 ? hinders(e, all[0], t)! : 'None of your abilities can be used now'
  const hand = cards.filter(q => text(t, q).lines.some((l, i) => !usable(l) && ASKS.test(linesOf(t, q)[i]))); return hand.length ? `Do what ${hand.map(q => plain(t, q)).join(' and ')} says by hand` : `${id ? plain(t, c) : 'Your Pokémon'} ${id ? 'has' : 'have'} no ability that you use`
}
/** Whether it is about this Energy on this Pokémon. */
const feeds = ({ fed }: Ability, card: GameCard, by: GameCard, host: GameCard, t: PlayTable) => !!fed && (fed.any || host.id === card.id) && (host.holder === card.holder) === (fed.by === 'you') && fed.of.some(({ type, ...k }) => fits(k, t.print(by)) && (!type || countUnits(given(t, by).most, type) > 0))
/** How many cards of a kind can be attached to it, if a text says so. */
export function holds(c: GameCard, kind: string, t: PlayTable): number | null {
  return kind === 'tool' ? lasting(blankOf(c), c, t, ['tools']).reduce<number | null>((n, { effect: f }) => (f.rule === 'tools' ? Math.max(n ?? 0, f.n) : n), null) : null
}
/** What an attached card does because it was attached, or because its Pokémon was beaten. */
function joined(card: GameCard, how: 'fed' | 'beaten', first: number, t: PlayTable, by?: GameCard): Effect | { byHand: string } | null {
  const { lines, texts } = text(t, card), name = plain(t, card), host = t.host(card), i = lines.findIndex(l => l.kind === (how === 'fed' ? 'attached' : 'beaten')), l = lines[i]
  if (l?.kind !== 'attached' && l?.kind !== 'beaten') return how === 'fed' && lines.some((q, k) => q.kind === 'manual' && /\bwhen you attach this card\b/i.test(texts[k].replaceAll(name, 'this card'))) ? { byHand: name } : null
  const e: Effect = { ...tie(card, t, first), text: texts[i], ...(how === 'beaten' && by ? { attacker: by.id } : {}) }, s: Scene = { ability: true, tied: true, ...(how === 'beaten' ? { hurt: true } : {}) }
  if (l.kind === 'attached' ? l.at && !holdsTrue(e, { on: { who: 'this' }, at: l.at }, t) || l.to && !fitsNow(l.to, host, t) : 'who' in l.on && l.on.who === 'attached' && !fitsNow((({ who: _, ...kind }) => kind)(l.on), host, t) || l.needs && !holdsTrue(e, l.needs, t)) return null
  if (!can(l.steps, s) || l.kind === 'beaten' && l.needs && !tests(l.needs, s) || aimed(l.steps) && opponents(e, t).length !== 1) return { byHand: name }
  if (idle(e, unwrap(l.steps), t)) return null
  t.say(e.seat, `: ${name} on ${plain(t, host)}`); e.todo = entries(e.seat, l.steps); return e
}
/** An ability that works when its Pokémon comes from the hand. `null` if there is none, and a text if the player has to do it. */
export function arrives(card: GameCard, how: 'bench' | 'evolve' | 'front' | 'fed' | 'beaten', first: number, t: PlayTable, by?: GameCard): Effect | { byHand: string } | null {
  if (card.on) return how === 'fed' || how === 'beaten' ? joined(card, how, first, t, by) : null
  const seat = card.holder, name = plain(t, card), host = how === 'fed' && by ? t.host(by) : null, near = host?.id === card.id, p = powers(t, [card]).find(q => q.line.when === how && (!host || feeds(q.line, card, by!, host, t))), e: Effect = { ...blank(seat, card, name, first), by: card.id, ...(host ? { fed: by!.id, that: host.id } : by ? { attacker: by.id } : {}) }
  if (host && (!near && !p || !IS.energy(field(t.print(by!), 'stage'), ''))) return null
  if (!p) return linesOf(t, card).some((l, i) => !/^\[/.test(l) && COMES[how].test(l.replaceAll(name, 'this Pokemon')) && !usable(text(t, card).lines[i])) ? { byHand: name } : null
  if (hinders(e, p, t)) return null
  Object.assign(e, { name: `${p.line.name} – ${name}`, text: p.text }); if (p.line.steps![0]?.do === 'may' || p.line.cost) e.todo = [{ as: seat, step: { do: 'use', line: p.i } }]; else employ(e, p, t)
  return e
}
/** Cards that may keep others from having abilities, or from being touched by them. Nobody is kept from using one for that. */
const STOPS = /(have|has|lose|loses) no (Abilities|Poke-P)|can't use any (Abilities|Poke-P)|(ignore|stop working)[^.]*(Poke-P|Pokemon Power)|effects of [^.]*Abilities|have no Abilities/i
const stoppers = (t: PlayTable, but?: string) => [...new Set(t.all().filter(c => !c.under && c.id !== but && linesOf(t, c).some((l, i) => STOPS.test(l) && text(t, c).lines[i].kind === 'manual' && !always(c, t).some(q => q.text === i))).map(c => plain(t, c)))]
/** From here on it is used, whatever comes of it. */
function employ(e: Effect, p: Power, t: PlayTable) {
  const { line: l, card } = p, name = plain(t, card); Object.assign(e, { by: card.id, card: card.id, name: l.name, text: p.text, did: true, ...(l.label === STADIUM ? {} : { power: true }), ...(l.endsTurn ? { ends: true } : {}) })
  if (l.use === 'once') t.use(once(p)); if (l.oncePerName) t.use(sort(e, p)); if (l.perGame) t.mean(e.seat, l.perGame)
  t.say(e.seat, l.label === STADIUM ? `uses ${name}` : `: ${name} uses ${l.name}`); const look = p.line.label === STADIUM ? [] : stoppers(t, card.id); if (look.length) t.say(e.seat, `: look at ${look.join(' and ')}, whose text may not allow that`)
  e.todo.unshift(...entries(e.seat, l.cost ?? []), ...entries(e.seat, unwrap(l.steps!)))
}

// ---- Retreating.
/** How much Energy it takes the Active Pokémon to retreat, with all that changes it. */
function fare(e: Effect, t: PlayTable): number {
  const [c] = targets(e, { who: 'this' }, t); if (!c || e.free) return 0
  const l = lasting(e, c, t).map(q => q.effect), fixed = l.find(q => q.rule === 'retreat costs'), n = (q: Lasting) => ('n' in q && typeof q.n === 'number' ? q.n : 0); if (l.some(q => q.rule === 'free retreat')) return 0
  return Math.max(0, (fixed ? n(fixed) : Number(field(t.print(c), 'retreat cost')) || 0) + l.reduce((k, q) => k + (q.rule === 'retreat changes' ? n(q) : 0), 0))
}
/** Begins to take the Active Pokémon back, or says why it cannot. */
export function retreat(seat: number, first: number, free: boolean, t: PlayTable): Effect | string {
  const mons = t.mons(seat), c = mons.find(m => m.slot === 'active')?.card; if (!c) return 'You have no Active Pokémon'; if (mons.length < 2) return 'You have no Pokémon on your Bench'
  const name = plain(t, c), e: Effect = { ...blank(seat, c, name, first), by: c.id, free, text: 'It goes to the Bench, and another one takes its place.', todo: [{ as: seat, step: { do: 'retreat' } }] }; if (free) return e
  if (t.used(`${seat} retreat`)) return 'You have retreated this turn already'
  for (const w of ['asleep', 'paralyzed']) if (t.has(c, w)) return `${name} is ${w[0].toUpperCase()}${w.slice(1)} and can't retreat`
  const stop = lasting(e, c, t).find(q => q.effect.rule === 'no retreat'); if (stop) return `${name} can't retreat, because of ${stop.why}`
  // Texts that are not read may make it cheaper, so they are named.
  const n = fare(e, t), look = [...new Set(t.all().filter(q => !q.under && (!q.on || q.on === c.id) && text(t, q).lines.some((l, i) => l.kind === 'manual' && /retreat/i.test(linesOf(t, q)[i]) && !/^\[/.test(linesOf(t, q)[i]))).map(q => plain(t, q)))]
  if (unitsOn(t, c, true).length < n) return `It takes ${n} Energy to retreat ${name}, and it has less${look.length ? `. Look at ${look.join(' and ')}, whose text may change that` : ''}`
  if (look.length) t.say(seat, `: look at ${look.join(' and ')}, whose text may change how ${name} retreats`)
  return e
}
