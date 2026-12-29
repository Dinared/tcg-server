import { Grammar, type Slots } from '../../server/rules/grammar.ts'

/**
 * Turns the text of Pokémon cards into data that rules can work with. Nothing is guessed: a line is understood as a whole,
 * or it comes back as `manual` and the players do it by hand.
 */

/** Whose something is. `them` is the player an effect is about, inside `by`. */
export type Who = 'you' | 'opponent' | 'them' | 'both'
export type Special = 'asleep' | 'burned' | 'confused' | 'paralyzed' | 'poisoned'
export interface Kind {
  is: 'card' | 'pokemon' | 'energy' | 'trainer' | 'supporter' | 'item' | 'tool' | 'stadium'
  /** Letter of an Energy type, such as G. */
  type?: string; stage?: 'basic' | 'evolution' | 'stage1' | 'stage2'; tag?: string; basic?: true; special?: true; maxHp?: number; evolvesFrom?: 'this'; /** Whose Pokémon it is by its name: how the name begins. */ whose?: string; /** What it is called beside its stage, such as Ancient. */ trait?: string; /** Not of this type. */ unlike?: string; /** It has this in its name. */ titled?: string; /** It has an Ability, or not. */ able?: boolean; /** It has a Rule Box, or not. */ box?: boolean; /** It has an attack with this name. */ knows?: string; /** It has the name of the one whose text it is. */ same?: true; /** It has this name. */ named?: string; /** It has Special Energy attached. */ fed?: true; /** None of these. */ but?: Kind[]
}
/** How many cards to take, and which ones: any of the kinds in `of`. Going to several Pokémon, each gets that many. */
export interface Pick { n: number | 'all' | 'any'; upTo?: true; of: Kind[]; /** No two of the same type. */ apart?: true }
/** Pokémon in play. `pick` is how many are chosen; `spread` shares something out among them in any way. */
export type Mon = ({ who: 'attached' } & Partial<Kind>) | { who: 'this' | 'defending' | 'attacking' | /** What the condition before is about. */ 'it' | /** The one that something was attached to just now. */ 'that' | /** The one that was just switched to the Bench. */ 'moved' | /** The one that was switched in just now. Only while a text is read. */ 'new' } | { who: 'one'; id: string } | ({ side: Who; at?: 'active' | 'bench'; pick?: number | 'all'; spread?: true } & Partial<Kind> & { damaged?: true; /** Without any damage. */ whole?: true; /** Of one of these kinds. */ of?: Kind[]; /** Not the one that was named before. */ other?: true; /** Not the one whose text it is. */ not?: 'this'; /** With Energy attached to it, of any type or this one. */ powered?: string; /** Not those with the same name as the one whose text it is. */ except?: 'namesakes'; /** Only those. */ only?: 'namesakes'; /** With this condition. */ sick?: Special; /** With so many HP left, or fewer. */ left?: number; /** Fewer than `pick` will do. */ upTo?: true; /** It can take so much damage and is still there. */ bears?: number })
export type Count =
  | { count: 'heads' } | { count: 'energy'; on: Mon; type?: string; /** Beyond what the attack costs. */ extra?: true } | { count: 'counters'; on: Mon } | { count: 'retreat'; on: Mon } | { /** Special Conditions they have. */ count: 'conditions'; on: Mon } | { /** Different types of them. */ count: 'types'; on: Mon } | { /** Tools attached, or cards of Special Energy. */ count: 'tools'; on: Mon; special?: true }
  | { count: 'pokemon'; which: Mon } | { count: 'prizes'; takenBy: Who } | { count: 'cards'; zone: Place; of: Kind } | { /** Cards that were discarded for it just now, also from a deck. */ count: 'discarded'; of?: Kind } | { /** In the hand that was just revealed. */ count: 'found'; of: Kind } | { /** Damage from an attack in the turn before. */ count: 'taken' } | { /** Prize cards that they still have. */ count: 'prizes left' } | { /** Damage counters until so many HP are left. */ count: 'hp over'; on: Mon; hp: number }
export type Amount = number | { each: number; per: Count; plus?: number }
export interface Place { zone: 'deck' | 'hand' | 'discard' | 'bench' | 'top' | 'bottom' | 'lost'; who: Who }
export type Test =
  | { /** So many heads, or more. */ heads: number; least?: true } | { /** The attack did damage. */ struck: true } | { /** So many cards in their deck, or fewer. */ deck: number }
  | { coins: 'heads' | 'tails' | 'all heads' | 'all tails' | 'any tails' | 'one heads' } | { /** It is their first turn. */ early: true; /** And somebody else began. */ second?: true } | { did: true } | { used: true } | { /** Somebody of theirs was beaten in the turn before. */ lost: 'last turn'; /** Only by damage from an attack. */ attack?: true; of?: Kind } | { /** The one that this attack hit has no HP left. */ beaten: true } | { /** The Stadium in play has this name. */ ground: string } | { /** Pokémon with these names are in play on the same side. */ have: string[] }
  | { on: Mon; has: 'damage' | 'energy' | 'tool' | 'special energy' | 'condition' | Special; type?: string }
  | { both: Test[] } | { on: Mon; /** Special Energy besides the card whose text it is. */ others: true } | { /** So many cards somewhere, or more. */ cards: number; zone: Place; of: Kind } | { on: Mon; /** A card with this name is attached to it. */ stuck: string }
  | { on: Mon; is: Kind[] } | { on: Mon; at: 'active' | 'bench' } | { on: Mon; was: 'healed' | 'moved up' | /** By an attack in the turn before. */ 'hit' } | { not: Test } | { /** All of their Pokémon in play. */ all: Kind }
  | { on: Mon; hp: 'full' | number } | { on: Mon; counters: number; /** Or more. */ least?: true } | { on: Mon; /** How much Energy it has beside the opponent's Active Pokémon. */ fuel: 'less' | 'same' } | { on: Mon; units: number; type?: string } | { on: Mon; without: 'energy' | 'damage' } | { stadium: boolean; /** One of their own. */ mine?: true } | { /** So much Energy on all of theirs. */ energyInPlay: number; type?: string } | { /** So many cards in their hand. */ hand: number; who?: 'opponent'; /** Or fewer. */ most?: true; /** Or more. */ least?: true } | { /** So many Pokémon of theirs in play, or more. */ inPlay: number; of?: Kind; who?: 'opponent'; /** On the Bench. */ bench?: true } | { /** So many on their Bench, or fewer. */ benched: number } | { extraEnergy: number; type?: string } | { prizes: Who; atMost: number; exactly?: true } | { prizes: 'you are behind' } | { hands: 'equal' | 'more' } | { played: Kind }
/** Something that stays true for a while, or as long as a card is in play. */
export type Lasting =
  | { rule: 'no healing' | 'no retreat' | 'no attack' | 'no weakness' | 'no conditions' | 'free retreat' | 'evolves at once' | 'attacks need heads' | 'prevent on heads'; on: Mon; /** Only these conditions. */ which?: Special[]; /** Only this one. */ attack?: string; /** Those that it has go away. */ cure?: true }
  | { rule: 'takes less' | 'deals less'; on: Mon; n: Amount; /** Only from the opponent. */ foe?: true; from?: Kind[]; /** The card is discarded after that. */ once?: true }
  | { rule: 'retreat costs' | /** More, or less if it is negative. */ 'retreat changes'; on: Mon; n: Amount }
  | { rule: 'deals more'; on: Mon; n: Amount; to?: Mon; attack?: string }
  | { rule: 'prevent'; on: Mon; what: 'damage' | 'effects' | 'all'; /** Only so much damage, or less. */ most?: number; /** Only so much damage, or more. */ least?: number; /** Only from the opponent's Pokémon, of one of these kinds if there are any. */ from?: Kind[]; foe?: true }
  | { rule: 'hp changes' | /** Whatever is printed. */ 'hp becomes'; on: Mon; n: Amount }
  /** Instead of being beaten by an attack it has so many HP left. */
  | { rule: 'survives'; on: Mon; hp: number; /** Only from full HP. */ full?: true; coin?: true; foe?: true; /** The card is discarded after that. */ once?: true }
  /** So many Prize cards more or fewer for one that is beaten. */
  | { rule: 'prizes'; on: Mon; n: number | 'none'; /** Only by damage from an attack. */ attack?: true; /** Only an attack of the one whose text it is. */ mine?: true; foe?: true; from?: Kind[]; coin?: true }
  /** Has no abilities of these labels, but for one with this name and for these kinds. */
  | { rule: 'no abilities'; on: Mon; labels: string[]; but?: string; unless?: Kind[]; /** Only those that beat their own Pokémon. */ fatal?: true } | { /** Abilities of the opponent do nothing to it. */ rule: 'no ability effects'; on: Mon }
  | { rule: 'types' | 'weakness is' | /** All that is attached. */ 'energy is'; on: Mon; types: string[]; /** Besides those it has. */ also?: true; /** That of the Energy that was just attached. */ same?: true; /** How often Weakness counts. */ x?: number }
  | { /** More, or less if it is negative. */ rule: 'cost changes'; on: Mon; n: Amount; attack?: string; /** Only Energy of this type. */ type?: string } | { /** What the one that is hit has does not count. */ rule: 'ignores effects'; on: Mon } | { /** So many damage counters for whoever hits it. */ rule: 'strikes back'; on: Mon; n: number }
  | { /** So many damage counters when the turn ends. */ rule: 'hurts later'; on: Mon; n: number } | { /** Its attack can be used a second time. */ rule: 'attacks twice'; on: Mon; /** Or another one. */ any?: true } | { /** Also in the first turn of all. */ rule: 'attacks at once'; on: Mon }
  | { rule: 'cannot play'; who: Who; of: Kind[] } | { /** What Tools say counts for nothing. */ rule: 'no tools' }
  | { /** Its attacks, or this one, need no Energy. */ rule: 'costs nothing'; on: Mon; attack?: string } | { /** So many Tools can be attached to it. */ rule: 'tools'; on: Mon; n: number }
  | { /** What the opponent plays from the hand does nothing to it. */ rule: 'no card effects'; on: Mon; of: Kind[] }
  | { /** It can use attacks of these Pokémon, of cards in the discard pile, or of its earlier stages. */ rule: 'borrows'; on: Mon; from: Mon[]; pile?: Kind[]; stages?: true; /** Those on the card whose text it is. */ own?: true }
export type Step =
  | { do: 'flip'; coins: Amount | 'until tails' } | { /** For one Pokémon after the other, which is `that` in the steps. */ do: 'each'; on: Mon; steps: Step[] }
  | { do: 'if'; test: Test; steps: Step[] } | { do: 'may'; steps: Step[] } | { do: 'by'; who: 'opponent' | 'each'; steps: Step[] }
  | { do: 'choose'; n: number; orMore?: true; of: Step[][]; /** What to call them, if the card has no list. */ names?: string[] } | { /** So many times. */ do: 'repeat'; n: Amount; steps: Step[] }
  /** Changes what the attack does to the Active Pokémon: instead of, or on top of, the printed damage. */
  | { do: 'base' | 'more' | 'less'; n: Amount; most?: number } | { do: 'nothing' }
  | { do: 'damage'; n: Amount; to: Mon; /** Weakness and Resistance count only for the Active Pokémon. */ bench?: 'plain' }
  | { do: 'ignore'; what: ('weakness' | 'resistance' | 'effects')[] }
  | { do: 'heal'; n: number | 'all' | 'damage done'; on: Mon } | { do: 'counters'; n: Amount; on: Mon }
  | { do: 'condition'; which: Special[] | 'chosen'; on: Mon; /** Damage counters between turns, if not the usual ones. */ counters?: number } | { do: 'cure'; on: Mon; /** Only one of them, which is chosen. */ one?: true }
  | { do: 'draw'; n: Amount; /** So many instead if this is true. */ or?: { if: Test; n: Amount } } | { do: 'draw up to'; n: Amount; or?: { if: Test; n: Amount } } | { do: 'end turn' }
  | { do: 'take'; take: Pick[]; from: Place | 'looked'; reveal?: true; to: Place | Mon; /** Not what was discarded for it. */ old?: true; /** All there are, without a choice. */ every?: true } | { /** Puts the top cards of a deck back in any order. */ do: 'arrange'; top: number; of: Who } | { do: 'look'; top: number; of: Who } | { do: 'rest'; to: 'shuffle' | 'discard' | 'hand' | 'bottom'; mixed?: true }
  | { /** Chosen cards of the deck come to its top, and the others are shuffled. */ do: 'stack'; take: Pick[] } | { /** A card of the hand and the top card of the deck change places. */ do: 'trade top' } | { /** The top stage goes away, and the one below is there again. */ do: 'devolve'; on: Mon; to: 'hand' | 'deck' } | { /** The card itself, from where its ability is used. */ do: 'come'; to: 'bench' | 'bottom' | 'hand' }
  | { do: 'shuffle'; who: Who } | { do: 'shuffle in'; from: Place; take?: Pick[]; /** Shuffled by themselves, under the deck. */ bottom?: true } | { do: 'reveal'; hand: Who }
  | { do: 'discard'; take: Pick[]; from: Place; random?: true; /** Chosen from a hand that was revealed. */ seen?: true; into?: 'deck' | 'bottom' } | { do: 'mill'; n: Amount; who: Who } | { do: 'discard hand'; who: Who } | { do: 'strip'; take: Pick[]; from: Mon; /** Without it the attack cannot be used. */ cost?: true; /** Before the damage. */ first?: true } | { do: 'move energy'; take: Pick[]; from: Mon; to: Mon }
  | { do: 'pick up'; take: Mon | Pick[]; from?: Mon; to: Place; /** What is attached to it is discarded. */ alone?: true }
  | { /** Discards the card whose text it is. */ do: 'shed' }
  | { do: 'discard stadium' } | { do: 'switch'; who: Who; /** Who chooses the new Active Pokémon. */ by: Who; what?: 'this' | /** It goes to the Active Spot itself. */ 'this up'; /** Which ones can come to the Active Spot, and which can leave it. */ of?: Kind; out?: Kind; except?: 'namesakes'; left?: number }
  | { /** Another card from the deck takes its place, with all that is on it. */ do: 'exchange'; take: Pick[] }
  | { do: 'move counters'; n: number | 'any' | 'all'; upTo?: true; from: Mon; to: Mon } | { do: 'knock out'; on: Mon }
  | { /** Uses an attack of another one as this one. */ do: 'copy'; from: Mon } | { /** One of its attacks cannot be used. */ do: 'forbid'; on: Mon; until: 'your next turn' | "opponent's next turn" }
  | { do: 'evolve'; on: Mon; from: 'deck' | 'hand'; /** Only by one of these. */ of?: Kind; /** Not in the first turn, and not one that came into play this turn. */ late?: true; /** Only by the card with this name, whatever it evolves from. */ by?: string } | { do: 'skip stage' }
  | { do: 'lasting'; until: /** The place where it is. */ 'it leaves' | 'your next turn' | "opponent's next turn" | 'end of turn'; effect: Lasting }
export type Trigger = 'evolve' | 'bench' | 'damaged' | /** From the Bench to the Active Spot. */ 'front' | /** Between turns. */ 'checkup' | /** Energy was attached from the hand. */ 'fed' | /** Knocked Out by an attack of the opponent. */ 'beaten'
/** One line of a card. */
export type Line =
  | { kind: 'attack'; name: string; cost: string[]; damage?: { n: number; op?: '+' | 'x' | '-' }; needs?: Test; steps: Step[]; gx?: true; /** Once in a game, together with all others of this kind. */ vstar?: true; /** Also from the Bench. */ bench?: true }
  | { kind: 'ability'; label: string; name: string; use?: 'once' | 'often'; /** It is used from there, and not in play. */ from?: 'discard' | 'hand'; /** Works by itself, or may be used, when this happens. */ when?: Trigger; /** Who attached it, and what. */ fed?: { by: 'you' | 'opponent'; /** To any of their Pokémon, which is `that` in the steps. */ any?: true; of: Kind[] }; needs?: Test; cost?: Step[]; steps?: Step[]; always?: Lasting; /** And this as well. */ also?: Lasting[]; /** Not with a Special Condition, or only not with one that turns the card. */ notSpecial?: true | 'turned'; /** Only in the first turn of its player. */ first?: true; /** Once in a game, together with all others of this kind. */ perGame?: 'vstar'; oncePerName?: true; /** Together with all others that have this in their names. */ shares?: string; /** Using it ends the turn, whatever came of it. */ endsTurn?: true }
  | { kind: 'play'; /** Has to be done to play the card at all. */ cost?: Step[]; steps: Step[]; /** Only then can it be played. */ needs?: Test } | { kind: 'stadium'; /** Each player once in their turn: `you` is whoever uses it. */ use: 'once'; needs?: Test; cost?: Step[]; steps: Step[]; endsTurn?: true } | { kind: 'always'; needs?: Test; effect: Lasting; also?: Lasting[] } | { /** Between turns. */ kind: 'checkup'; needs?: Test; steps: Step[] } | { /** What a Tool does when its Pokémon is damaged in the Active Spot by an attack of the opponent. */ kind: 'damaged'; on: Mon; steps: Step[] }
  /** What an attached card says beside that, one sentence after the other. */
  | { kind: 'several'; parts: Line[] } | { /** The Energy it provides: for each the letters it can be, or `*`. The last of these that is true counts. */ kind: 'provides'; units: string[]; needs?: Test }
  | { /** When it is attached from the hand. */ kind: 'attached'; at?: 'active' | 'bench'; /** Only to one of these. */ to?: Kind; steps: Step[] } | { /** What it can be attached to. */ kind: 'only'; of: Kind[] } | { /** When it is discarded. */ kind: 'leaves'; after: 'your turn' | "opponent's turn" }
  | { /** When its Pokémon is Knocked Out by an attack of the opponent. */ kind: 'beaten'; on: Mon; needs?: Test; steps: Step[] }
  /** The small print, which every card of a kind has. */
  | { kind: 'rule'; rule: 'supporter' | 'items' | 'stadium' | 'tool' | 'one tool' | 'ace spec' | 'mega ends turn' | 'one gx' | 'bench is safe' | 'inherits' | 'star' | 'prism star' | 'unown' | 'any number' | 'one in deck' } | { kind: 'rule'; rule: 'prizes'; n: number } | { kind: 'rule'; rule: 'types'; types: string[] }
  | { kind: 'manual'; text: string; why: 'unknown' | 'ambiguous' | 'odd'; /** The part that no wording fits. */ rest: string }

const g = new Grammar(), NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** For rules that only pass on what one of several others read. */
const pass = (s: Slots) => ('x' in s ? s.x : true)
const say = (rule: string, wordings: string | string[], build: (s: Slots) => unknown = pass) => g.add(rule, wordings, build)
const step = (wordings: string | string[], build: (s: Slots) => Step | undefined) => say('step', wordings, build)
const yes = <T extends object>(on: unknown, o: T): T | Record<string, never> => (on ? o : {})

/** Whether the data holds something, wherever it is. */
const holds = (v: unknown, is: (o: Slots) => boolean): boolean => !!v && typeof v === 'object' && (is(v as Slots) || Object.values(v).some(q => holds(q, is)))
/** Something that is done to the hand of the opponent, and not by them. */
const TAKES = (o: Slots) => o.do === 'discard' && !o.random && (o.from as Slots).who === 'opponent'
/** After a hand was shown, whoever discards from it chooses. */
const shown = (v: any): any => (!v || typeof v !== 'object' ? v : Array.isArray(v) ? v.map(shown) : TAKES(v) ? { ...v, seen: true } : Object.fromEntries(Object.entries(v).map(([k, q]) => [k, shown(q)])))

