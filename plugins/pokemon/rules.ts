import { field } from '../../server/cardDb.ts'
import type { GameCode } from '../../server/rules/code.ts'
import { supporterInstead, ability, abilityAt, abilityOptions, allowance, answer, arrives, asks, attack, attackAt, attackers, attackOptions, bars, callBefore, begin, beforeCoin, benchLimit, capacity, checkup, departs, heirsBy, ending, type Effect, evolves, extraHost, countsAs, faceDownMon, beforeEvolve, falls, foiled, heeds, holds, keeps, mate, type Playable, playable, playGroup, recover, run, retreat, returns, shuffles, prizeTo, spoils, starts, tidy, together, twice } from './play.ts'
import { POKEMON_SETUP } from './setup.ts'
import { readPokemon } from './text.ts'

/** Everything the server has to know about Pokémon beyond plugin.json. */
export const code: GameCode = {
  plugin: 'pokemon', setup: POKEMON_SETUP, beforeCoin,
  cards: {
    read: c => playable(readPokemon({ name: c.name, text: field(c, 'text'), hp: field(c, 'hp') })), begin: (c, play, first, t) => begin(c, play as Playable, first, t), instead: supporterInstead, playGroup, starts,
    run: (e, t) => run(e as Effect, t), asks: (e, t) => asks(e as Effect, t), answer: (e, seat, a, t) => answer(e as Effect, seat, a, t), shuffles: e => shuffles(e as Effect), attack, attackAt, attackers, attackOptions, ability, abilityAt, abilityOptions, retreat, limit: capacity, bench: benchLimit, spoils, prizeTo, departs, heirsBy, recover, keeps, between: t => checkup(t), remained: t => checkup(t, true), falls, ending, arrives, bars, mate, tidy, holds, twice, together, allowance, extraHost, evolves: (c, t, to) => evolves(c, t, to), returns, countsAs, mon: faceDownMon, before: callBefore, beforeChange: beforeEvolve, foiled, heeds, lost: 'Lost Zone', away: fields => (/Prism Star/.test(field({ fields }, 'stage')) ? 'Lost Zone' : null),
  },
  prizes: text => (/If this (card|Pokemon) is Knocked Out, your opponent can't take any Prize/.test(text) ? 0 : Number(/When [^.|]*Knocked Out, your opponent takes (\d) Prize/.exec(text)?.[1] ?? 1)),
  words: {
    turn: 'The next phase',
    setup: { poor: 'is too small or has no Basic Pokémon', noPrizes: 'there is no place for the prizes', notBasic: 'Only Basic Pokémon can be put down before the game begins. Take the other cards back', wrong: 'That card cannot be put there before the game begins. Take it back', many: 'Only one Pokémon can be Active. Put the others on your Bench', none: 'Put a Basic Pokémon in your Active place first' },
    beaten: {
      text: n => `It has ${n} damage and no HP left.`, out: 'Knocked Out', stays: 'It has more HP than that', gone: n => `${n} is Knocked Out`, stayed: (n, damage) => `${n} stays in play with ${damage} damage`, pending: n => `${n} has no HP left. Is it Knocked Out?`,
      waits: (what, names) => `${what} waits, because ${names.join(' and ')} ${names.length > 1 ? 'have' : 'has'} no HP left`,
    },
    next: { title: 'Your Active Pokémon was Knocked Out', text: 'Another one takes its place.', hint: 'Choose the new Active Pokémon.', came: n => `${n} is now Active`, pending: 'A new Active Pokémon has to be chosen first', because: 'a Pokémon that was Knocked Out' },
    prize: { some: n => (n === 1 ? 'a Prize card' : `${n} Prize cards`), last: 'has taken the last Prize card and wins', noneLeft: 'has no Pokémon left in play' },
  },
}
