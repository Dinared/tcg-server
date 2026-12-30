import type { Ours } from '../../shared/ours.ts'
import { field } from '../cardDb.ts'
import type { Contract, Rule } from './rulebook.ts'
import { HIGH, MEDIUM } from './rulebook.ts'

/** What a player may do with a card of their own. The limits themselves are data in our plugins: `limits`. */

type Fields = Record<string, string>
export interface CardPlayed {
  readonly seat: number; readonly name: string; readonly fields: Fields; readonly kind: string; /** What it evolves from, if that is printed on it. */ readonly from: string | null
  /** Put on the table, attached to another card, put on top of one, or put on a pile that everybody shares. */
  readonly as: 'put' | 'attach' | 'evolve' | 'share'
  /** It comes from the hand. If not, it was on the table already and is only moved. */ readonly fresh: boolean
  readonly onto: { name: string; fields: Fields; /** It came into play or evolved this turn. */ fresh: boolean; /** The kinds of the cards attached to it. */ has: string[]; /** So many cards of this kind can be attached to it, if a text says so. */ most?: number; /** Limits that let one more card go here, because one that they count went here this turn. */ again?: string[]; /** A text lets it evolve now, whatever the turn or how long it came into play. */ early?: true; extraHost?: true } | null
  /** Names of the cards on the shared pile. */ readonly lies: string[]
  /** What the game is waiting for. */ readonly busy: string | null
  readonly own: boolean; /** It is their first turn. */ readonly first: boolean; /** The first turn of all, with others at the table. */ readonly begins: boolean
  /** Cards with `vitals` that this player has in play. */ readonly inPlay: number; /** How many cards with `vitals` may be in play, if a game code says otherwise than the limits. */ readonly maxInPlay?: number; /** What was played this turn, by `what` of the limit. */ readonly played: Readonly<Record<string, number>>
  /** How many of a limited kind cards say may be played this turn, instead of the usual count. */ readonly allowance?: Readonly<Record<string, number>>
  /** Reasons against it, for whoever tries. */ why: string[]; /** The limits it counts for. */ counts: string[]
}
export const PLAY: Contract = {
  name: 'A card is played', asks: 'Before a player puts a card from their hand into play, or attaches one, while turns are being played: is anything against it? Not when a card is only being carried out, and not for cards that come from anywhere else.',
  decides: '`why`, the reasons against it, and `counts`, the limits it is counted for. It may be played when no rule says anything.', stops: 'The reason that was given is enough.',
}
const fits = (fields: Fields, when: Fields) => Object.entries(when).every(([f, p]) => new RegExp(p, 'i').test(field({ fields }, f.toLowerCase())))
const text = (fields: Fields) => field({ fields }, 'text'), plain = (n: string) => n.replace(/ \([^()]*\)$/, '').trim()
const an = (what: string) => `${/^[aeiou]/i.test(what) ? 'an' : 'a'} ${what}`

export function limitRules(ours: Ours | null): Rule<CardPlayed>[] {
  const l = ours?.limits, rules: Rule<CardPlayed>[] = []; if (!l) return rules
  const no = (name: string, check: (s: CardPlayed) => boolean, why: (s: CardPlayed) => string, priority = MEDIUM) => { rules.push({ name, priority, check, execute: s => { s.why.push(why(s)); return priority === HIGH ? 'stop' : 'next' } }) }
  no('Cards are only played in your own turn', s => s.fresh && !s.own, () => 'It is not your turn', HIGH)
  no('Nothing is played while the game waits for an answer', s => s.fresh && !!s.busy, s => s.busy!, HIGH)
  for (const e of l.each) {
    const is = (s: CardPlayed) => s.fresh && fits(s.fields, e.when), most = (s: CardPlayed) => Math.max(e.n + (s.onto?.again?.includes(e.what) ? 1 : 0), s.allowance?.[e.what] ?? 0)
    no(`Only ${e.n} ${e.what} each turn`, s => is(s) && (s.played[e.what] ?? 0) >= most(s), s => `You have played ${most(s) === 1 ? an(e.what) : `${most(s)} ${e.what} cards`} this turn already`)
    if (e.beginner !== undefined) no(`Whoever begins the game plays no ${e.what} in the first turn, unless the card says so`, s => is(s) && s.begins && !new RegExp(e.beginner!, 'i').test(text(s.fields)), () => `Whoever begins cannot play ${an(e.what)} in the first turn`)
    if (e.other) no(`No ${e.what} with the name of the one in play`, s => is(s) && s.lies.some(n => plain(n) === plain(s.name)), s => `${plain(s.name)} is in play already`)
    rules.push({ name: `${e.what} cards are counted`, priority: MEDIUM, check: is, execute: s => { s.counts.push(e.what); return 'next' } })
  }
  for (const [kind, n] of Object.entries(l.attached ?? {})) no(`Only ${n} card${n === 1 ? '' : 's'} of the kind "${kind}" on each card`, s => s.as === 'attach' && s.kind === kind && !!s.onto && s.onto.has.filter(k => k === kind).length >= Math.max(n, s.onto.most ?? 0), s => `${plain(s.onto!.name)} has ${Math.max(n, s.onto!.most ?? 0) === 1 ? an(kind) : `${Math.max(n, s.onto!.most ?? 0)} cards like that`} already`)
  const most = l.inPlay; if (most) no(`Only ${most.n} cards with vitals in play`, s => s.fresh && s.as === 'put' && !!ours.vitals?.kinds.includes(s.kind) && s.inPlay >= (s.maxInPlay ?? most.n), () => most.why)
  const v = l.evolve; if (v) {
    const early = (s: CardPlayed) => !!s.onto?.early || (s.onto ? [s.fields, s.onto.fields] : [s.fields]).some(f => new RegExp(v.early, 'i').test(text(f))), evolves = (s: CardPlayed) => s.fresh && s.as === 'evolve' && !!s.onto
    no('Evolutions only go on another card', s => s.fresh && s.as === 'put' && !!s.from, s => `${plain(s.name)} has to be put on ${an(s.from!)}`)
    no('Evolutions only go on what they evolve from', s => evolves(s) && !!s.from && !s.onto!.extraHost && !s.from.toLowerCase().split(' or ').includes(plain(s.onto!.name).toLowerCase()), s => `${plain(s.name)} evolves from ${s.from}, not from ${plain(s.onto!.name)}`)
    no('Nothing evolves in the first turn of its player, unless a card says so', s => evolves(s) && s.first && !early(s), () => 'Nothing can evolve in your first turn')
    no('Nothing evolves in the turn it came into play or evolved, unless a card says so', s => evolves(s) && !s.first && s.onto!.fresh && !early(s), s => `${plain(s.onto!.name)} came into play this turn`)
  }
  return rules
}