// ---- Words
g.sign('n', /\d+/, m => Number(m[0]))
g.sign('n', new RegExp(`(?:${NUMBERS.join('|')})\\b`, 'i'), m => NUMBERS.indexOf(m[0].toLowerCase()))
g.sign('type', /\[([GRWLPFDMYNC])\]/, m => m[1])
/** Names of attacks: every word begins with a capital letter, except small ones in between. */
g.sign('name', /[A-Z][\w'-]*(?: (?:of|the|and|in|to|a|[A-Z][\w'-]*))*(?<=[A-Z][\w'-]*)/, m => m[0])
say('own', 'your', () => 'you'); say('own', "your opponent's", () => 'opponent'); say('own', 'their', () => 'them')
say('side', 'your', () => 'you'); say('side', "your opponent's", () => 'opponent')
for (const w of ['Asleep', 'Burned', 'Confused', 'Paralyzed', 'Poisoned']) say('special', w, () => w.toLowerCase())
say('specials', '{a:special}', s => [s.a]); say('specials', '{a:special} and {b:special}', s => [s.a, s.b]); say('specials', '{a:special}, {b:special}, and {c:special}', s => [s.a, s.b, s.c])

// ---- Kinds of card
say('stage', 'Basic', () => 'basic'); say('stage', '<Evolution|Evolved>', () => 'evolution'); say('stage', 'Stage 1', () => 'stage1'); say('stage', 'Stage 2', () => 'stage2')
g.sign('tag', /(ex|V|VMAX|VSTAR)(?![\w-])/, m => m[1]); g.sign('dashTag', /-(ex|EX|GX)(?!\w)/, m => m[1])
/** Pokémon, as a kind. */
g.sign('whose', /(?!Pokemon|Basic|Benched|Active|Stage|Evolution)[A-Z][\w.]*(?: (?!Pokemon)[A-Z][\w.]*)*'s(?= )/, m => m[0])
for (const w of ['Ancient', 'Future', 'Tera', 'Single Strike', 'Rapid Strike', 'Fusion Strike', 'Ultra Beast']) say('trait', w, () => w); say('trait', 'Team Plasma', () => 'Plasma')
say('pk', '<{stage:stage} |><{trait:trait} |><{whose:whose} |><{type:type} |non-{unlike:type} |>Pokemon<{tag:dashTag}| {tag:tag}|>', s => ({ is: 'pokemon', stage: s.stage, trait: s.trait, type: s.type, tag: s.tag, whose: s.whose, unlike: s.unlike }))
say('pk', 'Mega Evolution Pokemon ex', () => ({ is: 'pokemon', trait: 'Mega', tag: 'ex' }))
say('kind', 'card<s|>', () => ({ is: 'card' }))
say('kind', '{x:pk}< card| cards|>')
say('quality', '<with|that <has|have>> an Ability', () => ({ able: true })); say('quality', '<with|that <has|have>> a Rule Box', () => ({ box: true })); say('quality', "<that <doesn't|don't> have|without> a Rule Box", () => ({ box: false })); say('quality', 'that <has|have> the {a:name} attack', s => ({ knows: s.a }))
g.sign('quoted', /''([^']+)''/, m => m[1]); say('titled', 'that <has|have> {w:quoted} in <its|their|your> name', s => ({ titled: s.w })); for (const [words, is] of [['Supporter', 'supporter'], ['Item', 'item'], ['Stadium', 'stadium']] as const) say('kind', `${words}< card| cards|> {t:titled}`, s => ({ is, ...s.t })); say('kind', '{p:pk} {t:titled}', s => ({ ...s.p, ...s.t }))
say('kind', 'Evolution card<s|>', () => ({ is: 'pokemon', stage: 'evolution' })); say('kinds', '{a:type} or {b:type} Pokemon', s => [s.a, s.b].map(type => ({ is: 'pokemon', type })))
say('kind', '{p:pk} {q:quality}', s => ({ ...s.p, ...s.q })); say('kind', '{p:pk} with {n:n} HP or less', s => ({ ...s.p, maxHp: s.n }))
say('kind', 'card<s|> that evolve<s|> from this Pokemon', () => ({ is: 'pokemon', evolvesFrom: 'this' }))
say('basicness', 'basic', () => ({ basic: true })); say('basicness', 'Special', () => ({ special: true }))
say('energy', '<{b:basicness} |><{type:type} |>Energy< card| cards|>', s => ({ is: 'energy', type: s.type, ...s.b }))
say('kind', '{x:energy}')
for (const [words, is] of [['Trainer', 'trainer'], ['Supporter', 'supporter'], ['Item', 'item'], ['<Pokemon Tool|Pokemon Tools>', 'tool'], ['Stadium', 'stadium']] as const) say('kind', `${words}< card| cards|>`, () => ({ is }))
say('kind', 'other card<s|>', () => ({ is: 'card' })); say('kind', '{t:trait} card<s|>', s => ({ is: 'card', trait: s.t }))
say('kinds', '{a:kind}', s => [s.a]); say('kinds', '{a:kind} or <a |an |>{b:kind}', s => (s.a.but ? undefined : [s.a, s.b]))
say('kinds', '<{b:basicness} |>{x:type} or {y:type} Energy< card| cards|>', s => [s.x, s.y].map(type => ({ is: 'energy', type, ...s.b })))

// ---- How many of them
say('pick', 'a<n|> {of:kinds}', s => ({ n: 1, of: s.of })); say('pick', '<up to {upTo:n}|{n:n}> {of:kinds}', s => ({ n: s.upTo ?? s.n, ...yes(s.upTo, { upTo: true }), of: s.of }))
say('pick', 'any {n:n} {of:kinds}', s => ({ n: s.n, of: s.of })); say('picks', '{a:pick}, {b:pick}, and {c:pick}', s => [s.a, s.b, s.c]); say('pick', ['any <number|amount> of {of:kinds}'], s => ({ n: 'any', of: s.of })); say('pick', 'all {of:kinds}', s => ({ n: 'all', of: s.of }))
say('pick', '<up to {upTo:n}|{n:n}> in any combination of {a:kind} and {b:kind}', s => ({ n: s.upTo ?? s.n, ...yes(s.upTo, { upTo: true }), of: [s.a, s.b] }))
say('pick', '<up to {upTo:n}|{n:n}> this Pokemon', s => ({ n: s.upTo ?? s.n, ...yes(s.upTo, { upTo: true }), of: [{ is: 'pokemon', same: true }] })); say('pick', 'another card', () => ({ n: 1, of: [{ is: 'card' }] })); say('picks', '{a:pick}', s => [s.a]); say('picks', '{a:pick} and {b:pick}', s => [s.a, s.b])

// ---- Pokémon in play
say('mon', ['this Pokemon'], () => ({ who: 'this' })); say('mon', 'the Defending Pokemon', () => ({ who: 'defending' })); say('mon', 'the Attacking Pokemon', () => ({ who: 'attacking' }))
say('mon', '{side:side} Active {p:pk}', s => { const { is: _, ...kind } = s.p; return { side: s.side, at: 'active', ...kind } })
const some = (s: Slots, more: object) => { const { is: _, ...kind } = s.p; return { side: s.side, ...yes(s.b, { at: 'bench' }), ...kind, ...more } }
say('benched', 'Benched ', () => true)
say('mon', '{n:n} of {side:side} <{b:benched}|>{p:pk}', s => some(s, { pick: s.n }))
say('mon', '<each|all> of {side:side} <{b:benched}|>{p:pk}', s => some(s, { pick: 'all' }))
say('mon', 'each of {n:n} of {side:side} <{b:benched}|>{p:pk}', s => some(s, { pick: s.n })); say('mon', "each Pokemon (both yours and your opponent's)", () => ({ side: 'both', pick: 'all' })); say('mon', '<both|each> Active {p:pk}', s => some({ ...s, side: 'both' }, { at: 'active' })); say('mon', '<each|1> of your Active Pokemon', () => ({ side: 'you', at: 'active' })); say('mon', 'the {n:named} this card is attached to', s => ({ who: 'attached', named: s.n })); say('mon', 'the {p:pk} <that |>this card is attached to', s => { const { is: _, ...kind } = s.p; return { who: 'attached', ...kind } })
say('mon', '{n:n} of {side:side} <{b:benched}|>{p:pk} that <has|have> any damage counters on <it|them>', s => some(s, { pick: s.n, damaged: true })); say('mon', 'each of {side:side} <{b:benched}|>{p:pk} that has any damage counters on it', s => some(s, { pick: 'all', damaged: true }))
say('mon', 'another of your <{b:benched}|>Pokemon', s => ({ side: 'you', ...yes(s.b, { at: 'bench' }), pick: 1, other: true }))
say('mon', '{n:n} of {side:side} <{b:benched}|>{p:pk} that has {h:n} HP or less remaining', s => some(s, { pick: s.n, left: s.h }))
say('mon', "each Pokemon that has an Ability (both yours and your opponent's), except any this Pokemon", () => ({ side: 'both', pick: 'all', able: true, except: 'namesakes' }))
say('spread', '{side:side} <{b:benched}|>{p:pk} in any way you like', s => some(s, { spread: true }))
say('mon', '<{n:n} of |>your other <{b:benched}|>{p:pk}', s => some({ ...s, side: 'you' }, { pick: s.n ?? 'all', not: 'this' })); say('mon', 'that Pokemon', () => ({ who: 'that' })); say('mon', 'the new Active Pokemon', () => ({ who: 'new' })); say('mon', 'the Pokemon you moved to your Bench', () => ({ who: 'moved' }))
say('mon', '<{n:n}|each{all:yes}> of {side:side} <{b:benched}|>{p:pk} that has any <{t:type} |>Energy attached< to it|>', s => some(s, { pick: s.n ?? 'all', powered: s.t ?? 'C' }))
/** Where an attached card may go. */
say('to', '{x:mon}'); say('to', '{x:spread}')

// ---- Amounts
say('count', 'heads', () => ({ count: 'heads' }))
say('count', '<{type:type} |>Energy< card|> attached to {on:mon}', s => ({ count: 'energy', on: s.on, type: s.type }))
say('count', ['damage counter on {on:mon}', 'damage counter already on {on:mon}'], s => ({ count: 'counters', on: s.on }))
say('count', "[C] in {on:mon}'s Retreat Cost", s => ({ count: 'retreat', on: s.on }))
say('count', '{p:pk} <in play|on your Bench> (both yours and your opponent\'s)', () => undefined)
say('count', 'of {side:side} <{b:benched}|>{p:pk}< in play|>', s => ({ count: 'pokemon', which: some(s, {}) }))
say('count', 'Benched Pokemon (both yours and your opponent\'s)', () => ({ count: 'pokemon', which: { side: 'both', at: 'bench' } }))
say('count', 'Prize card your opponent has taken', () => ({ count: 'prizes', takenBy: 'opponent' })); say('count', 'Prize card you have taken', () => ({ count: 'prizes', takenBy: 'you' }))
say('count', '{of:kind} in {who:own} <hand{hand:yes}|discard pile>', s => ({ count: 'cards', zone: { zone: s.hand ? 'hand' : 'discard', who: s.who }, of: s.of }))
say('count', 'of {side:side} <{b:benched}|>{p:pk}< in play|> {q:quality}', s => ({ count: 'pokemon', which: some({ ...s, p: { ...s.p, ...s.q } }, {}) })); say('count', '{p:pk} in {who:own} discard pile {q:quality}', s => ({ count: 'cards', zone: { zone: 'discard', who: s.who }, of: { ...s.p, ...s.q } }))
say('named', '{n:called}', s => (/Pokemon|Stadium|Energy|Tool|Supporter|Trainer|Item|Prize|Rule Box|Ultra Beast|^(Ancient|Future|Basic|Special|Benched)\b/.test(s.n) ? undefined : s.n)); say('count', '{n:named}< card|> in {who:own} discard pile', s => ({ count: 'cards', zone: { zone: 'discard', who: s.who }, of: { is: 'card', named: s.n } })); say('count', 'of <your|their> remaining Prize cards', () => ({ count: 'prizes left' })); say('count', 'of your this Pokemon in play', () => ({ count: 'pokemon', which: { side: 'you', only: 'namesakes' } }))
say('count', '{p:pk} you have in play', s => ({ count: 'pokemon', which: some({ ...s, side: 'you' }, {}) })); say('count', '{of:kind} you discarded in this way', s => ({ count: 'discarded', ...yes(s.of.is !== 'card' || s.of.trait || s.of.named, { of: s.of }) })); say('number', '{of:energy} you discarded< in this way|>', s => ({ count: 'discarded', of: s.of })); say('count', '{of:kind} you find there', s => ({ count: 'found', of: s.of }))
say('yes', '', () => true)
/** The same in the plural, as in "times the number of". */
say('number', '<{type:type} |>Energy< card<s|>|> attached to {on:mon}', s => ({ count: 'energy', on: s.on, type: s.type }))
say('number', 'heads', () => ({ count: 'heads' })); say('number', 'damage counters on {on:mon}', s => ({ count: 'counters', on: s.on }))

// ---- What an attack does
const each = (s: Slots): Amount => ({ each: s.n, per: s.c })
/** Older cards repeat the printed damage: "does 30 damage plus 10 more damage". `printed` is compared with it later. */
const printed = (n: unknown, st: Step): Step => (n === undefined ? st : { ...st, printed: n } as unknown as Step)
say('does', '<this attack |>does')
step(['{x:does} {n:n} damage', 'this attack does {n:n} damage instead'], s => ({ do: 'base', n: s.n }))
step(['{x:does} {n:n} damage times the <number|amount> of {c:number}', '{x:does} {n:n} damage for each {c:count}'], s => ({ do: 'base', n: each(s) }))
step(['{x:does} <{base:n} damage plus |>{n:n} more damage'], s => printed(s.base, { do: 'more', n: s.n }))
step(['{x:does} <{base:n} damage plus |>{n:n} more damage for each {c:count}', '{x:does} <{base:n} damage plus |>{n:n} more damage times the <number|amount> of {c:number}'], s => printed(s.base, { do: 'more', n: each(s) }))
step(['{x:does} {n:n} less damage for each {c:count}', '{x:does} {base:n} damage minus {n:n} damage for each {c:count}'], s => printed(s.base, { do: 'less', n: each(s) }))
step("{x:does} <{base:n} damage plus |>{n:n} more damage for each <{type:type} |>Energy attached to this Pokemon but not used to pay for this attack's Energy cost. You can't add more than {most:n} damage in this way", s => printed(s.base, { do: 'more', n: { each: s.n, per: { count: 'energy', on: { who: 'this' }, type: s.type, extra: true } }, most: s.most }))
step(['do {n:n} more damage', 'have this attack do {n:n} more damage'], s => ({ do: 'more', n: s.n }))
step('{x:does} nothing', () => ({ do: 'nothing' }))
step('{x:does} {n:n} damage to {to:mon} for each {c:count}', s => ({ do: 'damage', n: each(s), to: s.to })); step('this attack does that much more damage', () => ({ do: 'more', n: { each: 1, per: { count: 'taken' } } }))
step(['{x:does} {n:n} damage to {to:mon}', '<this attack|this Pokemon> <also |>does {n:n} damage to {to:mon}'], s => ({ do: 'damage', n: s.n, to: s.to }))
step('this Pokemon <also |>does {n:n} damage to itself', s => ({ do: 'damage', n: s.n, to: { who: 'this' } }))
step("this attack's damage <isn't|is not> affected by {what:ignored}", s => ({ do: 'ignore', what: s.what }))
say('foe', "<your opponent's Active Pokemon|the Defending Pokemon|that Pokemon|those Pokemon>")
say('ignored', 'Weakness', () => ['weakness']); say('ignored', 'Resistance', () => ['resistance']); say('ignored', 'Weakness or Resistance', () => ['weakness', 'resistance'])
say('ignored', '<any |any other >effects on {x:foe}', () => ['effects'])
say('ignored', ['Weakness or Resistance, or by any <other |>effects on {x:foe}', 'Weakness, Resistance, <Poke-Powers, Poke-Bodies, |>or any other effects on {x:foe}'], () => ['weakness', 'resistance', 'effects'])
say('ignored', 'Resistance, <Poke-Powers, Poke-Bodies, |>or any other effects on {x:foe}', () => ['resistance', 'effects'])

// ---- Damage, healing and conditions
/** Several things for the same Pokémon, which is chosen once. */
const same = (on: Mon, steps: Step[]): Step => ({ do: 'each', on, steps }), THAT: Mon = { who: 'that' }
step(['heal {n:n} damage and remove all Special Conditions from {on:mon}', 'heal {n:n} damage from {on:mon}, and it recovers from all Special Conditions'], s => same(s.on, [{ do: 'heal', n: s.n, on: THAT }, { do: 'cure', on: THAT }]))
step('heal {n:n} damage from your Active {p:pk} that has {k:n} or more Energy attached', s => ({ do: 'if', test: { on: { side: 'you', at: 'active' }, units: s.k }, steps: [{ do: 'heal', n: s.n, on: some({ ...s, side: 'you' }, { at: 'active' }) as unknown as Mon }] }))
step('heal {n:n} damage from {on:mon}', s => ({ do: 'heal', n: s.n, on: s.on })); step('heal from this Pokemon the same amount of damage you did to {x:foe}', () => ({ do: 'heal', n: 'damage done', on: { who: 'this' } })); step('heal all damage from {on:mon}', s => ({ do: 'heal', n: 'all', on: s.on }))
step('remove {n:n} damage counter<s|> from {on:mon} (remove 1 damage counter if <that|a> Pokemon has only 1)', s => ({ do: 'heal', n: s.n * 10, on: s.on })); step('remove {n:n} damage counter<s|> from {on:mon}', s => ({ do: 'heal', n: s.n * 10, on: s.on })); step('remove all damage counters from {on:mon}', s => ({ do: 'heal', n: 'all', on: s.on }))
step('<put|place> {n:n} damage counter<s|> on {on:to}', s => ({ do: 'counters', n: s.n, on: s.on }))
step('<put|place> {n:n} damage counter<s|> on {on:to} for each {c:count}', s => ({ do: 'counters', n: each(s), on: s.on })); step('put damage counters on {on:mon} until its remaining HP is {n:n}', s => ({ do: 'counters', n: { each: 1, per: { count: 'hp over', on: s.on, hp: s.n } }, on: s.on }))
step('{on:mon} <is|are> now {which:specials}', s => ({ do: 'condition', which: s.which, on: s.on })); step('make {on:mon} {which:specials}', s => ({ do: 'condition', which: s.which, on: s.on }))
step("choose a Special Condition. {on:mon} is now affected by that Special Condition", s => ({ do: 'condition', which: 'chosen', on: s.on }))
const worse = (s: Slots, usual: Record<string, number>): Step | undefined => (usual[s.which] === s.usual ? { do: 'condition', which: [s.which], on: s.on, counters: s.n } : undefined)
step(['{on:mon} is now {which:special}. put {n:n} damage counters instead of {usual:n} on <that Pokemon|the Defending Pokemon> between turns', '{on:mon} is now {which:special}. during Pokemon Checkup, put {n:n} damage counters on that Pokemon instead of {usual:n}'], s => worse(s, { poisoned: 1, burned: 2 }))
step('leave {on:mon} {which:specials}', s => ({ do: 'condition', which: s.which, on: s.on }))
step('choose {n:n} of your opponent\'s <{b:benched}|>Pokemon and put {k:n} damage counter<s|> on each of them', s => ({ do: 'counters', n: s.k, on: { side: 'opponent', ...yes(s.b, { at: 'bench' }), pick: s.n } }))
step('move <{n:n}|a{one:yes}|up to {up:n}|any number of{any:yes}|all{all:yes}> damage counter<s|> from {from:mon} to {to:mon}', s => ({ do: 'move counters', n: s.any ? 'any' : s.all ? 'all' : s.n ?? s.up ?? 1, ...yes(s.up, { upTo: true }), from: s.from, to: s.to }))
step(['{on:mon} is Knocked Out', 'Knock Out {on:mon}'], s => ({ do: 'knock out', on: s.on })); step('it is Knocked Out', () => ({ do: 'knock out', on: { who: 'it' } })); step('heal {n:n} damage from it', s => ({ do: 'heal', n: s.n, on: { who: 'it' } }))
step("choose 1 of {from:mon}'s attacks and use it as this attack", s => ({ do: 'copy', from: s.from })); step("choose 1 of {side:side} <{b:benched}|>{p:pk}'s attacks and use it as this attack", s => ({ do: 'copy', from: some(s, {}) }))
step('remove all Special Conditions from it', () => ({ do: 'cure', on: { who: 'it' } })); step('remove all Special Conditions <affecting|affected> {on:mon}', s => ({ do: 'cure', on: s.on }))
step(['{on:mon} recovers from all Special Conditions', 'remove all Special Conditions from {on:mon}'], s => ({ do: 'cure', on: s.on }))

// ---- Cards
/** "To each of your Pokemon" is the same thing for one after the other. */
const one4all = (s: any, key: string): Step => (s[key].pick === 'all' ? { do: 'each', on: s[key], steps: [{ ...s, [key]: { who: 'that' } }] } : s)
say('deck', '{x:own} deck'); say('hand', '{x:own} hand'); say('pile', '{x:own} discard pile')
say('place', '{who:hand}', s => ({ zone: 'hand', who: s.who })); say('place', '{who:pile}', s => ({ zone: 'discard', who: s.who })); say('place', '{who:deck}', s => ({ zone: 'deck', who: s.who }))
say('into', 'into {who:hand}', s => ({ zone: 'hand', who: s.who })); say('into', 'onto {who:own} Bench', s => ({ zone: 'bench', who: s.who })); say('into', 'on top of {who:deck}', s => ({ zone: 'top', who: s.who })); say('into', 'on the bottom of {who:deck}', s => ({ zone: 'bottom', who: s.who }))
step('draw<s|> <a card|{n:n} card<s|>>', s => ({ do: 'draw', n: s.n ?? 1 })); step('draw<s|> {n:n} cards for each {c:count}', s => ({ do: 'draw', n: each(s) })); const THEIRS: Count = { count: 'cards', zone: { zone: 'hand', who: 'opponent' }, of: { is: 'card' } }
step(["draw a number of cards equal to the number of cards in your opponent's hand", "count the number of cards in your opponent's hand and draw that many cards"], () => ({ do: 'draw', n: { each: 1, per: THEIRS } })); step('draw cards until you have {n:n} more card<s|> in your hand than your opponent', s => ({ do: 'draw up to', n: { each: 1, per: THEIRS, plus: s.n } }))
step('draw {n:n} more card<s|>', s => ({ do: 'draw', n: s.n })); step('draw cards until you have {n:n} cards in your hand instead', s => ({ do: 'draw up to', n: s.n, instead: true }) as unknown as Step); step('draw {n:n} card<s|> instead', s => ({ do: 'draw', n: s.n, instead: true }) as unknown as Step); step('draw<s|> a card for each {c:count}', s => ({ do: 'draw', n: { each: 1, per: s.c } })); step('draw<s|> cards until <you|they> have {n:n} cards in <your|their> hand', s => ({ do: 'draw up to', n: s.n }))
say('it', '<it|them>'); say('shown', '<reveal {x:it}|show {x:it} to your opponent>', () => true)
step(['search<es|> {who:deck} for {take:picks}<, {r:shown},|> and put {x:it} {to:into}', 'search<es|> {who:deck} for {take:picks}, put {x:it} {to:into}'], s => ({ do: 'take', take: s.take, from: { zone: 'deck', who: s.who }, ...yes(s.r, { reveal: true }), to: s.to }))
step('attach <a |an |>{a:energy}, <a |an |>{b:energy}, or 1 of each from {from:place} to {to:spread}', s => ({ do: 'take', take: [s.a, s.b].map(k => ({ n: 1, upTo: true, of: [k] })), from: s.from, to: s.to }))
step('discard {who:mon} and all attached cards', s => (s.who.side === 'you' ? { do: 'pick up', take: s.who, to: { zone: 'discard', who: 'you' } } : undefined)); step('discard this Pokemon and all <attached cards|cards attached to it>', () => ({ do: 'pick up', take: { who: 'this' }, to: { zone: 'discard', who: 'you' } }))
step('move any amount of <{type:type} |>Energy from your other Pokemon to <it|this Pokemon>', s => ({ do: 'move energy', take: [{ n: 'any', of: [{ is: 'energy', type: s.type }] }], from: { side: 'you', pick: 'all', not: 'this' }, to: { who: 'this' } }))
step('search {who:deck} for {take:picks} and attach {x:it} to {to:to}', s => ({ do: 'take', take: s.take, from: { zone: 'deck', who: s.who }, to: s.to }))
step('search your deck for a card that evolves from this Pokemon and put it onto this Pokemon to evolve it', () => ({ do: 'evolve', on: { who: 'this' }, from: 'deck' }))
g.sign('called', /[A-Z][\w.'é-]*(?: [A-Z][\w.'é-]*)*/, m => m[0])
step('put {by:called} from your hand onto this Pokemon (this counts as evolving this Pokemon)', s => ({ do: 'evolve', on: { who: 'this' }, from: 'hand', by: s.by }))
step('reveal {take:picks} <from|in> your hand and put {x:it} <into|on top of> your deck', s => ({ do: 'take', take: s.take, from: { zone: 'hand', who: 'you' }, reveal: true, to: { zone: 'top', who: 'you' } })); step('put up to {n:n} of them into your hand', s => ({ do: 'take', take: [{ n: s.n, upTo: true, of: [{ is: 'card' }] }], from: 'looked', to: { zone: 'hand', who: 'you' } }))
step('put<s|> {take:picks} from your hand on the bottom of your deck in any order', s => ({ do: 'take', take: s.take, from: { zone: 'hand', who: 'you' }, to: { zone: 'bottom', who: 'you' } })); step('put<s|> {take:picks} from {from:place} {to:into}', s => ({ do: 'take', take: s.take, from: s.from, to: s.to })); step('attach {take:picks} from {from:place} to {to:to}', s => one4all({ do: 'take', take: s.take, from: s.from, to: s.to }, 'to'))
step('look at the top {n:n} cards of {who:deck}', s => ({ do: 'look', top: s.n, of: s.who })); step('look at the top card of {who:deck}', s => ({ do: 'look', top: 1, of: s.who }))
step('put {n:n} of them into your hand', s => ({ do: 'take', take: [{ n: s.n, of: [{ is: 'card' }] }], from: 'looked', to: { zone: 'hand', who: 'you' } }))
step('reveal {take:picks} you find there<,|> and put {x:it} into your hand', s => ({ do: 'take', take: s.take, from: 'looked', reveal: true, to: { zone: 'hand', who: 'you' } }))
step('put {take:picks} you find there onto your Bench', s => ({ do: 'take', take: s.take, from: 'looked', to: { zone: 'bench', who: 'you' } })); step('attach {take:picks} you find there to {to:to}', s => ({ do: 'take', take: s.take, from: 'looked', to: s.to }))
step('draw cards until you have as many cards in your hand as you have {p:pk} in play', s => ({ do: 'draw up to', n: { each: 1, per: { count: 'pokemon', which: some({ ...s, side: 'you' }, {}) } } }))
step('search your deck for a card that evolves from {on:mon} and put it onto that Pokemon< to evolve it|>', s => (s.on.who === 'this' ? undefined : { do: 'evolve', on: s.on, from: 'deck' }))
step('search {who:pile} for {take:picks}<, {r:shown},|> and put {x:it} {to:into}', s => ({ do: 'take', take: s.take, from: { zone: 'discard', who: s.who }, ...yes(s.r, { reveal: true }), to: s.to })); step('your turn ends', () => ({ do: 'end turn' }))
step('shuffle<s|> {who:deck}', s => ({ do: 'shuffle', who: s.who }))
step('shuffle<s|> their hand into their deck', () => ({ do: 'shuffle in', from: { zone: 'hand', who: 'them' } })); step('shuffle your hand into your deck', () => ({ do: 'shuffle in', from: { zone: 'hand', who: 'you' } }))
step('shuffle<s|> <their hand and put<s|> it on the bottom of their deck>', () => ({ do: 'shuffle in', from: { zone: 'hand', who: 'them' }, bottom: true })); step('shuffle your hand and put it on the bottom of your deck', () => ({ do: 'shuffle in', from: { zone: 'hand', who: 'you' }, bottom: true }))
step('shuffle {take:picks} from your hand into your deck', s => ({ do: 'shuffle in', from: { zone: 'hand', who: 'you' }, take: s.take })); step('shuffle {take:picks} from your discard pile into your deck', s => ({ do: 'shuffle in', from: { zone: 'discard', who: 'you' }, take: s.take }))
step('reveal<s|> {who:hand}', s => ({ do: 'reveal', hand: s.who }))
step(['discard<s|> {take:picks} from {who:hand}'], s => ({ do: 'discard', take: s.take, from: { zone: 'hand', who: s.who } })); step('discard<s|> your hand', () => ({ do: 'discard hand', who: 'you' }))
step('discard a random card from {who:hand}', s => ({ do: 'discard', take: [{ n: 1, of: [{ is: 'card' }] }], from: { zone: 'hand', who: s.who }, random: true }))
step('discard the top <card|{n:n} cards> of {who:deck}', s => ({ do: 'mill', n: s.n ?? 1, who: s.who }))
say('energies', '{a:pick}', s => (s.a.of.every((k: Kind) => k.is === 'energy' || k.is === 'tool') ? [s.a] : undefined))
step('discard {take:energies} <from|attached to> {from:mon}', s => (s.take[0].n === 'all' ? { do: 'strip', take: s.take, from: s.from } : one4all({ do: 'strip', take: s.take, from: s.from }, 'from'))); step('discard {take:energies} from <among |>your <{b:benched}|>{p:pk}', s => ({ do: 'strip', take: s.take, from: some({ ...s, side: 'you' }, { pick: 'all' }) }))
step('discard {take:energies} attached to {from:mon} in order to use this attack', s => ({ do: 'strip', take: s.take, from: s.from, cost: true }))
step('before doing damage, discard {take:energies} from {from:mon}', s => ({ do: 'strip', take: s.take, from: s.from, first: true }))
step(['<put|return> {who:mon} and all <attached cards|cards attached to it> <in|>to your {z:back}', 'shuffle {who:mon} and all <attached cards|cards attached to it> into your {z:deckWord}'], s => ({ do: 'pick up', take: s.who, to: { zone: s.z, who: 'you' } })); say('deckWord', 'deck', () => 'deck'); say('back', 'hand', () => 'hand')
step('put {take:energies} attached to {from:mon} into {who:hand}', s => ({ do: 'pick up', take: s.take, from: s.from, to: { zone: 'hand', who: s.who === 'them' && s.from.side === 'opponent' ? 'opponent' : s.who } })); step('put {take:energies} attached to {from:mon} on top of their deck', s => (s.from.side === 'opponent' ? { do: 'pick up', take: s.take, from: s.from, to: { zone: 'top', who: 'opponent' } } : undefined)); step('discard that card', () => ({ do: 'rest', to: 'discard' })); step('switch it with 1 of your Benched Pokemon', () => ({ do: 'switch', who: 'you', by: 'you', what: 'this', it: true }) as unknown as Step)
step('shuffle {take:energies} <attached to|from> {from:mon} into your deck', s => ({ do: 'pick up', take: s.take, from: s.from, to: { zone: 'deck', who: 'you' } })); step('move {take:energies} <from|attached to> {from:mon} to {to:mon}', s => (s.from.pick === 1 && s.take[0].n !== 1 ? { do: 'each', on: s.from, steps: [{ do: 'move energy', take: s.take, from: { who: 'that' }, to: s.to }] } : { do: 'move energy', take: s.take, from: s.from, to: s.to })); step('move {take:energies} from your {b:benched}Pokemon to {to:mon}', s => ({ do: 'move energy', take: s.take, from: { side: 'you', at: 'bench', pick: 'all' }, to: s.to }))
step("choose {take:energies} attached to Pokemon (yours or your opponent's) and discard {x:it}", s => ({ do: 'strip', take: s.take, from: { side: 'both', pick: 'all' } })); step('choose {n:n} Energy card<s|> attached to {from:mon} and discard {x:it}', s => ({ do: 'strip', take: [{ n: s.n, of: [{ is: 'energy' }] }], from: s.from }))
step('discard a Pokemon Tool and a Special Energy from {from:mon}', s => same(s.from, [{ is: 'tool' }, { is: 'energy', special: true }].map(k => ({ do: 'strip', take: [{ n: 1, of: [k as Kind] }], from: THAT }))))
step(['discard <a|any> Stadium< card|> in play', 'discard that Stadium'], () => ({ do: 'discard stadium' }))
/** Undefined if it is every Pokémon. */
const only = (p: Slots) => { const l = Object.entries(p).filter(([k, v]) => k !== 'is' && v !== undefined); return l.length ? Object.fromEntries(l) as unknown as Kind : undefined }
step('switch 1 of your Active Pokemon with 1 of your Benched Pokemon', () => ({ do: 'switch', who: 'you', by: 'you' })); step('switch this Pokemon with 1 of your Benched {p:pk}', s => ({ do: 'switch', who: 'you', by: 'you', what: 'this', of: only(s.p) })); step('switch your Active {o:pk} with 1 of your Benched {p:pk}', s => ({ do: 'switch', who: 'you', by: 'you', of: only(s.p), out: only(s.o) }))
step(["switch 1 of your opponent's Benched {p:pk} with their Active Pokemon", "switch in 1 of your opponent's Benched {p:pk} to the Active Spot"], s => ({ do: 'switch', who: 'opponent', by: 'you', of: only(s.p) }))
step('switch 1 of your Benched {p:pk}, except any this Pokemon, with your Active Pokemon', s => ({ do: 'switch', who: 'you', by: 'you', of: only(s.p), except: 'namesakes' }))
step("switch in 1 of your opponent's Benched {p:pk} that has {n:n} HP or less remaining to the Active Spot", s => ({ do: 'switch', who: 'opponent', by: 'you', of: only(s.p), left: s.n }))
step(['your opponent chooses 1 of their Benched Pokemon and switches it with their Active Pokemon', 'your opponent switches <their Active Pokemon|the Defending Pokemon> with 1 of their Benched Pokemon', "switch out your opponent's Active Pokemon to the Bench. (Your opponent chooses the new Active Pokemon.)"], () => ({ do: 'switch', who: 'opponent', by: 'opponent' }))
step('have your opponent switch <their Active Pokemon|the Defending Pokemon> with 1 of their Benched Pokemon', () => ({ do: 'switch', who: 'opponent', by: 'opponent' })); step('have your opponent reveal their hand', () => ({ do: 'reveal', hand: 'opponent' }))
step('switch <it|this Pokemon> with your Active Pokemon', () => ({ do: 'switch', who: 'you', by: 'you', what: 'this up' }))
// Older printings leave out some of it, but all are played as the newest one says.
const LEAP = "choose 1 of your Basic Pokemon in play. If you have a", LATE = ". You can't use this card during your first turn or on a Basic Pokemon that was put into play this turn", COUNTS = '. (This counts as evolving that Pokemon.)'
step([
  `${LEAP} Stage 2 card in your hand that evolves from that Pokemon, put that card onto the Basic Pokemon to evolve it, skipping the Stage 1${LATE}`, `${LEAP} Stage 2 card in your hand that evolves from that Pokemon, put that card onto the Basic Pokemon to evolve it${LATE}`,
  `${LEAP} Stage 2 card in your hand that evolves from that Pokemon, put that card on the Basic Pokemon${COUNTS}${LATE.slice(1)}`, `${LEAP} Stage 1 or Stage 2 card that evolves from that Pokemon <in|is> your hand, put that card on the Basic Pokemon${COUNTS}`,
  `${LEAP} Stage 1 or Stage 2 card that evolves from that Pokemon in your hand, put that card on the Basic Pokemon${COUNTS} (If you choose a Stage 2 Pokemon in your hand, put that Pokemon on the Basic Pokemon instead of on a Stage 1 Pokemon.)`,
], () => ({ do: 'skip stage' }))

// ---- What stays for a while
const lasts = (wordings: string | string[], build: (s: Slots) => Lasting | undefined) => say('lasting', wordings, build)
lasts("{on:mon} can't retreat", s => ({ rule: 'no retreat', on: s.on })); lasts("{on:mon} can't <attack|use attacks>", s => ({ rule: 'no attack', on: s.on })); lasts("{on:mon} can't use {attack:name}", s => ({ rule: 'no attack', on: s.on, attack: s.attack }))
lasts(["{on:mon} <can't be affected by any Special Conditions>"], s => ({ rule: 'no conditions', on: s.on })); lasts('{on:mon} <has|have> no Weakness', s => ({ rule: 'no weakness', on: s.on })); lasts('{on:mon} <has|have> no Retreat Cost', s => ({ rule: 'free retreat', on: s.on }))
lasts(['<this Pokemon|it> can evolve during <your first turn or |>the turn you play it', 'if you go second, this Pokemon can evolve during your first turn', 'you may play this card from your hand to evolve a Pokemon during your first turn or the turn you play that Pokemon'], () => ({ rule: 'evolves at once', on: { who: 'this' } }))
lasts("the attacks of the Pokemon this card is attached to do {n:n} more damage to {to:mon} (before applying Weakness and Resistance)", s => ({ rule: 'deals more', on: { who: 'attached' }, n: s.n, to: s.to }))
lasts(['{on:mon} takes {n:n} less damage from attacks (after applying Weakness and Resistance)', 'any damage done to {on:mon} by attacks is reduced by {n:n} (after applying Weakness and Resistance)'], s => ({ rule: 'takes less', on: s.on, n: s.n }))
lasts(["{on:mon}'s attacks do {n:n} less damage (before applying Weakness and Resistance)", 'attacks used by {on:mon} do {n:n} less damage (before applying Weakness and Resistance)', 'any damage done by attacks from {on:mon} is reduced by {n:n} (before applying Weakness and Resistance)'], s => ({ rule: 'deals less', on: s.on, n: s.n }))
lasts("this Pokemon's {attack:name} attack does {n:n} more damage (before applying Weakness and Resistance)", s => ({ rule: 'deals more', on: { who: 'this' }, n: s.n, attack: s.attack }))
lasts("your <{type:type} |>Pokemon's attacks do {n:n} more damage to {to:mon} (before applying Weakness and Resistance)", s => ({ rule: 'deals more', on: { side: 'you', type: s.type }, n: s.n, to: s.to }))
lasts(['prevent all damage done to {on:mon} by attacks', 'prevent all damage done to {on:mon} by attacks (both yours and your opponent\'s)'], s => ({ rule: 'prevent', on: s.on, what: 'damage' }))
lasts('prevent all effects of <attacks|an attack>, including damage, done to {on:mon}', s => ({ rule: 'prevent', on: s.on, what: 'all' })); lasts('prevent all damage from and effects of attacks done to {on:mon}', s => ({ rule: 'prevent', on: s.on, what: 'all' }))
lasts('prevent all damage done to {on:mon} by {a:attacks}', s => (s.a.foe || s.a.from ? { rule: 'prevent', on: s.on, what: 'damage', ...s.a } : undefined))
lasts(["prevent all effects of attacks from your opponent's Pokemon done to {on:mon}. (Damage is not an effect.)", "prevent all effects of attacks used by your opponent's Pokemon done to {on:mon}. (Damage is not an effect.)"], s => ({ rule: 'prevent', on: s.on, what: 'effects', foe: true }))
lasts("<they|your opponent> can't play any {of:kinds} from their hand", s => ({ rule: 'cannot play', who: 'opponent', of: s.of }))
say('until', "your opponent's next turn", () => "opponent's next turn"); say('until', 'your next turn', () => 'your next turn')
step(['during {until:until}, {effect:passive}', '{effect:passive} during {until:until}'], s => ({ do: 'lasting', until: s.until, effect: s.effect }))
step(["if {on:mon} tries to attack during your opponent's next turn, your opponent flips a coin. If tails, that attack does nothing", "during your opponent's next turn, if {on:mon} tries to <attack|use an attack>, your opponent flips a coin. If tails, that attack <doesn't happen|does nothing>"], s => ({ do: 'lasting', until: "opponent's next turn", effect: { rule: 'attacks need heads', on: s.on } }))
step("prevent all damage done to {on:mon} during your opponent's next turn. (Any other effects of attacks still happen.)", s => ({ do: 'lasting', until: "opponent's next turn", effect: { rule: 'prevent', on: s.on, what: 'damage' } }))
lasts("if {on:mon} is damaged by an attack< (even if <it|this Pokemon> is Knocked Out)|>, put {n:n} damage counter<s|> on the Attacking Pokemon", s => ({ rule: 'strikes back', on: s.on, n: s.n }))
step("if {on:theirs} is Knocked Out by damage from this attack, take {n:n} more Prize card<s|>", s => ({ do: 'lasting', until: 'end of turn', effect: { rule: 'prizes', on: s.on, n: s.n, attack: true, mine: true } }))
step("at the end of your opponent's next turn, put {n:n} damage counter<s|> on {on:mon}", s => ({ do: 'lasting', until: "opponent's next turn", effect: { rule: 'hurts later', on: s.on, n: s.n } }))
step("this Pokemon can't use {attack:name} again until it leaves the Active Spot", s => ({ do: 'lasting', until: 'it leaves', effect: { rule: 'no attack', on: { who: 'this' }, attack: s.attack } }))
step("this Pokemon's type is {t:type} until the end of your turn", s => ({ do: 'lasting', until: 'end of turn', effect: { rule: 'types', on: { who: 'this' }, types: [s.t] } }))
step("this Pokemon's type (color) becomes the same as <that|the> <type of Energy|Energy card type> until the end of the turn", () => ({ do: 'lasting', until: 'end of turn', effect: { rule: 'types', on: { who: 'this' }, types: [], same: true } }))
step('{effect:passive} until the end of {until:until}', s => ({ do: 'lasting', until: s.until, effect: s.effect }))
step('during this turn, {effect:passive}', s => ({ do: 'lasting', until: 'end of turn', effect: s.effect }))

// What is true as long as something is in play. It can be about many Pokémon, also about those that come later.
say('on', '{x:mon}'); say('on', '{x:group}'); say('on', 'it', () => ({ who: 'it' })); say('poss', "{x:on}'s"); say('poss', 'its', () => ({ who: 'it' }))
say('group', '{side:side} <{b:benched}|>{p:pk}< in play|>', s => some(s, {})); say('group', '{side:side} <{b:benched}|>{p:pk} that <has|have> <any |><{t:type} |>Energy attached< to <it|them>|>', s => some(s, { powered: s.t ?? 'C' }))
say('group', 'all of {side:side} <{b:benched}|>{p:pk} that <has|have> <any |>Energy attached< to <it|them>|>', s => some(s, { powered: 'C' }))
say('group', '<each |all |>{p:pk}< in play|> (both yours and your opponent\'s)', s => some({ ...s, side: 'both' }, {}))
say('group', '<all of |each of |>your <{b:benched}|>{p:pk}< in play|>, except any this Pokemon<,|>', s => some({ ...s, side: 'you' }, { except: 'namesakes' }))
say('group', '{side:side} <{b:benched}|>{p:pk}< in play|> {q:quality}< in play|>', s => some({ ...s, p: { ...s.p, ...s.q } }, {})); say('group', '<each |all |>{p:pk} {q:quality}< in play|> (both yours and your opponent\'s)', s => some({ p: { ...s.p, ...s.q }, side: 'both' }, {}))
say('group', "<each |all |>{n:named} in play (both yours and your opponent's)", s => ({ side: 'both', named: s.n })); say('group', 'all of your {p:pk} that have {t:type} Energy attached', s => some({ ...s, side: 'you' }, { powered: s.t })); say('group', '{side:side} {p:pk} in play that have any damage counters on them', s => some(s, { damaged: true })); say('group', '<each |all |>{a:pk} and {b:pk} in play (both yours and your opponent\'s)', s => ({ side: 'both', of: [s.a, s.b] }))
g.sign('costs', /(?:\[C\])+/, m => m[0].length / 3); say('way', 'less', () => -1); say('way', 'more', () => 1)
say('pks', '{a:pk}', s => [s.a]); say('pks', '{a:pk} {q:quality}', s => [{ ...s.a, ...s.q }]); say('pks', '{a:pk} <and|or> {b:pk}', s => [s.a, s.b])
/** Whose attacks: anybody's, the opponent's, or only those of some kinds of Pokémon. */
say('attacks', "the attacks of your opponent's {k:pks}", s => narrow(s, { foe: true })); say('attacks', '<attacks|an attack>', () => ({})); say('attacks', "<your opponent's|the opponent's|an opponent's> attack<s|>", () => ({ foe: true })); const narrow = (s: Slots, more: object) => ({ ...more, ...yes(s.k.length > 1 || Object.values(s.k[0]).filter(q => q !== undefined).length > 1, { from: s.k }) })
say('attacks', "<attacks|an attack> <from|by> <your opponent's|the opponent's|an opponent's> {k:pks}", s => narrow(s, { foe: true })); say('attacks', '<attacks|an attack> <from|by> {k:pks}', s => narrow(s, {}))
say('attacks', "<attacks|an attack> <from|by> <|each of >your opponent's Pokemon that <has|have> <any |>Special Energy attached< to <it|them>|>", () => ({ foe: true, from: [{ is: 'pokemon', fed: true }] }))
const passive = (wordings: string | string[], build: (s: Slots) => Lasting | undefined) => say('passive', wordings, build), AFTER = ' (after applying Weakness and Resistance)', BEFORE = ' (before applying Weakness and Resistance)'
say('passive', '{x:lasting}'); const dup = (s: Slots) => s.on.who === undefined || s.on.who === 'it'
passive("Pokemon Tools attached to each Pokemon (both yours and your opponent's) have no effect", () => ({ rule: 'no tools' })); passive("{on:group} can't <attack|use attacks>", s => (s.on.side === 'you' ? { rule: 'no attack', on: s.on } : undefined)); passive("{on:group} recovers from all Special Conditions and can't be affected by any Special Conditions", s => ({ rule: 'no conditions', on: s.on, cure: true })); passive("damage from {on:poss} attacks isn't affected by any effects on your opponent's Active Pokemon", s => (s.on.side === 'you' ? { rule: 'ignores effects', on: s.on } : undefined))
say('group', "each Pokemon that has any Energy attached (both yours and your opponent's)", () => ({ side: 'both', powered: 'C' }))
passive("their {w:special} Pokemon can't retreat", s => ({ rule: 'no retreat', on: { side: 'opponent', sick: s.w } }))
passive('{on:group} <has|have> no Weakness', s => ({ rule: 'no weakness', on: s.on })); passive('if you go first, this Pokemon can use attacks during your first turn', () => ({ rule: 'attacks at once', on: { who: 'this' } }))
passive("this Pokemon may attack twice a turn. (If the first attack Knocks Out your opponent's Active Pokemon, you may attack again after your opponent chooses a new Active Pokemon.)", () => ({ rule: 'attacks twice', on: { who: 'this' }, any: true }))
passive('{on:group} <has|have> no Retreat Cost', s => ({ rule: 'free retreat', on: s.on })); passive('has no Weakness', () => ({ rule: 'no weakness', on: { who: 'it' } })); passive(`do {n:n} more damage to {to:target}${BEFORE}`, s => ({ rule: 'deals more', on: { who: 'it' }, n: s.n, to: s.to }))
passive("{on:mon} recovers from all Special Conditions<,|> and can't be affected by any Special Conditions", s => ({ rule: 'no conditions', on: s.on, cure: true })); passive("recovers from all Special Conditions<,|> and can't be affected by any Special Conditions", () => ({ rule: 'no conditions', on: { who: 'it' }, cure: true }))
passive('<the |>attacks <of|used by> {on:on} cost {t:type} {way:way}', s => (s.t === 'C' ? undefined : { rule: 'cost changes', on: s.on, n: s.way, type: s.t })); passive('the attacks of {on:on} cost {n:costs} {way:way}', s => ({ rule: 'cost changes', on: s.on, n: s.n * s.way }))
passive('damage done by attacks to {on:on} is reduced by {n:n} (after applying Weakness and Resistance)', s => ({ rule: 'takes less', on: s.on, n: s.n })); passive('if {on:mon} attacks, the attack does {n:n} more damage to {to:target} (before applying Weakness and Resistance)', s => ({ rule: 'deals more', on: s.on, n: s.n, to: s.to }))
passive("{on:mon} can use the attack on this card. (You still need the necessary Energy to use this attack.)", s => ({ rule: 'borrows', on: s.on, from: [], own: true })); passive('{on:mon} can use any attack from its previous Evolutions. (You still need the necessary Energy to use each attack.)', s => (s.on.who !== 'attached' ? undefined : { rule: 'borrows', on: s.on, from: [], stages: true }))
passive('it has no Retreat Cost', () => ({ rule: 'free retreat', on: { who: 'it' } }))
passive(['the Retreat Cost of {on:on} is {n:costs} {way:way}', '{on:poss} Retreat Cost is {n:costs} {way:way}'], s => ({ rule: 'retreat changes', on: s.on, n: s.n * s.way }))
passive(['the Retreat Cost of {on:on} is {n:costs} {way:way} for each {c:count}', '{on:poss} Retreat Cost is {n:costs} {way:way} for each {c:count}'], s => ({ rule: 'retreat changes', on: s.on, n: { each: s.n * s.way, per: s.c } }))
passive('<you |>pay {n:costs} less to retreat {on:on}', s => ({ rule: 'retreat changes', on: s.on, n: -s.n })); passive(['the Retreat Cost <for|of> {on:on} is {n:n}', '{on:poss} Retreat Cost is {n:n}'], s => ({ rule: 'retreat costs', on: s.on, n: s.n }))
passive([`{on:on} take<s|> {n:n} less damage from {a:attacks}${AFTER}`, `<any |all |>damage done to {on:on} by {a:attacks} is reduced by {n:n}${AFTER}`, `all damage done by {a:attacks} to {on:on} is reduced by {n:n}${AFTER}`], s => ({ rule: 'takes less', on: s.on, n: s.n, ...s.a }))
say('target', "<your opponent's Active Pokemon|the Defending Pokemon>", () => ({ side: 'opponent', at: 'active' })); say('target', "your opponent's Active {p:pk}", s => { const { is: _, ...k } = s.p; return Object.values(k).some(q => q !== undefined) ? { side: 'opponent', at: 'active', ...k } : undefined }); say('target', "your opponent's Active {a:pk} and Active {b:pk}", s => ({ side: 'opponent', at: 'active', of: [s.a, s.b] })); say('target', "the opponent's Active Pokemon", () => ({ side: 'opponent', at: 'active' })); say('target', 'the Active Pokemon', () => ({ side: 'opponent', at: 'active' })); say('target', "your opponent's Active {a:pk} or Active {b:pk}", s => ({ side: 'opponent', at: 'active', of: [s.a, s.b] })); say('target', "your opponent's {p:pk}", s => some({ ...s, side: 'opponent' }, {}))
passive([`{on:poss} attacks do {n:n} more damage to {to:target}${BEFORE}`, `<the |>attacks used by {on:on} do {n:n} more damage to {to:target}${BEFORE}`, `<the |>attacks of {on:on} do {n:n} more damage to {to:target}${BEFORE}`, `{on:on} does {n:n} more damage to {to:target}${BEFORE}`, `the attacks it uses do {n:n} more damage to {to:target}${BEFORE}`], s => ({ rule: 'deals more', on: s.on ?? { who: 'it' }, n: s.n, to: s.to }))
passive([`{on:poss} attacks do {n:n} more damage to {to:target} for each {c:count}${BEFORE}`, `attacks used by {on:on} do {n:n} more damage to {to:target} for each {c:count}${BEFORE}`], s => ({ rule: 'deals more', on: s.on, n: each(s), to: s.to }))
passive([`your <{b:benched}|>{p:pk}'s attacks, except any this Pokemon, do {n:n} more damage to {to:target}${BEFORE}`], s => ({ rule: 'deals more', on: some({ ...s, side: 'you' }, { except: 'namesakes' }), n: s.n, to: s.to }))
passive([`your <{b:benched}|>{p:pk}'s attacks (excluding this Pokemon) do {n:n} more damage to {to:target}${BEFORE}`], s => ({ rule: 'deals more', on: some({ ...s, side: 'you' }, { except: 'namesakes' }), n: s.n, to: s.to }))
passive([`{on:poss} attacks do {n:n} less damage${BEFORE}`, `attacks used by {on:on} do {n:n} less damage${BEFORE}`], s => (dup(s) ? { rule: 'deals less', on: s.on, n: s.n } : undefined))
passive('prevent all damage done to {on:on} by {a:attacks}', s => ({ rule: 'prevent', on: s.on, what: 'damage', ...s.a })); passive('prevent all damage from {a:attacks} done to {on:on}', s => ({ rule: 'prevent', on: s.on, what: 'damage', ...s.a }))
passive(["prevent all damage from attacks done to {on:on} by your opponent's {k:pks}"], s => ({ rule: 'prevent', on: s.on, what: 'damage', foe: true, from: s.k }))
passive(["prevent all effects of attacks, including damage, done to {on:on} by <your opponent's |>{k:pks}"], s => ({ rule: 'prevent', on: s.on, what: 'all', from: s.k })); passive("prevent all damage from and effects of attacks from your opponent's {k:pks} done to {on:on}", s => ({ rule: 'prevent', on: s.on, what: 'all', from: s.k }))
passive("prevent all damage from and effects of attacks done to {on:on} by your opponent's Pokemon that <has|have> <any |>Special Energy attached< to <it|them>|>", s => ({ rule: 'prevent', on: s.on, what: 'all', foe: true, from: [{ is: 'pokemon', fed: true }] }))
passive("prevent all effects of attacks used by your opponent's Pokemon done to {on:on}. (Existing effects are not removed. Damage is not an effect.)", s => ({ rule: 'prevent', on: s.on, what: 'effects', foe: true }))
say('tools', 'Pokemon Tool<s| cards>'); passive('this Pokemon may have up to {n:n} {a:tools} attached to it', s => ({ rule: 'tools', on: { who: 'this' }, n: s.n }))
passive(["ignore all Energy in the attack cost<s|> of each of this Pokemon's attacks", "ignore all Energy in this Pokemon's attack costs", 'ignore all Energy in the costs of attacks used by this Pokemon', "ignore all Energy necessary to use this Pokemon's attacks", 'ignore all Energy in the cost of {attack:name} used by this Pokemon'], s => ({ rule: 'costs nothing', on: { who: 'this' }, attack: s.attack }))
passive('ignore all Energy in the attack costs of each of your {p:pk} in play that has the {a:name} attack', s => ({ rule: 'costs nothing', on: some({ p: s.p, side: 'you' }, { knows: s.a }) }))
say('handed', 'an Item card', () => [{ is: 'item' }]); say('handed', 'a Supporter card', () => [{ is: 'supporter' }]); say('handed', ['an Item or Supporter card', 'a Trainer card (excluding Pokemon Tools and Stadium cards)'], () => [{ is: 'item' }, { is: 'supporter' }])
passive('whenever your opponent plays {k:handed}< from their hand|>, prevent all effects of that card done to {on:on}', s => ({ rule: 'no card effects', on: s.on, of: s.k }))
say('owe', ' (You still need the necessary Energy to use each attack.)'); const lends = (wording: string, build: (s: Slots) => object) => passive(`${wording}.{o:owe}`, s => ({ rule: 'borrows', on: { who: 'this' }, from: [], ...build(s) }) as Lasting)
lends('each of your evolved Pokemon can use any attack from its previous Evolutions', () => ({ on: { side: 'you', stage: 'evolution' }, stages: true })); lends('this Pokemon can use the attacks of any of your <{b:benched}|>{p:pk}', s => ({ from: [some({ ...s, side: 'you' }, {})] }))
lends("this Pokemon can use the attacks of any {p:pk} in play (both yours and your opponent's)", s => ({ from: [some({ ...s, side: 'both' }, {})] })); lends('this Pokemon can use the attacks of any {p:pk} in your discard pile', s => ({ pile: [s.p] }))
lends('this Pokemon can use the attacks of any {p:pk} in your discard pile, except for Pokemon with a Rule Box< (Pokemon V, Pokemon-GX, etc. have Rule Boxes)|>', s => ({ pile: [{ ...s.p, box: false }] })); lends('this Pokemon can use the attacks of any {a:pk} or {b:pk} on your Bench or in your discard pile', s => ({ from: [s.a, s.b].map(p => some({ p, b: true, side: 'you' }, {})), pile: [s.a, s.b] }))
passive("prevent all effects of your opponent's attacks, except damage, done to {on:on}", s => ({ rule: 'prevent', on: s.on, what: 'effects', foe: true })); passive('prevent all effects of attacks, except damage, done to {on:on}', s => ({ rule: 'prevent', on: s.on, what: 'effects' }))
passive('if any damage is done to this Pokemon by attacks, flip a coin. If heads, prevent that damage', () => ({ rule: 'prevent on heads', on: { who: 'this' } }))
passive(['attacks used by {on:on} cost {n:costs} {way:way}< for each {c:count}|>', '{on:poss} attacks cost {n:costs} {way:way}< for each {c:count}|>'], s => ({ rule: 'cost changes', on: s.on, n: s.c ? { each: s.n * s.way, per: s.c } : s.n * s.way }))
passive(['{attack:name} used by this Pokemon costs {n:costs} {way:way}< for each {c:count}|>', "this Pokemon's {attack:name} attack costs {n:costs} {way:way}< for each {c:count}|>"], s => ({ rule: 'cost changes', on: { who: 'this' }, n: s.c ? { each: s.n * s.way, per: s.c } : s.n * s.way, attack: s.attack }))
passive("damage from attacks used by {on:mon} isn't affected by any effects on {x:foe}", s => ({ rule: 'ignores effects', on: s.on }))
passive(`{on:on} take<s|> {n:n} more damage from {a:attacks}${AFTER}`, s => ({ rule: 'takes less', on: s.on, n: -s.n, ...s.a }))
passive('prevent all damage done to {on:on} by {a:attacks} if that damage is {n:n} or <less|more{m:yes}>', s => ({ rule: 'prevent', on: s.on, what: 'damage', ...s.a, ...(s.m ? { least: s.n } : { most: s.n }) }))
say('both', "prevent all effects of your opponent's Pokemon's attacks and Abilities done to {on:on}. (Damage is not an effect.)", s => [{ rule: 'prevent', on: s.on, what: 'effects', foe: true }, { rule: 'no ability effects', on: s.on }])
g.sign('hpmod', /([+-]\d+) HP(?!\w)/, m => Number(m[1]))
passive('{on:on} get<s|> {n:hpmod}', s => ({ rule: 'hp changes', on: s.on, n: s.n })); passive('{on:on} get<s|> {n:hpmod} for each {c:count}', s => ({ rule: 'hp changes', on: s.on, n: each(s) })); passive('{on:on} get<s|> {n:hpmod} for each <{t:type} |>Energy< card|> attached to it', s => ('who' in s.on ? { rule: 'hp changes', on: s.on, n: { each: s.n, per: { count: 'energy', on: s.on, ...yes(s.t, { type: s.t }) } } } : undefined)); passive('{on:poss} maximum HP is <now |>{n:n}', s => ({ rule: 'hp becomes', on: s.on, n: s.n }))
say('blow', 'damage from an attack', () => ({})); say('blow', "<an opponent's attack|your opponent's attack|damage from an opponent's attack|damage from an attack from your opponent's Pokemon>", () => ({ foe: true }))
passive("if {on:mon} <{full:full} and |>would be Knocked Out by {b:blow}, <flip a coin. If heads, {coin:luck}|>{x:it} is not Knocked Out<,|> and its remaining HP become<s|> {n:n}< instead|>", s => ({ rule: 'survives', on: s.on, hp: s.n, ...yes(s.full, { full: true }), ...yes(s.coin, { coin: true }), ...s.b })); say('full', 'has full HP'); say('luck', ''); say('it', '<it|this Pokemon|that Pokemon>')
/** Who takes Prize cards, and how many more or fewer. */
say('fewer', "<that player|your opponent> takes {n:n} fewer Prize card<s|>< for it|>", s => -s.n); say('fewer', '<that player|your opponent> takes {n:n} more Prize card<s|>', s => s.n); say('fewer', "your opponent can't take any Prize cards for it", () => 'none')
say('killer', "<an opponent's attack|damage from an opponent's attack|damage from an attack from <the|your> opponent's Pokemon>", () => ({ attack: true, foe: true })); say('killer', "damage from an attack from your opponent's {k:pks}", s => (s.k.length > 1 || Object.values(s.k[0]).filter(q => q !== undefined).length > 1 ? { attack: true, foe: true, from: s.k } : undefined))
say('victim', '{x:on}', s => (typeof s.x.pick === 'number' ? undefined : s.x)); say('victim', '1 of your {p:pk}', s => some({ ...s, side: 'you' }, {})); say('victim', '<a|any> {p:pk} (<yours or your opponent\'s|both yours and your opponent\'s>)', s => some({ ...s, side: 'both' }, {}))
passive('<if|when|whenever> {on:victim} is Knocked Out by {k:killer}, {n:fewer}', s => ({ rule: 'prizes', on: s.on, n: s.n, ...s.k }))
say('theirs', "your opponent's {p:pk}", s => some({ ...s, side: 'opponent' }, {})); say('theirs', "your opponent's Active {p:pk}", s => ({ ...some({ ...s, side: 'opponent' }, {}), at: 'active' })); say('host', '<this Pokemon|the Pokemon this card is attached to>')
passive("if {on:theirs} is Knocked Out by damage from an attack <of|from|used by> {h:host}, take {n:n} more Prize card<s|>", s => ({ rule: 'prizes', on: s.on, n: s.n, attack: true, mine: true }))
passive("if {on:theirs} is Knocked Out by damage from an attack <of|from|used by> your {k:pk}, take {n:n} more Prize card<s|>", s => ({ rule: 'prizes', on: s.on, n: s.n, attack: true, from: [s.k] }))
passive("when {on:theirs} is Knocked Out, flip a coin. If heads, take {n:n} more Prize card<s|>", s => ({ rule: 'prizes', on: s.on, n: s.n, coin: true }))
// ---- What takes abilities away, and what makes something else of a Pokémon
say('silent', '{x:on}'); say('silent', "your opponent's {p:pk}<|, their hand, and their discard pile| in play, in their hand, and in their discard pile>", s => some({ ...s, side: 'opponent' }, {})); say('silent', "your opponent's {a:pk} and {b:pk} in play, in their hand, and in their discard pile", s => ({ side: 'opponent', of: [s.a, s.b] }))
say('silent', "each Pokemon in play, in each player's hand, and in each player's discard pile", () => ({ side: 'both' }))
say('but', '{k:pks}', s => ({ unless: s.k })); say('but', '{name:name}', s => (/Pokemon/.test(s.name) ? undefined : { but: s.name })); say('without', '<has|have> no Abilities'); say('without', "can't use <any |>Abilities")
passive(['{on:silent} {x:without}<, except for {b:but}|>', '{on:silent} {x:without} (except for {b:but})'], s => ({ rule: 'no abilities', on: s.on, labels: ['Ability'], ...s.b }))
say('labels', '<any |>Poke-Powers', () => ['Poke-Power']); say('labels', '<any |>Poke-Bodies', () => ['Poke-Body']); say('labels', '<any |>Poke-Powers or Poke-Bodies', () => ['Poke-Power', 'Poke-Body']); passive("{on:silent} can't use {l:labels}", s => ({ rule: 'no abilities', on: s.on, labels: s.l }))
passive("Pokemon in play (both yours and your opponent's) lose any Ability that requires the Pokemon using it to Knock Out itself", () => ({ rule: 'no abilities', on: { side: 'both' }, labels: ['Ability'], fatal: true }))
passive('ignore all Pokemon Powers other than {name:name}', s => ({ rule: 'no abilities', on: { side: 'both' }, labels: ['Pokemon Power'], but: s.name }))
passive("prevent all effects of <your opponent's Pokemon's |>Abilities <from your opponent's Pokemon |>done to {on:on}", s => ({ rule: 'no ability effects', on: s.on }))
say('typed', 'a {t:type} Pokemon', s => [s.t]); say('typed', '<both |>{a:type} and {b:type} type', s => [s.a, s.b]); say('typed', '{t:type} type', s => [s.t]); passive('{on:on} is <now |>{t:typed}', s => ({ rule: 'types', on: s.on, types: s.t })); passive('{on:group} is now a {t:type} Pokemon in addition to its existing types', s => ({ rule: 'types', on: s.on, types: [s.t], also: true })); say('group', 'each of your {p:pk} in play', s => some({ ...s, side: 'you' }, {}))
say('able', '<as long as this Pokemon is in play, |>it is {t:typed}.', s => ({ always: { rule: 'types', on: { who: 'this' }, types: s.t } }))
g.sign('times', /x(\d)(?!\d)/, m => Number(m[1])); passive('the Weakness of each of {on:theirsAll} is now {t:type}. (Apply Weakness as {n:times}.)', s => ({ rule: 'weakness is', on: s.on, types: [s.t], x: s.n })); say('theirsAll', "your opponent's {p:pk} in play", s => some({ ...s, side: 'opponent' }, {}))
passive('all Energy attached to {on:on} <is|are> {t:type} Energy instead of <its|their> usual type', s => ('who' in s.on ? { rule: 'energy is', on: s.on, types: [s.t] } : undefined))
say('anyOf', '{a:special}', s => [s.a]); say('anyOf', '{a:special} or {b:special}', s => [s.a, s.b]); say('anyOf', '{a:special}, {b:special}, or {c:special}', s => [s.a, s.b, s.c]); say('anyOf', '{a:special}, {b:special}, {c:special}, or {d:special}', s => [s.a, s.b, s.c, s.d])
passive("{on:on} can't <be|become> {which:anyOf}", s => ({ rule: 'no conditions', on: s.on, which: s.which })); passive("{on:group} can't be affected by any Special Conditions", s => ({ rule: 'no conditions', on: s.on })); passive("it can't be affected by any Special Conditions", () => ({ rule: 'no conditions', on: { who: 'it' } }))
/** "If this Pokemon has full HP, it takes less": puts in who "it" is. */
const meant = (needs: any, effect: Lasting): Lasting | undefined => { if (!('on' in effect) || !('who' in effect.on) || effect.on.who !== 'it') return effect; const { on } = ('not' in needs ? needs.not : needs) as { on?: Mon }; return on && 'who' in on && (on.who === 'this' || on.who === 'attached') ? { ...effect, on } as Lasting : undefined }
say('test', "{on:mon} doesn't have a Rule Box", s => ({ not: { on: s.on, is: [{ is: 'pokemon', box: true }] } })); say('test', "{on:mon} isn't <a |an |>{p:pk}", s => ({ not: { on: s.on, is: [s.p] } })); say('test', '{on:mon} has no Abilities', s => ({ not: { on: s.on, is: [{ is: 'pokemon', able: true }] } }))
const under = (s: Slots, key: string) => { const e = meant(s.needs, s.e); return e && { needs: s.needs, [key]: e } }
say('test', '{on:mon} has full HP', s => ({ on: s.on, hp: 'full' })); say('test', "{on:mon}'s remaining HP is {n:n} or less", s => ({ on: s.on, hp: s.n })); say('test', '{on:mon} has {n:n} or more <{type:type} |>Energy attached< to it|>', s => ({ on: s.on, units: s.n, type: s.type })); say('test', '{on:mon} has no Energy attached< to it|>', s => ({ on: s.on, without: 'energy' })); say('test', '{on:mon} has exactly {n:n} damage counters on it', s => ({ on: s.on, counters: s.n })); say('test', '{on:mon} has no damage counters on it< before this attack does damage|>', s => ({ on: s.on, without: 'damage' }))

// ---- Conditions
const or = (l: Test[]): Test => ({ not: { both: l.map(not => ({ not })) } }), left = (...l: number[]) => or(l.map(atMost => ({ prizes: 'opponent', atMost, exactly: true })))
say('test', 'your opponent has exactly {a:n} or {b:n} Prize cards remaining', s => left(s.a, s.b)); say('test', 'your opponent has exactly {a:n}, {b:n}, or {c:n} Prize cards remaining', s => left(s.a, s.b, s.c))
say('test', "it's your first turn", () => ({ early: true })); say('test', "you go second and it's your first turn", () => ({ early: true, second: true })); say('test', 'you have a Stadium in play', () => ({ stadium: true, mine: true })); say('test', 'your Active Pokemon is your only Pokemon in play', () => ({ not: { inPlay: 2 } })); say('test', 'one of them is heads', () => ({ coins: 'one heads' }))
say('test', ['you drew any cards in this way', 'you attached any Energy cards in this way', "you put a card on the bottom of your opponent's deck in this way", 'you put {n:n} cards on the bottom of your deck in this way'], () => ({ did: true })); say('test', 'you played a {of:kind} from your hand this turn', s => ({ played: s.of }))
say('test', 'heads', () => ({ coins: 'heads' })); say('test', 'tails', () => ({ coins: 'tails' }))
say('test', ['both of them are heads', 'both are heads'], () => ({ coins: 'all heads' })); say('test', ['both of them are tails', 'both are tails'], () => ({ coins: 'all tails' })); say('test', '<either|any> of them <is|are> tails', () => ({ coins: 'any tails' }))
say('test', ['you do', 'you do so', 'you attached <any |>Energy to a Pokemon in this way', 'you <placed|put|moved> any damage counters in this way', 'you healed any damage in this way', "your opponent's Active Pokemon is Knocked Out in this way", 'you attached any Energy in this way', 'you shuffled any cards into your deck in this way', 'you put any cards on the bottom of your deck in this way', 'either player put any cards on the bottom of their deck in this way', 'you discarded <a card|any cards> in this way'], () => ({ did: true }))
say('test', ['you use this <Ability|power>', 'you <searched|search> your deck in this way'], () => ({ used: true })); const called = (...l: string[]) => (l.some(n => /Pokemon|Stadium|Energy|Tool|Supporter/.test(n)) ? undefined : { have: l })
say('test', 'you have <any |a |an |>{a:called} in play', s => called(s.a)); say('test', 'you have {a:called} and {b:called} in play', s => called(s.a, s.b)); say('test', "any of your {p:pk} were Knocked Out during your opponent's last turn", s => { const of = only(s.p); return of && { lost: 'last turn', of } }); say('test', "any of your {p:pk} were Knocked Out by damage from an <attack|opponent's attack|attack from your opponent's Pokemon> during your opponent's last turn", s => { const of = only(s.p); return of && { lost: 'last turn', attack: true, of } })
say('test', "<your opponent's Pokemon|your opponent's Active Pokemon|the Defending Pokemon> is Knocked Out by damage from this attack", () => ({ beaten: true })); say('test', '{n:called} is in play', s => (called(s.n) ? { ground: s.n } : undefined)); say('test', "you can't discard <{n:n} cards|a card> in this way", () => ({ not: { did: true } }))
say('test', 'you have {n:n} Pokemon in play', s => ({ inPlay: s.n })); say('test', 'you have {n:n} or more {p:pk} in play', s => ({ inPlay: s.n, of: only(s.p) })); say('test', 'you have any {p:pk} in play', s => { const of = only(s.p); return of && { inPlay: 1, of } }); say('test', 'you have {n:n} or fewer Benched Pokemon', s => ({ benched: s.n })); say('test', 'all of your Pokemon in play are {p:pk}', s => ({ all: s.p })); say('test', 'none of your Pokemon have any Energy attached', () => ({ not: { on: { side: 'you' }, has: 'energy' } }))
say('test', "this Pokemon didn't move from <the|your> Bench to the Active Spot this turn", () => ({ not: { on: { who: 'this' }, was: 'moved up' } })); say('test', "this Pokemon was damaged by an attack during your opponent's last turn", () => ({ on: { who: 'this' }, was: 'hit' }))
say('test', 'you have no cards in your hand', () => ({ hand: 0 })); say('test', 'you have {n:n} or more cards in your hand', s => ({ hand: s.n, least: true })); say('test', 'you have {n:n} or fewer cards in your hand', s => ({ hand: s.n, most: true })); say('test', 'your opponent has {n:n} or fewer cards in their hand', s => ({ hand: s.n, who: 'opponent', most: true }))
say('test', "any of your Pokemon were Knocked Out during your opponent's last turn", () => ({ lost: 'last turn' })); say('test', "any of your Pokemon were Knocked Out by damage from an <attack|opponent's attack|attack from your opponent's Pokemon> during your opponent's last turn", () => ({ lost: 'last turn', attack: true }))
say('test', '{on:mon} <already |>has any damage counters on it', s => ({ on: s.on, has: 'damage' })); say('test', '{on:mon} is {has:special}', s => ({ on: s.on, has: s.has })); say('test', '{on:mon} is affected by a Special Condition', s => ({ on: s.on, has: 'condition' }))
say('test', '{on:mon} has any <{type:type} |>Energy attached< to it|>', s => ({ on: s.on, has: 'energy', type: s.type })); say('test', '{on:mon} has any Special Energy attached< to it|>', s => ({ on: s.on, has: 'special energy' })); say('test', '{on:mon} has a Pokemon Tool< card|> attached< to it|>', s => ({ on: s.on, has: 'tool' }))
say('test', '{on:mon} is <a |an |>{a:pk}', s => ({ on: s.on, is: [s.a] })); say('test', '{on:mon} is a {a:pk} or {b:pk}', s => ({ on: s.on, is: [s.a, s.b] }))
say('test', 'this Pokemon is <in the Active Spot|your Active Pokemon>', () => ({ on: { who: 'this' }, at: 'active' })); say('test', 'this Pokemon is on your Bench', () => ({ on: { who: 'this' }, at: 'bench' }))
say('test', 'this Pokemon was healed during this turn', () => ({ on: { who: 'this' }, was: 'healed' })); say('test', ['this Pokemon moved from your Bench to the Active Spot this turn'], () => ({ on: { who: 'this' }, was: 'moved up' }))
say('test', '<there is any Stadium card in play|a Stadium is in play>', () => ({ stadium: true })); say('test', 'there is no Stadium< card|> in play', () => ({ stadium: false })); say('test', 'you have at least {n:n} <{type:type} |>Energy in play', s => ({ energyInPlay: s.n, type: s.type })); say('test', 'you have exactly {n:n} cards in your hand', s => ({ hand: s.n })); say('test', "you don't have exactly {n:n} cards in your hand", s => ({ not: { hand: s.n } }))
say('test', '{who:side} <has|have> exactly {n:n} Prize card<s|> remaining', s => ({ prizes: s.who, atMost: s.n, exactly: true })); say('test', 'you have {n:n} or more {of:kind} in your discard pile', s => ({ cards: s.n, zone: { zone: 'discard', who: 'you' }, of: s.of })); say('test', '{on:mon} has <a|an> {n:named} attached< to it|>', s => ({ on: s.on, stuck: s.n }))
say('test', 'you have exactly {n:n} Prize card<s|> remaining', s => ({ prizes: 'you', atMost: s.n, exactly: true })); say('test', 'your opponent has exactly {n:n} Prize card<s|> remaining', s => ({ prizes: 'opponent', atMost: s.n, exactly: true })); say('test', 'you have the same number of cards in your hand as your opponent', () => ({ hands: 'equal' }))
say('test', 'you played a {of:kind} from your hand during this turn', s => ({ played: s.of }))

say('test', 'this Pokemon has at least {n:n} extra <{type:type} |>Energy attached< to it|> (in addition to this attack\'s cost)', s => ({ extraEnergy: s.n, type: s.type }))
say('test', 'your opponent has {n:n} or fewer Prize cards remaining', s => ({ prizes: 'opponent', atMost: s.n })); say('test', 'you have {n:n} or fewer Prize cards remaining', s => ({ prizes: 'you', atMost: s.n })); say('test', 'you have more Prize cards remaining than your opponent', () => ({ prizes: 'you are behind' }))
say('test', '{side:side} Benched Pokemon have any damage counters on them', s => ({ on: { side: s.side, at: 'bench' }, has: 'damage' }))

// ---- Sentences
say('steps', '{a:step}', s => [s.a]); say('steps', '{a:step}<, then|, and| and|,> {b:steps}', s => [s.a, ...s.b])
/** What a player does who is not the one with the card. */
say('acts', '<your opponent{o:yes}|each player> {b:steps}', s => ({ do: 'by', who: s.o ? 'opponent' : 'each', steps: s.b }))
const NOTE = " (Don't apply Weakness and Resistance for Benched Pokemon.)"
g.sign('closed', /(?<=\.\))/, () => true)
say('acts', 'your opponent may {b:steps}', s => ({ do: 'by', who: 'opponent', steps: [{ do: 'may', steps: s.b }] }))
say('block', 'you {a:steps}, and your opponent {b:steps}.', s => [...s.a, { do: 'by', who: 'opponent', steps: s.b }])
say('block', 'for each heads, {b:block}', s => (holds(s.b, o => ['mill', 'base', 'more', 'less', 'damage'].includes(o.do)) ? undefined : [{ do: 'repeat', n: { each: 1, per: { count: 'heads' } }, steps: s.b }]))
say('block', 'your opponent reveals their hand, and you draw {n:drawn} for each {c:count}.', s => [{ do: 'reveal', hand: 'opponent' }, { do: 'draw', n: each(s) }]); say('drawn', '<a card|{n:n} cards>', s => s.n ?? 1)
say('block', 'your opponent reveals their hand, and you <choose {take:picks} you find there and put it|put {take:picks} you find there> on the bottom of their deck.', s => [{ do: 'reveal', hand: 'opponent' }, { do: 'discard', take: s.take, from: { zone: 'hand', who: 'opponent' }, seen: true, into: 'bottom' }])
say('block', 'if they put any cards on the bottom of their deck in this way, they draw {n:n} cards.', s => [{ do: 'if', test: { did: true }, steps: [{ do: 'by', who: 'opponent', steps: [{ do: 'draw', n: s.n }] }] }])
say('block', '{a:steps}, or discard a Stadium in play.', s => (s.a.length === 1 && s.a[0].do === 'strip' ? [{ do: 'choose', n: 1, of: [s.a, [{ do: 'discard stadium' }]], names: ['An attached card', 'The Stadium'] }] : undefined))
say('block', '{on:chosen}. For each of those Pokemon, {b:steps}. Then, shuffle your deck. If you attached Energy to your Active Pokemon in this way, it is now {w:special}.', s => [{ do: 'each', on: s.on, steps: [...s.b, { do: 'if', test: { both: [{ did: true }, { on: THAT, at: 'active' }] }, steps: [{ do: 'condition', which: [s.w], on: THAT }] }] }, { do: 'shuffle', who: 'you' }])
say('block', 'heal all damage from {on:mon}. If you do, discard all Energy from the Pokemon that were healed in this way.', s => [same(s.on, [{ do: 'heal', n: 'all', on: THAT }, { do: 'if', test: { did: true }, steps: [{ do: 'strip', take: [{ n: 'all', of: [{ is: 'energy' }] }], from: THAT }] }])])
say('block', 'if you moved a {k:pk} to your Bench in this way, heal {n:n} damage from that Pokemon.', s => [{ do: 'if', test: { both: [{ did: true }, { on: { who: 'moved' }, is: [s.k] }] }, steps: [{ do: 'heal', n: s.n, on: { who: 'moved' } }] }])
say('block', 'your opponent switches 1 of their Defending Pokemon with 1 of their Benched Pokemon, if any. You switch 1 of your Active Pokemon with 1 of your Benched Pokemon, if any.', () => [{ do: 'switch', who: 'opponent', by: 'opponent' }, { do: 'switch', who: 'you', by: 'you' }])
say('block', "each player switches their Active Pokemon with 1 of their Benched Pokemon. (Your opponent switches first. If a player does not have a Benched Pokemon, they <doesn't|don't> switch Pokemon.)", () => [{ do: 'switch', who: 'opponent', by: 'opponent' }, { do: 'switch', who: 'you', by: 'you' }])
say('block', 'search your deck for a card that has no Abilities and evolves from {on:mon}, and put it onto that Pokemon to evolve it. Then, shuffle your deck. You can use this card on a Pokemon you put down when you were setting up to play or on a Pokemon that was put into play this turn.', s => [{ do: 'evolve', on: s.on, from: 'deck', of: { is: 'pokemon', able: false } }, { do: 'shuffle', who: 'you' }])
/** So many of one kind, or so many of another, but not some of both. */
const NAMED = (k: Kind) => (k.is === 'pokemon' ? `${k.stage === 'basic' ? 'Basic ' : k.stage === 'evolution' ? 'Evolution ' : ''}Pokémon` : k.is === 'energy' ? 'Energy' : 'The other cards')
say('block', 'search your deck for {a:pick} or {b:pick}, {r:shown}, and put {x:it} into your hand.', s => (s.a.of.length > 1 || s.b.of.length > 1 || (s.b.n === 1 && !s.b.upTo && s.a.n === 1 && !s.a.upTo) ? undefined : [{ do: 'choose', n: 1, of: [s.a, s.b].map(p => [{ do: 'take', take: [p], from: { zone: 'deck', who: 'you' }, reveal: true, to: { zone: 'hand', who: 'you' } }]), names: [s.a, s.b].map(p => NAMED(p.of[0])) }]))
say('block', "put {take:picks} from your discard pile into your hand. (You can't choose a card you discarded with the effect of this card.)", s => [{ do: 'take', take: s.take, from: { zone: 'discard', who: 'you' }, to: { zone: 'hand', who: 'you' }, old: true }])
say('block', '{b:steps}<.|{z:closed}>', s => s.b); say('block', '{b:acts}.', s => [s.b])
say('block', [`{b:steps}.${NOTE}`, `{b:steps}${NOTE}`], s => { const l = s.b.at(-1); return l.do === 'damage' ? [...s.b.slice(0, -1), { ...l, bench: 'plain' }] : undefined })
say('block', "choose {n:n} of your opponent's <{b:benched}|>Pokemon. This attack does {d:n} damage to that Pokemon.< {plain:note}|>", s => [{ do: 'damage', n: s.d, to: { side: 'opponent', ...yes(s.b, { at: 'bench' }), pick: s.n }, ...yes(s.plain, { bench: 'plain' }) }])
say('note', NOTE.trim(), () => true)
say('block', "choose 1 of your <{b:benched}|>{p:pk}< in play|>. During {until:until}, prevent all damage from and effects of attacks done to that Pokemon by your opponent's {k:pks}.", s => [{ do: 'lasting', until: s.until, effect: { rule: 'prevent', on: some({ ...s, side: 'you' }, { pick: 1 }), what: 'all', foe: true, from: s.k } }])
say('block', 'for each heads, discard the top <card|{n:n} cards> of {who:deck}.', s => [{ do: 'mill', n: { each: s.n ?? 1, per: { count: 'heads' } }, who: s.who }])
say('fresh', "< (|>You can't use this card during your first turn or on a Pokemon that was put into play this turn.<)|>", () => true); say('fresh', '< (|>You can use this card during your first turn or on a Pokemon that was put into play this turn.<)|>', () => false); say('onto', '< to evolve it.|. (This counts as evolving that Pokemon.)>'); say('thenMix', '<Then, shuffle your deck.|Shuffle your deck afterward.>')
say('block', 'search your deck for a card that evolves from {on:mon} and put it onto that Pokemon{o:onto} {m:thenMix}< {f:fresh}|>', s => (s.on.who === 'this' ? undefined : [{ do: 'evolve', on: s.on, from: 'deck', ...yes(s.f, { late: true }) }, { do: 'shuffle', who: 'you' }]))
say('block', 'for {on:mon}, {b:steps}.', s => (s.on.pick === 'all' ? [{ do: 'each', on: s.on, steps: s.b }] : undefined)); say('block', 'for {on:mon}, flip a coin. If heads, {b:block}', s => (s.on.pick === 'all' ? [{ do: 'each', on: s.on, steps: [{ do: 'flip', coins: 1 }, { do: 'if', test: { coins: 'heads' }, steps: s.b }] }] : undefined))
say('chosen', 'choose <up to {u:n}|{n:n}> of {side:side} <{b:benched}|>{p:pk}', s => some(s, { pick: s.u ?? s.n, ...yes(s.u, { upTo: true }) })); say('block', '{on:chosen}. For each of those Pokemon, {b:steps}.', s => [{ do: 'each', on: s.on, steps: s.b }])
say('step', '{on:chosen} and attach {take:picks} from {from:place} to each of them', s => ({ do: 'each', on: s.on, steps: [{ do: 'take', take: s.take, from: s.from, to: { who: 'that' } }] })); say('step', '{on:chosen} and heal {n:n} damage from each of them', s => ({ do: 'each', on: s.on, steps: [{ do: 'heal', n: s.n, on: { who: 'that' } }] }))
say('block', "search your deck for <another|any> this Pokemon and switch it with this Pokemon. (Any cards attached to this Pokemon, damage counters, Special Conditions, and effect<s|> on it are now on the new Pokemon.) <If you do, put this Pokemon on top of your deck. Shuffle your deck afterward.|Shuffle this Pokemon back into your deck.>", () => [{ do: 'exchange', take: [{ n: 1, of: [{ is: 'pokemon', same: true }] }] }, { do: 'shuffle', who: 'you' }])
say('block', 'flip a coin for each {c:count}.', s => [{ do: 'flip', coins: { each: 1, per: s.c } }])
say('block', 'put {who:mon}< in play|> into your hand. (Discard all cards attached to <that|this> Pokemon.)', s => [{ do: 'pick up', take: s.who, to: { zone: 'hand', who: 'you' }, alone: true }])
say('block', "choose a random card from your opponent's hand. Your opponent reveals that card and shuffles it into their deck.", () => [{ do: 'discard', take: [{ n: 1, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'opponent' }, random: true, into: 'deck' }])
say('block', ['your opponent reveals their hand<, and you|. You> discard {take:picks} you find there.', 'your opponent reveals their hand. Discard {take:picks} you find there.'], s => [{ do: 'reveal', hand: 'opponent' }, { do: 'discard', take: s.take, from: { zone: 'hand', who: 'opponent' }, seen: true }])
say('block', ["choose 1 of {on:mon}'s attacks. During {until:until}, that Pokemon can't use that attack.", "choose 1 of {on:mon}'s attacks. That Pokemon can't use that attack during {until:until}."], s => [{ do: 'forbid', on: s.on, until: s.until }])
say('block', "if {on:mon} is a<n|> {k:pk}, it can't attack during {until:until}.", s => [{ do: 'if', test: { on: s.on, is: [s.k] }, steps: [{ do: 'lasting', until: s.until, effect: { rule: 'no attack', on: s.on } }] }])
say('block', 'if {test:test}, {b:block}', s => [{ do: 'if', test: s.test, steps: s.b }]); say('block', 'you may {b:block}', s => [{ do: 'may', steps: s.b }])
say('block', 'if heads, {a:steps}; if tails, {b:steps}.', s => [{ do: 'if', test: { coins: 'heads' }, steps: s.a }, { do: 'if', test: { coins: 'tails' }, steps: s.b }])
say('block', 'flip <a coin|{n:n} coins>.', s => [{ do: 'flip', coins: s.n ?? 1 }]); say('block', 'flip a coin until you get tails.', () => [{ do: 'flip', coins: 'until tails' }])
/** Sentences that belong to the one before, also when that was only done under a condition. */
say('after', 'then {b:block}', s => s.b); say('after', 'then, {b:block}', s => s.b); say('after', '(If you have no other cards in your hand, you can\'t use this card.)', () => [{ do: 'must' }]); say('after', "(If you can't put {n:n} cards from your hand on the bottom of your deck, you can't use this card.)", () => [{ do: 'must' }]); say('after', 'shuffle {who:deck} afterward.', s => [{ do: 'shuffle', who: s.who }]); say('after', 'shuffle {x:others} and put them on the bottom of your deck.', () => [{ do: 'rest', to: 'bottom', mixed: true }]); say('after', 'then, that player shuffles their deck.', () => [{ do: 'shuffle', who: 'them' }])
say('others', 'the other card<s|>'); say('after', 'shuffle {x:others} back into your deck.', () => [{ do: 'rest', to: 'shuffle' }]); say('after', 'discard {x:others}.', () => [{ do: 'rest', to: 'discard' }]); say('after', 'put {x:others} into your hand.', () => [{ do: 'rest', to: 'hand' }]); say('after', 'put {x:others} on the bottom of your deck< in any order|>.', () => [{ do: 'rest', to: 'bottom' }])
say('text', '{a:block}< {b:more}|>', s => { let l: Step[] = s.a; for (const m of s.b ?? []) l = m.after ? within(l, m.steps) : [...l, ...m.steps]; return l })
say('more', '<{a:after}|{b:block}>< {c:more}|>', s => [{ after: !!s.a, steps: s.a ?? s.b }, ...s.c ?? []])
/**
 * Adds steps to the innermost group at the end of a list. What is done with the cards that are left over, or with the deck, belongs
 * to where it was looked at: somebody who may take a card and does not still has to put the others back.
 */
const within = (l: Step[], add: Step[]): Step[] => {
  const e = l.at(-1), first = add[0], from = first?.do === 'rest' ? ['look'] : first?.do === 'shuffle' ? ['look', 'take', 'evolve', 'shuffle in', 'pick up'] : null
  // What names a player again is not about "each player" any more, and neither is a coin, which one player flips.
  if (!e || (e.do !== 'if' && e.do !== 'may' && e.do !== 'by') || e.do === 'by' && holds(add, o => o.do === 'by' || o.do === 'flip' || TAKES(o)) || (from && !holds(e.steps, o => from.includes(o.do)))) return [...l, ...add]
  return [...l.slice(0, -1), { ...e, steps: within(e.steps, add) }]
}
say('modes', '- {a:text}< {b:modes}|>', s => [s.a, ...s.b ?? []])
say('text', 'choose 1: {of:modes}', s => [{ do: 'choose', n: 1, of: s.of }]); say('text', 'choose 1 or <both|more>: {of:modes}', s => [{ do: 'choose', n: 1, orMore: true, of: s.of }])

// ---- How older cards say the same.
say('test', "any of your {p:pk} were Knocked Out by damage from an <opponent's attack|attack from your opponent's Pokemon> during their last turn", s => { const of = only(s.p); return { lost: 'last turn', attack: true, ...yes(of, { of }) } })
say('test', 'this Pokemon was on the Bench and became your Active Pokemon this turn', () => ({ on: { who: 'this' }, was: 'moved up' }))
say('mon', 'each Defending Pokemon', () => ({ who: 'defending' })); say('mon', "each <Pokemon on each player's Bench|Benched Pokemon (both yours and your opponent's)>", () => ({ side: 'both', at: 'bench', pick: 'all' })); say('mon', 'each of your own Benched Pokemon', () => ({ side: 'you', at: 'bench', pick: 'all' }))
say('mon', "each of your opponent's {a:pk} and {b:pk}", s => ({ side: 'opponent', pick: 'all', of: [s.a, s.b] })); say('mon', 'all of your Pokemon', () => ({ side: 'you', pick: 'all' }))
say('mon', "{n:n} of {side:side} <{b:benched}|>{p:pk} that has any damage counters on it", s => (s.n === 1 ? undefined : some(s, { pick: s.n, damaged: true })))
say('mon', '{n:n} of {side:side} <{b:benched}|>{x:named}', s => ({ side: s.side, ...yes(s.b, { at: 'bench' }), pick: s.n, named: s.x }))
g.sign('pk', /Ultra Beasts?\b(?! cards?\b| Pokemon)/, () => ({ is: 'pokemon', trait: 'Ultra Beast' })); say('pk', '{t:type} Mega Evolution Pokemon ex', s => ({ is: 'pokemon', trait: 'Mega', tag: 'ex', type: s.t }))
// What is looked for in the discard pile
const pileOf = (take: Pick[], to: Mon, who: Who = 'you'): Step => ({ do: 'take', take, from: { zone: 'discard', who }, to })
step('search {who:pile} for {take:picks} and attach {x:it} to {to:to}', s => pileOf(s.take, s.to, s.who))
say('block', 'if there are any {k:energy} in your discard pile, flip a coin. If heads, attach {n:n} of them to {to:mon}.', s => [{ do: 'if', test: { cards: 1, zone: { zone: 'discard', who: 'you' }, of: s.k }, steps: [{ do: 'flip', coins: 1 }, { do: 'if', test: { coins: 'heads' }, steps: [pileOf([{ n: s.n, of: [s.k] }], s.to)] }] }])
say('block', 'discard the top {n:n} cards of your deck. If any of those cards are {k:energy}, attach them to this Pokemon.', s => [{ do: 'look', top: s.n, of: 'you' }, { do: 'take', take: [{ n: 'any', of: [s.k] }], from: 'looked', to: { who: 'this' }, every: true }, { do: 'rest', to: 'discard' }])
// Cards of the opponent
const blind = (n: number, more: object): Step => ({ do: 'discard', take: [{ n, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'opponent' }, random: true, ...more })
say('block', "choose {n:n} card<s|> from your opponent's hand without looking. Look at <the card|that card> you chose, then have your opponent shuffle that card into their deck.", s => [blind(s.n, { into: 'deck' })]); step("choose {n:n} card<s|> from your opponent's hand without looking and discard {x:it}", s => blind(s.n, {}))
say('block', 'your opponent reveals their hand. Choose {take:picks} you find there and put {x:it} on the bottom of their deck.', s => [{ do: 'reveal', hand: 'opponent' }, { do: 'discard', take: s.take, from: { zone: 'hand', who: 'opponent' }, seen: true, into: 'bottom' }])
step("shuffle {take:energies} from {from:mon} into their deck", s => (s.from.side === 'opponent' ? { do: 'pick up', take: s.take, from: s.from, to: { zone: 'deck', who: 'opponent' } } : undefined))
step('discard {take:energies} from {side:side} <{b:benched}|>{p:pk}', s => (s.side === 'opponent' ? { do: 'strip', take: s.take, from: some(s, { pick: 'all' }) } : undefined))
say('block', "discard all Pokemon Tools and Special Energy from all of your opponent's Pokemon.", () => [{ do: 'strip', take: [{ n: 'all', of: [{ is: 'tool' }, { is: 'energy', special: true }] }], from: { side: 'opponent', pick: 'all' } }])
say('foeOne', "<your opponent's Active Pokemon|the Defending Pokemon>", () => ({ side: 'opponent', at: 'active' }))
step(["move an Energy< card|> <attached to|from> {from:foeOne} to 1 of their Benched Pokemon", "move an Energy< card|> attached to {from:foeOne} to another of your opponent's Pokemon"], s => ({ do: 'move energy', take: [{ n: 1, of: [{ is: 'energy' }] }], from: s.from, to: { side: 'opponent', at: 'bench', pick: 1 } }))
step("move an Energy< card|> from 1 of your opponent's Pokemon to another of their Pokemon", () => ({ do: 'move energy', take: [{ n: 1, of: [{ is: 'energy' }] }], from: { side: 'opponent', pick: 1 }, to: { side: 'opponent', pick: 1, other: true } }))
say('block', 'if {on:mon} has any Energy cards attached to it, choose {n:n} of them and discard {x:it}.', s => [{ do: 'strip', take: [{ n: s.n, of: [{ is: 'energy' }] }], from: s.on }])
step(['before doing damage, discard all <Pokemon Tool|Trainer> cards attached to {from:mon}'], s => ({ do: 'strip', take: [{ n: 'all', of: [{ is: 'tool' }] }], from: s.from, first: true }))
step('discard {take:energies} attached to {from:mon} or this attack does nothing', s => ({ do: 'strip', take: s.take, from: s.from, cost: true }))
say('block', 'discard a {a:type} Energy and a {b:type} Energy <from|attached to> this Pokemon.', s => (s.a === s.b ? undefined : [s.a, s.b].map(type => ({ do: 'strip', take: [{ n: 1, of: [{ is: 'energy', type }] }], from: { who: 'this' } }))))
say('block', 'discard {take:energies} from {from:mon} and heal all damage from it.', s => [{ do: 'strip', take: s.take, from: s.from }, { do: 'heal', n: 'all', on: s.from }])
// Who is Active
const pull = (by: Who): Step => ({ do: 'switch', who: 'opponent', by })
step(["switch <the Defending Pokemon|your opponent's Active Pokemon> with 1 of your opponent's Benched Pokemon", "switch 1 of your opponent's Benched Pokemon with <your opponent's Active Pokemon|the Defending Pokemon|the Active Pokemon>", "switch 1 of your opponent's Benched Pokemon with their Active Pokemon, if any"], () => pull('you'))
step('your opponent switches the Defending Pokemon with 1 of their Benched Pokemon, if any', () => pull('opponent')); step('after your attack, you may switch this Pokemon with 1 of your Benched Pokemon', () => ({ do: 'may', steps: [{ do: 'switch', who: 'you', by: 'you', what: 'this' }] }))
say('firstHit', ' (Do the damage before switching the Pokemon.)', () => true)
say('block', "if your opponent has any Benched Pokemon, they choose<s|> 1 of them and switch<es|> it with <the Defending Pokemon|their Active Pokemon>.<{x:firstHit}|>", () => [pull('opponent')]); say('block', "if your opponent has any Benched Pokemon, choose 1 of them and switch it with <the Defending Pokemon|their Active Pokemon>.<{x:firstHit}|>", () => [pull('you')])
// Damage
const PLAIN = " (Don't apply Weakness and Resistance for Benched Pokemon.)", hits = (n: number, k: number, b: unknown, more: object = {}): Step => ({ do: 'damage', n, to: { side: 'opponent', ...yes(b, { at: 'bench' }), pick: k, ...more }, bench: 'plain' })
say('block', `if you<r|> opponent has any Benched Pokemon, choose {k:n} of them and this attack does {n:n} damage to <it|each of them>.${PLAIN}`, s => [hits(s.n, s.k, true)])
say('block', `choose {k:n} of your opponent's <{b:benched}|>Pokemon. This attack does {n:n} damage to each of them.${PLAIN}`, s => [hits(s.n, s.k, s.b)])
say('block', `choose {k:n} of your opponent's <{b:benched}|>Pokemon that has any damage counters on it. This attack does {n:n} damage to that Pokemon.${PLAIN}`, s => [hits(s.n, s.k, s.b, { damaged: true })])
const STILL = '< (Any other effects that would happen after applying Weakness and Resistance still happen.)|>', IGNORE: Step = { do: 'ignore', what: ['weakness', 'resistance'] }
say('block', `don't apply Weakness and Resistance for this attack.${STILL}`, () => [IGNORE]); say('block', `don't apply Resistance.${STILL}`, () => [{ do: 'ignore', what: ['resistance'] }]); step("<this damage|this attack's damage> isn't affected by Weakness <or|and> Resistance", () => IGNORE)
say('ignored', 'Weakness, Resistance, Pokemon Powers, or any other effects on {x:foe}', () => ['weakness', 'resistance', 'effects']); say('block', "this Pokemon does {n:n} damage to itself, and don't apply Weakness and Resistance to this damage.", s => [{ do: 'damage', n: s.n, to: { who: 'this' } }])
say('block', 'you may do {base:n} damage plus {n:n} more damage. If you do, this Pokemon does {k:n} damage to itself.', s => [{ do: 'may', steps: [printed(s.base, { do: 'more', n: s.n }), { do: 'damage', n: s.k, to: { who: 'this' } }] }])
step('{x:does} <{base:n} damage plus |>{n:n} more damage (before applying Weakness and Resistance)', s => printed(s.base, { do: 'more', n: s.n }))
g.sign('nth', /(\d+)(?:st|nd|rd|th)/, m => Number(m[1])); const beyond = (type?: string): Count => ({ count: 'energy', on: { who: 'this' }, type, extra: true })
say('block', "{x:does} <{base:n} damage plus |>{n:n} more damage for each {t:type} Energy attached to this Pokemon but not used to pay for this attack's Energy cost. Extra {u:type} Energy after the {k:nth} <doesn't|don't> count.", s => (s.t === s.u ? [printed(s.base, { do: 'more', n: { each: s.n, per: beyond(s.t) }, most: s.n * s.k })] : undefined))
say('block', "{x:does} {n:n} more damage for each extra <{t:type} |>Energy attached to this Pokemon (in addition to this attack's cost).< You can't add more than {m:n} damage in this way.|>", s => [{ do: 'more', n: { each: s.n, per: beyond(s.t) }, most: s.m }])
say('number', '{side:side} Benched {p:pk}', s => ({ count: 'pokemon', which: some({ ...s, b: true }, {}) })); say('number', 'your {p:pk} that have the {a:name} attack', s => ({ count: 'pokemon', which: some({ ...s, side: 'you' }, { knows: s.a }) })); say('number', 'cards in {who:own} hand', s => ({ count: 'cards', zone: { zone: 'hand', who: s.who }, of: { is: 'card' } }))
say('count', 'of {side:side} <{b:benched}|>{p:pk} that has any damage counters on it', s => ({ count: 'pokemon', which: some(s, { damaged: true }) })); say('count', 'of {side:side} <{b:benched}|>{p:pk} that has any <{t:type} |>Energy attached< to it|>', s => ({ count: 'pokemon', which: some(s, { powered: s.t ?? 'C' }) }))
say('count', '{n:named} <you have in play|in play on your side>', s => ({ count: 'pokemon', which: { side: 'you', named: s.n } })); say('count', "of your opponent's {a:pk} and {b:pk} in play", s => ({ count: 'pokemon', which: { side: 'opponent', of: [s.a, s.b] } }))
say('count', 'Special Condition affecting {on:mon}', s => ({ count: 'conditions', on: s.on })); say('count', 'different type of Pokemon on your Bench', () => ({ count: 'types', on: { side: 'you', at: 'bench' } })); say('count', 'Pokemon Tool< card|> attached to {on:mon}', s => ({ count: 'tools', on: s.on })); say('count', 'Special Energy card attached to {on:mon}', s => ({ count: 'tools', on: s.on, special: true }))
say('block', 'flip a number of coins equal to the number of Energy attached to {on:mon}.', s => [{ do: 'flip', coins: { each: 1, per: { count: 'energy', on: s.on } } }]); step('for each <{t:type} |>Energy attached to {on:mon}, discard the top card of {who:deck}', s => ({ do: 'mill', n: { each: 1, per: { count: 'energy', on: s.on, type: s.t } }, who: s.who }))
step("count the number of cards in your opponent's hand. Put that many damage counters on {on:mon}", s => ({ do: 'counters', n: { each: 1, per: THEIRS }, on: s.on })); step('remove from this Pokemon the number of damage counters equal to the damage you did to {x:foe}', () => ({ do: 'heal', n: 'damage done', on: { who: 'this' } }))
// What they are compared by
say('test', '{on:mon} <already |>has <at least {a:n}|{b:n} or more> damage counters on <it|them>', s => ({ on: s.on, counters: s.a ?? s.b, least: true }))
say('test', 'this Pokemon has less Energy attached to it than {x:foe}', () => ({ on: { who: 'this' }, fuel: 'less' })); say('test', 'this Pokemon and {x:foe} have the same amount of Energy attached< to them|>', () => ({ on: { who: 'this' }, fuel: 'same' })); say('test', 'this Pokemon and {x:foe} have a different amount of Energy attached to them', () => ({ not: { on: { who: 'this' }, fuel: 'same' } }))
say('test', 'you have more cards in your hand than your opponent', () => ({ hands: 'more' })); say('test', "you don't have the same number of cards in your hand as your opponent", () => ({ not: { hands: 'equal' } })); say('test', "{on:mon} <is not|isn't> {w:special}", s => ({ not: { on: s.on, has: s.w } })); say('test', '{on:mon} is {a:special} or {b:special}', s => or([{ on: s.on, has: s.a }, { on: s.on, has: s.b }]))
say('test', "your opponent doesn't have exactly {a:n} or {b:n} Prize cards remaining", s => ({ not: left(s.a, s.b) })); say('test', 'you have any {p:pk} on your Bench', s => ({ inPlay: 1, of: only(s.p), bench: true })); say('test', '{n:named} is in your discard pile', s => ({ cards: 1, zone: { zone: 'discard', who: 'you' }, of: { is: 'card', named: s.n } })); say('test', "you don't have {a:called} on your Bench", s => (called(s.a) ? { not: { inPlay: 1, of: { is: 'pokemon', named: s.a }, bench: true } } : undefined))
say('test', '{on:mon} is a {a:pk} or a {b:pk}', s => ({ on: s.on, is: [s.a, s.b] })); say('test', 'you have {n:n} or fewer Pokemon in play', s => ({ not: { inPlay: s.n + 1 } }))
step("this attack's base damage is {n:n} instead of {base:n}", s => printed(s.base, { do: 'base', n: s.n })); step("this attack's base damage is {n:n}", s => ({ do: 'base', n: s.n }))
step('discard that Stadium card', () => ({ do: 'discard stadium' }))
// What stays for a while
step(["your opponent can't play any {of:kinds} from their hand during their next turn"], s => ({ do: 'lasting', until: "opponent's next turn", effect: { rule: 'cannot play', who: 'opponent', of: s.of } }))
const bold = (s: Slots, until: 'your next turn'): Step => ({ do: 'lasting', until, effect: { rule: 'deals more', on: { who: 'this' }, n: s.n, attack: s.attack } })
step("during your next turn, <each of |>this Pokemon's attacks do<es|> {n:n} more damage (before applying Weakness and Resistance)", s => bold(s, 'your next turn')); step("during your next turn, this Pokemon's {attack:name} attack's base damage is {b:n} instead of {a:n}", s => (s.b > s.a ? bold({ n: s.b - s.a, attack: s.attack }, 'your next turn') : undefined))
step(`<during|until the end of> your next turn, if an attack <does damage to|damages> {on:mon} (after applying Weakness and Resistance), that attack does {n:n} more damage< to the Defending Pokemon|>`, s => ({ do: 'lasting', until: 'your next turn', effect: { rule: 'takes less', on: s.on, n: -s.n } }))
step("during your opponent's next turn, if {on:mon} would be damaged by an attack, prevent that attack's damage done to {y:mon} if that damage is {n:n} or less", s => (s.on.who === 'this' && s.y.who === 'this' ? { do: 'lasting', until: "opponent's next turn", effect: { rule: 'prevent', on: s.on, what: 'damage', most: s.n } } : undefined))
say('block', "during your opponent's next turn, whenever {n:n} or less damage is done to this Pokemon (after applying Weakness and Resistance), prevent that damage. (Any other effects of attacks still happen.)", s => [{ do: 'lasting', until: "opponent's next turn", effect: { rule: 'prevent', on: { who: 'this' }, what: 'damage', most: s.n } }])
step("all damage done by attacks to {on:mon} during your opponent's next turn is reduced by {n:n} (after applying Weakness and Resistance)", s => ({ do: 'lasting', until: "opponent's next turn", effect: { rule: 'takes less', on: s.on, n: s.n } }))
say('block', "{on:mon} can't attack or retreat during your opponent's next turn.", s => (['no attack', 'no retreat'] as const).map(rule => ({ do: 'lasting', until: "opponent's next turn", effect: { rule, on: s.on } })))
step("if {on:mon} tries to attack during your opponent's next turn, your opponent flips a coin. If tails, <this|that> attack <does nothing|doesn't happen>", s => ({ do: 'lasting', until: "opponent's next turn", effect: { rule: 'attacks need heads', on: s.on } }))
// Conditions
say('block', 'both this Pokemon and {b:mon} are now {w:special}.', s => [{ who: 'this' }, s.b].map(on => ({ do: 'condition', which: [s.w], on }))); say('block', "choose {n:n} Special Condition. {on:mon} is now affected by that Special Condition.", s => (s.n === 1 ? [{ do: 'condition', which: 'chosen', on: s.on }] : undefined))
say('block', 'remove all Special Conditions and {n:n} damage counter<s|> from this Pokemon.', s => [{ do: 'cure', on: { who: 'this' } }, { do: 'heal', n: s.n * 10, on: { who: 'this' } }]); say('block', 'if {on:foeOne} is a {k:pk}, it is now {w:special}.', s => [{ do: 'if', test: { on: s.on, is: [s.k] }, steps: [{ do: 'condition', which: [s.w], on: s.on }] }])
step('{on:mon} is now {which:special}. during Pokemon Checkup, place {n:n} damage counters on that Pokemon instead of {usual:n}', s => worse(s, { poisoned: 1, burned: 2 }))
step("choose 1 of {from:mon}'s attacks. {n:named} copies that attack except for its Energy costs and anything else required in order to use that attack, such as discarding Energy cards. (No matter what type the Defending Pokemon is, this Pokemon's type is still Colorless.)", s => ({ do: 'copy', from: s.from }))
// The deck
say('block', 'search your deck for a card that evolves from this Pokemon and put it onto this Pokemon. (This counts as evolving this Pokemon.) {m:thenMix}', () => [{ do: 'evolve', on: { who: 'this' }, from: 'deck' }, { do: 'shuffle', who: 'you' }])
step('search your deck for <a Basic Pokemon named |>this Pokemon and put it onto your Bench', () => ({ do: 'take', take: [{ n: 1, of: [{ is: 'pokemon', same: true }] }], from: { zone: 'deck', who: 'you' }, to: { zone: 'bench', who: 'you' } })); say('after', "(You can't use this attack if your Bench is full.)", () => [])
say('back2', "back< on top of <your|their|that player's> deck|> in any order"); const sort = (top: number, of: Who): Step => ({ do: 'arrange', top, of })
step('look at the top {n:n} cards of {who:deck} and put them {x:back2}', s => sort(s.n, s.who)); step("look at the top {n:n} cards of either player's deck and put them {x:back2}", s => ({ do: 'choose', n: 1, of: [[sort(s.n, 'you')], [sort(s.n, 'opponent')]], names: ['Your deck', "Your opponent's deck"] }))
// Abilities
passive(["prevent all effects of attacks, <except|excluding> damage, done to {on:on} by the Attacking Pokemon", 'prevent all effects of attacks, excluding damage, done to {on:on}'], s => ({ rule: 'prevent', on: s.on, what: 'effects' }))
passive("prevent all effects of your opponent's attacks, except damage, done to {on:on}. (Existing effects are not removed.)", s => ({ rule: 'prevent', on: s.on, what: 'effects', foe: true }))
say('attack', "if you go first, you can use this attack on your first turn.< {b:text}|>", s => ({ steps: s.b ?? [] })); say('attack', "if you go second, you can't use this attack during your first turn. {b:text}", s => ({ needs: { not: { early: true, second: true } }, steps: s.b }))
say('attack', "<{b:text} |>(You can't use more than 1 VSTAR Power in a game.)", s => ({ vstar: true, steps: s.b ?? [] }))

// ---- Exceptions, names, and more that abilities ask for and do.
const BASICS: Record<string, string> = { Grass: 'G', Fire: 'R', Water: 'W', Lightning: 'L', Psychic: 'P', Fighting: 'F', Darkness: 'D', Metal: 'M', Fairy: 'Y' }
const real = (l: Kind[]) => (l.every(k => only(k as unknown as Slots)) ? { but: l } : undefined)
say('besides', ['< |, >(<excluding|except|except for> {k:pks})', '<,|> <except|except for|excluding> {k:pks}', " that <isn't|aren't> <a |an |>{k:pks}"], s => real(s.k))
say('kind', '{p:pk}< card| cards|>{q:besides}', s => ({ ...s.p, ...s.q })); const less = (s: Slots, more: object) => some({ ...s, p: { ...s.p, ...s.q } }, more)
say('mon', '{n:n} of {side:side} <{b:benched}|>{p:pk}< in play|>{q:besides}', s => less(s, { pick: s.n })); say('mon', '<each|all> of {side:side} <{b:benched}|>{p:pk}{q:besides}', s => less(s, { pick: 'all' })); say('group', '{side:side} <{b:benched}|>{p:pk}< in play|>{q:besides}', s => less(s, {})); say('spread', '{side:side} <{b:benched}|>{p:pk}{q:besides} in any way you like', s => less(s, { spread: true })); say('spread', '{side:side} <{b:benched}|>{p:pk}{q:besides}, in any way you like', s => less(s, { spread: true }))
passive('{on:group} <has|have> no Retreat Cost{q:besides}', s => (s.on.who === undefined ? { rule: 'free retreat', on: { ...s.on, ...s.q } } : undefined))
say('group', '<all of |each of |>your <{b:benched}|>{p:pk}< in play|> (excluding this Pokemon)', s => some({ ...s, side: 'you' }, { except: 'namesakes' })); say('pks', '{a:type} <or|and> {b:type} Pokemon', s => [s.a, s.b].map(type => ({ is: 'pokemon', type })))
say('mon', '{n:n} of {side:side} <{b:benched}|>{p:pk} that <doesn\'t|don\'t> have any damage counters on <it|them>', s => some(s, { pick: s.n, whole: true })); say('block', `choose {k:n} of your opponent's <{b:benched}|>Pokemon that doesn't have any damage counters on it. This attack does {n:n} damage to that Pokemon.${PLAIN}`, s => [hits(s.n, s.k, s.b, { whole: true })])
// Cards by their names
const byName = (n: string): Kind | undefined => { const w = /^(\w+) Energy$/.exec(n)?.[1], type = w && BASICS[w]; return type ? { is: 'energy', type } : /^(Basic|Special|Pokemon|Prism|Any)\b/.test(n) ? undefined : { is: 'energy', named: n } }
g.sign('fuelName', /[A-Z][\w'-]*(?: [A-Z][\w'-]*)* Energy(?! Capsule)/, m => m[0]); say('fuelled', '{n:fuelName}', s => byName(s.n)); say('kind', '{x:fuelled}< card| cards|>');
say('titledCard', '{n:named}', s => (/^(Evolution|Team Plasma|Single Strike|Rapid Strike|Fusion Strike|Tera|Ancient|Future|ACE SPEC|TAG TEAM|Prism Star|Rocket's Secret Machine)$/.test(s.n) ? undefined : s.n)); say('kind', '{n:titledCard} card<s|>', s => ({ is: 'card', named: s.n })); say('kind', '{n:named} card<s|>', s => (/^(Prism Star|Rocket's Secret Machine)$/.test(s.n) ? { is: 'card', trait: s.n } : undefined))
step('search your deck for <{n:n}|a|an|up to {u:n}> {x:titledCard} and put {i:it} onto your Bench', s => ({ do: 'take', take: [{ n: s.u ?? s.n ?? 1, ...yes(s.u, { upTo: true }), of: [{ is: 'pokemon', named: s.x }] }], from: { zone: 'deck', who: 'you' }, to: { zone: 'bench', who: 'you' } }))
say('test', 'you played {n:titledCard} from your hand <during |>this turn', s => ({ played: { is: 'card', named: s.n } })); say('test', '{on:mon} has <a |an |any >{x:fuelled}< card|> attached< to it|>', s => (s.x.named ? { on: s.on, stuck: s.x.named } : undefined))
g.sign('capsule', /(?:Ancient|Future) Booster Energy Capsule/, m => m[0]); say('test', '{on:mon} has <a|an> {n:capsule} attached< to it|>', s => ({ on: s.on, stuck: s.n }))
say('member', '{n:called}', s => called(s.n)?.have[0]); say('member', 'this Pokemon', () => ''); const team = (l: string[]) => ({ have: l.filter(Boolean) }); say('test', 'you have {a:member}, {b:member}, and {c:member} in play', s => team([s.a, s.b, s.c])); say('test', 'you have {a:member}, {b:member}, {c:member}, and {d:member} in play', s => team([s.a, s.b, s.c, s.d]))
passive('ignore all {t:type} Energy in the costs of attacks used by this Pokemon', s => ({ rule: 'cost changes', on: { who: 'this' }, n: -20, ...yes(s.t !== 'C', { type: s.t }) }))
// So many different ones
say('pick', '<up to {u:n}|{n:n}> <different types of {of:kinds}|{of:kinds} of different types>', s => ({ n: s.u ?? s.n, ...yes(s.u, { upTo: true }), of: s.of, apart: true })); say('pick', '<up to {upTo:n}|{n:n}> in any combination of {a:kind} or {b:kind}', s => ({ n: s.upTo ?? s.n, ...yes(s.upTo, { upTo: true }), of: [s.a, s.b] }))
// What it asks for
say('test', 'your opponent has any {p:pk} in play', s => { const of = only(s.p); return of && { inPlay: 1, of, who: 'opponent' } }); say('test', 'your opponent has no {a:pk} or {b:pk} in play', s => ({ both: [s.a, s.b].map(of => ({ not: { inPlay: 1, of, who: 'opponent' } })) })); say('test', 'there are {n:n} or fewer cards in your deck', s => ({ deck: s.n })); say('test', 'you have {n:n} or fewer cards in your deck', s => ({ deck: s.n }))
say('test', '{n:n} of them <is|are> heads', s => (s.n === 1 ? undefined : { heads: s.n })); say('test', '1 of them is heads', () => ({ coins: 'one heads' })); say('test', '<at least {n:n}|{m:n} or more> of them <is|are> heads', s => ({ heads: s.n ?? s.m, least: true })); say('test', 'all of them are heads', () => ({ coins: 'all heads' })); say('test', '<any|either> of them <is|are> heads', () => ({ coins: 'heads' }))
say('test', 'you did any damage with this attack', () => ({ struck: true })); say('block', 'unless all damage from this attack is prevented, {b:block}', s => [{ do: 'if', test: { struck: true }, steps: s.b }]); say('test', 'this Pokemon is Benched', () => ({ on: { who: 'this' }, at: 'bench' }))
// What is attached
say('ownAll', 'your Pokemon', () => ({ side: 'you', pick: 'all' })); say('number', '<{type:type} |>Energy< card<s|>|> attached to {on:ownAll}', s => ({ count: 'energy', on: s.on, type: s.type })); say('count', '<{type:type} |>Energy< card|> attached to {on:ownAll}', s => ({ count: 'energy', on: s.on, type: s.type }))
const shift = (s: Slots, n: 'any' | 'all', from: Mon, to: object): Step => ({ do: 'move energy', take: [{ n, of: [{ is: 'energy', type: s.t }] }], from, to: { side: 'you', spread: true, ...to } })
step('move <as many|any amount of|any number of> <{t:type} |>Energy< card<s|>|> <attached to|from> your Pokemon to your other Pokemon in any way you like', s => shift(s, 'any', { side: 'you', pick: 'all' }, { other: true }))
step('move <all{all:yes}|any amount of|any number of> <{t:type} |>Energy <attached to|from> this Pokemon to your Benched {p:pk} in any way you like', s => shift(s, s.all ? 'all' : 'any', { who: 'this' }, (({ is: _, ...k }) => ({ at: 'bench', ...k }))(s.p)))
say('block', 'discard the top {n:n} cards of your deck, and attach any {k:energy} you discarded in this way to {to:spread}.', s => [{ do: 'look', top: s.n, of: 'you' }, { do: 'take', take: [{ n: 'any', of: [s.k] }], from: 'looked', to: s.to, every: true }, { do: 'rest', to: 'discard' }])
// Out of play
const away = (take: Slots, zone: 'hand' | 'deck' | 'discard'): Step => ({ do: 'pick up', take: take as Mon, to: { zone, who: 'opponent' } }), GEAR = '<attached cards|cards attached to <it|them|that Pokemon>>'
say('foes', "<your opponent's Active Pokemon|the Defending Pokemon>", () => ({ side: 'opponent', at: 'active' })); say('foes', "{n:n} of your opponent's <{b:benched}|>Pokemon", s => ({ side: 'opponent', ...yes(s.b, { at: 'bench' }), pick: s.n }))
say('theirHand', "<your opponent's|their> hand"); say('theirDeck', "<your opponent's|their> deck")
step(`<put|return> {on:foes} and all ${GEAR} <into|to> {x:theirHand}`, s => away(s.on, 'hand')); step(`shuffle {on:foes} and all ${GEAR} into {x:theirDeck}`, s => away(s.on, 'deck')); step(`discard {on:foes} and all ${GEAR}`, s => away(s.on, 'discard'))
say('block', `choose {on:foes}. <Your opponent shuffles|Shuffle> <that|those> Pokemon and all ${GEAR} into {x:theirDeck}.`, s => [away(s.on, 'deck')]); say('acts', `your opponent shuffles their Active Pokemon and all ${GEAR} into their deck`, () => away({ side: 'opponent', at: 'active' }, 'deck'))
say('block', "{a:steps}. If your opponent has no Benched Pokemon, this attack does nothing.", s => [{ do: 'if', test: { not: { inPlay: 2, who: 'opponent' } }, steps: [{ do: 'nothing' }] }, ...s.a]); say('block', 'unless this attack Knocks Out the Defending Pokemon, {b:block}', s => [{ do: 'if', test: { not: { beaten: true } }, steps: s.b }])
// Going back a stage
say('stageCard', "the highest Stage Evolution card <on|from> <it|that Pokemon|them>"); say('older', '{x:mon}', s => (s.x.who && s.x.who !== 'defending' ? undefined : s.x)); say('older', 'it', () => ({ who: 'it' })); say('wherever', "<your|their|your opponent's> <hand|deck{deck:yes}>", s => (s.deck ? 'deck' : 'hand'))
step(['devolve {on:older} <by <putting|shuffling>|and <put|shuffle>> {x:stageCard} into {to:wherever}'], s => (s.on.who === 'it' || s.on.side === 'you' || s.on.side === 'opponent' || s.on.who === 'defending' ? { do: 'devolve', on: s.on, to: s.to } : undefined)); say('after', "(That Pokemon can't evolve this turn.)", () => [])
// Healing
passive("{on:on} can't be healed", s => ({ rule: 'no healing', on: s.on })); step('heal {n:n} damage and remove a Special Condition from {on:mon}', s => same(s.on, [{ do: 'heal', n: s.n, on: THAT }, { do: 'cure', on: THAT, one: true }])); step('heal {n:n} damage from {on:mon} and have it recover from a Special Condition', s => same(s.on, [{ do: 'heal', n: s.n, on: THAT }, { do: 'cure', on: THAT, one: true }]))
say('block', 'heal all damage from {on:mon}. If you healed any damage in this way, discard all Energy from those Pokemon.', s => (s.on.pick === 'all' ? [same(s.on, [{ do: 'heal', n: 'all', on: THAT }, { do: 'if', test: { did: true }, steps: [{ do: 'strip', take: [{ n: 'all', of: [{ is: 'energy' }] }], from: THAT }] }])] : undefined))
// Decks and hands
const stack = (n: number): Step[] => [{ do: 'stack', take: [{ n, of: [{ is: 'card' }] }] }, ...(n > 1 ? [{ do: 'arrange', top: n, of: 'you' } as Step] : [])]
say('block', 'search your deck for a card<. Shuffle|, shuffle|. Then, shuffle|and shuffle> your deck, then put that card on top of <it|your deck>.', () => stack(1)); say('block', 'search your deck for {n:n} cards<. Shuffle|, shuffle> your deck, then put those cards on top of <it|your deck> in any order.', s => stack(s.n))
step('switch a card from your hand with the top card of your deck', () => ({ do: 'trade top' })); step("look at your opponent's hand", () => ({ do: 'reveal', hand: 'opponent' })); step('search your deck for {take:picks} and discard {x:it}', s => ({ do: 'take', take: s.take, from: { zone: 'deck', who: 'you' }, to: { zone: 'discard', who: 'you' } })); say('into', 'in {who:hand}', s => ({ zone: 'hand', who: s.who }))
say('acts', 'have <your opponent{o:yes}|each player> {b:steps}', s => (['reveal', 'switch'].includes(s.b[0].do) ? undefined : { do: 'by', who: s.o ? 'opponent' : 'each', steps: s.b }))
say('block', "choose <{n:n} random cards|a random card> from your opponent's hand. Your opponent reveals those cards and shuffles them into their deck.", s => [blind(s.n ?? 1, { into: 'deck' })]); step("discard {n:n} random cards from your opponent's hand", s => blind(s.n, {}))
step('{x:does} {n:n} times the number of {c:number}', s => ({ do: 'base', n: each(s) }))
// What stays
passive("prevent all effects of <your opponent's|an opponent's> attacks, including damage, done to {on:on}", s => ({ rule: 'prevent', on: s.on, what: 'all', foe: true }))
step("if any damage is done to {on:mon} by attacks during your opponent's next turn, flip a coin. If heads, prevent that damage", s => ({ do: 'lasting', until: "opponent's next turn", effect: { rule: 'prevent on heads', on: s.on } }))
say('block', "during your opponent's next turn, {on:mon}'s attacks cost {n:costs} more, and its Retreat Cost is {m:costs} more.", s => [{ rule: 'cost changes', on: s.on, n: s.n }, { rule: 'retreat changes', on: s.on, n: s.m }].map(effect => ({ do: 'lasting', until: "opponent's next turn", effect })))
say('theirs', "your opponent's {a:pk} or {b:pk}", s => ({ side: 'opponent', of: [s.a, s.b] }))

// ---- Abilities that work by themselves.

// ---- Abilities that are used, and those that wait for something.

// ---- Trainers that go through cards.

// ---- Other Trainers.

// ---- Tools, Energy, Stadiums and special lines.

// ---- Attacks that last, limit or prevent.

// ---- Attacks and cards: deck, hand, discard pile, Prizes, Lost Zone.

// ---- Attacks that count.

// ---- Attacks and coins.

// ---- Other attacks.

// ---- Whole attacks, abilities and other lines
say('attack', "you can use this attack only if {needs:test}.< {b:text}|> (You can't use more than 1 <GX attack{gx:yes}|VSTAR Power> in a game.)", s => ({ needs: s.needs, ...(s.gx ? { gx: true } : { vstar: true }), steps: s.b ?? [] }))
say('attack', '{b:text}', s => ({ steps: s.b })); say('attack', 'this attack can be used even if this Pokemon is on the Bench.< {b:text}|>', s => ({ bench: true, steps: s.b ?? [] })); say('attack', 'if you go first, you can use this attack during your first turn. {b:text}', s => ({ steps: s.b })); say('attack', "you can use this attack only if {needs:test}.< {b:text}|>", s => ({ needs: s.needs, steps: s.b ?? [] }))
say('attack', "<{b:text} |>(You can't use more than 1 GX attack in a game.)", s => ({ gx: true, steps: s.b ?? [] }))
const early = '< (before <your attack|you attack|attacking>)|>'
/** When it can be used. Without "once" it has to say that it is one of those that are used once in a game. */
say('start', `once during your turn${early}`, () => ({ use: 'once' })); say('start', `as often as you like during your turn${early}`, () => ({ use: 'often' })); say('start', 'once during your first turn', () => ({ use: 'once', first: true })); say('start', 'during your turn', () => ({ use: 'once', game: true }))
/** "If this Pokemon is on your Bench, you may" says when it can be used at all, and not what it does. */
const lift = (l: Step[]): Slots => { const [a, ...more] = l; return a?.do === 'if' && !('coins' in a.test) && !('did' in a.test) && a.steps[0]?.do === 'may' ? { needs: a.test, steps: [...a.steps, ...more] } : { steps: l } }
say('doing', '{b:text}', s => lift(s.b)); say('doing', 'you must {b:text}', s => ({ steps: s.b })); say('doing', '{x:using}'); say('doing', 'if {needs:test}, {x:using}', s => (s.x.needs ? undefined : { ...s.x, needs: s.needs }))
say('using', 'you may use this <Ability|power>. {b:text}', s => { const [a, ...l] = s.b, first = a.do === 'if' && a.test.did; return first && a.steps[0].do === 'end turn' ? undefined : { steps: [{ do: 'may', steps: first ? [...a.steps, ...l] : s.b }] } }); say('using', 'you may use this <Ability|power>. If you do, your turn ends. {b:text}', s => ({ steps: [{ do: 'may', steps: s.b }], endsTurn: true })); say('using', 'you may {cost:steps} in order to use this Ability. {b:text}', s => ({ cost: s.cost, steps: [{ do: 'may', steps: s.b }] }))
say('using', 'you may {cost:steps} in order to {b:block}', s => ({ cost: s.cost, steps: [{ do: 'may', steps: s.b }] }))
say('able', '{w:start}, {d:doing}', s => ({ ...s.w, ...s.d }));
// An ability that brings its own card into play, or back.
step('put <it|this Pokemon> onto your Bench', () => ({ do: 'come', to: 'bench' })); step('put <it|this Pokemon> on the bottom of your deck', () => ({ do: 'come', to: 'bottom' })); step('put <it|this Pokemon> into your hand', () => ({ do: 'come', to: 'hand' }))
say('pileName', 'discard pile', () => 'discard'); say('pileName', 'hand', () => 'hand')
say('able', '{w:start}, if this Pokemon is in your {z:pileName}<<,|> and <if |>{t:test}|>, {d:doing}', s => (s.d.needs && s.t ? undefined : { ...s.w, ...s.d, from: s.z, ...yes(s.t, { needs: s.t }) })); say('able', '<if|as long as> {needs:test}, {w:start}, {d:doing}', s => (s.d.needs ? undefined : { ...s.w, ...s.d, needs: s.needs }))
say('limit', "you can't use more than 1 {name:power} Ability <each turn|during your turn>.", s => ({ limit: s.name })); say('limit', "you can't use more than 1 Ability that has {w:quoted} in its name each turn.", s => ({ shares: s.w })); say('limit', "(You can't use more than 1 VSTAR Power in a game.)", () => ({ perGame: 'vstar' }))
say('limit', "this power can't be used if this Pokemon is affected by a Special Condition.", () => ({ notSpecial: true })); say('limit', "this power can't be used if this Pokemon is Asleep, Confused, or Paralyzed.", () => ({ notSpecial: 'turned' }))
say('limit', "the effect of {name:called} doesn't stack.", s => ({ stack: s.name })); say('limit', "you can't <apply|use> more than 1 {name:power} Ability at a time.", s => ({ stack: s.name })); say('limit', "you can't use more than 1 {name:body} Poke-Body between turns.", s => ({ stack: s.name })); g.sign('body', /[A-Z][^.()]*?(?= Poke-Body )/, m => m[0])
say('limit', '(This power works even if this Pokemon is Asleep, Confused, or Paralyzed.)', () => ({})); say('limit', 'this power stops working while this Pokemon is affected by a Special Condition.', () => ({ notSpecial: true })); say('limit', 'this power stops working while this Pokemon is Asleep, Confused, or Paralyzed.', () => ({ notSpecial: 'turned' }))
say('limit', "you can't use more than 1 {name:pokePower} Poke-Power <each turn|during your turn>.", s => ({ limit: s.name })); g.sign('pokePower', /[A-Z][^.()]*?(?= Poke-Power )/, m => m[0]); say('limit', "you can't use this Ability on a Pokemon that would be Knocked Out.", () => ({ bears: true }))
/** Only those that can take the damage counters which follow. */
const bearing = (steps: Step[]): Step[] | undefined => { const at = steps.find(q => q.do === 'may')?.steps ?? steps, take = at.find(q => q.do === 'take'), after = [...at, ...steps].find(q => q.do === 'if')?.steps[0]; if (take?.do !== 'take' || 'zone' in take.to || after?.do !== 'counters' || typeof after.n !== 'number') return undefined; Object.assign(take, { to: { ...take.to, bears: after.n * 10 } }); return steps }
g.sign('power', /[A-Z][^.()]*?(?= Ability )/, m => m[0]); /** "If you use this Ability, your turn ends" is about all of it, whatever came of it. */
const ends = (x: Slots): Slots => { const l = x.steps?.at(-1); return l?.do === 'if' && l.test.used && l.steps[0].do === 'end turn' ? { ...x, steps: x.steps.slice(0, -1), endsTurn: true } : x }
say('limits', '{a:limit}< {b:limits}|>', s => ({ ...s.a, ...s.b }))
say('ability', '{x:able}< {l:limits}|>', s => { const { game, ...x } = ends(s.x); if (s.l?.bears) { const { bears: _, ...l } = s.l; return x.steps && bearing(x.steps) && !game ? { ...x, ...l } : undefined } if (x.when === 'fed' && s.l?.limit) return undefined; return s.l && !x.steps && Object.keys(s.l).some(k => k !== 'notSpecial' && k !== 'stack') || s.l?.stack && !x.always && x.when !== 'checkup' && x.when !== 'fed' || game && s.l?.perGame !== 'vstar' ? undefined : { ...x, ...s.l } })
say('ability', 'you must {cost:steps} in order to use this Ability. {x:ability}', s => (s.x.use && !s.x.cost ? { ...s.x, cost: s.cost } : undefined))
say('able', `<once during your turn${early}, |>when you <play|put> this Pokemon from your hand to evolve 1 of your <{active:active} |>Pokemon< during your turn${early}|>, {d:doing}`, s => (s.active ? undefined : { when: 'evolve', ...s.d })); say('active', 'Active')
say('able', `<once during your turn${early}, |>when you <play|put> this Pokemon from your hand onto your Bench< during your turn${early}|>, {d:doing}`, s => ({ when: 'bench', ...s.d }))
say('able', "if this Pokemon is <your Active Pokemon|in the Active Spot> and is damaged by <an opponent's attack|an attack from your opponent's Pokemon> (even if <this Pokemon|it> is Knocked Out), {b:text}", s => ({ when: 'damaged', needs: { on: { who: 'this' }, at: 'active' }, steps: s.b }))
say('able', '{e:passive}<.|>< {x:remove}|>', s => ({ always: s.e })); say('able', '<if|as long as> {needs:test}, {e:passive}.', s => under(s, 'always'))
say('pair', '{a:passive}<,|> and {b:passive}', s => [s.a, s.b]); say('pair', '{a:passive}. {b:passive}', s => (s.a.on?.who === 'this' ? [s.a, s.b] : undefined)); say('pair', "{a:passive}, recovers from all Special Conditions, and can't be affected by any Special Conditions", s => [s.a, { rule: 'no conditions', on: { who: 'it' }, cure: true }]); const both = (s: Slots, key: string) => { const l = s.p.map((e: Lasting) => meant(s.needs ?? { on: s.p[0].on }, e)); return l.every(Boolean) && !holds(l, o => o.who === 'it') ? { ...yes(s.needs, { needs: s.needs }), [key]: l[0], also: l.slice(1) } : undefined }
say('able', '{p:pair}.', s => both(s, 'always')); say('able', '{p:both}', s => both(s, 'always')); say('able', "this Pokemon can't <attack|use attacks> unless {t:test}.", s => ({ needs: { not: s.t }, always: { rule: 'no attack', on: { who: 'this' } } }))
say('able', `once during your turn${early}, when this Pokemon moves from your Bench to the Active Spot, {d:doing}`, s => ({ when: 'front', ...s.d })); say('able', '<if|as long as> {needs:test}, {p:pair}.', s => both(s, 'always'))
say('able', 'if this Pokemon is in the Active Spot and is Knocked Out, flip a coin. If heads, {n:fewer}.', s => ({ needs: { on: { who: 'this' }, at: 'active' }, always: { rule: 'prizes', on: { who: 'this' }, n: s.n, coin: true } }))
// ---- When something happens to it.
say('fuel', '<a |an |>{of:energy}', s => [s.of]); say('fuel', 'a {a:type}, {b:type}, or {c:type} basic Energy card', s => [s.a, s.b, s.c].map(type => ({ is: 'energy', type, basic: true }))); say('when', '<when|whenever>'); say('your', '<your|you>')
const fed = (s: Slots, more: object = {}): Slots | undefined => (s.of.some((k: Kind) => k.special && k.basic) || s.d.needs ? undefined : { when: 'fed', fed: { by: 'you', of: s.of }, ...put(s.d, 'it', { who: 'this' }), ...more })
say('able', '{w:when} you attach {of:fuel} from {y:your} hand to this Pokemon< during your turn|>, {d:doing}', s => fed(s)); say('able', `once during your turn${early}, when you attach {of:fuel} from {y:your} hand to this Pokemon, {d:doing}`, s => fed(s, { use: 'once' }))
say('able', `once during your turn${early}, if {needs:test}, when you attach {of:fuel} from {y:your} hand to <it|this Pokemon>, {d:doing}`, s => fed(s, { use: 'once', needs: s.needs }))
say('feeds', "{w:when} your opponent attaches {of:fuel} from their hand to <1 of their|a> Pokemon, {d:doing}", s => fed(s, { fed: { by: 'opponent', any: true, of: s.of } })); say('feeds', '{w:when} you attach {of:fuel} from {y:your} hand to 1 of your Pokemon, {d:doing}', s => fed(s, { fed: { by: 'you', any: true, of: s.of } }))
say('able', '{x:feeds}'); say('able', '<if|as long as> {needs:test}, {x:feeds}', s => ({ ...s.x, needs: s.needs }))
say('able', "<if|when> this Pokemon is <<your Active Pokemon|in the Active Spot> and is{active:yes} |>Knocked Out by <damage from an attack from your opponent's Pokemon|<damage from |>an opponent's attack>, {d:doing}", s => (s.d.needs ? undefined : { when: 'beaten', ...yes(s.active, { needs: { on: { who: 'this' }, at: 'active' } }), ...s.d }))
say('able', '{e:keepsTools} If it loses this Ability, discard {a:tools} from it until only {n:n} remains.', s => ({ always: s.e })); say('keepsTools', '{e:passive}.', s => (s.e.rule === 'tools' ? s.e : undefined))
say('able', 'if this Pokemon has any <{t:type} |>Energy attached and is damaged by an attack, flip a coin. If heads, prevent that damage.', s => ({ needs: { on: { who: 'this' }, has: 'energy', type: s.t }, always: { rule: 'prevent on heads', on: { who: 'this' } } }))
say('pause', '<at any time<s|> between turns|between turns|during Pokemon Checkup>'); say('checkup', '{w:pause}, {b:text}', s => ({ steps: s.b })); say('checkup', '{b:steps} <between turns|during Pokemon Checkup>.', s => ({ steps: s.b }))
/** Poison and Burns that do more than usual: only what comes on top. */
const extra = (s: Slots, n: number) => (n > 0 ? { steps: [{ do: 'if', test: { on: { side: 'opponent', at: 'active' }, has: s.w }, steps: [{ do: 'counters', n, on: { side: 'opponent', at: 'active' } }] }] } : undefined)
say('checkup', "put {n:n} more damage counter<s|> on your opponent's {w:special} Pokemon <between turns|during Pokemon Checkup>.", s => extra(s, s.n)); say('checkup', "put {n:n} damage counters instead of {u:n} on your opponent's {w:special} Pokemon <between turns|during Pokemon Checkup>.", s => (s.u === { poisoned: 1, burned: 2 }[s.w as string] ? extra(s, s.n - s.u) : undefined))
say('able', '{c:checkup}', s => ({ when: 'checkup', steps: s.c.steps })); say('able', '<if|as long as> {needs:test}, {c:checkup}', s => ({ when: 'checkup', needs: s.needs, steps: s.c.steps }))
say('able', "if {needs:test}, this Pokemon may use an attack it has twice. If the first attack Knocks Out your opponent's Active Pokemon, you may attack again after your opponent chooses a new Active Pokemon.", s => ({ needs: s.needs, always: { rule: 'attacks twice', on: { who: 'this' } } }))
say('remove', '<(|>Remove any Special Conditions affecting <those|that> Pokemon.<)|>')

const rule = (wordings: string | string[], build: (s: Slots) => object) => say('line', wordings, s => ({ kind: 'rule', ...build(s) }))
say('line', 'you can <use|play> this card only if you {cost:steps}. {b:text}', s => ({ kind: 'play', cost: s.cost, steps: s.b })); say('line', 'you can <use|play> this card only when it is the last card in your hand. {b:text}', s => ({ kind: 'play', needs: { hand: 0 }, steps: s.b })); say('line', 'you can <use|play> this card only if {needs:test}. {b:text}', s => ({ kind: 'play', needs: s.needs, steps: s.b })); say('line', "play this card as if it were a {n:n}-HP <Basic [C]|[C] Basic> Pokemon. This card can't be affected by any Special Conditions and can't retreat. {x:away}", () => ({ kind: 'always', effect: { rule: 'no conditions', on: { who: 'this' } }, also: [{ rule: 'no retreat', on: { who: 'this' } }] })); say('line', "play this card as if it were a {n:n}-HP <Basic [C]|[C] Basic> Pokemon. {x:away} This card can't retreat.", () => ({ kind: 'always', effect: { rule: 'no retreat', on: { who: 'this' } } }))
/** "If you do" is true for sure where the first thing has to be done to play the card. */
const unmust = (v: any): any => (Array.isArray(v) ? v.filter(q => q?.do !== 'must').map(unmust) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, q]) => [k, unmust(q)])) : v)
const must = ([a, b, ...more]: any[]) => (a?.do === 'take' && a.from.zone === 'hand' && b?.do === 'if' && b.test.did && !more.length ? { kind: 'play', cost: [a], steps: b.steps } : undefined)
const DOLL = "discard this Pokemon< from play|>.< (This doesn't count as a Knocked Out Pokemon.)|>"
say('line', `play this Pokemon as if it were a [C] Basic Pokemon. (this Pokemon counts as a Trainer card as well, but if this Pokemon is Knocked Out, this counts as a Knocked Out Pokemon.) this Pokemon can't be affected by any Special Conditions and can't retreat. At any time during your turn before your attack, you may ${DOLL}`, () => ({ kind: 'always', effect: { rule: 'no conditions', on: { who: 'this' } }, also: [{ rule: 'no retreat', on: { who: 'this' } }] }))
say('line', `play this Pokemon as if it were a Basic Pokemon. While in play, this Pokemon counts as a <[C] |>Pokemon <(as well as a Trainer card)|(instead of a Trainer card)>. this Pokemon has no attacks< of its own|>, can't retreat, and can't be <affected by any Special Conditions|Asleep, Confused, Paralyzed, or Poisoned>. If this Pokemon is Knocked Out, it doesn't count as a Knocked Out Pokemon.< (Discard it anyway.)|> At any time during your turn<,|> before your attack, you may ${DOLL}`, () => ({ kind: 'always', effect: { rule: 'no conditions', on: { who: 'this' } }, also: [{ rule: 'no retreat', on: { who: 'this' } }, { rule: 'prizes', on: { who: 'this' }, n: 'none' }] }))
say('line', "if <this Baby Pokemon is your Active Pokemon|your Active Pokemon is a Baby Pokemon> and your opponent <announces an attack|tries to attack>, your opponent flips a coin (before doing anything <else|required in order to use that attack>). If tails, your opponent's turn ends< without an attack|>.", () => ({ kind: 'always', needs: { on: { who: 'this' }, at: 'active' }, effect: { rule: 'attacks need heads', on: { side: 'opponent', at: 'active' } } }))
// ---- What is attached: every sentence is something by itself.
step('discard this card', () => ({ do: 'shed' })); const HERE = 'this card is attached to', mine: Mon = { who: 'attached' }, small = "< (Has no effect other than providing Energy.)|>< (Doesn't count as a basic Energy card.)| (Doesn't count as a basic Energy card when not in play.)| (Doesn't count as a basic Energy card when not in play and has no effect other than providing Energy.)|>"
g.sign('glyphs', /(?:\[[A-Z]\])+/, m => [...m[0].matchAll(/\w/g)].map(q => q[0])); g.sign('either', /\[[A-Z]\](?: Energy)?(?:(?:, (?:and |or )?| and | or )\[[A-Z]\](?: Energy)?)+/, m => [...m[0].matchAll(/\[(\w)\]/g)].map(q => q[1]).join(''))
say('gives', '{u:glyphs} Energy', s => s.u); say('gives', 'every type of Energy but provides <only |>{n:n} Energy at a time', s => Array<string>(s.n).fill('*')); say('gives', '{n:n} in any combination of {u:either}', s => Array<string>(s.n).fill(s.u)); say('gives', '{u:either}< Energy|><,|> but provides only {n:n} Energy at a time', s => Array<string>(s.n).fill(s.u))
say('piece', `<as long as this card is attached to a Pokemon, it|this card|while in play, this card|while this card is attached to a Pokemon, it|when this card is attached to a Pokemon, <it|this card>> provides {u:gives}.${small}`, s => ({ kind: 'provides', units: s.u }))
say('piece', '<if|as long as|while> {needs:where}, <this card|it> provides {u:gives}< instead|>.', s => ({ kind: 'provides', units: s.u, needs: s.needs })); say('piece', 'this card provides {u:gives} only while <this card|it> is attached to <a |an |>{k:pk}.', s => ({ kind: 'provides', units: s.u, needs: { on: mine, is: [s.k] } }))
say('where', `${HERE} <a |an |>{k:pk}`, s => (only(s.k) ? { on: mine, is: [s.k] } : undefined)); say('where', `${HERE} <a |an |>{k:pk} that doesn't have a Rule Box< (Pokemon ex, Pokemon V, etc. have Rule Boxes)|>`, s => ({ on: mine, is: [{ ...s.k, box: false }] })); say('where', `${HERE} a Pokemon that isn't a {a:pk} or <a |>{b:pk}`, s => ({ not: { on: mine, is: [s.a, s.b] } }))
say('where', `${HERE} <a |an |>{a:pk} or <a |an |>{b:pk}`, s => ({ on: mine, is: [s.a, s.b] })); say('where', 'you have more Prize cards remaining than your opponent, and if {t:where}', s => ({ both: [{ prizes: 'you are behind' }, s.t] })); say('where', 'the Pokemon this card is attached to has any other Special Energy attached', () => ({ on: mine, others: true }))
const joins = (s: Slots) => ({ kind: 'attached', ...yes(typeof s.at === 'string' && s.at, { at: s.at }), ...yes(typeof s.at !== 'string', { to: s.at }), steps: put(s.b, 'that', { who: 'this' }) }); say('spot', '<a Pokemon|1 of your Pokemon>', () => ''); say('spot', 'a {k:pk}', s => only(s.k)); say('spot', 'your Active Pokemon', () => 'active'); say('spot', '1 of your Benched Pokemon', () => 'bench')
say('piece', 'when you attach this card from your hand to {at:spot}, {b:block}', joins); say('piece', 'when you attach this card from your hand to {at:spot}, {b:block} {c:after}', s => joins({ at: s.at, b: within(s.b, s.c) }))
step('switch that Pokemon with 1 of your Benched Pokemon', () => ({ do: 'switch', who: 'you', by: 'you', what: 'this', that: true }) as unknown as Step); step('switch that Pokemon with your Active Pokemon', () => ({ do: 'switch', who: 'you', by: 'you', what: 'this up', that: true }) as unknown as Step)
say('piece', 'this card can <only be attached|be attached only> to <a |an |>{k:pk}.<| If this card is attached to anything other than <a |an |>{o:pk}, discard this card.>', s => (s.o && JSON.stringify(s.o) !== JSON.stringify(s.k) ? undefined : { kind: 'only', of: [s.k] })); say('piece', '(If this card is attached to anything other than <a |an |>{o:pk}, discard this card.)', s => ({ kind: 'only', of: [s.o] })); say('piece', "if the Pokemon this card is attached to isn't <a |an |>{o:pk}, discard this card.", s => ({ kind: 'only', of: [s.o] }))
say('piece', ['if this card is attached to 1 of your Pokemon, discard it at the end of <your|the> turn.', 'at the end of your turn, discard this card.', 'discard this card at the end of the turn it was attached.'], () => ({ kind: 'leaves', after: 'your turn' })); say('piece', "if this card is attached to 1 of your Pokemon, discard it at the end of your opponent's turn.", () => ({ kind: 'leaves', after: "opponent's turn" }))
say('piece', "attach this card to 1 of your <Pokemon|{k:pk}|{e:evolved}{a:type}, {b:type}, or {c:type} Pokemon>< in play| that doesn't <already |>have a Pokemon Tool< card|> attached to it|>.< If that Pokemon is Knocked Out, discard this card.|>", s => { const of = s.a ? [s.a, s.b, s.c].map(type => ({ is: 'pokemon', type, ...yes(s.e, { stage: 'evolution' }) })) : s.k && only(s.k) ? [s.k] : null; return of ? { kind: 'only', of } : { kind: 'rule', rule: 'tool' } }); say('evolved', '<Evolved{x:yes} |>', s => !!('x' in s))
say('piece', "that Pokemon may use this card's attack instead of its own.", () => ({ kind: 'always', effect: { rule: 'borrows', on: mine, from: [], own: true } }))
say('piece', `if the Pokemon this card is attached to is damaged by {a:attacks}, it takes {n:n} less damage${AFTER}, and discard this card.`, s => ({ kind: 'always', effect: { rule: 'takes less', on: mine, n: s.n, ...s.a, once: true } })); say('piece', '{e:passive}. Then, discard this card.', s => (s.e.rule === 'survives' && s.e.on.who === 'attached' ? { kind: 'always', effect: { ...s.e, once: true } } : undefined))
say('piece', "if that Pokemon's remaining HP is {n:n} or less, it has no Retreat Cost.", s => ({ kind: 'always', needs: { on: mine, hp: s.n }, effect: { rule: 'free retreat', on: mine } }))
say('piece', '{e:passive}. Ignore this effect if the Pokemon <that |>this card is attached to isn\'t {t:type}.', s => ({ kind: 'always', needs: { on: mine, is: [{ is: 'pokemon', type: s.t }] }, effect: s.e })); say('piece', '{e:passive}. Ignore this effect unless the Attacking Pokemon is {t:type} or has Dark in its name.', s => ({ kind: 'always', needs: { on: mine, is: [{ is: 'pokemon', type: s.t }, { is: 'pokemon', whose: 'Dark' }] }, effect: s.e }))
say('piece', `<the |>attacks <used by|of> the {w:special} Pokemon this card is attached to do {n:n} more damage to {to:target}${BEFORE}.`, s => ({ kind: 'always', needs: { on: mine, has: s.w }, effect: { rule: 'deals more', on: mine, n: s.n, to: s.to } }))
say('piece', "<if|when> {on:mon} is <<your Active Pokemon|in the Active Spot> and is{active:yes} |>Knocked Out by <damage from an attack from your opponent's Pokemon|<damage from |>an opponent's attack>, {b:text}", s => (s.on.who === 'attached' ? { kind: 'beaten', on: s.on, ...yes(s.active, { needs: { on: { who: 'this' }, at: 'active' } }), steps: put(s.b, 'that', { who: 'this' }) } : undefined))
say('piece', '{e:passive}{z:closed}', s => (s.e.rule === 'borrows' && s.e.on.who === 'attached' ? { kind: 'always', effect: s.e } : undefined)); say('piece', '<if|as long as> {needs:test}, {p:pair}.', s => { const u = s.needs.on?.who === 'attached' || s.needs.not?.on?.who === 'attached' ? both(s, 'effect') : undefined; return u && { kind: 'always', ...u } })
say('test', '{on:mon} is <on your Bench{b:yes}|in the Active Spot|your Active Pokemon>', s => (s.on.who === 'attached' ? { on: s.on, at: 'b' in s ? 'bench' : 'active' } : undefined)); passive(`the attacks of {on:on} do {n:n} less damage to your opponent's Pokemon${BEFORE}`, s => ({ rule: 'deals less', on: s.on, n: s.n }))
say('piece', "provides {u:glyphs} energy. Doesn't count as a basic Energy card.", s => ({ kind: 'provides', units: s.u })); say('block', "switch 1 of the Defending Pokemon with 1 of your opponent's Benched Pokemon. Your opponent chooses the Benched Pokemon to switch.", () => [{ do: 'switch', who: 'opponent', by: 'opponent' }])
say('line', '{x:piece}'); say('part', '{x:piece}'); say('part', '{e:passive}<.|{z:closed}>', s => ({ kind: 'always', effect: s.e })); say('part', '{p:pair}.', s => { const u = both(s, 'effect'); return u && { kind: 'always', ...u } }); say('part', '<if|as long as> {needs:test}, {e:passive}.', s => { const u = under(s, 'effect'); return u && { kind: 'always', ...u } })
say('part', "if {on:mon} is <your Active Pokemon|in the Active Spot> and is damaged by <an opponent's attack|an attack from your opponent's Pokemon> (even if <that Pokemon|this Pokemon|it> is Knocked Out), {b:text}", s => (s.on.who === 'attached' ? { kind: 'damaged', on: s.on, steps: s.b } : undefined))
say('parts', '{a:part}', s => [s.a]); say('parts', '{a:part} {b:parts}', s => [s.a, ...s.b])
/** Only for cards that are attached: what is said about others has no place among these. */
say('line', '{a:part} {b:parts}', s => { const parts = [s.a, ...s.b]; return holds(parts, o => o.who === 'attached' || ['provides', 'attached', 'only', 'leaves'].includes(o.kind)) && !holds(parts, o => o.who === 'it') ? { kind: 'several', parts } : undefined })
say('away', `at any time during your turn${early}, you may discard this card from play.`); say('line', 'if you go first, you may <use|play> this card during your first turn. {b:text}', s => ({ kind: 'play', steps: s.b })); say('line', '{b:text}', s => (holds(s.b, o => o.do === 'must') ? must(unmust(s.b)) : { kind: 'play', steps: s.b }));
say('line', "{w:pause}, put {n:n} more damage counter<s|> on each {k:special} {p:pk} (both yours and your opponent's).", s => ({ kind: 'checkup', steps: [{ do: 'counters', n: s.n, on: some({ ...s, side: 'both' }, { pick: 'all', sick: s.k }) }] })); say('line', 'you can use this card only if you go second, and only during your first turn. {b:text}', s => ({ kind: 'play', needs: { early: true, second: true }, steps: s.b }));
say('line', "{b:text} You can't use this card during your first turn.", s => (holds(s.b, o => o.do === 'must') ? undefined : { kind: 'play', needs: { not: { early: true } }, steps: s.b })); say('hopeless', "<(|>If you can't <discard|shuffle> <a card|{n:n} cards>< from your hand|< from your hand|> into your deck|>, you can't <play|use> this card.<)|>"); say('line', '{a:steps}. {x:hopeless} {b:text}', s => (s.a.length === 1 && ['discard', 'shuffle in'].includes(s.a[0].do) ? { kind: 'play', cost: s.a, steps: s.b } : undefined)); say('line', '{a:steps}. {x:hopeless} Then, {b:text}', s => (s.a.length === 1 && ['discard', 'shuffle in'].includes(s.a[0].do) ? { kind: 'play', cost: s.a, steps: s.b } : undefined)); say('line', '{e:passive}.', s => ({ kind: 'always', effect: s.e })); say('line', '{p:pair}.', s => { const u = both(s, 'effect'); return u && { kind: 'always', ...u } }); say('line', '{w:pause}, {b:text}', s => ({ kind: 'checkup', steps: s.b })); say('line', '<if|as long as> {needs:test}, {e:passive}.', s => { const u = 'on' in s.needs && s.needs.on.who === 'this' ? undefined : under(s, 'effect'); return u && { kind: 'always', ...u } })
say('line', "if {on:mon} is <your Active Pokemon|in the Active Spot> and is damaged by <an opponent's attack|an attack from your opponent's Pokemon> (even if <that Pokemon|this Pokemon|it> is Knocked Out), {b:text}", s => (s.on.who === 'attached' ? { kind: 'damaged', on: s.on, steps: s.b } : undefined))
// A Stadium says it about "that player", see `yours`.
say('stadium', '{x:ability}', s => { const { use, needs, cost, steps, endsTurn, ...more } = s.x; return use === 'once' && steps && !Object.keys(more).length ? { kind: 'stadium', use, needs, cost, steps, endsTurn } : undefined })
rule(['you may play only 1 Supporter card during your tur', 'you can play only 1 Supporter card each turn. When you play this card, put it next to your Active Pokemon. When your turn ends, discard this card.', `you may play only 1 Supporter card during your turn${early}.`, 'you can play only one Supporter card each turn. When you play this card, put it next to your Active Pokemon. When your turn ends, discard this card.'], () => ({ rule: 'supporter' }))
rule(['you may play any number of Item cards during your turn.', `you may play as many Item cards as you like during your turn${early}.`], () => ({ rule: 'items' }))
rule(['this card stays in play after being played. Discard this card if another Stadium card comes into play.', 'this Stadium stays in play when you play it. Discard it if another Stadium comes into play. If a Stadium with the same name is in play, you can\'t play this c', "you may play only 1 Stadium card during your turn. Put it next to the Active Spot, and discard it if another Stadium comes into play. A Stadium with the same name can't be pla"], () => ({ rule: 'stadium' })); rule(["this <card|Stadium> stays in play when you play it. Discard <this card|it> if another Stadium< card|> comes into play.<| If <another card|a Stadium> with the same name is in play, you can't play this card.>", "you may play only 1 Stadium card during your turn. Put it next to the Active Spot, and discard it if another Stadium comes into play. A Stadium with the same name can't be played."], () => ({ rule: 'stadium' }))
rule(["attach a Pokemon Tool to 1 of your Pokemon that doesn't already have a Pokemon Tool attached< to it|>.", 'you may attach any number of Pokemon Tools to your Pokemon during your turn. You may attach only 1 Pokemon Tool to each Pokemon, and it stays attached.'], () => ({ rule: 'tool' }))
rule("you can't have more than 1 ACE SPEC card in your deck.", () => ({ rule: 'ace spec' })); rule("when 1 of your Pokemon becomes a Mega Evolution Pokemon, your turn ends.", () => ({ rule: 'mega ends turn' }))
rule("you can't have more than 1 Pokemon Star in your deck.", () => ({ rule: 'star' })); rule('you may have up to 4 Basic Pokemon cards in your deck with Unown in their names.', () => ({ rule: 'unown' }))
rule("you can't have more than 1 Prism Star card with the same name in your deck. If a Prism Star card would go to the discard pile, put it in the Lost Zone instead.", () => ({ rule: 'prism star' }))
rule("as long as this Pokemon is on your Bench, prevent all damage done to this Pokemon by attacks (both yours and your opponent's).", () => ({ rule: 'bench is safe' }))
rule('this Pokemon retains the attacks, Abilities, Weakness, Resistance, and Retreat Cost of its previous Evolution.', () => ({ rule: 'inherits' }))
rule('this Pokemon is both {a:type}{b:type} type.', s => ({ rule: 'types', types: [s.a, s.b] }))
rule('you may have as many of this card in your deck as you like.', () => ({ rule: 'any number' })); rule("you can't have more than 1 <this Pokemon|Radiant Pokemon> in your deck.", () => ({ rule: 'one in deck' })); rule('when 1 of your Pokemon becomes this Pokemon, your turn ends.', () => ({ rule: 'mega ends turn' }))
g.sign('level', /[A-Zt][^.]*?(?: [A-Z0-9]\w*)*(?=\. )/, m => m[0]); rule('put this card onto your Active {l:level}. <this Pokemon|{n:called}> can use any attack, Poke-Power, or Poke-Body from its previous <Level|level>.', () => ({ rule: 'inherits' }))
say('ruleBox', 'this Pokemon'); say('ruleBox', '<your |a |><Mega Evolution |>Pokemon< ex|-ex|-EX|-GX| V| VMAX| VSTAR| V-UNION>'); say('ruleBox', 'your TAG TEAM'); say('ruleBox', '1 of your Pokemon-GX')
rule(['when {x:ruleBox} <is|has been> Knocked Out, your opponent takes {n:n} Prize ca<rd|rds|><.|>'], s => ({ rule: 'prizes', n: s.n }))

const HEAD = /^((?:\[[GRWLPFDMYNC+-]\])+) ?([^:]+?): ?(?:(\d+)([+x-]?) damage\.? ?)?(.*)$/, ABILITY = /^(Ability|Poke-Power|Poke-Body|Pokemon Power|Ancient Trait): ?([^.!?]+[!?]?)\.? (.+)$/
/** Cards say the same in several ways that mean nothing by themselves. */
const plain = (text: string) => text.replace(/\b(from|to|in) you (hand|deck|discard pile|Bench)\b/g, '$1 your $2').replace(/\(before your attack you may/, '(before your attack), you may').replace(/\bhis or (her|his)\b/g, 'their').replace(/\bhe or she\b/g, 'they').replace(/\s+/g, ' ').trim()
const DOES: Record<string, string> = { does: 'do', has: 'have', searches: 'search', discards: 'discard', shuffles: 'shuffle', attaches: 'attach', flips: 'flip', reveals: 'reveal', shows: 'show', puts: 'put', draws: 'draw', heals: 'heal', moves: 'move', switches: 'switch', removes: 'remove', attacks: 'attack' }
/** What a Stadium says about the player whose turn it is, said to that player. Null if it is about something else. */
export function yours(text: string): string | null {
  if (!/^Once during each player's turn\b/.test(text)) return null
  const t = plain(text).replace("each player's turn", 'your turn').replace(/\b(that|the|this|a) player's\b/gi, 'your').replace(/\b(that|the|this|a) player\b/gi, 'you').replace(/\btheir\b/g, 'your').replace(/\bthey\b/gi, 'you')
  // "If heads, you draw a card" is "If heads, draw a card" elsewhere.
  return t.replace(new RegExp(`\\b(${Object.keys(DOES).join('|')})\\b`, 'g'), w => DOES[w]).replace(new RegExp(`, you (?=(${Object.values(DOES).join('|')})\\b)`, 'g'), ', ').replace(/\bto the opponent\b/g, 'to your opponent').replace(/\b(opponent reveal) your\b/g, '$1 their')
}
/** One Pokémon that needs no choice, so that "it" can only be that one. */
const one = (m: Slots | undefined) => !!m && (m.who === 'this' || m.who === 'defending' || m.at === 'active' && (m.side === 'you' || m.side === 'opponent'))
export const put = (v: any, who: string, m: unknown): any => (Array.isArray(v) ? v.map(q => put(q, who, m)) : v && typeof v === 'object' ? (v.who === who && !v.do ? m : Object.fromEntries(Object.entries(v).map(([k, q]) => [k, put(q, who, m)]))) : v)
/** Puts in what "it", "that Pokemon" and "the new Active Pokemon" stand for, and joins "draw 3 cards" with "if so, draw 5 instead". What stays open is found by `sound`. */
function resolve(v: any, up: { who?: string } = {}): any {
  if (!v || typeof v !== 'object') return v
  if (!Array.isArray(v)) return Object.fromEntries(Object.entries(v).map(([k, q]) => [k, resolve(q, up)]))
  const out: any[] = []
  for (let s of v) {
    const last = out.at(-1)
    if (last?.do === 'condition' && one(last.on) && (s?.do === 'lasting' || s?.do === 'heal' || s?.do === 'strip')) s = put(put(s, 'it', last.on), 'that', last.on)
    // What was healed and what happens to it then are about the same one.
    if (last?.do === 'heal' && (last.on.pick === 1 || one(last.on)) && s?.do === 'if' && s.test.did && holds(s.steps, o => o.who === 'that')) { out[out.length - 1] = same(last.on, [{ ...last, on: THAT }, s]); continue }
    if (s?.do === 'if' && one(s.test.on)) s = { ...s, steps: s.steps.map((q: any) => (q.do === 'knock out' || q.do === 'devolve' ? put(put(q, 'it', s.test.on), 'that', s.test.on) : q.do === 'heal' ? put(q, 'it', s.test.on) : q)) }
    // The same with "you may" in front of both.
    if (s?.do === 'if' && s.steps.length === 1 && s.steps[0].do === 'may' && s.steps[0].steps.length === 1 && s.steps[0].steps[0].instead && last?.do === 'may' && last.steps.length === 1 && last.steps[0].do === s.steps[0].steps[0].do && !last.steps[0].or) { out[out.length - 1] = { ...last, steps: [{ ...last.steps[0], or: { if: s.test, n: s.steps[0].steps[0].n } }] }; continue }
    if (up.who && s?.do && holds(s, o => o.who === 'new') && !holds(s, o => o.do === 'switch')) s = put(s, 'new', { side: up.who, at: 'active' })
    if (s?.do === 'if' && s.steps.length === 1 && s.steps[0].instead && last?.do === s.steps[0].do && !last.or) { out[out.length - 1] = { ...last, or: { if: s.test, n: s.steps[0].n } }; continue }
    // Whoever is Active after a switch is the Defending Pokémon from then on.
    if (up.who === 'opponent') s = put(s, 'defending', { side: 'opponent', at: 'active' })
    s = resolve(s, up); if (s?.do === 'switch') up.who = s.who; out.push(s)
  }
  return out
}
/** Whether everything that is spoken of in the data exists: coins that were flipped, players, attacks of this card. */
function sound(v: Slots, names: Set<string>, printed: number | undefined): boolean {
  const heads = holds(v, o => o.count === 'heads' || typeof o.heads === 'number' || !!o.coins && o.do !== 'flip')
  if (heads && !holds(v, o => o.do === 'flip')) return false
  if (holds(v, o => typeof o.attack === 'string' && !names.has(o.attack)) || holds(v, o => o.printed !== undefined && o.printed !== printed)) return false
  if (holds(v, o => o.that === true) && !holds(v, o => o.kind === 'attached' || o.kind === 'beaten')) return false
  if (holds(v, o => !!o.it) && !holds(v, o => o.do === 'strip' && o.from.who === 'this') || holds(v, o => !!o.beaten) && printed === undefined && !holds(v, o => o.do === 'base' || o.do === 'damage')) return false
  // "You may discard this and that. If you do" needs both of them.
  if (holds(v, o => o.do === 'may' && o.steps.filter((q: Step) => q.do === 'strip').length > 1)) return false
  if (holds(v, o => o.do === 'must') || holds(v, o => o.who === 'moved') && !holds(v, o => o.do === 'switch')) return false
  if (holds(v, o => o.who === 'new' || !!o.instead) || holds(v.steps, o => o.who === 'it')) return false
  if (holds(v, o => o.count === 'discarded') && !holds(v, o => o.do === 'strip' || o.do === 'discard' || o.do === 'mill') || holds(v, o => o.count === 'found') && !holds(v, o => o.do === 'reveal' && o.hand === 'opponent' || o.do === 'by' && o.who === 'opponent' && holds(o.steps, q => q.do === 'reveal'))) return false
  // "That Pokemon" is the one that got something, and only if it did.
  if (holds(v, o => o.count === 'taken') && !holds(v, o => o.was === 'hit')) return false
  const apart = (q: any): any => (Array.isArray(q) ? q.map(apart) : q && typeof q === 'object' ? q.do === 'each' ? {} : Object.fromEntries(Object.entries(q).map(([k, x]) => [k, apart(x)])) : q)
  if (holds(apart(v), o => o.who === 'that') && !v.fed?.any && !(holds(v, o => o.do === 'take' && !!o.to && !o.to.zone && !o.to.spread) && holds(v, o => o.do === 'if' && !!o.test.did))) return false
  // "Their" needs somebody it stands for, and that player is never told to use the cards of the one who speaks.
  const owners = (q: unknown, by: string | null): boolean => {
    if (!q || typeof q !== 'object') return true
    const o = q as Slots, now = o.do === 'by' ? o.who as string : by
    if ((o.who === 'them' || o.hand === 'them') && !now) return false
    if (now && o !== v && o.do !== 'by' && (o.who === 'you' || o.hand === 'you' || o.side)) return false
    return Object.values(o).every(x => owners(x, now))
  }
  // A card comes from where its ability is used, and that is all such an ability is for.
  if (holds(v, o => o.do === 'come') !== !!v.from) return false
  return owners(v, null)
}
const clean = (v: unknown): any => (Array.isArray(v) ? v.map(clean) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k, q]) => q !== undefined && k !== 'printed' && k !== 'it' && k !== 'that').map(([k, q]) => [k, clean(q)])) : v)

