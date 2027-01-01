import { field } from '../../server/cardDb.ts'
import type { CardTable, GameCode } from '../../server/rules/code.ts'
import { supporterInstead, ability, abilityAt, abilityOptions, allowance, answer, arrives, asks, attack, attackAt, attackers, attackOptions, accent, bars, callBefore, begin, beforeCoin, benchLimit, capacity, checkup, departs, heirsBy, ending, type Effect, evolves, extraHost, countsAs, faceDownMon, beforeEvolve, falls, foiled, heeds, holds, keeps, mate, type Playable, playable, playGroup, recover, run, retreat, returns, shuffles, prizeLossWin, prizesNeeded, prizeTo, spoils, prizesIn, starts, tidy, together, twice } from './play.ts'
import { POKEMON_SETUP } from './setup.ts'
import { canonicalText as resolveText } from './canonical.ts'
import { validatePokemonDeck } from './deck.ts'
import { adaptPokemonTable } from './table.ts'
import { readPokemon } from './text.ts'

const pt = (t: CardTable) => adaptPokemonTable(t, { benchLimit, faceDownMon })

/** Everything the server has to know about Pokémon beyond plugin.json. */
export const code: GameCode = {
  plugin: 'pokemon', setup: POKEMON_SETUP, beforeCoin,
  deckProblems: cards => validatePokemonDeck(cards).issues.map(issue => issue.message),
  canonicalText: (card, catalog) => resolveText(card, catalog),
  cards: {
    read: c => playable(readPokemon({ name: c.name, text: field(c, 'text'), hp: field(c, 'hp') })),
    begin: (c, play, first, t) => begin(c, play as Playable, first, pt(t)),
    instead: (seat, id, t) => supporterInstead(seat, id, pt(t)),
    playGroup, starts,
    run: (e, t) => run(e as Effect, pt(t)),
    asks: (e, t) => asks(e as Effect, pt(t)),
    answer: (e, seat, a, t) => answer(e as Effect, seat, a, pt(t)),
    shuffles: e => shuffles(e as Effect),
    attack: (seat, first, free, t, id) => attack(seat, first, free, pt(t), id),
    attackAt: (e, key, t) => attackAt(e as Effect, key, pt(t)),
    attackers: (seat, t) => attackers(seat, pt(t)),
    attackOptions: (seat, t) => attackOptions(seat, pt(t)),
    ability: (seat, id, first, free, t) => ability(seat, id, first, free, pt(t)),
    abilityAt: (e, key, t) => abilityAt(e as Effect, key, pt(t)),
    abilityOptions: (seat, t) => abilityOptions(seat, pt(t)),
    retreat: (seat, first, free, t) => retreat(seat, first, free, pt(t)),
    limit: (c, t) => capacity(c, pt(t)),
    bench: (seat, t) => benchLimit(seat, pt(t)),
    spoils: (c, by, n, t) => spoils(c, by, n, pt(t)),
    prizeTo: (c, by, t) => prizeTo(c, by, pt(t)),
    departs: (c, by, t) => departs(c, by, pt(t)),
    heirsBy: (seat, t) => heirsBy(seat, pt(t)),
    recover: (c, why, coin, counter, t) => recover(c, why, coin, counter, pt(t)),
    keeps: (c, change, t) => keeps(c, change, pt(t)),
    between: t => checkup(pt(t)),
    remained: t => checkup(pt(t), true),
    falls: t => falls(pt(t)),
    ending: t => ending(pt(t)),
    arrives: (c, how, first, t, by, victim) => arrives(c, how, first, pt(t), by, victim),
    bars: (seat, c, t, to) => bars(seat, c, pt(t), to),
    mate,
    tidy: t => tidy(pt(t)),
    holds: (c, kind, t) => holds(c, kind, pt(t)),
    twice: (c, t) => twice(c, pt(t)),
    together: (cards, to, t) => together(cards, to, pt(t)),
    allowance: (seat, t) => allowance(seat, pt(t)),
    extraHost: (host, next, t) => extraHost(host, next, pt(t)),
    evolves: (c, t, to) => evolves(c, pt(t), to),
    returns,
    countsAs: (c, t) => countsAs(c, pt(t)),
    mon: (c, t) => faceDownMon(c, pt(t)),
    before: (seat, c, t) => callBefore(seat, c, pt(t)),
    beforeChange: (c, what, t) => beforeEvolve(c, what, pt(t)),
    foiled: (seat, c, t) => foiled(seat, c, pt(t)),
    heeds,
    lost: 'Lost Zone',
    away: fields => (/Prism Star/.test(field({ fields }, 'stage')) ? 'Lost Zone' : null),
    accent,
  },
  prizes: prizesIn,
  winConditions: (seat, t) => prizeLossWin(pt(t), seat),
  prizesNeeded: (seat, t) => prizesNeeded(pt(t), seat),
  words: {
    turn: 'The next phase',
    setup: { poor: 'is too small or has no Basic Pokémon', noPrizes: 'there is no place for the prizes', notBasic: 'Only Basic Pokémon can be put down before the game begins. Take the other cards back', wrong: 'That card cannot be put there before the game begins. Take it back', many: 'Only one Pokémon can be Active. Put the others on your Bench', none: 'Put a Basic Pokémon in your Active place first' },
    beaten: {
      text: n => `It has ${n} damage and no HP left.`, out: 'Knocked Out', stays: 'It has more HP than that', gone: n => `${n} is Knocked Out`, stayed: (n, damage) => `${n} stays in play with ${damage} damage`, pending: n => `${n} has no HP left. Is it Knocked Out?`,
      waits: (what, names) => `${what} waits, because ${names.join(' and ')} ${names.length > 1 ? 'have' : 'has'} no HP left`,
    },
    next: { title: 'Your Active Pokémon was Knocked Out', text: 'Another one takes its place.', hint: 'Choose the new Active Pokémon.', came: n => `${n} is now Active`, pending: 'A new Active Pokémon has to be chosen first', because: 'a Pokémon that was Knocked Out' },
    prize: { some: n => (n === 1 ? 'a Prize card' : `${n} Prize cards`), last: 'has taken the last Prize card and wins', noneLeft: 'has no Pokémon left in play', which: 'Which Prize card?', pending: 'A Prize card has to be chosen first', penalty: 'wins the game because of Prize Loss penalties' },
  },
}
