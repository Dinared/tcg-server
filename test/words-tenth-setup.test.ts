import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { beforeCoin } from '../plugins/pokemon/play.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { ACTIVE, table } from './course.ts'
import { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 10 damage.') => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text })
const body = (name: string) => `Poke-Body: ${name}. If this Pokemon is your Active Pokemon at the beginning of the game, you go first. (If each player's Active Pokemon has the ${name} Poke-Body, this power does nothing.) | [C] Tap: 10 damage.`
const opening = (name: string) => `Before you flip a coin to decide who goes first in a game, you may play this card. Don't flip that coin, and you go first. If both players play ${name}, flip the coin as normal. (You may play only 1 ${name} before you flip that coin.) | You may play as many Item cards as you like during your turn (before your attack).`
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Filler: mon(),
  Urgent: mon(body('Eager')), Hasty: mon(body('Keen')),
  Ticket: { Stage: 'Trainer - Item', Text: opening('Ticket') },
}
/** A deck whose top card is the first name in its list when the shuffle leaves piles alone. */
const deck = (cards: Record<string, number>) => cards

function boot(t: TestContext, o: { decks: Record<string, number>[]; shuffle?: boolean; coin?: boolean | boolean[]; begins?: number; play?: Record<number, boolean>; active?: Record<number, string> }) {
  const g = table(t, 'pokemon', ['Draw', 'Play'], undefined, undefined, CARDS), game = g.room.game
  if (o.shuffle === false) game.shuffle = () => {}
  if (typeof o.coin === 'boolean') game.coin = () => o.coin as boolean
  else if (Array.isArray(o.coin)) { const coins = [...o.coin]; game.coin = () => coins.shift() ?? true }
  for (const [i, v] of g.all.entries()) g.load(v, o.decks[i])
  g.all[0].do({ do: 'propose', what: 'new-game' }); for (const v of g.all.slice(1)) v.do({ do: 'agree', yes: true })
  return g
}

function finish(g: ReturnType<typeof boot>, o: { begins?: number; play?: Record<number, boolean>; active?: Record<number, string>; decks: Record<string, number>[] }) {
  const { room } = g
  for (let n = 0; room.game.data.setup; n++) {
    assert.ok(n < 200, 'setup comes to an end')
    let acted = false
    for (const v of g.all) {
      const q = g.last(v)?.question; if (!q) continue
      const seat = v.seat!
      if (q.title === 'Before the coin flip') {
        const want = o.play?.[seat] ? q.choices.find(c => c.port === 'play') : q.choices.find(c => c.port === 'pass')
        assert.ok(want, 'the expected choice is offered'); g.answer(v, q.choices.indexOf(want))
      } else if (q.title === 'Who begins?') {
        const want = q.choices.find(c => c.value === (o.begins ?? seat)); assert.ok(want); g.answer(v, q.choices.indexOf(want))
      } else if (q.title === 'Put down your Pokémon') {
        const name = o.active?.[seat] ?? Object.keys(o.decks[seat]).find(n => CARDS[n].Stage === 'Basic')!; g.put(v, name, ...ACTIVE); g.answer(v)
      } else if (q.title === 'No Basic Pokémon') g.answer(v)
      else if (q.title === 'Extra cards') { const want = q.choices.find(c => c.value === 0) ?? q.choices.at(-1)!; g.answer(v, q.choices.indexOf(want)) }
      else if (q.title === 'More for your Bench?') g.answer(v)
      else throw new Error(`unexpected question: ${q.title}`)
      acted = true
    }
    assert.ok(acted, 'somebody can answer')
  }
  return g
}

test('the new setup wordings are read from the cards themselves', () => {
  for (const name of ['Urgent', 'Hasty']) {
    const lines = readPokemon({ name, text: CARDS[name].Text, hp: CARDS[name].HP })
    assert.ok(lines.every(l => l.kind !== 'manual'), name); assert.ok(lines.some(l => l.kind === 'ability' && l.goesFirst), name)
  }
  const lines = readPokemon({ name: 'Ticket', text: CARDS.Ticket.Text })
  assert.ok(lines.every(l => l.kind !== 'manual')); assert.deepEqual(beforeCoin({ name: 'Ticket', fields: CARDS.Ticket }), { only: 1 })
})

test('a card with a different name and power name still decides who goes first', t => {
  const g = boot(t, { decks: [deck({ Hasty: 40 }), deck({ Plain: 40 })], coin: false, begins: 1 })
  finish(g, { decks: [deck({ Hasty: 40 }), deck({ Plain: 40 })], begins: 1 })
  assert.equal(g.room.game.data.turn.seat, 0)
})

test('one Active that goes first overrides the choice, whoever won the coin and whichever they chose', t => {
  for (const coin of [true, false]) for (const begins of [0, 1]) {
    const o = { decks: [deck({ Urgent: 40 }), deck({ Plain: 40 })], coin, begins }
    const g = finish(boot(t, o), o)
    assert.equal(g.room.game.data.turn.seat, 0, `coin ${coin}, begins ${begins}`)
  }
})