/** Reads the text of one card. `name` may have the set behind it, as in the plugin: "Name (SET)". */
export function readPokemon(card: { name: string; text: string; /** Trainers and Energy have none. */ hp?: string }): Line[] {
  const own = card.name.replace(/ \([^()]*\)$/, ''), lines = card.text.split(' | ').map(l => l.trim()).filter(Boolean)
  const names = new Set(lines.flatMap(l => HEAD.exec(l)?.[2] ?? []))
  // Older cards call themselves by their name. What is attached says "this card" today.
  const word = own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), tied = !card.hp && new RegExp(`(?<![\\w-])${word} (is attached|provides|can be attached|can only be attached|counts as)|Attach ${word} to|discard ${word}\\.`).test(card.text), called = (s: string) => (tied ? s.replace(new RegExp(`(?<![\\w-])${word}(?![\\w-])`, 'g'), 'this card') : s)
  const itself = new RegExp(`(?<![\\w-])${own.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/^(.+) LV\\\.X$/, '$1(?: LV\\.X)?')}(?![\\w-])(?! ex\\b| V\\b)`, 'g'), body = (raw: string, s = called(raw).replace(/ \((Pokemon|Radiant)[^()]*(have|has|with) Rule Box(es)?\.?\)/, '').replace(/ \(This includes (new |all )?Pokemon that come into play[^()]*\)/, '')) => plain(card.hp ? s.replace(itself, 'this Pokemon').replace(/\bthis this Pokemon/g, 'this Pokemon').replace(/''[^']*this Pokemon[^']*''/g, q => q.replace('this Pokemon', own)) : s)
  return lines.map((text): Line => {
    const head = HEAD.exec(text), able = head ? null : ABILITY.exec(text), rest = body(head ? head[5] : able ? able[3] : text), turn = head || able || card.hp ? null : yours(rest), n = head?.[3] ? Number(head[3]) : undefined, op = head?.[4]
    const manual = (why: 'unknown' | 'ambiguous' | 'odd', from: string): Line => ({ kind: 'manual', text, why, rest: from })
    if (!head && !able && /^\[[^\]]*\]\[|^(Ability|Poke-|Pokemon Power|Ancient Trait)/.test(text)) return manual('odd', text)
    const r = head && !rest ? { ok: true as const, value: { steps: [] } } : g.read(head ? 'attack' : able ? 'ability' : turn ? 'stadium' : 'line', turn ?? rest)
    if (!r.ok) return manual(r.why, r.why === 'unknown' ? (turn ?? rest).slice(r.at) : rest)
    const v = (holds(r.value, o => o.do === 'reveal') ? shown : (q: any) => q)(resolve(r.value)) as Slots; if (!sound(v, names, n) || turn && holds(v, o => o.who === 'this')) return manual('odd', rest)
    if (able) { if ([v.limit, v.stack].some(q => q !== undefined && q !== able[2])) return manual('odd', rest); if (v.shares && !able[2].includes(v.shares)) return manual('odd', rest); const { limit, stack, ...more } = v; return clean({ kind: 'ability', label: able[1], name: able[2], ...more, ...yes(limit ?? stack ?? v.shares, { oncePerName: true }) }) }
    if (!head) return clean(v)
    // The text has to fit the sign behind the printed damage: "20x" is worked out in the text, "20+" can become more.
    const does = (k: string) => holds(v.steps, o => o.do === k)
    if (op === 'x' ? !does('base') : op === '+' ? !does('more') && !does('base') : op === '-' ? !does('less') : n !== undefined && (does('less') || holds(v.steps, o => o.do === 'base' && (typeof o.n === 'number' || o.n.each !== n)))) return manual('odd', rest)
    if (op === 'x' && holds(v.steps, o => o.do === 'base' && (typeof o.n === 'number' ? o.n : o.n.each) !== n)) return manual('odd', rest)
    return clean({ kind: 'attack', name: head[2], cost: [...head[1].matchAll(/\[(\w)\]/g)].map(m => m[1]), ...yes(n !== undefined, { damage: { n, ...yes(op, { op }) } }), ...v })
  })
}
/** An attack as printed. `line` is what its text was read as. */
export interface Attack { name: string; cost: string[]; damage?: { n: number; op?: '+' | 'x' | '-' }; text: string; line: Line }
/** The attacks of a card, also those whose text is not understood. */
export function readAttacks(card: { name: string; text: string; hp?: string }): Attack[] {
  return readPokemon(card).flatMap((line, i) => {
    const m = HEAD.exec(card.text.split(' | ').map(l => l.trim()).filter(Boolean)[i]); if (!m) return []
    return [{ name: m[2], cost: [...m[1].matchAll(/\[(\w)\]/g)].map(q => q[1]), ...(m[3] ? { damage: { n: Number(m[3]), ...(m[4] ? { op: m[4] as '+' } : {}) } } : {}), text: m[5], line }]
  })
}
/** For the tests: mistakes in the wordings themselves. */
export const missingRules = () => g.missing()

