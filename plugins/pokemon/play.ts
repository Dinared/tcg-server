import { randomInt } from 'node:crypto'
import { field } from '../../server/cardDb.ts'
import type { GameCard } from '../../server/game.ts'
import type { Carried, CardOption, PlayQuestion } from '../../server/rules/code.ts'
import type { PokemonTable as PlayTable } from './table.ts'
import { countUnits, damage, type Era, halve, extras, fitsUnit, label, mayMatter, pays, provides, resistanceText, spare, TYPES, weakTo, weaknessText } from './attack.ts'
import { USED, type Amount, type Attack, BASICS, cardName, linesIn, type Count, type Kind, type Lasting, type Line, type Mon, type Pick, type Place, put, readAttacks, readPokemon, type Special, type Step, type Test, type Who } from './text.ts'

/**
 * Carries out what a card says, step by step. What is still to do is plain data that is saved with the table, so a card can wait for a player
 * for as long as it takes. A card with a single step that is not known here is left to the players as a whole: half a card is worse than none.
 */
export type { Era }

/** The plugin's own room configuration, saved with the table. */
const configured = (t: PlayTable) => ((t.config?.() ?? {}) as { era?: unknown; prizeLoss?: Record<string | number, number> })
/** The rules era of this game: `modern` unless the room asks for the WotC era. */
export const eraOf = (t: PlayTable): Era => ((t.kept('era') ?? configured(t).era) === 'wotc' ? 'wotc' : 'modern')
/** Tournament Prize Loss penalties by the seat that received them, in Prizes the opponent needs fewer to win. The benefit cannot be declined. */
export const prizeLosses = (t: PlayTable): Record<number, number> => {
  const saved = t.kept('prize-loss') as Record<string, number> | undefined, raw = saved ?? configured(t).prizeLoss ?? {}, out: Record<number, number> = {}
  for (const [seat, n] of Object.entries(raw)) { const s = Number(seat); if (Number.isInteger(s) && s >= 0 && typeof n === 'number' && Number.isFinite(n) && n > 0) out[s] = n }
  return out
}
/** Records (or clears) a Prize Loss penalty for a seat. Its benefit to the opponent always applies. */
export function setPrizeLoss(t: PlayTable, seat: number, n: number): void {
  const all = prizeLosses(t); if (n > 0) all[seat] = n; else delete all[seat]
  const keys = Object.keys(all)
  t.keep('prize-loss', keys.length ? Object.fromEntries(keys.map(k => [k, all[Number(k)]])) : undefined)
}
const lossFor = (t: PlayTable, seat: number): number => { const foes = t.seats().filter(s => s !== seat); return foes.reduce((n, s) => n + (prizeLosses(t)[s] ?? 0), 0) }
/** How many more Prize cards a seat must take to win, after its opponents' Prize Loss penalties. */
export const prizesNeeded = (t: PlayTable, seat: number): number => Math.max(0, t.prizes(seat).left - lossFor(t, seat))
/** Counts the extra win condition a Prize Loss penalty gives a seat: as soon as it meets or exceeds the remaining Prizes needed to win. */
export const prizeLossWin = (t: PlayTable, seat: number): number => { const left = t.prizes(seat).left, loss = lossFor(t, seat); return left > 0 && loss > 0 && loss >= left ? 1 : 0 }

type Todo = Step | { /** The attack that was chosen, once what comes before it is paid. */ do: 'launch'; name: string; by?: string; /** The first coin of the attack, when its attacker chooses it. */ chosen?: 'heads' | 'tails' } | { do: 'attach'; ids: string[]; to: Mon; /** Where they were. */ not?: string; /** A Tool that is moved, so an attack's protection counts. */ tool?: true } | { do: 'leap'; id: string; early?: true } | { /** The Energy card that was switched, once another came for it. */ do: 'swap out'; id: string; to: 'deck' | 'discard' } | { /** Attacks of the cards revealed on top of a deck. */ do: 'copied'; ids: string[]; of: Kind; from: Place } | { /** Cards of a deck that somebody puts in order. */ do: 'order'; of: number; left: string[]; done: string[]; bottom?: true } | { do: 'drop'; from: string; most: number; n?: number; to: Mon; /** What comes after it, if so many are left. */ then?: Step & { do: 'strew counters' } } | { do: 'power' } | { /** Before a card that was just played from the hand takes effect, what other cards say about it. */ do: 'calls' } | { /** The other player uses the card that was played instead. */ do: 'lend'; seat: number } | { /** Changes which card is saying what follows, after one effect has set off another. */ do: 'source'; card: string; seat: number; power?: true; name: string; attacker?: string; took?: number; lent?: boolean } | { /** For what follows, this player does it, and this one answers for it. */ do: 'who'; seat: number; decides?: number | null } | { do: 'retreat' } | { do: 'use'; line: number } | { do: 'attack' } | { do: 'hit' } | { do: 'by hand' } | { /** A card that this attack discarded goes to the hand, or to where it was. */ do: 'give back'; id: string; on?: string } | { /** The rest of `sift`: the cards lie there and somebody chooses. */ do: 'sifted'; ids: string[]; of: 'you' | 'opponent'; take: Pick[]; to: 'top' | 'discard' | 'bench'; rest?: 'shuffle' | 'top' | 'bottom'; every?: true }
interface Entry { /** Who does it. */ as: number; step: Todo; /** Pokémon that were chosen for it. */ ids?: string[]; /** It belongs to the one before: "if you do" is about both. */ more?: true; /** It may be done for less, or not at all. */ free?: true; /** What comes before an attack's damage already did its part. */ prepped?: true; /** Comes once the attack is done, and stays when it does nothing. */ after?: true }
/** What was moved or paid while it is carried out. */
export interface Effect { /** How many cards were just moved. */ put?: number; /** The Special Condition removed by a cure that keeps it, for the next condition. */ kept?: string; /** What can be paid on top was paid. */ paid?: boolean; /** What was just put onto the Bench. */ benched?: string; /** The cards just put onto the Bench, for what follows. */ justBenched?: string[]; /** The card was played from the hand of its player, not with an effect. */ fromHand?: boolean; /** A borrowed card is being used by the other player. */ lent?: true }
/** Saved with the table while a card is being carried out. */
export interface Effect extends Carried { /** The label of the Ability whose text it is, such as Poke-Power. */ label?: string; todo: Entry[]; heads: number; coins: number; did: boolean; looked: string[]; /** Who answers for what is still to do, when it is not the one doing it. */ decides?: number; /** All damage this attack has done to the opponent's Pokemon so far. */ dealt?: number; /** Damage on the attacker before the first flip, when a reroll can come back to it. */ before?: number; /** From a Pokémon Power, not a Poke-Body. */ pokePower?: true; /** The Pokémon just chosen for this effect, for "another" after it. */ chosen?: string; /** The results of single coin flips, in order, for a later sentence about one of them. */ tosses?: boolean[]; /** The card that just evolved. */ evolved?: string; /** A card revealed from a hand, for what follows. */ picked?: string; /** Whether a guess about a Prize card was right. */ guessed?: boolean; /** How many cards were discarded for it. */ gone?: number; /** The Pokémon that does it. */ by?: string; /** What something was attached to last. */ that?: string; /** How many cards of the last take were attached to each Pokémon. */ got?: Record<string, number>; /** How often an attack was used as this one. */ copies?: number; /** What was switched to the Bench last. */ moved?: string; /** Cards from a deck that were discarded for it. */ milled?: string[]; /** Prize cards just turned face up for it. */ turned?: string[]; /** How much was chosen for it just now. */ spent?: number; /** What the Energy that was discarded for it last could provide. */ burnt?: string[]; /** Cards that were discarded for it. */ thrown?: string[]; /** The Energy units of the cards that were actually discarded for it. */ discardedUnits?: string[]; /** Opposing cards that this attack has brought to no HP left, for what follows. */ ko?: string[]; /** Types already chosen for "different types" picks of this effect. */ apart?: string[]; /** Pokemon that were already given something for this effect. */ aparts?: string[]; /** Whose attack did damage, for what follows from that. */ attacker?: string; /** The card that was attached, for what follows from that. */ fed?: string; /** It is an ability of a Pokémon. */ power?: true; /** Only for abilities to choose from: those of one card, or of all of them. */ only?: string; free?: boolean; /** Only for an attack: when one was chosen by its card, only the attacks of that card count. */ ofCard?: string; /** Only for an attack. */ hit?: { /** The Defending Pokemon was a face-down card that is gone. */ missed?: true; to: string | null; cost: string[]; name: string; n: number; ignore: string[]; done: number; /** The one it hit had no damage before. */ clean?: boolean; /** The attack was one of the Basic Pokemon under it. */ fromBasic?: boolean; /** Damage beyond the HP that were left. */ over?: number; /** Added before the attack's own damage is set, which keeps it. */ early?: number; /** It is a GX attack. */ gx?: boolean; /** What the attacker's Energy provided when it began. */ units?: string[]; /** The print of the attacker, to read it after it has left play. */ print?: number }; /** How it was before the first coin of an attack that can still be flipped again. */ rewind?: Effect; /** Damage just done by an attack to this card, for a reaction. */ took?: number; /** Weakness and Resistance to leave out of damage it does for a reaction. */ ignores?: ('weakness' | 'resistance' | 'effects')[]; /** Heads results of guarding a card during an attack, once each. */ shields?: Record<string, boolean>; /** A coin flipped for this attack showed tails. */ tails?: boolean; /** Damage less for this attack, after Weakness and Resistance, and what says so. */ cut?: number; cutWhy?: string; /** The Pokémon that the reduction was asked for, if it was. */ cutFor?: string; /** Whose effects do nothing to the cards of this reaction, for this attack. */ protect?: string[]; /** The Poke-Power being used is prevented. */ cancelled?: true }export interface Effect { /** Cards that were shown for it and stayed where they were. */ displayed?: string[] }// ---- Which cards are meant.
const IS: Record<Kind['is'], (stage: string, hp: string) => boolean> = {
  card: () => true, energy: s => /^Energy/.test(s), pokemon: (s, hp) => !!hp && !/^(Trainer|Supporter|Item|Stadium|Energy)/.test(s), trainer: s => /^(Trainer|Supporter|Item|Stadium)/.test(s),
  // Before there were Items, cards that are nothing but "Trainer" were what Items are now.
  supporter: s => /^(Trainer - )?Supporter/.test(s), item: s => /^((Trainer - )?Item|Trainer( \(|$))/.test(s) && !/Pokemon Tool/.test(s), tool: s => /Pokemon Tool/.test(s), stadium: s => /^(Trainer - )?Stadium/.test(s),
}
const STAGES = { basic: /^(Basic|Baby)/, stage1: /^Stage 1/, stage2: /^Stage 2/, evolution: /\S - \S/ }
const RULE_BOX = (s: string, mark: string) => /\((EX|GX|V|Radiant|Prism Star)\)|^(VMAX|VSTAR|V-UNION|Mega|Break|Legend)/.test(s) || /\(ex\)/.test(s) && !!mark
/** Whether a card lies face down on the table as a Basic Pokemon by its own rules. */
const isDown = (t: PlayTable, c: GameCard) => (t.marks(c) as Partial<Lasting>[]).some(q => q.rule === 'face down')
/** Its name in what is said while it lies face down: nobody may know it. */
const downName = (t: PlayTable, c: GameCard) => (isDown(t, c) ? 'a face-down card' : plain(t, c))
/** Turns a face-down card face up. If it is not a Basic Pokemon, it and all cards attached to it are discarded. Whether it stays in play. */
function revealDown(c: GameCard, t: PlayTable): boolean {
  if (!isDown(t, c)) return c.zone === 'table'
  t.turnCard(c, true)
  t.unmark(c, effect => ['face down', 'counts as basic'].includes((effect as { rule?: string }).rule ?? ''))
  // A card such as a Fossil plays as a Basic Pokemon, so it is not discarded for not being one.
  if (!STAGES.basic.test(field(t.print(c), 'stage')) && !/\bas if it were an? (\d+-HP )?(\w+ )?Basic\b/.test(field(t.print(c), 'text'))) {
    t.say(c.holder, `: ${plain(t, c)} is not a Basic Pokemon, so it is discarded with all cards attached to it`)
    t.leave(c, 'discard')
    return false
  }
  return true
}
/** Whether a name in a text is this card, also when the text says it as a plural. */
/** The name, with its form words after it: `Gloam Leaf Coat` is Gloam, but `Gloamy` is not. */
const formOf = (name: string, base: string): boolean => { const n = name.replace(/ \([^()]*\)$/, ''); return n === base || n.startsWith(`${base} `) }
const sameName = (a: string, b: string): boolean => {
  const plainName = (s: string) => cardName(s).replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()
  const x = plainName(a), y = plainName(b)
  // Shellos and Gastrodon come from two seas, and a text that names no sea means both.
  if (x === y || x.replace(/ (East|West) Sea$/, '') === y) return true
  if (!/s$/i.test(y)) return false
  return x === y.slice(0, -1) || /es$/i.test(y) && x === y.slice(0, -2)
}
const hasTrait = (trait: string, s: string) => trait === 'Restored' ? s.startsWith('Restored') : trait === 'Mega' ? s.startsWith('Mega') : trait === 'Mega ex' ? /\(Mega\)/.test(s) && /\(ex\)/.test(s) : s.includes(`(${trait})`) || `${s} `.startsWith(`${trait} `) || s.includes(` - ${trait}`)
export function fits(k: Partial<Kind>, p: { name: string; fields: Record<string, string> }): boolean {
  const s = field(p, 'stage'), hp = field(p, 'hp'), energy = IS.energy(s, hp), special = /^Energy - Special/.test(s), wholePart = /^(Legend|V-UNION)/.test(s)
  if (k.is && !IS[k.is](s, hp)) return false
  if (k.resists && !field(p, 'resistance').startsWith(TYPES[k.resists])) return false
  if (k.type && (energy ? special || !new RegExp(`\\b${TYPES[k.type]}\\b.*\\bEnergy`).test(p.name) : !field(p, 'type').split('/').includes(TYPES[k.type]))) return false
  if (k.basic && special || k.special && !special || k.stage && !STAGES[k.stage].test(s) || k.maxHp !== undefined && (wholePart || !(Number(hp) <= k.maxHp))) return false
  if (k.trait && !hasTrait(k.trait, s) || k.able !== undefined && k.able !== /(^|\| )Ability: /.test(field(p, 'text')) || k.box !== undefined && k.box !== RULE_BOX(s, field(p, 'regmark'))) return false
  if (k.unlike && field(p, 'type').split('/').includes(TYPES[k.unlike]) || k.titled && !new RegExp(`(?<!\\w)${k.titled.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`).test(p.name.replace(/ \([^()]*\)$/, ''))) return false
  // Whether something is attached can only be said of a card in play, see `fitsNow`.
  if (k.ill || k.ills || k.marked || k.fuelMost !== undefined || k.fuelCards !== undefined || k.evolvedFrom && !new RegExp(`- ${k.evolvedFrom.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(s) || k.evolvedFromLike && !s.includes(k.evolvedFromLike) || k.labels && !k.labels.some(w => new RegExp(`(^|\\| )${w}: `).test(field(p, 'text'))) || k.skill && !new RegExp(`(?:^|\\| )[^:|]+: ${k.skill.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[.|])`, 'i').test(field(p, 'text'))) return false
  if (k.fed || k.fuel || k.damaged || k.whole || k.but?.some(q => fits(q, p))) return false
  if (k.named && !sameName(p.name, k.named)) return false
  if (k.forms && !formOf(p.name, k.forms)) return false
  if (k.knows && !new RegExp(`(^|\\| )(\\[.\\])+ ?${k.knows.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} ?:`).test(field(p, 'text'))) return false
  if (k.any && !k.any.some(q => fits(q, p)) || k.owned !== undefined && k.owned !== /\w's /.test(p.name) || k.charged) return false
  if (k.whose && !p.name.startsWith(`${k.whose} `)) return false
  if (k.fare !== undefined) { if (wholePart) return false; const n = Number(field(p, 'retreat cost')) || 0; if (k.fareUp ? n < k.fare : n !== k.fare) return false }
  if (k.left !== undefined || k.tooled !== undefined || k.attachSide !== undefined) return false
  return !k.tag || (k.tag === 'V' ? /\(V\)|^(VMAX|VSTAR|V-UNION)/ : new RegExp(`\\(${k.tag}\\)|^${k.tag}\\b`)).test(s)
}
/** Where a card lies, among the places where a text can give traits to cards. */
function spotOf(c: GameCard, t: PlayTable): 'deck' | 'hand' | 'discard' | 'play' | null {
  if (t.seats().includes(c.holder)) for (const z of ['deck', 'hand', 'discard'] as const) if (t.pile(c.holder, z).some(q => q.id === c.id)) return z
  return t.all().some(q => q.id === c.id) ? 'play' : null
}
const written = new WeakMap<object, { n: number; rules: Map<string, boolean> }>()
/** Whether any card of this game has a text with this rule, wherever the card is. Without one there is nothing to look for in play. */
function inGame(t: PlayTable, rule: Lasting['rule']): boolean {
  const prints = t.prints(); let known = written.get(prints); if (known?.n !== prints.length) written.set(prints, known = { n: prints.length, rules: new Map() })
  let has = known.rules.get(rule); if (has === undefined) known.rules.set(rule, has = prints.some(p => JSON.stringify(textOf(p).lines).includes(`"rule":"${rule}"`)))
  return has
}
/** Traits that texts give cards of that player in the place where this card lies. */
function zoneTraits(c: GameCard, t: PlayTable): string[] {
  if (!inGame(t, 'traits in zones')) return []
  const out: string[] = [], here = spotOf(c, t); if (!here) return out
  for (const from of t.all()) {
    if (from.under || from.holder === undefined) continue
    for (const l of always(from, t)) {
      const f = l.effect, seat = t.seats().includes(from.holder) ? from.holder : from.owner
      if (f.rule !== 'traits in zones' || !f.places.includes(here) || f.who !== 'both' && (f.who === 'you') !== (c.holder === seat)) continue
      if (l.ability && hushed(from, l.label, l.name, false, t) || l.weak?.some(w => t.has(t.host(from), w))) continue
      if (f.of && !f.of.some(k => fits(k, t.print(c))) || l.needs && !holdsTrue({ ...blankOf(from), seat, by: from.id }, l.needs, t)) continue
      out.push(...f.traits)
    }
  }
  return [...new Set(out)]
}
/** A print of a card with the traits that texts give it in its place. */
function withTraits(p: ReturnType<PlayTable['print']>, c: GameCard, t: PlayTable): ReturnType<PlayTable['print']> {
  const got = field(p, 'stage'), traits = zoneTraits(c, t).filter(x => !got.includes(`(${x})`) && !`${got} `.startsWith(`${x} `) && !got.includes(` - ${x}`))
  if (!traits.length) return p
  return { ...p, fields: { ...Object.fromEntries(Object.entries(p.fields).filter(([k]) => k.toLowerCase() !== 'stage')), Stage: `${got}${traits.map(x => ` (${x})`).join('')}` } }
}
/** The same as `fits`, for a card wherever it is, with traits that texts give it there. */
const fitsCard = (k: Partial<Kind>, c: GameCard, t: PlayTable): boolean => fits(k, withTraits(t.print(c), c, t))
const milledCard = (k: Partial<Kind>, c: GameCard, t: PlayTable): boolean => fitsCard(k, c, t) && !(k.is === 'pokemon' && /^Legend/.test(field(t.print(c), 'stage')))

// ---- What can be carried out.
interface Scene { /** Inside of what another or every player does. */ by?: true; /** And that is only the opponent. */ foe?: true; /** The hand of the opponent has been shown. */ shown?: true; /** It is an attack, so there is a card that does it and one that it is aimed at. */ attack?: true; /** It is an ability, so there is a card that has it. */ ability?: true; /** It follows from damage of an attack. */ hurt?: true; /** It is a card that is attached, so it can be discarded by itself. */ tied?: true }
const known = (k: Partial<Kind>): boolean => !k.evolvesFrom && !k.same && !k.fuel && !k.but?.some(q => !known(q) || q.fed || q.ill || q.ills || q.fuelCards !== undefined), picks = (l: Pick[]) => l.every(p => p.of.every(k => known(k) && !k.fed && !k.ill && !k.ills && k.fuelMost === undefined && k.fuelCards === undefined))
/** Whether a Pokémon does it. */
const live = (s: Scene) => !!s.attack || !!s.ability
/** Cards of whoever does it: nobody can be asked about cards they do not hold. */
const own = (w: Who, s: Scene) => w === (s.by ? 'them' : 'you')
/** Whose cards or piles the one who acts may reach. */
const reach = (w: Who, s: Scene) => own(w, s) || !s.by && w === 'opponent'
const mon = (m: Mon, s: Scene = {}): boolean => !('side' in m && m.akin && m.akin !== 'attacker' && !s.attack) && ('side' in m ? (m.side === 'you' || m.side === 'opponent' || !s.by && m.side === 'both') && known(m) && !m.other && !m.spread && (!(m.not || m.self) || live(s)) : m.who === 'that' || m.who === 'evolved' || m.who === 'got' || m.who === 'one' || m.who === 'moved' && !s.by || m.who === 'benched' || (m.who === 'attacking' ? !!s.hurt : m.who === 'attached' ? !!s.ability : m.who === 'this' ? live(s) : m.who === 'defending' && live(s)))
/** What is true for "your Pokémon" is also true for those that come later, so it is not put on each of them. */
const stands = (e: Lasting) => !('marker' in e && e.marker) && (e.rule === 'no stadiums' || e.rule === 'choose coin' || e.rule === 'no tools' && !('on' in e) || e.rule === 'plays need heads' || e.rule === 'plays are discarded' || e.rule === 'plays flip' || e.rule === 'passes on switch' || e.rule === 'treat as tails' || e.rule === 'when benched' || e.rule === 'prizes face up' || e.rule === 'cannot play' || e.rule === 'play limit' || e.rule === 'cannot evolve' || e.rule === 'cannot attach' || e.rule === 'bench limit' || e.rule === 'no card effects' && !('on' in e) || e.rule === 'no switch' && 'on' in e && 'side' in e.on || 'on' in e && 'side' in e.on && (e.rule === 'prizes' || e.rule === 'lost' || e.rule === 'no abilities' || e.rule === 'weakness is' || !!e.on.sick || e.on.side === 'you' && e.on.at !== 'active' && typeof e.on.pick !== 'number') && !(e.rule === 'prizes' && e.pinned) || wide(e))
/** So is what is said about all of theirs: whoever comes later cannot do it either. */
const wide = (e: Lasting) => 'on' in e && 'side' in e.on && e.on.side !== 'you' && e.on.pick === undefined && (['not fed', 'not evolved', 'no abilities'].includes(e.rule) || e.rule === 'no attack')
/** Your own Pokémon, among which something is shared out. */
const shares = (m: Mon, s: Scene) => { if (!('side' in m) || !m.spread) return false; const { other: _, spread: _s, ...rest } = m; return (m.side === 'you' || m.side === 'opponent') && mon(rest, s) }
/** Another one than where it comes from. */
const onto = (m: Mon, s: Scene) => { if (!('side' in m)) return single(m, s); const { other: _, ...rest } = m; return (m.pick === 1 || m.at === 'active' && m.side !== 'both') && mon(rest, s) }
/** One that is known without asking. */
const single = (m: Mon, s: Scene) => mon(m, s) && (!('side' in m) || m.at === 'active' && m.side !== 'both')
const amount = (n: Amount, s: Scene) => typeof n === 'number' || counts(n.per, s)
function counts(c: Count, s: Scene): boolean {
  if (c.count === 'put') return !c.on || mon(c.on, s)
  if (c.count === 'turned') return true; if (c.count === 'milled hp') return !s.by
  if (c.count === 'took') return !!s.hurt
  if (c.count === 'heads' || c.count === 'prizes left') return true; if (s.by) return false
  if (c.count === 'tails' || c.count === 'spent') return true; if (c.count === 'damage done') return !!s.attack
  if (c.count === 'least') return c.of.every(q => typeof q === 'number' || counts(q, s)); if (c.count === 'beyond') return counts(c.of, s) && counts(c.than, s)
  if (c.count === 'attached') return mon(c.on, s) && c.of.every(k => known(k) && (k.is === 'energy' || k.is === 'tool' || k.is === 'card' && k.trait === 'Technical Machine')); if (c.count === 'energy of' || c.count === 'energy types' || c.count === 'half hp') return mon(c.on, s)
  if (c.count === 'displayed') return !c.of || known(c.of); if (c.count === 'sorts') return true; if (c.count === 'one of') return c.of.every(known); if (c.count === 'looked' || c.count === 'lost' || c.count === 'cards' && c.zone.zone === 'lost') return known(c.of)
  if (c.count === 'in play') return c.of.every(known)
  switch (c.count) {
    case 'energy': return mon(c.on, s) && (!c.extra || (!!s.attack || !!s.ability) && 'who' in c.on && c.on.who === 'this')
    case 'counters': case 'retreat': case 'hp over': case 'conditions': case 'types': case 'tools': case 'markers': return mon(c.on, s)
    case 'pokemon': return mon(c.which, s)
    // What is in the hand of somebody else is a secret, but not how much.
    case 'cards': return pile(c.zone) && known(c.of) && (c.zone.zone === 'deck' ? c.zone.who === 'you' && c.of.is === 'card' && Object.keys(c.of).length === 1 : c.zone.who === 'you' || c.zone.who === 'opponent' && (c.zone.zone === 'discard' || c.of.is === 'card' || !!s.shown))
    case 'excess': return !!s.attack
    case 'prizes': return true
    case 'taken': return live(s); case 'discarded': return !c.of || known(c.of); case 'found': return known(c.of)
  }
}
/** What can be asked about cards that are not in play, and about Prize cards. */
const aside = (t: Test, s: Scene) => 'prizesTogether' in t || !s.by && ('milled' in t && t.milled.every(known) || 'turned' in t && t.turned.every(known) || 'prizesUp' in t || 'found' in t && t.found.every(known) || 'lostCards' in t && known(t.of))
const tests = (t: Test, s: Scene): boolean => 'groundThis' in t ? true : 'sameNames' in t ? !s.by && known(t.sameNames) && t.zone.zone === 'discard' && t.zone.who === 'you' : 'held' in t ? !s.by && t.held.every(known) : 'inPlayCards' in t ? !s.by && t.of.every(known) : 'sameType' in t ? !s.by && mon(t.on, s) && mon(t.sameType, s) && known(t.of) : aside(t, s) ? true : 'came' in t ? !s.by : 'lastAttack' in t || 'retreated' in t ? !s.by && mon(t.on, s) : 'guessed' in t || 'picked' in t ? !s.by : 'discardedByAttack' in t ? !s.by && mon(t.on, s) && t.discardedByAttack.every(known) : 'burnt' in t || 'gained' in t ? !s.by : 'shared' in t ? !s.by && t.shared.every(m => mon(m, s)) : 'sharedName' in t ? !s.by && t.sharedName.every(m => mon(m, s)) : 'printedAs' in t ? !s.by && mon(t.on, s) && known(t.printedAs) : 'colours' in t ? !s.by && mon(t.on, s) : 'freePlaces' in t ? !s.by : 'onBench' in t ? !s.by : 'under' in t || 'skilled' in t || 'fresh' in t ? !s.by && mon(t.on, s) : 'fuelled' in t ? !s.by && mon(t.on, s) && known(t.fuelled) && !t.fuelled.fed : 'before' in t ? !s.by : 'everyone' in t ? !s.by && (!t.of || known(t.of)) : 'crowd' in t ? !s.by : 'stuckLike' in t ? !s.by && mon(t.on, s) : 'inPlay' in t && t.of?.same ? live(s) && !s.by : 'groundLike' in t || 'foesGround' in t ? !s.by : 'recent' in t ? !s.by && (t.recent === 'this' ? live(s) : known(t.recent)) : 'life' in t ? !s.by && mon(t.on, s) && single(t.than, s) : 'grew' in t || 'resists' in t || 'fare' in t || 'allProvide' in t ? !s.by && mon(t.on, s) : 'threw' in t ? !s.by && t.threw.every(known) : 'gone' in t || 'paid' in t || 'spent' in t ? !s.by : 'field' in t ? !s.by && known(t.field) : 'compare' in t ? !s.by && t.compare.every(c => counts(c, s)) : 'weak' in t || 'carries' in t || 'attached' in t ? !s.by && mon(t.on, s) && (!('carries' in t) || known(t.carries)) && (!('attached' in t) || known(t.attached)) : 'sameCard' in t ? !s.by : 'not' in t ? tests(t.not, s) : 'both' in t ? t.both.every(q => tests(q, s)) : 'coins' in t || 'heads' in t || 'deck' in t && !s.by || 'struck' in t && !!s.attack || 'did' in t || 'stadium' in t || 'early' in t || !s.by && ('lost' in t && (!t.of || known(t.of)) || 'cards' in t && (t.zone.zone === 'discard' && (t.zone.who === 'you' || t.zone.who === 'opponent') || t.zone.who === 'you' && t.zone.zone === 'hand' || t.zone.who === 'opponent' && t.zone.zone === 'hand' && !!s.shown || t.zone.zone === 'deck' && t.of.is === 'card') && known(t.of) || 'ground' in t || 'beaten' in t && !!s.attack || 'prizes' in t || 'hands' in t || 'hand' in t || 'have' in t || 'inPlay' in t && (!t.of || known(t.of)) || 'all' in t && known(t.all) || 'benched' in t || 'energyInPlay' in t || 'played' in t && (typeof t.played === 'number' || known(t.played) || !!t.played.same)) || !!s.ability && 'used' in t || !s.by && (('on' in t && mon(t.on, s) && (!('is' in t) || t.is.every(known)) && ('at' in t || 'has' in t || 'is' in t || 'hp' in t || 'units' in t || 'without' in t || 'was' in t || 'counters' in t || 'fuel' in t || 'stuck' in t || 'others' in t && !!s.ability)) || 'extraEnergy' in t && !!s.attack)
const LASTS: Lasting['rule'][] = ['traits', 'bench counts', 'no healing', 'no retreat', 'no attack', 'no switch', 'no weakness', 'no conditions', 'attacks need heads', 'takes less', 'deals less', 'deals more', 'prevent', 'prevent on heads', 'prizes', 'strikes back', 'retreat changes', 'alternate cost', 'cost changes', 'ignores effects', 'free retreat', 'hurts later', 'types', 'energy is', 'retreat trigger', 'retreat needs heads', 'play limit']
LASTS.push('base is', 'attacks need all heads', 'may run away', 'not fed', 'not evolved', 'bites when fed', 'halved', 'pays back', 'takes along', 'falls when hit', 'befalls', 'survives', 'lost', 'hp like', 'hp becomes', 'no abilities', 'weakness is', 'resistance is', 'no card effects', 'costs nothing', 'evolves from hand', 'evolves at once', 'free attach', 'reacts', 'when benched', 'doubled')
LASTS.push('strip later')
LASTS.push('bench later')
LASTS.push('grudge')
LASTS.push('becomes', 'face down')
const lasts = (e: Lasting, s: Scene) => e.rule === 'no card effects' ? e.of.every(known) && (!('on' in e) || mon(e.on, s)) : e.rule === 'no stadiums' || e.rule === 'no tools' && !('on' in e) ? true : e.rule === 'prizes face up' ? true : e.rule === 'plays need heads' || e.rule === 'plays are discarded' || e.rule === 'plays flip' || e.rule === 'passes on switch' ? (e.rule === 'passes on switch' ? e.which.length > 0 : e.of.every(known)) : e.rule === 'attack start' ? e.steps.length > 0 : e.rule === 'power cancel' ? true : e.rule === 'choose coin' ? true : e.rule === 'becomes' ? 'on' in e && mon(e.on, s) && (!e.attached || e.attached.every(known)) && (!e.like || mon(e.like, s)) && (!e.drop || e.drop.every(known)) && (!e.snapshot || typeof e.snapshot.name === 'string') : e.rule === 'treat as heads' ? 'on' in e && mon(e.on, s) : e.rule === 'borrows' ? 'on' in e && mon(e.on, s) && e.from.every(m => mon(m, s)) && (!e.pile || e.pile.every(known)) : e.rule === 'reacts' ? 'on' in e && mon(e.on, s) && e.steps.every(q => can([q], { ability: true, hurt: true })) : 'from' in e && e.rule === 'falls when hit' && !e.from?.every(known) || e.rule === 'no counters' && e.from && !e.from.every(known) ? false : e.rule === 'treat as tails' ? e.who === 'opponent' || e.who === 'you' || e.who === 'both' : e.rule === 'cannot play' ? (e.who === 'opponent' || e.who === 'you' || e.who === 'both') && e.of.every(known) : e.rule === 'play limit' ? e.of.every(known) && e.n > 0 : e.rule === 'cannot evolve' || e.rule === 'cannot attach' ? (e.who === 'opponent' || e.who === 'both') && !('here' in e && e.here) && (e.rule === 'cannot evolve' || e.of.every(known)) : e.rule === 'free attach' ? mon(e.on, s) && e.of.every(known) && e.n > 0 : e.rule === 'turn goes on' ? mon(e.on, s) : LASTS.includes(e.rule) && 'on' in e && mon(e.on, s) && !(e.rule === 'deals more' && e.to && !mon(e.to, s)) && !(e.rule === 'prevent' && e.from && !e.from.every(known)) && (!('n' in e) || e.n === 'none' || amount(e.n, s))
LASTS.push('retreat costs', 'adds damage', 'afflicts', 'gx again', 'no abilities', 'keeps conditions', 'condition coins', 'condition recovery', 'treat as heads', 'coins instead', 'turn goes on', 'mirrors conditions', 'heal later', 'attack start')
/** Steps of Trainers, and more that can be done with the others. */
function more(q: Step, s: Scene): boolean {
  switch (q.do) {
    case 'heal up to': return !s.by && (!q.by || q.by === 'opponent') && mon(q.on, s) && ('who' in q.on || q.on.pick === 1 || q.on.at === 'active' && q.on.side !== 'both')
    case 'back to basics': return !s.by && mon(q.on, s) && ('who' in q.on || q.on.pick === 1 && q.on.side === 'you')
    case 'cure these': return mon(q.on, s) && !('side' in q.on && typeof q.on.pick === 'number' && q.on.pick !== 1)
    case 'clear field': return !s.by && q.take.of.every(k => known(k) && (k.is === 'tool' || k.is === 'energy' || k.is === 'stadium' || k.is === 'card' && k.trait === 'Technical Machine')) && (q.whose === 'opponent' || q.whose === 'both' || q.whose === 'you' && !!q.own)
    case 'plant': return !s.by && picks(q.take) && q.take.length === 1
    case 'use card': return !s.by && known(q.of)
    case 'discard down': return true; case 'raise': return !s.by
    case 'pick up': return !s.by && (Array.isArray(q.take) ? !!q.from && q.to.zone === 'bottom' && q.to.who === 'opponent' && sideOf(q.from) === 'opponent' && source(q.from, q.take, s) && q.take.length === 1 && q.take[0].of.every(known) : 'who' in q.take && q.take.who === 'that' && q.to.zone === 'discard' && q.to.who === 'you')
    default: return false
  }
}
/** After this everybody has seen the hand of the opponent. */
const bares = (q: Step, foe = false): boolean => q.do === 'reveal' ? q.hand === (foe ? 'them' : 'opponent') : q.do === 'by' && q.who === 'opponent' && q.steps.some(l => bares(l, true))
export function can(steps: Step[], scene: Scene = {}): boolean {
  return steps.every((q, i) => {
    const s: Scene = scene.shown || !steps.slice(0, i).some(l => bares(l, scene.foe)) ? scene : { ...scene, shown: true }
    // In the Lost Zone it is like in the hand, only that it stays there.
    if (q.do === 'pick up' && q.to.zone === 'lost') return can([{ ...q, to: { ...q.to, zone: 'hand' } }], s)
    if (q.do === 'look' && q.open) return q.of === 'you' || q.of === 'opponent' && !s.by
    if (more(q, s)) return true
    switch (q.do) {
      case 'as many as': return amount(q.n, s) && can(q.steps, s)
      case 'use effect': case 'copy from pile': return !s.by && known(q.of) && (!!s.attack && (q.do !== 'copy from pile' || q.top === undefined || q.from.zone === 'deck') || q.do === 'use effect' && !q.milled && q.from.zone === 'discard')
      case 'trim hand': return !s.by && q.who === 'opponent'
      case 'point out': case 'show cards': return !s.by && picks(q.take); case 'shuffle shown': case 'win': case 'look at prize': return !s.by; case 'take prize': return true
      case 'add prize': {
        if (!reach(q.from.who, s)) return false
        if (q.from.zone === 'deck') return q.n === undefined || amount(q.n, s)
        if (q.from.zone !== 'hand' && q.from.zone !== 'discard') return false
        if (!q.take || q.take.length !== 1 || !picks(q.take)) return false
        return q.from.zone !== 'hand' || own(q.from.who, s) || !!q.seen && !s.by
      }
      case 'discard prize': return !s.by && (q.attach ? known(q.attach) && !!q.to && mon(q.to, s) : !q.to)
      case 'take prizes': return reach(q.who, s) && (!q.of || q.of.every(known))
      case 'return prizes': case 'shuffle prizes': return reach(q.who, s)
      case 'bench milled': return !s.by && q.of.every(known)
      case 'attach milled': return !s.by && q.of.every(known) && places(q.to, s) && !('side' in q.to && q.to.spread)
      case 'lose': return !s.by && picks(q.take) && (q.from.zone === 'discard' || q.from.zone === 'hand' && (q.from.who === 'you' || !!q.random || !!q.seen)); case 'lose top': return !s.by
      case 'draw below': return true;
      case 'end turn': return !s.by || !!s.foe
      case 'end after draw': case 'another turn': case 'skip draw': return !s.by
      case 'become tool': return !!s.ability && !s.by && 'side' in q.to && q.to.side === 'you' && q.to.pick === 1 && mon({ ...q.to, tooled: undefined }, s)
      case 'clear markers': return !s.by && mon(q.on, s)
      case 'markers': return !s.by && amount(q.n, s) && (mon(q.on, s) || spread(q.on))
      case 'combine': return !s.by && !!s.ability
      case 'fall to hand': return (!!s.tied || !!s.ability) && !!s.hurt && !s.by
      case 'rescue': return !!s.ability && !!s.hurt && !s.by && mon(q.on, s)
      case 'sweep': return q.of.every(known)
      case 'so many': return amount(q.n, s) && ['take', 'plant'].includes(q.of.do) && can([q.of], s)
      case 'pick out': case 'stand in': return !s.by && picks(q.take) && (q.do === 'pick out' || mon(q.on, s))
      case 'glance': case 'they pick': return !s.by; case 'sort top': return !s.by && q.of.every(known); case 'place picked': return !s.by && (q.to === 'discard' || places(q.to, s)); case 'cross energy': return !s.by && 'side' in q.on && q.on.side !== 'both' && mon(q.on, s)
      case 'show hand card': case 'swap prize': return !s.by && (q.do !== 'show hand card' || !q.discardIf || known(q.discardIf)) && (q.who === 'you' || q.who === 'opponent')
      case 'guess hand': return !s.by && (!q.of || known(q.of)) && (q.what !== 'named' || (q.named?.length ?? 0) >= 2)
      case 'guess prize': return !s.by && (q.who === 'you' || q.who === 'opponent') && q.of.every(known)
      case 'hide coin': return !s.by
    case 'recall discarded': return !s.by && mon(q.on, s) && q.of.every(known)
      case 'keep': case 'put back': case 'they choose': case 'step up': case 'remember': return !s.by
      case 'look below': return true
      case 'dig': return q.of.every(known)
      case 'draw some': return amount(q.n, s)
      case 'trade hand sizes': return !s.by
      case 'sift': return !s.by && picks(q.take)
      case 'shared': return !s.by && q.n >= 2 && q.to === 'hand'
      case 'thin bench': return !!s.by
      case 'come back': return !s.by && !s.attack && !s.ability
      case 'at turn end': return !s.by && can(q.steps)
      case 'play no more': return !s.by && q.of.every(known)
      case 'mill bottom': case 'leave on top': case 'step down': return true
      case 'clear effects': return !s.by && (!q.on || mon(q.on, s))
      case 'swap energy': return !s.by && sideOf(q.on) === 'you' && known(q.of) && known(q.for) && (single(q.on, s) || 'side' in q.on && q.on.pick === 1 && mon(q.on, s))
      case 'turn prize': return s.by ? q.who === 'them' : q.who === 'you' || q.who === 'opponent' || q.who === 'both'
      case 'top to bottom': case 'trade prize': return !s.by && (q.who === 'you' || q.who === 'opponent')
      case 'sink': return !s.by && live(s) && !s.tied
      case 'keep benched': return !s.by || q.shuffleRest === 'opponent'
      case 'use supporter': return !s.by && live(s)
      case 'play active': return !s.by && typeof q.named === 'string' && q.named.length > 0
      case 'copy types': return !s.by && live(s) && !s.tied && (q.thrown ? !!s.ability : !!q.of && mon(q.of, s) && ('who' in q.of || q.of.at === 'active' || q.of.pick === 1))
      case 'become energy': return !!s.ability && !s.by && mon(q.to, s) && 'side' in q.to && q.to.side === 'you' && q.to.pick === 1 && q.units.length > 0 && q.units.every(u => u === '*' || !!TYPES[u])
      case 'turn down': return !s.by && mon(q.on, s) && q.take.length === 1 && q.take[0].of.every(k => known(k) && k.is === 'energy') && q.units.length > 0 && q.units.every(u => u === '*' || !!TYPES[u])
      case 'energy type': return !s.by && live(s) && !!s.ability && picks([q.take]) && mon(q.from, s)
      case 'each': { if (s.by || !mon(q.on, s) || !q.steps.length) return false; const side = 'side' in q.on && (q.on.side === 'you' || q.on.side === 'opponent') ? q.on.side : undefined; return can(side ? put(q.steps, 'that', { who: 'one', id: '~', sideOf: side }) : q.steps, s) }
      case 'draw up to': return amount(q.n, s) && (!q.or || amount(q.or.n, s) && tests(q.or.if, s))
      case 'alternate tails': return !s.by
      case 'flip': return typeof q.coins === 'string' || amount(q.coins, s)
      case 'reroll': return true
      case 'heal amount': return !s.by && amount(q.n, s) && mon(q.on, s)
      case 'counters up to': return !s.by && single(q.on, s)
      case 'discard pokemon': return !s.by && 'side' in q.on && (q.on.side === 'you' && q.on.at === 'bench' || q.on.side === 'opponent' && q.on.at === 'active') && mon(q.on, s)
      case 'volley': return !!s.attack && !s.by && amount(q.times, s) && mon(q.on, s)
      case 'scatter counters': return !s.by && mon(q.from, s) && onto(q.to, s)
      case 'trade counters': return !s.by && q.of.every(m => single(m, s))
      case 'rest': case 'discard stadium': return true
      case 'shed': return !!s.tied
      case 'skip stage': return !s.by
      case 'no more gx': return !s.by; case 'spend attack': return !!s.attack && !s.by
      case 'exchange': return !s.by && (!!s.ability || !!s.attack)
      case 'draw': return amount(q.n, s) && (!q.or || amount(q.or.n, s) && tests(q.or.if, s))
      // Whoever plays a card does what it says, unless they were asked whether they want to.
      case 'if': return ('used' in q.test && !s.by && !live(s) && !s.hurt && !steps.slice(0, i).some(l => l.do === 'may') || tests(q.test, s)) && can(q.steps, s) && (!q.else || can(q.else, s))
      case 'may': return (!q.by || !s.by) && can(q.steps, s) && (!q.otherwise || can(q.otherwise, s))
      case 'by': return !s.by && can(q.steps, { ...s, by: true, ...(q.who === 'opponent' ? { foe: true as const } : {}) })
      case 'repeat': return amount(q.n, s) && can(q.steps, s)
      case 'choose': return (!q.by || !s.by && q.by === 'opponent') && (q.of.length <= (q.n === 1 ? 5 : 3) || q.n === 1 && !q.orMore && !!q.names && q.of.length <= 10) && q.of.every(l => can(l, s)) && (!q.open || q.open.every(c => tests(c, s)))
      case 'face up': return q.who === 'you' || q.who === 'opponent' || q.who === 'both'
      case 'shuffle': case 'mill': case 'discard hand': return (own(q.who, s) || !s.by && q.who === 'opponent') && (q.do !== 'mill' || amount(q.n, s))
      case 'reveal': return own(q.hand, s) || !s.by && q.hand === 'opponent'
      // What is on top of another deck is only looked at.
      case 'look': return amount(q.top, s) && (own(q.of, s) || !s.by && q.of === 'opponent' && !JSON.stringify(steps.slice(i)).includes('"looked"'))
      case 'arrange': return !s.by && (q.of === 'you' || q.of === 'opponent') && amount(q.top, s)
      case 'shuffle in': return own(q.from.who, s) && (q.take ? q.from.zone !== 'deck' && pile(q.from) && picks(q.take) : q.from.zone === 'hand')
      case 'discard': return q.from.zone === 'hand' && (!!q.seen && !s.by && q.from.who === 'opponent' || own(q.from.who, s) || !s.by && !!q.random && q.from.who === 'opponent') && picks(q.take)
      case 'set aside': return q.from.zone === 'hand' && (own(q.from.who, s) || !s.by && q.from.who === 'opponent' && (!!q.random || q.take.every(p => p.n === 'all'))) && picks(q.take)
      case 'take': if (theirPile(q) || theirTop(q)) return !s.by && q.take.length === 1 && q.take[0].of.every(k => known(k) && k.is === 'energy'); return (q.from === 'looked' || pile(q.from) && own(q.from.who, s)) && q.take.every(p => p.of.every(k => k.same || k.evolvesFrom ? live(s) && !s.by && known({ ...k, same: undefined, evolvesFrom: undefined }) : known(k))) && ('zone' in q.to ? own(q.to.who, s) && (['hand', 'top', 'bottom', 'bench', 'discard', 'lost', 'deck'].includes(q.to.zone) || q.to.zone === 'stadium' && !s.by && q.take.length === 1 && q.take[0].n === 1 && q.take[0].of.every(k => k.is === 'stadium')) : places(q.to, s) && q.take.every(p => p.of.every(k => q.attach ? known(k) : k.is === 'energy' || k.is === 'tool' && ('side' in q.to && q.to.tooled === false || live(s) && p.n === 1 && 'who' in q.to && (q.to.who === 'this' || q.to.who === 'that' || q.to.who === 'one')))))
      case 'heal': return (q.n !== 'damage done' || !!s.attack) && (q.n !== 'damage dealt' || !!s.attack) && mon(q.on, s)
      case 'cure': return mon(q.on, s) && (!q.one || single(q.on, s))
      case 'stack': return !s.by && picks(q.take)
      case 'trade top': return !s.by
      case 'devolve': return !s.by && mon(q.on, s)
      case 'come': return !s.by && !!s.ability
      case 'condition': return (mon(q.on, s) || !s.by && 'who' in q.on && q.on.who === 'defending') && ('who' in q.on || q.on.at === 'active')
      case 'switch': return !s.by && (!q.of || known(q.of)) && (!q.out || known(q.out)) && (!q.what || live(s)) && (q.who === 'you' || q.who === 'opponent') && (q.by === 'you' || q.by === 'opponent')
      case 'start again': return !!s.attack && !s.by
      case 'base': case 'more': case 'less': return !!s.attack && (!s.by && amount(q.n, s) || !!s.foe && !!s.shown && typeof q.n === 'object' && q.n.per.count === 'found' && known(q.n.per.of))
      case 'redirect': return !s.by && (!!s.attack || !!s.ability) && mon(q.to, s) && (!q.from || mon(q.from, s))
      case 'reduce': return !s.by && (q.n === undefined || amount(q.n, s)) && (!!s.attack || !!s.ability || !!s.hurt)
      case 'protect': return !s.by
      case 'nothing': return !s.by; case 'cancel play': return true; case 'prevent power': return !s.by
      case 'ignore': return (!!s.attack || !!s.ability) && !s.by
      case 'damage': return (!!s.attack || !!s.ability && !q.instead) && !s.by && amount(q.n, s) && mon(q.to, s)
      case 'counters': return !s.by && amount(q.n, s) && (mon(q.on, s) || spread(q.on)) && (!q.spill || single(q.on, s) && spread(q.spill))
      // They choose the card, but it is still known whose it is.
      case 'strip': if (!s.by && !q.cost && 'who' in q.from && q.from.who === 'defending' && q.take.length === 1 && q.take[0].of.every(k => known(k) && k.is === 'energy')) return true; if (!s.by && !q.cost && 'side' in q.from && q.from.side === 'both' && q.from.at === 'active' && q.take.length === 1 && q.take[0].n === 'all') return mon(q.from, s) && q.take[0].of.every(k => known(k) && (k.is === 'energy' || k.is === 'card')); return s.by ? !q.cost && 'who' in q.from && (q.from.who === 'defending' && live(s) || q.from.who === 'that' || q.from.who === 'one') && q.take.length === 1 && q.take[0].of.every(k => known(k) && k.is === 'energy') : (single(q.from, s) || !q.cost && (source(q.from, q.take, s) || 'side' in q.from && q.from.pick === 'all' && mon(q.from, s))) && q.take.length === 1 && q.take[0].of.every(k => known(k) && (k.is === 'energy' || k.is === 'tool' || k.is === 'pokemon' && k.stage === 'evolution' || k.is === 'card' && !q.cost && q.take[0].n === 'all' && single(q.from, s)))
      case 'move energy': return !s.by && source(q.from, q.take, s) && q.take.length === 1 && q.take[0].of.every(k => k.is === 'energy' || k.is === 'tool' || k.is === 'card' && k.trait === 'Technical Machine') && sideOf(q.to) === sideOf(q.from) && (onto(q.to, s) || shares(q.to, s))
      case 'move counters': return !s.by && (onto(q.from, s) || fromAll(q) && mon(q.from, s)) && onto(q.to, s)
      case 'knock out': return !s.by && (single(q.on, s) || 'side' in q.on && (q.on.pick === 1 || q.on.pick === 'all') && mon(q.on, s))
      case 'become stadium': return !!s.ability && !s.by && mon(q.on, s)
      case 'swap counters': return !s.by && single(q.a, s) && single(q.b, s)
      case 'strew counters': return !s.by && 'side' in q.from && mon(q.from, s) && (onto(q.to, s) || 'who' in q.to && single(q.to, s))
      case 'opponent chooses': return !!s.attack && !s.by && can(q.steps, s) && q.steps.every(l => l.do === 'damage' || l.do === 'counters')
      case 'cure only': return !s.by && mon(q.on, s)
      case 'mimic': return (!!s.attack || !!s.ability) && !s.by && (typeof q.of === 'string' || mon(q.of, s))
      case 'mirror': return !!s.attack && !s.by
      case 'copy': return (!!s.attack || !!s.ability) && !s.by && mon(q.from, s); case 'forbid': return !!s.attack && !s.by && single(q.on, s)
      case 'copy from hand': return !!s.attack && !s.by && known(q.of)
      case 'evolve': return (!q.of || known(q.of)) && mon(q.on, s) && (!('side' in q.on) ? !s.by : s.by ? q.on.side === 'opponent' && (q.on.pick === 1 || q.on.at === 'active') : q.on.side === 'you' && (q.on.pick === 1 || q.on.at === 'active'))
      case 'cover': return !s.by && mon(q.on, s) && q.take.length === 1 && picks(q.take)
      case 'pick up': if (s.by) return !!s.foe && !Array.isArray(q.take) && 'side' in q.take && q.take.side === 'opponent' && q.take.pick === 1 && q.to.who === 'opponent' && q.to.zone === 'hand' && mon(q.take, s); return (q.to.who === 'you' || q.to.who === 'opponent' && (q.from ? sideOf(q.from) : !Array.isArray(q.take) && sideOf(q.take)) === 'opponent') && (q.to.zone === 'hand' || q.to.zone === 'deck' || q.to.zone === 'top' || q.to.zone === 'bottom' || q.to.zone === 'discard' && !Array.isArray(q.take)) && (!q.with || q.with.every(known)) && (Array.isArray(q.take) ? !!q.from && (source(q.from, q.take, s) || emptied(q) && mon(q.from, s)) && q.take.length === 1 && q.take[0].of.every(known) : 'who' in q.take ? ['this', 'that', 'one', 'defending'].includes(q.take.who) && mon(q.take, s) : q.take.side === (q.to.who === 'you' ? 'you' : 'opponent') && (typeof q.take.pick === 'number' || q.take.pick === 'all' || q.take.pick === 'any' || q.take.at === 'active') && mon(q.take, s))
      case 'lasting': return !s.by && lasts(q.effect, s) && !(q.effect.rule === 'lost' && q.effect.attack && !s.attack) && (stands(q.effect) || !!s.attack || 'on' in q.effect && ('who' in q.effect.on || q.effect.on.at === 'active' || typeof q.effect.on.pick === 'number'))
      case 'as basic': return !s.by
      case 'flip over': return !s.by
      default: return false
    }
  })
}
/** What is done without a question once the turn is over. */
const quiet = (s: Step): boolean => s.do === 'draw' || s.do === 'draw up to' || s.do === 'discard hand' || s.do === 'if' && s.steps.every(quiet)
/** Whether counters come from each of them, and not from one that is chosen. */
const fromAll = (s: Step & { do: 'move counters' }) => 'side' in s.from && s.from.pick === 'all' && s.n !== 'any' && !s.upTo
const sideOf = (m: Mon): Who => ('side' in m ? m.side : 'who' in m && m.who === 'one' && m.sideOf ? m.sideOf : 'who' in m && m.who === 'defending' ? 'opponent' : 'you')
/** Where attached cards are taken from: one Pokémon, several, or one that is chosen with the card itself. */
const source = (m: Mon, take: Pick[], s: Scene) => single(m, s) || 'side' in m && m.side !== 'both' && mon(m, s) && (m.pick === 'all' || m.pick === 1 && take[0].n === 1)
const spread = (m: Mon) => 'side' in m && !!m.spread && (m.side === 'you' || m.side === 'opponent' || m.side === 'both') && known(m) && !m.other
/** Where cards can be attached: one Pokémon for all of them, or one after the other in any way. */
const places = (m: Mon, s: Scene) => ('side' in m ? m.side === 'you' && (mon(m, s) && (m.pick === 1 || m.at === 'active') || !s.by && spread(m)) || !!s.by && !!s.foe && m.side === 'opponent' && spread(m) : single(m, s))
/** Energy from the discard pile of the opponent goes to their Pokémon. */
const theirPile = (s: Step) => s.do === 'take' && s.from !== 'looked' && s.from.zone === 'discard' && s.from.who === 'opponent' && !('zone' in s.to) && sideOf(s.to) === 'opponent'
/** From the discard pile of the opponent to the top of their deck. */
const theirTop = (s: Step) => s.do === 'take' && s.from !== 'looked' && s.from.zone === 'discard' && s.from.who === 'opponent' && 'zone' in s.to && s.to.zone === 'top' && s.to.who === 'opponent'
/** All of some cards on one Pokémon, which is chosen first. */
const emptied = (s: Step & { do: 'pick up' }) => Array.isArray(s.take) && s.take[0].n === 'all' && !!s.from && 'side' in s.from && s.from.side !== 'both' && s.from.pick === 1
const pile = (p: Place) => p.zone === 'deck' || p.zone === 'hand' || p.zone === 'discard'
/** The part of a Trainer that is carried out when it is played, or null if the players have to do it: something in the text is not read, or cannot be done here. */
export interface Playable { cost: Step[]; steps: Step[]; needs?: Test }
export function playable(lines: Line[]): Playable | null {
  const flat = (l: Line[]): Line[] => l.flatMap(q => (q.kind === 'several' ? flat(q.parts) : [q])), all = flat(lines), plays = all.filter(l => l.kind === 'play')
  // selfStay checks this restriction when a later effect tries to recover the card.
  const inDiscard = (l: Line) => l.kind === 'always' && !l.needs && !l.also?.length && l.effect.rule === 'cards stay' && l.effect.self && 'place' in l.effect && l.effect.place.zone === 'discard' && l.effect.place.who === 'you' && !!l.effect.to?.length && !l.effect.from && !l.effect.of
  if (!plays.length || all.some(l => l.kind !== 'play' && l.kind !== 'rule' && !(l.kind === 'ability' && l.from) && !inDiscard(l))) return null
  const cost = plays.flatMap(p => p.cost ?? []), steps = plays.flatMap(p => p.steps), needs: Test[] = plays.flatMap(p => (p.needs ? [p.needs] : []))
  const need: Test | undefined = needs.length === 1 ? needs[0] : needs.length ? { both: needs } : undefined
  return can(cost) && can(steps) && (!need || tests(need, {})) ? { cost, steps, ...(need ? { needs: need } : {}) } : null
}

// ---- Carrying it out.
const opponents = (e: { seat: number }, t: PlayTable) => t.seats().filter(s => s !== e.seat)
/** Whose Prize cards a step is about, as seen by the one who carries it out. */
const prizeSeat = (who: Who, as: number, e: { seat: number }, t: PlayTable) => (who === 'opponent' ? opponents(e, t)[0] : as)
const mentions = (v: unknown, w: string): boolean => v === w || (!!v && typeof v === 'object' && Object.values(v).some(q => mentions(q, w)))
/** Whether something is about the opponent, so that there has to be exactly one. */
const aimed = (v: unknown): boolean => !!v && typeof v === 'object' && (Object.values(v).some(aimed) || ['opponent', 'defending', 'equal', 'you are behind'].some(w => mentions(v, w)))
/** Whether a text keeps this Pokémon from evolving with a card from the hand. */
const stuckAt = (seat: number, c: GameCard, t: PlayTable, byEffect = false) => !!bars(seat, { name: '', fields: { Stage: 'Stage 1 - ', HP: '1' } }, t, c, byEffect)
/** Stage 2 cards in the hand, with the Basic Pokémon in play that each can go on now. */
function leaps(t: PlayTable, seat: number, early = false): { card: GameCard; onto: GameCard[] }[] {
  if (t.early() && !early) return []
  const stage = (c: GameCard) => field(t.print(c), 'stage'), plain = (c: GameCard) => t.print(c).name.replace(/ \([^()]*\)$/, '').trim().toLowerCase(), hosts = t.mons(seat).map(m => m.card).filter(c => (early || !t.fresh(c)) && STAGES.basic.test(stage(c)) && !stuckAt(seat, c, t))
  return t.pile(seat, 'hand').flatMap(card => { const first = STAGES.stage2.test(stage(card)) ? t.from(card).flatMap(t.before) : [], onto = mayEnter(t, seat, card) ? hosts.filter(h => first.includes(plain(h))) : []; return onto.length ? [{ card, onto }] : [] })
}
/** The names a card evolves from, and the names those evolve from, all the way down its line. */
const ancestry = (t: PlayTable, c: GameCard): string[] => { const seen = new Set<string>(), todo = [...t.from(c)]; for (let n = todo.pop(); n !== undefined; n = todo.pop()) if (!seen.has(n)) { seen.add(n); todo.push(...t.before(n)) } return [...seen] }
/** The card whose effect this is, where it is still known. */
const effectCard = (e: Effect, t: PlayTable): GameCard | undefined => t.all().find(q => q.id === e.card) ?? t.seats().flatMap(s => (['discard', 'hand', 'deck'] as const).flatMap(z => t.pile(s, z))).find(q => q.id === e.card)
/** Whether a minimum of one comes from a Trainer or an Ability rather than an attack or another triggered effect. */
function strictChoice(e: Effect, t: PlayTable): boolean {
  if (e.hit) return false
  if (e.label) return e.label === 'Ability' || e.label === STADIUM
  if (e.fromHand) return true
  const c = effectCard(e, t); if (!c) return false
  const stage = field(t.print(c), 'stage')
  return IS.trainer(stage, '') && !IS.tool(stage, '')
}
/** True only for an unspecified "any card" kind with no extra filters. */
const isAnyCard = (k: Kind) => k.is === 'card' && Object.entries(k).every(([key, value]) => key === 'is' || value === undefined)
/** Whether it is a Trainer card being carried out, and not an Ability, an attack or a Tool's trigger. */
function trainerEffect(e: Effect, t: PlayTable): boolean {
  if (e.hit || e.label) return false
  return e.fromHand === true
}
/** The cards one can choose from, and how many it takes. */
function options(e: Effect, q: Entry, p: Pick, from: Place | 'looked', t: PlayTable, limit = Infinity, owner?: number) {
  const seat = owner ?? (q.step.do === 'discard' && q.step.seen || q.as === e.seat && (theirPile(q.step as Step) || theirTop(q.step as Step)) ? opponents(e, t)[0] : q.as)
  const all = from === 'looked' ? [...t.pile(q.as, 'discard'), ...t.pile(q.as, 'deck'), ...t.lying(q.as, PRIZES)].filter(c => e.looked.includes(c.id)).reverse() : [...t.pile(seat, from.zone as 'deck')].reverse(), me = p.of.some(k => k.same || k.evolvesFrom) && t.all().find(c => c.id === e.by)
  const halved = (c: GameCard) => !p.halves || all.some(q => q.id !== c.id && other(t.print(q).name, t.print(c).name))
  const enter = (q.step.do === 'take' && 'zone' in q.step.to && q.step.to.zone === 'bench') ? (seat ?? q.as) : q.step.do === 'stand in' ? targets(e, q.step.on, t)[0]?.holder : q.step.do === 'exchange' ? targets(e, { who: 'this' }, t)[0]?.holder : undefined
  const ref = !p.like ? [] : p.like.from === 'discard' ? t.pile(e.seat, 'discard').filter(c => fitsCard({ is: 'pokemon' }, c, t)) : p.like.from === 'thrown' ? (e.thrown ?? []).flatMap(id => { const c = t.all().find(q => q.id === id) ?? t.seats().flatMap(s => (['discard', 'hand', 'deck'] as const).flatMap(z => t.pile(s, z))).find(q => q.id === id); return c ? [c] : [] }) : typeof p.like.from === 'object' ? targets(e, p.like.from, t) : p.like.from === 'fuel' ? [] : t.mons(p.like.from === 'you' ? e.seat : opponents(e, t)[0]).map(m => m.card)
  const types = (c: GameCard) => field(t.print(c), 'type').split('/').filter(Boolean)
  const [fuelled] = p.like?.from === 'fuel' ? targets(e, { who: 'this' }, t) : [], fuels = new Set(fuelled ? stuck(t, fuelled, { n: 1, of: [{ is: 'energy', basic: true }] }).flatMap(k => given(t, k).units).map(u => TYPES[u]) : [])
  const shownTypes = t.seats().flatMap(q => (['hand', 'deck', 'discard'] as const).flatMap(z => t.pile(q, z))).filter(c => e.displayed?.includes(c.id)).flatMap(c => Object.keys(TYPES).filter(k => fitsCard({ is: 'energy', type: k }, c, t)).map(k => TYPES[k]))
  const likes = (c: GameCard) => !p.like || (p.like.from === 'fuel' ? types(c).some(x => fuels.has(x)) : ref.some(r => p.like!.what === 'name' ? plain(t, r) === plain(t, c) : types(r).some(x => types(c).includes(x))))
  const dest = stayDest(q.step), ok = all.filter(c => p.of.some(k => fitsCard(k, c, t) && (!k.shownType || shownTypes.some(x => types(c).includes(x))) && (!k.same || !!me && plain(t, me) === plain(t, c)) && (!k.evolvesFrom || !!me && t.from(c).includes(plain(t, me).trim().toLowerCase())) && (!k.evolvesFromOf || targets(e, k.evolvesFromOf, t).some(m => ancestry(t, c).includes(plain(t, m).trim().toLowerCase())))) && likes(c) && halved(c) && !(p.unlikeGround && [...stadium(t), ...all.filter(g => e.thrown?.includes(g.id) && fitsCard({ is: 'stadium' }, g, t))].some(g => plain(t, g) === plain(t, c))) && !('old' in q.step && q.step.old && e.thrown?.includes(c.id)) && !(p.apart && e.apart?.includes(sortOf(t, c))) && (enter === undefined || mayEnter(t, enter, c)) && (!dest || !staysCard(e, c, dest, t)))
  const most = Math.min(ok.length, limit, typeof p.n === 'number' ? p.n : Infinity)
  // Nobody can check whether a certain kind of card is in a deck, so one may always say that there is none.
  const anyCard = p.of.some(isAnyCard), unsure = (from === 'looked' || from.zone === 'deck') && !anyCard
  // An "any card" search in a deck or discard pile still has to take a card, unless the player does nothing at all.
  const atLeast = (n = 0) => Math.min(most, Math.max(1, p.atLeast ?? n))
  return { all, ok, most, least: p.halves ? most : q.free ? 0
    : anyCard && (p.upTo || p.n === 'any') && from !== 'looked' && (from.zone === 'deck' || from.zone === 'discard') ? most ? atLeast() : 0
    : p.upTo ? strictChoice(e, t) ? unsure ? 0 : most ? atLeast() : 0 : Math.min(most, p.atLeast ?? 0)
    : p.n === 'any' ? 0 : unsure ? 0 : most, hidden: from === 'looked' || from.zone === 'deck' }
}
/** Whether it has the Energy that is asked for, and is one of these. */
const meets = (c: GameCard, { any, charged }: Partial<Kind>, t: PlayTable): boolean => (!charged || countUnits(unitsOn(t, c), charged.type) >= charged.n) && (!any || any.some(({ charged, any, ...k }) => fitsNow(k, c, t) && meets(c, { charged, any }, t)))
/** What is left of the HP of a Pokémon. */
const remains = (c: GameCard, t: PlayTable) => (capacity(c, t) || Infinity) - harm(t, c)
function targets(e: Effect, m: Mon, t: PlayTable): GameCard[] {
  if ('who' in m && m.who === 'attached') { const { who: _, ...kind } = m; if (Object.keys(kind).length) return targets(e, { who: 'this' }, t).filter(c => fitsNow(kind, c, t)) }
  if ('side' in m && (m.hpExactly !== undefined || m.hpAtLeast !== undefined || m.weakTo || m.weakToFuel)) {
    const { hpExactly, hpAtLeast, weakTo, weakToFuel, ...rest } = m, fuel = weakToFuel ? targets(e, { who: 'this' }, t).flatMap(c => unitsOn(t, c)) : [], weak = weakTo ? [weakTo] : Object.values(BASICS).filter(l => fuel.some(u => u === '*' || u.includes(l)))
    return targets(e, rest, t).filter(c => {
      if (hpExactly !== undefined && capacity(c, t) !== hpExactly || hpAtLeast !== undefined && capacity(c, t) < hpAtLeast) return false
      if (!weakTo && !weakToFuel) return true
      const effects = lasting(blankOf(c), c, t, ['no weakness', 'weakness is']).map(q => q.effect)
      return weak.some(w => !effects.some(f => f.rule === 'no weakness' && (!f.weak || f.weak === w)) && weaknessText(face(t, c), effects).includes(TYPES[w]))
    })
  }
  if ('side' in m && (m.any || m.charged)) { const { any, charged, ...rest } = m; return targets(e, rest, t).filter(c => meets(c, { any, charged }, t)) }
  if ('side' in m && (m.weakest || m.akin || m.counted !== undefined || m.tooled !== undefined || m.light || m.beside || m.fuelType)) {
    const { weakest, akin, counted, tooled, light, beside, fuelType, ...rest } = m, not = beside && targets(e, beside, t), foe = akin && t.all().find(c => c.id === (akin === 'attacker' ? e.attacker : akin === 'own' ? e.by : e.hit?.to)), kinds = (c: GameCard) => field(face(t, c), 'type').split('/').filter(Boolean)
    const fuelled = !fuelType ? [] : targets(e, { who: 'this' }, t).flatMap(q => stuck(t, q, { n: 1, of: [{ is: 'energy', ...(fuelType === 'basic' ? { basic: true as const } : {}) }] }).flatMap(k => given(t, k).units)), binds = (c: GameCard) => !fuelType || fuelled.some(u => Object.keys(TYPES).some(letter => (u === '*' || u.includes(letter)) && fitsNow({ is: 'pokemon', type: letter }, c, t)))
    const l = targets(e, rest, t).filter(c => binds(c) && !not?.some(q => q.id === c.id) && (counted === undefined || harm(t, c) === counted * 10) && (tooled === undefined || (stuck(t, c, { n: 1, of: [{ is: 'tool' }] }).length > 0) === tooled) && (!light || !fare(blankOf(c), t)) && (!akin || !!foe && (akin === 'name' || akin === 'attacker' ? plain(t, c) === plain(t, foe) : akin === 'own' ? Object.keys(TYPES).some(type => [c, foe].every(q => fitsNow({ is: 'pokemon', type }, q, t))) : kinds(c).some(k => kinds(foe).includes(k)))))
    return weakest ? l.filter(c => l.every(q => remains(c, t) <= remains(q, t))) : l
  }
  if (!('side' in m)) {
    if (m.who === 'got') return Object.keys(e.got ?? {}).flatMap(id => { const q = t.seats().flatMap(s => t.mons(s)).find(q => q.card.id === id); return q ? [q.card] : [] })
    if (m.who === 'benched' && m.all) return (e.justBenched ?? []).flatMap(id => { const q = t.mons(e.seat).find(q => q.card.id === id)?.card ?? t.faceDown().find(c => c.id === id); return q ? [q] : [] }); const id = m.who === 'one' ? m.id : m.who === 'this' || m.who === 'attached' ? e.by : m.who === 'attacking' ? e.attacker : m.who === 'defending' ? (m.other ? null : e.hit ? e.hit.to : opponents(e, t).flatMap(t.mons).find(q => q.slot === 'active')?.card.id) : m.who === 'that' ? e.that : m.who === 'evolved' ? e.evolved : m.who === 'moved' ? e.moved : m.who === 'benched' ? e.benched : null, c = t.seats().flatMap(s => t.mons(s)).find(q => q.card.id === id)?.card ?? (id ? t.faceDown().find(c => c.id === id) : undefined); return c ? [c] : []
  }
  const seats = m.side === 'you' ? [e.seat] : m.side === 'both' ? [e.seat, ...opponents(e, t)] : opponents(e, t), { side: _, at, pick: _n, spread: _s, damaged, whole, other: _o, otherChosen, apart, not, powered, except, only, upTo: _u, left, bears, of, sameOr, sick, self, justBenched, hasAttached, ...kind } = m, mine = (except || only) && t.all().find(c => c.id === e.by), source = t.all().find(c => c.id === e.by)
  return seats.flatMap(s => t.mons(s)).filter(q => (at === 'active' ? q.slot === 'active' : at === 'bench' ? q.slot !== 'active' : true) && (!damaged || q.damage > 0) && (!whole || !q.damage) && (!sick || t.has(q.card, sick)) && (!justBenched || !!e.justBenched?.includes(q.card.id)) && (!not || q.card.id !== e.by) && (!self || q.card.id === e.by) && (!otherChosen || q.card.id !== e.chosen) && (!apart || !e.aparts?.includes(q.card.id)) && !(mine && (plain(t, mine) === plain(t, q.card)) !== !!only) && (left === undefined || (capacity(q.card, t) || Infinity) - q.damage <= left) && (bears === undefined || (capacity(q.card, t) || Infinity) - q.damage > bears) && (!powered || countUnits(unitsOn(t, q.card), powered) > 0) && (!hasAttached || stuck(t, q.card, hasAttached).length > 0) && fitsNow(kind, q.card, t) && (!of || of.some(k => fitsNow(k, q.card, t))) && (!sameOr || (!!source && plain(t, source) === plain(t, q.card)) || sameOr.some(k => fitsNow(k, q.card, t)))).map(q => q.card)
}
const bits = (n: number) => n.toString(2).replace(/0/g, '').length
const subsets = (n: number, least: number, more: boolean) => Array.from({ length: 2 ** n - 1 }, (_, i) => i + 1).filter(b => { const k = [...b.toString(2)].filter(c => c === '1').length; return more ? k >= least : k === least }).sort((a, b) => a.toString(2).replace(/0/g, '').length - b.toString(2).replace(/0/g, '').length || a - b)
const PICK = 'pick', count = (least: number, most: number, what: string) => (most ? `Choose ${least === most ? least : `up to ${most}`} ${what}.` : 'There is no card that fits.')

// ---- What an attack looks at.
/** Cards that were read already: a few of them are looked at again and again. */
const cache = new Map<string, Read>(), read = new WeakMap<object, Read>()
interface Read { lines: Line[]; /** The lines as printed. */ texts: string[]; attacks: Attack[]; /** It has what is on its earlier stage as well. */ keeps: boolean; /** What always counts of it, once somebody asked. */ always?: Always[] }
/** What a card says, with the attacks and abilities of its earlier stage if it keeps them. */
const BLANK: Read = { lines: [], texts: [], attacks: [], keeps: false }, checkingTools = new Set<string>(), checkingQuiet = new Set<string>()
/** Whether a Tool card is silenced by what is in play. */
function silencedTool(c: GameCard, t: PlayTable): boolean {

  if (!c.on || c.under || !IS.tool(field(t.print(c), 'stage'), '') || checkingTools.has(c.id)) return false
  if (t.standing().some(s => { const f = s.effect as Lasting; return f.rule === 'no tools' && (!('on' in f) || !f.on) })) return true
  checkingTools.add(c.id)
  try {
    for (const from of t.all()) {
      if (from.under) continue
      const host = t.host(from), wornBy = t.host(c)
      for (const l of always(from, t)) {
        const f = l.effect; if (f.rule !== 'no tools') continue
        if (l.ability && hushed(from, l.label, l.name, false, t) || l.weak?.some(w => t.has(host, w))) continue
        if (l.needs && !holdsTrue({ ...blankOf(from), by: host.id }, l.needs, t)) continue
        if ('on' in f && f.on && !targets({ ...blankOf(from), seat: from.holder, by: from.id }, f.on, t).some(q => q.id === wornBy.id)) continue
        if (f.but?.some(k => fitsCard(k, c, t))) continue
        return true
      }
    }
    return false
  } finally { checkingTools.delete(c.id) }
}
/** What a card says by itself, before it becomes another one. */
function ownText(t: PlayTable, c: GameCard): Read {
  if (silencedTool(c, t) || isDown(t, c)) return BLANK
  const own = textOf(t.print(c))
  if (isStadium(t, c) && t.all().some(q => q.id === c.id) && t.standing().some(s => (s.effect as Lasting).rule === 'no stadiums')) return { ...own, lines: own.lines.filter(l => l.kind === 'rule'), texts: own.texts.filter((_, i) => own.lines[i].kind === 'rule'), attacks: [], always: undefined }
  if (c.on && !c.under && hushedEnergy(c, t)) {
    const keep = own.lines.map((l, i) => (['provides', 'only', 'attached'].includes(l.kind) ? i : -1)).filter(i => i >= 0), { always: _, ...rest } = own
    return { ...rest, lines: keep.map(i => own.lines[i]), texts: keep.map(i => own.texts[i]) }
  }
  if (!own.keeps || c.under) return own
  const from = t.from(c), below = t.attached(c).filter(q => q.under && from.includes(plain(t, q).toLowerCase())).map(t.print); if (!below.length) return own
  const key = JSON.stringify([t.print(c), ...below].map(p => [p.name, field(p, 'text'), field(p, 'hp')])), had = cache.get(key); if (had) return had
  // What happens when it comes into play is over.
  const more = below.map(textOf).flatMap(r => r.lines.flatMap((line, i) => (/^\[|^(Ability|Poke-Power|Poke-Body)/.test(r.texts[i]) && !COMES.bench.test(r.texts[i]) && !COMES.evolve.test(r.texts[i]) ? [{ line, text: r.texts[i] }] : [])))
  const now: Read = { keeps: true, lines: [...own.lines, ...more.map(m => m.line)], texts: [...own.texts, ...more.map(m => m.text)], attacks: [...own.attacks, ...below.flatMap(p => textOf(p).attacks)] }; cache.set(key, now); return now
}
/** While it is worked out which card a card is, a card is only itself. */
let unbecoming = false
const copies = new Map<string, Read>()
/** The card it copies, and what is written on it. */
function becomeOf(t: PlayTable, c: GameCard): { effect: Extract<Lasting, { rule: 'becomes' }>; print: { name: string; fields: Record<string, string> } } | undefined {
  if (unbecoming || !inGame(t, 'becomes')) return undefined
  const was = unbecoming; unbecoming = true
  try {
    for (const { effect } of lasting(blankOf(c), c, t, ['becomes'])) if (effect.rule === 'becomes') { const print = copyFrom(t, c, effect); if (print) return { effect, print } }
    return undefined
  } finally { unbecoming = was }
}
/** Which card it is: one attached to it, one at a place, one by its id, or what was kept of one that is gone. */
/** A Pokemon attached to a Pokemon makes the ones attached before it spent: only the latest one that is attached counts. */
function supersede(t: PlayTable, to: GameCard, ids: string[]) {
  const incoming = t.all().find(q => q.id === ids[0]) ?? t.pile(to.holder, 'hand').find(q => q.id === ids[0]); if (!incoming) return
  const p = t.print(incoming)
  if (!IS.pokemon(field(p, 'stage'), field(p, 'hp'))) { delete incoming.spent; return }
  for (const q of t.attached(to)) if (!q.under && q.on === to.id && !(q.id === incoming.id)) q.spent = true
  delete incoming.spent
}
function copyFrom(t: PlayTable, c: GameCard, e: Extract<Lasting, { rule: 'becomes' }>): { name: string; fields: Record<string, string> } | undefined {
  if (e.attached) { const l = t.attached(c).filter(q => !q.under && !q.spent && q.on === c.id && e.attached!.some(k => fits(k, t.print(q)))); if (l.length) return t.print(l.reduce((a, b) => ((b.since ?? 0) >= (a.since ?? 0) ? b : a))) }
  if (e.like) { const [src] = targets({ ...blankOf(c), seat: c.holder, by: c.id }, e.like, t); if (src && src.id !== c.id) return t.print(src) }
  if (e.card) { const src = t.all().find(q => q.id === e.card); if (src) return t.print(src) }
  return e.snapshot
}
/** A card in play as it is now, with another card's name and what is printed on it if it became one. */
const withCopy = (t: PlayTable, c: GameCard, p: ReturnType<PlayTable['print']>) => { const b = becomeOf(t, c); return b ? { ...p, name: b.print.name, fields: b.print.fields } : p }
/** Whether it is another card now and that card keeps it from doing this. */
const locked = (t: PlayTable, c: GameCard, what: 'evolve' | 'devolve') => !!becomeOf(t, c)?.effect.locks?.includes(what)
function text(t: PlayTable, c: GameCard): Read {
  // A Pokemon card that is attached without being a Tool says nothing by itself while it is attached.
  if (c.on && !c.under && !tooled(t).includes(c.id) && !isEnergyOn(t, c) && !isSpecialOn(t, c) && IS.pokemon(field(t.print(c), 'stage'), field(t.print(c), 'hp'))) return BLANK
  const own = ownText(t, c)
  if (unbecoming) return own
  const b = becomeOf(t, c); if (!b) return own
  const src = textOf(b.print), key = JSON.stringify([t.print(c).name, field(t.print(c), 'text'), field(t.print(c), 'hp'), b.print.name, field(b.print, 'text'), field(b.print, 'hp'), b.effect.powers !== false]), had = copies.get(key); if (had) return had
  const hasBecomes = (l: Line) => l.kind === 'ability' && [l.always, ...(l.also ?? [])].some(q => q?.rule === 'becomes')
  const names = new Set(own.lines.flatMap(l => (hasBecomes(l) && l.kind === 'ability' ? [`${l.label}\u0000${l.name}`] : [])))
  const kept = own.lines.flatMap((l, i) => (l.kind === 'ability' && (hasBecomes(l) || names.has(`${l.label}\u0000${l.name}`)) ? [i] : []))
  const copied = src.lines.flatMap((l, i) => (b.effect.powers !== false || l.kind !== 'ability' ? [i] : []))
  const now: Read = { lines: [...kept.map(i => own.lines[i]), ...copied.map(i => src.lines[i])], texts: [...kept.map(i => own.texts[i]), ...copied.map(i => src.texts[i])], attacks: src.attacks, keeps: false }
  if (copies.size > 500) copies.clear(); copies.set(key, now); return now
}
function textOf(p: { name: string; fields: Record<string, string> }): Read {
  const done = read.get(p); if (done) return done
  const card = { name: p.name, text: field(p, 'text'), hp: field(p, 'hp') }, key = JSON.stringify(card), had = cache.get(key); if (had) { read.set(p, had); return had }
  // One line of an attached card can say several things. Each is looked at by itself, with the text of all of them.
  if (cache.size > 500) cache.clear(); const said = linesIn(card.text), each = readPokemon(card).flatMap((l, i) => (l.kind === 'several' ? l.parts : [l]).map(line => ({ line, text: said[i] }))), lines = each.map(q => q.line), now: Read = { lines, texts: each.map(q => q.text), attacks: readAttacks(card), keeps: lines.some(l => l.kind === 'rule' && l.rule === 'inherits') }; cache.set(key, now); read.set(p, now); return now
}
// Track the card itself so that moving it between hosts preserves the chosen type.
const converted = (t: PlayTable) => t.kept('converted-energy') as Record<string, string[]> | undefined
/** Pokémon that are attached as a Tool, by their ids. */
const tooled = (t: PlayTable) => (t.kept('converted-tool') ?? []) as string[]
/** Pokémon that are in play as a Stadium card, by their ids and the seat that owns them. */
const convertedStadium = (t: PlayTable) => (t.kept('converted-stadium') ?? {}) as Record<string, number>
const isStadium = (t: PlayTable, c: GameCard) => IS.stadium(field(t.print(c), 'stage'), '') || c.id in convertedStadium(t)
/** Takes a card out of the cards that count as a Stadium in play. */
function unconvertStadium(t: PlayTable, id: string) { const all = convertedStadium(t); if (!(id in all)) return; const { [id]: _, ...rest } = all; t.keep('converted-stadium', Object.keys(rest).length ? rest : undefined) }
const energyHosts = (e: Effect, to: Mon, t: PlayTable) => targets(e, to, t).filter(c => c.id !== e.by)
/** An attached card that says it counts as Energy is one, though it is no printed Energy card. */
const turnedSpecial = (t: PlayTable, c: GameCard) => !!(c.on && !c.under && (t.marks(t.host(c)) as Lasting[]).some(f => f.rule === 'energy gives' && f.card === c.id && f.special))
const asSpecial = (p: ReturnType<PlayTable['print']>) => ({ ...p, fields: { ...Object.fromEntries(Object.entries(p.fields).filter(([k]) => !['stage', 'hp', 'text'].includes(k.toLowerCase()))), Stage: 'Energy - Special', HP: '', Text: '' } })
function asEnergy(t: PlayTable, c: GameCard) {
  const p = t.print(c); if (!c.on || c.under) return p
  if (turnedSpecial(t, c)) return asSpecial(p)
  if (IS.energy(field(p, 'stage'), field(p, 'hp'))) return p
  if (tooled(t).includes(c.id)) return { ...p, fields: { Stage: 'Trainer - Item - Pokemon Tool' } }
  if (!converted(t)?.[c.id] && !textOf(p).lines.some(l => l.kind === 'provides')) return p
  return asSpecial(p)
}
const energy = (t: PlayTable, c: GameCard) => t.attached(c).filter(q => isEnergyOn(t, q))
const isEnergyOn = (t: PlayTable, c: GameCard) => !!c.on && !c.under && (IS.energy(field(t.print(c), 'stage'), field(t.print(c), 'hp')) || !!converted(t)?.[c.id] || textOf(t.print(c)).lines.some(l => l.kind === 'provides'))
const isSpecialOn = (t: PlayTable, c: GameCard) => !!c.on && !c.under && (/^Energy - Special/.test(field(t.print(c), 'stage')) || !!converted(t)?.[c.id] || turnedSpecial(t, c) || !IS.energy(field(t.print(c), 'stage'), field(t.print(c), 'hp')) && textOf(t.print(c)).lines.some(l => l.kind === 'provides'))
const fitsOn = (k: Partial<Kind>, c: GameCard, t: PlayTable) => fits(k, asEnergy(t, c))
/** Whether another card says that the effects of this Special Energy stop working. */
function hushedEnergy(c: GameCard, t: PlayTable): boolean {
  if (!isSpecialOn(t, c) || checkingQuiet.has(c.id)) return false
  checkingQuiet.add(c.id)
  try {
    if ((t.marks(t.host(c)) as Lasting[]).some(f => f.rule === 'energy gives' && f.card === c.id && f.quiet)) return true
    const host = t.host(c), e: Effect = { ...blankOf(host), seat: c.holder }
    for (const from of t.all()) {
      if (from.under || from.on) continue
      for (const l of always(from, t)) {
        const f = l.effect
        if (f.rule !== 'energy gives' || !f.quiet || !fitsOn(f.of, c, t)) continue
        if (l.weak?.some(w => t.has(from, w)) || l.needs && !holdsTrue({ ...e, seat: from.holder, by: from.id }, l.needs, t) || l.ability && hushed(from, l.label, l.name, false, t)) continue
        if (targets({ ...e, seat: from.holder, by: from.id }, f.on, t).some(q => q.id === host.id)) return true
      }
    }
    return false
  } finally { checkingQuiet.delete(c.id) }
}
/** What a card needs is being looked at, and that may ask for Energy once more. */
let weighing = false
/** What an Energy card provides where it is now. The last thing it says about that which is true counts. */
function ownGiven(t: PlayTable, c: GameCard): ReturnType<typeof provides> {
  const units = c.on && converted(t)?.[c.id]
  if (units) return { units, most: units, sure: true }
  const r = text(t, c), says = r.lines.flatMap(l => (l.kind === 'provides' ? [l] : [])), p = t.print(c)
  if (!c.on || !says.length || r.lines.some((l, i) => l.kind === 'manual' && /\bprovides?\b/i.test(r.texts[i])) || !says.every(l => !l.needs || tests(l.needs, { ability: true }))) return provides(p)
  const was = [weighing, asPrinted]; if (weighing) asPrinted = true; weighing = true
  try { const last = says.findLast(l => !l.needs || holdsTrue(tie(c, t), l.needs, t)), units = last?.fuel === 'basic' ? basicOn(t, t.host(c), last.units) : last?.units ?? []; return { units, most: units, sure: true } } finally { [weighing, asPrinted] = was }
}
/** One unit whose letters are the types of the basic Energy cards on that Pokemon, or `fallback` when there are none. */
function basicOn(t: PlayTable, host: GameCard, fallback: string[]): string[] {
  const kinds = new Set(energy(t, host).filter(q => fitsCard({ is: 'energy', basic: true }, q, t)).flatMap(q => provides(t.print(q)).units.flatMap(u => (u === '*' ? [] : [...u]))))
  const types = Object.keys(TYPES).filter(k => kinds.has(k)).join('')
  return types ? [types] : fallback
}
/** What it provides after lasting changes to Energy on the Pokémon it is attached to. */
function given(t: PlayTable, c: GameCard): ReturnType<typeof provides> {
  const own = ownGiven(t, c), units = c.on && instead(t, c, own.units)
  const base = units && units.length ? { units, most: units, sure: true } : own
  if (!c.on) return base
  const host = t.host(c), effects = lasting(blankOf(host), host, t, ['energy is']).map(q => q.effect).filter(q => q.rule === 'energy is')
  if (!effects.length) return base
  const map = (units: string[]) => { let out = units; for (const f of effects) { if (f.rule !== 'energy is' || f.card && f.card !== c.id || f.basic && !fitsCard({ is: 'energy', basic: true }, c, t)) continue; out = out.map(u => f.from ? (u !== '*' && (u === f.from || u.includes(f.from)) ? f.types[0] : u) : f.types[0]) } return out }
  return { ...base, units: map(base.units), most: map(base.most) }
}
/** What others say that it provides on this Pokémon, or null. */
function instead(t: PlayTable, c: GameCard, base: string[]): string[] | null {
  const host = t.host(c), marked = c.on && (t.marks(host) as Lasting[]).some(f => f.rule === 'energy gives' && (!f.card || f.card === c.id))
  if (!marked && !t.all().some(q => !q.under && always(q, t).some(l => l.effect.rule === 'energy gives'))) return null
  const was = [weighing, asPrinted]; if (weighing) asPrinted = true; weighing = true
  try {
    let units = [...base], changed = false
    for (const { effect: f } of lasting(blankOf(host), host, t, ['energy gives'])) {
      if (f.rule !== 'energy gives' || f.card && f.card !== c.id || !fitsOn(f.of, c, t) || f.least !== undefined && base.length < f.least || f.only && !(base.length && base.every(u => u === f.only))) continue
      units = f.plus ? units.slice(0, f.most ?? units.length).map(u => (u === '*' || u.includes(f.plus!) ? u : u + f.plus)) : f.keep ? units.map(() => f.units[0]) : [...f.units]; changed = true
    }
    return changed ? units : null
  } finally { [weighing, asPrinted] = was }
}
/** An attached card does something for the one it is on. */
const tie = (c: GameCard, t: PlayTable, first = 0): Effect => ({ ...blank(c.holder, c, plain(t, c), first), by: t.host(c).id })
function unitsOn(t: PlayTable, c: GameCard, most = false): string[] {
  return energy(t, c).flatMap(q => given(t, q)[most ? 'most' : 'units'])
}
const blankOf = (c: GameCard): Effect => ({ ...blank(c.holder, c, '', 0), by: c.id })
/** While it is worked out who has abilities, everybody has the types that are printed, and abilities that guard against others work: otherwise one would wait for the other. */
let asPrinted = false
/** A card in play as it is now, with the types that texts give it. */
function face(t: PlayTable, c: GameCard): ReturnType<PlayTable['print']> {
  const p = withCopy(t, c, t.print(c)); if (asPrinted || !IS.pokemon(field(p, 'stage'), field(p, 'hp'))) return p
  const l = lasting(blankOf(c), c, t, ['types']); if (!l.length) return p
  let now = field(p, 'type').split('/').filter(Boolean)
  for (const { effect: f } of l) if (f.rule === 'types') {
    let got = f.types.map(q => TYPES[q]).filter(Boolean)
    if (f.previous) { const below = stagesUnder(t, c).at(-1); got = below ? field(t.print(below), 'type').split('/').filter(Boolean) : now }
    else if (f.like) got = [...new Set(targets({ ...blankOf(c), seat: c.holder, by: c.id }, f.like, t).filter(q => q.id !== c.id).flatMap(q => field(face(t, q), 'type').split('/').filter(Boolean)))]
    else if (f.basicEnergy) got = [...new Set(t.attached(c).filter(k => !k.under && fitsCard({ is: 'energy', basic: true }, k, t)).flatMap(k => given(t, k).units.flatMap(u => u === '*' ? Object.values(TYPES) : u.split('').map(x => TYPES[x]).filter(Boolean))))]
    now = [...new Set([...(f.also ? now : []), ...got])]
  }
  return { ...p, fields: { ...Object.fromEntries(Object.entries(p.fields).filter(([k]) => k.toLowerCase() !== 'type')), Type: now.join('/') } }
}
/** Whether it has an Ability now. In play, one that something takes away does not count. */
const hasAbility = (c: GameCard, t: PlayTable) => {
  const names = text(t, c).lines.flatMap(l => (l.kind === 'ability' && l.label === 'Ability' ? [l.name] : []))
  return names.some(name => !t.all().some(q => q.id === c.id) || !hushed(c, 'Ability', name, false, t))
}
const fitsNow = ({ fed, of, ill, ills, marked, fuelMost, fuelCards, left, fuel, damaged, whole, charged, tooled, attachSide, but, able, trait, at, evolvable, stuck: stick, ...k }: Partial<Kind> & { of?: Kind[] }, c: GameCard, t: PlayTable, ignore?: string): boolean => { if (evolvable && !t.evolves(plain(t, c).trim().toLowerCase())) return false; if (at && t.mons(c.holder).find(m => m.card.id === c.id)?.slot !== at) return false; if (stick && !t.attached(c).some(q => !q.under && sameName(t.print(q).name.replace(/ \([^()]*\)$/, ''), stick))) return false; if (trait && !fits({ trait }, withTraits(withCopy(t, c, t.print(c)), c, t)) && !lasting(blankOf(c), c, t, ['traits']).some(q => q.effect.rule === 'traits' && q.effect.traits.includes(trait))) return false; if (marked && !(t.marks(c) as { marker?: string }[]).some(q => q.marker === marked)) return false; if (able !== undefined && hasAbility(c, t) !== able) return false; if (of && !of.some(q => fitsNow(q, c, t, ignore))) return false; if (but && but.some(q => fitsNow(q, c, t, ignore))) return false; if (whole && harm(t, c) > 0) return false; if (ill && !(ill === 'any' ? SPECIAL : [ill]).some(w => t.has(c, w)) || ills && SPECIAL.filter(w => t.has(c, w)).length < ills || fuelMost !== undefined && unitsOn(t, c).length > fuelMost || fuelCards !== undefined && stuck(t, c, { n: 1, of: [{ is: 'energy' }] }).length > fuelCards || left !== undefined && (capacity(c, t) || Infinity) - harm(t, c) > left || tooled !== undefined && (stuck(t, c, { n: 1, of: [{ is: 'tool' }] }).filter(q => q.id !== ignore).length > 0) !== tooled) return false; if (fed && !stuck(t, c, { n: 1, of: [{ is: 'energy', special: true }] }).length) return false; if (fuel && !stuck(t, c, { n: 1, of: [{ is: 'energy', ...(fuel === 'basic' ? { basic: true } : {}) }] }).length) return false; if (damaged && !(harm(t, c) > 0)) return false; if (charged && countUnits(unitsOn(t, c), charged.type) < charged.n) return false; const p = k.type || k.unlike ? face(t, c) : withCopy(t, c, t.print(c)), basic = (t.marks(c) as { rule?: string }[]).some(q => q.rule === 'counts as basic' || q.rule === 'face down'), below = IS.pokemon(field(p, 'stage'), field(p, 'hp')) && /^Basic/.test(field(p, 'stage')) && t.attached(c).some(q => q.under && !q.cover), q = basic ? { ...p, fields: { ...p.fields, Stage: 'Basic' } } : below ? { ...p, fields: { ...p.fields, Stage: 'Stage 1' } } : p; return fits(k, /^(Trainer|Item)/.test(field(q, 'stage')) && /as if it were a/.test(field(q, 'text')) ? { ...q, fields: { HP: field(q, 'hp'), Text: field(q, 'text'), Type: field(q, 'type') || TYPES.C, Stage: 'Basic' } } : q) }
/** Whether a Pokémon that was Knocked Out is the one an ability waits for. */
const koMatches = (m: Mon, victim: GameCard, holder: number, t: PlayTable): boolean => {
  if (!('side' in m)) return false
  const side = m.side === 'you' ? holder : m.side === 'opponent' ? t.seats().find(s => s !== holder) : undefined
  if (side === undefined || victim.holder !== side) return false
  const slot = t.mons(victim.holder).find(q => q.card.id === victim.id)?.slot
  if (m.at === 'active' && slot !== 'active' || m.at === 'bench' && slot === 'active') return false
  const { side: _, at: _a, pick: _p, spread: _s, ...kind } = m
  return fitsNow(kind, victim, t)
}
/** Whether something beats the Pokémon that does it. */
const fatal = (v: unknown): boolean => !!v && typeof v === 'object' && ((v as Step).do === 'knock out' && 'who' in (v as Step & { on: Mon }).on && ((v as Step & { on: Mon }).on as { who: string }).who === 'this' || Object.values(v).some(fatal))
/** What takes this ability away from its card, or null. One that takes abilities away itself loses only to other kinds of card. */
function hushed(c: GameCard, label: string, name: string, itself: boolean, t: PlayTable): string | null {
  const was = asPrinted; asPrinted = true
  try { return lasting(blankOf(c), c, t, ['no abilities'], itself).find(({ effect: f }) => f.rule === 'no abilities' && f.labels.includes(label) && f.but !== name && (!f.while || t.has(c, f.while)) && (!f.fatal || text(t, c).lines.some(l => l.kind === 'ability' && l.name === name && fatal([l.cost, l.steps]))) && !f.unless?.some(k => fitsCard(k, c, t)))?.why ?? null } finally { asPrinted = was }
}
/** Cards that let the player flip an attack's coins again. */
function rerollers(e: Effect, t: PlayTable): string[] {
  const out: string[] = []
  for (const c of t.all()) {
    if (c.under) continue
    for (const l of text(t, c).lines) if (l.kind === 'reroll') {
      if (l.on === 'attached') {
        if (!c.on || !e.by || t.host(c).id !== e.by || l.of && !fitsNow(l.of, t.host(c), t)) continue
        out.push(plain(t, c))
      } else if (l.on === 'stadium') {
        if (!stadium(t).some(q => q.id === c.id)) continue
        out.push(plain(t, c))
      } else {
        if (c.on || c.holder !== e.seat || !t.mons(c.holder).some(m => m.card.id === c.id)) continue
        if (l.ability && hushed(c, l.ability.label, l.ability.name, false, t)) continue
        out.push(l.ability ? `${l.ability.name} – ${plain(t, c)}` : plain(t, c))
      }
    }
  }
  return [...new Set(out)]
}
/** Attached cards that fit, by what they provide and not by their names. */
/** An evolution card on a Pokémon is one of its stages, which is part of it, so it is not an attached card unless asked for. */
const stuck = (t: PlayTable, c: GameCard, p: Pick) => t.attached(c).filter(q => !q.under && !(fitsOn({ is: 'pokemon', stage: 'evolution' }, q, t) && !p.of.some(k => k.is === 'pokemon')) && p.of.some(k => { const { type, ...rest } = k; return fitsOn(rest, q, t) && (k.is !== 'energy' || !type || countUnits(given(t, q).most, type) > 0) }))
/** As many cards as it takes for so many Energy, since one card can be worth more. */
function fewest(t: PlayTable, l: GameCard[], n: number): number { let left = n, k = 0; for (const v of l.map(c => Math.max(1, isEnergyOn(t, c) ? given(t, c).units.length : 1)).sort((a, b) => b - a)) { if (left <= 0) break; left -= v; k++ } return k }
/** Whether the chosen cards are worth as much as asked for, or as there is. */
function enough(ok: GameCard[], ids: string[], p: Pick, t: PlayTable): boolean {
  if (typeof p.n !== 'number' || p.upTo || !p.of.every(k => k.is === 'energy')) return true
  const worth = (l: GameCard[]) => l.reduce((n, c) => n + given(t, c).most.length, 0); return worth(ok.filter(c => ids.includes(c.id))) >= Math.min(p.n, worth(ok))
}
function toStrip(e: Effect, t: PlayTable, from: Mon, p: Pick, to: StayTo = 'discard') {
  const shared = new Set(p.matches ? targets(e, p.matches, t).flatMap(c => unitsOn(t, c)) : [])
  const ok = targets(e, from, t).flatMap(c => stuck(t, c, p)).filter(c => !staysCard(e, c, to, t) && (!p.matches || given(t, c).units.some(u => shared.has(u))))
  const most = p.n === 'all' || p.n === 'any' ? ok.length : Math.min(ok.length, p.n)
  const least = p.upTo ? strictChoice(e, t) ? most ? Math.min(most, Math.max(1, p.atLeast ?? 0)) : 0 : Math.min(most, p.atLeast ?? 0) : p.n === 'any' ? 0 : p.n === 'all' ? ok.length : fewest(t, ok, p.n)
  return { ok, most, least }
}
/** Where a step takes the cards it moves. */
function stayDest(s: Step | Todo): StayTo | undefined {
  const q = s as Step
  if (q.do === 'take') return 'zone' in q.to ? stayPlace(q.to) : undefined
  if (q.do === 'discard') return q.into === 'deck' || q.into === 'bottom' ? 'deck' : 'discard'
  if (q.do === 'shuffle in') return 'deck'
  if (q.do === 'lose') return 'lost'
  return undefined
}
/** Where something can go. "Another one" is not the one it comes from. */
const goals = (e: Effect, m: Mon, from: string | undefined, t: PlayTable) => targets(e, m, t).filter(c => !('side' in m && m.other) || c.id !== from)
/** Pokémon whose damage counters can be moved. */
const hurting = (e: Effect, m: Mon, t: PlayTable) => targets(e, m, t).filter(c => harm(t, c) > 0 && !rules(c, t, 'no moving counters').length)
/** Pokémon that can evolve by it, or the one that was chosen. */
/** Who evolves. A table saved by an older version has the word 'this' here. What an attack or a Pokémon Power does may evolve from the hand, unless it is said otherwise. */
const growing = (e: Effect, q: Entry, s: Step & { do: 'evolve' }, t: PlayTable) => targets(e, (s.on as unknown) === 'this' ? { who: 'this' } : s.on, t).filter(c => (!q.ids || q.ids.includes(c.id)) && (s.again || !t.shrunk(c)) && !(s.from === 'hand' && stuckAt(q.as, c, t, !!(e.power || e.attacked))) && !(s.late && (t.early() || t.fresh(c))))
/** Cards that this Pokémon evolves into by what its text says. */
const grows = (e: Effect, q: Entry, s: Step & { do: 'evolve' }, t: PlayTable) => {
  const [c] = growing(e, q, s, t), all = [...t.pile(q.as, s.from)].reverse(); if (!c) return { all, ok: [] }
  if (s.after) { const after = s.after.toLowerCase(); return { all, ok: all.filter(k => t.from(k).includes(after)) } }
  const units = s.alike ? (f => (f ? given(t, f).units : []))(t.all().find(k => k.id === e.fed)) : []; if (s.alike && !units.length) return { all, ok: [] }
  // "The same type as the Energy card": one of the types it can provide, or any for one that provides every type.
  const alike = (k: GameCard) => units.some(unit => field(t.print(k), 'type').split('/').some(name => { const letter = Object.keys(TYPES).find(q => TYPES[q] === name); return !!letter && (unit === '*' || unit.includes(letter)) }))
  return { all, ok: all.filter(k => (!s.alike || alike(k)) && (!s.named || s.named.some(name => sameName(plain(t, k), name))) && (!s.of || fitsCard(s.of, k, t)) && mayEnter(t, c.holder, k) && (s.whatever || (s.by ? plain(t, k) === s.by && IS.pokemon(field(t.print(k), 'stage'), field(t.print(k), 'hp')) : t.from(k).includes(plain(t, c).trim().toLowerCase())))) }
}
/** What it costs to retreat now, as something that is counted. */
function legs(c: GameCard, t: PlayTable): number {
  const l = lasting(blankOf(c), c, t, ['retreat costs', 'retreat changes', 'free retreat']).map(q => q.effect), n = (q: Lasting) => ('n' in q && typeof q.n === 'number' ? q.n : 0), fixed = l.find(q => q.rule === 'retreat costs'); if (l.some(q => q.rule === 'free retreat')) return 0
  return Math.max(0, (fixed ? n(fixed) : Number(field(withCopy(t, c, t.print(c)), 'retreat cost')) || 0) + l.reduce((k, q) => k + (q.rule === 'retreat changes' ? n(q) : 0), 0))
}
const LOST = 'Lost Zone', PRIZES = 'Prizes', ENERGY: Kind = { is: 'energy', basic: true }
/** What a card counts as when types are counted: basic Energy by its name. */
const sorts = (l: GameCard[], t: PlayTable) => new Set(l.map(t.print).flatMap(p => (IS.energy(field(p, 'stage'), '') ? [p.name.replace(/ \([^()]*\)$/, '')] : field(p, 'type').split('/').filter(Boolean)))).size
/** Counts cards that are neither in play nor in a hand that was revealed. Null if it is about something else. */
function apartFrom(e: Effect, c: Count, t: PlayTable, as: number): number | null {
  const foe = () => opponents(e, t)[0], fit = (l: GameCard[], ...of: Kind[]) => l.filter(q => of.some(k => fitsCard(k, q, t))), mine = [...t.pile(as, 'hand'), ...t.pile(as, 'discard')]
  switch (c.count) {
    case 'looked': return fit(t.pile(as, 'deck').filter(q => e.looked.includes(q.id)), c.of).length
    case 'displayed': { const l = mine.filter(q => e.displayed?.includes(q.id)); return c.of ? fit(l, c.of).length : l.length }
    case 'lost': return fit([as, ...(c.both ? [foe()] : [])].flatMap(s => t.lying(s, LOST)), c.of).length
    case 'one of': return fit(t.pile(as, 'discard'), ...c.of).length
    case 'sorts': return sorts(c.where === 'discard pile' ? fit(t.pile(as, 'discard'), ENERGY) : mine.filter(q => (c.where === 'thrown' ? e.thrown : e.displayed)?.includes(q.id)), t)
    default: return null
  }
}
function number(e: Effect, n: Amount, t: PlayTable, /** Whoever does it. */ as = e.seat): number {
  if (typeof n === 'number') return n
  const away = apartFrom(e, n.per, t, as); if (away !== null) return n.each * away + (n.plus ?? 0)
  if (n.cap !== undefined) { const { cap, ...all } = n; return Math.min(cap, number(e, all, t, as)) }
  const c = n.per, sum = (m: Mon, f: (c: GameCard) => number) => targets(e, m, t).reduce((k, q) => k + f(q), 0), side = (w: Who) => (w === 'you' ? e.seat : opponents(e, t)[0])
  const k = () => { switch (c.count) {
    case 'tails': return c.all ? (e.tosses ?? []).filter(q => !q).length : e.coins - e.heads; case 'excess': return Math.max(0, Math.floor((e.hit?.over ?? 0) / 10)); case 'spent': return e.spent ?? 0; case 'damage done': return Math.ceil((e.hit?.done ?? 0) / (c.half ? 20 : 10))
    case 'least': return Math.min(...c.of.map(q => (typeof q === 'number' ? q : number(e, { each: 1, per: q }, t, as)))); case 'beyond': return Math.max(0, number(e, { each: 1, per: c.of }, t, as) - number(e, { each: 1, per: c.than }, t, as))
    case 'attached': return sum(c.on, q => stuck(t, q, { n: 1, of: c.of }).length); case 'energy of': return sum(c.on, q => unitsOn(t, q).filter(u => c.types.some(w => fitsUnit(u, w))).length)
    case 'energy types': return new Set(targets(e, c.on, t).flatMap(q => stuck(t, q, { n: 1, of: [{ is: 'energy', basic: true }] }).flatMap(k => given(t, k).units))).size
    case 'half hp': return sum(c.on, q => { const n = Math.max(0, capacity(q, t) - harm(t, q)) / 20; return c.down ? Math.floor(n) : Math.ceil(n) })
    case 'heads': return e.heads
    case 'put': return c.on ? sum(c.on, q => e.got?.[q.id] ?? 0) : e.put ?? 0
    case 'turned': return e.turned?.length ?? 0
    case 'energy': return sum(c.on, q => (c.extra ? spare(unitsOn(t, q), e.hit!.cost, c.type) : c.cards ? stuck(t, q, { n: 1, of: [{ is: 'energy', ...(c.type ? { type: c.type } : {}) }] }).length : countUnits(unitsOn(t, q), c.type)))
    case 'counters': return sum(c.on, q => harm(t, q) / 10); case 'markers': return sum(c.on, q => (t.marks(q) as { marker?: string; rule?: string }[]).filter(m => m.rule === 'marker' && (!c.marker || m.marker === c.marker)).length)
    case 'milled hp': return t.seats().flatMap(q => t.pile(q, 'discard')).filter(q => e.milled?.includes(q.id) && milledCard({ is: 'pokemon' }, q, t)).reduce((k, q) => k + (Number(field(t.print(q), 'hp')) || 0) / 10, 0)
    case 'retreat': return sum(c.on, q => legs(q, t))
    case 'pokemon': { const others = (c.which as { of?: { other?: true }[] }).of?.some(k => k.other) ?? false; return targets(e, c.which, t).filter(q => !others || q.id !== e.by).length }
    case 'conditions': return sum(c.on, q => SPECIAL.filter(w => t.has(q, w)).length); case 'tools': return sum(c.on, q => stuck(t, q, { n: 1, of: [c.special ? { is: 'energy', special: true } : { is: 'tool' }] }).length)
    case 'types': return new Set(targets(e, c.on, t).flatMap(q => field(face(t, q), 'type').split('/').filter(Boolean))).size
    case 'prizes': { const seat = side(c.takenBy); if (c.takenBy === 'both') return [e.seat, ...opponents(e, t)].reduce((k, what) => k + t.prizes(what).taken, 0); return !c.last ? t.prizes(seat).taken : lastNotes(t, seat).reduce((n, q) => n + (q.kind === 'took' ? q.n : 0), 0) }
    case 'prizes left': return c.both ? [e.seat, ...opponents(e, t)].reduce((k, what) => k + t.prizes(what).left, 0) : t.prizes(c.who === 'opponent' ? opponents(e, t)[0] : as).left; case 'hp over': return sum(c.on, q => Math.max(0, Math.ceil((capacity(q, t) - harm(t, q) - c.hp) / 10)))
    case 'taken': return targets(e, { who: 'this' }, t).reduce((n, q) => n + t.hitBefore(q), 0); case 'took': return e.took ?? 0; case 'discarded': return c.units ? countUnits(e.discardedUnits ?? [], c.type) : e.milled ? t.pile(e.seat, 'discard').concat(...opponents(e, t).map(o => t.pile(o, 'discard'))).filter(q => e.milled!.includes(q.id) && (!c.of || fitsCard(c.of, q, t))).length : e.gone ?? 0; case 'found': return t.pile(side('opponent'), 'hand').filter(q => fitsCard(c.of, q, t)).length
    case 'cards': { const l = t.pile(side(c.zone.who), c.zone.zone as 'hand'); return l.filter(q => fitsCard(c.of, q, t)).length }
    case 'in play': return fieldCount(t, c.of, c.who === 'you' ? [e.seat] : c.who === 'opponent' ? opponents(e, t) : undefined)
    default: return 0
  } }
  return n.each * k() + (n.plus ?? 0)
}
/** Its name and where it is, as there can be several with one name. */
const placed = (t: PlayTable, c: GameCard) => `${downName(t, c)} (${lies(t, c) === 'discard' ? 'discard pile' : lies(t, c) ?? (t.mons(c.holder).find(m => m.card.id === c.id)?.slot === 'active' ? 'Active' : 'Bench')})`
/** The pile of its player where it is, or null if it is somewhere else. */
const lies = (t: PlayTable, c: GameCard) => (t.seats().includes(c.holder) && (['discard', 'hand'] as const).find(z => t.pile(c.holder, z).some(q => q.id === c.id))) || null
const harm = (t: PlayTable, c: GameCard) => t.mons(c.holder).find(q => q.card.id === c.id)?.damage ?? 0
interface AttackDiscard { rule: 'discarded by attack'; card: string; cards: string[] }
const attackDiscards = (t: PlayTable, seat: number): AttackDiscard[] => t.noted(seat, 0).filter((q): q is AttackDiscard => !!q && typeof q === 'object' && (q as { rule?: string }).rule === 'discarded by attack')
/** The attacker in play, or as it was when the attack began if it has left play. */
const attackerOf = (e: Effect, t: PlayTable): GameCard | undefined => {
  const [me] = targets(e, { who: 'this' }, t); if (me) return me
  if (!e.by || e.hit?.print === undefined) return undefined
  return { id: e.by, print: e.hit.print, owner: e.seat, holder: e.seat, zone: 'table', up: true, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, made: false }
}
/** What Energy the attacker has now, or had when it began if it has left play. */
const attackerUnits = (e: Effect, t: PlayTable): string[] => { const [me] = targets(e, { who: 'this' }, t); return me ? unitsOn(t, me) : e.hit?.units ?? [] }
function holdsTrue(e: Effect, c: Test, t: PlayTable): boolean {
  if ('groundThis' in c) return stadium(t).some(q => q.id === e.card)
  if ('sameNames' in c) { const l = t.pile(c.zone.who === 'you' ? e.seat : opponents(e, t)[0], 'discard').filter(q => fitsCard(c.sameNames, q, t)); return new Set(l.map(q => plain(t, q))).size <= 1 }
  if ('gained' in c) { const k = t.all().find(q => q.id === e.fed); return !!k && countUnits(given(t, k).most, c.gained) > 0 }
  if ('allProvide' in c) return targets(e, c.on, t).some(q => energy(t, q).length > 0 && energy(t, q).every(k => { const n = countUnits(given(t, k).units, c.allProvide.type); return c.allProvide.type ? n === c.allProvide.n : given(t, k).units.length === c.allProvide.n }))
  if ('gone' in c) return c.least ? (e.gone ?? 0) >= c.gone : (e.gone ?? 0) === c.gone; if ('paid' in c) return !!e.paid; if ('field' in c) return stadium(t).some(q => fitsCard(c.field, q, t))
  if ('inPlayCards' in c) { const seats = c.who === 'you' ? [e.seat] : c.who === 'opponent' ? opponents(e, t) : undefined; return fieldCount(t, c.of, seats) >= c.inPlayCards }
  if ('threw' in c) return t.seats().flatMap(s => t.pile(s, 'discard')).some(q => !!e.thrown?.includes(q.id) && c.threw.some(k => fitsCard(k, q, t)))
  if ('spent' in c) { const seat = c.who === 'you' ? e.seat : opponents(e, t)[0]; if (c.last) return usesOf(t, seat).some(u => /GX attack/i.test(u.attack.text) || u.attack.line.kind === 'attack' && !!u.attack.line.gx); return t.done(seat, c.spent) } if ('foesGround' in c) return stadium(t).some(q => opponents(e, t).includes(q.owner)); if ('groundLike' in c) return stadium(t).some(q => plain(t, q).includes(c.groundLike))
  if ('recent' in c) return recalls(e, c, t)
  if ('lastAttack' in c) return targets(e, c.on, t).some(q => lastAttack(e, c, t, q))
  if ('retreated' in c) return targets(e, c.on, t).some(q => {
    const ids = lineage(t, q), notes = c.retreated === 'now' ? t.noted(q.holder, 0) : lastNotes(t, q.holder)
    return notes.some(n => !!n && typeof n === 'object' && ((n as { kind?: string }).kind === 'retreat' && ids.includes((n as { id: string }).id) || (n as { retreated?: string }).retreated === q.id))
  })
  const tails = e.coins - e.heads, namesake = (of?: Kind) => of?.same && t.all().find(q => q.id === e.by)
  const kinds = (q: GameCard) => field(face(t, q), 'type').split('/').filter(Boolean)
  if ('shared' in c) { const [a, b] = c.shared.map(m => new Set(targets(e, m, t).flatMap(kinds))); return [...a].some(k => b.has(k)) }
  if ('sharedName' in c) { const names = (m: Mon) => new Set(targets(e, m, t).map(q => plain(t, q))); const [a, b] = c.sharedName.map(names); return [...a].some(k => b.has(k)) }
  if ('everyone' in c) return t.seats().flatMap(t.mons).filter(m => !c.of || fitsNow(c.of, m.card, t)).length >= c.everyone
  if ('crowd' in c) { const n = (s: number) => t.mons(s).filter(m => !c.bench || m.slot !== 'active').length, [a, b] = [n(e.seat), n(opponents(e, t)[0])]; return c.crowd === 'fewer' ? a < b : a > b }
  if ('stuckLike' in c) return targets(e, c.on, t).some(q => t.attached(q).some(k => !k.under && plain(t, k).startsWith(c.stuckLike)))
  if ('inPlay' in c && c.of?.same) { const me = namesake(c.of); return !!me && t.mons(e.seat).filter(m => (!c.bench || m.slot !== 'active') && plain(t, m.card) === plain(t, me)).length >= c.inPlay }
  if ('before' in c) return (t.lastTurn(e.seat) as Used[]).some(q => q.attack?.name === c.attack)
  if ('freePlaces' in c) return t.room(c.freePlaces === 'opponent' ? opponents(e, t)[0] : e.seat) > 0; if ('onBench' in c) return c.onBench.every(n => t.mons(e.seat).some(m => m.slot !== 'active' && sameName(plain(t, m.card), n)))
  if ('discardedByAttack' in c) { const cards = attackDiscards(t, e.seat), wanted = targets(e, c.on, t); return cards.some(d => wanted.some(q => q.id === d.card) && d.cards.some(id => t.pile(e.seat, 'discard').some(q => q.id === id && c.discardedByAttack.some(k => fitsCard(k, q, t))))) }
  if ('not' in c) return !holdsTrue(e, c.not, t)
  if ('came' in c) { const card = t.pile(e.seat, 'hand').find(q => q.id === e.card) ?? t.all().find(q => q.id === e.card) ?? t.pile(e.seat, 'discard').find(q => q.id === e.card), f = card && t.cameFrom(card); return !!f && (c.came === 'prize' ? f.zone === PRIZES && (c.down ? !f.up : true) : f.zone === 'Deck' && (c.start ? !!f.start : true)) }
  if ('sameCard' in c) { const [foe] = opponents(e, t), names = (seat: number) => new Set(t.pile(seat, 'hand').map(q => cardName(t.print(q).name))); const [a, b] = [names(e.seat), names(foe)]; return [...a].some(n => b.has(n)) }
  if ('both' in c) {
    const all = c.both.flatMap((q): Test[] => ('both' in q ? q.both : [q])), need = all.filter((q): q is Extract<Test, { extraEnergy: number }> => 'extraEnergy' in q)
    if (need.length > 1) return extras(attackerUnits(e, t), e.hit!.cost, need.map(q => ({ type: q.type, n: q.extraEnergy }))) && all.filter(q => !('extraEnergy' in q)).every(q => holdsTrue(e, q, t))
    return c.both.every(q => holdsTrue(e, q, t))
  }
  if ('all' in c) return t.mons(e.seat).every(m => fitsNow(c.all, m.card, t)); if ('benched' in c) return t.mons(e.seat).filter(m => m.slot !== 'active').length <= c.benched; if ('played' in c) { const what = c.played; if (typeof what === 'number') return (e.count ?? 1) === what; if (what.same) { const own = t.all().find(q => q.id === e.card); if (e.fromHand !== undefined) return e.fromHand; return !!own && t.sent().some(p => cardName(p.name) === cardName(plain(t, own))) } return Object.keys(what).length === 1 && what.is === 'supporter' ? t.played('Supporter') : t.sent().some(p => fits(what, p)) }  if ('compare' in c) { const [a, b] = c.compare.map(per => number(e, { each: 1, per }, t)); return c.is === 'same' ? a === b : c.is === 'not more' ? a <= b : c.is === 'not less' ? a >= b : c.is === 'less' ? a < b : a > b }
  if ('heads' in c) return c.least ? e.heads >= c.heads : e.heads === c.heads; if ('deck' in c) return t.pile(e.seat, 'deck').length <= c.deck; if ('struck' in c) return !!e.hit?.done && (!c.clean || !!e.hit.clean)
  if ('held' in c) { const id = e.picked, l = id ? t.seats().flatMap(s => t.pile(s, 'hand')).find(q => q.id === id) : undefined; return !!l && c.held.some(k => fitsCard(k, l, t)) } if ('guessed' in c) return !!e.guessed; if ('picked' in c) return !!e.picked; if ('cancelled' in c) return !!e.cancelled; if ('did' in c) return e.did; if ('used' in c) return true; if ('lost' in c) { const foe = opponents(e, t)[0]; return (c.any ? t.seats().map(seat => t.lost(seat, foe)) : [t.lost(e.seat)]).some(l => l.some(q => (!c.attack || q.attack) && (!c.of || fits(c.of, q.print)))) } if ('ground' in c) return t.all().some(q => !q.under && sameName(plain(t, q), c.ground))
  if ('beaten' in c) {
    const to = t.all().find(q => q.id === e.hit?.to && !q.under), cap = to ? capacity(to, t) : 0
    if (to && e.hit!.done > 0 && cap > 0 && harm(t, to) >= cap) return true
    return !!e.ko?.some(id => { const q = t.all().find(k => k.id === id && !k.under), k = q ? capacity(q, t) : 0; return !!q && q.holder !== e.seat && k > 0 && harm(t, q) >= k })
  } if ('inPlay' in c) return (c.who ? opponents(e, t).flatMap(t.mons) : t.mons(e.seat)).filter(m => (!c.of || fitsNow(c.of, m.card, t)) && !(c.bench && m.slot === 'active')).length >= c.inPlay; if ('have' in c) return c.have.every(n => t.mons(e.seat).some(m => sameName(plain(t, m.card), n))); if ('early' in c) return t.early() && !(c.second && t.opening()); if ('stadium' in c) return c.mine ? stadium(t).some(q => q.owner === e.seat) : t.stadium() === c.stadium
  if ('hand' in c) { const n = t.pile(c.who ? opponents(e, t)[0] : e.seat, 'hand').length; return c.most ? n <= c.hand : c.least ? n >= c.hand : n === c.hand } if ('energyInPlay' in c) return t.mons(e.seat).reduce((n, m) => n + countUnits(unitsOn(t, m.card), c.type), 0) >= c.energyInPlay
  if ('coins' in c) {
    if (c.nth !== undefined) return c.coins === 'heads' ? e.tosses?.[c.nth - 1] === true : e.tosses?.[c.nth - 1] === false
    return { 'one heads': e.heads === 1, heads: e.heads > 0, tails: tails > 0 && !e.heads, 'all heads': !tails && e.heads > 0, 'all tails': !e.heads, 'any tails': tails > 0 }[c.coins]
  }
  if ('extraEnergy' in c) { const units = attackerUnits(e, t); return spare(units, e.hit!.cost, c.type) >= c.extraEnergy && (c.also ?? []).every(q => spare(units, e.hit!.cost, q.type) >= q.n) }
  const [foe] = opponents(e, t); if ('hands' in c) { const [a, b] = [e.seat, foe].map(q => t.pile(q, 'hand').length); return c.hands === 'more' ? a > b : a === b }
  if ('prizes' in c && (c.prizes === 'you are ahead' || c.prizes === 'level')) { const [a, b] = [e.seat, foe].map(q => t.prizes(q).left); return c.prizes === 'level' ? a === b : a < b }
  if ('atLeast' in c) return t.prizes(c.prizes === 'you' ? e.seat : foe).left >= c.atLeast
  if ('atMost' in c) { const { left } = t.prizes(c.prizes === 'you' ? e.seat : foe); return left > 0 && (c.exactly ? left === c.atMost : left <= c.atMost) } if ('prizes' in c) return t.prizes(e.seat).left - t.prizes(foe).left >= (('least' in c ? c.least : undefined) ?? 1)
  if ('cards' in c) return t.pile(c.zone.who === 'opponent' ? opponents(e, t)[0] : e.seat, c.zone.zone as 'deck' | 'hand' | 'discard').filter(q => fitsCard(c.of, q, t)).length >= c.cards
  if ('printedAs' in c) return targets(e, c.on, t).some(q => fitsCard(c.printedAs, q, t))
  if ('prizesTogether' in c) { const n = [e.seat, foe as number].reduce((k: number, q) => k + t.prizes(q).left, 0); return c.most ? n <= c.prizesTogether : n === c.prizesTogether }
  if ('milled' in c) return t.seats().flatMap(q => t.pile(q, 'discard')).some(q => e.milled?.includes(q.id) && c.milled.some(k => milledCard(k, q, t))); if ('found' in c) return (c.shown ? t.pile(e.seat, 'deck').filter(q => e.looked.includes(q.id)) : t.pile(foe, 'hand')).some(q => c.found.some(k => fitsCard(k, q, t)))
  if ('lostCards' in c) return t.lying(c.who === 'opponent' ? opponents(e, t)[0] : e.seat, LOST).filter(q => fitsCard(c.of, q, t)).length >= c.lostCards
  if ('turned' in c) return t.seats().flatMap(s => t.lying(s, PRIZES)).some(q => e.turned?.includes(q.id) && c.turned.some(k => fitsCard(k, q, t)))
  if ('prizesUp' in c) { const seat = c.prizesUp === 'you' ? e.seat : opponents(e, t)[0]; return seat !== undefined && t.lying(seat, PRIZES).every(q => q.up) }
  if ('burnt' in c) return !!e.burnt?.some(u => fitsUnit(u, c.burnt))
  if ('sameType' in c) {
    const types = (m: Mon, filter?: Kind) => targets(e, m, t).flatMap(q => t.attached(q).filter(k => !k.under && (!filter || fitsCard(filter, k, t))).flatMap(q => given(t, q).units))
    if (c.itself) { const l = targets(e, c.sameType, t); return types(c.on, c.of).some(type => l.some(q => fitsNow({ is: 'pokemon', type }, q, t))) }
    return types(c.on, c.of).some(u => types(c.sameType).includes(u))
  }
  if (!('on' in c)) return false
  if ('attached' in c) return targets(e, c.on, t).some(q => t.attached(q).some(k => !k.under && t.laid(k) && fitsCard(c.attached, k, t)))
  return targets(e, c.on, t).some(q => {
    if ('weak' in c) { const [foe] = targets({ ...e, hit: undefined }, { side: 'opponent', at: 'active' }, t), theirs = lasting(blankOf(q), q, t, ['no weakness', 'weakness is']), foeTypes = foe ? field(face(t, foe), 'type').split('/').filter(Boolean) : [], w = theirs.some(x => x.effect.rule === 'no weakness' && (!x.effect.weak || foeTypes.includes(TYPES[x.effect.weak]))) ? '' : weaknessText(face(t, q), theirs.map(x => x.effect)); return c.weak === 'any' ? /\d/.test(w) : !!foe && weakTo({ to: face(t, q), theirs }, face(t, foe)) }
    if ('carries' in c) return stuck(t, q, { n: 1, of: [c.carries] }).length > 0
    if ('grew' in c) { const below = stagesUnder(t, q).at(-1), from = t.grew(q) && (c.grew === true || (!!below && sameName(plain(t, below), c.grew))); if (!from || !('had' in c)) return from; return (t.marks(q) as { rule?: string; under?: string; which?: string[] }[]).some(f => f.rule === 'was' && f.under !== undefined && !!f.which?.includes(c.had!) && (c.grew === true || sameName(f.under, c.grew))) };
    if ('resists' in c) { const r = resistanceText(face(t, q), lasting(blankOf(q), q, t, ['resistance is']).map(x => x.effect)); return c.resists === 'any' ? /\d/.test(r) : r.includes(TYPES[c.resists]) }
    if ('life' in c) { const [o] = targets(e, c.than, t); if (!o) return false; const [a, b] = [remains(q, t), remains(o, t)]; return c.life === 'less' ? a < b : c.life === 'more' ? a > b : a === b }
    if ('fare' in c) { const n = fare(blankOf(q), t); return c.least ? n >= c.fare : n === c.fare }
    if ('was' in c) return c.was === 'moved up' ? (c.last ? t.roseLast(q) : t.rose(q)) : c.was === 'healed' ? t.healed(q) : c.active ? pastHits(t, opponents(e, t)[0], lineage(t, q)).some(n => n.active && n.n > 0) : t.hitBefore(q) > 0
    if ('under' in c) return t.attached(q).some(k => k.under && sameName(plain(t, k), c.under)); if ('fresh' in c) return t.fresh(q); if ('fuelled' in c) return stuck(t, q, { n: 1, of: [c.fuelled] }).length > 0
    if ('skilled' in c) return text(t, q).lines.some(l => l.kind === 'ability' && l.name === c.skilled && !hushed(q, l.label, l.name, false, t))
    if ('colours' in c) return new Set(t.attached(q).filter(k => !k.under && fitsCard({ is: 'energy', basic: true }, k, t)).map(k => given(t, k).units.join())).size >= c.colours
    if ('others' in c) return t.attached(q).some(k => !k.under && k.id !== e.card && fitsOn({ is: 'energy', special: true }, k, t))
    if ('stuck' in c) return t.attached(q).some(k => !k.under && sameName(plain(t, k), c.stuck))
    if ('counters' in c) return c.least ? harm(t, q) >= c.counters * 10 : harm(t, q) === c.counters * 10
    if ('fuel' in c) { const [a, b] = [q, targets(e, { who: 'defending' }, t)[0]].map(k => (k ? unitsOn(t, k).length : 0)); return c.fuel === 'less' ? a < b : a === b }
    if ('hp' in c) { const n = harm(t, q); return c.hp === 'full' ? !n : (capacity(q, t) || Infinity) - n <= c.hp } if ('without' in c) return c.without === 'damage' ? !harm(t, q) : !unitsOn(t, q).length; if ('units' in c) return c.exact ? countUnits(unitsOn(t, q), c.type) === c.units : countUnits(unitsOn(t, q), c.type) >= c.units
    if ('is' in c) return c.is.some(k => fitsNow(k, q, t)); if ('at' in c) return (t.mons(q.holder).find(m => m.card.id === q.id)?.slot === 'active') === (c.at === 'active'); if (!('has' in c)) return false
    if (c.has === 'damage') return harm(t, q) > 0; if (c.has === 'energy') return c.basic ? stuck(t, q, { n: 1, of: [{ is: 'energy', basic: true, ...(c.type ? { type: c.type } : {}) }] }).length > 0 : countUnits(unitsOn(t, q), c.type) > 0
    if (c.has === 'tool' || c.has === 'special energy') return stuck(t, q, { n: 1, of: [c.has === 'tool' ? { is: 'tool' } : { is: 'energy', special: true }] }).length > 0
    return (c.has === 'condition' ? SPECIAL : [c.has]).some(w => t.has(q, w))
  })
}
/** An attack that was used, as it is remembered for a few turns. */
interface Used { kind: 'attack'; id: string; print: { name: string; fields: Record<string, string> }; attack: Attack; /** What it was aimed at, if anything. */ to?: string | null }
/** What an attack did to one Pokémon. */
interface Hit { kind: 'hit'; id: string; n: number; active: boolean; move?: string }
/** A Special Condition that an attack gave to one Pokémon. */
interface StruckCondition { kind: 'condition'; id: string; which: Special[] }
/** A card that retreated, by the player whose turn it was. */
interface Retreat { kind: 'retreat'; id: string }
/** Prize cards taken by a player in a turn. */
interface Took { kind: 'took'; n: number }
type Note = Used | Hit | StruckCondition | Retreat | Took
const lastNotes = (t: PlayTable, seat: number): Note[] => (t.lastTurn(seat) as Note[]).filter(n => n && typeof n === 'object' && 'kind' in n)
const usesOf = (t: PlayTable, seat: number): Used[] => lastNotes(t, seat).filter((n): n is Used => n.kind === 'attack')
/** This card and the cards it evolved from, as long as it stayed in play. */
const lineage = (t: PlayTable, q: GameCard): string[] => [q.id, ...t.attached(q).filter(k => k.under).map(k => k.id)]
const pastHits = (t: PlayTable, seat: number, ids: string[]): Hit[] => lastNotes(t, seat).filter((n): n is Hit => n.kind === 'hit' && ids.includes(n.id))
/** Whether one of theirs used an attack in their turn before this one. A Pokémon that evolved since is still the same one. */
function recalls(e: Effect, c: Extract<Test, { recent: unknown }>, t: PlayTable): boolean {
  const [me] = targets(e, { who: 'this' }, t), mine = me && (!t.fresh(me) || t.grew(me)) ? lineage(t, me) : []
  return usesOf(t, e.seat).some(u => (!c.move || u.attack.name === c.move) && (c.recent === 'this' ? mine.includes(u.id) : fits(c.recent, u.print) && !(c.other && mine.includes(u.id))))
}
/** Whether a card attacked, was attacked, or was hit in the turn before. */
function lastAttack(e: Effect, c: Extract<Test, { lastAttack: unknown }>, t: PlayTable, q: GameCard): boolean {
  const seat = c.by === 'you' ? e.seat : opponents(e, t)[0], notes = lastNotes(t, seat), ids = lineage(t, q)
  if (c.lastAttack === 'did') return notes.some(n => n.kind === 'attack' && ids.includes(n.id) && (!c.move || n.attack.name === c.move))
  const hits = notes.filter((n): n is Hit => n.kind === 'hit' && ids.includes(n.id) && (!c.damaged || n.n > 0) && (!c.active || n.active) && (!c.move || n.move === c.move))
  if (hits.length) return true
  if (c.damaged || c.active) return false
  return notes.some(n => n.kind === 'attack' && typeof n.to === 'string' && ids.includes(n.to) && (!c.move || n.attack.name === c.move))}
const SPECIAL: Special[] = ['asleep', 'burned', 'confused', 'paralyzed', 'poisoned']
/** What attacks before have left. It is over when the one with this bond has left its place, and those that no effects of attacks reached are spared. */
type Kept = Lasting & { bond?: string; spares?: string[]; /** An attack said so. */ hit?: true }
const bound = (q: Kept, t: PlayTable) => !q.bond || t.all().some(c => t.marks(c).some(m => (m as { tie?: string }).tie === q.bond))
interface Lasts { effect: Lasting; why: string; /** By what it counts only once, see `Always`. */ once?: string; ability?: boolean; /** It comes from a Pokemon Power (Poke-Power, Pokemon Power or Poke-Body). */ power?: boolean; /** The Pokémon whose text it is, or that has the card. */ host?: string; /** The card itself. */ card?: string }
const plain = (t: PlayTable, c: GameCard) => withCopy(t, c, t.print(c)).name.replace(/ \([^()]*\)$/, '')
/** Whether this card is hit by what an effect says about a group on one side, also when it is in a hand or discard pile. */
const offPlay = (effect: Lasting, on: Mon, as: Effect, c: GameCard, t: PlayTable) => {
  if (effect.rule !== 'no abilities' || !effect.everywhere || !('side' in on) || on.at || typeof on.pick === 'number') return false
  if (!lies(t, c) || !IS.pokemon(field(t.print(c), 'stage'), field(t.print(c), 'hp'))) return false
  if (!(on.side === 'both' || (on.side === 'you') === (c.holder === as.seat))) return false
  const { side: _, pick: __, of, ...kind } = on
  return fitsCard(kind, c, t) && (!of || of.some(k => fitsCard(k, c, t)))
}
const reaches = (as: Effect, on: Mon, effect: Lasting, c: GameCard, t: PlayTable) => targets(as, on, t).some(q => q.id === c.id) || offPlay(effect, on, as, c, t)
/** Whether Stadiums do nothing to this Pokémon. */
const stadiumProof = (c: GameCard, t: PlayTable) => t.all().some(q => !q.under && always(q, t).some(l => l.effect.rule === 'no stadium effects')) && lasting(blankOf(c), c, t, ['no stadium effects']).length > 0
/** What Stadiums change about attached cards is not done to the Pokémon itself. */
const ON_CARDS: Lasting['rule'][] = ['energy gives', 'energy is', 'cards stay', 'no tools']
/** Whether what is being carried out is the effect of a Stadium that does nothing to this one. */
/** Not even what its own player plays does anything to it. */
const shuns = (e: Effect, c: GameCard, t: PlayTable) => { const by = e.hit || e.power ? undefined : t.all().find(q => q.id === e.card); return !!by && lasting(blankOf(c), c, t, ['no card effects']).some(({ effect: f }) => f.rule === 'no card effects' && 'on' in f && f.both && f.of.some(k => fitsCard(k, by, t))) }
const stadiumSpares = (e: Effect, c: GameCard, t: PlayTable) => shuns(e, c, t) || !e.hit && stadium(t).some(q => q.id === e.card) && stadiumProof(c, t)
/** What is true for a card for now: from attacks before, and from what is in play and always counts. */
/** Of several copies that count only once, the one that adds the most damage does. */
function better(out: Lasts[], l: Always, as: Effect, from: GameCard, t: PlayTable) {
  const had = out.find(q => q.once === l.once), f = had?.effect; if (f?.rule !== 'deals more' || l.effect.rule !== 'deals more' || typeof f.n !== 'number') return
  const n = number(as, l.effect.n, t); if (n > f.n) Object.assign(had!, { effect: { ...l.effect, n }, host: as.by, card: from.id })
}
function lasting(e: Effect, c: GameCard, t: PlayTable, only?: Lasting['rule'][], /** Leaves out abilities. */ cards = false): Lasts[] {
  const once = new Set<string>()
  const out: Lasts[] = (t.marks(c) as Kept[]).filter(q => bound(q, t)).filter(q => !only || only.includes(q.rule)).map(effect => ({ effect: 'n' in effect && typeof effect.n === 'object' && effect.rule === 'deals more' && effect.unspent && e.hit ? { ...effect, n: number(e, effect.n, t) } : effect, why: 'something before' }))
  for (const s of t.standing()) { const effect = s.effect as Kept; if (bound(effect, t) && !effect.spares?.includes(c.id) && (only ? only.includes(effect.rule) : !ASIDE.includes(effect.rule)) && 'on' in effect && reaches({ ...e, seat: s.seat, by: s.by }, effect.on, effect, c, t)) out.push({ effect, why: s.why, host: s.by }) }
  for (const from of t.all()) if (!from.under) for (const l of always(from, t)) {
    if (only ? !only.includes(l.effect.rule) : ASIDE.includes(l.effect.rule)) continue
    const seat = sideOfLine(from, l, from.holder, t); if (seat === null) continue
    const effect = l.effect, on = 'on' in effect ? effect.on : null, host = t.host(from), as: Effect = { ...e, seat, by: from.id }
    if (!on || ('who' in on ? !(on.who === 'this' ? from.id === c.id : on.who === 'defending' ? targets(as, { side: 'opponent', at: 'active' }, t).some(q => q.id === c.id) : on.who === 'attached' && from.on === c.id && fitsNow((({ who: _, ...kind }) => kind)(on), c, t)) : !reaches(as, on, effect, c, t)) || l.needs && !holdsTrue({ ...as, by: host.id }, l.needs, t) || l.weak && l.weak.some(w => t.has(host, w))) continue
    if (!ON_CARDS.includes(effect.rule) && isStadium(t, from) && stadiumProof(c, t)) continue
    // While it is worked out who has abilities, only what takes them away is looked at once more. Two of them would ask each other for ever.
    const silences = effect.rule === 'no abilities'; if (l.ability && (cards || (silences || !asPrinted) && hushed(from, l.label, l.name, silences, t) || from.holder !== c.holder && untouched(c, t))) continue
    if (l.once) { if (once.has(l.once)) { better(out, l, { ...as, by: host.id }, from, t); continue } once.add(l.once) }
    out.push({ ...(l.once ? { once: l.once } : {}), host: host.id, card: from.id, effect: 'n' in effect && typeof effect.n !== 'string' ? { ...effect, n: number({ ...as, by: host.id, ...(effect.rule === 'deals more' ? { attacker: c.id } : {}) }, effect.n, t) } : effect, ability: l.ability, ...(l.ability && /Power|Body/.test(l.label) ? { power: true } : {}), why: plain(t, from) })
  }
  const turned: Special[] = ['asleep', 'confused', 'paralyzed'], affected = (x: GameCard, mode: true | 'turned') => (mode === 'turned' ? turned : SPECIAL).some(w => t.has(x, w))
  return out.filter(({ effect }) => {
    const mode = 'unlessSpecial' in effect ? effect.unlessSpecial : undefined; if (mode === undefined) return true
    if ('unlessSpecialOn' in effect && effect.unlessSpecialOn) { const x = t.all().find(k => k.id === effect.unlessSpecialOn); return !x || !affected(x, mode) }
    return !affected(c, mode)
  })
}
/** What cards in play say with this rule, and nothing keeps them from it. */
const inForce = <R extends Lasting['rule']>(rule: R, t: PlayTable): { f: Extract<Lasting, { rule: R }>; owner: number; why: string }[] => t.all().filter(c => !c.under).flatMap(c => {
  const host = t.host(c)
  return always(c, t).flatMap(l => l.effect.rule !== rule || l.ability && hushed(c, l.label, l.name, false, t) || l.weak?.some(w => t.has(host, w)) || l.needs && !holdsTrue({ ...blankOf(c), by: host.id }, l.needs, t) ? [] : [{ f: l.effect as Extract<Lasting, { rule: R }>, owner: c.holder, why: plain(t, c) }])
})
/** A lasting rule that keeps effects away from a player, and with `hand` from their hand too. */
type PlayerShield = { rule: 'no card effects'; who: 'you' | 'opponent' | 'both'; hand?: true; of: Kind[]; attack?: true; fromHand?: true; clear?: true }
const otherSeat = (seat: number, t: PlayTable) => t.seats().find(s => s !== seat) ?? seat
/** Every rule in play or left for a while that keeps effects away from a player or their hand. */
function playerShields(t: PlayTable): { f: PlayerShield; owner: number; why: string }[] {
  const out: { f: PlayerShield; owner: number; why: string }[] = []
  for (const s of t.standing()) { const f = s.effect as Partial<PlayerShield>; if (f.rule === 'no card effects' && !('on' in f)) out.push({ f: f as PlayerShield, owner: s.seat, why: s.why }) }
  for (const c of t.all()) if (!c.under) {
    const host = t.host(c)
    for (const l of always(c, t)) {
      const f = l.effect as Partial<PlayerShield>; if (f.rule !== 'no card effects' || 'on' in f) continue
      if (l.ability && hushed(c, l.label, l.name, false, t) || l.weak?.some(w => t.has(host, w)) || l.needs && !holdsTrue({ ...blankOf(c), by: host.id }, l.needs, t)) continue
      const owner = sideOfLine(c, l, c.holder, t); if (owner === null) continue
      out.push({ f: f as PlayerShield, owner, why: plain(t, c) })
    }
  }
  return out
}
/** Whether what this effect does to that player, or to their hand, does nothing. */
function playerSafe(e: Effect, seat: number, hand: boolean, t: PlayTable): boolean {
  const attack = !!e.hit, byId = attack ? (e.by ?? e.card) : e.card
  const src = byId ? t.all().find(c => c.id === byId) ?? cardOf(t, byId) : undefined
  for (const { f, owner } of playerShields(t)) {
    const prot = f.who === 'you' ? [owner] : f.who === 'opponent' ? [otherSeat(owner, t)] : t.seats()
    if (!prot.includes(seat)) continue
    if (hand && !f.hand) continue
    if (f.attack ? !attack : attack || e.power) continue
    if (e.seat === seat) continue
    if (f.fromHand && !e.fromHand) continue
    if (!src || !f.of.some(k => fits(k, t.print(src)))) continue
    return true
  }
  return false
}
/** Says that an effect does nothing to a player we protect, and answers whether it was kept away. */
const keptOff = (e: Effect, seat: number, hand: boolean, t: PlayTable): boolean => {
  if (!playerSafe(e, seat, hand, t)) return false
  t.say(seat, `: the effect does nothing to ${hand ? 'them or their hand' : 'them'}`); return true
}
/** Whose player or hand an effect that lasts is about, by the one whose effect it is. */
function effectSeats(f: unknown, source: number, t: PlayTable): number[] {
  if (!f || typeof f !== 'object' || 'on' in f) return []
  const { who } = f as { who?: Who }; if (who === undefined) return []
  const other = otherSeat(source, t)
  return who === 'you' ? [source] : who === 'opponent' ? [other] : [source, other]
}
/** Whether a non-Colorless Energy of another player goes to its owner's hand instead of the discard pile. */
function returnsEnergy(e: Effect, t: PlayTable, id: string): boolean {
  const rules = inForce('returns energy', t); if (!rules.length) return false
  const card = t.all().find(c => c.id === id); if (!card || !card.on || card.owner === e.seat) return false
  const units = given(t, card).units; if (!units.length || units.every(u => u === 'C')) return false
  const kind = e.attacked ? 'attack' : e.power ? (e.pokePower ? 'power' : 'ability') : 'trainer'
  return rules.some(q => q.f.sources.includes(kind as 'attack' | 'power' | 'trainer'))
}
/** Shows the cards of a hand that everybody may see and that nobody was told about yet. */
function showHands(t: PlayTable) {
  const seats = new Set(inForce('hand shown', t).flatMap(q => t.seats().filter(s => s !== q.owner))), had = (t.kept('shown-hands') ?? {}) as Record<string, string[]>; if (!seats.size && !Object.keys(had).length) return
  const now = Object.fromEntries([...seats].map(s => [s, t.pile(s, 'hand').map(c => c.id)])); for (const s of seats) { const fresh = now[s].filter(id => !had[s]?.includes(id)); if (fresh.length) t.expose(s, 'hand', fresh) }
  t.keep('shown-hands', seats.size ? now : undefined)
}
/** A Pokémon that became a Tool takes the place of one. */
export const countsAs = (c: GameCard, t: PlayTable) => (tooled(t).includes(c.id) ? 'tool' : null)
/** Whether a face-down card in play counts as a Pokémon in play by its marks. */
export const faceDownMon = (c: GameCard, t: PlayTable) => (t.marks(c) as Partial<Lasting>[]).some(q => q.rule === 'face down' || q.rule === 'counts as basic')
/** Before a card in play changes: what it says may turn it face up first. False if it is not there any more. */
export const beforeEvolve = (c: GameCard, what: 'evolve', t: PlayTable) => what !== 'evolve' || revealDown(c, t)
/** Whether abilities of the other player may answer when this card was played. */
export const heeds = (card: { fields: Record<string, string> }) => IS.supporter(field(card, 'stage'), '')
/** Whether a card that was just played comes to nothing: whoever plays it flips a coin for each text that asks for one, until one shows tails. */
export function foiled(seat: number, card: { name: string; fields: Record<string, string> }, t: PlayTable): 'counts' | 'free' | null {
  const all = [...t.standing().flatMap(s => { const f = s.effect as Lasting; return f.rule === 'plays need heads' ? [{ f, owner: s.seat, why: s.why }] : [] }), ...inForce('plays need heads', t)]
  for (const { f, owner, why } of all) if (owner !== seat && f.of.some(k => fits(k, card)) && !toss(t, seat, 1, why).heads) return f.spared ? 'free' : 'counts'
  for (const { f, owner } of inForce('plays are discarded', t)) if (f.who === 'both' || (f.who === 'you') === (owner === seat)) if (f.of.some(k => fits(k, card))) { if (f.stadium) t.discardStadium(); return f.spared ? 'free' : 'counts' }
  // The card is one that is not carried out by an effect of its text, such as a Tool: its flip is here, as there is no effect to wait for the price.
  if (IS.trainer(field(card, 'stage'), '') && !IS.stadium(field(card, 'stage'), '')) {
    const play = playable(textOf(card).lines)
    if (!play) for (const { f } of inForce('plays flip', t)) if (f.of.some(k => fits(k, card)) && !toss(t, seat, 1, card.name.replace(/ \([^()]*\)$/, '')).heads) { t.say(seat, `: ${card.name.replace(/ \([^()]*\)$/, '')} can't be played`); return 'free' }
  }
  return null
}
/** Whether every coin that somebody flips now is tails, by what a card says. */
function tailsOnly(seat: number, t: PlayTable): boolean {
  const hits = (f: Lasting, owner: number) => f.rule === 'treat as tails' && (f.who === 'both' || (f.who === 'you') === (owner === seat)) && (!f.own || t.whose() === seat)
  if (t.standing().some(s => { const f = s.effect as Lasting; return f.rule === 'treat as tails' && hits(f, s.seat) })) return true
  for (const c of t.all()) {
    if (c.under) continue
    const host = t.host(c), e: Effect = { ...blank(c.holder, c, '', 0), seat: c.holder, by: host.id }
    for (const l of always(c, t)) {
      if (l.effect.rule !== 'treat as tails' || !hits(l.effect, c.holder)) continue
      if (l.ability && hushed(c, l.label, l.name, false, t) || l.weak?.some(w => t.has(host, w)) || l.needs && !holdsTrue(e, l.needs, t)) continue
      return true
    }
  }
  return false
}
/** Flips coins for a step or a rule, showing tails when a card says so. */
const coinChoice = (seat: number, t: PlayTable) => t.standing().some(s => s.seat === seat && (s.effect as Lasting).rule === 'choose coin')
/** Whether the attacker chooses the first coin that the attack needs heads for. */
const headsChoice = (e: Effect, t: PlayTable) => { const [by] = targets(e, { who: 'this' }, t); return !!by && lasting(e, by, t).some(q => q.effect.rule === 'attacks need heads') && coinChoice(e.seat, t) }
const toss = (t: PlayTable, seat: number, n: number | 'until tails' | 'until heads', why: string, as?: 'heads' | 'tails', e?: Effect) => {
  const r = t.flip(seat, n, why, as ?? (tailsOnly(seat, t) ? 'tails' : undefined))
  // A card on the attacking Pokemon may say what a tail does for them at the end of their turn.
  if (e?.attacked && seat === e.seat && r.heads < r.coins && !e.tails) { e.tails = true; const by = attackerOf(e, t); for (const { effect: f, why } of by ? lasting(e, by, t, ['tails draw']) : []) if (f.rule === 'tails draw') t.stand(e.seat, 0, { rule: 'at turn end', steps: [{ do: 'draw', n: f.n }] }, why) }
  return r
}
/** Whether every tail for this attack counts as heads, by what a card says. */
function headsFor(e: Effect, t: PlayTable): boolean {
  const attack = e.hit?.name, by = attack && e.by ? t.all().find(c => c.id === e.by) : undefined
  return !!by && !!attack && lasting(e, by, t, ['treat as heads']).some(({ effect: f }) => f.rule === 'treat as heads' && (!f.attack || f.attack === attack))
}
/** How much damage a Pokémon can take, with all that changes it, or 0 if that is not printed. */
export function capacity(c: GameCard, t: PlayTable): number {
  const n = Number(field(withCopy(t, c, t.print(c)), 'hp')) || 0; if (!n) return 0
  const l = lasting({ ...blank(c.holder, c, '', 0), by: c.id }, c, t, HP).map(q => q.effect), sure = (q: Lasting) => ('n' in q && typeof q.n === 'number' ? q.n : 0), fixed = l.find(q => q.rule === 'hp becomes'), liked = l.find(q => q.rule === 'hp like'), like = liked ? targets({ ...blank(c.holder, c, '', 0), by: c.id }, liked.like, t)[0] : undefined, base = liked ? (like ? Number(field(t.print(like), 'hp')) || n : n) : fixed ? sure(fixed) : n
  return Math.max(1, base + l.reduce((k, q) => k + (q.rule === 'hp changes' ? sure(q) : 0), 0))
}
/** How many Prize cards a Pokémon gives when it is Knocked Out, by the text printed on it. */
export function prizesIn(text: string): number {
  return /If this (card|Pokemon) is Knocked Out, your opponent can't take any Prize/.test(text) ? 0 : Number(/When [^.|]*Knocked Out, your opponent takes (\d) Prize/.exec(text)?.[1] ?? 1)
}
/** How many Prize cards are taken for a Pokémon, when `n` is printed on it. `by` is whoever beat it with an attack. */
export function spoils(c: GameCard, by: GameCard | null, n: number, t: PlayTable): number {
  // A card that is another one gives up the Prize cards of that one, as its text says.
  const copy = becomeOf(t, c)
  let out = copy ? prizesIn(field(copy.print, 'text')) : n
  for (const { effect: f, why, host, ability } of lasting({ ...blank(c.holder, c, '', 0), by: c.id }, c, t, ['prizes'])) {
    if (f.rule !== 'prizes' || !out || f.attack && !by || f.mine && host !== by?.id || f.foe && by?.holder === c.holder || f.game && t.done(c.holder, `prizes ${f.game}`) || f.from && !f.from.some(k => fitsNow(k, by!, t))) continue
    if (f.coin && !toss(t, t.all().find(q => q.id === host)?.holder ?? c.holder, 1, why).heads) continue
    const now = f.n === 'none' ? 0 : Math.max(0, out + f.n); if (now !== out) t.say(c.holder, `: ${now} Prize card${now === 1 ? '' : 's'} instead of ${out} for ${plain(t, c)}, because of ${why}`); if (f.game && now !== out) t.mean(c.holder, `prizes ${f.game}`); out = now
    const look = ability ? stoppers(t) : []; if (look.length) t.say(c.holder, `: look at ${look.join(' and ')}, whose text may change that`)
  }
  for (const { effect: f, why, host } of lasting({ ...blank(c.holder, c, '', 0), by: c.id }, c, t, ['when knocks out'])) {
    if (f.rule !== 'when knocks out' || f.attack && !by || f.mine && host !== by?.id) continue
    const card = t.all().find(q => q.id === host), seat = card?.holder ?? c.holder, e: Effect = { seat, card: host ?? '', name: why, text: '', step: 0, heads: 0, coins: 0, did: false, looked: [], todo: entries(seat, f.steps), stays: true }
    run(e, t)
  }
  if (out > 0 && prizeTo(c, by, t) !== 'discard') { const taker = t.seats().find(s => s !== c.holder); if (taker !== undefined) { const n = Math.min(out, t.prizes(taker).left); if (n > 0) t.note(taker, { kind: 'took', n } satisfies Took) } }
  return out
}
/** Where the Prize cards for a Pokémon go, if not into the hand of the player who takes them. `by` is whoever beat it with an attack. */
export function prizeTo(c: GameCard, by: GameCard | null, t: PlayTable): 'discard' | 'lost' | null {
  for (const { effect: f, card } of lasting({ ...blank(c.holder, c, '', 0), by: c.id }, c, t, ['prize goes'])) {
    if (f.rule !== 'prize goes' || f.attack && !by || f.foe && by?.holder === c.holder || card === c.id) continue
    return f.to
  }
  return null
}
/** Who chooses the next Active Pokémon of a player whose Active Pokémon was beaten, if somebody else does. */
export function heirsBy(seat: number, t: PlayTable): number | null {
  for (const { card, slot: _ } of t.seats().filter(s => s !== seat).flatMap(s => t.mons(s))) for (const { effect: f, why, host } of lasting(blankOf(card), card, t, ['names the next'])) if (f.rule === 'names the next' && (host ?? card.id) === card.id && toss(t, card.holder, 1, why).heads) return card.holder
  return null
}
/** Where a card that is beaten in play goes, and what is attached to it, if not to the discard pile. */
export function departs(c: GameCard, by: GameCard | null, t: PlayTable): { card?: 'discard' | 'lost' | 'deck'; attached?: 'discard' | 'lost' | 'deck'; free?: true } | null {
  for (const { effect: f, why } of lasting(blankOf(c), c, t, ['slips away'])) if (f.rule === 'slips away' && toss(t, c.holder, 1, why).heads) return { card: 'deck', attached: 'deck', free: true }
  const lost = lasting({ ...blank(c.holder, c, '', 0), by: c.id }, c, t, ['lost']).flatMap(({ effect: f, host }) => (f.rule === 'lost' && (!f.attack || !!by) && (!f.mine || host === by?.id) ? [f] : []))
  return lost.length ? { card: 'lost', attached: lost.some(f => f.with) ? 'lost' : 'discard' } : null
}
/** What happens at the end of a turn, before anything happens between turns: what an attack before leaves for later, and abilities used then. */
export function ending(t: PlayTable): Effect | undefined {
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) {
    const l = lasting(blankOf(c), c, t, ['befalls'])
    for (let i = 0; i < l.length; i++) {
      const f = l[i].effect; if (f.rule !== 'befalls') continue
      const key = `${c.id} befall ${i}`; if (t.used(key)) continue
      t.use(key)
      if (f.what === 'knocked out') t.beat(c); else if (f.what === 'discarded') t.leave(c, 'discard'); else if (!immune(blankOf(c), c, f.what, t)) t.afflict(c, f.what)
      if (f.what === 'knocked out' || f.what === 'discarded') break
    }
  }
  // Cards that were set aside come back into the hand of their player at the end of the turn that was named.
  for (const s of t.standing()) {
    const f = s.effect as { rule?: string; seat?: number; ids?: string[] }
    if (f.rule !== 'set aside back' || !f.ids?.length || t.whose() === s.seat) continue
    const key = `${s.seat} set aside ${f.ids.join()}`; if (t.used(key)) continue; t.use(key)
    const got = t.unstow(f.seat ?? s.seat, f.ids); if (got) t.say(f.seat ?? s.seat, `: puts ${got === 1 ? 'a card' : `${got} cards`} back into their hand`)
  }
  // What an attack put face down is turned face up, and what it was treated as ends.
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) for (const { effect: f } of lasting(blankOf(c), c, t, ['turns up'])) {
    if (f.rule !== 'turns up') continue
    const q = t.attached(c).find(x => x.id === f.card); if (!q) continue
    const key = `${c.id} turns up ${q.id}`; if (t.used(key)) continue; t.use(key)
    t.turnCard(q, true); t.unmark(c, effect => { const x = effect as { card?: string; rule?: string }; return x.card === q.id && (x.rule === 'turns up' || x.rule === 'energy gives') })
  }
  // A condition that was asked for earlier removes damage at the end of this turn.
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) for (const { effect: f } of lasting(blankOf(c), c, t, ['heal later'])) if (f.rule === 'heal later' && !t.used(`${c.id} heal later`)) { t.use(`${c.id} heal later`); t.heal(c, f.n) }
  // An Energy goes at the end of the turn, chosen by the one who used the attack, while the Pokémon it was on is in play.
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) for (const { effect: f } of lasting(blankOf(c), c, t, ['strip later'])) {
    if (f.rule !== 'strip later' || f.seat === undefined || t.used(`${c.id} strip later`)) continue
    t.use(`${c.id} strip later`)
    const e: Effect = { ...blank(f.seat, c, plain(t, c), 0), by: t.host(c).id, hit: { to: c.id, cost: [], name: '', n: 0, ignore: [], done: 0 } }
    e.todo = entries(f.seat, [{ do: 'strip', take: [{ n: 1, of: [{ is: 'energy' }] }], from: { who: 'defending' } }])
    if (!run(e, t)) return e
  }
  // Damage counters go on the Benched Pokemon of the opponent at the end of the turn, if this one is still Active, chosen by the one who used the attack.
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) for (const { effect: f } of lasting(blankOf(c), c, t, ['bench later'])) {
    if (f.rule !== 'bench later' || f.seat === undefined || t.used(`${c.id} bench later`)) continue
    t.use(`${c.id} bench later`)
    if (!t.mons(c.holder).some(m => m.card.id === c.id && m.slot === 'active')) continue
    const e: Effect = { ...blank(f.seat, c, plain(t, c), 0), by: t.host(c).id }
    e.todo = entries(f.seat, [{ do: 'counters', n: f.n, on: { side: 'opponent', at: 'bench', pick: 1 } }])
    if (!run(e, t)) return e
  }
  const turn = t.whose(); if (turn === null) return
  for (const c of t.all()) if (c.on) for (const l of text(t, c).lines) {
    if (l.kind === 'spent' && t.used(`${t.host(c).id} ${l.if}`)) shed(c.id, t)
    if (l.kind === 'ability' && l.fades && turn !== c.holder && tooled(t).includes(c.id)) shed(c.id, t)
    if (l.kind === 'leaves' && l.after && (turn === c.holder) === (l.after === 'your turn')) { const host = t.host(c); if (l.to === 'hand' && host && t.mons(c.holder).some(m => m.card.id === host.id)) t.move(c.holder, [c.id], 'hand'); else if (l.to !== 'hand') shed(c.id, t) }
  }
  for (const c of t.all().filter(q => !q.under && !q.on)) {
    const lines = text(t, c).lines
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; if (l.kind !== 'ability' || l.when !== 'end' || !l.steps) continue
      if (l.turn ? (l.turn === 'mine') !== (c.holder === turn) : c.holder !== turn) continue
      const key = `${c.id} end ability ${i}`; if (t.used(key)) continue
      const p = { card: c, line: l, i, text: linesOf(t, c)[i].replace(/^[^:]*: ?/, '') }, e: Effect = { ...blank(c.holder, c, l.name, 0), by: c.id, ...(l.label === STADIUM ? {} : { power: true, ...(/^Pok[ée]mon Power|^Poke-Power/.test(l.label) ? { pokePower: true } : {}) }) }
      if (hinders(e, p, t)) continue
      t.use(key)
      if (l.steps[0]?.do === 'may' || l.cost) { Object.assign(e, { name: titled(t, p), text: p.text, todo: [{ as: c.holder, step: { do: 'use', line: i } }] }); return e }
      employ(e, p, t); return e
    }
  }
  // What is done at the end of this turn but needs a choice: it is asked before the turns between happen.
  for (const s of t.standing()) {
    const f = s.effect as { rule: string; steps?: Step[]; done?: true }
    if (f.rule !== 'at turn end' || s.seat !== turn || f.done || !f.steps || f.steps.every(quiet)) continue
    const e: Effect = { seat: s.seat, card: '', name: s.why, text: '', step: 0, heads: 0, coins: 0, did: false, looked: [], todo: entries(s.seat, f.steps), stays: true }
    if (!f.steps.some(q => works(e, q, t))) continue
    f.done = true; t.say(s.seat, `: ${s.why}`)
    return e
  }
  // What is done between turns but needs a choice: it is asked at the end of the turn, before the rest happens by itself.
  for (const c of t.all().filter(q => !q.under)) {
    const lines = text(t, c).lines, owner = t.seats().includes(c.holder) ? c.holder : c.owner
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; if (l.kind !== 'checkup' || !l.steps || l.steps.every(alone)) continue
      if (l.turn && l.turn !== 'each' && (turn === owner) !== (l.turn === 'mine')) continue
      const key = `${c.id} checkup ${i}`; if (t.used(key)) continue
      const name = plain(t, c), e: Effect = { ...blank(l.turn === 'each' ? turn : owner, c, name, 0), by: t.host(c).id }
      if (l.needs && (!tests(l.needs, { ability: true }) || !holdsTrue(e, l.needs, t)) || !can(l.steps, { ability: true, ...(c.on ? { tied: true as const } : {}) }) || !l.steps.some(s => works(e, s, t))) continue
      t.use(key); t.say(e.seat, `: ${name}`); e.todo = entries(e.seat, l.steps); return e
    }
  }
}
/** What cards in play do between turns, if nobody has to be asked for it. */
export function checkup(t: PlayTable, /** After the coins that may end a Special Condition: only what is about those that remain. */ remained = false) {
  if (!remained) for (const { card } of t.seats().flatMap(s => t.mons(s))) for (const { effect: f } of lasting(blankOf(card), card, t, ['hurts later'])) if (f.rule === 'hurts later') t.hurt(card, f.n * 10, 'from an attack before')
  if (!remained) for (const { card } of t.seats().flatMap(s => t.mons(s))) for (const { effect: f } of lasting(blankOf(card), card, t, ['marker'])) if (f.rule === 'marker' && f.flip) { const key = `${card.id} ${f.marker} flip`; if (t.used(key)) continue; t.use(key); const name = plain(t, card); t.say(card.holder, `: flips a coin for the ${f.marker} counter on ${name}`); if (!toss(t, card.holder, 1, `${f.marker} counter on ${name}`).heads) t.hurt(card, f.flip * 10, `from the ${f.marker} counter on ${name}`) }
  if (!remained) for (const s of t.standing()) { const f = s.effect as { rule: string; steps: Step[]; done?: true }; if (f.rule === 'at turn end' && s.seat === t.whose() && !f.done && f.steps.every(quiet)) { t.say(s.seat, `: ${s.why}`); const e: Effect = { seat: s.seat, card: '', name: s.why, text: '', step: 0, heads: 0, coins: 0, did: false, looked: [], todo: entries(s.seat, f.steps), stays: true }; run(e, t) } }
  const once = new Set<string>(), turn = t.whose()
  for (const c of t.all().filter(q => !q.under)) {
    const owner = t.seats().includes(c.holder) ? c.holder : c.owner
    for (const l of text(t, c).lines) {
      if ((l.kind === 'checkup' || l.kind === 'ability') && l.turn && (turn === null || (turn === owner) !== (l.turn === 'mine'))) continue
      if (JSON.stringify(l).includes('"remains":true') !== remained) continue
      if (l.kind !== 'checkup' && !(l.kind === 'ability' && l.when === 'checkup' && !l.cost) || !l.steps?.every(alone) || !can(l.steps, { ability: true, ...(c.on ? { tied: true as const } : {}) }) || l.needs && !tests(l.needs, { ability: true })) continue
      if (l.kind === 'ability' && hushed(c, l.label, l.name, false, t)) continue
      const host = t.host(c), name = l.kind === 'ability' ? l.name : plain(t, c), e: Effect = { ...blank(owner, c, name, 0), by: host.id, ...(l.kind === 'ability' ? { label: l.label, power: true, ...(/^Pok[ée]mon Power|^Poke-Power/.test(l.label) ? { pokePower: true } : {}) } : {}) }; if (l.needs && !holdsTrue(e, l.needs, t) || l.kind === 'ability' && l.notSpecial && (l.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(host, w))) continue
      if (!l.steps.some(s => works(e, s, t))) continue
      if (l.kind === 'ability' && l.oncePerName) { const key = `${owner} ${l.name}`; if (once.has(key)) continue; once.add(key) }
      t.say(owner, `: ${name === plain(t, c) ? name : `${name} of ${plain(t, c)}`}`); e.todo = entries(e.seat, l.steps); run(e, t)
    }
  }
}
/** Whether something would come of it. */
const works = (e: Effect, s: Step, t: PlayTable): boolean => s.do === 'if' ? holdsTrue(e, s.test, t) && s.steps.some(q => works(e, q, t)) : s.do === 'heal' ? targets(e, s.on, t).some(c => harm(t, c) > 0) : s.do === 'counters' ? targets(e, s.on, t).length > 0 : true
/** Whether something that always counts can be worked out: whom it is about, how much it is, and against what. */
const auto = (s: Step): boolean => s.do === 'mill' || s.do === 'draw' || s.do === 'discard hand' || s.do === 'shuffle' || s.do === 'if' && s.steps.every(auto) || s.do === 'by' && s.steps.every(auto)
const lastsHere = (e: Lasting, s: Scene) => e.rule === 'traits in zones' ? (e.who === 'you' || e.who === 'opponent' || e.who === 'both') && e.places.length > 0 && e.traits.length > 0 && (!e.of || e.of.every(known)) : e.rule === 'no card effects' ? e.of.every(known) && (!('on' in e) || mon(e.on, s)) : e.rule === 'returns energy' ? true : e.rule === 'hand shown' ? true : e.rule === 'plays need heads' || e.rule === 'plays are discarded' || e.rule === 'plays flip' || e.rule === 'passes on switch' ? (e.rule === 'passes on switch' ? e.which.length > 0 : e.of.every(known)) : e.rule === 'attack start' ? e.steps.length > 0 : e.rule === 'choose coin' ? true : e.rule === 'becomes' ? 'on' in e && mon(e.on, s) && (!e.attached || e.attached.every(known)) && (!e.like || mon(e.like, s)) && (!e.drop || e.drop.every(known)) && (!e.snapshot || typeof e.snapshot.name === 'string') : e.rule === 'cards stay' ? ('on' in e ? mon(e.on, s) && (!e.of || e.of.every(known)) : true) && (!e.from || e.from.every(known)) : e.rule === 'when knocks out' ? e.steps.every(auto) && mon(e.on, s) : e.rule === 'no tools' ? (!('on' in e) || mon(e.on, s)) && (!('but' in e) || e.but!.every(known)) : e.rule === 'bench limit' ? (!e.having || known(e.having)) && (!e.only || known(e.only)) : e.rule === 'cannot evolve' || e.rule === 'treat as tails' ? true : e.rule === 'cannot play' || e.rule === 'cannot attach' || e.rule === 'play price' ? e.of.every(known) : e.rule === 'play limit' ? e.of.every(known) && e.n > 0 && (e.who === 'you' || e.who === 'opponent' || e.who === 'both') : e.rule === 'turn goes on' ? mon(e.on, s) : e.rule === 'discards held' ? mon(e.on, s) && e.of.every(known) : 'on' in e && mon(e.on, s) && !('side' in e.on && typeof e.on.pick === 'number') && (!('n' in e) || e.n === 'none' || amount(e.n, s)) && !(e.rule === 'hp like' && !mon(e.like, s)) && !(e.rule === 'borrows' ? !e.from.every(m => mon(m, s)) || !!e.pile?.some(k => !known(k)) : 'from' in e && typeof e.from !== 'string' && e.from && !e.from.every(known)) && !((e.rule === 'deals more' || e.rule === 'deals less') && e.to && !mon(e.to, s))
/** Lines of a card that always count and can be worked out here. */
const ALWAYS: Lasting['rule'][] = ['supporter effect', 'traits', 'traits in zones', 'bench counts', 'may run away', 'takes less', 'deals less', 'deals more', 'prevent', 'prevent on heads', 'no healing', 'no weakness', 'no conditions', 'no retreat', 'no attack', 'no switch', 'free retreat', 'retreat costs', 'retreat changes', 'hp changes', 'hp becomes', 'hp like', 'survives', 'lost', 'prizes', 'when knocks out', 'no abilities', 'no ability effects', 'types', 'weakness is', 'energy is', 'alternate cost', 'cost changes', 'ignores effects', 'strikes back', 'cannot play', 'play price', 'play limit', 'turn goes on', 'when benched', 'attacks twice', 'attacks need heads', 'attacks at once', 'costs nothing', 'tools', 'no card effects', 'cards stay', 'borrows', 'evolves from hand', 'evolves at once', 'no tools', 'no resistance', 'hits through', 'weak times', 'resistance counts', 'energy gives', 'cannot attach', 'cannot evolve', 'comes only by', 'treat as tails', 'bench limit', 'takes machines', 'discards held', 'keeps conditions', 'condition coins', 'condition recovery', 'retreat trigger', 'retreat needs heads', 'no stadium effects', 'becomes'], HP: Lasting['rule'][] = ['hp changes', 'hp becomes', 'hp like'], /** Only looked at when asked for. */ ASIDE: Lasting['rule'][] = ['supporter effect', ...HP, 'cards stay', 'lost', 'prizes', 'when knocks out', 'no abilities', 'no ability effects', 'types', 'energy is', 'alternate cost', 'cost changes', 'strikes back', 'hurts later', 'attacks twice', 'attacks at once', 'costs nothing', 'tools', 'no card effects', 'borrows', 'evolves from hand', 'evolves at once', 'energy gives', 'comes only by', 'base is', 'not fed', 'not evolved', 'bites when fed', 'pays back', 'takes along', 'falls when hit', 'befalls', 'treat as tails', 'keeps conditions', 'condition coins', 'condition recovery', 'retreat trigger', 'retreat needs heads', 'turn goes on', 'when benched', 'no stadium effects', 'becomes'], TURNED: Special[] = ['asleep', 'confused', 'paralyzed']
ALWAYS.push('attack price', 'slips away', 'names the next', 'ignore attack effect')
ALWAYS.push('adds damage', 'no resistance', 'ignores resistance', 'prize goes', 'plays are discarded', 'plays flip', 'passes on switch', 'attack start', 'tails draw', 'power cancel')
interface Always { effect: Lasting; needs?: Test; /** It does not count while its Pokémon has one of these. */ weak?: Special[]; /** Counts only once, however many there are. */ once?: string; ability: boolean; label: string; name: string; text: number; /** Which half of a Stadium that faces one way. */ half?: 1 | 2 }
function always(c: GameCard, t: PlayTable): Always[] {
  const all = text(t, c); return all.always ??= all.lines.flatMap((l, text): Always[] => {
    // What an ability says about the Pokémon it is a Tool on needs nothing else, and counts as the text of a Tool.
    if (l.kind === 'ability' && l.tied) return ALWAYS.includes(l.tied.rule) && lastsHere(l.tied, { ability: true, tied: true }) ? [{ effect: l.tied, ability: false, label: '', name: '', text }] : []
    const first = l.kind === 'always' ? l.effect : l.kind === 'ability' ? l.always : undefined, all = first ? [first, ...('also' in l && l.also || [])] : [], once = l.kind === 'ability' && l.oncePerName ? l.name : l.kind === 'always' && l.single ? JSON.stringify(l.effect) : undefined, needs = l.kind === 'ability' || l.kind === 'always' ? l.needs : undefined, s: Scene = { ability: true }, weak = l.kind === 'ability' && l.notSpecial ? l.notSpecial === 'turned' ? TURNED : SPECIAL : undefined
    // How much HP there is cannot depend on how much is left.
    const fits = (q: Lasting) => ALWAYS.includes(q.rule) && lastsHere(q, q.rule === 'deals more' ? { ...s, hurt: true } : s) && !((HP.includes(q.rule) || q.rule === 'no abilities') && needs && JSON.stringify(needs).includes('"hp"')) && !(q.rule === 'types' && 'type' in q.on && q.on.type)
    return all.length && all.every(fits) && (!needs || tests(needs, s)) ? all.map(effect => ({ effect, ...(needs ? { needs } : {}), ...(weak ? { weak } : {}), ...(once ? { once } : {}), ability: l.kind === 'ability', label: l.kind === 'ability' ? l.label : '', name: l.kind === 'ability' ? l.name : '', text, ...(l.kind === 'always' && l.half ? { half: l.half } : {}) })) : []
  })
}
ALWAYS.push('moves anyway', 'no moving counters', 'no counters', 'heals double', 'ignores resistance', 'weakness counts', 'cost any less', 'retreat to hand', 'no own damage', 'feeds twice', 'halved', 'turn goes on', 'mirrors conditions', 'hand shown', 'plays need heads', 'not fed', 'not evolved', 'returns energy'); LASTS.push('marker'); ASIDE.push('doubled', 'marker', 'moves anyway', 'no counters', 'heals double', 'cost any less', 'retreat to hand', 'no own damage', 'feeds twice', 'turn goes on', 'mirrors conditions')
type StayTo = 'hand' | 'deck' | 'discard' | 'lost' | 'move'
type Stay = Extract<Lasting, { rule: 'cards stay' }>
/** Active rules that keep cards where they are. */
function stayRules(t: PlayTable): { effect: Stay; owner: number; source: GameCard }[] {
  const out: { effect: Stay; owner: number; source: GameCard }[] = []
  for (const from of t.all()) if (!from.under) for (const l of always(from, t)) {
    const f = l.effect; if (f.rule !== 'cards stay' || f.self) continue
    const host = t.host(from), owner = t.seats().includes(from.holder) ? from.holder : from.owner, as: Effect = { ...blankOf(from), seat: owner, by: from.id }
    if (l.needs && !holdsTrue({ ...as, by: host.id }, l.needs, t) || l.weak?.some(w => t.has(host, w)) || l.ability && hushed(from, l.label, l.name, false, t)) continue
    out.push({ effect: f, owner, source: from })
  }
  return out
}
/** Whether this effect can be one that the rule names. */
function stayFrom(f: Stay, e: Effect, owner: number, t: PlayTable): boolean {
  if (f.foe && e.seat === owner) return false
  if (!f.attack && !f.ability && !f.from) return true
  const src = e.card ? t.all().find(q => q.id === e.card) : undefined, p = src && t.print(src), hit = !!e.hit, power = !!e.power && !hit
  return !!(f.attack && hit || f.ability && power && (!f.powerOnly || !!e.pokePower) || f.from && p && f.from.some(k => fits(k, p)))
}
/** Whether the card is one that the rule keeps. */
function stayCard(f: Stay, card: GameCard, owner: number, source: GameCard | undefined, t: PlayTable): boolean {
  if ('place' in f) {
    if (card.on || f.of && !f.of.some(k => fitsCard(k, card, t))) return false
    const zone = f.place.zone === 'bench' ? 'bench' : f.place.zone === 'top' || f.place.zone === 'bottom' ? 'deck' : f.place.zone
    if (!['deck', 'discard', 'hand'].includes(zone)) return false
    const foe = opponents({ seat: owner }, t)[0], seats = f.place.who === 'both' ? t.seats() : [f.place.who === 'you' ? owner : foe]
    return seats.some(seat => t.pile(seat, zone as 'deck' | 'discard' | 'hand').some(q => q.id === card.id))
  }
  if (!('on' in f)) return false
  const as: Effect = source ? { ...blankOf(source), seat: owner, by: source.id } : { seat: owner, card: '', name: '', text: '', step: 0, heads: 0, coins: 0, did: false, looked: [], todo: [], by: '' }
  const mons = targets(as, f.on, t)
  if (card.on) {
    const host = t.all().find(q => q.id === card.on) ?? t.host(card)
    return !!host && mons.some(q => q.id === host.id) && (!f.of || f.of.some(k => fitsOn(k, card, t)))
  }
  return !!f.with && mons.some(q => q.id === card.id)
}
/** Whether the card itself says that it stays in the discard pile. */
function selfStay(card: GameCard, to: StayTo, t: PlayTable): boolean {
  if (to === 'move') return false
  for (const l of textOf(t.print(card)).lines) if (l.kind === 'always') for (const f of [l.effect, ...(l.also ?? [])]) {
    if (f.rule !== 'cards stay' || !f.self || !f.to?.includes(to) || !('place' in f)) continue
    if (stayCard(f, card, card.owner, card, t)) return true
  }
  return false
}
/** Whether this card is kept from going there by what cards say. */
function staysCard(e: Effect, card: GameCard, to: StayTo, t: PlayTable): boolean {
  for (const { effect: f, owner, source } of stayRules(t)) {
    const leave = 'leave' in f && f.leave
    if (!(to === 'move' ? leave : !!f.to?.includes(to) || leave && !!card.on)) continue
    if (stayFrom(f, e, owner, t) && stayCard(f, card, owner, source, t)) return true
  }
  return selfStay(card, to, t)
}
/** The destination of a step that moves cards, for what keeps cards in place. */
function stayPlace(to: unknown): StayTo | undefined {
  if (typeof to === 'string') return to === 'hand' || to === 'deck' || to === 'discard' || to === 'lost' ? to : to === 'top' || to === 'bottom' ? 'deck' : undefined
  if (to && typeof to === 'object' && 'zone' in to) { const z = (to as { zone: string }).zone; return z === 'hand' || z === 'discard' || z === 'lost' ? z : z === 'deck' || z === 'top' || z === 'bottom' ? 'deck' : undefined }
  return undefined
}
/** A card that is in play, attached, or in a pile everybody can see. */
function cardOf(t: PlayTable, id: string): GameCard | undefined {
  return t.all().find(c => c.id === id) ?? t.seats().flatMap(s => (['deck', 'hand', 'discard'] as const).flatMap(z => t.pile(s, z))).find(c => c.id === id)
}const rules = (c: GameCard, t: PlayTable, rule: Lasting['rule']) => lasting(blankOf(c), c, t, [rule]).map(q => q.effect)
/** Damage from an effect that also adds to what it does to itself. */
const selfMore = (e: Effect, c: GameCard, t: PlayTable) => lasting(e, c, t, ['deals more']).reduce((n, { effect: f }) => n + (f.rule === 'deals more' && f.self ? number(e, f.n, t) : 0), 0)
/** It can do this even if it is Asleep or Paralyzed. */
const anyway = (c: GameCard, what: 'attack' | 'retreat', t: PlayTable) => rules(c, t, 'moves anyway').some(f => f.rule === 'moves anyway' && f.what === what)
/** How much is healed. */
const healing = (c: GameCard, n: number | 'all', t: PlayTable) => (n !== 'all' && rules(c, t, 'heals double').length ? n * 2 : n)
/** Whether a second card of Energy can be attached to it in one turn. */
export const twice = (c: GameCard, t: PlayTable) => rules(c, t, 'feeds twice').length > 0
/** Whether a text lets this card evolve now, in its first turn or in the turn it came into play, and if it is into `next`, into that one. */
export function extraHost(host: GameCard, next: GameCard, t: PlayTable): boolean {
  const from = t.from(next)
  if (!from.length || !always(host, t).some(l => l.effect.rule === 'evolves from hand')) return false
  return lasting(blankOf(host), host, t, ['evolves from hand']).some(({ effect: f }) =>
    f.rule === 'evolves from hand' && from.includes(f.from.toLowerCase()) && fitsNow(f.into, next, t))
}
export const evolves = (c: GameCard, t: PlayTable, next?: GameCard) => lasting(blankOf(c), c, t, ['evolves at once']).some(({ effect: f }) => f.rule === 'evolves at once' && (!f.notFirst || !t.early()) && (!f.into || !next || fitsNow(f.into, next, t)))
/** Whether a card this player has in play lets their turn go on, though the card with this name would end it. */
const turnGoesOn = (name: string, seat: number, t: PlayTable) => {
  const want = name.toLowerCase()
  return t.all().some(c => !c.under && c.holder === seat && lasting(blankOf(c), c, t, ['turn goes on']).some(({ effect: f }) => f.rule === 'turn goes on' && (f.played ?? '').toLowerCase() === want))
}
/** Which limits let several cards of one command be attached together beyond the count, or null. */
export function together(cards: GameCard[], to: GameCard, t: PlayTable): string[] | null {
  if (cards.length < 2 || cards.some(c => c.holder !== to.holder)) return null
  for (const { effect: f } of lasting(blankOf(to), to, t, ['free attach'])) if (f.rule === 'free attach' && f.n === cards.length && cards.every(c => f.of.some(k => fitsCard(k, c, t)))) return ['Energy']
  return null
}
/** How many cards of a limited kind a player may play in a turn, if cards say more than the usual rule does. */
export function allowance(seat: number, t: PlayTable): Record<string, number> | undefined {
  const out = playLimits(seat, t); if (replaces(seat, t)) out.Stadium = Math.max(out.Stadium ?? 0, 2)
  return Object.keys(out).length ? out : undefined
}
/** The Stadium whose place this one takes, if it cannot be played otherwise. */
const overStadium = (p: { name: string; fields: Record<string, string> }) => textOf(p).lines.flatMap(l => (l.kind === 'rule' && l.rule === 'only over' ? [l.card] : []))[0]
/** Whether they have a Stadium in the hand that may take the place of the one they played this turn. */
const replaces = (seat: number, t: PlayTable) => t.whose() === seat && t.pile(seat, 'hand').some(c => { const over = overStadium(t.print(c)); return !!over && stadium(t).some(q => sameName(plain(t, q), over)) && t.sent().some(p => sameName(cardName(p.name), over)) })
/** How many cards a player may play in a turn by what lasts or is in play. */
function playLimits(seat: number, t: PlayTable): Record<string, number> {
  const LABEL: [string, Kind['is']][] = [['Supporter', 'supporter'], ['Stadium', 'stadium'], ['Energy', 'energy']], out: Record<string, number> = {}
  const add = (e: Lasting, from: number) => {
    if (e.rule !== 'play limit' || (e.who === 'you' ? from !== seat : e.who === 'opponent' ? from === seat : false)) return
    for (const [what, is] of LABEL) if (e.of.some(k => k.is === is)) out[what] = Math.max(out[what] ?? 0, e.n)
  }
  for (const s of t.standing()) add(s.effect as Lasting, s.seat)
  for (const c of t.all()) if (!c.under) {
    const host = t.host(c), e: Effect = { ...blank(c.holder, c, '', 0), seat: c.holder, by: host.id }
    for (const l of always(c, t)) if (l.effect.rule === 'play limit' && !(l.ability && hushed(c, l.label, l.name, false, t)) && !l.weak?.some(w => t.has(host, w)) && !(l.needs && !holdsTrue({ ...e, by: host.id }, l.needs, t))) add(l.effect, c.holder)
  }
  return out
}
/** Whether it goes to the hand when it is discarded from play. */
export const returns = (p: { name: string; fields: Record<string, string> }) => textOf(p).lines.some(l => l.kind === 'returns')

const TYPE_TOKENS: Record<string, string> = Object.fromEntries(Object.entries(TYPES).map(([letter, word]) => [word.toLowerCase(), letter]))
/** The printed type accent of a card, first type when dual, or undefined when it has no printed Pokémon type. */
export const accent = (p: { name: string; fields: Record<string, string> }): string | undefined => TYPE_TOKENS[field(p, 'type').split('/')[0].trim().toLowerCase()]
/** A card of any pile or in play, by its id. */
const cardById = (t: PlayTable, id: string) => t.all().find(c => c.id === id) ?? t.seats().flatMap(s => (['discard', 'hand', 'deck'] as const).flatMap(z => t.pile(s, z))).find(c => c.id === id)
/** Whether a Stadium that leaves play returns to the hand because of its own text. */
const goesHome = (t: PlayTable, c: GameCard) => text(t, c).lines.some(l => l.kind === 'groundReturns')
/** Whether the effect that discards a Stadium is one of those that sends it home. */
function sendsHome(e: Effect, t: PlayTable): boolean {
  if (e.hit) return true
  if (e.power) {
    const label = e.label ?? (() => { const c = cardById(t, e.card); if (!c) return undefined; const l = text(t, c).lines.find(q => q.kind === 'ability' && q.name === e.name); return l?.kind === 'ability' ? l.label : undefined })()
    return label === 'Poke-Power' || label === 'Poke-Body'
  }
  const src = cardById(t, e.card); if (!src) return false
  const stage = field(t.print(src), 'stage')
  return IS.trainer(stage, '') || IS.supporter(stage, '')
}
/** Discards or banishes the Stadium in play, returning it to its hand instead when its text says so. */
function leaveStadium(e: Effect, t: PlayTable, to: 'discard' | 'lost') {
  for (const c of stadium(t)) {
    const owner = t.seats().includes(c.holder) ? c.holder : c.owner
    if (to === 'discard' && goesHome(t, c) && sendsHome(e, t)) { unconvertStadium(t, c.id); t.move(owner, [c.id], 'hand'); t.say(owner, `: ${plain(t, c)} goes back to its hand`) }
    else { unconvertStadium(t, c.id); t.move(owner, [c.id], to) }
  }
}
/** An attached card goes to the discard pile by itself. */
function shed(id: string, t: PlayTable) { const c = t.all().find(q => q.id === id); if (c?.on) t.move(c.holder, [id], 'discard') }
/** Whether an attached card may be on this one. */
const suits = (lines: Line[], host: GameCard, t: PlayTable, seat?: number, card?: { name: string; fields: Record<string, string> }, ignore?: string, tidyOnly = false) => card && fits({ is: 'card', trait: 'Technical Machine' }, card) && lasting(blankOf(host), host, t, ['takes machines']).length > 0 || lines.every(l => l.kind !== 'only' || tidyOnly && l.entry || l.of.some(k => (k.attachSide === undefined || seat === undefined || (k.attachSide === 'opponent') === (host.holder !== seat)) && fitsNow(k, host, t, ignore)))
type BenchRule = Extract<Lasting, { rule: 'bench limit' }>
interface LiveBench { source: GameCard; owner: number; effect: BenchRule; key: string; seats: number[] }
/** What changes how many Pokémon a player may keep on the Bench, or which ones they may put into play. */
function liveBench(t: PlayTable): LiveBench[] {
  const out: LiveBench[] = []
  for (const c of t.all()) {
    if (c.under) continue
    const host = t.host(c)
    for (const l of always(c, t)) {
      const effect = l.effect; if (effect.rule !== 'bench limit') continue
      if (l.ability && hushed(c, l.label, l.name, false, t)) continue
      if (l.weak?.some(w => t.has(host, w))) continue
      const owner = sideOfLine(c, l, t.seats().includes(host.holder) ? host.holder : host.owner, t); if (owner === null) continue
      if (l.needs && !holdsTrue({ ...blank(owner, c, l.name, 0), by: host.id }, l.needs, t)) continue
      const seats = t.seats().filter(seat => (effect.who === 'both' ? true : effect.who === 'you' ? seat === owner : seat !== owner) && (!effect.having || t.mons(seat).some(m => fitsNow(effect.having!, m.card, t))))
      if (seats.length) out.push({ source: host, owner, effect, key: `${c.id}:${l.text}`, seats })
    }
  }
  return out
}
/** How many Pokémon a player may have on the Bench now. */
export function benchLimit(seat: number, t: PlayTable): number {
  const l = liveBench(t).filter(r => r.seats.includes(seat)).map(r => r.effect.n)
  return l.length ? Math.min(...l) : t.benchMax(seat)
}
/** What keeps a card of this print from being put into play for a player, or null. */
function benchBar(t: PlayTable, seat: number, p: { name: string; fields: Record<string, string> }): string | null {
  if (!IS.pokemon(field(p, 'stage'), field(p, 'hp'))) return null
  const r = liveBench(t).find(r => r.seats.includes(seat) && r.effect.only && !fits(r.effect.only, p))
  return r ? `${plain(t, r.source)} keeps you from putting ${p.name.replace(/ \([^()]*\)$/, '')} into play` : null
}
const mayEnter = (t: PlayTable, seat: number, c: GameCard, combine = false) => !benchBar(t, seat, t.print(c)) && (combine || !/^V-UNION/.test(field(t.print(c), 'stage')))
/** Who sits on the side of each half of a Stadium that faces one way, by the card. */
const facing = (t: PlayTable) => (t.kept('facing') ?? {}) as Record<string, [number, number]>
/** For whom this line of a card counts: whoever has the card, or sits on that side of it. Null until somebody has said how it lies. */
const sideOfLine = (from: GameCard, l: Always, holder: number, t: PlayTable): number | null => (l.half ? facing(t)[from.id]?.[l.half - 1] ?? null : holder)
/** Forgets Stadiums that have left, and asks how a new one lies. Neither half counts before that. */
function settleFacing(t: PlayTable): Effect | void {
  const now = stadium(t), was = facing(t), left = Object.entries(was).filter(([id]) => now.some(c => c.id === id))
  if (left.length !== Object.keys(was).length) t.keep('facing', left.length ? Object.fromEntries(left) : undefined)
  const c = now.find(c => !was[c.id] && always(c, t).some(l => l.half)); if (!c) return
  const seat = [c.owner, c.holder, t.whose()].find((s): s is number => s !== null && t.seats().includes(s)); if (seat === undefined) return
  return { ...blank(seat, c, plain(t, c), 0), text: always(c, t).filter(l => l.half).map(l => linesOf(t, c)[l.text]).join('\n'), todo: [{ as: seat, step: { do: 'face', card: c.id } }] }
}
interface BenchSeen { key: string; owner: number; seats: number[]; n: number; drop?: number; first?: true }
/** Discards down from the Bench when a limit changes or one stops working. Returns what waits for the players, if anything. */
function settleBench(t: PlayTable): Effect | void {
  const live = liveBench(t), prev = Array.isArray(t.kept('bench-limit')) ? t.kept('bench-limit') as BenchSeen[] : []
  const count = (seat: number) => t.mons(seat).filter(m => m.slot === 'bench').length, goals = new Map<number, number>(), prio = new Map<number, number>()
  const goal = (seat: number, n: number) => goals.set(seat, Math.min(goals.get(seat) ?? Infinity, n)), bump = (seat: number) => prio.set(seat, (prio.get(seat) ?? 0) + 1)
  const bySeat = new Map<number, BenchRule[]>()
  for (const r of live) for (const seat of r.seats) {
    const l = bySeat.get(seat) ?? []; l.push(r.effect); bySeat.set(seat, l)
  }
  for (const r of live) if (r.effect.first) for (const seat of r.seats) if (count(seat) > r.effect.n) bump(r.owner)
  for (const r of live) if (r.effect.second) for (const seat of r.seats) if (count(seat) > r.effect.n) bump(t.seats().find(q => q !== r.owner) ?? r.owner)
  const back = new Map<number, 'hand'>(); for (const r of live) for (const seat of r.seats) if (r.effect.back) back.set(seat, r.effect.back)
  for (const [seat, l] of bySeat) { const n = Math.min(...l.map(q => q.n)); if (count(seat) > n) goal(seat, n) }
  for (const p of prev) {
    const now = live.find(r => r.key === p.key), has = new Set(now?.seats ?? [])
    for (const seat of p.seats) if (!has.has(seat)) { if (p.drop !== undefined) goal(seat, p.drop); if (p.first) bump(p.owner) }
  }
  t.keep('bench-limit', live.map<BenchSeen>(r => ({ key: r.key, owner: r.owner, seats: r.seats, n: r.effect.n, ...(r.effect.drop !== undefined ? { drop: r.effect.drop } : {}), ...(r.effect.first ? { first: true } : {}) })))
  const order = [...goals].filter(([seat, n]) => count(seat) > n).map(([seat]) => seat), mid = t.whose()
  if (!order.length) return
  order.sort((a, b) => (prio.get(b) ?? 0) - (prio.get(a) ?? 0) || Number(b === mid) - Number(a === mid) || t.seats().indexOf(a) - t.seats().indexOf(b))
  const e: Effect = { seat: order[0], card: '', name: 'The Bench is too full', text: '', step: 0, heads: 0, coins: 0, did: false, looked: [], todo: order.map(seat => ({ as: seat, step: { do: 'thin bench', left: goals.get(seat)!, ...(back.has(seat) ? { into: back.get(seat) } : {}) } })), stays: true }
  return e
}
/** What has to be so whenever nothing else is going on: cards leave whom they cannot be attached to, and conditions go away where there cannot be any. */
export function tidy(t: PlayTable): Effect | void {
  const tools = tooled(t), worn = tools.filter(id => t.all().some(c => c.id === id && c.on && !c.under)); if (worn.length !== tools.length) t.keep('converted-tool', worn.length ? worn : undefined)
  showHands(t)
  const clear = playerShields(t).filter(q => q.f.attack && q.f.clear)
  if (clear.length) t.recast((effect, at) => {
    if (at.card !== undefined) return effect
    const f = effect as { hit?: true }; if (!f.hit) return effect
    const source = at.seat as number; return clear.some(q => q.owner !== source && effectSeats(f, source, t).includes(q.owner)) ? null : effect
  })
  t.recast((effect, at) => { const f = effect as { while?: Special }; if (!f.while || !at.card) return effect; const c = t.all().find(q => q.id === at.card); return c && !t.has(c, f.while) ? null : effect })
  const cards = converted(t)
  if (cards) {
    const live = Object.entries(cards).filter(([id]) => t.all().some(c => c.id === id && c.on && !c.under))
    if (live.length !== Object.keys(cards).length) t.keep('converted-energy', live.length ? Object.fromEntries(live) : undefined)
  }
  for (const c of t.all()) if (c.on && !c.under) { const host = t.host(c); if (!suits(text(t, c).lines, host, t, c.owner, t.print(c), c.id, true)) { t.say(c.holder, `: ${plain(t, c)} can't be on ${plain(t, host)}`); shed(c.id, t) } else if (text(t, c).lines.some(l => l.kind === 'leaves' && l.when === 'bench') && t.mons(host.holder).find(m => m.card.id === host.id)?.slot !== 'active') { t.say(c.holder, `: ${plain(t, c)} is discarded as ${plain(t, host)} goes to the Bench`); shed(c.id, t) } }
  const gone = new Set<string>()
  for (const from of t.all()) if (!from.under) for (const l of always(from, t)) {
    const f = l.effect; if (f.rule !== 'discards held') continue
    if (l.ability && hushed(from, l.label, l.name, false, t) || l.needs && !holdsTrue({ ...blankOf(from), by: from.id }, l.needs, t) || l.weak?.some(w => t.has(t.host(from), w))) continue
    const hosts = targets({ ...blankOf(from), seat: from.holder, by: from.id }, f.on, t)
    for (const c of t.all()) if (c.on && !c.under && !gone.has(c.id) && hosts.some(h => h.id === t.host(c).id) && f.of.some(k => fitsCard(k, c, t))) gone.add(c.id)
  }
  for (const id of gone) { const c = t.all().find(q => q.id === id); if (c?.on) { t.say(c.holder, `: ${plain(t, c)} is discarded`); shed(id, t) } }
  // What it has attached goes when it gets a Special Condition that turns it, if it says so.
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) for (const l of always(c, t)) {
    const f = l.effect; if (f.rule !== 'becomes' || !f.drop || !l.weak?.some(w => t.has(c, w))) continue
    const drop = f.drop
    for (const q of t.attached(c).filter(q => !q.under && q.on === c.id && drop.some(k => fits(k, t.print(q))))) { t.say(q.holder, `: ${plain(t, q)} is discarded`); shed(q.id, t) }
  }
  // A card that was attached to be copied goes too once its Pokemon has no such power any more, such as one that copied the power.
  for (const { card: c } of inGame(t, 'becomes') ? t.seats().flatMap(s => t.mons(s)) : []) {
    const loose = t.attached(c).filter(q => !q.under && q.on === c.id && IS.pokemon(field(t.print(q), 'stage'), field(t.print(q), 'hp')) && !tooled(t).includes(q.id) && !isEnergyOn(t, q) && !isSpecialOn(t, q))
    if (loose.length && !always(c, t).some(l => l.effect.rule === 'becomes' && l.effect.attached)) for (const q of loose) { t.say(q.holder, `: ${plain(t, q)} is discarded`); shed(q.id, t) }
  }
  // The same when an effect turns its power off in any way, such as one that stops Poke-Powers.
  for (const { card: c } of inGame(t, 'becomes') ? t.seats().flatMap(s => t.mons(s)) : []) for (const l of text(t, c).lines.flatMap(x => (x.kind === 'several' ? x.parts : [x]))) {
    if (l.kind !== 'ability') continue
    const f = l.always
    if (!f || f.rule !== 'becomes' || !f.drop || !hushed(c, l.label, l.name, false, t)) continue
    for (const q of t.attached(c).filter(q => !q.under && q.on === c.id && f.drop!.some(k => fits(k, t.print(q))))) { t.say(q.holder, `: ${plain(t, q)} is discarded`); shed(q.id, t) }
  }
  for (const { card: c } of t.seats().flatMap(s => t.mons(s))) if (SPECIAL.some(w => t.has(c, w))) {
    const l = lasting(blankOf(c), c, t, ['no conditions']).filter((q): q is Lasts & { effect: Lasting & { rule: 'no conditions'; which?: Special[]; cure?: true } } => q.effect.rule === 'no conditions' && q.effect.cure === true)
    const source = (w?: Special) => l.find(q => q.card && (!w || !q.effect.which || q.effect.which.includes(w)))?.card
    if (l.some(q => !q.effect.which)) t.cure(c, undefined, t.all().find(q => q.id === source()))
    else for (const w of SPECIAL) if (t.has(c, w) && l.some(q => q.effect.which!.includes(w))) t.cure(c, w, t.all().find(q => q.id === source(w)))
  }
  const conv = convertedStadium(t)
  if (Object.keys(conv).length) {
    const inPlay = new Set(stadium(t).map(c => c.id)), next: Record<string, number> = {}
    for (const [id, owner] of Object.entries(conv)) {
      if (inPlay.has(id)) { next[id] = owner; continue }
      const card = t.pile(owner, 'discard').find(c => c.id === id); if (!card) continue
      if (stadium(t).some(c => c.id !== id)) { t.move(owner, [id], 'hand'); t.say(owner, `: ${plain(t, card)} goes back to its hand because another Stadium came into play`) }
    }
    t.keep('converted-stadium', Object.keys(next).length ? next : undefined)
  }
  return settleFacing(t) ?? settleBench(t)
}
/** What happens when a phase recovers from a condition. */
export function recover(c: GameCard, why: string, coin: boolean, _counter: string | undefined, t: PlayTable) {
  const w = why.toLowerCase() as Special
  if (!SPECIAL.includes(w)) return undefined
  if (!t.mons(c.holder).some(m => m.card.id === c.id)) return { recovers: false, gone: true as const }
  if (!coin) return { recovers: true }
  const base = c.deep?.turn === c.turn ? c.deep.coins ?? 1 : 1
  const more = lasting(blankOf(c), c, t, ['condition coins']).flatMap(({ effect: f }) => f.rule === 'condition coins' && (!f.which || f.which.includes(w)) ? [f.coins] : [])
  const coins = Math.max(base, ...more)
  const changes = lasting(blankOf(c), c, t, ['condition recovery']).map(({ effect: f }) => f).filter(f => f.rule === 'condition recovery' && (!f.which || f.which.includes(w)))
  const { heads } = t.flip(c.holder, coins, `${plain(t, c)}, which is ${why}`, changes.some(f => f.rule === 'condition recovery' && f.tails) ? 'tails' : undefined)
  if (c.deep?.turn === c.turn && c.deep.ko && heads === 0) { t.beat(c); return { recovers: false, gone: true as const } }
  return { recovers: heads === coins && !changes.some(f => f.rule === 'condition recovery' && f.stays) }
}
/** Which conditions of a card stay when it evolves or devolves. */
export function keeps(c: GameCard, change: 'evolve' | 'devolve', t: PlayTable): string[] {
  const l = lasting(blankOf(c), c, t, ['keeps conditions'])
  // The condition is gone once it evolves, but what the earlier stage had stays known for this turn.
  if (change === 'evolve') { const had = SPECIAL.filter(w => t.has(c, w)); if (had.length) t.mark(c, 0, { rule: 'was', on: { who: 'this' }, under: plain(t, c), which: had }, true) }
  return SPECIAL.filter(w => t.has(c, w) && l.some(({ effect: f }) => f.rule === 'keeps conditions' && (!f.which || f.which.includes(w))))
}
/** Whether a card is Energy of this kind, with Special Energy that provides nothing else. */
const isFuel = (k: Kind, card: { name: string; fields: Record<string, string> }): boolean => { const { type, but, ...rest } = k; return fits(rest, card) && (!type || provides(card).units.every(u => u === type)) && !but?.some(q => isFuel(q, card)) }
/** Whether a text of `from` keeps somebody from attaching a card, or from evolving with it. */
function forbids(f: Lasting, by: number, seat: number, card: { name: string; fields: Record<string, string> }, from: GameCard | undefined, t: PlayTable, to?: GameCard): boolean {
  if (!to || f.rule !== 'cannot attach' && f.rule !== 'cannot evolve' || !(f.who === 'both' || (f.who === 'you') === (by === seat))) return false
  const front = t.mons(to.holder).find(m => m.card.id === to.id)?.slot === 'active', evolves = IS.pokemon(field(card, 'stage'), field(card, 'hp')); if (f.at && front !== (f.at === 'active')) return false
  return f.rule === 'cannot evolve' ? evolves : !evolves && (!f.here || to.id === from?.id) && f.of.some(k => isFuel(k, card))
}
/** Which of these cards is the other half of a Stadium, or -1. */
export const mate = (card: { name: string; fields: Record<string, string> }, among: { name: string }[]) => (textOf(card).lines.some(l => l.kind === 'rule' && l.rule === 'halves') ? among.findIndex(c => other(c.name, card.name)) : -1)
/** How many cards of the hand are played as one with this card, if its text says so. */
export const playGroup = (card: { name: string; fields: Record<string, string> }, hand: { name: string; fields: Record<string, string> }[]) => {
  const rule = textOf(card).lines.find(l => l.kind === 'rule' && l.rule === 'together')
  if (!rule || rule.kind !== 'rule' || rule.rule !== 'together') return null
  const name = cardName(card.name)
  return { n: rule.n, ...(rule.must ? { must: true as const } : {}), same: hand.flatMap((p, i) => cardName(p.name) === name ? [i] : []) }
}
/** Where a card of the hand may be put down while setting up, if its text says so. */
export const starts = (card: { name: string; fields: Record<string, string> }, second: boolean): ('active' | 'bench')[] | null => {
  let said = false
  for (const l of textOf(card).lines) {
    const s = l.kind === 'setup' ? l : l.kind === 'ability' && l.setup ? l.setup : null
    if (!s) continue
    said = true
    if (s.second && !second) continue
    return s.where === 'either' ? ['active', 'bench'] : [s.where]
  }
  return said ? [] : null
}
/** Whether the Active Pokemon of its player goes first at the beginning of the game. */
export const goesFirst = (card: { name: string; fields: Record<string, string> }): boolean => textOf(card).lines.some(l => l.kind === 'ability' && l.goesFirst)
/** What a card of the opening hand may do before the coin for who begins, and how many of it; null if its text does not say so or is not all read. */
export const beforeCoin = (card: { name: string; fields: Record<string, string> }): { only: number } | null => {
  const lines = textOf(card).lines
  if (lines.some(l => l.kind === 'manual')) return null
  const opens = lines.filter(l => l.kind === 'opening')
  return opens.length === 1 ? { only: opens[0].only } : null
}
/** What a price on an attached line needs, other than the card being attached from the hand. */
function attachPrice(steps: Step[], seat: number, card: { name: string; fields: Record<string, string> }, t: PlayTable): string | null {
  let skipped = false
  const others = t.pile(seat, 'hand').filter(c => { const p = t.print(c); if (!skipped && p.name === card.name && JSON.stringify(p.fields) === JSON.stringify(card.fields)) { skipped = true; return false } return true })
  for (const s of steps) {
    const from = 'from' in s ? s.from : undefined
    if (!from || typeof from !== 'object' || !('zone' in from) || from.zone !== 'hand' || !('who' in from) || from.who !== 'you') continue
    if (s.do !== 'discard' && s.do !== 'shuffle in' || !('take' in s) || !s.take) continue
    if (s.take.some(p => typeof p.n === 'number' && !p.upTo && others.filter(c => p.of.some(k => fitsCard(k, c, t))).length < p.n)) return s.do === 'discard' ? 'you do not have the cards to discard for it' : 'you do not have the cards for it in your hand'
  }
  return null
}
/** Why somebody cannot play a card from the hand now, or null. `to` is what it would be attached to. */
export function bars(seat: number, card: { name: string; fields: Record<string, string> }, t: PlayTable, to?: GameCard, byEffect = false): string | null {
  if (to && locked(t, to, 'evolve')) return `${card.name.replace(/ \([^()]*\)$/, '')} can't evolve ${plain(t, to)}, by what it is`
  if (to && !suits(textOf(card).lines, to, t, seat, card)) return `${card.name.replace(/ \([^()]*\)$/, '')} can't be attached to ${plain(t, to)}, by what it says`
  if (!to) for (const l of textOf(card).lines) if (l.kind === 'rule' && l.rule === 'together' && l.must) {
    const n = t.pile(seat, 'hand').filter(c => cardName(t.print(c).name) === cardName(card.name)).length
    if (n < l.n) return `${card.name.replace(/ \([^()]*\)$/, '')} must be played together with ${l.n - 1} more card${l.n === 2 ? '' : 's'} of the same name`
  }
  if (to) for (const l of textOf(card).lines) if (l.kind === 'not on' && fitsNow(l.of, to, t) && (capacity(to, t) || Infinity) - harm(t, to) <= l.left) return `${card.name.replace(/ \([^()]*\)$/, '')} can't be attached to ${plain(t, to)}, by what it says`
  if (to) for (const l of textOf(card).lines) if (l.kind === 'attached' && l.price?.length) { const why = attachPrice(l.price, seat, card, t); if (why) return `${card.name.replace(/ \([^()]*\)$/, '')} can't be attached to ${plain(t, to)}: ${why}` }
  if (!to && textOf(card).lines.some(l => l.kind === 'rule' && l.rule === 'halves' || l.kind === 'ability' && l.steps?.some(s => s.do === 'combine' && s.from === 'hand')) && !t.pile(seat, 'hand').some(c => other(t.print(c).name, card.name))) return `${card.name.replace(/ \([^()]*\)$/, '')} can only be played with its other half`
  const way = textOf(card).lines.flatMap(l => (l.kind === 'ability' && l.always?.rule === 'comes only by' ? [l.always.way] : []))[0]; if (way) return `${card.name.replace(/ \([^()]*\)$/, '')} only comes into play by ${way}`
  const barred = benchBar(t, seat, card); if (barred) return barred
  const over = overStadium(card); if (over && !stadium(t).some(c => sameName(plain(t, c), over))) return `${card.name.replace(/ \([^()]*\)$/, '')} can only take the place of ${over}`
  // The second Stadium of a turn has to be one that says so.
  if (!over && IS.stadium(field(card, 'stage'), '') && t.played('Stadium') && replaces(seat, t) && !playLimits(seat, t).Stadium) return 'You have played a Stadium this turn'
  const stops = (f: Lasting, by: number, from?: GameCard) => (f.rule === 'cannot play' ? (f.who === 'both' || (f.who === 'you' ? by === seat : by !== seat)) && f.of.some(k => fits(k, card)) : forbids(f, by, seat, card, from, t, to)), says = (why: string) => `${why} keeps you from playing ${card.name.replace(/ \([^()]*\)$/, '')}`
  for (const s of t.standing()) { const f = s.effect as { rule: string; of: Kind[] }; if (f.rule === 'play no more' && s.seat === seat && f.of.some(k => fits(k, card))) return says(s.why) }
  for (const s of t.standing()) if (stops(s.effect as Lasting, s.seat)) return says(s.why)
  const energy = IS.energy(field(card, 'stage'), ''); if (to && t.shrunk(to) && IS.pokemon(field(card, 'stage'), field(card, 'hp'))) return `${plain(t, to)} was devolved this turn, so it can't evolve`
  const fedBar = to && lasting(blankOf(to), to, t, [energy ? 'not fed' : 'not evolved']).find(q => q.effect.rule === 'not evolved' ? !(byEffect && !!q.effect.except) : q.effect.rule !== 'not fed' || fitsNow(q.effect.on as Partial<Kind>, to, t) && (!q.effect.of || q.effect.of.some(k => fits(k, card)))); if (fedBar) return `${fedBar.why} keeps you from ${energy ? 'attaching Energy to' : 'evolving'} ${plain(t, to)}`
  for (const c of t.all()) if (!c.under) for (const l of always(c, t)) if (stops(l.effect, c.holder, t.host(c)) && (!l.needs || holdsTrue({ ...blankOf(c), by: t.host(c).id }, l.needs, t)) && !l.weak?.some(w => t.has(t.host(c), w)) && !(l.ability && hushed(c, l.label, l.name, false, t))) return says(plain(t, c))
  return null
}
/** Cards whose text may change the damage in a way that is not worked out here. */
function unread(e: Effect, to: GameCard, t: PlayTable): string[] {
  const near = [e.by!, to.id]
  return [...new Set(t.all().filter(c => {
    const known = [...always(c, t).map(l => l.text), ...reactions(c, t).map(r => r.i), ...text(t, c).lines.flatMap((l, i) => ((['provides', 'only', 'leaves', 'attached', 'beaten', 'rule', 'spent', 'retreated', 'returns', 'saved', 'not on', 'checkup'].includes(l.kind) || l.kind === 'ability' && l.when === 'damaged' && l.early) ? [i] : []))], lines = linesOf(t, c)
    // What is attached to others, or lies under a card, says nothing about this attack.
    if (c.under || c.on && !near.includes(c.on)) return false
    return lines.some((l, i) => !known.includes(i) && !/^\[/.test(l) && mayMatter(l) && !/As long as this Pokemon is on your Bench, prevent all damage/.test(l))
  }).map(c => plain(t, c)))]
}
const applies = (e: Effect, q: Lasts, by: GameCard, to: GameCard, t: PlayTable) => { const f = q.effect
  if (f.rule === 'prevent' && f.gx && !e.hit?.gx) return false
  if (f.rule === 'hits through') return !f.to || targets({ ...e, seat: by.holder }, f.to, t).some(c => c.id === to.id)
  if (f.rule === 'deals more') return (!f.attack || f.attack === e.hit?.name) && (!f.fromBasic || !!e.hit?.fromBasic) && (!f.to || targets({ ...e, seat: by.holder }, f.to, t).some(c => c.id === to.id))
  if (f.rule === 'deals less' && f.to) return targets({ ...e, seat: by.holder }, f.to, t).some(c => c.id === to.id)
  if (f.rule === 'survives') return !f.foe || by.holder !== to.holder
  if (f.rule === 'prevent on heads') return !f.foe || by.holder !== to.holder
  if (f.rule !== 'prevent' && f.rule !== 'takes less') return true
  if (f.rule === 'prevent' && f.under && !t.attached(to).some(c => c.under && sameName(plain(t, c), f.under!))) return false
  if (f.rule === 'prevent' && f.gx && !e.hit?.gx) return false
  if (f.rule === 'prevent' && f.own && by.holder !== to.holder) return false
  if (f.rule === 'takes less' && f.akin && !stuck(t, to, { n: 1, of: [{ is: 'energy', basic: true }] }).some(c => given(t, c).units.some(u => fitsNow({ is: 'pokemon', type: u }, by, t)))) return false
  if (!f.from && !f.foe) return true
  return (!f.foe || by.holder !== to.holder) && (!f.from || f.from.some(k => fitsNow(k, by, t))) }
/** Abilities of others do nothing to it. */
const untouched = (c: GameCard, t: PlayTable) => t.all().some(q => always(q, t).some(l => l.effect.rule === 'no ability effects')) && lasting(blankOf(c), c, t, ['no ability effects']).length > 0
/** Cards that the opponent plays do nothing to it. */
const ignores = (e: Effect, c: GameCard, t: PlayTable) => { const by = t.all().find(q => q.id === e.card); return !!by && lasting(blankOf(c), c, t, ['no card effects']).some(({ effect: f }) => f.rule === 'no card effects' && f.of.some(k => fitsCard(k, by, t))) }
/** Whether a coin flipped for a guarding effect shows heads, once for each target and card. */
const shieldKey = (c: GameCard, q: Lasts) => `${c.id}|${q.card ?? q.host ?? ''}|${q.why}`
const shield = (e: Effect, q: Lasts, c: GameCard, seat: number, t: PlayTable): boolean => { const key = shieldKey(c, q); e.shields ??= {}; if (!(key in e.shields)) e.shields[key] = toss(t, seat, 1, q.why, undefined, e).heads > 0; return e.shields[key] }
/** Whether effects of this attack, other than damage, do nothing to a card. */
const safe = (e: Effect, c: GameCard, t: PlayTable) => { if (e.protect?.includes(c.id)) return true; if (stadiumSpares(e, c, t)) return true; const attack = !!e.hit && !e.power; if (!attack) return c.holder !== e.seat && (e.power ? untouched(c, t) : ignores(e, c, t)); const [by] = targets(e, { who: 'this' }, t); return !!by && by.id !== c.id && lasting(e, c, t).some(q => { const f = q.effect; if (!applies(e, q, by, c, t)) return false; if (f.rule === 'prevent' && f.what !== 'damage') return true; if (f.rule !== 'prevent on heads' || (f.what ?? 'damage') === 'damage') return false; if (e.shields?.[`seen|${c.id}`]) return !!e.shields[shieldKey(c, q)]; return shield(e, q, c, c.holder, t) }) }
/** Whether a step moves Pokemon Tool cards. */
const moveTool = (s: Step): boolean => s.do === 'move energy' && s.take.length === 1 && s.take[0].of.some(k => k.is === 'tool')
/** Whether a Tool says it goes to its owner's discard pile when it leaves its Pokemon. */
const ownerDiscard = (t: PlayTable, c: GameCard) => text(t, c).lines.some(l => l.kind === 'rule' && l.rule === 'owner discard')
/** The Tools a move may take: from a Pokemon the attack does not spare, to another one it does not spare, and only where there is such a place. */
function tools(e: Effect, t: PlayTable, step: Step): ReturnType<typeof toStrip> {
  const s = step as Extract<Step, { do: 'move energy' }>, o = toStrip(e, t, s.from, s.take[0], 'move'), ok = o.ok.filter(c => { const host = t.host(c); return !safe(e, host, t) && targets(e, s.to, t).some(g => g.id !== host.id && !safe(e, g, t)) })
  return { ...o, ok, most: Math.min(ok.length, o.most), least: Math.min(ok.length, o.least) }
}
/** Whether a lasting effect keeps damage counters from being put on this card by that one. */
const noCountersFrom = (t: PlayTable, c: GameCard, by: GameCard | undefined, attack: boolean) => lasting(blankOf(c), c, t, ['no counters']).some(({ effect: f }) => f.rule === 'no counters' && (!f.attack || attack) && (!f.from || (!!by && f.from.some(k => fitsNow(k, by, t)))))
const blocksCounters = (e: Effect, c: GameCard, t: PlayTable) => c.holder !== e.seat && (e.hit || e.power) && noCountersFrom(t, c, e.by ? t.all().find(q => q.id === e.by) : undefined, !!e.hit)
/** Takes damage counters off a Pokémon without healing it or placing them anywhere. */
const shedCounters = (t: PlayTable, c: GameCard, n: number) => {
  const had = c.counters.white ?? 0, k = Math.min(had, Math.round(n / 10)); if (!k) return 0
  if (k === had) delete c.counters.white; else c.counters.white = had - k
  t.say(c.holder, `: ${k * 10} damage is removed from ${plain(t, c)} and not placed anywhere`); return k * 10
}
const immune = (e: Effect, c: GameCard, w: Special, t: PlayTable) => lasting(e, c, t).some(q => q.effect.rule === 'no conditions' && (!q.effect.which || q.effect.which.includes(w)))
/** Abilities that wait for a Pokémon to be Knocked Out by an attack. */
function beatenAbilities(to: GameCard, by: GameCard, active: boolean, t: PlayTable, had: number) {
  if (by.holder === to.holder) return
  const lines = (c: GameCard) => text(t, c).lines
  const own = lines(to).some(l => l.kind === 'ability' && l.when === 'beaten' && (!l.full || !had) && (!l.ko || koMatches(l.ko, to, to.holder, t))) || active && lines(to).some(l => l.kind === 'ability' && l.orBeaten)
  if (own) { t.use(`${to.id} falls`); t.later(to, 'beaten', by, to) }
  for (const m of t.mons(to.holder)) if (m.card.id !== to.id && lines(m.card).some(l => l.kind === 'ability' && l.when === 'beaten' && (!l.full || !had) && l.ko && koMatches(l.ko, to, m.card.holder, t))) t.later(m.card, 'beaten', by, to)
}
/** Those that do something however they are Knocked Out: Poison, damage counters and an attack of their own count as well. */
export function falls(t: PlayTable) {
  for (const s of t.seats()) for (const { card: c, damage } of t.mons(s)) {
    const cap = capacity(c, t); if (!cap) continue
    if (damage >= cap && c.spared !== damage && !t.used(`${c.id} falls`)) {
      if (text(t, c).lines.some(l => l.kind === 'ability' && l.when === 'beaten' && l.any)) { t.use(`${c.id} falls`); t.later(c, 'beaten', c, c) }
    }
    for (const l of text(t, c).lines) if (l.kind === 'ability' && l.when === 'hp' && l.hp === cap - damage && !(l.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(c, w)) && (!l.needs || holdsTrue({ ...blankOf(c), by: c.id }, l.needs, t))) t.later(c, 'beaten', c, c)
  }
}
/** What one damage to a card comes to before any coin is tossed, so that a redirect is judged on what will really come. Says and changes nothing. */
function prepare(e: Effect, to: GameCard, n: number, t: PlayTable, by: GameCard, apply = false, through = false) {
  const era = eraOf(t)
  // In the WotC era, damage an attack does to itself counts as attack damage, so Weakness and Resistance apply.
  const self = by.id === to.id && era === 'wotc'
  const active = (t.mons(to.holder).find(m => m.card.id === to.id)?.slot === 'active' && to.holder !== by.holder) || self
  if (!apply && e.hit && to.holder !== by.holder && lasting(e, by, t, ['bench counts']).length) apply = true
  if (e.hit && lasting(blankOf(by), by, t, ['doubled']).some(({ effect: f }) => f.rule === 'doubled' && f.attack === e.hit!.name && (f.self || by.id !== to.id))) n *= 2
  // Attacks do not reach a Benched Pokemon that prevents them.
  const safe = !active && !!e.hit && by.id !== to.id && /As long as this Pokemon is on your Bench, prevent all damage done to this Pokemon by attacks/i.test(field(t.print(to), 'text'))
  const l = (c: GameCard) => lasting(e, c, t).filter(q => applies(e, q, by, to, t)), [mine, theirs] = [l(by), l(to)]
  const ignore = [...through ? ['weakness', 'resistance'] : [], ...e.hit?.ignore ?? [], ...e.ignores ?? [], ...e.todo.flatMap(q => (q.step.do === 'ignore' ? q.step.what : [])), ...(active && mine.some(q => q.effect.rule === 'ignores effects') ? ['effects'] : [])]
  // "Any effects" does not include effects that change Weakness or Resistance.
  const affectsWeakness = (rule: Lasting['rule']) => rule === 'no weakness' || rule === 'weakness is' || rule === 'no resistance' || rule === 'resistance is' || rule === 'weak times' || rule === 'resistance counts'
  return { by, n, safe, front: active || apply && to.holder !== by.holder, ignore, era, mine, theirs: ignore.includes('effects') ? theirs.filter(q => affectsWeakness(q.effect.rule)) : theirs }
}
/** The damage that a redirect could still move off this card: what is due after what is already moved off it, before any coin. */
const pendingDamage = (e: Effect, by: GameCard | undefined, to: GameCard, t: PlayTable, n = e.hit?.n ?? 0, apply = false, through = false): number => {
  if (!by || n <= 0) return 0
  const p = prepare(e, to, n, t, by, apply, through); if (p.safe || by.id === to.id || p.ignore.includes('effects')) return 0
  const left = damage({ by: face(t, p.by), to: face(t, to), n: p.n, active: p.front, ignore: p.ignore, era: p.era, mine: p.mine, theirs: p.theirs.filter(q => !(q.effect.rule === 'takes less' && q.effect.coin)) }).n
  return left - (e.cut && (e.cutFor === undefined || e.cutFor === to.id) ? Math.min(e.cut, left) : 0)
}
/** The card that does the damage a redirect is about: the one the redirect was made for, or else the one that is attacking now. */
const redirectBy = (e: Effect, s: { source?: string }, t: PlayTable) => (s.source && t.all().find(c => c.id === s.source)) || attackerOf(e, t)
/** Whether a guard can move its damage now: what is due to the damaged card is at least what it takes. */
function movable(e: Effect, s: Extract<Step, { do: 'redirect' }>, t: PlayTable): boolean {
  const from = s.from ? targets(e, s.from, t)[0] : undefined, [to] = targets(e, s.to, t)
  if (!from || !to || safe(e, to, t)) return false
  const next = e.todo.find(x => x.prepped && (x.step.do === 'hit' || x.step.do === 'damage')), st = next?.step
  const amount = st?.do === 'damage' ? number(e, st.n, t) : e.hit?.n ?? 0
  return pendingDamage(e, redirectBy(e, s, t), from, t, amount, st?.do === 'damage' && !!st.apply, st?.do === 'damage' && !!st.through) >= s.n
}
/** Damage from this attack to one card. */
function strike(e: Effect, to: GameCard, n: number, t: PlayTable, /** Weakness and Resistance count on the Bench too. */ apply = false, /** They do not count at all. */ through = false): number {
  if (to.zone === 'table' && isDown(t, to) && !revealDown(to, t)) return 0
  const by = attackerOf(e, t), slot = t.mons(to.holder).find(m => m.card.id === to.id)?.slot, cutting = e.cut && (e.cutFor === undefined || e.cutFor === to.id) ? e.cut : 0, cutWhy = e.cutWhy; delete e.cut; delete e.cutWhy; delete e.cutFor; if (!by) return 0
  if (n <= 0) { if (e.hit && by.id !== to.id && to.holder !== by.holder) t.struck(e, to, 0); return 0 }
  const era = eraOf(t)
  if (by.id === to.id) {
    if (rules(to, t, 'no own damage').length) { t.say(to.holder, `: ${plain(t, to)} takes no damage from its own attack`); return 0 }
    if (era !== 'wotc') {
      // Modern rules: what it does to itself is not changed by anything.
      if (e.hit && lasting(blankOf(by), by, t, ['doubled']).some(({ effect: f }) => f.rule === 'doubled' && f.attack === e.hit!.name && f.self)) n *= 2
      const half = lasting(e, to, t).find(q => q.effect.rule === 'halved')?.effect, had = harm(t, to), cap = capacity(to, t), more = n + selfMore(e, to, t), self = half?.rule === 'halved' ? halve(more, half.up) : more; if (!self) return 0; if (e.hit) t.struck(e, to, self); t.hurt(to, self); if (cap && had < cap && had + self >= cap) fell(to, by, had, true, t); return self
    }
    // WotC rules: its own damage is attack damage, subject to Weakness, Resistance and defender effects.
    n += selfMore(e, to, t)
  }
  const pre = prepare(e, to, n, t, by, apply, through), { ignore, mine, theirs } = pre; n = pre.n
  const active = slot === 'active' && to.holder !== by.holder
  if (pre.safe) { t.struck(e, to, 0, true); t.say(to.holder, `: ${plain(t, to)} takes no damage on the Bench`); return 0 }
  const chancy = (f: Lasting) => f.rule === 'takes less' && !!f.coin, worked = (l: Lasts[]) => damage({ by: face(t, by), to: face(t, to), n, active: pre.front, ignore, era: pre.era, mine, theirs: l })
  const attack = !!e.hit; let r = worked(theirs.filter(q => !chancy(q.effect))), bite = 0
  // A coin is only flipped if there is damage it could be about.
  if (r.n && !ignore.includes('effects')) {
    const won = new Map<Lasts, Lasting>()
    for (const q of theirs) if (chancy(q.effect)) {
      const f = q.effect; if (f.rule !== 'takes less') continue
      if (f.coin === 'until tails') { const { heads } = toss(t, to.holder, 'until tails', q.why, undefined, e); if (heads > 0) won.set(q, { ...f, n: typeof f.n === 'number' ? f.n * heads : f.n }) }
      else if (toss(t, to.holder, 1, q.why, undefined, e).heads > 0) won.set(q, f)
    }
    if (won.size) r = worked(theirs.flatMap(q => (won.has(q) ? [{ ...q, effect: won.get(q)! }] : chancy(q.effect) ? [] : [q])))
    if (r.n) {
      e.shields ??= {}; let blocked = ''
      for (const q of theirs) if (q.effect.rule === 'prevent on heads') { const key = shieldKey(to, q); if (!(key in e.shields)) { e.shields[key] = q.effect.tails ? toss(t, e.seat, 1, q.why, undefined, e).heads === 0 : toss(t, to.holder, 1, q.why, undefined, e).heads > 0; if (e.shields[key] && q.effect.bites) bite += q.effect.bites } if (e.shields[key] && !blocked) blocked = q.why }
      if (blocked) { r.n = 0; r.how.push(`prevented by ${blocked}`) }
      e.shields[`seen|${to.id}`] = true
    }
  }
  if (bite) { const back = damage({ by: face(t, to), to: face(t, by), n: bite, active: true, ignore: [], era: pre.era, mine: [], theirs: [] }); if (back.n) t.hurt(by, back.n, [bite, ...back.how].join(' ')) }
  const cut = cutting && !ignore.includes('effects') ? Math.min(cutting, r.n) : 0; if (cut) { r.n -= cut; r.how.push(`${cut} less${cutWhy ? ` by ${cutWhy}` : ''}`) }
  const had = harm(t, to), cap = capacity(to, t), final = r.n, spent = ignore.includes('effects') || r.how.some(h => h.startsWith('prevented')) ? [] : theirs.flatMap(q => (q.effect.rule === 'takes less' && q.effect.once && q.card ? [q.card] : []))
  if (attack && cap && had < cap && had + r.n >= cap && !ignore.includes('effects')) for (const q of theirs) if (q.effect.rule === 'survives' && !(q.effect.full && had) && r.n >= (q.effect.least ?? 0) && (!q.effect.coin || toss(t, to.holder, 1, q.why, undefined, e).heads)) { if (q.effect.to) { t.struck(e, to, final); t.note(by.holder, { kind: 'hit', id: to.id, n: final, active: slot === 'active', move: e.hit?.name } satisfies Hit); t.say(to.holder, `: ${plain(t, to)} is not Knocked Out and goes into the deck with all that is attached to it, because of ${q.why}`); t.leave(to, q.effect.to); return 0 } r.n = Math.max(0, cap - q.effect.hp - had); r.how.push(`${q.effect.hp} HP left because of ${q.why}`); if (q.effect.once) spent.push(q.card!); break }
  const how = r.how.length ? [n, ...r.how].join(' ') : ''
  t.struck(e, to, r.n, r.how.some(h => h.startsWith('prevented')))
  t.note(by.holder, { kind: 'hit', id: to.id, n: final, active: slot === 'active', move: e.hit?.name } satisfies Hit)
  if (r.n) t.hurt(to, r.n, how, by); else t.say(to.holder, `: ${plain(t, to)} takes no damage${how ? ` (${how})` : ''}`)
  const look = [...new Set([...unread(e, to, t), ...([...mine, ...theirs].some(q => q.ability) ? stoppers(t) : [])])]; if (look.length) t.say(to.holder, `: look at ${look.join(' and ')}, whose text may change that`)
  if (attack && r.n) { t.use(`${by.id} hits`); if (active) t.use(`${by.id} hits the front`); if (by.holder !== to.holder) t.use(`${to.id} is hit`) }
  if (r.n && attack && by.id !== to.id) react(to, by, t, r.n, e)
  if (r.n && attack && active) for (const { effect: f } of mine) if (f.rule === 'afflicts') for (const w of f.which) if (!immune(e, to, w, t)) t.afflict(to, w)
  if (attack && r.n) t.unmark(to, q => (q as { broken?: true }).broken === true)
  for (const id of spent) shed(id, t)
  if (attack && r.n && cap && had + r.n >= cap) beatenAbilities(to, by, active, t, had)
  if (attack && r.n && cap && had < cap && had + r.n >= cap) fell(to, by, had, slot === 'active', t)
  // What an attack before made of it.
  if (attack && r.n && by.holder !== to.holder) for (const { effect: f, why } of lasting(blankOf(to), to, t, ['pays back', 'takes along', 'falls when hit', 'grudge'])) {
    if (f.rule === 'pays back') { if (f.coin && !toss(t, to.holder, 1, why, undefined, e).heads) continue; const target = f.typed ? targets(blankOf(to), { side: 'opponent', at: 'active' }, t)[0] ?? by : by, n = r.n * (f.twice ? 2 : 1), hit = f.typed ? damage({ by: face(t, to), to: face(t, target), n, active: true, ignore: [], mine: [], theirs: [] }) : { n }; if (hit.n) t.hurt(target, hit.n, why) } if (f.rule === 'takes along' && cap && had + r.n >= cap) e.todo.push({ as: e.seat, step: { do: 'knock out', on: { who: 'this' } } })
    if (f.rule === 'grudge' && cap && had + r.n >= cap) e.todo.push({ as: to.holder, step: { do: 'strip', take: [{ n: 1, of: [{ is: 'energy' }] }], from: { who: 'this' } } })
    if (f.rule === 'falls when hit' && cap && had + r.n < cap && (!f.from || f.from.some(k => fitsNow(k, by, t)))) t.beat(to)
  }
  if (attack && r.n && by.holder !== to.holder) for (const { effect: f, why, ability } of lasting(blankOf(to), to, t, ['strikes back'])) if (f.rule === 'strikes back' && !(ability && noCountersFrom(t, by, to, false)) && (!f.from || f.from.some(k => fitsNow(k, by, t))) && !(ability && untouched(by, t))) { const n = f.dealt ? r.n : typeof f.n === 'number' ? f.n * 10 : 0; if (n) t.hurt(by, n, why) }
  return r.n
}
/** What attached cards do because an attack beat a Pokémon. The one that takes it out of play comes last. */
function fell(to: GameCard, by: GameCard, had: number, active: boolean, t: PlayTable) {
  const mine = by.holder === to.holder, does = (c: GameCard, on: boolean) => text(t, c).lines.filter(l => l.kind === 'beaten' && 'who' in l.on === on && !(mine && !l.any) && !(l.full && had)), all = t.all().filter(c => c.on && !c.under)
  const takes = (c: GameCard) => JSON.stringify(does(c, true)).includes('"fall to hand"'), own = all.filter(c => c.on === to.id && does(c, true).length)
  for (const c of [...(active ? all.filter(q => q.on !== to.id && q.holder === to.holder && does(q, false).length) : []), ...own.filter(c => !takes(c)), ...own.filter(takes)]) t.later(c, 'beaten', by)
}
const WHEN_HURT: Scene = { ability: true, hurt: true }
/** What a card does when its Pokemon is damaged, as far as it can be worked out at once. */
function reactions(c: GameCard, t: PlayTable): { steps: Step[]; name: string; i: number }[] {
  const s: Scene = c.on ? { ...WHEN_HURT, tied: true } : WHEN_HURT
  return text(t, c).lines.flatMap((l, i) => (l.kind === 'damaged' || l.kind === 'ability' && l.when === 'damaged' && !l.cost && !l.early) && l.steps && can(l.steps, s) && !(l.needs && !tests(l.needs, s)) ? [{ steps: l.steps, name: l.kind === 'ability' ? l.name : plain(t, c), i }] : [])
}
const fixedTarget = (m: Mon) => 'who' in m || !('pick' in m) || typeof m.pick !== 'number' || m.at === 'active'
const alone = (s: Step): boolean => s.do === 'flip' || s.do === 'shed' || s.do === 'draw' || s.do === 'ignore' || (s.do === 'pick up' && !Array.isArray(s.take) && 'who' in s.take && s.take.who === 'this') || (s.do === 'damage' && fixedTarget(s.to)) || (s.do === 'discard' && !!s.random && s.from.zone === 'hand' && s.from.who === 'opponent') || (s.do === 'if' ? s.steps.every(alone) : (s.do === 'counters' || s.do === 'condition' || s.do === 'heal' || s.do === 'cure') && ('who' in s.on || s.on.pick === 'all' || s.on.at === 'active' && s.on.pick === undefined))
/** Cards in play, with what is attached to them. */
const inPlay = (t: PlayTable) => {
  const mons = t.seats().flatMap(s => t.mons(s).map(m => m.card))
  return [...new Set([...mons, ...mons.flatMap(c => t.attached(c).filter(q => !q.under && q.on === c.id && !IS.energy(field(t.print(q), 'stage'), ''))), ...stadium(t)])]
}
/** What follows from damage, straight away if it needs no answer, or with the effect that did the damage if it does. */
function react(hurt: GameCard, by: GameCard, t: PlayTable, n = 0, on?: Effect) {
  const once = new Set<string>(), cap = capacity(hurt, t), beaten = !!cap && harm(t, hurt) >= cap, front = t.mons(hurt.holder).some(m => m.card.id === hurt.id && m.slot === 'active')
  const fire = (card: GameCard, name: string, steps: Step[], source: GameCard, power = false) => {
    if (mentions(steps, USED)) { if (!on?.hit?.name) return; steps = JSON.parse(JSON.stringify(steps).replaceAll(JSON.stringify(USED), JSON.stringify(on.hit.name))) }
    t.say(hurt.holder, `: ${name} of ${plain(t, source)}`)
    const ignores = steps.flatMap(q => q.do === 'ignore' ? q.what : [])
    if (!steps.every(alone) && on) {
      const was = { seat: on.seat, card: on.card, name: on.name, power: on.power, attacker: on.attacker, took: on.took }
      on.todo.unshift(
        { as: card.holder, step: { do: 'source', card: source.id, seat: card.holder, name, ...(power ? { power: true as const } : {}), attacker: by.id, took: n } },
        ...entries(card.holder, steps.filter(q => q.do !== 'ignore')),
        { as: was.seat, step: { do: 'source', card: was.card, seat: was.seat, name: was.name, ...(was.power ? { power: true as const } : {}), ...(was.attacker ? { attacker: was.attacker } : {}), ...(was.took !== undefined ? { took: was.took } : {}) } },
      )
      return
    }
    const e: Effect = { ...blank(card.holder, card, name, 0), by: source.id, attacker: by.id, took: n, ...(ignores.length ? { ignores } : {}), ...(power ? { power: true as const } : {}) }
    e.todo = entries(e.seat, steps.filter(q => q.do !== 'ignore')); run(e, t)
  }
  for (const c of inPlay(t)) for (const r of reactions(c, t)) {
    const l = text(t, c).lines[r.i]
    if (l.kind === 'damaged') {
      if (!front || c.on !== hurt.id) continue
      if ('who' in l.on && l.on.who === 'attached' && !fitsNow((({ who: _, ...kind }) => kind)(l.on), hurt, t)) continue
      if (l.least && n < l.least || l.from && !l.from.some(k => fitsNow(k, by, t)) || l.needs && !holdsTrue({ ...blankOf(c), by: hurt.id }, l.needs, t)) continue
      fire(c, r.name, r.steps, hurt)
    } else if (l.kind === 'ability') {
      const host = c.on ? t.host(c) : c
      if (hushed(c, l.label, l.name, false, t)) continue
      if (l.notSpecial && (l.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(host, w))) continue
      if (l.notBeaten && beaten) continue
      if (!l.on && c.id !== hurt.id) continue
      const probe: Effect = { ...blank(c.holder, c, '', 0), by: c.id }
      if (l.on && !targets(probe, l.on, t).some(q => q.id === hurt.id)) continue
      if (!l.on && !targets(probe, { who: 'this' }, t).some(q => q.id === hurt.id)) continue
      if (l.attacker && (l.attacker === true ? !by || (c.on ? t.host(c) : c)?.id !== by.id : !l.attacker.some(k => fitsNow(k, by, t))) || l.foe && by.holder === c.holder) continue
      if (l.needs && !holdsTrue(probe, l.needs, t)) continue
      // "You can't put more than 2 damage counters in this way" counts for all cards with it together.
      // "During your opponent's turn" and "once" for a reaction: only in the turn of the other player, and once in that turn.
      if (l.turn === 'theirs' && t.whose() === c.holder) continue
      if (l.use === 'once') { const key = `${c.id} reacts ${r.i}`; if (t.used(key)) continue; t.use(key) }
      if (r.steps.some(s => s.do === 'counters' && s.most !== undefined)) { const key = `${c.holder} ${r.name}`; if (once.has(key)) continue; once.add(key) }
      fire(c, r.name, r.steps, c, true)
    }
  }
  for (const { effect: f, why } of lasting(blankOf(hurt), hurt, t, ['reacts'])) if (f.rule === 'reacts') {
    if (f.least && n < f.least || f.notBeaten && beaten || !can(f.steps, WHEN_HURT)) continue
    fire(hurt, why, f.steps, hurt)
  }
}
/** What cards in play may do when an attack would do damage to this card, before the damage. */
function prehit(e: Effect, to: GameCard, t: PlayTable): Entry[] {
  const out: Entry[] = [], by = (e.attacker && t.all().find(c => c.id === e.attacker)) || attackerOf(e, t), foe = !!by && by.holder !== to.holder, dealer = attackerOf(e, t)
  const mark = (v: any): any => (Array.isArray(v) ? v.map(mark) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, k === 'on' || (v.do === 'reduce' && k === 'n') ? q : mark(q)])) : v)
  const stamp = (v: any): any => { const q = mark(v); const add = (x: any): void => { if (!x || typeof x !== 'object') return; if (Array.isArray(x)) return x.forEach(add); if (x.do === 'reduce') x.on = { who: 'one', id: to.id }; if (x.do === 'redirect') { x.from = { who: 'one', id: to.id }; x.source = dealer?.id } for (const val of Object.values(x)) add(val) }; add(q); return q }
  for (const c of inPlay(t)) {
    const host = t.host(c)
    for (const l of text(t, c).lines) {
      if (l.kind !== 'ability' || l.when !== 'damaged' || !l.early || !l.steps) continue
      if (!e.hit && !(l.fromPower && e.power)) continue
      if (l.foe && !foe || l.attacker && (l.attacker === true ? (!by || host.id !== by.id) : (!by || !l.attacker.some(k => fitsNow(k, by, t))))) continue
      if (hushed(c, l.label, l.name, false, t) || l.notSpecial && (l.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(host, w))) continue
      const probe: Effect = { ...blank(c.holder, c, l.name, 0), by: c.id, ...(by ? { attacker: by.id } : {}) }, on = l.on ?? (c.on ? { who: 'one', id: host.id } : { who: 'this' })
      if (!targets(probe, on, t).some(q => q.id === to.id) || l.needs && !holdsTrue(probe, l.needs, t)) continue
      const was = { seat: e.seat, card: e.card, name: e.name, power: e.power, attacker: e.attacker, took: e.took }, steps = stamp(JSON.parse(JSON.stringify(l.steps))) as Step[]
      for (const x of steps) if (x.do === 'may' && x.steps[0]?.do === 'redirect') x.text = `Do ${x.steps[0].n} of the damage to ${plain(t, to)} instead, to ${plain(t, host)}?`
      out.push(
        { as: c.holder, step: { do: 'source', card: c.id, seat: c.holder, name: l.name === 'Effect' ? plain(t, c) : l.name, power: true, ...(by ? { attacker: by.id } : {}), took: e.hit?.n ?? 0 } },
        ...entries(c.holder, steps),
        { as: was.seat, step: { do: 'source', card: was.card, seat: was.seat, name: was.name, ...(was.power ? { power: true as const } : {}), ...(was.attacker ? { attacker: was.attacker } : {}), ...(was.took !== undefined ? { took: was.took } : {}) } },
      )
    }
  }
  return out
}

/** Cards of the opponent that can be put on their Bench or into their hand. */
/** Supporter cards whose text can be used. */
interface Supporter { card?: GameCard; print: ReturnType<PlayTable['print']>; name: string }
/** Whether what is still to be done puts a Pokémon in the Active place, so that the place stays open until then. */
const playsActive = (steps: unknown): boolean => !!steps && typeof steps === 'object' && ('do' in steps && steps.do === 'play active' || Object.values(steps).some(playsActive))
const helpers = (e: Effect, s: Step & { do: 'use supporter' }, t: PlayTable): Supporter[] => {
  // A Supporter played this turn lies in play until the turn ends, wherever its card is now.
  if (s.from === 'played') {
    const seen = new Set<string>(), all: Supporter[] = []
    for (const print of t.sent()) {
      if (!fits({ is: 'supporter' }, print)) continue
      const key = `${print.name}\n${JSON.stringify(print.fields)}`; if (seen.has(key)) continue
      seen.add(key); all.push({ print, name: print.name.replace(/ \([^()]*\)$/, '') })
    }
    return all
  }
  const cards = s.from === 'turned' ? t.seats().flatMap(seat => t.lying(seat, PRIZES)).filter(c => !!c.up && c.id === e.turned?.at(-1)) : t.pile(s.from === 'your hand' ? e.seat : opponents(e, t)[0], s.from === 'their discard' ? 'discard' : 'hand').filter(c => fitsCard({ is: 'supporter' }, c, t))
  return cards.map(card => ({ card, print: t.print(card), name: plain(t, card) }))
}
/** Who can leave the Active Spot by it, and who can come there. */
function swaps(e: Effect, s: Step & { do: 'switch' }, t: PlayTable) {
  const goal = s.up && targets(e, s.up, t).map(c => c.id), mons = t.mons(s.who === 'you' ? e.seat : opponents(e, t)[0]), me = t.all().find(c => c.id === e.by), can = (c: GameCard) => s.who === 'you' || !safe(e, c, t), front = mons.find(m => m.slot === 'active' && (!s.out || fitsNow(s.out, m.card, t)))
  const locked = front && !s.retreat && lasting(e, front.card, t, ['no switch']).length > 0; if (locked) return { active: undefined, all: [], guarded: front.card }
  const some = mons.filter(m => m.slot !== 'active' && (!goal || goal.includes(m.card.id)) && (!s.of || fitsNow(s.of, m.card, t)) && !(s.except && me && plain(t, me) === plain(t, m.card)) && (s.left === undefined || (capacity(m.card, t) || Infinity) - m.damage <= s.left) && (s.hpAtLeast === undefined || capacity(m.card, t) >= s.hpAtLeast)), all = some.filter(m => can(m.card))
  return { active: front && can(front.card) ? front : undefined, all, guarded: front && !can(front.card) ? front.card : some.find(m => !can(m.card))?.card }
}

/** Cards of these kinds in a hand or a discard pile, whoever they belong to. */
const there = (e: Effect, from: Place, of: Kind[], t: PlayTable, milled = false) => { const seat = from.who === 'opponent' ? opponents(e, t)[0] : e.seat, l = milled ? t.pile(seat, 'discard').filter(c => e.milled?.includes(c.id)) : t.pile(seat, from.zone as 'hand'); return l.filter(c => of.some(k => fitsCard(k, c, t))).reverse() }
/** The same for what is chosen among them, with how many it takes. */
function outside(e: Effect, s: Step & { do: 'lose' }, t: PlayTable) {
  const [p] = s.take, ok = there(e, s.from, p.of, t).filter(c => !staysCard(e, c, 'lost', t)), most = Math.min(ok.length, typeof p.n === 'number' ? p.n : Infinity)
  const anyCard = p.of.some(isAnyCard) && (s.from.zone === 'deck' || s.from.zone === 'discard') && (p.upTo || p.n === 'any')
  const least = p.upTo ? strictChoice(e, t) ? most ? Math.min(most, Math.max(1, p.atLeast ?? 0)) : 0 : Math.min(most, p.atLeast ?? 0) : anyCard ? most ? Math.min(most, Math.max(1, p.atLeast ?? 1)) : 0 : p.n === 'any' ? 0 : most
  return { ok, most, least }
}
const thrownOut = (e: Effect, of: Kind[], t: PlayTable) => t.pile(e.seat, 'discard').filter(c => e.milled?.includes(c.id) && of.some(k => fitsCard(k, c, t)))
/** Cards of a card that are not in play that can lend their attacks: a LEGEND half needs both halves in play. */
const lendsAttacks = (p: { name: string; fields: Record<string, string> }) => !/^Legend/.test(field(p, 'stage'))
/** Whether a GX attack or VSTAR Power is still available to be copied by this player. */
const canCopyAttack = (e: Effect, a: Attack, t: PlayTable) => !(isGx(a) && t.done(e.seat, 'gx')) && !(isVstar(a) && t.done(e.seat, 'vstar'))
/** Attacks of cards that are not in play that can currently be copied. */
const attacksOn = (e: Effect, cards: GameCard[], of: Kind, t: PlayTable) => cards.filter(c => fitsCard(of, c, t) && lendsAttacks(t.print(c))).flatMap(c => textOf(t.print(c)).attacks.filter(a => canCopyAttack(e, a, t)).map(a => ({ c, a }))), lentBy = (e: Effect, s: Step & { do: 'copy from pile' }, t: PlayTable) => attacksOn(e, there(e, s.from, [s.of], t, !!s.milled), s.of, t)
/** Cards on top of a deck that can be chosen. */
function offered(e: Effect, q: Entry, s: Extract<Todo, { do: 'sifted' }>, t: PlayTable) {
  const seat = s.of === 'opponent' ? opponents(e, t)[0] : e.seat, all = [...t.pile(seat, 'deck')].reverse().filter(c => s.ids.includes(c.id)), [p] = s.take, ok = all.filter(c => p.of.some(k => fitsCard(k, c, t)) && (s.to !== 'bench' || mayEnter(t, seat, c)) && (s.to !== 'discard' || !staysCard(e, c, 'discard', t))), most = Math.min(ok.length, typeof p.n === 'number' ? p.n : Infinity, s.to === 'bench' ? t.room(seat) : Infinity)
  return { seat, all, ok, most, least: q.free || p.upTo || p.n === 'any' ? 0 : most }
}
/** Pokémon that can go when so many may stay on the Bench, and how many have to. */
const benchChoices = (e: Effect, s: Step & { do: 'keep benched' }, t: PlayTable) =>
  targets(e, { side: s.shuffleRest ?? 'you', at: 'bench' }, t)
function crowd(e: Effect, seat: number, left: number, t: PlayTable) { const bench = t.mons(seat).filter(m => m.slot !== 'active').map(m => m.card), all = bench.filter(c => !safe(e, c, t)); return { all, n: Math.min(all.length, bench.length - left) } }
/** Shows cards to everybody by their names, as their text says. */
const reveals = (seat: number, l: GameCard[], t: PlayTable) => t.say(seat, l.length ? `reveals ${l.map(c => plain(t, c)).join(', ')} from the top of their deck` : 'has no cards in their deck')
/** Whether this shows the cards that were looked at, or needs nobody to see them. If not, they are shown before it. */
const sees = (s: Todo | undefined): boolean => !!s && (s.do === 'rest' || 'from' in s && s.from === 'looked' || s.do === 'may' && s.steps.length === 1 && sees(s.steps[0]))
/** The names of the cards chosen from a discard pile, for whoever is asked about them. */
const chosenOnes = (e: Effect, seat: number, t: PlayTable) => t.pile(seat, 'discard').filter(c => e.looked.includes(c.id)).map(c => plain(t, c)).join(' and ') || 'no card'
type HandGuess = Extract<Step, { do: 'guess hand' }>
const guessPool = (seat: number, s: HandGuess, t: PlayTable) => t.pile(seat, 'hand').filter(c => (s.of && fitsCard(s.of, c, t) || !s.of && (s.what === 'kind' || fitsCard({ is: 'pokemon' }, c, t))))
// The choices must be independent of the hidden card, including for dual types.
const guessLabels = (s: HandGuess) => s.what === 'kind' ? ['Pokemon', 'Trainer', 'Energy'] : s.what === 'type' ? Object.values(TYPES) : s.what === 'named' ? [...(s.named ?? []).map(n => `${n} in its name`), 'Neither one'] : Array.from({ length: 40 }, (_, i) => String((i + 1) * 10))
/** The question the first thing to do needs an answer to, or null if it needs none. */
export function asks(e: Effect, t: PlayTable): PlayQuestion | null {
  const q = asking(e, t); return q && e.decides !== undefined ? { ...q, seat: e.decides } : q
}
function asking(e: Effect, t: PlayTable): PlayQuestion | null {
  const q = e.todo[0]; if (!q) return null
  const s = q.step, choose = (seat: number, hint: string, cards: PlayQuestion['cards'], least: number, most: number): PlayQuestion => ({ seat, text: hint, cards, least, most, choices: [{ port: PICK, label: least ? 'Choose' : 'Done' }] })
  const from = (p: Pick, place: Place | 'looked', what: string, limit?: number) => { const o = options(e, q, p, place, t, limit); return p.halves && !o.most || !o.most && !o.hidden || !o.all.length || !o.hidden && !p.upTo && o.least === o.most && o.ok.length === o.most ? null : choose(q.as, count(o.least, o.most, what), [...o.ok.map(card => ({ card, ok: true })), ...(o.hidden ? o.all.filter(c => !o.ok.includes(c)).map(card => ({ card, ok: false })) : [])], o.least, o.most) }
  const on = (m: Mon) => { const all = targets(e, m, t), cap = 'side' in m && m.most ? number(e, { each: 1, per: m.most }, t) : Infinity, n = 'pick' in m && typeof m.pick === 'number' ? Math.min(m.pick, cap) : cap, few = 'upTo' in m && !!m.upTo, least = few ? (m.least ?? 0) : n, most = Math.min(n, all.length); return q.ids || !all.length || (few ? !most || most < least : all.length <= n) ? null : choose(q.as, count(least, most, 'Pokémon'), all.map(card => ({ card, ok: true })), least, most) }
  switch (s.do) {
    case 'launch': return !s.chosen && headsChoice(e, t) ? { seat: q.as, text: 'Choose heads or tails for the first coin flip.', choices: [{ port: 'coin', value: 1, label: 'Heads' }, { port: 'coin', value: 0, label: 'Tails' }] } : null
    case 'may': return { seat: s.by === 'opponent' ? opponents(e, t)[0] : q.as, text: s.text ?? (s.by ? `Do you agree?${s.steps.some(q => 'from' in q && q.from === 'looked') ? ` It is about ${chosenOnes(e, q.as, t)}.` : ''}` : 'Do you want to?'), choices: [{ port: 'yes', label: 'Yes' }, { port: 'no', label: 'No' }] }
    case 'point out': return from(s.take[0], { zone: 'discard', who: 'you' }, 'from your discard pile')
    case 'show cards': return from(s.take[0], { zone: 'hand', who: 'you' }, 'from your hand to reveal')
    case 'lose': { if (s.random) return null; const { ok, least, most } = outside(e, s, t); return !most || least === most && ok.length === most ? null : choose(q.as, count(least, most, 'for the Lost Zone'), ok.map(card => ({ card, ok: true })), least, most) }
    case 'use effect': { const ok = there(e, s.from, [s.of], t, !!s.milled); return ok.length <= 1 ? null : choose(q.as, 'Choose the card whose effect you use.', ok.map(card => ({ card, ok: true })), 1, 1) }
    case 'copy from pile': if (s.top !== undefined) return null; { const all = lentBy(e, s, t); return all.length <= 1 ? null : { seat: q.as, text: 'Which attack do you use?', choices: all.map(({ c, a }, value) => ({ port: 'move', value, label: `${label(a)} – ${plain(t, c)}` })) } }
    case 'copied': { const seat = s.from.who === 'opponent' ? opponents(e, t)[0] : e.seat, all = attacksOn(e, t.pile(seat, 'deck').filter(c => s.ids.includes(c.id)), s.of, t); return all.length ? { seat: q.as, text: 'Which attack do you use?', choices: [...all.map(({ c, a }, value) => ({ port: 'move', value, label: `${label(a)} – ${plain(t, c)}` })), { port: 'no', label: 'No attack' }] } : null }
    case 'copy from hand': {
      const seat = s.who === 'opponent' ? opponents(e, t)[0] : q.as, moves = (card: GameCard) => (lendsAttacks(t.print(card)) ? textOf(t.print(card)).attacks.filter(a => (!s.nonGX || !isGx(a)) && canCopyAttack(e, a, t)) : [])
      if (!q.ids) { const all = [...t.pile(seat, 'hand')].reverse().filter(c => fitsCard(s.of, c, t) && (!s.withAttacks || moves(c).length > 0)); return !all.length ? null : choose(q.as, `Choose a Pokemon from ${seat === q.as ? 'your' : "your opponent's"} hand.`, all.map(card => ({ card, ok: true })), 1, 1) }
      const card = t.pile(seat, 'hand').find(c => c.id === q.ids![0]), attacks = card ? moves(card) : []
      return attacks.length <= 1 ? null : { seat: q.as, text: 'Which attack do you use?', choices: attacks.map((a, value) => ({ port: 'move', value, label: label(a) })) }
    }
    case 'bench milled': { const all = thrownOut(e, s.of, t).filter(c => mayEnter(t, q.as, c)), most = Math.min(all.length, t.room(q.as)); return most > 0 ? choose(q.as, 'Choose which of the discarded Pokémon you put onto your Bench.', all.map(card => ({ card, ok: true })), 0, most) : null }
    case 'attach milled': return thrownOut(e, s.of, t).length ? on(s.to) : null
    case 'sort top': { const c = s.id && t.pile(opponents(e, t)[0], 'deck').find(c => c.id === s.id); if (c && s.to && !q.ids && s.of.some(k => fitsCard(k, c, t))) return { ...choose(q.as, 'You may put this card in the Lost Zone.', [{ card: c, ok: true }], 0, 1), choices: [{ port: PICK, label: 'Done' }] }; return c && !q.ids ? { seat: q.as, text: 'This is the card.', cards: [{ card: c, ok: false }], least: 0, most: 0, choices: [{ port: PICK, label: 'Done' }] } : null }
    case 'they pick': { const hand = t.pile(q.as, 'hand'); return hand.length > 1 && !q.ids ? choose(opponents(e, t)[0], 'Choose a card of the other hand to shuffle into the deck.', hand.map(card => ({ card, ok: true })), 1, 1) : null }
    case 'glance': { const c = s.id && t.pile(opponents(e, t)[0], 'hand').find(c => c.id === s.id); return c && !q.ids ? { seat: q.as, text: 'This is the card.', cards: [{ card: c, ok: false }], least: 0, most: 0, choices: [{ port: PICK, label: 'Done' }] } : null }
    case 'cross energy': { const l = crossed(e, s, t); return l.length <= 1 ? null : choose(q.as, `Choose the ${s.first ? 'other' : 'first'} Energy card to switch.`, l.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), 1, 1) }
    case 'look at prize': {
      const l = t.lying(s.who === 'you' ? q.as : opponents(e, t)[0], PRIZES); if (q.ids || !l.length) return null
      if (s.n === 1 && s.at === undefined && l.length > 1) return { seat: q.as, text: 'Which Prize card?', choices: l.map((_, i) => ({ port: 'n', value: i, label: String(i + 1) })) }
      return { seat: q.as, text: s.n === 1 ? 'This is the Prize card.' : 'These are the Prize cards.', cards: (s.n === 1 ? l.slice(s.at ?? 0, (s.at ?? 0) + 1) : l).map(card => ({ card, ok: false })), least: 0, most: 0, choices: [{ port: PICK, label: 'Done' }] }
    }
    case 'add prize': {
      if (s.from.zone === 'deck') return null
      const p = s.take?.[0]; if (!p) return null
      const seat = s.from.who === 'opponent' ? opponents(e, t)[0] : q.as, o = options(e, q, p, s.from, t, Infinity, seat)
      if (!o.most || !o.all.length || o.least === o.most && o.ok.length === o.most) return null
      const where = s.from.zone === 'discard' ? 'discard pile' : 'hand'
      return choose(q.as, count(o.least, o.most, `from ${seat === q.as ? 'your' : "your opponent's"} ${where}`), [...o.ok.map(card => ({ card, ok: true })), ...(o.hidden ? o.all.filter(c => !o.ok.includes(c)).map(card => ({ card, ok: false })) : [])], o.least, o.most)
    }
    case 'discard prize': {
      const prizes = t.lying(q.as, PRIZES)
      return s.at !== undefined || prizes.length < 2 ? null : { seat: q.as, text: 'Which Prize card do you discard?', choices: prizes.map((c, value) => ({ port: 'n', value, label: c.up ? plain(t, c) : String(value + 1) })) }
    }
    case 'take prizes': {
      const seat = s.who === 'opponent' ? opponents(e, t)[0] : q.as
      if (s.of) {
        const down = t.lying(seat, PRIZES).map((card, i) => ({ card, i })).filter(({ card }) => !card.up && s.of!.some(k => fitsCard(k, card, t)))
        return down.length > 1 ? choose(q.as, s.reveal ? 'Choose the Prize card to reveal.' : 'Choose the Prize card.', down.map(({ card }) => ({ card, ok: true })), 1, 1) : null
      }
      if (s.pick) {
        if (s.at !== undefined) return null
        const down = t.lying(seat, PRIZES).map((card, i) => ({ card, i })).filter(({ card }) => !card.up)
        return down.length > 1 ? { seat: q.as, text: 'Which Prize card?', choices: down.map(({ i }) => ({ port: 'n', value: i, label: String(i + 1) })) } : null
      }
      if (!s.upTo || s.chosen !== undefined) return null
      const left = t.prizes(seat).left, most = Math.min(left, typeof s.n === 'number' ? s.n : left)
      return most > 0 ? { seat: q.as, text: 'How many Prize cards?', choices: Array.from({ length: most + 1 }, (_, i) => ({ port: 'n', value: i, label: String(i) })) } : null
    }
    case 'trade prize': {
      const seat = prizeSeat(s.who, q.as, e, t), l = t.lying(seat, PRIZES).map((card, i) => ({ card, i })).filter(({ card }) => !card.up); if (s.at !== undefined || l.length <= 1) return null
      return { seat: q.as, text: 'Which Prize card?', choices: l.map(({ i }) => ({ port: 'n', value: i, label: String(i + 1) })) }
    }
    case 'hide coin': {
      if (s.heads === undefined) q.step = { ...s, heads: tailsOnly(q.as, t) ? false : headsFor(e, t) ? true : t.secretCoin() }
      const h = q.step as Extract<Step, { do: 'hide coin' }>, foe = opponents(e, t)[0]
      return h.guess !== undefined || foe === undefined ? null : { seat: foe, text: 'Guess whether the coin is heads or tails.', choices: [{ port: 'coin', value: 0, label: 'Heads' }, { port: 'coin', value: 1, label: 'Tails' }] }
    }
    case 'guess hand': {
      const pool = guessPool(q.as, s, t)
      if (!q.ids) return pool.length ? choose(q.as, 'Choose a card to put face down.', pool.map(card => ({ card, ok: true })), 1, 1) : null
      const card = pool.find(c => c.id === q.ids![0])
      if (!card || s.guess !== undefined) return null
      const text = s.what === 'hp' ? `How many HP does ${plain(t, card)} have?` : s.what === 'type' ? 'Guess a type of the Pokémon.' : s.what === 'named' ? 'Guess what its name has.' : 'What kind of card is it?'
      return { seat: opponents(e, t)[0], text, choices: guessLabels(s).map((label, value) => ({ port: 'guess', value, label })) }
    }
    case 'guess prize': {
      const seat = prizeSeat(s.who, q.as, e, t), l = t.lying(seat, PRIZES)
      if (s.at === undefined) { const down = l.map((card, i) => ({ card, i })).filter(({ card }) => !card.up); if (down.length > 1) return { seat: q.as, text: 'Which Prize card?', choices: down.map(({ i }) => ({ port: 'n', value: i, label: String(i + 1) })) } }
      if (s.guess === undefined) return { seat: q.as, text: 'What do you guess?', choices: s.of.map((k, i) => ({ port: 'kind', value: i, label: k.is === 'energy' ? 'Energy card' : k.is === 'trainer' ? 'Trainer card' : k.is === 'pokemon' ? 'Pokemon card' : k.is })) }
      return null
    }
    case 'turn prize': {
      if (s.n === 'all') return null
      const foe = opponents(e, t)[0], seats = s.who === 'both' ? [q.as, ...(foe === undefined ? [] : [foe])] : [prizeSeat(s.who, q.as, e, t)]
      const l = seats.flatMap(seat => t.lying(seat, PRIZES).map((card, i) => ({ card, i, seat }))), at = s.at ?? [], limit = typeof s.n === 'number' ? s.n : Infinity
      const down = l.map((w, k) => ({ ...w, k })).filter(({ card, k }) => !card.up && !at.includes(k))
      if (!down.length || s.done || at.length >= limit) return null
      const exact = typeof s.n === 'number' && !s.upTo
      if (exact && down.length <= limit - at.length) return null
      const choices: PlayQuestion['choices'] = down.map(({ i, k, seat }) => ({ port: 'n', value: k, label: s.who === 'both' ? `${seat === q.as ? 'Yours' : "Opponent's"} ${i + 1}` : String(i + 1) }))
      if (!exact) choices.push({ port: 'done', label: 'Done' })
      return { seat: q.as, text: 'Which Prize card?', choices }
    }
    case 'markers': { if ('side' in s.on && s.on.spread) return null; const all = targets(e, s.on, t).filter(c => !q.ids || q.ids.includes(c.id)), seat = s.by === 'opponent' ? opponents(e, t)[0] ?? q.as : q.as; return q.ids || all.length <= 1 ? null : choose(seat, 'Choose a Pokemon to put a marker on.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'swap prize': {
      const hand = s.hand ? t.pile(q.as, 'hand') : []; return q.ids || hand.length <= 1 ? null : choose(q.as, 'Choose the card from your hand to switch with the Prize card.', hand.map(card => ({ card, ok: true })), 1, 1)
    }
    case 'choose': {
      const parts = e.text.split(/(?:^|[.:]) - /).slice(1), name = (i: number) => (s.names?.[i] ? s.names[i] : parts.length === s.of.length ? parts[i].replace(/\.$/, '') : `Choice ${i + 1}`), seat = s.by === 'opponent' ? opponents(e, t)[0] : q.as
      // All combinations of many would be too long a list, so they are chosen one after the other.
      if (s.orMore && s.of.length > 3) { const got = s.got ?? 0; return { seat, text: got ? 'What else do you choose?' : 'What do you choose first?', choices: [...s.of.flatMap((_, i) => (got >> i & 1 ? [] : [{ port: 'choose', value: 1 << i, label: name(i) }])), ...(bits(got) >= s.n ? [{ port: 'choose', value: 0, label: 'That is all' }] : [])] } }
      const choices = subsets(s.of.length, s.n, !!s.orMore).filter(b => !s.open || s.open.every((c, i) => !(b >> i & 1) || holdsTrue(e, c, t)) && s.of.every((l, i) => !(b >> i & 1) || l.every(st => !moveTool(st) || tools(e, t, st).ok.length > 0))).map(b => ({ port: 'choose', value: b, label: s.orMore && b === 2 ** s.of.length - 1 ? s.of.length === 2 ? 'Both' : 'All' : s.of.flatMap((_, i) => (b >> i & 1 ? [name(i)] : [])).join(' and ') }))
      // Nothing can be chosen, so nobody is asked, and the step does nothing.
      return choices.length ? { seat, text: 'What do you choose?', choices } : null
    }
    case 'look': {
      const other = s.of === 'opponent' && q.as === e.seat, top = number(e, s.top, t, q.as), l = q.ids || s.open || !other && sees(e.todo[1]?.step) ? [] : t.pile(other ? opponents(e, t)[0] : q.as, 'deck').slice(-top).reverse(); if (!l.length) return null
      return { seat: q.as, text: l.length === 1 ? 'This is the card.' : 'These are the cards, the top one first.', cards: l.map(card => ({ card, ok: false })), least: 0, most: 0, choices: [{ port: PICK, label: 'Done' }] }
    }
    case 'order': return choose(q.as, s.done.length ? 'Which card comes next?' : s.bottom ? 'Which card goes on the bottom?' : 'Which card comes on top?', s.left.flatMap(id => { const card = t.pile(s.of, 'deck').find(c => c.id === id); return card ? [{ card, ok: true }] : [] }), 1, 1)
    case 'put back': {
      if (!s.some) return null
      const all = t.pile(q.as, 'deck').filter(c => e.looked.includes(c.id)).reverse(); if (!all.length) return null
      return choose(q.as, count(0, all.length, 'to put back on top'), all.map(card => ({ card, ok: true })), 0, all.length)
    }
    case 'take': if (s.every) return null; return from(s.take[0], s.from, s.from === 'looked' ? 'of these cards' : `from ${theirPile(s) ? "your opponent's" : 'your'} ${s.from.zone === 'discard' ? 'discard pile' : s.from.zone}`, 'zone' in s.to ? s.to.zone === 'bench' ? t.room(q.as) : undefined : targets(e, s.to, t).length ? undefined : 0)
    case 'pick out': return from(s.take[0], { zone: 'deck', who: 'you' }, 'from your deck')
    case 'stand in': return targets(e, s.on, t).length ? from(s.take[0], { zone: s.from, who: 'you' }, `from your ${s.from === 'deck' ? 'deck' : 'discard pile'}`) : null
    case 'keep': { const all = t.pile(q.as, 'hand'); return all.length <= s.n ? null : choose(q.as, `Choose ${s.n === 1 ? 'the card' : `${s.n} cards`} of your hand to keep.`, all.map(card => ({ card, ok: true })), s.n, s.n) }
    case 'sifted': if (s.every) return null; { const o = offered(e, q, s, t); return !o.all.length ? null : choose(q.as, count(o.least, o.most, 'of these cards'), [...o.ok.map(card => ({ card, ok: true })), ...o.all.filter(c => !o.ok.includes(c)).map(card => ({ card, ok: false }))], o.least, o.most) }
    case 'they choose': { const inDiscard = t.pile(e.seat, 'discard').filter(c => e.looked.includes(c.id)), inDeck = t.pile(e.seat, 'deck').filter(c => e.looked.includes(c.id)).reverse(), all = [...inDiscard, ...inDeck].filter(c => s.to !== 'discard' || !staysCard(e, c, 'discard', t)); return all.length <= s.n ? null : choose(opponents(e, t)[0], `Choose ${s.n} ${s.to === 'hand' ? 'that go to the hand of your opponent' : 'to discard'}.`, all.map(card => ({ card, ok: true })), s.n, s.n) }
    case 'face': { const [a, b] = ['first', 'second']; return { seat: q.as, text: 'Which way does it face?', choices: [{ port: 'side', value: 0, label: `The ${a} text is for you, the ${b} for your opponent` }, { port: 'side', value: 1, label: `The ${a} text is for your opponent, the ${b} for you` }] } }
    case 'thin bench': { const { all, n } = crowd(e, q.as, s.left, t); return n <= 0 || all.length <= n ? null : choose(q.as, s.into === 'lost' ? `Choose ${n} Pokémon of your Bench for the Lost Zone.` : s.into ? `Choose ${n} Pokémon of your Bench to return to your hand.` : `Choose ${n} Pokémon of your Bench to discard.`, all.map(card => ({ card, ok: true })), n, n) }
    case 'draw some': { const n = Math.min(number(e, s.n, t, q.as), t.pile(q.as, 'deck').length, s.hold === undefined ? Infinity : s.hold - t.pile(q.as, 'hand').length), least = s.least ?? 0; return n > 0 ? { seat: q.as, text: 'How many cards do you draw?', choices: Array.from({ length: n - least + 1 }, (_, i) => ({ port: 'n', value: n - i, label: String(n - i) })) } : null }
    case 'mill': { if (!s.upTo) return null; const seat = s.who === 'you' ? q.as : opponents(e, t)[0], most = Math.min(number(e, s.n, t, seat), t.pile(seat, 'deck').length); return most > 0 ? { seat: q.as, text: 'How many cards?', choices: Array.from({ length: most + 1 }, (_, i) => ({ port: 'n', value: i, label: String(i) })) } : null }
    case 'exchange': case 'stack': { const zone = 'from' in s && s.from || 'deck'; return from(s.take[0], { zone, who: 'you' }, `from your ${zone === 'discard' ? 'discard pile' : zone}`) }
    case 'use supporter': {
      const all = helpers(e, s, t); if (all.length <= 1) return null
      return s.from === 'played' ? { seat: q.as, text: 'Choose the Supporter card.', choices: all.map((x, value) => ({ port: 'supporter', value, label: x.name })) } : choose(q.as, 'Choose the Supporter card.', all.map(x => ({ card: x.card!, ok: true })), 1, 1)
    }
    case 'play active': {
      const hand = t.pile(q.as, 'hand').filter(c => fits({ is: 'card', named: s.named }, t.print(c)) && fitsNow({ is: 'pokemon' }, c, t))
      return hand.length <= 1 ? null : choose(q.as, 'Choose the card to play.', hand.map(card => ({ card, ok: true })), 1, 1)
    }
    case 'keep benched': { const all = benchChoices(e, s, t); return all.length <= s.n ? null : choose(q.as, `Choose ${s.n} Pokémon that stay on ${s.shuffleRest ? "your opponent's" : 'your'} Bench.`, all.map(card => ({ card, ok: true })), s.n, s.n) }
    case 'copy types': return s.of ? on(s.of) : null
    case 'become energy': case 'become tool': {
      const hosts = energyHosts(e, s.to, t)
      if (!hosts.length) return null
      if (!q.ids) return choose(q.as, s.do === 'become tool' ? 'Which Pokémon gets the Tool?' : 'Which Pokémon gets the Energy?', hosts.map(card => ({ card, ok: true })), 1, 1)
      return s.do === 'become energy' && s.choose && !s.type ? { seat: q.as, text: 'Choose an Energy type.', choices: Object.keys(BASICS).map((label, value) => ({ port: 'type', value, label })) } : null
    }
    case 'energy type': {
      if (!q.ids) { const all = targets(e, s.from, t).flatMap(c => stuck(t, c, s.take)); return all.length ? choose(q.as, 'Choose the Energy card.', all.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), 1, 1) : null }
      if (s.type === undefined) return { seat: q.as, text: 'Which Energy type?', choices: Object.keys(BASICS).map((name, value) => ({ port: 'type', value, label: name })) }
      return null
    }
    case 'trade top': { const all = t.pile(q.as, 'hand'); return all.length <= 1 ? null : choose(q.as, 'Choose the card of your hand that goes on top.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'shuffle in': return s.take ? from(s.take[0], s.from, 'to shuffle into your deck') : null
    case 'set aside': {
      const pick = s.take[0]
      if (s.random && pick.upTo && typeof pick.n === 'number') { const seat = s.from.who === 'opponent' ? opponents(e, t)[0] : q.as, most = Math.min(pick.n, t.pile(seat, 'hand').length); return most ? { seat: q.as, text: 'How many cards at random?', choices: Array.from({ length: most + 1 }, (_, value) => ({ port: 'n', value, label: String(value) })) } : null }
      return null
    }
    case 'discard': {
      const pick = s.take[0]
      if (s.random && pick.upTo && typeof pick.n === 'number') {
        const seat = s.from.who === 'opponent' ? opponents(e, t)[0] : q.as
        const most = Math.min(pick.n, t.pile(seat, 'hand').length)
        return most ? { seat: q.as, text: 'How many cards at random?', choices: Array.from({ length: most + 1 }, (_, value) => ({ port: 'n', value, label: String(value) })) } : null
      }
      /* The opponent chooses from their own hand, once it is their step. */ return s.random || s.from.who === 'opponent' && !s.seen ? null : from(s.take[0], s.from, s.seen ? 'to discard' : 'from your hand to discard')
    }
    case 'condition': if (s.which === 'chosen') return { seat: q.as, text: 'Which Special Condition?', choices: SPECIAL.map((w, value) => ({ port: 'special', value, label: `${w[0].toUpperCase()}${w.slice(1)}` })) }; return on(s.on)
    case 'cure': { const [c] = s.one ? targets(e, s.on, t) : [], has = c ? SPECIAL.filter(w => t.has(c, w)) : []; if (has.length > 1) return { seat: q.as, text: 'Which Special Condition goes away?', choices: has.map(w => ({ port: 'special', value: SPECIAL.indexOf(w), label: `${w[0].toUpperCase()}${w.slice(1)}` })) }; return on(s.on) }
    case 'heal': case 'each': case 'cure only': case 'knock out': return on(s.on)
    case 'devolve': {
      const ask = on(s.on); if (ask) return ask
      if (s.n === 'stage') { const [c] = targets(e, s.on, t).filter(c => !q.ids || q.ids.includes(c.id)), most = c ? underCount(t, c) : 0; if (!c || most <= 1) return null; const chain = [c, ...stagesUnder(t, c).reverse()]; return { seat: q.as, text: 'Choose the Stage of Evolution.', choices: chain.slice(0, most).map((x, i) => { const s0 = field(t.print(x), 'stage'); return { port: 'n', value: i + 1, label: /^Stage 2/.test(s0) ? 'Stage 2' : /^Stage 1/.test(s0) ? 'Stage 1' : s0 } }) } }
      if (s.n !== 'any') return null
      const [c] = targets(e, s.on, t).filter(c => !q.ids || q.ids.includes(c.id)), most = c ? underCount(t, c) : 0
      return most ? { seat: q.as, text: 'How many Evolution cards?', choices: Array.from({ length: most + 1 }, (_, i) => ({ port: 'n', value: i, label: String(i) })) } : null
    }
    case 'heal amount': case 'trade counters': return null
    case 'reduce': {
      if (s.n !== undefined) return null
      const to = s.on ? targets(e, s.on, t)[0] : (e.hit?.to ? t.all().find(c => c.id === e.hit!.to) : undefined), next = e.todo.find(x => x.prepped && (x.step.do === 'hit' || x.step.do === 'damage')), amount = !next ? e.hit?.n ?? 0 : next.step.do === 'damage' ? number(e, next.step.n, t) : e.hit?.n ?? 0, max = to ? Math.max(0, Math.floor(pendingDamage(e, (e.attacker && t.all().find(c => c.id === e.attacker)) || attackerOf(e, t), to, t, amount) / 10)) : 0
      return max > 0 ? { seat: q.as, text: 'How much damage do you reduce?', choices: Array.from({ length: max + 1 }, (_, i) => ({ port: 'n', value: i, label: String(i * 10) })) } : null
    }
    case 'discard pokemon': return on(s.on)
    case 'counters up to': { const [c] = targets(e, s.on, t); if (s.put !== undefined || !c) return null; const max = s.n === 'any' ? Math.max(0, Math.floor((capacity(c, t) - harm(t, c)) / 10)) : s.n; return { seat: q.as, text: 'How many damage counters?', choices: Array.from({ length: max + 1 }, (_, i) => ({ port: 'n', value: i, label: String(i) })) } }
    case 'volley': { const { all, left } = shots(e, s, t); return q.ids || left < 1 || all.length <= 1 ? null : choose(q.as, `Choose a Pokémon for ${s.n} damage. ${left === 1 ? 'This is the last one' : `${left} are left`}.`, all.map(card => ({ card, ok: true })), 1, 1) }
    case 'scatter counters': { const all = hurting(e, s.from, t).filter(c => goals(e, s.to, c.id, t).length); return q.ids || !all.length ? null : choose(q.as, 'Choose a Pokémon to move damage counters from, or none if that is enough.', all.map(card => ({ card, ok: true })), 0, 1) }
    case 'damage': return on(s.to)
    case 'counters': return on(s.on)
    case 'lasting': return 'on' in s.effect && !stands(s.effect) ? on(s.effect.on) : null
    case 'copy': case 'forbid': { const all = s.do === 'copy' ? copyableAttacks(e, s.from, t) : moves(e, s.on, t), several = new Set(all.map(q => q.c.id)).size > 1; return all.length <= 1 ? null : { seat: q.as, text: s.do === 'copy' ? 'Which attack do you use?' : s.only ? 'Which attack can be used?' : "Which attack can't be used?", choices: all.map(({ c, a }, value) => ({ port: 'move', value, label: several ? `${label(a)} – ${placed(t, c)}` : label(a) })) } }
    case 'mimic': { const all = shown(e, s, t); return all.length <= 1 ? null : { seat: s.theirs ? opponents(e, t)[0] : q.as, text: s.theirs ? 'Which attack may be used?' : 'Which attack do you use?', choices: all.map(({ a, of }, value) => ({ port: 'move', value, label: `${label(a)} – ${of}` })) } }
    case 'strew counters': {
      const all = hurting(e, s.from, t).filter(c => goals(e, s.to, c.id, t).length), free = !!s.upTo || s.n === 'any'; if (q.ids || !all.length || !free && all.length === 1) return null
      return { ...choose(q.as, `Choose the Pokémon to move damage counters from${typeof s.n === 'number' ? `. ${s.n} ${free ? 'at most' : 'to move'}` : ''}.`, all.map(card => ({ card, ok: true })), free ? 0 : 1, 1), choices: [{ port: PICK, label: free ? 'Choose, or done' : 'Choose' }] }
    }
    case 'strip': case 'move energy': { const to: StayTo = s.do === 'move energy' ? 'move' : s.into === 'hand' ? 'hand' : 'discard', o = moveTool(s) ? tools(e, t, s) : toStrip(e, t, s.from, s.take[0], to); if (s.do === 'move energy' && !targets(e, s.to, t).length) return null; return !o.ok.length || o.least === o.ok.length ? null : choose(q.as, `Choose ${o.least === o.most ? o.least : o.least ? `${o.least} to ${o.most}` : `up to ${o.most}`} ${s.do === 'strip' ? 'to discard' : 'to move'}.`, o.ok.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), o.least, o.most) }
    case 'turn down': { const ok = targets(e, s.on, t).flatMap(c => stuck(t, c, s.take[0])); return q.ids || ok.length <= 1 ? null : choose(q.as, 'Choose an Energy card to turn face down.', ok.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), 1, 1) }
    case 'move counters': { if (fromAll(s)) return hurting(e, s.from, t).length ? on(s.to) : null; const all = hurting(e, s.from, t); return q.ids || all.length <= 1 ? null : choose(q.as, 'Choose the Pokémon to move damage counters from.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'drop': {
      if (s.n === undefined && s.most > 1) return { seat: q.as, text: 'How many damage counters?', choices: Array.from({ length: s.most }, (_, i) => ({ port: 'n', value: i + 1, label: String(i + 1) })) }
      const all = goals(e, s.to, s.from, t); return q.ids || all.length <= 1 ? null : choose(q.as, 'Choose the Pokémon to move them to.', all.map(card => ({ card, ok: true })), 1, 1)
    }
    case 'evolve': { const hosts = growing(e, q, s, t); if (hosts.length > 1) return choose(q.as, 'Choose the Pokémon that evolves.', hosts.map(card => ({ card, ok: true })), 1, 1); const { all, ok } = grows(e, q, s, t), deck = s.from === 'deck'; return !(deck ? all : ok).length || !deck && ok.length === 1 ? null : choose(q.as, count(deck ? 0 : 1, Math.min(1, ok.length), `from your ${s.from}`), [...ok.map(card => ({ card, ok: true })), ...(deck ? all.filter(c => !ok.includes(c)).map(card => ({ card, ok: false })) : [])], deck ? 0 : 1, Math.min(1, ok.length)) }
    case 'cover': { const ok = coverable(e, s, t); return ok.length <= 1 ? null : choose(q.as, count(1, 1, 'from your hand'), ok.map(card => ({ card, ok: true })), 1, 1) }
    case 'power': { const all = ready(e, t); return { seat: q.as, text: all.length > 1 ? 'Which one do you use?' : 'Do you use it?', choices: [...all.map((p, value) => ({ port: 'power', value, label: all.length > 1 ? p.line.label === STADIUM ? p.line.name : `${p.line.name} – ${placed(t, p.card)}` : 'Use it' })), { port: 'no', label: all.length > 1 ? 'None' : 'No' }] } }
    case 'retreat': { const n = fare(e, t); return { seat: q.as, text: n ? `It costs ${n} Energy. Do you want to?` : 'It costs nothing. Do you want to?', choices: [{ port: 'yes', label: 'Retreat' }, { port: 'no', label: 'No' }] } }
    case 'use': return { seat: q.as, text: 'Do you use it?', choices: [{ port: 'yes', label: 'Use it' }, { port: 'no', label: 'No' }] }
    case 'pick up': { if (!Array.isArray(s.take)) return on(s.take); const o = toStrip(e, t, s.from!, s.take[0], stayPlace(s.to.zone)); return !o.ok.length || o.least === o.ok.length ? null : choose(q.as, count(o.least, o.most, 'to take'), o.ok.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), o.least, o.most) }
    case 'attack': return { seat: q.as, text: 'Which attack?', choices: [...attacks(e, t).map((a, value) => ({ port: 'attack', value, label: a.by ? `${label(a)} – ${placed(t, t.all().find(c => c.id === a.by)!)}` : label(a) })), { port: 'no', label: 'No attack' }] }
    case 'attach': { const all = goals(e, s.to, s.not, t).filter(c => !(s.tool && safe(e, c, t))), [one, two] = s.ids.flatMap(id => [t.all(), t.pile(q.as, 'hand'), t.pile(q.as, 'deck'), t.pile(q.as, 'discard')].flatMap(l => l.filter(c => c.id === id))); return q.ids || all.length <= 1 ? null : choose(q.as, one && !two ? `Choose the Pokémon for ${plain(t, one)}.` : count(1, 1, 'Pokémon'), all.map(card => ({ card, ok: true })), 1, 1) }
    case 'swap energy': { const o = toStrip(e, t, s.on, { n: 1, of: [s.of] }, s.with); return o.ok.length <= 1 ? null : choose(q.as, 'Choose the Energy card to switch.', o.ok.map(card => ({ card, ok: true, on: placed(t, t.host(card)) })), 1, 1) }
    case 'step down': { const l = t.mons(q.as).filter(m => m.slot !== 'active'), c = t.mons(q.as).find(m => m.slot === 'active')?.card; return !c || l.length <= 1 || safe(e, c, t) || staysCard(e, c, s.to, t) ? null : choose(q.as, 'Choose the new Active Pokémon.', l.map(m => ({ card: m.card, ok: true })), 1, 1) }
    case 'skip stage': { const all = leaps(t, q.as, !!s.early); return all.length <= 1 ? null : choose(q.as, 'Choose the Stage 2 card from your hand.', all.map(l => ({ card: l.card, ok: true })), 1, 1) }
    case 'leap': { const all = leaps(t, q.as, !!s.early).find(l => l.card.id === s.id)?.onto ?? []; return q.ids || all.length <= 1 ? null : choose(q.as, 'Choose the Pokémon that evolves.', all.map(card => ({ card, ok: true })), 1, 1) }
    case 'switch': {
      if (s.what === 'this up') return null
      const [side, by] = [s.who, s.by].map(w => (w === 'you' ? e.seat : opponents(e, t)[0])), { active, all } = swaps(e, s, t)
      return q.ids || !active || all.length <= 1 ? null : choose(by, side === by ? 'Choose the new Active Pokémon.' : 'Choose the new Active Pokémon of your opponent.', all.map(m => ({ card: m.card, ok: true })), 1, 1)
    }
    case 'heal up to': {
      const seat = s.by === 'opponent' ? opponents(e, t)[0] ?? q.as : q.as
      const first = on(s.on); if (first) return s.by === 'opponent' ? { ...first, seat } : first
      const n = counters(e, q, s, t), any = s.n === 'any'
      if (!n) return null
      return any || s.optional ? { seat, text: 'How many damage counters?', choices: Array.from({ length: n + 1 }, (_, i) => ({ port: 'n', value: i, label: String(i) })) } : n > 1 ? { seat, text: 'How many damage counters?', choices: Array.from({ length: n }, (_, i) => ({ port: 'n', value: i + 1, label: String(i + 1) })) } : null
    }
    case 'cure these': case 'back to basics': return on(s.on)
    case 'clear field': { const { ok, least, most } = clearable(e, s, t); return least === ok.length ? null : choose(q.as, count(least, most, s.lost ? 'for the Lost Zone' : 'to discard'), ok.map(card => ({ card, ok: true, ...(card.on ? { on: placed(t, t.host(card)) } : {}) })), least, most) }
    case 'plant': { const { ok, least, most } = seeds(e, s, t); return least === ok.length || !most ? null : choose(s.by === 'opponent' ? opponents(e, t)[0] : q.as, count(least, most, `from ${s.who === 'you' ? 'your' : "your opponent's"} ${s.from === 'hand' ? 'hand' : 'discard pile'}`), ok.map(card => ({ card, ok: true })), least, most) }
    case 'use card': { const ok = others(e, s, t); return ok.length ? choose(q.as, count(0, 1, 'card to use'), ok.map(card => ({ card, ok: true })), 0, 1) : null }
    case 'discard down': {
      const l = t.pile(q.as, 'hand'), n = Math.max(0, l.length - s.to)
      if (s.orFewer) return !l.length || n === l.length ? null : choose(q.as, `Choose ${n ? `${n} to ${l.length}` : `up to ${l.length}`} from your hand to discard.`, l.map(card => ({ card, ok: true })), n, l.length)
      return n <= 0 || !s.to ? null : choose(q.as, count(n, n, 'from your hand to discard'), l.map(card => ({ card, ok: true })), n, n)
    }
    case 'flip': {
      const seat = 'by' in s ? t.seats().find(x => x !== q.as) ?? q.as : q.as, n = typeof s.coins === 'string' ? s.coins : number(e, s.coins, t)
      if (s.chosen || !n || !coinChoice(seat, t)) return null
      return { seat, text: 'Choose heads or tails for the first coin flip.', choices: [{ port: 'coin', value: 1, label: 'Heads' }, { port: 'coin', value: 0, label: 'Tails' }] }
    }
    default: return null
  }
}
/** How many stages lie under a Pokémon in play. */
/** The earlier stages under a card: not what Transform put under it, which is that card itself. */
const stagesUnder = (t: PlayTable, c: GameCard) => t.attached(c).filter(q => q.under && !q.cover)
const underCount = (t: PlayTable, c: GameCard) => { let n = 0, x = c; for (;;) { const b = stagesUnder(t, x).at(-1); if (!b) return n; n++; x = b } }
/** Who can still be chosen, and how often. */
const shots = (e: Effect, s: Step & { do: 'volley' }, t: PlayTable) => ({ all: targets(e, s.on, t).filter(c => !s.apart || !s.at?.includes(c.id)), left: Math.min(60, number(e, s.times, t)) - (s.at?.length ?? 0) })
/** How many damage counters can be removed from the one that was chosen. */
const counters = (e: Effect, q: Entry, s: Step & { do: 'heal up to' }, t: PlayTable) => { const [c] = targets(e, s.on, t).filter(c => !q.ids || q.ids.includes(c.id)), n = c && !fixed(c, t) ? Math.ceil(harm(t, c) / 10) : 0; return s.n === 'any' ? n : Math.min(s.n, n) }
/** A Stadium that this card does nothing to, by what is on it. */
const firm = (e: Effect, t: PlayTable) => { const by = t.all().find(c => c.id === e.card); return !!by && stadium(t).some(c => text(t, c).lines.some(l => l.kind === 'always' && l.effect.rule === 'stands firm' && l.effect.of.some(k => fitsCard(k, by, t)))) }
/** What is attached, and the Stadium, among which one chooses. */
function clearable(e: Effect, s: Step & { do: 'clear field' }, t: PlayTable) {
  const to = s.lost ? 'lost' : 'discard', ok = [...targets(e, { side: s.whose as 'both' }, t).filter(c => !safe(e, c, t)).flatMap(c => stuck(t, c, s.take)), ...(s.take.of.some(k => k.is === 'stadium') && !firm(e, t) ? stadium(t).filter(c => !s.own || opponents(e, t).includes(c.owner) === (s.whose === 'opponent')) : [])].filter(c => !staysCard(e, c, to, t)), most = Math.min(ok.length, typeof s.take.n === 'number' ? s.take.n : Infinity)
  return { ok, most, least: s.take.upTo || s.take.n === 'any' ? 0 : most }
}
/** Cards of a hand that can go onto the Bench of the same player. */
const others = (e: Effect, s: Step & { do: 'use card' }, t: PlayTable) => t.pile(opponents(e, t)[0], 'hand').filter(c => fitsCard(s.of, c, t))
function seeds(e: Effect, s: Step & { do: 'plant' }, t: PlayTable) {
  const seat = s.who === 'you' ? e.seat : opponents(e, t)[0], [p] = s.take, dest = s.from === 'discard' && s.to ? stayPlace(s.to) : undefined, ok = [...t.pile(seat, s.from)].reverse().filter(c => p.of.some(k => fitsCard(k, c, t)) && (s.to !== undefined || mayEnter(t, seat, c)) && (!dest || !staysCard(e, c, dest, t))), most = Math.min(ok.length, s.to ? Infinity : t.room(seat), typeof p.n === 'number' ? p.n : Infinity)
  return { seat, ok, most, least: p.n === 'any' || p.upTo ? 0 : most }
}
/** One entry for each kind of card to take, so that each is asked for by itself. */
const split = (q: Entry): Entry[] => { const s = q.step; if (s.do === 'pick up' && emptied(s)) return [{ ...q, step: { do: 'each', on: s.from!, steps: [{ ...s, from: { who: 'that' } }] } }]; return (s.do === 'take' || s.do === 'discard' || s.do === 'shuffle in') && s.take && s.take.length > 1 ? s.take.map((p, i) => ({ ...q, step: { ...s, take: [p] }, ...(i ? { more: true as const } : {}) })) : [q] }
const entries = (as: number, steps: Step[], free = false): Entry[] => steps.flatMap(step => split({ as, step, ...(free ? { free: true as const } : {}) }))
/** "You may take a card" is asked together with which one. */
function open(e: Effect, t: PlayTable) {
  for (;;) {
    const q = e.todo[0], s = q?.step
    if (s?.do === 'may' && !s.by && !s.otherwise && s.steps.length === 1 && s.steps[0].do === 'redirect' && idle(e, s.steps, t)) { e.todo.shift(); continue }
    if (s?.do !== 'may' || s.by || s.otherwise || s.steps.length !== 1 || !['take', 'discard', 'shuffle in'].includes(s.steps[0].do) || !('take' in s.steps[0])) return
    // What costs something is all or nothing, so it is asked first.
    if (s.steps[0].do === 'discard') return
    e.todo.splice(0, 1, ...entries(q.as, s.steps, true))
  }
}

/** What cards in play make the player do first to play this card, such as discarding 2 cards from the hand. */
const pricesFor = (id: string, t: PlayTable): Step[] => { const c = cardOf(t, id); if (!c) return []; const p = t.print(c); return t.all().flatMap(h => (h.under ? [] : always(h, t).flatMap(l => (l.effect.rule === 'play price' && l.effect.of.some(k => fits(k, p)) ? l.effect.cost : [])))) }
/** Begins with a card. Says why not, if it cannot be paid for or is about one opponent where there are several. */
/** What a Supporter in the hand does instead of its own text, when an Ability in play gives Supporters another effect: nothing else, not even its price. */
export function supporterInstead(seat: number, id: string, t: PlayTable): Playable | null {
  const owned = t.all().find(q => q.id === id); if (!owned || !IS.supporter(field(t.print(owned), 'stage'), '')) return null
  const replacing = inForce('supporter effect', t).find(q => q.owner !== seat); return replacing ? { cost: [], steps: [{ do: 'draw', n: replacing.f.n }] } : null
}
export function begin(card: { seat: number; id: string; name: string; text: string; fromHand?: boolean; /** Used by the other player after its own could not play it. */ lent?: true; count?: number }, play: Playable, first: number, t: PlayTable): Effect | string {
  // A Supporter played from the hand may be given another effect by an Ability in play, and then it is only that.
  const instead = card.fromHand ? supporterInstead(card.seat, card.id, t) : null; if (instead) play = instead
  const { cost, steps, needs } = play, extra = pricesFor(card.id, t), e: Effect = { seat: card.seat, card: card.id, name: card.name, text: card.text, step: first, heads: 0, coins: 0, did: false, looked: [], ...(card.fromHand === undefined ? {} : { fromHand: card.fromHand }), ...(card.count ? { count: card.count } : {}), todo: [...entries(card.seat, cost), ...entries(card.seat, extra), ...(card.fromHand || card.lent ? [{ as: card.seat, step: { do: 'calls' as const } }] : []), ...entries(card.seat, steps)] }
  if (opponents(e, t).length !== 1 && aimed(play)) return 'there is not exactly one opponent'
  if (needs && !holdsTrue(e, needs, t)) return "what it asks for is not so, and it can't be played then"
  // "Discard 2 cards. If you do" at the beginning is a price as well, and so is a card of the hand that is put somewhere first.
  const price = [...entries(card.seat, cost), ...entries(card.seat, extra), ...(steps[0]?.do === 'discard' && steps[1]?.do === 'if' || steps[0]?.do === 'take' ? entries(card.seat, steps.slice(0, 1)) : [])]
  for (const { step: s, ...q } of price) if ((s.do === 'discard' || s.do === 'take' || s.do === 'shuffle in') && s.take && typeof s.from === 'object' && s.from.zone === 'hand' && !s.take[0].upTo && options(e, { ...q, step: s }, s.take[0], s.from, t).ok.length < (typeof s.take[0].n === 'number' ? s.take[0].n : 0)) return s.do === 'discard' ? 'you do not have the cards to discard for it' : 'you do not have the cards for it in your hand'
  if (steps[0]?.do === 'plant' && steps[0].who === 'you' && !seeds(e, steps[0], t).most) return t.room(card.seat) ? 'you have no Basic Pokémon in your hand' : 'your Bench is full'
  // Evolving Pokemon are chosen for it: when none can be, it is refused.
  if (steps[0]?.do === 'each' && 'side' in steps[0].on && steps[0].on.evolvable && !targets(e, steps[0].on, t).length) return 'none of your Pokémon can be chosen for it'
  if (steps[0]?.do === 'skip stage' && !leaps(t, card.seat, !!steps[0].early).length) return 'no Stage 2 card in your hand can go on a Basic Pokémon that was in play before this turn'
  if (doesNothing(e, steps, t, cost)) return 'it would do nothing now'
  return e
}
/** "Discard 2 cards. If you do" and "If you can't, this does nothing" ask for all of them: whoever has fewer keeps those. Without such words as many go as there are. */
function unpaid(e: Effect, t: PlayTable): boolean {
  const [q, next] = e.todo, s = q.step; if (next?.step.do !== 'if') return false
  const { test } = next.step, asked = (c: Test): boolean => 'did' in c || 'not' in c && asked(c.not) || 'both' in c && c.both.some(asked)
  if (!asked(test)) return false
  let short = false
  if (s.do === 'discard' && !s.random && !s.seen && s.from.zone === 'hand' && s.from.who !== 'opponent') {
    const p = s.take[0]; short = typeof p.n === 'number' && !p.upTo && options(e, q, p, s.from, t).ok.length < p.n
  } else if (s.do === 'strip' && !s.cost && s.take.length === 1) {
    const p = s.take[0]; if (typeof p.n === 'number' && !p.upTo) {
      const o = toStrip(e, t, s.from, p, s.into === 'hand' ? 'hand' : 'discard'), live = o.ok.filter(c => !safe(e, t.host(c), t))
      const have = p.of.some(k => k.is === 'energy') ? live.reduce((n, c) => n + given(t, c).most.length, 0) : live.length
      short = have < p.n
    }
  }
  if (!short) return false
  e.todo.shift(); e.did = false; e.put = 0; t.say(q.as, ': does not have the cards to discard for it'); return true
}
/** Face-down cards of one side that a step is about, so that what they are is known before it acts. */
function downTargets(m: Mon, e: Effect, t: PlayTable, seat = e.seat): GameCard[] {
  const all = t.faceDown().filter(c => isDown(t, c))
  if ('side' in m) {
    const seats = m.side === 'you' ? [seat] : m.side === 'opponent' ? opponents(e, t) : [seat, ...opponents(e, t)]
    return all.filter(c => seats.includes(c.holder) && (!m.at || (t.mons(c.holder).find(q => q.card.id === c.id)?.slot === 'active') === (m.at === 'active')))
  }
  if (!('who' in m)) return []
  if (m.who === 'got') return Object.keys(e.got ?? {}).flatMap(id => all.filter(c => c.id === id))
  const id = m.who === 'this' || m.who === 'attached' ? e.by : m.who === 'one' ? m.id : m.who === 'attacking' ? e.attacker : m.who === 'defending' ? (e.hit?.to ?? opponents(e, t).flatMap(t.mons).find(q => q.slot === 'active')?.card.id) : m.who === 'that' ? e.that : m.who === 'evolved' ? e.evolved : m.who === 'moved' ? e.moved : m.who === 'benched' ? e.benched : null
  return id ? all.filter(c => c.id === id) : []
}
/** Steps that put or move cards without anybody needing to know what they are. */
const NOFLIP: string[] = ['as basic', 'lasting', 'switch']
/** Turns face up what a step is about before it is carried out, when somebody needs to know what it is. */
function wakeFor(e: Effect, q: Entry | undefined, t: PlayTable, chosen?: string[] | null) {
  const cards = new Map<string, GameCard>()
  const add = (c: GameCard) => { if (c.zone === 'table' && !c.up && isDown(t, c)) cards.set(c.id, c) }
  const addId = (id: string) => { const c = t.faceDown().find(x => x.id === id); if (c) add(c) }
  const visit = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 8) return
    if (Array.isArray(v)) return v.forEach(x => visit(x, depth + 1))
    const o = v as Record<string, unknown>
    if (!('zone' in o) && !('is' in o) && !('side' in o && o.pick !== 'all') && (['you', 'opponent', 'both'].includes(o.side as string) || ['this', 'defending', 'attacking', 'it', 'that', 'evolved', 'got', 'moved', 'new', 'benched', 'attached', 'one'].includes(o.who as string))) for (const c of downTargets(o as Mon, e, t, q?.as ?? e.seat)) add(c)
    for (const [k, x] of Object.entries(o)) if (!['pick', 'name', 'kind', 'text'].includes(k)) visit(x, depth + 1)
  }
  // Switching in a Benched Pokemon of the opponent, such as by Gust of Wind, does not turn it over, nor does its choice.
  const gust = q?.step.do === 'switch' && (q.step as { who?: string }).who === 'opponent'
  if (q && !NOFLIP.includes(q.step.do)) { visit(q.step, 0) }
  if (q && !gust) q.ids?.forEach(addId);
  if (q) { if (q.step.do === 'hit') { const id = e.hit?.to ?? opponents(e, t).flatMap(t.mons).find(m => m.slot === 'active')?.card.id; if (id) addId(id) }
    const s = q.step
    if (s.do === 'switch' && s.who === 'you') { const own = t.faceDown().filter(c => isDown(t, c) && c.holder === e.seat); for (const c of own) if (t.mons(c.holder).find(m => m.card.id === c.id)?.slot === 'active') add(c); const benched = own.filter(c => t.mons(c.holder).find(m => m.card.id === c.id)?.slot !== 'active'); if (benched.length === 1) add(benched[0]) }
    // Returning a Benched Pokemon of one's own to the hand turns it over, when there is only one that it can be.
    if (s.do === 'pick up' && (s.take as { side?: string; at?: string } | undefined)?.side === 'you' && (s.take as { at?: string }).at === 'bench') { const own = t.faceDown().filter(c => isDown(t, c) && c.holder === e.seat && t.mons(c.holder).find(m => m.card.id === c.id)?.slot !== 'active'); if (own.length === 1) add(own[0]) }
    if (s.do === 'thin bench' || s.do === 'keep benched') for (const c of t.faceDown()) if (isDown(t, c) && c.holder === e.seat && (t.mons(c.holder).find(m => m.card.id === c.id)?.slot !== 'active')) add(c)
    if (s.do === 'step down') for (const c of t.faceDown()) if (isDown(t, c) && c.holder === e.seat && t.mons(c.holder).find(m => m.card.id === c.id)?.slot === 'active') add(c)
    if (s.do === 'sweep') for (const c of t.faceDown()) if (isDown(t, c)) add(c)
  }
  if (!gust) chosen?.forEach(addId)
  // The Pokemon that comes after a Defending Pokemon that was turned over and discarded does not take the attack.
  for (const c of cards.values()) if (!revealDown(c, t) && e.hit?.to === c.id) e.hit.missed = true
}
/** Goes on until somebody has to be asked, and says whether it is over. */
export function run(e: Effect, t: PlayTable): boolean {
  for (let n = 0; e.todo.length; n++) { if (n > 500) throw new Error(`"${e.name}" goes on forever`); open(e, t); if (unpaid(e, t)) continue; wakeFor(e, e.todo[0], t); if (asks(e, t)) return false; carry(e, t, null) }
  // What happened in the attack may have ended the power that gave another one, such as a Special Condition.
  if (e.again) { const [by] = targets(e, { who: 'this' }, t); if (!by || !lasting(e, by, t, ['attacks twice']).some(q => q.effect.rule === 'attacks twice' && (!q.effect.attack || q.effect.attack === e.name))) delete e.again }
  return true
}
/** Whether all of them have a type of their own. */
/** What kind of card or Energy a card is, for telling two kinds apart. */
const sortOf = (t: PlayTable, c: GameCard): string => IS.energy(field(t.print(c), 'stage'), '') ? given(t, c).units.join('/') : field(t.print(c), 'type').split('/').filter(Boolean).join('/')
const varied = (ids: string[], l: GameCard[], t: PlayTable) => { const seen = new Set<string>(); return ids.every(id => { const own = sortOf(t, l.find(c => c.id === id)!); return !seen.has(own) && !!seen.add(own) }) }
/** Takes an answer. Null if it does not fit the question. */
export function answer(e: Effect, seat: number, a: { port: string; value?: number; ids?: string[] }, t: PlayTable): true | string | null {
  open(e, t); const q = asks(e, t), first = e.todo[0]; if (!q || q.seat !== seat || !q.choices.some(c => c.port === a.port && c.value === a.value)) return null
  e.step++; const s = first.step; if (e.rewind && !keepsRewind(s)) delete e.rewind
  if (s.do === 'look at prize' && a.port === 'n') { first.step = { ...s, at: a.value }; return true }
  if (s.do === 'discard prize') { first.step = { ...s, at: a.value }; return true }
  if (s.do === 'take prizes' && s.upTo) { first.step = { ...s, chosen: a.value }; return true }
  if (s.do === 'take prizes' && s.of && a.port === PICK) {
    const ids = [...new Set(a.ids ?? [])]; if (ids.length !== 1 || !ids.every(id => q.cards!.some(c => c.ok && c.card.id === id))) { e.step--; return null }
    carry(e, t, ids); return true
  }
  if (s.do === 'take prizes' && s.pick && a.port === 'n') { first.step = { ...s, at: a.value }; return true }
  if (s.do === 'trade prize' && a.port === 'n') { first.step = { ...s, at: a.value }; return true }
  if (s.do === 'face') {
    const foe = opponents({ seat: first.as }, t)[0] ?? -1, c = stadium(t).find(k => k.id === s.card); e.todo.shift()
    if (c) { t.keep('facing', { ...facing(t), [c.id]: a.value ? [foe, first.as] : [first.as, foe] }); t.say(first.as, `: the ${a.value ? 'second' : 'first'} text of ${plain(t, c)} is on their side`) }
    return true
  }
  if (s.do === 'guess hand' && a.port === 'guess') { first.step = { ...s, guess: a.value }; return true }
  if (s.do === 'hide coin' && a.port === 'coin') { first.step = { ...s, guess: a.value }; return true }
  if ((s.do === 'flip' || s.do === 'launch') && a.port === 'coin') { first.step = { ...s, chosen: a.value ? 'heads' : 'tails' }; return true }
  if (s.do === 'guess prize' && a.port === 'n') { first.step = { ...s, at: a.value }; return true }
  if (s.do === 'guess prize' && a.port === 'kind') { first.step = { ...s, guess: a.value }; return true }
  if (s.do === 'devolve' && s.n === 'stage' && a.port === 'n') { first.step = { ...s, n: a.value! }; return true }
  if (s.do === 'turn prize' && a.port === 'n') { first.step = { ...s, at: [...(s.at ?? []), a.value!] }; return true }
  if (s.do === 'turn prize' && a.port === 'done') { first.step = { ...s, done: true }; return true }
  if (s.do === 'use supporter' && a.port === 'supporter') { first.step = { ...s, pick: a.value }; return true }
  if (s.do === 'copy from pile' && s.top === undefined) { e.todo.shift(); reuse(e, lentBy(e, s, t)[a.value!], t); return true }
  if (s.do === 'copied') { e.todo.shift(); const seat = s.from.who === 'opponent' ? opponents(e, t)[0] : e.seat, all = attacksOn(e, t.pile(seat, 'deck').filter(c => s.ids.includes(c.id)), s.of, t); t.shuffle(seat); if (a.port === 'move') reuse(e, all[a.value!], t); return true }
  if (s.do === 'copy from hand' && a.port === 'move') {
    const target = s.who === 'opponent' ? opponents(e, t)[0] : seat, card = first.ids && t.pile(target, 'hand').find(c => c.id === first.ids![0]), attacks = card && lendsAttacks(t.print(card)) ? textOf(t.print(card)).attacks.filter(k => (!s.nonGX || !isGx(k)) && canCopyAttack(e, k, t)) : [], attack = attacks[a.value!]
    e.todo.shift(); if (card && attack) { if (s.drop) t.move(target, [card.id], 'discard'); reuse(e, { c: card, a: attack }, t, { paid: !!s.paid, quiet: true }) }; return true
  }
  if (s.do === 'become energy' && a.port === 'type') { first.step = { ...s, type: Object.values(BASICS)[a.value!] }; return true }
  if (s.do === 'energy type' && a.port === 'type') { first.step = { ...s, type: Object.values(BASICS)[a.value!] }; return true }
  if (s.do === 'energy type' && a.port === PICK) { first.ids = [...new Set(a.ids ?? [])]; return true }
  if (a.port === PICK) {
    const ids = [...new Set(a.ids ?? [])]; if (ids.length < q.least! || ids.length > q.most! || !ids.every(id => q.cards!.some(c => c.ok && c.card.id === id))) { e.step--; return null }
    if (s.do === 'strip' && !enough(q.cards!.filter(c => c.ok).map(c => c.card), ids, s.take[0], t)) { e.step--; return 'That is too little Energy. Choose more' }
    if ('take' in s && Array.isArray(s.take) && s.take[0]?.apart && !varied(ids, q.cards!.map(c => c.card), t)) { e.step--; return 'No two of them can have the same type' }
    if ('take' in s && Array.isArray(s.take) && s.take[0]?.distinct && new Set(ids.map(id => plain(t, q.cards!.find(c => c.card.id === id)!.card))).size < ids.length) { e.step--; return 'No two of them can have the same name' }
    if ('take' in s && Array.isArray(s.take) && s.take[0]?.halves && (ids.length !== 2 || !other(t.print(q.cards!.find(c => c.card.id === ids[0])!.card).name, t.print(q.cards!.find(c => c.card.id === ids[1])!.card).name))) { e.step--; return 'Those are not the two halves of one card' }
    if (s.do === 'keep' || s.do === 'they choose' || s.do === 'thin bench' || s.do === 'put back') { carry(e, t, ids); return true }
    if (s.do === 'use supporter' || s.do === 'keep benched' || s.do === 'cross energy' || s.do === 'play active') carry(e, t, ids)
    else if ('take' in s && Array.isArray(s.take) || s.do === 'use effect' || s.do === 'bench milled' || s.do === 'sort top' || s.do === 'trade top' || s.do === 'use card' || s.do === 'discard down' || s.do === 'clear field' || s.do === 'order' || s.do === 'skip stage' || s.do === 'swap energy' || s.do === 'step down' || s.do === 'evolve' && growing(e, first, s, t).length <= 1) carry(e, t, ids); else first.ids = ids
  } else if (s.do === 'may') { e.todo.shift(); e.did = a.port === 'yes'; const next = e.did ? s.steps : s.otherwise; if (next) e.todo.unshift(...entries(first.as, next)) }
  else if (s.do === 'attack') { e.todo.shift(); if (a.port === 'attack') { const chosen = attacks(e, t)[a.value!], n = attackPrice(e, t); if (n) { const [c] = targets(e, { who: 'this' }, t); t.use(PRICE); t.say(e.seat, `: ${plain(t, c)} can attack only after ${n === 1 ? 'a card' : `${n} cards`} of the hand ${n === 1 ? 'is' : 'are'} discarded`); e.todo.unshift({ as: e.seat, step: { do: 'discard', take: [{ n, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'you' } } }, { as: e.seat, step: { do: 'launch', name: chosen.name, ...(chosen.by ? { by: chosen.by } : {}) } }) } else if (headsChoice(e, t)) e.todo.unshift({ as: e.seat, step: { do: 'launch', name: chosen.name, ...(chosen.by ? { by: chosen.by } : {}) } }); else launch(e, chosen, t) } }
  else if (s.do === 'counters up to') first.step = { ...s, put: a.value }
  else if (s.do === 'reduce' && a.port === 'n') first.step = { ...s, n: a.value! * 10 }
  else if (s.do === 'devolve') first.step = { ...s, n: a.value }
  else if (s.do === 'drop') s.n = a.value
  else if (s.do === 'draw some') { e.todo.shift(); e.did = !!a.value; if (a.value) t.draw(first.as, a.value) }
  else if (s.do === 'discard' && s.random && a.port === 'n') {
    const { upTo: _, ...pick } = s.take[0]
    first.step = { ...s, take: [{ ...pick, n: a.value! }] }
  }
  else if (s.do === 'set aside' && s.random && a.port === 'n') {
    const { upTo: _, ...pick } = s.take[0]
    first.step = { ...s, take: [{ ...pick, n: a.value! }] }
  }
  else if (s.do === 'mill' && s.upTo) { const { upTo: _, ...rest } = s; first.step = { ...rest, n: a.value! } }
  else if (s.do === 'heal up to') { e.spent = a.value!; if (a.value) first.step = { do: 'heal', n: a.value! * 10, on: s.on }; else { e.todo.shift(); e.did = false } }
  else if (s.do === 'cure') { e.todo.shift(); if (s.keep) e.kept = SPECIAL[a.value!]; for (const c of targets(e, s.on, t)) t.cure(c, SPECIAL[a.value!]) }
  else if (s.do === 'condition') first.step = { ...s, which: [SPECIAL[a.value!]] }
  else if (s.do === 'copy' || s.do === 'forbid') { e.todo.shift(); pickMove(e, s, a.value!, t) }
  else if (s.do === 'mimic') { e.todo.shift(); mimics(e, s, a.value!, t) }
  else if (s.do === 'power') { e.todo.shift(); if (a.port === 'power') { const p = ready(e, t)[a.value!]; employ(e, p, t) } }
  else if (s.do === 'retreat') {
    const n = fare(e, t); e.todo.shift(); if (a.port !== 'yes') return true
    t.use(`${seat} retreat`)
    const [c] = targets(e, { who: 'this' }, t); if (!c) return true
    e.that = c.id
    const triggers = lasting(e, c, t, ['retreat trigger']).flatMap(r => {
      const tr = r.effect; if (tr.rule !== 'retreat trigger') return []
      const actor = (r.host ? t.all().find(q => q.id === r.host)?.holder : undefined) ?? e.seat
      return [{ when: tr.when, entries: entries(actor, tr.steps) }]
    }), tries = triggers.filter(x => x.when === 'tries').flatMap(x => x.entries), after = triggers.filter(x => x.when === 'retreats').flatMap(x => x.entries)
    const cancelled = lasting(e, c, t, ['retreat needs heads']).some(r => {
      if (toss(t, seat, 1, r.why).heads) return false
      t.say(seat, `: ${plain(t, c)} does not retreat, because of ${r.why}`); return true
    })
    if (cancelled) { e.todo = tries; return true }
    t.say(seat, `: ${e.name} retreats`)
    t.note(seat, { kind: 'retreat', id: c.id } satisfies Retreat)
    const cost = entries(seat, n ? [{ do: 'strip', take: [{ n, of: [{ is: 'energy' }] }], from: { who: 'this' }, cost: true } as Step] : [])
    const hand = rules(c, t, 'retreat to hand')
    if (n && hand.length) { const pay = cost[0]; if (pay?.step.do === 'strip') { pay.step.into = 'hand'; if (hand.every(f => f.rule === 'retreat to hand' && f.basic)) pay.step.basicInto = true } }
    e.todo = [...cost, ...tries, ...entries(seat, [{ do: 'switch', who: 'you', by: 'you', what: 'this', retreat: true }]), ...after]
    for (const q of t.attached(c)) if (text(t, q).lines.some(l => l.kind === 'retreated')) shed(q.id, t)
  } else if (s.do === 'use') { e.todo.shift(); const p = a.port === 'yes' && powers(t, targets(e, { who: 'this' }, t)).find(l => l.i === s.line); if (p) employ(e, p, t) }
  else if (s.do === 'choose' && s.orMore && s.of.length > 3 && a.value && bits((s.got ?? 0) | a.value) < s.of.length) first.step = { ...s, got: (s.got ?? 0) | a.value }
  else if (s.do === 'choose') { if (s.orMore) a = { ...a, value: a.value! | (s.got ?? 0) }; e.todo.shift(); e.todo.unshift(...s.of.flatMap((l, i) => (a.value! >> i & 1 ? entries(first.as, l) : []))) }
  return true
}
/** Shows cards of a hand or a deck to everybody, by their names. */
const tells = (seat: number, ids: string[], t: PlayTable) => t.say(seat, `: it is ${[...t.pile(seat, 'deck'), ...t.pile(seat, 'hand')].filter(c => ids.includes(c.id)).map(c => plain(t, c)).join(' and ')}`)
/** Does the first thing. `ids` are the cards chosen for it; without them it needs no choice, and takes all it can. */
/** Steps that only count, so that all coins since the first one can be flipped again. After any other step only later coins can be. */
const COUNTS: Todo['do'][] = ['flip', 'reroll', 'may', 'if', 'base', 'more', 'less', 'ignore', 'by', 'repeat', 'start again']
/** Steps that a reroll can still undo: the coins, and the counters that starting again put on. */
const keepsRewind = (s: Todo) => COUNTS.includes(s.do) || s.do === 'counters' && !!s.again
/** Energy that can change places with some on another of these Pokémon. */
function crossed(e: Effect, s: Step & { do: 'cross energy' }, t: PlayTable): GameCard[] {
  const first = s.first && t.all().find(c => c.id === s.first), hosts = targets(e, s.on, t).filter(c => !safe(e, c, t) && (!first || c.id !== t.host(first).id)).map(c => stuck(t, c, { n: 1, of: [{ is: 'energy' }] }).filter(k => !staysCard(e, k, 'move', t))).filter(l => l.length)
  return hosts.length >= (first ? 1 : 2) ? hosts.flat() : []
}
function carry(e: Effect, t: PlayTable, chosen: string[] | null) {
  wakeFor(e, e.todo[0], t, chosen)
  const watched = t.seats().flatMap(seat => (['deck', 'hand', 'play'] as const).flatMap(from => (from === 'play' ? t.mons(seat).map(m => m.card) : t.pile(seat, from)).flatMap(card => {
    const i = text(t, card).lines.findIndex(l => l.kind === 'ability' && l.when === 'thrown' && !!l.thrown && ('by' in l.thrown || l.thrown.from === from)); return i < 0 ? [] : [{ card, seat, i }]
  })))
  const cause = { ...e }; perform(e, t, chosen)
  for (const { card, seat, i } of watched) {
    if (!t.pile(seat, 'discard').some(c => c.id === card.id)) continue
    const l = textOf(t.print(card)).lines[i] as Ability, by = 'by' in l.thrown! ? l.thrown.by : undefined, src = t.all().find(c => c.id === cause.card) ?? t.pile(cause.seat, 'discard').find(c => c.id === cause.card), kinds: Kind[] = [{ is: 'item' }, { is: 'supporter' }]
    if (by === undefined ? cause.seat === seat || t.whose() !== cause.seat || !(cause.hit || cause.power || src && kinds.some(k => fitsCard(k, src, t))) : cause.seat !== seat || t.whose() !== seat || !sameName(cardName(cause.name), by)) continue
    if (by) { const key = `${card.id} ${i}`; if (t.used(key)) continue; t.use(key) }
    if (hushed(card, l.label, l.name, false, t) || !can(l.steps!, { ability: true }) || l.needs && !holdsTrue({ ...blank(seat, card, l.name, 0), by: card.id }, l.needs, t)) continue
    t.say(seat, `: ${l.name} of ${plain(t, card)}`)
    // It comes after all that the effect does, and then the effect is that of the first card again.
    e.todo.push({ as: seat, step: { do: 'source', card: card.id, seat, power: true, name: l.name } }, ...entries(seat, l.steps!), { as: cause.seat, step: { do: 'source', card: cause.by ?? cause.card, seat: cause.seat, ...(cause.power ? { power: true as const } : {}), name: cause.name, ...(cause.attacker ? { attacker: cause.attacker } : {}), ...(cause.took !== undefined ? { took: cause.took } : {}) } })
  }
}
/** What other cards say when a card is played from the hand, after its price is paid and before what it says happens. */
function calls(e: Effect, t: PlayTable) {
  const card = t.all().find(c => c.id === e.card) ?? cardOf(t, e.card); if (!card) return
  const p = t.print(card), name = plain(t, card), opp = opponents(e, t)[0]
  // A Stadium or other lasting rule that flips a coin for the play, but not again for the other player.
  if (!e.lent) for (const { f, why } of inForce('plays flip', t)) {
    if (!f.of.some(k => fits(k, p))) continue
    if (toss(t, e.seat, 1, why).heads) continue
    e.spared = true; e.cancelled = true; e.todo = []
    const owner = card.holder; t.say(owner, `: ${name} can't be played`)
    for (const id of [card.id, ...e.also ?? []]) { const c = t.all().find(q => q.id === id) ?? cardOf(t, id); if (c) t.move(c.holder, [id], 'discard') }
    if (f.reuse && opp !== undefined && card.holder === e.seat) {
      const play = playable(textOf(p).lines)
      // A Supporter may be used by the other player only once a turn that way.
      if (play && !(lendsSupporter(p) && t.used(supporterLent(opp)))) {
        const probe = begin({ seat: opp, id: card.id, name, text: field(p, 'text').split(' | ')[0], fromHand: false }, play, e.step, t)
        if (typeof probe !== 'string') e.todo.push({ as: owner, step: { do: 'may', by: 'opponent', text: `Use ${name} instead?`, steps: [{ do: 'lend', seat: opp } as unknown as Step] } })
      }
    }
    break
  }
  if (e.cancelled && !e.lent) return
  const reacts = playReacts(e, p, t)
  if (reacts.length) e.todo.unshift(...reacts)
}
const lendsSupporter = (p: { fields: Record<string, string> }) => IS.supporter(field(p as never, 'stage'), '')
const supporterLent = (seat: number) => `lend a Supporter ${seat}`
/** Abilities of the opponent that answer a card of a kind being played. */
function playReacts(e: Effect, p: { name: string; fields: Record<string, string> }, t: PlayTable): Entry[] {
  const opp = opponents(e, t)[0], reacts: Entry[] = []; if (opp === undefined) return reacts
  for (const power of powers(t, t.mons(opp).map(m => m.card))) {
    const l = power.line
    if (l.when !== 'play' || !l.played?.some(k => fits(k, p)) || !l.steps) continue
    if (hushed(power.card, l.label, l.name, false, t)) continue
    if (l.notSpecial && (l.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(power.card, w))) continue
    if (l.needs && !holdsTrue({ ...blank(opp, power.card, l.name, 0), by: power.card.id }, l.needs, t)) continue
    if (!can(l.steps, { ability: true })) continue
    if (l.use === 'once' && t.used(once(power))) continue
    if (l.oncePerName && t.used(sort({ seat: opp } as Effect, power))) continue
    if (l.use === 'once') t.use(once(power))
    if (l.oncePerName) t.use(sort({ seat: opp } as Effect, power))
    t.say(opp, `: ${l.name} of ${plain(t, power.card)}`)
    reacts.push(...entries(opp, l.steps))
  }
  return reacts
}
/** What other cards say before a card that is not carried out by its text, such as a Tool, is put into play. */
export function callBefore(seat: number, card: { id: string; name: string; fields: Record<string, string> }, t: PlayTable): Effect | null {
  if (!IS.trainer(field(card, 'stage'), '') || playable(textOf(card).lines)) return null
  const e: Effect = { seat, card: card.id, name: card.name, text: '', step: 0, heads: 0, coins: 0, did: false, looked: [], todo: [], stays: true }
  const reacts = playReacts(e, card, t); if (!reacts.length) return null
  e.todo = reacts; return e
}
function perform(e: Effect, t: PlayTable, chosen: string[] | null) {
  // The Special Condition removed by a `keep` cure is the one that the next step is about; with none removed, that step does nothing.
  if (e.todo[0]?.step.do === 'condition' && (e.todo[0].step as { which: unknown }).which === 'kept') { const k = e.todo.shift()!; if (e.kept) e.todo.unshift({ ...k, step: { ...k.step, which: [e.kept] } } as typeof k); return }
  // A choice that nobody could make is not asked, and does nothing.
  if (e.todo[0]?.step.do === 'choose') { e.todo.shift(); return }
  if (e.rewind && !keepsRewind(e.todo[0].step)) delete e.rewind
  const q = e.todo.shift()!, s = q.step, { as } = q, theirs = 'who' in s && s.who === 'opponent' && as === e.seat ? opponents(e, t)[0] : as, did = (b: boolean) => { e.did = b || !!q.more && e.did }
  if (s.do === 'source') { e.seat = s.seat; e.card = s.card; e.by = s.card; e.name = s.name; if (s.power) e.power = true; else delete e.power; if (s.attacker) e.attacker = s.attacker; else delete e.attacker; if (s.took !== undefined) e.took = s.took; else delete e.took; if (s.lent) e.lent = true; else delete e.lent; return }
  if (s.do === 'who') { e.seat = s.seat; if (s.decides === null) delete e.decides; else if (s.decides !== undefined) e.decides = s.decides; return }
  const cards = (p: Pick, from: Place | 'looked', limit?: number) => { if (chosen) return chosen; const o = options(e, q, p, from, t, limit); return o.ok.slice(0, o.least).map(c => c.id) }
  const on = (m: Mon) => { const all = targets(e, m, t); if ('side' in m && m.upTo && m.most && number(e, { each: 1, per: m.most }, t) <= 0) return []; return (q.ids ? all.filter(c => q.ids!.includes(c.id)) : all).filter(c => !stadiumSpares(e, c, t)) }
  if (s.do === 'base' && s.most !== undefined) { e.hit!.n = Math.min(s.most, number(e, s.n, t)); return }
  if (s.do === 'look' && s.open) { const seat = s.of === 'opponent' ? opponents(e, t)[0] : as, l = t.pile(seat, 'deck'), top = number(e, s.top, t, as); e.looked = (s.bottom ? l.slice(0, top) : l.slice(-top)).map(c => c.id); t.expose(seat, 'deck', e.looked); return }
  if (s.do === 'pick up' && s.to.zone === 'lost') {
    if (!Array.isArray(s.take)) {
      const all = on(s.take), some = 'side' in s.take && typeof s.take.pick === 'number' ? all.slice(0, s.take.pick) : 'side' in s.take && s.take.pick === 'all' ? all : all.slice(0, 1), gone = some.filter(c => !safe(e, c, t)); did(gone.length > 0)
      for (const c of some) if (gone.includes(c)) t.leave(c, 'lost', !!s.alone); else t.say(c.holder, `: ${plain(t, c)} is not affected`)
      return
    }
    const o = toStrip(e, t, s.from!, s.take[0], 'lost'), hosts = new Map(o.ok.map(c => [c.id, t.host(c)])), ids = (chosen ?? o.ok.map(c => c.id).slice(0, o.least)).filter(id => !safe(e, hosts.get(id)!, t)); did(ids.length > 0); e.gone = (e.gone ?? 0) + ids.length; if (ids.length) t.move(hosts.get(ids[0])!.holder, ids, 'lost'); return
  }
  if (s.do === 'discard stadium' && firm(e, t)) { did(false); t.say(as, `: ${stadium(t).map(c => plain(t, c)).join(' and ')} is not affected`); return }
  switch (s.do) {
    case 'heal up to': { const [c] = on(s.on), n = c ? counters(e, { ...q, ids: [c.id] }, s, t) : 0; e.spent = n; did(n > 0); if (n) t.heal(c, n * 10); break }
    case 'cure these': { const l = on(s.on).flatMap(c => s.which.filter(w => t.has(c, w)).map(w => ({ c, w }))); did(l.length > 0); for (const { c, w } of l) t.cure(c, w); break }
    // The Basic Pokémon lies under the others, if it evolved.
    case 'back to basics': { const [c] = on(s.on), under = c ? stagesUnder(t, c) : [], basic = under.find(k => STAGES.basic.test(field(t.print(k), 'stage'))) ?? under[0]; did(!!c); if (c && basic) t.move(c.holder, [basic.id], 'hand'); if (c) t.leave(c, basic ? 'discard' : 'hand', !basic); break }
    case 'clear field': {
      const { ok, least } = clearable(e, s, t), l = chosen ? ok.filter(c => chosen.includes(c.id)) : ok.slice(0, least); did(l.length > 0)
      /* Asked before anything moves: a card in the discard pile is attached to nothing either. */ const ground = l.filter(c => !c.on).map(c => c.id); e.gone = (e.gone ?? 0) + l.length
      for (const seat of t.seats()) { const ids = l.filter(c => c.on && c.holder === seat).map(c => c.id); if (ids.length) if (s.lost) t.move(seat, ids, 'lost'); else { const ret = ids.filter(id => returnsEnergy(e, t, id)), left = ids.filter(id => !ret.includes(id)); for (const owner of new Set(ret.map(id => l.find(c => c.id === id)!.owner))) t.move(owner, ret.filter(id => l.find(c => c.id === id)!.owner === owner), 'hand'); if (left.length) t.move(seat, left, 'discard') } }
      if (ground.length) if (s.lost) { ground.forEach(id => unconvertStadium(t, id)); t.move(as, ground, 'lost') } else leaveStadium(e, t, 'discard'); break
    }
    case 'plant': {
      const owner = s.who === 'you' ? as : opponents(e, t)[0]
      if (s.from === 'hand' && keptOff(e, owner, true, t)) { did(false); break }
      const { seat, ok, least } = seeds(e, s, t), ids = (chosen ?? ok.slice(0, least).map(c => c.id)).filter(id => ok.some(c => c.id === id)), was = t.mons(seat).map(m => m.card.id); did(ids.length > 0); if (!ids.length) { t.say(as, 'takes no card'); break }
      if (s.to) { t.move(seat, ids, s.to === 'top' ? 'deck' : s.to, true); break }      t.bench(seat, ids); const front = t.mons(seat).find(m => m.slot === 'active')?.card, up = t.mons(seat).find(m => !was.includes(m.card.id))?.card; if (up) e.that = up.id; if (s.up && front && up) t.swap(seat, front, up); break
    }
    // It is done as if it were this card, or by hand if that card cannot be carried out.
    case 'use card': {
      const c = others(e, s, t).find(c => chosen?.includes(c.id)); did(!!c); if (!c) break
      const p = t.print(c), play = playable(textOf(p).lines), now = play ? begin({ seat: as, id: e.card, name: e.name, text: field(p, 'text').split(' | ')[0], fromHand: false }, play, e.step, t) : null, name = plain(t, c)
      if (!now) t.say(as, `: do what ${name} says by hand`); else if (typeof now === 'string') t.say(as, `: ${name} does nothing: ${now}`); else { t.say(as, `: uses the effect of ${name}`); e.text = now.text; e.todo.unshift(...now.todo) } break
    }
    case 'discard down': { if (keptOff(e, as, true, t)) { did(false); break } const l = t.pile(as, 'hand'), n = Math.max(0, l.length - s.to), ids = (chosen ?? (s.orFewer ? (n >= l.length ? l.map(c => c.id) : []) : (s.to || n <= 0 ? [] : l.map(c => c.id)))).filter(id => { const c = l.find(q => q.id === id); return !c || !staysCard(e, c, 'discard', t) }); did(ids.length > 0); if (ids.length) t.move(as, ids, 'discard'); break }
    case 'raise': { const left = t.pile(as, 'deck').slice(0, s.n).map(c => c.id); did(left.length > 0); t.say(as, `looks at the bottom ${left.length === 1 ? 'card' : `${left.length} cards`} of their deck and puts them on top in any order`); t.sort(as, left); if (left.length > 1) e.todo.unshift({ as, step: { do: 'order', of: as, left, done: [] } }); break }
    case 'flip': {
      const [att] = e.hit ? targets(e, { who: 'this' }, t) : []
      let coins = s.coins
      if (att && e.hit && typeof coins === 'number') { const change = lasting(e, att, t, ['coins instead']).find(q => q.effect.rule === 'coins instead' && q.effect.attack === e.hit!.name && q.effect.insteadOf === coins); if (change?.effect.rule === 'coins instead') coins = change.effect.n }
      const n = typeof coins === 'string' ? coins : number(e, coins, t); if (!n) { e.heads = e.coins = 0; break }
      const again = !!e.hit && rerollers(e, t).length > 0 && !t.used(`${e.seat} reroll`); if (again && !e.rewind) { e.rewind = structuredClone({ ...e, todo: [q, ...e.todo] }); e.before = att ? harm(t, att) : 0 }
      const seat = 'by' in s ? t.seats().find(x => x !== as) ?? as : as, forced = !('by' in s) && headsFor(e, t) ? 'heads' : undefined
      // A Supporter lets its player choose the first coin of the next coins they flip for a card's effect.
      const want = s.chosen ? (tailsOnly(seat, t) ? 'tails' : s.chosen) : undefined
      let r: { coins: number; heads: number }
      if (s.chosen) {
        t.recast((effect, at) => (effect as Lasting).rule === 'choose coin' && at.seat === seat ? null : effect)
        const first = toss(t, seat, 1, e.name, forced ?? want, e), ends = typeof n === 'string' && (n === 'until tails' ? first.heads === 0 : first.heads === 1)
        const more = ends || n === 1 ? { coins: 0, heads: 0 } : toss(t, seat, typeof n === 'string' ? n : n - 1, e.name, undefined, e)
        r = { coins: first.coins + more.coins, heads: first.heads + more.heads }
      } else r = toss(t, seat, n, e.name, forced, e)
      e.heads = r.heads; e.coins = r.coins
      if (n === 1) (e.tosses ??= []).push(r.heads === 1); else if (typeof n === 'string') (e.tosses ??= []).push(r.heads > 0)
      if (again) e.todo.unshift({ as: e.seat, step: { do: 'may', steps: [{ do: 'reroll' }] } })
      break
    }
    case 'reroll': {
      const back = e.rewind, { step } = e; if (!back) break
      // Damage counters that starting again put on come off, and the attack begins again from the first flip.
      const [mine] = targets(e, { who: 'this' }, t), undo = mine && e.before !== undefined ? harm(t, mine) - e.before : 0
      t.use(`${e.seat} reroll`); t.say(as, `: rerolls the coins for ${e.name}`)
      for (const k of Object.keys(e) as (keyof Effect)[]) delete e[k]
      Object.assign(e, back, { step }); if (mine && undo > 0) t.heal(mine, undo); break
    }
    case 'if': {
      if (holdsTrue(e, s.test, t)) e.todo.unshift(...entries(as, s.steps))
      // "If heads, do this. If you do, do that": with tails nothing was done.
      else if (s.else) e.todo.unshift(...entries(as, s.else))
      else if ('coins' in s.test) did(false); break
    }
    case 'each': { const l = on(s.on), apart = JSON.stringify(s.steps).includes('"did"'), side = 'side' in s.on && (s.on.side === 'you' || s.on.side === 'opponent') ? { sideOf: s.on.side } : {}; did(false); e.todo.unshift(...l.flatMap(c => entries(as, put(s.steps, 'that', { who: 'one', id: c.id, ...side }))).map((x, i) => (i && !apart ? { ...x, more: true as const } : x))); break }
    case 'so many': { const n = number(e, s.n, t, as), { of } = s; did(false); if (n > 0 && 'take' in of && Array.isArray(of.take)) e.todo.unshift({ ...q, step: { ...of, take: [{ ...of.take[0], n }] } as Step }); break }
    case 'pick out': e.looked = cards(s.take[0], { zone: 'deck', who: 'you' }); did(e.looked.length > 0); break
    case 'look below': e.looked = t.pile(as, 'deck').slice(0, s.n).map(c => c.id); t.say(as, `looks at the bottom ${e.looked.length === 1 ? 'card' : `${e.looked.length} cards`} of their deck`); break
    case 'put back': {
      const all = t.pile(as, 'deck').filter(c => e.looked.includes(c.id)).map(c => c.id).reverse(); e.looked = []
      const top = s.some ? chosen ?? [] : all, rest = all.filter(id => !top.includes(id))
      if (s.some && s.rest === 'bottom' && rest.length) t.move(as, rest, 'bottom')
      const next: Entry[] = []
      if (top.length > 1) next.push({ as, step: { do: 'order', of: as, left: top, done: [] } })
      if (s.some && s.rest === 'bottom' && rest.length > 1) next.push({ as, step: { do: 'order', of: as, left: rest, done: [], bottom: true } })
      if (next.length) e.todo.unshift(...next); break
    }
    case 'dig': {
      const all = [...t.pile(as, 'deck')].reverse(), i = all.findIndex(c => s.of.some(k => fitsCard(k, c, t))); reveals(as, i < 0 ? all : all.slice(0, i + 1), t); did(i >= 0); if (i >= 0) t.move(as, [all[i].id], 'hand', true); break
    }
    case 'draw below': { const ids = t.pile(as, 'deck').slice(0, s.n).map(c => c.id); did(ids.length > 0); if (ids.length) t.move(as, ids, 'hand'); break }
    case 'draw some': did(false); break
    case 'trade hand sizes': {
      const [foe] = opponents(e, t), had = (seat: number) => t.pile(seat, 'hand').length, [mine, theirs] = [had(as), had(foe)]
      if (keptOff(e, as, true, t) || keptOff(e, foe, true, t)) { did(false); break }
      for (const seat of [as, foe]) { t.move(seat, t.pile(seat, 'hand').map(c => c.id), 'deck'); t.shuffle(seat) }
      e.todo.unshift({ as, step: { do: 'draw some', n: theirs } }, { as: foe, step: { do: 'draw some', n: mine } }); did(true); break
    }
    case 'keep': {
      if (keptOff(e, as, true, t)) { did(false); break }
      const kept = chosen ?? t.pile(as, 'hand').slice(0, s.n).map(c => c.id), ids = t.pile(as, 'hand').map(c => c.id).filter(id => !kept.includes(id)); did(ids.length > 0); if (!ids.length) break
      t.move(as, ids, s.rest); if (s.rest === 'deck') t.shuffle(as); else (e.thrown ??= []).push(...ids); break
    }
    case 'sift': {
      const seat = s.of === 'opponent' ? opponents(e, t)[0] : as, l = t.pile(seat, 'deck').slice(-s.top).reverse(); if (s.open) reveals(seat, l, t); else t.say(as, `looks at the top ${l.length === 1 ? 'card' : `${l.length} cards`} of ${seat === as ? 'their' : 'the other'} deck`)
      e.todo.unshift({ ...q, step: { do: 'sifted', ids: l.map(c => c.id), of: s.of, take: s.take, to: s.to, ...(s.rest ? { rest: s.rest } : {}), ...(s.every ? { every: true as const } : {}) } }); break
    }
    case 'sifted': {
      const o = offered(e, q, s, t), { seat } = o, ids = (chosen ?? (s.every ? o.ok.map(c => c.id) : [])).filter(id => s.to !== 'discard' || (c => !c || !staysCard(e, c, 'discard', t))(cardOf(t, id))), rest = s.ids.filter(id => !ids.includes(id)); did(ids.length > 0)
      if (ids.length) {
        if (s.to === 'top') { if (!s.rest || s.rest === 'shuffle') { t.stack(seat, ids); break } t.sort(seat, ids) }
        else if (s.to === 'bench') { const good = ids.filter(id => { const c = t.pile(seat, 'deck').find(q => q.id === id); return c && mayEnter(t, seat, c) }); if (good.length) t.bench(seat, good) }
        else { t.move(seat, ids, 'discard'); e.gone = (e.gone ?? 0) + ids.length }
      }
      if (!s.rest || s.rest === 'shuffle') { t.shuffle(seat); break }
      if (rest.length) { if (s.rest === 'top') t.sort(seat, rest); else t.move(seat, rest, s.rest) }
      break
    }
    case 'shared': {
      const cards = t.pile(as, 'deck').filter(c => e.looked.includes(c.id)), name = (c: GameCard) => fitsCard({ is: 'energy', basic: true }, c, t) ? 'Energy' : plain(t, c), counts = new Map<string, number>()
      for (const c of cards) counts.set(name(c), (counts.get(name(c)) ?? 0) + 1)
      const ids = cards.filter(c => (counts.get(name(c)) ?? 0) >= s.n).map(c => c.id); e.looked = []; did(ids.length > 0)
      if (ids.length) t.move(as, ids, 'hand')
      t.shuffle(as); break
    }
    case 'they choose': {
      const l = [...t.pile(e.seat, 'discard'), ...t.pile(e.seat, 'deck').reverse()].filter(c => e.looked.includes(c.id)).map(c => c.id), ids = (chosen ?? l.slice(-s.n)).filter(id => s.to !== 'discard' || (c => !c || !staysCard(e, c, 'discard', t))(cardOf(t, id))), rest = l.filter(id => !ids.includes(id)); e.looked = []
      if (ids.length) { if (s.to === 'discard') { const fromDeck = ids.filter(id => t.pile(e.seat, 'deck').some(q => q.id === id)); if (fromDeck.length) t.move(e.seat, fromDeck, 'discard', true) } else t.move(e.seat, ids, s.to, true) }
      if (rest.length && s.rest === 'hand') t.move(e.seat, rest, 'hand', true); else if (rest.length && s.rest === 'bottom') t.move(e.seat, rest, 'bottom'); break
    }
    // What was discarded to be able to attack does not count for the attack itself.
    case 'launch': { delete e.thrown; delete e.put; e.gone = 0; const a = attacks(e, t).find(q => q.name === s.name && q.by === s.by); if (a) launch(e, a, t, s.chosen); else t.say(as, `: ${s.name} cannot be used any more`); break }
    case 'thin bench': { if (keptOff(e, as, false, t)) { did(false); break } const { all, n } = crowd(e, as, s.left, t); for (const c of chosen ? all.filter(k => chosen.includes(k.id)) : all.slice(0, Math.max(0, n))) if (s.into === 'lost') t.banish(c, LOST); else t.leave(c, s.into ?? 'discard'); break }
    case 'stand in': {
      const [c] = targets(e, s.on, t), [id] = c ? cards(s.take[0], { zone: s.from, who: 'you' }) : [], card = id ? [...t.pile(as, s.from)].find(q => q.id === id) : undefined; did(!!c && !!id && mayEnter(t, c!.holder, card!)); if (!c || !id || !mayEnter(t, c.holder, card!)) { t.say(as, 'takes no card'); break }
      if (s.old === 'discard all' || s.old === 'lost all') { t.leave(c, s.old === 'lost all' ? 'lost' : 'discard', false, id); break }
      // The one that was in play has the id of the other one now.
      t.exchange(c, id); if (s.old && s.from === 'deck') t.move(as, [id], 'discard'); break
    }
    case 'step up': { const l = t.mons(as), now = l.find(m => m.slot === 'active'), to = l.find(m => m.card.id === e.benched && m.slot !== 'active'); did(!!now && !!to); if (now && to) t.swap(as, now.card, to.card); break }
    case 'come back': if (t.all().some(c => c.id === e.card)) {
      if (s.to === 'prize') { const got = t.addPrizes(as, [e.card], false); did(got > 0); if (got) t.shufflePrizes(as); break }
      t.move(as, [e.card], s.to); if (s.to === 'deck') t.shuffle(as)
    } break
    case 'remember': e.paid = e.did; e.did = false; e.gone = 0; break
    case 'at turn end': t.stand(e.seat, 0, { rule: 'at turn end', steps: s.steps }, e.name); break
    case 'play no more': t.stand(e.seat, 0, { rule: 'play no more', of: s.of }, e.name); break
    case 'alternate tails': { let seat = as; for (let i = 0; i < 60; i++) { const r = toss(t, seat, 1, e.name, undefined, e); if (!r.heads) { const [c] = targets(e, { side: seat === e.seat ? 'you' : 'opponent', at: 'active' }, t); if (c) t.hurt(c, s.n, e.name); break } seat = t.seats().find(x => x !== seat) ?? seat }; did(true); break }
    case 'repeat': { const n = Math.min(60, number(e, s.n, t, as)); did(false); e.todo.unshift(...Array.from({ length: n }, () => entries(as, s.steps)).flat().map(x => ({ ...x, more: true as const }))); break }
    case 'by': e.todo.unshift(...(s.who === 'each' ? [e.seat, ...opponents(e, t)] : opponents(e, t)).flatMap((p, i) => entries(p, s.steps).map(x => (i ? { ...x, more: true as const } : x)))); break
    case 'draw': { if (keptOff(e, as, false, t)) { did(false); break } const n = number(e, s.or && holdsTrue(e, s.or.if, t) ? s.or.n : s.n, t, as); did(n > 0 && t.pile(as, 'deck').length > 0); if (n) t.draw(as, n); break }
    case 'draw up to': { if (keptOff(e, as, false, t)) { did(false); break } const n = number(e, s.or && holdsTrue(e, s.or.if, t) ? s.or.n : s.n, t) - t.pile(as, 'hand').length; if (n > 0) t.draw(as, n); did(n > 0); break }
    case 'take': {
      const owner = s.from !== 'looked' && s.from.zone === 'hand' ? (s.from.who === 'opponent' ? opponents(e, t)[0] : as) : undefined
      if (owner !== undefined && keptOff(e, owner, true, t)) { did(false); break }
      if (s.keep) delete e.picked; e.put = 0; delete e.benched; delete e.justBenched; if (!('zone' in s.to)) e.got = {}
      const { to } = s, bench = 'zone' in to && to.zone === 'bench', dest = 'zone' in to ? stayPlace(to) : undefined, ids = (s.every ? !('zone' in to) && !targets(e, to, t).length ? [] : options(e, q, s.take[0], s.from, t).ok.map(c => c.id) : cards(s.take[0], s.from, bench ? t.room(as) : 'zone' in to || targets(e, to, t).length ? undefined : 0)).filter(id => !dest || (c => !c || !staysCard(e, c, dest, t))(cardOf(t, id))); did(ids.length > 0); if (!ids.length) { t.say(as, 'takes no card'); break }
      if (s.take[0].apart) { const got = ids.flatMap(id => { const c = t.seats().flatMap(s => (['deck', 'hand', 'discard'] as const).flatMap(z => t.pile(s, z))).find(c => c.id === id); return c ? [sortOf(t, c)] : [] }); e.apart = [...new Set([...(e.apart ?? []), ...got])] }
      // Both halves of one card that come onto the Bench together are one Pokemon: one goes onto the other.
      const pair = bench && ids.length === 2 && !!s.take[0].halves && other(t.print(cardOf(t, ids[0])!).name, t.print(cardOf(t, ids[1])!).name)
      e.put = ids.length; if ('zone' in to && to.zone === 'discard') e.milled = ids; if (bench) { e.benched = pair ? ids[1] : ids[0]; e.justBenched = pair ? [ids[1]] : ids; if (ids.length === 1 || pair) e.that = pair ? ids[1] : ids[0] }      // "Put 2 cards from your hand there. If you do" needs both of them.
      if (s.from !== 'looked' && s.from.zone === 'hand' && typeof s.take[0].n === 'number' && !s.take[0].upTo && ids.length < s.take[0].n) did(false)
      e.looked = e.looked.filter(id => !ids.includes(id))
      if (!('zone' in to)) if ('side' in to && to.spread) { const { spread: _, ...one } = to; if (one.apart) e.aparts = []; e.todo.unshift(...ids.map((id): Entry => ({ as, step: { do: 'attach', ids: [id], to: { ...one, pick: 1 } } }))) } else e.todo.unshift({ as, step: { do: 'attach', ids, to }, more: true }); else if (bench) { if (pair) { t.bench(as, [ids[0]]); t.evolve(as, ids[1], ids[0]) } else t.bench(as, ids, !s.down) } else if (to.zone === 'stadium') { if (ids.length) t.ground(as, ids[0]) }
      else t.move(theirTop(s) ? opponents(e, t)[0] : as, ids, to.zone === 'top' ? 'deck' : to.zone as 'hand', !!s.reveal)
      // In the hand it has another id, and lies last.
      if (s.keep && ids.length === 1) e.picked = t.pile(as, 'hand').at(-1)?.id; break
    }
    case 'attach': { const to = goals(e, s.to, s.not, t).find(c => (!q.ids || q.ids.includes(c.id)) && !(s.tool && safe(e, c, t))); did(!!to); if (to) { supersede(t, to, s.ids); t.attach(s.tool ? t.all().find(c => c.id === s.ids[0])!.holder : to.holder, s.ids, to.id); e.that = to.id; e.got ??= {}; e.got[to.id] = (e.got[to.id] ?? 0) + s.ids.length; if ('side' in s.to && s.to.pick === 1 && s.to.apart) (e.aparts ??= []).push(to.id) } break }
    case 'skip stage': { const all = leaps(t, as, !!s.early), l = chosen ? all.find(q => q.card.id === chosen[0]) : all[0]; did(!!l); if (l) e.todo.unshift({ as, step: { do: 'leap', id: l.card.id, ...(s.early ? { early: true as const } : {}) } }); break }
    case 'leap': { const to = leaps(t, as, !!s.early).find(l => l.card.id === s.id)?.onto.find(c => !q.ids || q.ids.includes(c.id)); did(!!to); if (to) t.evolve(as, s.id, to.id); break }
    case 'look': { const top = number(e, s.top, t, as); if (s.of === 'opponent' && as === e.seat) { const n = Math.min(top, t.pile(opponents(e, t)[0], 'deck').length); did(n > 0); t.say(as, `looks at the top ${n === 1 ? 'card' : `${n} cards`} of the deck of the opponent`); break } e.looked = t.pile(as, 'deck').slice(-top).map(c => c.id); t.say(as, `looks at the top ${e.looked.length === 1 ? 'card' : `${e.looked.length} cards`} of their deck`); break }
    case 'arrange': {
      const top = number(e, s.top, t, as), of = s.of === 'you' ? as : opponents(e, t)[0], left = top > 0 ? t.pile(of, 'deck').slice(-top).map(c => c.id).reverse() : []; t.say(as, `looks at the top ${left.length === 1 ? 'card' : `${left.length} cards`} of ${of === as ? 'their' : 'the other'} deck and puts them back in any order`)
      if (left.length > 1) e.todo.unshift({ as, step: { do: 'order', of, left, done: [] } }); break
    }
    case 'order': { const [id] = chosen ?? s.left, done = [...s.done, id], left = s.left.filter(c => c !== id); if (left.length > 1) e.todo.unshift({ as, step: { ...s, left, done } }); else if (s.bottom) t.move(s.of, [...done, ...left], 'bottom'); else t.sort(s.of, [...done, ...left]); break }
    case 'end turn': {
      if (e.lent) { t.say(as, ': the turn goes on, as it is not their turn'); break }
      const card = t.all().find(c => c.id === e.card), name = card ? plain(t, card) : e.name.replace(/ \([^()]*\)$/, '')
      if (!turnGoesOn(name, as, t)) e.ends = true; else t.say(as, `: the turn goes on, by what is in play`); break
    }
    case 'end after draw': { const seat = s.who === 'opponent' || s.who === 'them' ? opponents(e, t)[0] : as; if (seat !== undefined) t.endAfterDraw(seat); break }
    case 'another turn': t.anotherTurn(!!s.skip); break
    case 'skip draw': for (const seat of opponents(e, t)) t.skipDraw(seat); break
    case 'markers': {
      if ('side' in s.on && s.on.spread) { const { spread: _, ...one } = s.on; e.todo.unshift(...Array.from({ length: Math.min(30, number(e, s.n, t)) }, (): Entry => ({ as, more: true, step: { do: 'markers', n: 1, on: { ...one, pick: 1 }, marker: s.marker, ...(s.by ? { by: s.by } : {}) } }))); break }
      const c = on(s.on)[0]; did(!!c); if (!c || safe(e, c, t)) break
      t.mark(c, 0, { rule: 'marker', on: { who: 'this' }, marker: s.marker }, 'evolves'); t.say(c.holder, `: ${plain(t, c)} has a ${s.marker} marker this turn`); break
    }
    case 'clear markers': { const ids = new Set(on(s.on).map(c => c.id)); let any = false; t.recast((effect, at) => { const { marker } = effect as { marker?: string }; if (!marker || !at.card || !ids.has(at.card) || !s.which.includes(marker)) return effect; any = true; return null }); did(any); break }
    case 'become tool': {
      const [source] = targets(e, { who: 'this' }, t), host = energyHosts(e, s.to, t).find(c => c.id === q.ids?.[0]); did(false); if (!source || !host) break
      t.leave(source, 'discard'); if (!t.pile(as, 'discard').some(c => c.id === source.id)) break
      t.attach(as, [source.id], host.id); t.keep('converted-tool', [...tooled(t), source.id]); did(true); break
    }
    case 'leave on top': e.looked = []; break
    case 'mill bottom': { const [c] = t.pile(as, 'deck'), ok = !!c && !staysCard(e, c, 'discard', t); did(ok); if (ok) t.move(as, [c.id], 'discard'); break }
    case 'top to bottom': { const c = t.pile(theirs, 'deck').at(-1); did(!!c); if (c) t.move(theirs, [c.id], 'bottom'); break }
    case 'sink': { const [c] = targets(e, { who: 'this' }, t); did(!!c); if (c) { const { holder } = c; t.leave(c, 'deck', true); const top = t.pile(holder, 'deck').at(-1); if (top) t.move(holder, [top.id], 'bottom') } break }
    case 'trade prize': did(t.tradePrize(theirs, s.at)); break
    case 'keep benched': {
      const out = chosen ? benchChoices(e, s, t).filter(c => !chosen.includes(c.id)) : []
      did(out.length > 0)
      if (s.shuffleRest && out.length) {
        e.todo.unshift({ as, ids: out.map(c => c.id), step: { do: 'pick up', take: { side: s.shuffleRest, at: 'bench', pick: 'all' }, to: { zone: 'deck', who: s.shuffleRest } } })
      } else for (const c of out) t.leave(c, 'discard')
      break
    }
    case 'use supporter': {
      const all = helpers(e, s, t), one = s.pick !== undefined ? all[s.pick] : chosen ? all.find(k => k.card && k.card.id === chosen[0]) : all[0]; did(!!one); if (!one) { t.say(as, `: there is no Supporter card for ${e.name}`); break }
      const { card, print: p, name } = one, play = playable(textOf(p).lines), other = opponents(e, t)[0]; if (card && (s.drop || s.from === 'your hand')) t.move(card.holder, [card.id], 'discard'); t.say(as, `: ${e.name} does what ${name} says`); e.text = field(p, 'text').split(' | ')[0]
      if (!play) { t.say(as, `: do what ${name} says by hand`); break }
      const home = e.seat, wasDecides = e.decides, owner = s.byOwner ? other : undefined, probe: Effect = owner === undefined ? e : { ...e, seat: owner }
      if (play.needs && !holdsTrue(probe, play.needs, t) || idle(probe, play.cost, t)) { t.say(as, `: ${name} does nothing now`); break }
      if (owner === undefined) { e.todo.unshift(...entries(as, play.cost), ...entries(as, play.steps)); break }
      // Its owner plays it: what it says is theirs, while the one acting answers for it.
      e.todo.unshift(
        { as: owner, step: { do: 'who', seat: owner, decides: as } },
        ...entries(owner, play.cost), ...entries(owner, play.steps),
        { as: home, step: { do: 'who', seat: home, decides: wasDecides ?? null } },
      ); break
    }
    case 'play active': {
      const hand = t.pile(as, 'hand').filter(c => fits({ is: 'card', named: s.named }, t.print(c)) && fitsNow({ is: 'pokemon' }, c, t)), id = chosen?.[0] ?? q.ids?.[0] ?? hand[0]?.id, card = hand.find(c => c.id === id), front = t.mons(as).find(m => m.slot === 'active')
      did(false); if (!card || front) { if (card && front) t.say(as, ': the Active place is not empty'); break }
      t.active(as, [card.id]); e.that = card.id; did(true); break
    }
    case 'copy types': {
      const [me] = targets(e, { who: 'this' }, t), c = s.of ? on(s.of)[0] : s.thrown ? t.pile(e.seat, 'discard').find(x => x.id === e.thrown?.at(-1)) ?? t.all().find(x => x.id === e.thrown?.at(-1)) : undefined
      const names = (k: string) => Object.keys(TYPES).filter(w => TYPES[w] === k)
      const types = c ? (IS.energy(field(t.print(c), 'stage'), '') ? given(t, c).units.flatMap(u => u === '*' ? Object.keys(TYPES) : u.split('').filter(k => TYPES[k])) : field(face(t, c), 'type').split('/').flatMap(names)) : []
      did(types.length > 0); if (me && types.length) { const f: Lasting = { rule: 'types', on: { who: 'this' }, types }; t.mark(me, 0, f); t.say(as, `: ${plain(t, me)} ${SAYS(f)} this turn`) } break
    }
    case 'become energy': {
      const fromHand = s.from === 'hand', source = fromHand ? t.pile(as, 'hand').find(c => c.id === e.card || c.id === e.by) : targets(e, { who: 'this' }, t)[0], host = energyHosts(e, s.to, t).find(c => c.id === q.ids?.[0])
      did(false)
      if (!source || !host || s.choose && !s.type) break
      if (!fromHand) { t.beat(source); if (!t.pile(as, 'discard').some(c => c.id === source.id)) break }
      t.attach(as, [source.id], host.id)
      t.keep('converted-energy', { ...converted(t), [source.id]: s.type ? s.units.map(() => s.type!) : s.units })
      if (s.type) t.say(as, `: chooses ${TYPES[s.type]} Energy`)
      did(true); break
    }
    case 'turn down': {
      const ok = targets(e, s.on, t).flatMap(c => stuck(t, c, s.take[0])), pick = chosen ?? q.ids, card = pick ? ok.find(c => pick.includes(c.id)) : ok[0]; did(!!card)
      if (!card) break
      const id = card.id, host = t.host(card), f: Lasting = { rule: 'energy gives', on: { who: 'this' }, of: { is: 'energy' }, card: id, units: s.units, quiet: true, special: true }
      t.turnCard(card, false)
      t.mark(host, 0, f, true); t.mark(host, 1, f, true); t.mark(host, 1, { rule: 'turns up', on: { who: 'this' }, card: id }, true)
      e.that = id; break
    }
    case 'energy type': {
      const cardId = q.ids?.[0], card = cardId ? t.all().find(c => c.id === cardId) ?? t.pile(e.seat, 'discard').find(c => c.id === cardId) : undefined, type = s.type
      did(!!card && !!type); if (card?.on && type) { const host = t.host(card), f: Lasting = { rule: 'energy is', on: { who: 'this' }, types: [type], card: card.id, ...(s.unlessSpecial ? { unlessSpecial: s.unlessSpecial } : {}), ...(e.by ? { unlessSpecialOn: e.by } : {}) }; t.mark(host, 0, f); t.say(as, `: ${plain(t, card)} is ${TYPES[type]} Energy this turn`) } break
    }
    case 'stack': { const ids = cards(s.take[0], { zone: 'deck', who: 'you' }); did(ids.length > 0); e.put = ids.length; if (s.open && ids.length) tells(as, ids, t); if (ids.length) t.stack(as, ids); else t.shuffle(as); break }
    case 'trade top': { const top = t.pile(as, 'deck').at(-1), id = (chosen ?? t.pile(as, 'hand').map(c => c.id))[0]; did(!!top && !!id); if (top && id) { t.move(as, [top.id], 'hand'); t.move(as, [id], 'deck') } break }
    case 'devolve': {
      const l = on(s.on).filter(c => stagesUnder(t, c).length > 0 && !whole(t, c)), dest = stayPlace(s.to); did(false)
      for (const first of l) {
        if (safe(e, first, t)) { t.say(first.holder, `: ${plain(t, first)} is not affected`); continue }
        if (locked(t, first, 'devolve')) { t.say(first.holder, `: ${plain(t, first)} can't be devolved`); continue }
        const limit = typeof s.n === 'number' ? s.n : s.n === 'all' ? Infinity : 1
        let c = first, moved = false; const start = first.id; let left = start
        for (let i = 0; i < limit; i++) {
          if (whole(t, c) || !stagesUnder(t, c).length) break
          if (dest && staysCard(e, c, dest, t)) { t.say(c.holder, `: ${plain(t, c)} is not affected`); break }
          // Shuffled into a deck, the card gets another id.
          const had = c.id, now = t.devolve(c, s.to); if (!now) break
          moved = true; left = now; if (e.by === had) e.by = now
          const next = t.all().find(x => x.id === now && !x.on && !x.under); if (!next) break
          c = next
        }
        if (moved) { did(true); if (e.that === start) e.that = left; e.todo = JSON.parse(JSON.stringify(e.todo), (_, v) => (v?.who === 'one' && v.id === start ? { ...v, id: left } : v)) }
      }
      break
    }
    case 'come': { const card = (['hand', 'discard'] as const).flatMap(z => t.pile(as, z)).find(c => c.id === e.card), ok = !!card && (s.to !== 'bench' || (t.room(as) > 0 && mayEnter(t, as, card))); did(ok); if (ok && s.open) tells(as, [e.card], t); if (ok) if (s.to === 'bench') { t.bench(as, [e.card]); e.benched = e.card } else t.move(as, [e.card], s.to); break }
    case 'rest': { const dest = stayPlace(s.to), ids = e.looked.filter(id => !dest || (c => !c || !staysCard(e, c, dest, t))(cardOf(t, id))); e.looked = []; if (s.to === 'shuffle') t.shuffle(as); else if (ids.length) t.move(as, s.mixed ? mixed(ids) : ids, s.to); break }
    case 'shuffle': t.shuffle(theirs); break
    case 'shuffle in': {
      const owner = s.from.zone === 'hand' ? (s.from.who === 'opponent' ? opponents(e, t)[0] : as) : undefined
      if (owner !== undefined && keptOff(e, owner, true, t)) { did(false); break }
      const hand = !s.take, all = hand ? t.pile(as, 'hand') : undefined, ids = hand ? all!.filter(c => !staysCard(e, c, 'deck', t)).map(c => c.id) : cards(s.take![0], s.from).filter(id => (c => !c || !staysCard(e, c, 'deck', t))(cardOf(t, id)))
      e.put = hand ? all!.length : ids.length; did(ids.length > 0)
      if (!ids.length) { if (hand && !all!.length && !s.bottom) t.shuffle(owner ?? as); break }
      if (hand && ids.length === all!.length && !s.bottom) { t.hand(as, 'deck'); break }
      t.move(as, s.bottom ? mixed(ids) : ids, s.bottom ? 'bottom' : 'deck'); if (!s.bottom) t.shuffle(as); break
    }
    case 'discard': {
      const owner = s.from.zone === 'hand' ? (s.from.who === 'opponent' || s.seen ? opponents(e, t)[0] : as) : undefined
      if (owner !== undefined && keptOff(e, owner, true, t)) { did(false); break }
      if (s.from.who === 'opponent' && !s.seen) { e.todo.unshift({ ...q, as: opponents(e, t)[0], step: { ...s, from: { ...s.from, who: 'them' } } }); break }
      const p = s.take[0], dest = s.into === 'deck' || s.into === 'bottom' ? 'deck' : 'discard'; let ids = cards(p, s.from)
      if (s.random) { const all = options(e, q, p, s.from, t).ok.map(c => c.id); ids = []; for (let n = Math.min(all.length, typeof p.n === 'number' ? p.n : all.length); n > 0; n--) ids.push(...all.splice(randomInt(all.length), 1)) }
      ids = ids.filter(id => (c => !c || !staysCard(e, c, dest, t))(cardOf(t, id)))
      // "Discard 2 cards. If you do" needs both of them.
      did(ids.length > 0 && (typeof p.n !== 'number' || !!p.upTo || ids.length === p.n)); e.put = ids.length; e.gone = (e.gone ?? 0) + ids.length; if (ids.length) { t.move(s.seen ? opponents(e, t)[0] : as, ids, s.into ?? 'discard', !!s.into && !s.hidden); if (s.into === 'deck') t.shuffle(s.seen ? opponents(e, t)[0] : as); if (!s.into) (e.thrown ??= []).push(...ids) } break
    }
    case 'set aside': {
      const handOwner = s.from.zone === 'hand' ? (s.from.who === 'opponent' ? opponents(e, t)[0] : as) : undefined
      if (handOwner !== undefined && keptOff(e, handOwner, true, t)) { did(false); break }
      if (s.from.who === 'opponent') { e.todo.unshift({ ...q, as: opponents(e, t)[0], step: { ...s, from: { ...s.from, who: 'them' } } }); break }
      const p = s.take[0]; let ids = cards(p, s.from)
      if (s.random) { const all = options(e, q, p, s.from, t).ok.map(c => c.id); ids = []; for (let n = Math.min(all.length, typeof p.n === 'number' ? p.n : all.length); n > 0; n--) ids.push(...all.splice(randomInt(all.length), 1)) }
      did(ids.length > 0); e.put = ids.length; if (!ids.length) break
      const owner = as; t.stow(owner, ids); t.say(e.seat, `: sets aside ${ids.length === 1 ? 'a card' : `${ids.length} cards`} face down`)
      if (s.until === "opponent's next turn") t.stand(e.seat, 1, { rule: 'set aside back', seat: owner, ids }, e.name); break
    }
    case 'discard hand': {
      if (keptOff(e, theirs, true, t)) { did(false); break }
      const all = t.pile(theirs, 'hand'), ids = all.filter(c => !staysCard(e, c, 'discard', t)).map(c => c.id), n = ids.length; did(n > 0); e.gone = (e.gone ?? 0) + n
      if (n === all.length) { if (n) t.hand(theirs, 'discard') } else if (n) t.move(theirs, ids, 'discard'); break
    }
    case 'mill': {
      const n = s.leave !== undefined ? Math.max(0, t.pile(theirs, 'deck').length - s.leave) : number(e, s.n, t), top = n ? t.pile(theirs, 'deck').slice(-n) : []; let k = 0
      for (let i = top.length - 1; i >= 0; i--) { if (staysCard(e, top[i], 'discard', t)) break; k++ }
      const ids = top.slice(-k).map(c => c.id)
      // "Put 1 of them into your hand" is about these.
      if (theirs === as) e.looked = ids
      did(k > 0); e.milled = [...e.milled ?? [], ...ids]; if (k) t.mill(theirs, k); break }
    case 'reveal': { const seat = s.hand === 'opponent' && as === e.seat ? opponents(e, t)[0] : s.hand === 'them' ? opponents(e, t)[0] : as; if (keptOff(e, seat, true, t)) { did(false); break } t.show(seat); did(true); break }
    case 'shed': shed(e.card, t); break
    case 'discard stadium': { const c = stadium(t); did(c.length > 0); (e.thrown ??= []).push(...c.map(x => x.id)); if (s.to === 'hand') { for (const x of c) { unconvertStadium(t, x.id); const owner = t.seats().includes(x.holder) ? x.holder : x.owner; t.move(owner, [x.id], 'hand') } } else leaveStadium(e, t, 'discard'); break }
    case 'heal': { const all = on(s.on), l = all.filter(c => !fixed(c, t)); for (const c of all) if (!l.includes(c)) t.say(c.holder, `: ${plain(t, c)} can't be healed`); did(l.some(c => harm(t, c) > 0)); for (const c of l) if (s.n !== 'damage done' && s.n !== 'damage dealt') t.heal(c, healing(c, s.n, t)); else if (s.n === 'damage dealt' ? e.dealt : e.hit?.done) t.heal(c, healing(c, (s.n === 'damage dealt' ? e.dealt : e.hit?.done)!, t)); break }
    case 'heal amount': { const n = number(e, s.n, t); if (n > 0) e.todo.unshift({ ...q, step: { do: 'heal', n, on: s.on } }); else did(false); break }
    case 'counters up to': { const n = s.put ?? 0, [c] = targets(e, s.on, t); e.spent = c ? n : 0; did(e.spent > 0); if (c && n) t.hurt(c, n * 10); break }
    case 'discard pokemon': { const l = on(s.on).filter(c => c.holder === e.seat || !safe(e, c, t)); e.spent = l.length; did(l.length > 0); for (const c of l) t.leave(c, 'discard'); break }
    case 'volley': {
      const { all, left } = shots(e, s, t), first = all.find(c => !q.ids || q.ids.includes(c.id)), at = [...s.at ?? [], ...(first && left > 0 ? Array<string>(all.length === 1 && !s.apart ? left : 1).fill(first.id) : [])]
      if (first && at.length < (s.at?.length ?? 0) + left && all.length > (s.apart ? 1 : 0)) { e.todo.unshift({ as, step: { ...s, at } }); break }
      did(at.length > 0); for (const c of targets(e, s.on, t)) if (at.includes(c.id)) strike(e, c, s.n * at.filter(id => id === c.id).length, t); break
    }
    case 'scatter counters': { const c = q.ids && targets(e, s.from, t).find(k => q.ids!.includes(k.id)); if (c) e.todo.unshift({ as, step: { do: 'move counters', n: 'any', from: { who: 'one', id: c.id }, to: s.to } }, { as, step: s }); break }
    case 'trade counters': {
      const [a, b] = s.of.map(m => targets(e, m, t)[0]); did(!!a && !!b); if (!a || !b) break
      if (rules(harm(t, a) > harm(t, b) ? a : b, t, 'no moving counters').length) { did(false); break }
      const kept = [a, b].find(c => safe(e, c, t)), more = harm(t, a) - harm(t, b); if (kept) t.say(kept.holder, `: ${plain(t, kept)} is not affected`); else if (more) t.carry(more > 0 ? a : b, more > 0 ? b : a, Math.abs(more)); break
    }
    case 'cure': { const [c] = s.keep ? on(s.on) : []; if (c) e.kept = s.which ?? SPECIAL.find(w => t.has(c, w)); for (const c of on(s.on)) if (!s.which || t.has(c, s.which)) t.cure(c, s.which); break }
    case 'condition': for (const c of on(s.on)) {
      if (safe(e, c, t) || s.which !== 'chosen' && (s.which as Special[]).every(w => immune(e, c, w, t))) t.say(c.holder, `: ${plain(t, c)} is not affected`)
      // Whoever was switched to the Bench since cannot have one.
      else if (t.mons(c.holder).some(m => m.card.id === c.id && m.slot === 'active')) {
        const gave: Special[] = []
        for (const w of s.which as Special[]) if (!immune(e, c, w, t)) { t.afflict(c, w, s.counters && s.counters * 10 + (s.added ? t.hurts(c, w) ?? 10 : 0), s.coins, s.ko); gave.push(w) }
        if (e.hit && gave.length) {
          t.note(e.seat, { kind: 'condition', id: c.id, which: gave } satisfies StruckCondition)
          const back = t.all().find(q => q.id === e.by), which = lasting(blankOf(c), c, t, ['mirrors conditions']).flatMap(q => { const f = q.effect; return f.rule === 'mirrors conditions' ? gave.filter(w => f.which.includes(w)) : [] })
          if (back && back.id !== c.id && which.length && t.mons(back.holder).some(m => m.card.id === back.id && m.slot === 'active')) for (const w of which) if (!immune(blankOf(back), back, w, t)) t.afflict(back, w)
        }
      }
    } break
    case 'switch': {
      const side = s.who === 'you' ? e.seat : opponents(e, t)[0], { active, all, guarded } = swaps(e, s, t), to = all.find(m => (s.what === 'this up' ? m.card.id === e.by : !q.ids || q.ids.includes(m.card.id)))
      // A Stadium may give the new Active Pokemon a condition its old one had, when a Trainer card did the switching.
      const passes = active && to && side === e.seat && !e.power && !e.attacked && !s.retreat ? inForce('passes on switch', t).flatMap(({ f }) => f.which.filter(w => t.has(active.card, w)).map(w => [w, t.hurts(active.card, w)] as const)) : []
      did(!!active && !!to); if (active && to) { e.moved = active.card.id; t.swap(side, active.card, to.card); if (e.attacked && e.hit?.to === active.card.id) e.hit.to = to.card.id; if (s.retreat) t.note(side, { retreated: active.card.id }); for (const [w, n] of passes) if (!immune(e, to.card, w, t)) t.afflict(to.card, w, n)
      } else if (guarded) t.say(side, `: ${plain(t, guarded)} is not affected`); break
    }
    // Put at the end, so that it comes after all the attack does.
    case 'damage after': e.todo.push({ as, step: { do: 'damage', n: s.n, to: { who: 'this' } }, after: true }); break
    case 'start again': {
      const [me] = targets(e, { who: 'this' }, t); if (!me || !e.hit) break
      const cap = capacity(me, t)
      if (cap > 0 && harm(t, me) + s.counters * 10 < cap) e.todo.unshift({ as, step: { do: 'may', text: 'Start again?', steps: [{ do: 'counters', n: s.counters, on: { who: 'this' }, again: true }, { do: 'flip', coins: 'until tails' }, { do: 'start again', counters: s.counters }] } })
      break
    }
    case 'base': { const n = number(e, s.n, t); e.hit!.n = s.double ? e.hit!.n * 2 : n && e.hit!.early ? n + e.hit!.early : n; break }
    case 'more': { const more = Math.min(s.most ?? Infinity, number(e, s.n, t)); e.hit!.n += more; if (s.early) e.hit!.early = (e.hit!.early ?? 0) + more; break }
    case 'less': e.hit!.n = Math.max(0, e.hit!.n - number(e, s.n, t)); break
    case 'redirect': {
      did(false)
      const from = s.from ? targets(e, s.from, t)[0] : undefined, [to] = targets(e, s.to, t)
      if (!from || !to || !movable(e, s, t)) break
      const by = redirectBy(e, s, t), had = harm(t, to), cap = capacity(to, t)
      e.cut = (e.cut ?? 0) + s.n; e.cutWhy = e.name; e.cutFor = from.id; t.hurt(to, s.n, e.name); did(true)
      // Knocked Out by the moved damage, as an attack knocks out.
      if (e.hit && by && cap && had < cap && harm(t, to) >= cap) { t.struck(e, to, s.n); beatenAbilities(to, by, false, t, had); fell(to, by, had, false, t) }
      break
    }
    case 'reduce': { const n = s.n === undefined ? 0 : number(e, s.n, t); did(n > 0); if (n) { e.cut = (e.cut ?? 0) + n; e.cutWhy = e.name; e.cutFor = s.on ? targets(e, s.on, t)[0]?.id : undefined } break }
    case 'protect': { const active = t.mons(as).find(m => m.slot === 'active')?.card?.id, ids = [e.card, active].filter((x): x is string => !!x); e.protect = [...new Set([...(e.protect ?? []), ...ids])]; did(e.protect.length > 0); break }
    case 'nothing': e.todo = e.todo.filter(q => q.after || q.step.do === 'who'); t.say(as, `: ${e.name} does nothing`); if (e.attacked) t.missed(e); break
    case 'prevent power': {
      e.cancelled = true; if (s.mark) t.use(s.mark)
      if (s.card && s.seat !== undefined) { const c = t.pile(s.seat, 'hand').find(q => q.id === s.card); if (c) { t.say(s.seat, `: plays ${plain(t, c)}`); t.move(s.seat, [s.card], 'discard', true) } }
      t.say(s.seat ?? as, `: ${s.name} prevents all effects of ${e.name}`); break
    }
    case 'ignore': if (e.hit) e.hit.ignore.push(...s.what); else (e.ignores ??= []).push(...s.what); break
    case 'hit': { if (e.hit?.missed) break; const [to] = targets(e, { side: 'opponent', at: 'active' }, t); if (!to) break; if (!q.prepped) { const pre = e.hit && e.hit.n > 0 ? prehit(e, to, t) : []; if (pre.length) { e.todo.unshift(...pre, { ...q, prepped: true }); break } } e.hit!.to = to.id; e.hit!.clean = !harm(t, to); const left = capacity(to, t) - harm(t, to); e.hit!.done = strike(e, to, e.hit!.n, t); e.hit!.over = e.hit!.done - left; if (!e.hit!.n) t.say(as, `: ${e.name} does no damage`); break }
    case 'damage': {
      const recipients = on(s.to), n = number(e, s.n, t)
      if ((e.hit || e.power) && recipients.length === 1 && n > 0 && !q.prepped) { const pre = prehit(e, recipients[0], t); if (pre.length) { e.todo.unshift(...pre, { ...q, prepped: true }); break } }
      if ((e.hit || e.power) && recipients.length > 1 && n > 0 && !q.prepped) { const pre = recipients.map(c => prehit(e, c, t)); if (pre.some(p => p.length)) { if (s.instead) { const hit = e.todo.findIndex(x => x.step.do === 'hit'); if (hit >= 0) e.todo.splice(hit, 1) } const rest: typeof s = { ...s, n }; delete rest.instead; e.todo.unshift(...recipients.flatMap((c, i) => [...pre[i], { ...q, step: rest, ids: [c.id], prepped: true as const }])); break } }
      if (s.instead && recipients.length) {
        const hit = e.todo.findIndex(q => q.step.do === 'hit')
        if (hit >= 0) e.todo.splice(hit, 1)
      }
      for (const c of recipients) { if ('side' in s.to && s.to.pick === 1) e.chosen = c.id; const d = strike(e, c, n, t, s.apply, s.through); if (c.holder !== e.seat) e.dealt = (e.dealt ?? 0) + d } break }
    case 'counters': {
      const n = Math.min(number(e, s.n, t), s.most ?? Infinity); did(n > 0 && targets(e, s.on, t).length > 0); if ('side' in s.on && s.on.spread) { const { spread: _, ...one } = s.on; e.todo.unshift(...Array.from({ length: n }, (): Entry => ({ as, step: { do: 'counters', n: 1, on: { ...one, pick: 1 } } }))); break }
      if (n) for (const c of on(s.on)) {
        if (safe(e, c, t) || blocksCounters(e, c, t)) t.say(c.holder, `: ${plain(t, c)} is not affected`)
        else { const cap = capacity(c, t), had = harm(t, c), fit = s.spill && cap ? Math.min(n, Math.max(0, Math.ceil((cap - had) / 10))) : n; if (s.spill && n > fit) e.todo.unshift({ as, step: { do: 'counters', n: n - fit, on: s.spill } }); t.hurt(c, fit * 10); if (c.holder !== e.seat && cap > 0 && had < cap && harm(t, c) >= cap) (e.ko ??= []).push(c.id) }
      } break
    }
    case 'strip': { const to: StayTo = s.into === 'hand' ? 'hand' : 'discard', o = toStrip(e, t, s.from, s.take[0], to), all = chosen ?? o.ok.map(c => c.id).slice(0, o.least), hosts = new Map(o.ok.map(c => [c.id, t.host(c)])), ids = all.filter(id => !safe(e, hosts.get(id)!, t)); if (ids.length && new Set(ids.map(id => hosts.get(id)!.id)).size === 1) e.that = hosts.get(ids[0])!.id; for (const c of new Set(all.filter(id => !ids.includes(id)).map(id => hosts.get(id)!))) t.say(c.holder, `: ${plain(t, c)} is not affected`); did(ids.length > 0); e.put = ids.length; (e.thrown ??= []).push(...ids); e.gone = (e.gone ?? 0) + ids.length; e.burnt = o.ok.filter(c => ids.includes(c.id) && IS.energy(field(t.print(c), 'stage'), '')).flatMap(c => given(t, c).units); if (e.hit && !s.cost && ids.length) { const byHost = new Map<string, string[]>(); for (const id of ids) { const h = hosts.get(id); if (!h) continue; byHost.set(h.id, [...(byHost.get(h.id) ?? []), id]) } for (const [card, cards] of byHost) { const h = t.all().find(c => c.id === card); if (h && IS.pokemon(field(t.print(h), 'stage'), field(t.print(h), 'hp'))) t.note(e.seat, { rule: 'discarded by attack', card, cards }) } } for (const h of new Set(ids.map(id => hosts.get(id)!))) keep(e, h, ids, t); const ret = !s.into ? ids.filter(id => returnsEnergy(e, t, id)) : []
      for (const owner of new Set(ret.map(id => t.all().find(c => c.id === id)!.owner))) t.move(owner, ret.filter(id => t.all().find(c => c.id === id)!.owner === owner), 'hand')
      const left = ids.filter(id => !ret.includes(id)); for (const id of left) { const card = t.all().find(c => c.id === id); if (!card || !IS.energy(field(t.print(card), 'stage'), '')) continue; const dest = !s.basicInto || !s.into ? s.into ?? 'discard' : fitsCard({ is: 'energy', basic: true }, card, t) ? s.into : 'discard'; if (dest === 'discard') (e.discardedUnits ??= []).push(...given(t, card).units) }
      for (const seat of new Set(left.map(id => hosts.get(id)!.holder))) { const mine = left.filter(id => hosts.get(id)!.holder === seat), dest = (id: string) => !s.basicInto || !s.into ? s.into ?? 'discard' : fits({ is: 'energy', basic: true }, t.print(t.all().find(c => c.id === id)!)) ? s.into : 'discard'; for (const to of new Set(mine.map(dest))) t.move(seat, mine.filter(id => dest(id) === to), to) } break }
    case 'move energy': {
      const tool = moveTool(s), from = targets(e, s.from, t), o = tool ? tools(e, t, s) : toStrip(e, t, s.from, s.take[0], 'move'); if (!from.length || !tool && from.some(c => safe(e, c, t))) { did(false); break }
      const ids = chosen ?? o.ok.map(c => c.id).slice(0, o.least), of = o.ok.find(c => ids.includes(c.id)), not = of && t.host(of).id
      if (!ids.length || !targets(e, s.to, t).length) { did(false); e.put = 0; break }
      did(ids.length > 0); e.put = ids.length
      if (tool) { const kept = ids.filter(id => !ownerDiscard(t, t.all().find(c => c.id === id)!)); for (const id of ids.filter(id => !kept.includes(id))) t.leave(t.all().find(c => c.id === id)!, 'discard'); if (kept.length) e.todo.unshift({ as: s.theirs ? opponents(e, t)[0] : as, step: { do: 'attach', ids: kept, to: s.to, tool: true, ...(not ? { not } : {}) } }); break }
      // Shared out, each of them goes its own way, but not back to where it was.
      if ('side' in s.to && s.to.spread) { const { spread: _, ...one } = s.to; e.todo.unshift(...ids.map((id): Entry => ({ as, more: true, step: { do: 'attach', ids: [id], to: { ...one, pick: 1 }, not: t.host(o.ok.find(c => c.id === id)!).id } }))); break }
      e.todo.unshift({ as: s.theirs ? opponents(e, t)[0] : as, step: { do: 'attach', ids, to: s.to, ...(not ? { not } : {}) } }); break
    }
    case 'move counters': {
      if (fromAll(s)) {
        const [to] = on(s.to), all = to ? hurting(e, s.from, t).filter(c => c.id !== to.id && !safe(e, c, t)) : [], kept = !!to && safe(e, to, t), barred = !!to && !kept && blocksCounters(e, to, t); did(all.length > 0 && !kept)
        if (kept) t.say(to.holder, `: ${plain(t, to)} is not affected`)
        else if (to) {
          if (barred) t.say(to.holder, `: ${plain(t, to)} is not affected`)
          for (const c of all) { const amount = typeof s.n === 'number' ? Math.min(harm(t, c), s.n * 10) : harm(t, c); if (barred) shedCounters(t, c, amount); else t.carry(c, to, amount) }
        }
        break
      }
      const [c] = hurting(e, s.from, t).filter(c => !q.ids || q.ids.includes(c.id)); if (!c || !goals(e, s.to, c.id, t).length || safe(e, c, t)) { did(false); break }
      const has = Math.floor(harm(t, c) / 10), most = typeof s.n === 'number' ? Math.min(has, s.n) : has, fixed = !s.upTo && s.n !== 'any'; did(most > 0); if (most) e.todo.unshift({ as, step: { do: 'drop', from: c.id, most, to: s.to, ...(fixed || most === 1 ? { n: most } : {}) } }); break
    }
    case 'drop': { const from = t.mons(e.seat).concat(...opponents(e, t).map(t.mons)).find(m => m.card.id === s.from)?.card, to = goals(e, s.to, s.from, t).find(c => !q.ids || q.ids.includes(c.id)), amount = (s.n ?? s.most) * 10; did(!!from && !!to); if (from && to) if (safe(e, to, t)) t.say(to.holder, `: ${plain(t, to)} is not affected`); else if (blocksCounters(e, to, t)) { t.say(to.holder, `: ${plain(t, to)} is not affected`); shedCounters(t, from, amount) } else t.carry(from, to, amount); if (from && s.then) { const { n } = s.then, left = n === 'any' ? n : n - (s.n ?? s.most); if (left) e.todo.unshift({ as, step: { ...s.then, n: left } }) } break }
    case 'knock out': { const l = on(s.on); did(l.some(c => !safe(e, c, t))); for (const c of l) if (safe(e, c, t)) t.say(c.holder, `: ${plain(t, c)} is not affected`); else t.beat(c, s.stays ? { stays: true } : s.plain ? { plain: true } : undefined); break }
    case 'become stadium': {
      const c = targets(e, s.on, t)[0] ?? (('who' in s.on && s.on.who === 'this') ? cardById(t, e.by ?? '') : undefined); did(false); if (!c) break
      const owner = t.seats().includes(c.holder) ? c.holder : c.owner
      t.ground(owner, c.id)
      t.keep('converted-stadium', { ...convertedStadium(t), [c.id]: owner })
      if (t.mons(owner).some(m => m.card.id === c.id) || !t.all().some(q => q.id === c.id)) { unconvertStadium(t, c.id); break }
      did(true)
      break
    }
    case 'copy': case 'forbid': pickMove(e, s, 0, t); break
    case 'mimic': mimics(e, s, 0, t); break
    case 'mirror': {
      const [me] = targets(e, { who: 'this' }, t), foeSeat = opponents(e, t)[0]; if (!me || foeSeat === undefined) { did(false); break }
      const notes = lastNotes(t, foeSeat), ids = lineage(t, me), hits = notes.filter((n): n is Hit => n.kind === 'hit' && ids.includes(n.id)), n = hits.reduce((a, h) => a + Math.max(0, h.n), 0)
      const which = [...new Set(notes.filter((q): q is StruckCondition => q.kind === 'condition' && ids.includes(q.id)).flatMap(q => q.which))]
      if (n > 0) e.hit!.n = n
      if (which.length) e.todo.splice(1, 0, ...entries(as, [{ do: 'condition', which, on: { who: 'defending' } }]))
      did(n > 0 || which.length > 0); break
    }
    case 'swap counters': {
      const [[a], [b]] = [targets(e, s.a, t), targets(e, s.b, t)], stays = [a, b].filter(c => c && safe(e, c, t)); did(!!a && !!b && !stays.length); if (!a || !b) break; if (stays.length) { for (const c of stays) t.say(c.holder, `: ${plain(t, c)} is not affected`); break }
      if (rules(harm(t, a) > harm(t, b) ? a : b, t, 'no moving counters').length) { did(false); break }
      const n = harm(t, a) - harm(t, b); if (n) t.carry(n > 0 ? a : b, n > 0 ? b : a, Math.abs(n)); break
    }
    case 'strew counters': {
      const all = hurting(e, s.from, t).filter(c => goals(e, s.to, c.id, t).length), c = q.ids ? all.find(k => q.ids!.includes(k.id)) : all[0]; if (!c) break
      if (safe(e, c, t)) { t.say(c.holder, `: ${plain(t, c)} is not affected`); break }
      const most = Math.min(Math.floor(harm(t, c) / 10), s.n === 'any' ? Infinity : s.n), then = 'side' in s.from && s.from.pick === 1 ? { ...s, from: { who: 'one' as const, id: c.id } } : s
      if (most) e.todo.unshift({ as, step: { do: 'drop', from: c.id, most, to: s.to, then, ...(most === 1 ? { n: 1 } : {}) } }); break
    }
    case 'opponent chooses': e.todo.unshift(...entries(opponents(e, t)[0], s.steps)); break
    case 'cure only': for (const c of on(s.on)) for (const w of s.which) if (t.has(c, w)) t.cure(c, w); break
    case 'evolve': { const [c] = growing(e, q, s, t), id = (chosen ?? grows(e, q, s, t).ok.slice(0, s.from === 'deck' ? 0 : 1).map(k => k.id))[0]; did(!!c && !!id); if (c && id) { t.evolve(as, id, c.id); e.evolved = id; e.that = id; if (e.by === c.id) e.by = id } else t.say(as, 'takes no card'); break }
    case 'cover': { const [c] = targets(e, s.on, t), ok = coverable(e, s, t), id = (chosen ?? ok.slice(0, 1).map(k => k.id))[0]; did(!!c && !!id); if (c && id) { t.cover?.(as, id, c.id); e.that = c.id } else t.say(as, 'takes no card'); break }
    case 'exchange': { const [c] = targets(e, { who: 'this' }, t), [id] = cards(s.take[0], { zone: s.from ?? 'deck', who: 'you' }), card = id && c ? [...t.pile(as, s.from ?? 'deck')].find(q => q.id === id) : undefined; did(!!c && !!id && !!card && mayEnter(t, c!.holder, card!)); if (c && id && card && mayEnter(t, c.holder, card)) t.exchange(c, id); else t.say(as, 'takes no card'); break }
    case 'pick up': {
      if (Array.isArray(s.take)) { const to = stayPlace(s.to) ?? 'discard', o = toStrip(e, t, s.from!, s.take[0], to), [from] = targets(e, s.from!, t), ids = (from && safe(e, from, t) ? [] : chosen ?? o.ok.map(c => c.id).slice(0, o.least)).filter(id => o.ok.some(c => c.id === id)); did(ids.length > 0); e.put = ids.length; if (ids.length) { t.move(from.holder, ids, s.to.zone === 'hand' ? 'hand' : s.to.zone === 'deck' || s.to.zone === 'top' ? 'deck' : s.to.zone === 'bottom' ? 'bottom' : 'discard'); if (s.to.zone === 'deck') t.shuffle(from.holder) } break }
      const all = on(s.take), dest = stayPlace(s.to.zone), some = 'side' in s.take ? s.take.pick === 'all' || s.take.pick === 'any' ? all : typeof s.take.pick === 'number' ? all.slice(0, s.take.pick) : all.slice(0, 1) : all.slice(0, 1), gone = some.filter(c => !safe(e, c, t) && !(dest && staysCard(e, c, dest, t))); did(gone.length > 0)
      const zone = s.to.zone === 'top' ? 'deck' : s.to.zone === 'hand' || s.to.zone === 'deck' || s.to.zone === 'bottom' ? s.to.zone : 'discard'
      if (s.with) for (const c of gone) { const kept = t.attached(c).filter(q => !q.under && s.with!.some(k => fitsCard(k, q, t))).map(q => q.id); if (kept.length) t.move(c.holder, kept, zone) }      for (const c of some) if (gone.includes(c) && (!isDown(t, c) || revealDown(c, t))) {
        if (s.to.zone === 'bottom' && s.mixed && !s.alone) t.move(c.holder, mixed([c.id, ...t.attached(c).map(q => q.id)]), 'bottom')
        else t.leave(c, s.to.zone === 'top' ? 'deck' : s.to.zone as 'bottom' | 'hand' | 'discard', s.alone, undefined, playsActive(e.todo))
      } else t.say(c.holder, `: ${plain(t, c)} is not affected`)
      if (gone.length && s.to.zone === 'deck') t.shuffle(gone[0].holder); break
    }
    case 'spend attack': for (const c of targets(e, { who: 'this' }, t)) t.mean(as, spentOn(c, e.name)); break
    case 'no more gx': for (const o of opponents(e, t)) t.mean(o, 'gx'); t.say(as, `: no GX attacks for the opponent for the rest of the game`); break
    case 'face up': {
      const seats = [...new Set(s.who === 'both' ? [as, ...opponents(e, t)] : s.who === 'opponent' ? opponents(e, t) : [as])]
      let n = 0; for (const seat of seats) n += t.faceUp(seat); did(n > 0); break
    }
    case 'flip over': {
      const c = s.on ? targets(e, s.on, t)[0] : t.faceDown().find(q => q.id === e.by)
      did(!!c && isDown(t, c))
      if (c && isDown(t, c)) revealDown(c, t)
      break
    }
    case 'lasting': {
      const { effect: f } = s, after = s.until === 'it leaves' || s.until === 'the end' ? null : s.until === 'end of turn' ? 0 : s.until === 'your next turn' ? 2 : 1, fuel = t.all().find(c => c.id === e.fed), effect = 'n' in f && typeof f.n === 'object' && !(f.rule === 'deals more' && f.unspent) ? { ...f, n: number(e, f.n, t) } : f.rule === 'types' && f.same ? { ...f, types: (fuel ? given(t, fuel).units : []).filter(u => TYPES[u]).slice(0, 1) } : 'itself' in f ? { rule: f.rule, on: f.on, attack: e.name } : { ...f }
      if (effect.rule === 'prizes face up') {
        const seats = effect.who === 'both' ? t.seats() : effect.who === 'opponent' ? opponents(e, t) : [e.seat], turned = seats.flatMap(seat => t.turnUp(seat, PRIZES))
        t.stand(e.seat, s.until === 'the end' ? null : after, effect, e.name, e.by)
        if (turned.length) t.say(as, `: turns ${turned.map(c => plain(t, c)).join(', ')} face up for the rest of the game`)
        break
      }
      if (effect.rule === 'strip later' || effect.rule === 'bench later') Object.assign(effect, { seat: e.seat, card: targets(e, effect.on, t)[0]?.id })
      if (effect.rule === 'types' && !effect.types.length) break
      const [tied] = s.bond ? targets(e, { who: s.bond }, t) : []; if (s.bond && !tied) break
      // It counts for as long as this mark is there.
      if (tied) { const tie = `${tied.id} ${randomInt(2 ** 40)}`; if (!(s.single && 'on' in f && targets(e, f.on, t).some(c => (t.marks(c) as (Kept & { single?: true })[]).some(q => q.single && q.rule === f.rule && bound(q, t))))) t.mark(tied, null, { tie }); else break; Object.assign(effect, { bond: tie, ...(s.single ? { single: true } : {}) }) }
      if (wide(f)) { const spares = t.mons(opponents(e, t)[0]).filter(m => safe(e, m.card, t)).map(m => m.card.id); if (spares.length) Object.assign(effect, { spares }) }
      if (e.hit) Object.assign(effect, { hit: true })
      if (!('on' in effect) && effectSeats(effect, e.seat, t).some(seat => keptOff(e, seat, false, t))) { did(false); break }
      if (stands(f)) { t.stand(e.seat, s.until === 'the end' || s.bond ? after : after ?? 0, effect, e.name, e.by); if (f.rule !== 'prizes' && f.rule !== 'lost') t.say(as, `: what ${e.name} says counts ${s.until === 'the end' ? 'for the rest of the game' : after ? 'in the next turn' : 'this turn'}`); break }
      if (!('on' in f)) break
      for (const c of on(f.on)) {
      if (safe(e, c, t)) { t.say(c.holder, `: ${downName(t, c)} is not affected`); continue }
      // Two turns on it is the turn of the same player again.
      t.mark(c, after, { ...effect, on: { who: 'this' } }, s.follows === 'bench' ? 'bench' : 'marker' in effect && effect.marker ? 'evolves' : s.follows); t.say(c.holder, `: ${downName(t, c)} ${SAYS(effect as Lasting)} ${s.until === 'it leaves' ? (s.follows === 'bench' ? 'until it evolves or leaves play' : 'until it leaves its place') : s.until === 'end of turn' ? 'this turn' : s.until === 'your next turn' ? 'in the next turn of whoever attacked' : 'in the next turn'}`)
      } break
    }
    case 'clear effects': {
      const seatOf = (id: string) => t.all().find(c => c.id === id)?.holder; let any = false; const only = s.on ? new Set(targets(e, s.on, t).map(c => c.id)) : undefined
      t.recast((effect, at) => {
        const f = effect as Kept & { who?: Who }; if (!f.hit || only && (!at.card || !only.has(at.card))) return effect
        const over = () => { any = true; return null }; if (s.who === 'both') return over()
        if (at.card !== undefined) return seatOf(at.card) === as ? over() : effect
        // What counts for both players still counts for the other one.
        const me = at.seat === as ? 'you' : 'opponent', other = me === 'you' ? 'opponent' : 'you', on = 'on' in f && 'side' in f.on ? f.on : undefined, side = f.who ?? on?.side
        if (side === me) return over(); if (side !== 'both') return effect
        any = true; return f.who ? { ...f, who: other } : { ...f, on: { ...on, side: other } }
      })
      did(any); t.say(as, `: effects of attacks on ${s.who === 'both' ? 'both players' : 'them'} and their Pokémon are over`); break
    }
    case 'swap energy': {
      const o = toStrip(e, t, s.on, { n: 1, of: [s.of] }, s.with), c = o.ok.find(q => !chosen || q.id === chosen[0]); did(!!c); if (!c) break
      const type = s.unlike && given(t, c).units[0]; e.that = t.host(c).id
      e.todo.unshift({ as, step: { do: 'take', take: [{ n: 1, of: [{ ...s.for, ...(type ? { unlike: type } : {}) }] }], from: { zone: s.with, who: 'you' }, to: { who: 'that' } } }, { as, step: { do: 'swap out', id: c.id, to: s.with } }); break
    }
    case 'swap out': if (e.did) t.move(as, [s.id], s.to); break
    case 'step down': {
      const l = t.mons(as), c = l.find(m => m.slot === 'active')?.card, next = l.filter(m => m.slot !== 'active').map(m => m.card.id); did(!!c); if (!c) break
      if (safe(e, c, t) || staysCard(e, c, s.to, t)) { did(false); t.say(as, `: ${plain(t, c)} is not affected`); break }
      t.leave(c, s.to, false, chosen?.[0] ?? next[0]); if (s.to === 'deck') t.shuffle(as); break
    }
    case 'as basic': {
      const l = (e.justBenched ?? []).flatMap(id => t.all().find(c => c.id === id) ?? t.faceDown().find(c => c.id === id) ?? []); did(l.length > 0)
      for (const c of l) t.mark(c, null, { rule: 'counts as basic', on: { who: 'this' } }); break
    }
    case 'combine': {
      const [first, ...more] = parts(e, s, t); did(!!first); if (!first) break
      if (s.from === 'discard') { t.mean(e.seat, `combine ${plain(t, first)}`); t.bench(as, [more[0].id]); let on = more[0].id; for (const c of [...more.slice(1), first]) { t.evolve(as, c.id, on); on = c.id } e.by = on } else { t.evolve(as, more[0].id, first.id); e.by = more[0].id } break
    }
    case 'fall to hand': { const [c] = targets(e, { who: 'this' }, t); if (!c) break; if (staysCard(e, c, 'hand', t)) { t.say(c.holder, `: ${plain(t, c)} is not affected`); break } const seat = c.holder, ids = [c.id, ...t.attached(c).filter(q => q.under).map(q => q.id)]; t.beat(c); t.move(seat, ids, 'hand'); break }
    case 'rescue': {
      const [c] = targets(e, s.on, t); did(false); if (!c) break
      const seat = t.seats().includes(c.holder) ? c.holder : c.owner, ids = [c.id, ...t.attached(c).map(q => q.id)]
      t.beat(c)
      const gone = t.pile(seat, 'discard').filter(q => ids.includes(q.id)); if (!gone.length) break
      t.move(seat, gone.map(q => q.id), 'hand'); did(true); break
    }
    case 'sweep': {
      did(false)
      const cards = t.all().filter(c => !c.under && s.of.some(k => fitsCard(k, c, t))), bySeat = new Map<number, GameCard[]>()
      for (const c of cards) { const seat = t.seats().includes(c.holder) ? c.holder : c.owner; bySeat.set(seat, [...(bySeat.get(seat) ?? []), c]) }
      for (const [seat, list] of bySeat) { t.move(seat, list.map(c => c.id), 'deck'); t.shuffle(seat); did(true) }
      break
    }
    case 'give back': { const c = t.pile(e.seat, 'discard').find(q => q.id === s.id), to = s.on && t.mons(e.seat).find(m => m.card.id === s.on); if (c && s.on === undefined) t.move(e.seat, [c.id], 'hand'); else if (c && to) t.attach(e.seat, [c.id], s.on!); break }
    case 'as many as': { const n = number(e, s.n, t, as); if (!n) did(false); else e.todo.unshift(...entries(as, filled(s.steps, n))); break }
    case 'point out': e.looked = cards(s.take[0], { zone: 'discard', who: 'you' }); did(e.looked.length > 0); t.say(as, `chooses ${chosenOnes(e, as, t)} from their discard pile`); break
    case 'show cards': { const ids = cards(s.take[0], { zone: 'hand', who: 'you' }); did(ids.length > 0); (e.displayed ??= []).push(...ids); if (ids.length) t.expose(as, 'hand', ids); break }
    case 'shuffle shown': { if (keptOff(e, as, true, t)) { did(false); break } const ids = t.pile(as, 'hand').filter(c => e.displayed?.includes(c.id)).map(c => c.id); if (ids.length) { t.move(as, ids, 'deck'); t.shuffle(as) } break }
    case 'trim hand': { if (keptOff(e, theirs, true, t)) { did(false); break } const n = t.pile(theirs, 'hand').length - s.to; if (n <= 0) { did(false); break } e.todo.unshift({ as, step: { do: 'discard', take: [{ n, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'opponent' }, ...(s.random ? { random: true } : {}), ...(s.seen ? { seen: true } : {}), ...(s.into ? { into: s.into } : {}) } }); break }
    case 'bench milled': { const ids = thrownOut(e, s.of, t).filter(c => mayEnter(t, as, c) && chosen?.includes(c.id)).map(c => c.id).slice(0, t.room(as)); did(ids.length > 0); if (ids.length) t.bench(as, ids); break }
    case 'attach milled': { const ids = thrownOut(e, s.of, t).map(c => c.id), [to] = on(s.to); did(!!to && ids.length > 0); if (to && ids.length) { t.attach(to.holder, ids, to.id); e.that = to.id } break }
    case 'lose': {
      const handOwner = s.from.zone === 'hand' ? (s.from.who === 'opponent' ? opponents(e, t)[0] : as) : undefined
      if (handOwner !== undefined && keptOff(e, handOwner, true, t)) { did(false); break }
      const o = outside(e, s, t); let ids = chosen ?? o.ok.slice(0, o.least).map(c => c.id); if (s.random) ids = mixed(o.ok).slice(0, o.least).map(c => c.id)
      ids = ids.filter(id => (c => !c || !staysCard(e, c, 'lost', t))(cardOf(t, id)))
      const { n, upTo } = s.take[0]; did(ids.length > 0 && (typeof n !== 'number' || !!upTo || ids.length === n)); e.gone = (e.gone ?? 0) + ids.length; if (ids.length) t.move(s.from.who === 'opponent' ? opponents(e, t)[0] : as, ids, 'lost'); break
    }
    case 'lose top': { const ids = t.pile(theirs, 'deck').slice(-s.n).map(c => c.id).reverse().filter(id => { const c = cardOf(t, id); return !c || !staysCard(e, c, 'lost', t) }); did(ids.length > 0); e.gone = (e.gone ?? 0) + ids.length; if (ids.length) t.move(theirs, ids, 'lost'); break }
    case 'recall discarded': {
      const note = attackDiscards(t, e.seat).find(d => targets(e, s.on, t).some(q => q.id === d.card) && d.cards.some(id => t.pile(e.seat, 'discard').some(q => q.id === id)))
      const host = note && targets(e, s.on, t).find(q => q.id === note.card); did(!!host)
      if (host) { e.that = host.id; e.looked = t.pile(e.seat, 'discard').filter(c => note!.cards.includes(c.id) && s.of.some(k => fitsCard(k, c, t))).map(c => c.id) } else e.looked = []
      break
    }
    case 'take prize': { const seats = s.who === 'both' ? [as, ...opponents(e, t)] : [s.who === 'opponent' ? opponents(e, t)[0] : as]; let any = false; for (const seat of seats) { if (seat === undefined) continue; const n = Math.min(s.n, t.prizes(seat).left); if (n > 0) { t.prize(seat, s.n); t.note(seat, { kind: 'took', n } satisfies Took); any = true } } did(any); break }
    case 'look at prize': {
      const l = t.lying(theirs, PRIZES), n = l.length; did(n > 0)
      e.looked = (s.n === 'all' ? l : s.at !== undefined ? l.slice(s.at, s.at + 1) : l.slice(0, 1)).map(c => c.id)
      if (n) t.say(as, `looks at ${s.n === 1 ? 'one' : 'all'} of ${theirs === as ? 'their' : 'the other'} Prize cards`); break
    }
    case 'add prize': {
      const seat = s.from.who === 'opponent' ? opponents(e, t)[0] : as
      if (s.from.zone === 'deck') { const got = t.topToPrizes(seat, number(e, s.n ?? 1, t)); did(got > 0); e.put = got; break }
      const p = s.take?.[0]; if (!p) { did(false); break }
      const o = options(e, q, p, s.from, t, Infinity, seat), ids = chosen ?? o.ok.slice(0, o.least).map(c => c.id), got = ids.length ? t.addPrizes(seat, ids, s.up) : 0
      did(got > 0); e.put = got; break
    }
    case 'discard prize': {
      const card = t.lying(as, PRIZES)[s.at ?? 0]
      did(!!card); if (!card) break
      t.move(as, [card.id], 'discard')
      if (s.attach && s.to && fitsCard(s.attach, card, t) && t.pile(as, 'discard').some(c => c.id === card.id)) e.todo.unshift({ as, step: { do: 'attach', ids: [card.id], to: s.to } })
      break
    }
    case 'take prizes': {
      const seat = s.who === 'opponent' ? opponents(e, t)[0] : as, l = t.lying(seat, PRIZES), left = t.prizes(seat).left
      if (s.of) {
        const ok = l.map((card, i) => ({ card, i })).filter(({ card }) => !card.up && s.of!.some(k => fitsCard(k, card, t)))
        const at = chosen?.[0] ? ok.find(({ card }) => card.id === chosen[0])?.i ?? -1 : ok.length === 1 ? ok[0].i : -1
        if (at < 0) { did(false); break }
        const card = l[at]; if (s.reveal) t.say(as, `: reveals ${plain(t, card)} from their Prize cards`)
        const got = s.replace ? (t.swapPrize(seat, at, e.card, false) ? 1 : 0) : t.prizesToHand(seat, 1, at)
        did(got > 0); if (got > 0) t.note(seat, { kind: 'took', n: got } satisfies Took); e.put = got; break
      }
      if (s.pick) { const at = s.at ?? l.findIndex(c => !c.up), got = at >= 0 && l[at] && !l[at].up ? t.prizesToHand(seat, 1, at) : 0; did(got > 0); if (got > 0) t.note(seat, { kind: 'took', n: got } satisfies Took); e.put = got; break }
      const n = s.n === 'all' ? left : s.upTo ? Math.min(s.chosen ?? 0, left) : Math.min(typeof s.n === 'number' ? s.n : 0, left)
      const got = n > 0 ? t.prizesToHand(seat, n) : 0; did(got > 0); if (got > 0) t.note(seat, { kind: 'took', n: got } satisfies Took); e.put = got; break
    }
    case 'glance': {
      if (s.id) { e.picked = s.id; did(true); break }
      if (keptOff(e, opponents(e, t)[0], true, t)) { did(false); break }
      delete e.picked; const hand = t.pile(opponents(e, t)[0], 'hand'); did(hand.length > 0); if (!hand.length) break
      t.say(as, "looks at a random card of the other hand"); e.todo.unshift({ as, step: { ...s, id: hand[randomInt(hand.length)].id } }); break
    }
    case 'place picked': {
      const seat = t.seats().find(p => t.pile(p, 'hand').some(c => c.id === e.picked)), id = e.picked; if (seat === undefined || !id) { did(false); break }
      if (s.to !== 'discard') { e.todo.unshift({ as, step: { do: 'attach', ids: [id], to: s.to } }); break }
      const stays = staysCard(e, cardOf(t, id)!, 'discard', t); did(!stays); if (!stays) t.move(seat, [id], 'discard'); break
    }
    case 'sort top': {
      const foe = opponents(e, t)[0], c = t.pile(foe, 'deck').at(-1); if (!c) { did(false); break }
      if (s.id !== c.id) { t.say(as, 'looks at the top card of the deck of the opponent'); e.todo.unshift({ as, step: { ...s, id: c.id } }); break }
      if (s.to) { did(!!chosen?.includes(c.id)); if (chosen?.includes(c.id)) t.move(foe, [c.id], s.to); break }
      t.move(foe, [c.id], s.of.some(k => fitsCard(k, c, t)) ? 'discard' : 'hand'); did(true); break
    }
    case 'they pick': { if (keptOff(e, as, true, t)) { did(false); break } const hand = t.pile(as, 'hand'), ids = hand.length === 1 ? [hand[0].id] : (q.ids ?? chosen ?? []).filter(id => hand.some(c => c.id === id)); did(ids.length > 0); if (ids.length) { t.move(as, ids, 'deck'); t.shuffle(as) } break }
    case 'cross energy': {
      const l = crossed(e, s, t), c = l.find(k => !chosen || k.id === chosen[0]); if (!c) { did(false); break }
      if (!s.first) { e.todo.unshift({ as, step: { ...s, first: c.id } }); break }
      const a = t.all().find(k => k.id === s.first); did(!!a?.on); if (!a) break
      const from = t.host(a), to = t.host(c); t.attach(from.holder, [a.id], to.id); t.attach(to.holder, [c.id], from.id); break
    }
    case 'show hand card': {
      const seat = s.who === 'you' ? as : opponents(e, t)[0], hand = t.pile(seat, 'hand'); if (keptOff(e, seat, true, t)) { did(false); break } if (!hand.length) { delete e.picked; did(false); break }
      const c = hand[randomInt(hand.length)]; e.picked = c.id; t.expose(seat, 'hand', [c.id]); did(true)
      if (s.discardIf && fitsCard(s.discardIf, c, t) && !staysCard(e, c, 'discard', t)) t.move(seat, [c.id], 'discard')
      break
    }
    case 'swap prize': {
      const seat = s.who === 'you' ? as : opponents(e, t)[0], l = t.lying(seat, PRIZES), id = s.looked ? e.looked?.at(-1) : e.turned?.at(-1), at = id ? l.findIndex(c => c.id === id) : -1
      const hand = s.hand ? t.pile(as, 'hand') : [], pick = s.hand ? q.ids?.[0] ?? (hand.length === 1 ? hand[0].id : undefined) : e.picked
      const got = at >= 0 && pick ? t.swapPrize(seat, at, pick, s.up) : false; did(got); break
    }
    case 'hide coin': {
      if (s.guess === undefined || s.heads === undefined) { e.guessed = false; did(false); break }
      e.guessed = (s.guess === 0) === s.heads; did(true)
      const foe = opponents(e, t)[0]; if (foe !== undefined) t.say(foe, `: guesses ${s.guess === 0 ? 'heads' : 'tails'}`)
      break
    }
    case 'guess hand': {
      if (keptOff(e, as, true, t)) { e.guessed = false; did(false); break }
      const card = guessPool(as, s, t).find(c => c.id === q.ids?.[0])
      if (!card || s.guess === undefined) { e.guessed = false; did(false); break }
      const p = t.print(card), label = guessLabels(s)[s.guess]
      e.guessed = s.what === 'hp' ? field(p, 'hp') === label : s.what === 'type' ? field(p, 'type').split('/').includes(label) : s.what === 'named' ? (s.guess! < (s.named?.length ?? 0) ? fits({ is: 'pokemon', titled: s.named![s.guess!] }, p) : !(s.named ?? []).some(n => fits({ is: 'pokemon', titled: n }, p))) : fits({ is: (['pokemon', 'trainer', 'energy'] as const)[s.guess] }, p)
      t.say(opponents(e, t)[0], `: guesses ${label}`)
      t.expose(as, 'hand', [card.id]); did(true); break
    }
    case 'guess prize': {
      const seat = s.who === 'you' ? as : opponents(e, t)[0], l = t.lying(seat, PRIZES), at = s.at ?? l.findIndex(c => !c.up), card = at >= 0 ? l[at] : undefined
      if (!card || card.up || s.guess === undefined) { did(false); e.guessed = false; break }
      const turned = t.turnUp(seat, PRIZES, [card.id]); e.turned = turned.map(c => c.id); e.guessed = turned.length > 0 && !!s.of[s.guess] && fitsCard(s.of[s.guess], card, t); did(turned.length > 0)
      t.say(as, `: guesses ${s.of[s.guess]?.is === 'energy' ? 'Energy card' : s.of[s.guess]?.is === 'trainer' ? 'Trainer card' : 'Pokemon card'} and turns ${plain(t, card)} face up`); break
    }
    case 'return prizes': {
      const seat = s.who === 'opponent' ? opponents(e, t)[0] : as, got = t.prizesToDeck(seat, s.to ?? 'deck'); did(got > 0); e.put = got; break
    }
    case 'shuffle prizes': { const seat = s.who === 'opponent' ? opponents(e, t)[0] : as; t.shufflePrizes(seat); break }
    case 'turn prize': {
      const seats = s.who === 'both' ? [as, ...opponents(e, t)] : [prizeSeat(s.who, as, e, t)]
      const l = seats.flatMap(seat => t.lying(seat, PRIZES).map(card => ({ card, seat }))), down = l.filter(({ card }) => !card.up), limit = typeof s.n === 'number' ? s.n : Infinity
      const at = s.n === 'all' ? down.map(({ card }) => card.id) : s.at?.length ? s.at.flatMap(i => l[i] && !l[i].card.up ? [l[i].card.id] : []) : s.done || s.n === 'any' || s.upTo ? [] : down.slice(0, limit).map(({ card }) => card.id)
      const turned = seats.flatMap(seat => t.turnUp(seat, PRIZES, at))
      e.turned = turned.map(c => c.id); did(turned.length > 0)
      if (turned.length) t.say(as, `: turns ${turned.map(c => plain(t, c)).join(', ')} face up`)
      break
    }
    case 'win': t.win(s.who === 'opponent' ? opponents(e, t)[0] ?? as : as); break
    case 'copy from pile': {
      if (s.top === undefined) { reuse(e, lentBy(e, s, t)[0], t); break }
      const seat = s.from.who === 'opponent' ? opponents(e, t)[0] : as, l = t.pile(seat, 'deck').slice(-s.top).reverse(); reveals(seat, l, t)
      if (attacksOn(e, l, s.of, t).length) e.todo.unshift({ as, step: { do: 'copied', ids: l.map(c => c.id), of: s.of, from: s.from } }); else t.shuffle(seat)
      break
    }
    case 'copied': t.shuffle(s.from.who === 'opponent' ? opponents(e, t)[0] : as); break
    case 'copy from hand': {
      const target = s.who === 'opponent' ? opponents(e, t)[0] : as, card = q.ids ? t.pile(target, 'hand').find(c => c.id === q.ids![0]) : undefined
      if (!card) { did(false); break }
      if (s.drop) t.move(target, [card.id], 'discard')
      const attacks = lendsAttacks(t.print(card)) ? textOf(t.print(card)).attacks.filter(k => (!s.nonGX || !isGx(k)) && canCopyAttack(e, k, t)) : []
      did(attacks.length > 0)
      if (attacks.length === 1) reuse(e, { c: card, a: attacks[0] }, t, { paid: !!s.paid, quiet: true })
      break
    }
    case 'use effect': {
      const ok = there(e, s.from, [s.of], t, !!s.milled), c = chosen ? ok.find(k => k.id === chosen[0]) : ok[0]; did(!!c); if (!c) { t.say(as, `: there is no card whose effect ${e.name} can use`); break }
      const p = t.print(c), name = plain(t, c), play = playable(textOf(p).lines); if (s.drop) t.move(c.holder, [c.id], 'discard'); t.say(as, `: ${e.name} uses the effect of ${name}`)
      Object.assign(e, { name, text: field(p, 'text').split(' | ')[0], heads: 0, coins: 0, gone: 0 }); delete e.milled; delete e.thrown; delete e.discardedUnits; if (!play) { e.todo.unshift({ as, step: { do: 'by hand' } }); break }
      const now = begin({ seat: as, id: e.card, name, text: e.text, fromHand: false }, play, e.step, t); if (typeof now === 'string') t.say(as, `: ${name} does nothing: ${now}`); else e.todo.unshift(...now.todo); break
    }
    case 'by hand': t.say(as, `: do what ${e.name} says by hand, then go on with the next phase`); delete e.ends; break
    case 'calls': calls(e, t); break
    case 'cancel play': {
      const c = t.all().find(q => q.id === e.card) ?? cardOf(t, e.card); e.cancelled = true
      if (c) { const owner = c.holder, top = s.to === 'top'; t.say(owner, `: ${plain(t, c)} ${top ? 'goes on top of their deck' : 'is discarded'}`)
        for (const id of [c.id, ...e.also ?? []]) { const x = t.all().find(q => q.id === id) ?? cardOf(t, id); if (x) t.move(x.holder, [id], top ? 'deck' : 'discard') } }
      e.todo = []; break
    }
    case 'lend': {
      const c = t.all().find(q => q.id === e.card) ?? cardOf(t, e.card); if (!c) break
      const cp = t.print(c), play = playable(textOf(cp).lines); if (!play) break
      const owner = c.holder, now = begin({ seat: s.seat, id: c.id, name: plain(t, c), text: field(cp, 'text').split(' | ')[0], fromHand: false, lent: true }, play, e.step, t)
      if (typeof now === 'string') { t.say(s.seat, `: ${plain(t, c)} does nothing: ${now}`); break }
      if (lendsSupporter(cp)) { if (t.used(supporterLent(s.seat))) { t.say(s.seat, `: ${plain(t, c)} can't be used, as a Supporter was already used that way this turn`); break } t.use(supporterLent(s.seat)) }
      t.say(s.seat, `: uses ${plain(t, c)} instead`)
      e.todo.unshift(
        { as: s.seat, step: { do: 'source', card: c.id, seat: s.seat, name: plain(t, c), lent: true } },
        ...now.todo,
        { as: owner, step: { do: 'source', card: c.id, seat: owner, name: e.name } },
      )
      break
    }
    default: throw new Error(`"${e.name}" has a step that nobody can carry out: ${s.do}`)
  }
}
/** Cards that come back if an attack of their own Pokémon discards them: remembers them for the end of it. */
function keep(e: Effect, from: GameCard, ids: string[], t: PlayTable) {
  if (e.hit && from.id === e.by) for (const c of t.attached(from)) if (ids.includes(c.id)) for (const l of text(t, c).lines) if (l.kind === 'saved' && fitsNow(l.of, from, t)) e.todo.push({ as: e.seat, step: { do: 'give back', id: c.id, ...(l.to === 'again' ? { on: from.id } : {}) } })
}
/** Which part of one Pokémon a card is, by the number behind its set. Reprints go on counting. */
const part = (name: string, n: number) => { const k = /-(\d+)\)$/.exec(name); return k ? (Number(k[1]) - 1) % n : null }
/** The other half of the same Pokémon. */
const other = (a: string, b: string) => { const [x, y] = [a, b].map(q => part(q, 2)), base = (q: string) => q.replace(/-\d+\)$/, ''); return base(a) === base(b) && x !== null && y !== null && x !== y }
/** All the parts that are needed, beginning with the card itself, or none. */
function parts(e: Effect, s: Step & { do: 'combine' }, t: PlayTable): GameCard[] {
  const me = t.all().concat(t.pile(e.seat, 'discard')).find(c => c.id === (s.from === 'hand' ? e.by : e.card === e.by || !e.by ? e.card : e.by)); if (!me) return []
  if (s.from === 'hand') { const half = [...t.pile(e.seat, 'hand'), ...t.mons(e.seat).map(m => m.card)].find(c => c.id !== me.id && !t.attached(c).some(q => q.under) && other(t.print(c).name, t.print(me).name)); return half && !t.attached(me).some(q => q.under) && mayEnter(t, e.seat, me, true) && mayEnter(t, e.seat, half, true) ? [me, half] : [] }
  const name = plain(t, me), got = new Map<number, GameCard>(); if (t.done(e.seat, `combine ${name}`) || !t.room(e.seat)) return []
  for (const c of [me, ...t.pile(e.seat, 'discard').filter(q => plain(t, q) === name)]) { const n = part(t.print(c).name, s.n); if (n !== null && !got.has(n)) got.set(n, c) }
  const all = got.size === s.n ? [...got.values()] : []; return all.length && all.every(c => mayEnter(t, e.seat, c, true)) ? all : []
}
/** Several cards that are one Pokémon have no earlier stage. */
const whole = (t: PlayTable, c: GameCard) => /^(Legend|V-UNION)/.test(field(t.print(c), 'stage'))
/** Puts in how many cards there can be, once that is counted. */
const filled = (v: any, n: number): any => (Array.isArray(v) ? v.map(q => filled(q, n)) : v && typeof v === 'object' ? (v.n === 0 && v.upTo && v.of ? { ...v, n } : Object.fromEntries(Object.entries(v).map(([k, q]) => [k, filled(q, n)]))) : v)
const mixed = <T>(l: T[]) => { const from = [...l], out: T[] = []; while (from.length) out.push(...from.splice(randomInt(from.length), 1)); return out }
/** When it is stopped half way: whoever has looked through their deck still has to shuffle it. */
export const shuffles = (e: Effect) => [...new Set(e.todo.filter(q => mentions(q.step, 'shuffle')).map(q => q.as))]

/** Whether its damage stays as it is, by what a card says. */
const fixed = (c: GameCard, t: PlayTable) => lasting(blankOf(c), c, t, ['no healing']).length > 0

// ---- Attacks.
const SAYS = (e: Lasting): string => { switch (e.rule) {
  case 'marker': return `has a ${e.marker} marker`
  case 'prizes face up': return 'plays with their Prize cards face up'
  case 'doubled': return `does twice the damage with ${e.attack}`
  case 'no healing': return "can't be healed"; case 'energy is': return `has only ${e.types.map(q => TYPES[q]).join(' and ')} Energy`; case 'prevent on heads': return e.what === 'all' ? 'may avoid attacks on heads' : 'may take no damage from attacks'; case 'treat as tails': return 'turns coin flips to tails'; case 'no retreat': return "can't retreat"; case 'no attack': return e.attack ? (e.only ? `can use only ${e.attack}` : `can't use ${e.attack}`) : "can't attack"; case 'no switch': return "can't be switched"; case 'no weakness': return 'has no Weakness'; case 'no conditions': return 'gets no Special Conditions'; case 'attacks need heads': return 'needs heads to attack'
  case 'takes less': return typeof e.n === 'number' && e.n < 0 ? `takes ${-e.n} more damage from attacks` : `takes ${e.n} less damage from attacks`; case 'deals less': return `does ${e.n} less damage`; case 'deals more': return `does ${typeof e.n === 'number' ? e.n : 'more'} more damage${e.attack ? ` with ${e.attack}` : ''}`; case 'strikes back': return `puts ${e.n} damage counters on whoever hits it`; case 'free retreat': return 'has no Retreat Cost'; case 'retreat costs': return e.n ? `has a Retreat Cost of ${e.n}` : 'has no Retreat Cost'; case 'types': return `is ${e.types.map(q => TYPES[q]).join(' and ')} now`; case 'heal later': return `removes ${e.n} damage at the end`; case 'hurts later': return `gets ${e.n} damage counters at the end`
  case 'may run away': return 'may go into the deck when it attacks'; case 'attacks need all heads': return `needs ${e.flips} heads to attack`; case 'base is': return `does ${e.double ? 'twice as much' : e.n} damage with ${e.attack}`; case 'not fed': return "can't get Energy from the hand"; case 'not evolved': return "can't evolve from the hand"; case 'bites when fed': return 'suffers when Energy is attached to it'
  case 'hp like': return `has the HP of ${'like' in e ? 'another Pokemon' : 'another'}`; case 'halved': return 'takes half the damage of attacks'; case 'pays back': return 'gives back what damage it takes'; case 'takes along': return 'takes whoever beats it along'; case 'grudge': return 'discards an Energy of whoever Knocks it Out'; case 'falls when hit': return 'is Knocked Out by any damage of an attack'; case 'befalls': return `will be ${e.what} at the end`; case 'survives': return `stays with ${e.hp} HP if an attack would beat it`; case 'no abilities': return 'has no Abilities that work'; case 'weakness is': return `is weak to ${e.types.map(q => TYPES[q]).join(' and ')}`; case 'resistance is': return `is resistant to ${e.types.map(q => TYPES[q]).join(' and ')}`
  case 'prizes': return `gives ${e.n === 'none' ? 'no' : `${e.n} more`} Prize cards`; case 'prize goes': return `sends the Prize cards to ${e.to === 'lost' ? 'the Lost Zone' : 'the discard pile'}`; case 'lost': return 'goes to the Lost Zone if it is Knocked Out'; case 'cost changes': return 'pays another cost for attacks'; case 'costs nothing': return 'pays nothing for attacks'; case 'no card effects': return 'is safe from cards that are played'
  case 'plays are discarded': return 'discards what is played instead'; case 'plays flip': return 'flips a coin for what is played'; case 'plays need heads': return 'turns what is played to nothing on tails'; case 'passes on switch': return 'passes on conditions when a Trainer switches the Active Pokemon'; case 'attack start': return 'does something at the start of an attack'; case 'tails draw': return `draws ${e.n} cards at the end of the turn if its attack flips tails`; case 'choose coin': return 'chooses the first coin flip'; case 'retreat trigger': return e.when === 'tries' ? 'suffers if it tries to retreat' : 'suffers when it retreats'; case 'retreat needs heads': return 'needs heads to retreat'; case 'treat as heads': return 'turns coin flips to heads'; case 'coins instead': return `flips ${e.n} coins instead of ${e.insteadOf}`
  case 'prevent': return `is safe from ${e.what === 'all' ? 'damage and effects' : e.what} of attacks`; case 'counts as basic': return 'counts as a Basic Pokemon'; case 'face down': return 'lies face down as a Basic Pokemon while it is face down'; default: return 'is changed'
} }
const changes = (v: unknown): boolean => !!v && typeof v === 'object' && ((v as { instead?: boolean }).instead === true && (v as Step).do === 'damage' || ['base', 'more', 'less', 'nothing', 'ignore', 'mirror'].includes((v as Step).do) || Object.values(v).some(changes))
/** "If ..., this attack does nothing" may be said after the damage to others, but it counts for that as well: it goes ahead of it, unless it is about what came of it. */
const barred = (l: Step[]) => {
  const acts = (v: unknown): boolean => !!v && typeof v === 'object' && (Array.isArray(v) ? v.some(acts) : ['damage', 'knock out', 'strip', 'discard', 'take', 'pick up', 'devolve', 'evolve', 'counters', 'heal', 'condition', 'move counters', 'switch'].includes((v as Step).do) || ['if', 'may', 'by', 'each', 'repeat'].includes((v as Step).do) && Object.values(v).some(acts))
  const flips = (v: unknown): boolean => !!v && typeof v === 'object' && ((v as Step).do === 'flip' || Object.values(v).some(flips))
  for (let i = 1; i < l.length; i++) {
    const q = l[i]
    if (q.do === 'if' && q.steps.length === 1 && q.steps[0].do === 'nothing' && !JSON.stringify(q.test).includes('"did"')) {
      const coins = /"(coins|heads|tails)"/.test(JSON.stringify(q.test))
      for (let k = i; k && acts(l[k - 1]) && !(coins && flips(l[k - 1])); k--) [l[k - 1], l[k]] = [l[k], l[k - 1]]
    }
  }
  return l
}
/**
 * Older cards say the printed damage once more: "If tails, this attack does 30 damage and ...". Where more may be added that changes nothing, so the rest
 * of it comes after the damage. Without anything to add, it does that damage only then, and none if the coin says otherwise.
 */
const restated = (l: Step[], d: { n: number; op?: string }): Step[] => {
  const again = (q: Step) => q.do === 'base' && q.n === d.n
  if (d.op === '+') return l.flatMap(q => (again(q) ? [] : q.do === 'if' && q.steps.some(again) ? (steps => (steps.length ? [{ ...q, steps }] : []))(q.steps.filter(x => !again(x))) : [q]))
  return d.op ? l : l.map(q => (q.do === 'if' && 'coins' in q.test && q.steps.length === 1 && again(q.steps[0]) ? { do: 'if', test: { not: q.test }, steps: [{ do: 'base', n: 0 }] } as Step : q))
}
/** Something in it has to be done before the damage. */
const before = (v: unknown): boolean => !!v && typeof v === 'object' && ((v as { first?: true }).first === true || Object.values(v).some(before))
/** What is done for an attack: all of it, or only the printed damage if the rest of the text surely has nothing to do with that. */
export function planned(a: Attack): { steps: Todo[]; whole: boolean } {
  const l = a.line, hit: Todo[] = a.damage || l.kind === 'attack' && changes(l.steps) ? [{ do: 'hit' }] : []
  if (l.kind === 'attack' && can(l.steps, { attack: true }) && (!l.needs || tests(l.needs, { attack: true }))) {
    // Everything that says how much damage it is comes before the damage, and the rest after it.
    // What it ignores is true for all of its damage, also if it is said last.
    const said = a.damage ? restated(l.steps, a.damage) : l.steps, steps = barred([...said.filter(q => q.do === 'ignore'), ...said.filter(q => q.do !== 'ignore')]), ordered = [...steps.filter(q => before(q)), ...steps.filter(q => !before(q))], first = ordered.findLastIndex(q => changes(q) || before(q) || q.do === 'strip' && q.cost) + 1; return { steps: [...ordered.slice(0, first), ...hit, ...ordered.slice(first)], whole: true }
  }
  const apart = !!a.damage && !a.damage.op && !/\bdamage\b(?! counters?)|nothing|Weakness|Resistance|only if|can't use this attack|\bcopy\b|as this attack|in order to/i.test(a.text)
  return { steps: [...(apart ? hit : []), { do: 'by hand' }], whole: false }
}
/** Attacks of a card in play, with those of the earlier stage if it says that it keeps them. */
function printed(c: GameCard, t: PlayTable): Attack[] {
  return text(t, c).attacks
}
/** Attacks of others that it can use as its own. */
type MachineAttack = Attack & { machine?: true }
function lent(e: Effect, c: GameCard, t: PlayTable): MachineAttack[] {
  return lasting(e, c, t, ['borrows']).flatMap(({ effect: f, card }) => {
    if (f.rule !== 'borrows') return []
    const source = t.all().find(q => q.id === card), ok = (a: Attack) => !f.sourceFuel || (!!source && pays(unitsOn(t, source), a.cost)), mark = (a: Attack): MachineAttack => (f.free ? { ...a, free: true } : a), machine = (a: MachineAttack): MachineAttack => (source && fits({ is: 'card', trait: 'Technical Machine' }, t.print(source)) ? { ...a, machine: true } : a)
    return [
      ...f.from.flatMap(m => targets({ ...e, seat: c.holder, by: c.id }, m, t)).filter(q => q.id !== c.id).flatMap(q => printed(q, t).filter(ok).map(mark)), ...(f.stages ? stagesUnder(t, c).flatMap(q => printed(q, t).filter(ok).map(mark)) : []), ...(f.basic ? stagesUnder(t, c).filter(q => STAGES.basic.test(field(t.print(q), 'stage'))).flatMap(q => printed(q, t).filter(ok).map(a => ({ ...mark(a), fromBasic: true as const }))) : []),
      ...(f.own && source ? printed(source, t).filter(ok).map(mark).map(machine) : []),
      ...(f.pile ? (f.lost ? (f.both ? t.seats() : [c.holder]) : [c.holder]).flatMap(seat => f.lost ? t.lying(seat, LOST) : t.pile(seat, 'discard')).map(t.print).filter(p => lendsAttacks(p) && f.pile!.some(k => fits(k, p))).flatMap(p => textOf(p).attacks.filter(ok).map(mark)) : []),
    ]
  })
}
/** Once it has left play it is another card, so then it can be used again. */
const spentOn = (c: GameCard, attack: string) => `spent ${c.id} ${attack}`, machineUsed = (seat: number, t: PlayTable) => t.used(`${seat} machine attack`)
/** Those that can be used now. */
function attacks(e: Effect, t: PlayTable): Mine[] {
  const [c] = targets(e, { who: 'this' }, t); if (!c) return []
  const rest = t.mons(e.seat).filter(m => m.slot !== 'active').flatMap(m => attacksOf({ ...e, by: m.card.id }, m.card, t).filter(a => a.line.kind === 'attack' && a.line.bench).map(a => ({ ...a, by: m.card.id })))
  return [...attacksOf(e, c, t).filter(a => e.free || !dazed(c, t) || anyway(c, 'attack', t) || !t.has(c, 'paralyzed') && a.line.kind === 'attack' && a.line.dozing), ...rest].filter(a => (!e.ofCard || ((a as Mine).by ?? c.id) === e.ofCard) && !(a.machine && machineUsed(e.seat, t)))
}
/** An attack, and whose it is if it is used from the Bench. */
type Mine = Attack & { by?: string; machine?: true }
const dazed = (c: GameCard, t: PlayTable) => ['asleep', 'paralyzed'].find(w => t.has(c, w))
function attacksOf(e: Effect, c: GameCard, t: PlayTable): Mine[] {
  const twice = t.used(`${e.seat} twice`), all: Mine[] = [...printed(c, t), ...lent(e, c, t)].filter((a, i, l) => l.findIndex(b => b.name === a.name && b.text === a.text) === i); if (e.free) return all.filter(a => !(a.machine && machineUsed(e.seat, t)))
  const l = lasting(e, c, t), have = unitsOn(t, c, true), costs = lasting(e, c, t, ['alternate cost', 'cost changes', 'costs nothing', 'cost any less']), once = t.opening() && lasting(e, c, t, ['attacks at once']).length > 0
  const less = (a: Attack): Attack => { const q = a.line.kind === 'attack' && a.line.cheap; return q && tests(q.needs, { attack: true }) && holdsTrue({ ...e, by: c.id }, q.needs, t) ? { ...a, cost: q.cost } : a }
  return all.map(a => {
    if (a.free) return { ...a, cost: [] }
    for (const { effect: f } of costs) if (f.rule === 'alternate cost' && f.attack === a.name) {
      const cost = priced({ ...a, cost: f.cost }, costs, have)
      if (f.fixed || pays(have, cost)) return { ...a, cost }
    }
    return { ...a, cost: priced(less(a), costs, have) }
  }).filter(a => {
    if (a.machine && machineUsed(e.seat, t)) return false
    if (t.done(e.seat, spentOn(c, a.name))) return false
    if (twice && !t.used(`${e.seat} twice ${a.name}`) && !t.used(`${e.seat} twice *`)) return false
    if (l.some(q => q.effect.rule === 'no attack' && (q.effect.only ? q.effect.attack !== a.name : !q.effect.attack || q.effect.attack === a.name)) || !pays(have, a.cost) || t.opening() && !once && !FIRST.test(a.text)) return false
    return allowed({ ...e, hit: { ...e.hit!, cost: a.cost } }, a, t)
  })
}
/** What it costs with all that changes that. Only what any Energy pays for can become less. */
function priced(a: Attack, l: Lasts[], have: string[]): string[] {
  if (l.some(({ effect: f }) => f.rule === 'costs nothing' && (!f.attack || f.attack === a.name))) return []
  const by = l.reduce((n, { effect: f }) => n + (f.rule === 'cost changes' && !f.type && typeof f.n === 'number' && (!f.attack || f.attack === a.name) ? f.n : 0), 0), any = a.cost.filter(c => c === 'C').length
  let cost = by ? [...a.cost.filter(c => c !== 'C'), ...Array<string>(Math.max(0, any + by)).fill('C')] : a.cost
  // Or only one type of Energy does.
  for (const { effect: f } of l) if (f.rule === 'cost changes' && f.type && typeof f.n === 'number' && (!f.attack || f.attack === a.name)) { let less = -f.n; cost = less > 0 ? cost.filter(c => c !== f.type || less-- <= 0) : [...cost, ...Array<string>(-less).fill(f.type)] }
  // Of any type: the one that it cannot pay for, if there is one.
  for (const { effect: f } of l) if (f.rule === 'cost any less') for (let n = f.n; n > 0 && cost.length; n--) { const i = cost.findIndex((_, k) => pays(have, cost.toSpliced(k, 1))); cost = cost.toSpliced(Math.max(0, i), 1) }
  return cost
}
/** Whether what its own text asks for is so. */
function allowed(as: Effect, { line }: Attack, t: PlayTable, ignore = false): boolean {
  if (line.kind !== 'attack') return true
  if (line.gx && t.done(as.seat, 'gx') && targets(as, { who: 'this' }, t).some(c => lasting(as, c, t, ['gx again']).length > 0)) { const { gx: _, ...rest } = line; return allowed(as, { line: rest } as Attack, t, ignore) }
  return !(line.gx && t.done(as.seat, 'gx')) && !(line.vstar && t.done(as.seat, 'vstar')) && (ignore || !(line.needs && tests(line.needs, { attack: true }) && !holdsTrue(as, line.needs, t)) && !line.steps.some(q => q.do === 'strip' && q.cost && typeof q.take[0].n === 'number' && (o => !o.ok.length || (o.ok.reduce((n, x) => n + (q.take[0].of.some(k => k.is === 'energy') ? given(t, x).most.length : 1), 0) < (q.take[0].n as number)))(toStrip(as, t, q.from, q.take[0]))))
}
/** Whether an attack is a GX attack or a VSTAR Power, which can each be used only once in a game. */
const isGx = (a: Attack) => (a.line.kind === 'attack' && !!a.line.gx) || /more than 1 GX attack/.test(a.text)
const isVstar = (a: Attack) => (a.line.kind === 'attack' && !!a.line.vstar) || /more than 1 VSTAR Power/.test(a.text)
/** Attacks of others that one can choose from. */
const moves = (e: Effect, m: Mon, t: PlayTable) => targets(e, m, t).flatMap(c => printed(c, t).map(a => ({ c, a })))
/** Attacks of others that can still be copied: a GX attack or VSTAR Power that was already used cannot be chosen. */
const copyableAttacks = (e: Effect, m: Mon, t: PlayTable) => moves(e, m, t).filter(({ a }) => !(isGx(a) && t.done(e.seat, 'gx')) && !(isVstar(a) && t.done(e.seat, 'vstar')))
interface Shown { a: Attack; /** Whose it is. */ of: string }
/** Attacks that can be used as this one. */
function shown(e: Effect, s: Step & { do: 'mimic' }, t: PlayTable): Shown[] {
  const [me] = targets(e, { who: 'this' }, t), of = (c: GameCard): Shown[] => textOf(t.print(c)).attacks.map(a => ({ a, of: plain(t, c) })), [def] = targets(e, { who: 'defending' }, t)
  const last = usesOf(t, opponents(e, t)[0]).filter(u => !s.defending || !!def && (u.id === def.id || t.attached(def).some(q => q.id === u.id)))
  const looked = s.of === 'looked' ? e.looked.flatMap(id => { for (const seat of t.seats()) { const c = [...t.pile(seat, 'deck'), ...t.pile(seat, 'discard')].find(c => c.id === id); if (c) return [c] } return [] }).flatMap(of) : []
  const all = s.of === 'below' ? me ? stagesUnder(t, me).flatMap(of) : [] : s.of === 'last' ? (s.present && me && t.fresh(me) ? [] : last.slice(-1).map(u => ({ a: u.attack, of: u.print.name.replace(/ \([^()]*\)$/, '') }))) : s.of === 'looked' ? looked : targets(e, s.of, t).flatMap(of)
  return all.filter(({ a }) => !(s.plain && isGx(a)) && !(isGx(a) && t.done(e.seat, 'gx')) && !(isVstar(a) && t.done(e.seat, 'vstar')))
}
function mimics(e: Effect, s: Step & { do: 'mimic' }, i: number, t: PlayTable) {
  const m = shown(e, s, t)[i]; if (!m) return t.say(e.seat, `: there is no attack to use for ${e.name}`)
  // Two that copy each other would never end.
  e.copies = (e.copies ?? 0) + 1; t.say(e.seat, `: uses ${m.a.name} of ${m.of} as this attack`); if (e.copies > 5 || !allowed(e, m.a, t, !!s.free)) return t.say(e.seat, `: ${m.a.name} does nothing`)
  announce(e, m.a, t)
  const steps = planFor(e, m.a, t).steps.filter(q => !(s.free && q.do === 'strip' && q.cost)); begins(e, m.a, t); spends(e, m.a, t); e.todo.unshift(...steps.flatMap(q => entries(e.seat, [q as Step])))
}
function pickMove(e: Effect, s: Step & { do: 'copy' | 'forbid' }, i: number, t: PlayTable) {
  const m = (s.do === 'copy' ? copyableAttacks(e, s.from, t) : moves(e, s.on, t))[i]; if (!m) return t.say(e.seat, `: there is no attack to choose for ${e.name}`)
  if (s.do === 'forbid') {
    if (safe(e, m.c, t)) return t.say(m.c.holder, `: ${plain(t, m.c)} is not affected`)
    t.mark(m.c, s.until === 'your next turn' ? 2 : 1, { rule: 'no attack', on: { who: 'this' }, attack: m.a.name, ...(e.hit ? { hit: true } : {}), ...(s.only ? { only: true } : {}) }); return t.say(m.c.holder, `: ${plain(t, m.c)} ${s.only ? `can use only ${m.a.name}` : `can't use ${m.a.name}`} in the next turn`)
  }
  reuse(e, m, t, { paid: !!s.paid })
}
/** The attack is done as this one, also if its card is not in play. */
function reuse(e: Effect, m: { c: GameCard; a: Attack } | undefined, t: PlayTable, opts: { paid?: boolean; quiet?: boolean } = {}) {
  if (!m) return t.say(e.seat, `: there is no attack to choose for ${e.name}`)
  if (opts.paid && !targets(e, { who: 'this' }, t).some(c => pays(unitsOn(t, c, true), m.a.cost))) return t.say(e.seat, `: there is not enough Energy for ${m.a.name}, so ${e.name} does nothing`)
  // Two attacks that copy each other would go on forever.
  e.copies = (e.copies ?? 0) + 1; if (e.copies > 5) return t.say(e.seat, `: ${e.name} only leads to itself, so it does nothing`)
  t.say(e.seat, opts.quiet ? ': uses an attack as this attack' : `: uses ${m.a.name} of ${plain(t, m.c)} as this attack`); if (!allowed(e, m.a, t)) return t.say(e.seat, `: ${m.a.name} does nothing`)
  if (!opts.quiet) announce(e, m.a, t, m.c)
  begins(e, m.a, t); spends(e, m.a, t); e.todo.unshift(...planFor(e, m.a, t).steps.flatMap(q => entries(e.seat, [q as Step])))
}
/** Marks a once-per-game GX attack or VSTAR Power as spent, once the attack is really used. */
function spends(e: Effect, a: Attack, t: PlayTable) {
  if (isGx(a)) t.mean(e.seat, 'gx')
  if (isVstar(a)) t.mean(e.seat, 'vstar')
}
/** From here on it is this attack, with nothing counted yet. */
function begins(e: Effect, a: Attack, t: PlayTable) {
  delete e.discardedUnits // Only what this attack discards counts, also when it is used as another attack.
  if (!e.hit) { const [to] = targets(e, { side: 'opponent', at: 'active' }, t); e.hit = { to: to?.id ?? null, cost: [], name: '', n: 0, ignore: [], done: 0 } }
  Object.assign(e.hit, { name: a.name, n: a.damage && a.damage.op !== 'x' ? a.damage.n : 0, gx: isGx(a), ...(a.fromBasic ? { fromBasic: true as const } : {}) }); Object.assign(e, { name: a.name, text: a.text, heads: 0, coins: 0, did: false, gone: 0 }); delete e.hit.early; delete e.tosses; delete e.rewind; delete e.picked; delete e.guessed; delete e.shields; delete e.tails; delete e.cut; delete e.cutWhy; delete e.protect; if (!a.fromBasic) delete e.hit.fromBasic
  if (e.power) e.attacked = true
}
const FIRST = /if you go first, you can use this attack|can use this attack during your first turn/i
/** Begins an attack with the Active Pokémon, or says why there is none. Which one is asked first. */
/** `id` is the card whose attacks are wanted: only those count, and the answer says so if it has none now. */
export function attack(seat: number, first: number, free: boolean, t: PlayTable, id?: string): Effect | string {
  let by = t.mons(seat).find(m => m.slot === 'active')?.card; const others = t.seats().filter(s => s !== seat); if (!by) return 'You have no Active Pokémon'
  if (isDown(t, by) && !revealDown(by, t)) return { ...blank(seat, by, plain(t, by), first), by: by.id, stays: true, todo: [] }
  if (others.length !== 1) return 'Attacks are only worked out between two players'
  const to = t.mons(others[0]).find(m => m.slot === 'active')?.card; if (!to) return 'Your opponent has no Active Pokémon'
  const name = plain(t, by), e: Effect = { seat, card: by.id, name, text: '', step: first, heads: 0, coins: 0, did: false, looked: [], todo: [{ as: seat, step: { do: 'attack' } }], stays: true, by: by.id, free, ...(id ? { ofCard: id } : {}), hit: { to: to.id, cost: [], name: '', n: 0, ignore: [], done: 0 } }
  const price = attackPrice(e, t); if (price > t.pile(seat, 'hand').length) return `${name} can't attack without ${price === 1 ? 'a card' : `${price} cards`} in the hand to discard`
  if (attacks(e, t).length) return e
  if (id) { const card = t.all().find(c => c.id === id); return `${card ? plain(t, card) : 'That card'} has no attack it can use now` }
  if (!printed(by, t).length) return `${name} has no attack`
  const w = !free && !anyway(by, 'attack', t) && dazed(by, t); if (w) return `${name} is ${w[0].toUpperCase()}${w.slice(1)} and can't attack`
  return t.opening() ? 'Whoever begins cannot attack in the first turn' : lasting(e, by, t).some(q => q.effect.rule === 'no attack' && !q.effect.only) ? `${name} can't attack this turn` : `${name} has no attack it can use now with the Energy it has`
}
/** The Pokémon that can do something in the attack phase: the Active one with an attack it can use, those that can attack from the Bench, and those with an ability that is used instead of an attack. */
export function attackers(seat: number, t: PlayTable): string[] {
  return [...new Set([...attackOptions(seat, t).map(o => o.id), ...abilityOptions(seat, t).filter(o => o.instead).map(o => o.id)])]
}
/** What the attack phase lets a player do with attacks: one option per attack that can be used now, in the order `attacks` gives them. */
export function attackOptions(seat: number, t: PlayTable): CardOption[] {
  const e = attack(seat, 0, false, t); if (typeof e === 'string') return []
  return keyed(e, attacks(e, t)).map(({ id, key, a }) => { const cost = a.cost.map(x => `[${x}]`).join('') + (a.costMarks ?? ''), damage = a.damage && `${a.damage.n}${a.damage.op ?? ''}`; return { id, key, label: a.name, ...(cost ? { cost } : {}), ...(damage ? { damage } : {}) } })
}
/** What the abilities of a player's cards are, one option per ability that can be used now, in the order `ready` gives them for each card. */
export function abilityOptions(seat: number, t: PlayTable): CardOption[] {
  return [...t.mons(seat).map(m => m.card), ...stadium(t), ...apart(seat, t)].flatMap(c => ready({ ...blank(seat, c, '', 0), only: c.id }, t).map(p => ({ id: c.id, key: `${p.i}`, label: p.line.name, ...(p.text ? { text: p.text } : {}), ...(p.line.insteadOfAttack ? { instead: true as const } : {}) })))
}
/** The attacks of an effect with a key unique on their card: the name, and `#n` for the n-th attack of that name on the same card. */
function keyed(e: Effect, list: Mine[]): { id: string; key: string; a: Mine }[] {
  const seen = new Map<string, number>()
  return list.map(a => { const id = a.by ?? e.card, n = (seen.get(`${id} ${a.name}`) ?? 0) + 1; seen.set(`${id} ${a.name}`, n); return { id, key: n > 1 ? `${a.name}#${n}` : a.name, a } })
}
/** The place in the question of the attack with that key, or null if it is not there now. */
export function attackAt(e: Carried, key: string, t: PlayTable): number | null {
  const i = keyed(e as Effect, attacks(e as Effect, t)).findIndex(o => o.key === key); return i < 0 ? null : i
}
/** The place in the question of the ability with that key, or null if it is not there now. */
export function abilityAt(e: Carried, key: string, t: PlayTable): number | null {
  const i = ready(e as Effect, t).findIndex(p => `${p.i}` === key); return i < 0 ? null : i
}
/** The cost and damage that are printed for an attack, as the Action Cam shows them. `c` is the card it is printed on, if it is known. */
function printedCost(t: PlayTable, a: Attack, c?: GameCard): { cost?: string; damage?: string } {
  const p = (c && text(t, c).attacks.find(q => q.name === a.name && q.text === a.text)) || a, cost = p.cost.map(x => `[${x}]`).join('') + (p.costMarks ?? '')
  return { ...(cost ? { cost } : {}), ...(p.damage ? { damage: `${p.damage.n}${p.damage.op ?? ''}` } : {}) }
}
/** Tells the Action Cam which attack is used now, by the card that uses it. Nothing is logged. */
function announce(e: Effect, a: Attack, t: PlayTable, c?: GameCard) {
  const [by] = targets(e, { who: 'this' }, t); if (!by) return
  e.told = true; t.act(by, { kind: 'attack', name: a.name, text: a.text, ...printedCost(t, a, c) }, e)
}
/** The attack that was chosen: from here on it counts, whatever comes of it. */
const PRICE = 'attack price'
/** How many cards of the hand it costs to attack now, before anything of the attack happens. Only the first attack of a turn. */
const attackPrice = (e: Effect, t: PlayTable): number => { const [c] = targets(e, { who: 'this' }, t); return !c || t.used(PRICE) ? 0 : Math.max(0, ...lasting(e, c, t, ['attack price']).map(q => (q.effect.rule === 'attack price' ? q.effect.discard : 0))) }
/** Whether the effect of this attack is ignored by a lasting rule on the card that uses it. */
const noEffect = (e: Effect, a: Attack, t: PlayTable, by?: GameCard): boolean => {
  const c = by ?? targets(e, { who: 'this' }, t)[0]
  return !!c && lasting(e, c, t, ['ignore attack effect']).some(q => q.effect.rule === 'ignore attack effect' && q.effect.attack === a.name)
}
/** What the attack does, leaving out its effect when that is ignored; its damage still happens. */
const planFor = (e: Effect, a: Attack, t: PlayTable, by?: GameCard) => {
  const plan = planned(a)
  return noEffect(e, a, t, by) ? { ...plan, steps: plan.steps.filter(q => q.do === 'hit') } : plan
}
function launch(e: Effect, a: Mine, t: PlayTable, chosen?: 'heads' | 'tails') {
  if (a.by) { e.by = a.by; e.card = a.by }
  const [by] = targets(e, { who: 'this' }, t), plan = planFor(e, a, t, by); e.hit!.cost = a.cost; if (by) { e.hit!.units = unitsOn(t, by); e.hit!.print = by.print } Object.assign(e, { attacked: true, ends: true })
  t.say(e.seat, `: ${plain(t, by)} uses ${a.name}`); announce(e, a, t); begins(e, a, t)
  t.use(`${by.id} attacks`); const was = { seat: e.seat, card: e.card, name: e.name, power: e.power, attacker: e.attacker, took: e.took }
  const startsWith = (first: boolean) => t.all().filter(c => !c.under).flatMap(c => always(c, t).flatMap((l): Entry[] => {
    const f = l.effect; if (f.rule !== 'attack start' || !!f.first !== first || f.attack && f.attack !== a.name) return []
    const host = t.host(c); if (l.ability && hushed(c, l.label, l.name, false, t) || l.weak?.some(w => t.has(host, w)) || l.needs && !holdsTrue({ ...blankOf(c), by: host.id }, l.needs, t)) return []
    if (f.onceTurn) { const key = `${e.seat} ${f.onceTurn} attack start`; if (t.used(key)) return []; t.use(key) }
    if (c.on) {
      if (!('who' in f.on) || f.on.who !== 'attached' || t.mons(host.holder).find(m => m.card.id === host.id)?.slot !== 'active' || !!f.foe !== (by.holder !== host.holder)) return []
      t.say(host.holder, `: ${plain(t, c)}`)
      return [{ as: host.holder, step: { do: 'source', card: host.id, seat: host.holder, name: plain(t, c) } }, ...entries(host.holder, f.steps), { as: was.seat, step: { do: 'source', card: was.card, seat: was.seat, ...(was.power ? { power: true as const } : {}), ...(was.attacker ? { attacker: was.attacker } : {}), ...(was.took !== undefined ? { took: was.took } : {}), name: was.name } } as Entry]
    }
    if (!targets(e, f.on, t).some(q => q.id === by.id)) return []
    t.say(e.seat, `: ${plain(t, c)}`); return entries(e.seat, f.steps)
  }))
  // What is first ends the attack before any coin of it.
  const ends = startsWith(true); if (ends.length) { e.todo = ends; return }
  if (a.damage && a.damage.op !== 'x') for (const { effect: f } of lasting(e, by, t, ['base is'])) if (f.rule === 'base is' && f.attack === a.name) e.hit!.n = f.double ? 2 * a.damage.n : f.n
  const twice = lasting(e, by, t, ['attacks twice']).map(q => q.effect).filter(f => f.rule === 'attacks twice' && (!f.attack || f.attack === a.name)), any = twice.some(f => f.rule === 'attacks twice' && f.any)
  if (!t.used(`${e.seat} twice`) && twice.length) { t.use(`${e.seat} twice`); t.use(`${e.seat} twice ${any ? '*' : a.name}`); e.again = true; t.say(e.seat, `: ${plain(t, by)} may ${any ? 'attack' : `use ${a.name}`} once more. Attack again, or go on with the next phase`) }
  if (t.has(by, 'confused') && !toss(t, e.seat, 1, `${plain(t, by)}, which is Confused`).heads) { t.missed(e); t.hurt(by, (by.deep?.turn === by.turn && by.deep.hurt ? by.deep.hurt : 30) + selfMore(e, by, t), 'Confused'); return }
  // The choice is for this one coin, and is used up by it.
  if (chosen && lasting(e, by, t).some(q => q.effect.rule === 'attacks need heads')) t.recast((effect, at) => (effect as Lasting).rule === 'choose coin' && at.seat === e.seat ? null : effect)
  if (lasting(e, by, t).some(q => q.effect.rule === 'attacks need heads') && !toss(t, e.seat, 1, a.name, chosen).heads) { t.missed(e); t.say(e.seat, `: ${a.name} does nothing`); return }
  const { name: called, fields } = t.print(by), { by: _, ...own } = a; if (a.machine) t.use(`${e.seat} machine attack`); t.note(e.seat, { kind: 'attack', id: by.id, print: { name: called, fields }, attack: own, to: e.hit?.to ?? null } satisfies Used)
  for (const { effect: f, why } of lasting(e, by, t, ['may run away'])) if (f.rule === 'may run away' && !toss(t, e.seat, f.flips, why).heads) { t.missed(e); t.say(e.seat, `: ${plain(t, by)} goes into the deck with all that is attached to it instead of attacking`); t.leave(by, 'deck'); t.shuffle(e.seat); return }
  for (const { effect: f } of lasting(e, by, t)) if (f.rule === 'attacks need all heads' && toss(t, e.seat, f.flips, a.name).heads < f.flips) { t.missed(e); t.say(e.seat, `: ${a.name} does nothing`); return }
  spends(e, a, t)
  // Those that cannot follow themselves ask for it two turns later.
  if (JSON.stringify(a.line).includes('"before":true')) t.stand(e.seat, 2, { rule: 'was used', attack: a.name }, a.name)
  e.todo = [...startsWith(false), ...plan.steps.flatMap(q => entries(e.seat, [q as Step]))]
}

// ---- Abilities.
type Ability = Line & { kind: 'ability' }
interface Power { card: GameCard; line: Ability; /** Which line of the card. */ i: number; text: string; /** From a Tool: the Pokémon can use it, but does not have it. */ lent?: true; /** Which card and line a once-per-turn use counts for, when this stage keeps it from an earlier one. */ key?: string }
const HERE: Scene = { ability: true }, unwrap = (l: Step[]): Step[] => (l[0]?.do === 'may' ? [...l[0].steps, ...l.slice(1)] : l)
/** Whether all of an ability that somebody uses can be carried out. */
export const usable = (l: Line): l is Ability | (Line & { kind: 'stadium' }) => (l.kind !== 'ability' || !l.tied || ALWAYS.includes(l.tied.rule) && lastsHere(l.tied, { ability: true, tied: true })) && (l.kind !== 'ability' || (!l.setup && (!l.orBeaten || can(l.steps ?? [], { ability: true, hurt: true })))) && (l.kind === 'stadium' || l.kind === 'ability' && l.when !== 'damaged' && l.when !== 'checkup') && !!l.steps && [HERE].every(s => { const here = l.kind === 'ability' && l.when === 'beaten' ? { ...s, hurt: true as const } : s; return can(l.cost ?? [], here) && can(l.steps!, here) && (!l.needs || tests(l.needs, here)) }) && !(l.kind === 'ability' && l.fed && !l.fed.of.every(known))
const linesOf = (t: PlayTable, c: GameCard) => text(t, c).texts
const STADIUM = 'Stadium', titled = (t: PlayTable, p: Power) => (p.line.label === STADIUM ? p.line.name : `${p.line.name} – ${downName(t, p.card)}`)
/** The Stadium in play, which everybody can use. */
const stadium = (t: PlayTable) => t.all().filter(c => isStadium(t, c))
/** How a card in play counts for its kind: a Pokemon that became a Stadium counts only as a Stadium. */
const printedNow = (t: PlayTable, c: GameCard) => { const p = t.print(c); return c.id in convertedStadium(t) ? { ...p, fields: { ...p.fields, Stage: 'Trainer - Stadium' } } : p }
/** How many face-up cards of these kinds lie in play, of the given sides or of both. */
function fieldCount(t: PlayTable, of: Kind[], seats?: number[]) {
  // A face-down card counts as the Basic Pokemon it is treated as.
  const kindOfCard = (c: GameCard) => (isDown(t, c) ? { ...printedNow(t, c), fields: { ...t.print(c).fields, Stage: 'Basic' } } : withTraits(printedNow(t, c), c, t))
  const lie = t.all().filter(c => !c.under && of.some(k => fits(k, kindOfCard(c))) && (!seats || seats.some(s => c.holder === s || c.owner === s))), whose = t.whose()  // The cards that ask for this are from when a Supporter lay next to the Active Pokemon until the end of the turn. Here it is discarded at once.
  const put = whose === null || seats && !seats.includes(whose) ? [] : t.sent().filter(p => IS.supporter(field(p, 'stage'), '') && of.some(k => fits(k, p)) && !lie.some(c => t.print(c).name === p.name))
  return lie.length + put.length
}
/** Abilities on a Tool that it lends to the Pokémon it is attached to. Their numbers come after those of the Pokémon. */
const toolPowers = (t: PlayTable, card: GameCard): Power[] => (card.on || lies(t, card) ? [] : t.attached(card).filter(tool => !converted(t)?.[tool.id] && !turnedSpecial(t, tool)).flatMap((tool, k) => {
  const l = tool.under ? [] : text(t, tool).lines, own = l.flatMap((line, i) => (line.kind === 'ability' && !line.tied && !line.from && usable(line) ? [{ card, line, i: 100 * (k + 1) + i, lent: true as const, text: linesOf(t, tool)[i].replace(/^[^:]*: ?/, '') }] : []))
  const limited = always(tool, t).some(q => q.effect.rule === 'borrows' && q.effect.own); return own.length && (!limited || lasting(blankOf(card), card, t, ['borrows']).some(q => q.card === tool.id && q.effect.rule === 'borrows' && q.effect.own)) ? own : []
}))
/** The lines a card keeps from its previous Evolution, with where each was counted. */
const keptLines = (t: PlayTable, card: GameCard): { card: string; i: number }[] => {
  const own = textOf(t.print(card)); if (!own.keeps || card.under) return []
  const from = t.from(card)
  return t.attached(card).filter(q => q.under && from.includes(plain(t, q).toLowerCase())).flatMap(q => {
    const r = textOf(t.print(q))
    return r.lines.flatMap((line, i) => (/^\[|^(Ability|Poke-Power|Poke-Body)/.test(r.texts[i]) && !COMES.bench.test(r.texts[i]) && !COMES.evolve.test(r.texts[i]) ? [{ card: q.id, i }] : []))
  })
}
const powers = (t: PlayTable, cards: GameCard[]): Power[] => cards.flatMap(card => {
  const r = text(t, card), ownCount = textOf(t.print(card)).lines.length, kept = keptLines(t, card)
  return [
    ...(isDown(t, card) && card.up === false ? [{ card, line: { kind: 'ability' as const, label: 'Effect', name: 'Flip over', use: 'often' as const, steps: [{ do: 'flip over' as const }] }, i: -1, text: 'Flip the card over.' }] : []),
    ...r.lines.flatMap((line, i) => {
      const origin = i >= ownCount ? kept[i - ownCount] : undefined
      return usable(line) && ((line.kind === 'ability' && line.from) || null) === (card.on ? null : lies(t, card)) ? [{ card, line: line.kind === 'stadium' ? { ...line, kind: 'ability' as const, label: STADIUM, name: plain(t, card) } : line, i, text: linesOf(t, card)[i].replace(/^[^:]*: ?/, ''), ...(origin ? { key: `${origin.card} ${origin.i}` } : {}) }] : []
    }), ...toolPowers(t, card),
  ]
})
/** Whether the first thing it does would do nothing, and all the rest only follows from that. */
const coverable = (e: Effect, s: Step & { do: 'cover' }, t: PlayTable) => targets(e, s.on, t).length ? t.pile(e.seat, 'hand').filter(c => s.take[0].of.some(k => fitsCard(k, c, t))) : []
/** Steps that only heal or cure, so that trying them does nothing without a target. */
const healish = (s: Step | undefined): boolean => !!s && (s.do === 'heal' || s.do === 'heal up to' || s.do === 'cure' || s.do === 'cure these' || s.do === 'each' && s.steps.length > 0 && s.steps.every(healish))
function healIdle(e: Effect, steps: Step[], t: PlayTable, bound?: GameCard[]): boolean {
  return steps.every(s => {
    if (s.do === 'each') {
      const all = targets(e, s.on, t)
      return !all.length || all.every(c => healIdle(e, s.steps, t, [c]))
    }
    if (s.do !== 'heal' && s.do !== 'heal up to' && s.do !== 'cure' && s.do !== 'cure these') return false
    const all = 'who' in s.on && s.on.who === 'that' && bound ? bound : targets(e, s.on, t)
    if (s.do === 'heal' || s.do === 'heal up to') return !all.some(c => harm(t, c) > 0)
    if (s.do === 'cure') return !all.some(c => SPECIAL.some(w => (!s.which || s.which === w) && t.has(c, w)))
    return !all.some(c => s.which.some(w => t.has(c, w)))
  })
}
/** Cards that a preceding cost takes out of the hand. */
function paidFromHand(e: Effect, cost: Step[], t: PlayTable): number {
  return cost.reduce((n, c) => {
    if ((c.do !== 'discard' && c.do !== 'take' && c.do !== 'shuffle in') || !c.take || c.from === undefined || c.from === 'looked' || c.from.zone !== 'hand' || c.from.who !== 'you') return n
    const p = c.take[0]; return typeof p.n === 'number' ? n + (p.upTo ? Math.min(p.n, options(e, { as: e.seat, step: c }, p, c.from, t).ok.length) : p.n) : p.n === 'all' ? n + t.pile(e.seat, 'hand').length : n
  }, 0)
}
const DRAW_REST = (r: Step): boolean => !(r.do === 'if' && ('did' in r.test || 'used' in r.test)) && r.do !== 'shuffle' && r.do !== 'rest'
const emptyDeck = (e: Effect, who: Who | undefined, t: PlayTable) => { const seat = who === 'opponent' ? opponents(e, t)[0] : e.seat; return seat === undefined || !t.pile(seat, 'deck').length }
/** Whether a Trainer card that is played would have nothing to do, as far as is certain. */
function doesNothing(e: Effect, steps: Step[], t: PlayTable, cost: Step[] = []): boolean {
  const [s, ...rest] = steps; if (!s) return false
  if (healish(s) && rest.every(healish)) return healIdle(e, [s, ...rest], t)
  if (s.do === 'flip' && rest.length === 1 && rest[0].do === 'if' && 'coins' in rest[0].test && rest[0].steps.length > 0 && rest[0].steps.every(healish)) return healIdle(e, rest[0].steps, t)
  if (s.do === 'discard hand' && s.who === 'you' && rest.length === 1 && (rest[0].do === 'draw' || rest[0].do === 'draw up to')) return emptyDeck(e, 'you', t) && trainerEffect(e, t)
  if (rest.some(DRAW_REST)) return false
  const empty = emptyDeck(e, 'you', t)
  switch (s.do) {
    case 'draw': return empty && (trainerEffect(e, t) || cost.length > 0)
    case 'draw up to': return empty && (trainerEffect(e, t) || cost.length > 0) || t.pile(e.seat, 'hand').length - paidFromHand(e, cost, t) >= number(e, s.n, t)
    case 'take': return s.from !== 'looked' && s.from.zone === 'deck' && emptyDeck(e, s.from.who, t) && trainerEffect(e, t)
    default: return false
  }
}
function idle(e: Effect, steps: Step[], t: PlayTable, cost: Step[] = []): boolean {
  const [s, ...rest] = steps, q: Entry = { as: e.seat, step: s }; if (!s) return false
  if (healish(s) && rest.every(healish)) return healIdle(e, [s, ...rest], t)
  if (s.do === 'flip' && rest.length === 1 && rest[0].do === 'if' && 'coins' in rest[0].test && rest[0].steps.length > 0 && rest[0].steps.every(healish)) return healIdle(e, rest[0].steps, t)
  if (s.do === 'discard hand' && s.who === 'you' && rest.length === 1 && (rest[0].do === 'draw' || rest[0].do === 'draw up to')) return emptyDeck(e, 'you', t) && trainerEffect(e, t)
  if (rest.some(DRAW_REST)) return false
  switch (s.do) {
    case 'take': return s.from !== 'looked' && s.from.zone === 'deck' && emptyDeck(e, s.from.who, t) && trainerEffect(e, t) || s.from !== 'looked' && s.from.zone !== 'deck' && s.take.every(p => !options(e, q, p, s.from, t).ok.length) || 'zone' in s.to && s.to.zone === 'bench' && !t.room(e.seat) || !('zone' in s.to) && !targets(e, s.to, t).length
    case 'draw': return emptyDeck(e, 'you', t) && (trainerEffect(e, t) || cost.length > 0)
    case 'draw up to': return (emptyDeck(e, 'you', t) && (trainerEffect(e, t) || cost.length > 0)) || t.pile(e.seat, 'hand').length - paidFromHand(e, cost, t) >= number(e, s.n, t)
    case 'exchange': return !!s.from && !options(e, q, s.take[0], { zone: s.from, who: 'you' }, t).ok.length
    case 'plant': return s.who === 'opponent' && s.from === 'discard' && !seeds(e, s, t).most
    case 'use supporter': return s.from !== 'their hand' && !helpers(e, s, t).length
    case 'play active': return !t.pile(e.seat, 'hand').some(c => fits({ is: 'card', named: s.named }, t.print(c)) && fitsNow({ is: 'pokemon' }, c, t)) || t.mons(e.seat).some(m => m.slot === 'active')
    case 'keep benched': return benchChoices(e, s, t).length <= s.n
    case 'copy types': return !s.of || !targets(e, s.of, t).length
    case 'become energy': case 'become tool': return !energyHosts(e, s.to, t).length
    case 'turn down': return !targets(e, s.on, t).some(c => stuck(t, c, s.take[0]).length)
    case 'flip over': return !t.faceDown().some(c => isDown(t, c) && c.id === (s.on ? targets(e, s.on, t)[0]?.id : e.by ?? e.card))
    case 'sweep': return !t.all().some(c => !c.under && s.of.some(k => fitsCard(k, c, t)))
    case 'energy type': return !targets(e, s.from, t).some(c => stuck(t, c, s.take).length)
    case 'guess hand': return !guessPool(e.seat, s, t).some(c => c.id !== e.card)
    case 'trade prize': { const who = s.who === 'you' ? e.seat : opponents(e, t)[0]; return !t.lying(who, PRIZES).some(c => !c.up) || !t.pile(who, 'deck').length }
    case 'discard prize': case 'take prizes': case 'return prizes': return !t.prizes(s.who === 'opponent' ? opponents(e, t)[0] : e.seat).left
    case 'turn prize': { const seats = s.who === 'both' ? [e.seat, ...opponents(e, t)] : [prizeSeat(s.who, e.seat, e, t)]; return !seats.some(seat => t.lying(seat, PRIZES).some(c => !c.up)) }
    case 'discard': return s.from.who === 'you' && !s.random && options(e, q, s.take[0], s.from, t).ok.length < (typeof s.take[0].n === 'number' && !s.take[0].upTo ? s.take[0].n : 1)
    case 'redirect': return !movable(e, s, t)
    case 'heal': case 'heal up to': case 'cure': case 'cure these': return healIdle(e, [s], t)
    case 'strip': case 'move energy': { const to: StayTo = s.do === 'move energy' ? 'move' : s.into === 'hand' ? 'hand' : 'discard'; return !(moveTool(s) ? tools(e, t, s) : toStrip(e, t, s.from, s.take[0], to)).ok.length || s.do === 'move energy' && !targets(e, s.to, t).length }
    case 'scatter counters': case 'strew counters': case 'move counters': return !hurting(e, s.from, t).some(c => goals(e, s.to, c.id, t).length)
    case 'cross energy': return !crossed(e, s, t).length; case 'glance': return !t.pile(opponents(e, t)[0], 'hand').length; case 'they pick': return !t.pile(e.seat, 'hand').length; case 'sort top': return !t.pile(opponents(e, t)[0], 'deck').length
    case 'swap energy': return !toStrip(e, t, s.on, { n: 1, of: [s.of] }, s.with).ok.length || s.with === 'discard' && !t.pile(e.seat, 'discard').some(c => fitsCard(s.for, c, t))
    case 'counters': case 'condition': case 'each': return !targets(e, s.on, t).length
    case 'switch': { const { active, all } = swaps(e, s, t); return !active || !all.length || s.what === 'this up' && !all.some(m => m.card.id === e.by) }
    case 'combine': return !parts(e, s, t).length || s.from === 'discard' && !e.only && parts(e, s, t)[0].id !== t.pile(e.seat, 'discard').find(c => plain(t, c) === plain(t, parts(e, s, t)[0]))?.id
    case 'come': return s.to === 'bench' && !t.room(e.seat)
    case 'devolve': return !targets(e, s.on, t).some(c => stagesUnder(t, c).length > 0 && !whole(t, c) && !locked(t, c, 'devolve'))
    case 'trade top': return !t.pile(e.seat, 'hand').length || !t.pile(e.seat, 'deck').length
    case 'evolve': { const hosts = growing(e, q, s, t); return !hosts.length || s.from === 'hand' && !grows(e, q, s, t).ok.length }
    case 'cover': return !targets(e, s.on, t).length || !coverable(e, s, t).length
    default: return false
  }
}
/** Whether what comes first takes cards out of the hand that are not there: without them the rest does not follow. */
function short(e: Effect, s: Step | undefined, t: PlayTable): boolean {
  const q = (step: Step): Entry => ({ as: e.seat, step }); if (s?.do === 'evolve') return s.from === 'hand' && !grows(e, q(s), s, t).ok.length
  if (s?.do !== 'discard' && s?.do !== 'shuffle in' && s?.do !== 'take' || !s.take || s.from === 'looked' || s.from.zone !== 'hand' || s.from.who !== 'you' || 'random' in s && s.random) return false
  return s.take.some(p => typeof p.n === 'number' && !p.upTo && options(e, q(s), p, s.from, t).ok.length < p.n)
}
/** Why an ability cannot be used now, or null. */
function hinders(e: Effect, p: Power, t: PlayTable): string | null {
  const { line: l, card } = p, as: Effect = { ...e, by: card.id, ...(/^Pok[ée]mon Power|^Poke-Power/.test(l.label) ? { power: true } : {}) }, name = l.label === STADIUM ? l.name : `${l.name} of ${plain(t, card)}`, steps = unwrap(l.steps!)
  if (aimed(l) && opponents(e, t).length !== 1) return `${name} is only worked out between two players`
  if (!e.free) {
    const why = l.label === STADIUM || p.lent ? null : hushed(card, l.label, l.name, false, t); if (why) return `${plain(t, card)} can't use ${l.name}, because of ${why}`
    if (l.use === 'once' && t.used(once(p))) return `${name} has been used this turn`
    if (l.oncePerName && t.used(sort(e, p))) return `Another ${l.name} has been used this turn`
    if (l.perGame && t.done(e.seat, l.perGame)) return `You have used a ${l.perGame.toUpperCase()} Power in this game already`
    if (l.first && !t.early()) return `${name} can only be used in your first turn`
    if (l.notSpecial && (l.notSpecial === 'turned' ? ['asleep', 'confused', 'paralyzed'] : SPECIAL).some(w => t.has(card, w))) return `${plain(t, card)} has a Special Condition, so ${l.name} can't be used`
    if (l.needs && !holdsTrue(as, l.needs, t)) return `${name} can't be used now, by what it says`
  }
  if (short(as, steps[0], t)) return `${name} would do nothing now`
  return idle(as, l.cost ?? [], t) || idle(as, steps, t, l.cost ?? []) || steps[0]?.do === 'discard' && steps[1]?.do === 'if' && idle(as, steps.slice(0, 1), t) ? `${name} would do nothing now` : null
}
const once = (p: Power) => p.key ?? `${p.card.id} ${p.i}`
/** What works once for all with this name: in a turn, or for each card that is attached. */
const sort = (e: Effect, p: Power) => `${e.seat} ${p.line.shares ? `~${p.line.shares}` : p.line.name}${p.line.when === 'fed' ? ` ${e.fed}` : ''}`
/** Abilities that can be used now. */
/** Cards that say what they do from the discard pile or the hand. */
const apart = (seat: number, t: PlayTable) => [...t.pile(seat, 'hand'), ...t.pile(seat, 'discard')].filter(c => text(t, c).lines.some(l => l.kind === 'ability' && l.from))
const ready = (e: Effect, t: PlayTable) => powers(t, [...t.mons(e.seat).map(m => m.card), ...stadium(t), ...apart(e.seat, t)].filter(c => !e.only || c.id === e.only)).filter(p => !p.line.when && !hinders(e, p, t))
const blank = (seat: number, card: GameCard, name: string, first: number): Effect => ({ seat, card: card.id, name, text: '', step: first, heads: 0, coins: 0, did: false, looked: [], todo: [], stays: true })
/** Texts of abilities that a player uses, also if they are not understood. */
const ASKS = /^(Ability|Poke-Power|Pokemon Power)\b.*\b(during your (first )?turn|as often as you like)\b|^(Once |As often as .*)?during each player's turn/i, COMES = { bench: /when you (play|put) this Pokemon from your hand onto your Bench/i, evolve: /when you (play|put) this Pokemon from your hand (to evolve|onto|on) (?!your Bench)/i, fed: /when(ever)? you attach an? [^.]*Energy[^.]* to this Pokemon/i, beaten: /(?!)/, heeded: /(?!)/, front: /when this Pokemon moves from your Bench to/i, back: /when this Pokemon moves from the Active Spot to/i }
/** Begins with an ability of one card, or of any of them: which one is asked first. Or says why there is none. */
export function ability(seat: number, id: string | null, first: number, free: boolean, t: PlayTable): Effect | string {
  const cards = [...t.mons(seat).map(m => m.card), ...stadium(t), ...apart(seat, t)].filter(c => !id || c.id === id), all = powers(t, cards).filter(p => !p.line.when), [c] = cards; if (!c) return id ? 'That card is not in play, or not yours' : 'You have no Pokémon in play'
  const e: Effect = { ...blank(seat, c, id ? plain(t, c) : 'Abilities', first), free, ...(id ? { only: id } : {}), todo: [{ as: seat, step: { do: 'power' } }] }, now = ready(e, t)
  if (now.length === 1) Object.assign(e, { card: now[0].card.id, name: titled(t, now[0]), text: now[0].text }); if (now.length) return e
  if (all.length) return all.length === 1 ? hinders(e, all[0], t)! : 'None of your abilities can be used now'
  const hand = cards.filter(q => text(t, q).lines.some((l, i) => !usable(l) && ASKS.test(linesOf(t, q)[i]))); return hand.length ? `Do what ${hand.map(q => plain(t, q)).join(' and ')} says by hand` : `${id ? plain(t, c) : 'Your Pokémon'} ${id ? 'has' : 'have'} no ability that you use`
}
/** Whether it is about this Energy on this Pokémon. */
const feeds = ({ fed }: Ability, card: GameCard, by: GameCard, host: GameCard, t: PlayTable) => !!fed && (!fed.laid || t.laid(by)) && (fed.any || host.id === card.id) && (fed.anySide || (host.holder === card.holder) === (fed.by === 'you')) && (fed.by === 'you') === (t.whose() === card.holder) && fed.of.some(({ type, ...k }) => fitsOn(k, by, t) && (!type || countUnits(given(t, by).most, type) > 0))
/** How many cards of a kind can be attached to it, if a text says so. */
export function holds(c: GameCard, kind: string, t: PlayTable): number | null {
  return kind === 'tool' ? lasting(blankOf(c), c, t, ['tools']).reduce<number | null>((n, { effect: f }) => (f.rule === 'tools' ? Math.max(n ?? 0, f.n) : n), null) : null
}
/** What an attached card does because it was attached, or because its Pokémon was beaten. */
function joined(card: GameCard, how: 'fed' | 'beaten', first: number, t: PlayTable, by?: GameCard): Effect | { byHand: string } | null {
  const { lines, texts } = text(t, card), name = plain(t, card), host = t.host(card), i = lines.findIndex(l => l.kind === (how === 'fed' ? 'attached' : 'beaten')), l = lines[i]
  if (l?.kind !== 'attached' && l?.kind !== 'beaten') return how === 'fed' && lines.some((q, k) => q.kind === 'manual' && /\bwhen you attach this card\b/i.test(texts[k].replaceAll(name, 'this card'))) ? { byHand: name } : null
  const e: Effect = { ...tie(card, t, first), text: texts[i], ...(how === 'beaten' && by ? { attacker: by.id } : {}) }, s: Scene = { ability: true, tied: true, ...(how === 'beaten' ? { hurt: true } : {}) }, steps = [...(l.kind === 'attached' ? l.price ?? [] : []), ...l.steps]
  if (l.kind === 'attached' ? l.at && !holdsTrue(e, { on: { who: 'this' }, at: l.at }, t) || l.to && !fitsNow(l.to, host, t) : 'who' in l.on && l.on.who === 'attached' && !fitsNow((({ who: _, ...kind }) => kind)(l.on), host, t) || l.needs && !holdsTrue(e, l.needs, t)) return null
  if (l.kind === 'beaten' && 'side' in l.on) { const front = t.mons(card.holder).find(m => m.slot === 'active')?.card; if (!front || front.id === host.id) return null; e.that = front.id }
  if (!can(steps, s) || l.kind === 'beaten' && l.needs && !tests(l.needs, s) || aimed(steps) && opponents(e, t).length !== 1) return { byHand: name }
  if (idle(e, unwrap(steps), t)) return null
  t.say(e.seat, `: ${name} on ${plain(t, host)}`); e.told = true; t.act(card, { kind: 'ability', name, text: texts[i] }, e); e.todo = entries(e.seat, steps); return e
}
/** What a Stadium does to a Pokémon that was played, evolved or got Energy from a hand. Nobody has to be asked for that. */
/** Returns the watching ability that has to ask its player first, if one does; it is carried out once the card has arrived. */
function greet(card: GameCard, how: string, t: PlayTable, by?: GameCard): Effect | undefined {
  if (how === 'fed' && (by?.id !== card.id || !isEnergyOn(t, card))) return
  let held: Effect | undefined
  const c = t.host(card)
  if (how === 'bench') for (const { effect: f, why, host, card: own } of lasting(blankOf(card), card, t, ['when benched'])) {
    if (f.rule !== 'when benched' || !f.of.some(k => fitsNow(k, card, t)) || !can(f.steps)) continue
    const e: Effect = { ...blank(card.holder, card, why, 0), that: card.id, todo: entries(card.holder, f.steps) }
    // Only a card that is known can be shown.
    const src = t.all().find(q => q.id === (host ?? own)); if (src) { e.told = true; t.act(src, { kind: 'ability', name: plain(t, src), text: field(t.print(src), 'text') }, e) }
    t.say(card.holder, `: ${why}`); run(e, t)
  }
  for (const from of [...stadium(t), ...t.attached(c).filter(q => !q.under && q.id !== card.id)]) text(t, from).lines.forEach((l, i) => {
    if (l.kind !== 'whenever' || !from.on && stadiumProof(c, t) || (how === 'landed' ? l.how !== 'bench' || !l.anywhere : l.how !== how) || how === 'back' && (!by || by.id !== card.id) || !can(l.steps) || !l.of.some(k => fitsNow(k, c, t)) || l.at === 'bench' && t.mons(c.holder).find(m => m.card.id === c.id)?.slot === 'active') return
    const e: Effect = { ...blank(c.holder, from, plain(t, from), 0), that: c.id }, key = `${from.id} ${i} ${c.holder}`, steps = l.steps.flatMap(s => (s.do === 'each' ? s.steps : [s]))
    // It does not count as used when there is nothing to remove.
    if (steps.every(s => s.do === 'heal' && !harm(t, c) || s.do === 'cure' && !SPECIAL.some(w => t.has(c, w))) || l.use && t.used(key)) return
    if (l.use) t.use(key); t.say(c.holder, `: ${plain(t, from)}`); e.told = true; t.act(from, { kind: 'ability', name: plain(t, from), text: text(t, from).texts[i] }, e); e.todo = entries(e.seat, l.steps); run(e, t)
  })
  // Abilities in play that watch another card coming from a hand.
  const once = new Set<string>()
  // Before it evolves, the card it evolves from is still in play: it lies under the new one.
  for (const from of [...t.seats().flatMap(s => t.mons(s).map(m => m.card)), ...stadium(t), ...(how === 'evolve' ? stagesUnder(t, c) : [])]) {
    if (from.id === c.id && how !== 'fed') continue
    const lines = text(t, from).lines
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]
      if (from.under && !(l.kind === 'ability' && l.watch?.before)) continue
      if (l.kind !== 'ability' || l.when !== 'watch' || !l.watch || !l.steps || l.watch.how !== how && !(l.watch.how === 'play' && (how === 'bench' || how === 'evolve'))) continue
      const mine = from.holder === c.holder
      if (l.watch.who === 'you' && !mine || l.watch.who === 'opponent' && mine) continue
      if (l.watch.of && !l.watch.of.some(k => fitsNow(k, c, t))) continue
      if (hushed(from, l.label, l.name, false, t) || l.notSpecial && (l.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(from, w))) continue
      if (!can(l.steps, { ability: true }) || l.steps.some(s => !alone(s) && s.do !== 'may')) continue
      const e: Effect = { ...blank(from.holder, from, l.name, 0), by: from.id, that: c.id, ...(how === 'fed' && by ? { fed: by.id } : {}) }
      if (l.needs && !holdsTrue(e, l.needs, t)) continue
      if (l.oncePerName) { const key = `${from.holder} ${l.name}`; if (once.has(key)) continue; once.add(key) }
      // Whoever has to be asked is asked once the card is in place, for each of these cards. One that lies under it by then goes on from there.
      const asks = l.steps.some(s => !alone(s)); if (asks && !from.under) { t.later(from, 'heeded', c); continue }
      t.say(from.holder, `: ${l.name} of ${plain(t, from)}`); e.told = true; t.act(from, { kind: 'ability', name: l.name, text: text(t, from).texts[i] }, e); e.todo = entries(e.seat, l.steps)
      if (asks) { held ??= e; continue }
      run(e, t)
    }
  }
  return held
}
/** Whether it waits for this. Of one that goes to the Bench, `by` is the card itself or another one. */
const awaits = (l: Ability, how: string, card: GameCard, by?: GameCard) => how === 'back' ? l.when === (by?.id === card.id ? 'back' : 'foe back') && (by?.id === card.id || by?.holder !== card.holder) : l.when === how || l.when === 'hp' && how === 'beaten' || l.when === 'played' && (how === 'bench' || how === 'evolve') || !!l.orBeaten && how === 'beaten'
/** An ability that works when its Pokémon comes from the hand. `null` if there is none, and a text if the player has to do it. */
export function arrives(card: GameCard, how: 'bench' | 'landed' | 'evolve' | 'front' | 'back' | 'fed' | 'beaten' | 'heeded', first: number, t: PlayTable, by?: GameCard, victim?: GameCard): Effect | { byHand: string } | null {
  if (how === 'landed') { greet(card, how, t); return null }
  const e = comes(card, how, first, t, by, victim) ?? (how === 'front' ? noticed(card, first, t) : null); if (how !== 'evolve' || card.on || e && 'byHand' in e) return e
  // Some end the turn when they come, unless a card that is attached says otherwise.
  const name = plain(t, card); if (!text(t, card).lines.some(l => l.kind === 'rule' && l.rule === 'mega ends turn') || t.attached(card).some(q => !q.under && text(t, q).lines.some(l => l.kind === 'rule' && l.rule === 'turn goes on' && l.into === name))) return e
  const now = e ?? { ...blank(card.holder, card, name, first), by: card.id }; now.todo.push({ as: card.holder, step: { do: 'end turn' } }); t.say(card.holder, `: the turn ends with ${name}`); return now
}
/** Another card of theirs that may be used because this one became Active. */
function noticed(card: GameCard, first: number, t: PlayTable): Effect | null {
  for (const p of powers(t, t.mons(card.holder).map(m => m.card).filter(c => c.id !== card.id))) {
    const { line: l } = p, w = l.watch; if (l.when !== 'watch' || w?.how !== 'front' || w.who !== 'you' || l.steps!.every(alone) || w.of && !w.of.some(k => fitsNow(k, card, t))) continue
    const e: Effect = { ...blank(card.holder, p.card, titled(t, p), first), by: p.card.id, that: card.id, text: p.text }; if (hinders(e, p, t)) continue
    e.todo = [{ as: card.holder, step: { do: 'use', line: p.i } }]; return e
  }
  return null
}
function comes(card: GameCard, how: 'bench' | 'evolve' | 'front' | 'back' | 'fed' | 'beaten' | 'heeded', first: number, t: PlayTable, by?: GameCard, victim?: GameCard): Effect | { byHand: string } | null {
  if (how === 'back' && !by) return null // it has gone from play since, so nothing comes back for it
  const held = greet(card, how, t, by); if (!held) return welcomes(card, how, first, t, by, victim)
  if (card.on) return how === 'fed' || how === 'beaten' ? joined(card, how, first, t, by) : null
  // What the card itself does when it arrives comes first, and the question of the watching one after it. A question about the watching one itself cannot follow another card.
  const own = JSON.stringify(held.todo).includes('"who":"this"') ? null : welcomes(card, how, first, t, by, victim); if (!own || 'byHand' in own) return held
  own.todo.push(...held.todo); return own
}
function welcomes(card: GameCard, how: 'bench' | 'evolve' | 'front' | 'back' | 'fed' | 'beaten' | 'heeded', first: number, t: PlayTable, by?: GameCard, victim?: GameCard): Effect | { byHand: string } | null {
  // A card that watched `by` come and has a question about it.
  if (how === 'heeded' && by) {
    const { lines, texts } = text(t, card), i = lines.findIndex(l => l.kind === 'ability' && l.when === 'watch' && !!l.steps?.some(s => !alone(s))), l = lines[i]; if (l?.kind !== 'ability' || hushed(card, l.label, l.name, false, t)) return null
    return { ...blank(card.holder, card, `${l.name} – ${plain(t, card)}`, first), by: card.id, that: by.id, text: texts[i], todo: entries(card.holder, l.steps!) }
  }
  if (card.on) return how === 'fed' || how === 'beaten' ? joined(card, how, first, t, by) : null
  const seat = card.holder, name = plain(t, card), host = how === 'fed' && by ? t.host(by) : null, near = host?.id === card.id, p = powers(t, [card]).find(q => awaits(q.line, how, card, by) && (!host || feeds(q.line, card, by!, host, t))), e: Effect = { ...blank(seat, card, name, first), by: card.id, ...(host ? { fed: by!.id, that: host.id } : how === 'back' ? { that: by!.id } : { ...(by ? { attacker: by.id } : {}), ...(victim ? { that: victim.id } : {}) }) }
  let over = false
  if (near && isEnergyOn(t, by!)) for (const { effect: f } of lasting(blankOf(card), card, t, ['bites when fed'])) if (f.rule === 'bites when fed') { if (f.counters) t.hurt(card, f.counters * 10, 'from an attack before'); if (f.special && !immune(blankOf(card), card, f.special, t)) t.afflict(card, f.special); over ||= !!f.ends }
  if (over) { if (p) e.ends = true; else return { ...e, name: 'An attack before', text: '', todo: [{ as: seat, step: { do: 'end turn' } }] } }
  if (host && !p) return null
  if (how === 'back' && by!.id !== card.id && !p || how === 'heeded' && !p) return null
  if (!p) return linesOf(t, card).some((l, i) => !/^\[/.test(l) && COMES[how].test(l.replaceAll(name, 'this Pokemon')) && !usable(text(t, card).lines[i])) ? { byHand: name } : null
  if (hinders(e, p, t)) return null
  Object.assign(e, { name: `${p.line.name} – ${name}`, text: p.text }); if (p.line.steps![0]?.do === 'may' || p.line.cost) e.todo = [{ as: seat, step: { do: 'use', line: p.i } }]; else employ(e, p, t)
  return e
}
/** Cards that may keep others from having abilities, or from being touched by them. Nobody is kept from using one for that. */
const STOPS = /(have|has|lose|loses) no (Abilities|Poke-P)|can't use any (Abilities|Poke-P)|(ignore|stop working)[^.]*(Poke-P|Pokemon Power)|effects of [^.]*Abilities|have no Abilities/i
const stoppers = (t: PlayTable, but?: string) => [...new Set(t.all().filter(c => !c.under && c.id !== but && linesOf(t, c).some((l, i) => STOPS.test(l) && text(t, c).lines[i].kind === 'manual' && !always(c, t).some(q => q.text === i))).map(c => plain(t, c)))]
/** From here on it is used, whatever comes of it. */
interface CancelOpt { seat: number; card: string; play?: true; name: string; text: string; cost: Step[]; mark?: string }
/** Ways that the opponent of the player using a Poke-Power may prevent all effects of it. */
function powerCancels(e: Effect, t: PlayTable): CancelOpt[] {
  const other = opponents(e, t)[0]; if (other === undefined || t.whose() !== e.seat) return []
  const out: CancelOpt[] = []
  for (const c of t.all()) {
    if (c.under || c.on || c.holder !== other) continue
    const host = t.host(c)
    for (const l of always(c, t)) {
      const f = l.effect; if (f.rule !== 'power cancel') continue
      if (l.ability && hushed(c, l.label, l.name, false, t) || l.weak?.some(w => t.has(host, w)) || l.needs && !holdsTrue({ ...blankOf(c), by: host.id }, l.needs, t)) continue
      if (f.once && t.used(`${c.id} power cancel`)) continue
      const cost = f.cost ?? [], probe: Effect = { ...blank(other, c, l.name, 0), by: host.id }
      if (cost.length && (!can(cost, { ability: true }) || idle(probe, cost, t))) continue
      out.push({ seat: other, card: c.id, name: `${l.name} of ${plain(t, c)}`, text: `Use ${l.name} of ${plain(t, c)}?`, cost, ...(f.once ? { mark: `${c.id} power cancel` } : {}) })
    }
  }
  for (const card of t.pile(other, 'hand')) {
    const probe: Effect = { ...blank(other, card, plain(t, card), 0), by: card.id }
    for (const l of text(t, card).lines) if (l.kind === 'cancel') {
      if (l.needs && !holdsTrue(probe, l.needs, t)) continue
      const cost = l.cost ?? []
      if (cost.length && (!can(cost, { ability: true }) || idle(probe, cost, t))) continue
      out.push({ seat: other, card: card.id, play: true, name: plain(t, card), text: `Play ${plain(t, card)}?`, cost })
    }
  }
  return out
}
/** What a Poke-Power still does when it is prevented: its own Pokémon is Knocked Out first, and its turn ends if it says so when it is used. */
const prevented = (steps: Step[]): Step[] => {
  const [first] = steps, last = steps.at(-1), kills = first?.do === 'knock out' && 'who' in first.on && first.on.who === 'this' ? [first] : []
  return [...kills, ...(last && last !== first && last.do === 'if' && 'did' in last.test ? last.steps.filter(s => s.do === 'end turn') : [])]
}
function employ(e: Effect, p: Power, t: PlayTable) {
  const { line: l, card } = p, name = downName(t, card); Object.assign(e, { by: card.id, card: card.id, name: l.name, text: p.text, did: true, label: l.label, ...(l.label === STADIUM ? {} : { power: true, ...(/^Pok[ée]mon Power|^Poke-Power/.test(l.label) ? { pokePower: true } : {}) }), ...(l.endsTurn && !turnGoesOn(l.name, e.seat, t) ? { ends: true } : {}) })
  if (l.use === 'once') t.use(once(p)); if (l.oncePerName) t.use(sort(e, p)); if (l.perGame) t.mean(e.seat, l.perGame)
  t.say(e.seat, l.label === STADIUM ? `uses ${name}` : `: ${name} uses ${l.name}`); e.told = true; t.act(card, { kind: 'ability', name: l.name, text: p.text }, e); const look = p.line.label === STADIUM ? [] : stoppers(t, card.id); if (look.length) t.say(e.seat, `: look at ${look.join(' and ')}, whose text may not allow that`)
  const steps = unwrap(l.steps!), cancels = l.label === 'Poke-Power' ? powerCancels(e, t) : []
  if (cancels.length) {
    const other = opponents(e, t)[0]; let branch: Step[] = []
    for (const opt of [...cancels].reverse()) branch = [{ do: 'may', text: opt.text, steps: [...opt.cost, { do: 'prevent power', name: opt.name, ...(opt.mark ? { mark: opt.mark } : {}), ...(opt.play ? { card: opt.card, seat: opt.seat } : {}) }], otherwise: branch } as Step]
    e.todo.unshift(...entries(e.seat, l.cost ?? []), ...entries(other, branch), { as: e.seat, step: { do: 'if', test: { not: { cancelled: true } } as Test, steps, else: prevented(steps) } })
  } else e.todo.unshift(...entries(e.seat, l.cost ?? []), ...entries(e.seat, steps))
  if (l.label !== 'Poke-Power') return
  // Poke-Bodies and Abilities that happen after an opponent's Poke-Power are done once it has done its part.
  const before = { seat: e.seat, card: e.card, name: e.name, power: e.power }, after: Entry[] = []
  for (const from of t.all()) {
    if (from.holder === card.holder || from.under || from.on) continue
    for (const q of text(t, from).lines) {
      if (q.kind !== 'ability' || q.when !== 'power' || !q.steps?.length) continue
      if (hushed(from, q.label, q.name, false, t) || q.notSpecial && (q.notSpecial === 'turned' ? TURNED : SPECIAL).some(w => t.has(from, w))) continue
      if (q.needs && !holdsTrue({ ...blank(from.holder, from, q.name, 0), by: from.id, that: card.id }, q.needs, t)) continue
      if (q.oncePerName) { const key = `${from.holder} ${q.name}`; if (t.used(key)) continue; t.use(key) }
      const steps = put(put(q.steps, 'that', { who: 'one', id: card.id }), 'this', { who: 'one', id: from.id })
      after.push({ as: from.holder, step: { do: 'source', card: from.id, seat: from.holder, power: true, name: q.name } }, ...entries(from.holder, steps))
    }
  }
  if (after.length) e.todo.push(...after, { as: before.seat, step: { do: 'source', card: before.card, seat: before.seat, ...(before.power ? { power: true as const } : {}), name: before.name } })
}

// ---- Retreating.
/** How much Energy it takes the Active Pokémon to retreat, with all that changes it. */
function fare(e: Effect, t: PlayTable): number {
  const [c] = targets(e, { who: 'this' }, t); if (!c || e.free) return 0
  const l = lasting(e, c, t, ['free retreat', 'retreat costs', 'retreat changes']).map(q => q.effect), fixed = l.find(q => q.rule === 'retreat costs'), n = (q: Lasting) => ('n' in q && typeof q.n === 'number' ? q.n : 0); if (l.some(q => q.rule === 'free retreat')) return 0
  return Math.max(0, (fixed ? n(fixed) : Number(field(withCopy(t, c, t.print(c)), 'retreat cost')) || 0) + l.reduce((k, q) => k + (q.rule === 'retreat changes' ? n(q) : 0), 0))
}
/** Begins to take the Active Pokémon back, or says why it cannot. */
export function retreat(seat: number, first: number, free: boolean, t: PlayTable): Effect | string {
  const mons = t.mons(seat), c = mons.find(m => m.slot === 'active')?.card; if (!c) return 'You have no Active Pokémon'; if (mons.length < 2) return 'You have no Pokémon on your Bench'
  if (isDown(t, c) && !revealDown(c, t)) return { ...blank(seat, c, plain(t, c), first), by: c.id, stays: true, todo: [] }
  const name = plain(t, c), e: Effect = { ...blank(seat, c, name, first), by: c.id, free, text: 'It goes to the Bench, and another one takes its place.', todo: [{ as: seat, step: { do: 'retreat' } }] }; if (free) return e
  if (t.used(`${seat} retreat`)) return 'You have retreated this turn already'
  for (const w of ['asleep', 'paralyzed']) if (t.has(c, w) && !anyway(c, 'retreat', t)) return `${name} is ${w[0].toUpperCase()}${w.slice(1)} and can't retreat`
  const stop = lasting(e, c, t).find(q => q.effect.rule === 'no retreat'); if (stop) return `${name} can't retreat, because of ${stop.why}`
  // Texts that are not read may make it cheaper, so they are named.
  const n = fare(e, t), look = [...new Set(t.all().filter(q => !q.under && (!q.on || q.on === c.id) && text(t, q).lines.some((l, i) => l.kind === 'manual' && /retreat/i.test(linesOf(t, q)[i]) && !/^\[/.test(linesOf(t, q)[i]))).map(q => plain(t, q)))]
  if (unitsOn(t, c, true).length < n) return `It takes ${n} Energy to retreat ${name}, and it has less${look.length ? `. Look at ${look.join(' and ')}, whose text may change that` : ''}`
  if (look.length) t.say(seat, `: look at ${look.join(' and ')}, whose text may change how ${name} retreats`)
  return e
}