test('when both Active Pokemon go first, or neither does, the coin decides as normal', t => {
  for (const coin of [true, false]) {
    const begins = coin ? 1 : 0
    const both = { decks: [deck({ Urgent: 40 }), deck({ Urgent: 40 })], coin, begins }
    assert.equal(finish(boot(t, both), both).room.game.data.turn.seat, begins)
    const neither = { decks: [deck({ Plain: 40 }), deck({ Plain: 40 })], coin, begins }
    assert.equal(finish(boot(t, neither), neither).room.game.data.turn.seat, begins)
  }
})

test('the power counts only while that Pokemon is Active, not merely in the hand', t => {
  const decks = [deck({ Plain: 1, Urgent: 1, Filler: 38 }), deck({ Plain: 40 })], base = { decks, shuffle: false, coin: false, begins: 1 }
  const benched = finish(boot(t, { ...base, active: { 0: 'Plain' } }), { ...base, active: { 0: 'Plain' } })
  assert.equal(benched.room.game.data.turn.seat, 1)
  const active = finish(boot(t, { ...base, active: { 0: 'Urgent' } }), { ...base, active: { 0: 'Urgent' } })
  assert.equal(active.room.game.data.turn.seat, 0)
})

test('a card played before the coin makes its player go first, is discarded, and only one is played', t => {
  const decks = [deck({ Ticket: 2, Plain: 38 }), deck({ Plain: 40 })], o = { decks, shuffle: false, coin: true, play: { 0: true, 1: false }, begins: 1 }
  const g = boot(t, o)
  assert.match(g.last(g.all[1]!)!.question!.text, /no card/i)
  finish(g, o)
  const { data } = g.room.game
  assert.equal(data.turn.seat, 0)
  const discards = data.seats[0].piles[g.room.game.rules.discard!].map(c => data.prints[c.print].name)
  assert.deepEqual(discards, ['Ticket'])
  assert.ok(g.all[0].hand().some(c => c.front.name === 'Ticket'), 'the other copy stays in hand')
  assert.ok(!g.lines(g.all[0]).join('\n').includes('wins the coin flip'), 'no coin was flipped')
})

test('if both players play, the coin is flipped as normal and both cards are discarded', t => {
  for (const coin of [true, false]) {
    const begins = coin ? 1 : 0
    const decks = [deck({ Ticket: 1, Plain: 39 }), deck({ Ticket: 1, Plain: 39 })], o = { decks, shuffle: false, coin, play: { 0: true, 1: true }, begins }
    const g = finish(boot(t, o), o), { data } = g.room.game
    assert.equal(data.turn.seat, begins)
    for (const seat of [0, 1]) assert.deepEqual(data.seats[seat].piles[g.room.game.rules.discard!].map(c => data.prints[c.print].name), ['Ticket'])
    assert.ok(g.lines(g.all[0]).join('\n').includes('wins the coin flip'))
  }
})

test('declining, or not having the card to play before the coin, lets the coin flip as normal', t => {
  const decks = [deck({ Ticket: 1, Plain: 39 }), deck({ Plain: 40 })], o = { decks, shuffle: false, coin: true, play: { 0: false, 1: false }, begins: 1 }
  const g = finish(boot(t, o), o), { data } = g.room.game
  assert.equal(data.turn.seat, 1)
  assert.ok(g.all[0].hand().some(c => c.front.name === 'Ticket'))
  assert.deepEqual(data.seats[0].piles[g.room.game.rules.discard!], [])
})

test('the card can only be played if it lies in the opening hand', t => {
  const decks = [deck({ Plain: 7, Ticket: 1, Filler: 32 }), deck({ Plain: 40 })], o = { decks, shuffle: false, coin: true, begins: 0 }
  const g = boot(t, o)
  assert.equal(g.room.game.data.setup!.precoin, undefined)
  const first = g.all.find(v => g.last(v)?.question?.title === 'Who begins?')!
  assert.ok(first, 'the coin is flipped without asking about cards')
  assert.ok(!JSON.stringify(g.all[0].hand()).includes('Ticket'))
  finish(g, o)
  const { data } = g.room.game
  assert.ok(!data.seats[0].piles[g.room.game.rules.discard!].map(c => data.prints[c.print].name).includes('Ticket'))
  assert.ok(!g.all[0].hand().some(c => c.front.name === 'Ticket'))
})

test('nobody learns what another player may play before the coin', t => {
  const g = table(t, 'pokemon', ['Draw', 'Play'], undefined, undefined, CARDS), game = g.room.game
  game.shuffle = () => {}; game.coin = () => true
  g.load(g.all[0], { Ticket: 1, Plain: 39 }); g.load(g.all[1], { Plain: 40 })
  const watcher = new Viewer(g.room, null, null, true)
  g.all[0].do({ do: 'propose', what: 'new-game' }); g.all[1].do({ do: 'agree', yes: true })
  const qa = g.last(g.all[0])!.question!, qb = g.last(g.all[1])!.question!
  assert.ok(qa.choices.some(c => c.port === 'play') && qa.text.includes('Ticket'))
  assert.ok(!qb.choices.some(c => c.port === 'play') && !qb.text.includes('Ticket'))
  assert.ok(!JSON.stringify(g.all[1].got).includes('Ticket'))
  assert.ok(!JSON.stringify(watcher.got).includes('Ticket'))
})