/**
 * Compares a line with what was read from it in another way: only by looking for single words and numbers. Coverage says how much is read,
 * this says where something may have been lost on the way. It can be wrong, so it is for the report and not for the game.
 */
export function doubts(text: string, line: Line): string[] {
  if (line.kind === 'manual' || line.kind === 'rule') return []
  const t = plain(text).replace(/\([^()]*\)/g, '').replace(HEAD, (_, _c, _n, n = '', op = '', rest) => `${n}${op} ${rest}`).replace(ABILITY, '$3').replace(/If you go first, you may (use|play) this card during your first turn\.|If you go first, you can use this attack during your first turn\./i, '').replace(/If all (?=of them are heads)|Unless all (?=damage)|if this Pokemon is in your (?=discard pile|hand)|(?<=attached to [A-Z]\w+ )\d(?=\.)/g, '').replace(/\b(put onto the|Stage \d|(on|to) each of them|another of your (?=opponent)|to each of (?=\d)|each (?=Defending)|(from )?each of your (?=Active)|, if any|setting up to(?= play))\b/g, '').replace(/\d+ damage counters instead of \d+/g, '').replace(/^Play (this Pokemon|~) as if it were .*$/i, '').replace(/, or \d of each\b/, '').replace(/ Extra \[.\] Energy after the \d\w\w (doesn't|don't) count\.|, such as discarding Energy cards|a (?=Basic Pokemon named)|(?<=Search your deck for a )Basic(?= Pokemon named)|, if any\b/g, '').replace(/base damage is \d+ instead of \d+/, '').replace(/Play this card as if it were an? [^.]*\.|At any time during your turn[^.]*, you may discard this card from play\./g, ''), data = JSON.stringify(line), out: string[] = []
  for (const [, n] of t.matchAll(/(?<![\w-])(\d+)/g)) if (Number(n) > 1 && !new RegExp(`:-?${n}(?!\\d)`).test(data) && !(/damage counter/.test(t) && data.includes(`:${n}0`)) && !(new RegExp(`provides (only )?${n}\\b`).test(t) && [...data.matchAll(/"units":\[([^\]]*)\]/g)].some(m => m[1].split(',').length === Number(n)))) out.push(n)
  for (const [, l] of t.matchAll(/\[([A-Z])\]/g)) if (!new RegExp(`"units":\\[[^\\]]*${l}`).test(data) && !data.includes(`"types":["${l}"`) && !data.includes(`,"${l}"]`) && !data.includes(`"type":"${l}"`) && !data.includes(`"powered":"${l}"`) && !data.includes(`"unlike":"${l}"`) && !data.includes('"count":"retreat"') && !(l === 'C' && data.includes('retreat changes')) && !(l === 'C' && data.includes('cost changes'))) out.push(l)
  const signs: [RegExp, RegExp][] = [
    [/\bmay\b/, /"may"|"own":true|attacks twice|evolves at once|"tools"/], [/\bup to\b/, /"upTo"|"tools"/], [/\bany number\b/, /"any"/], [/\ball\b/i, /"(all|discard hand|effects|pick up|takes less)"|"what"|"cure"|"powered"|costs nothing|no card effects|energy is|ability effects|no abilities|"knows"/], [/\beach\b/, /weakness is|costs nothing|"fed":true|"side":"you","trait"|"each"|"all"|"both"|"stadium"|oncePerName/], [/\bBenched\b/, /"bench"|"benched"|"switch"/], [/\bopponent|Defending/, /opponent|defending|attacking|deals less|"what":|"foe"|"fuel"|"heal","n":"damage done"|"trainer"|"reveal"|"hands"|"lost"|"you are behind"|"damaged"|"prizes"|ability effects|ignores effects|"hit"|attacks twice|no card effects|"beaten"/], [/\bheads\b|\btails\b/, /"coins"|"heads"|need heads|on heads|"coin"/],
    [/\bBasic\b/, /"basic"|skip stage/i], [/\bEvolution\b/, /"evolution"/], [/\bSpecial Energy\b/, /special|"fed":true/], [/\brandom\b/, /"random"/], [/\bcan't\b/, /"(no|cannot)|skip stage|"most"|oncePerName|notSpecial|"forbid"|"late"|"bears"/], [/\binstead\b/, /energy is|"counters"|"base"|survives|"or"|"own":true|"kind":"provides"/], [/\bif\b/i, /"if"|"who":"attached"|"kind":"(attached|leaves|only)"|evolves at once|attacks at once|"exchange"|"least"|"most"|"needs"|"when"|endsTurn|end turn|skip stage|need heads|on heads|"damaged"|"attack":true|survives|"checkup"|"coin"|notSpecial|"cost"/], [/\bdiscard/i, /no abilities|"shed"|"leaves"|"only"|"once":true|"discard|"mill"|"strip"|"borrows"/],
    [/\bnext turn\b/, /"until"/], [/\bdraw/i, /"draw/], [/\bhand\b/, /no abilities|evolves at once|no card effects|"fed"|"attached","|hand"|"when"|"cannot play"|draw up to|skip stage|"hands"|"played"/], [/\breveal|\bshow\b/, /"reveal"|"into"/], [/\bless\b/, /less"|"left"|"most"|"maxHp"|"hp"|retreat changes|cost changes/], [/\bother\b|\banother\b/, /"other"|"only"|"exchange"|no abilities|"not"|"rest"|"what":|"effects"|"play"/],
  ]
  for (const [word, sign] of signs) { const m = word.exec(t); if (m && !sign.test(data)) out.push(m[0]) }
  return out
}
