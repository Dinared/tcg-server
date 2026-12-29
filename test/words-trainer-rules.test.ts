import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { ACTIVE, BENCH, table } from './course.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string, more: Record<string, string> = {}) => ({ Stage: 'Trainer - Item', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(),
  StartMon: mon('Ability: Start. If you go second, and if this Pokemon is in your hand when you are setting up to play, you may put it face down as your Active Pokemon or on your Bench. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Plain' }),
  FrontMon: mon('Ability: Front. If this Pokemon is in your hand when you are setting up to play, you may put it face down as your Active Pokemon. | [C] Tap: 10 damage.', { Stage: 'Stage 1 - Plain' }),
  DollItem: item("If this card is in your hand when you are setting up to play, you may put it face down in the Active Spot or on your Bench as if it were a 120-HP Basic [C] Pokemon. (You can do this only when you are setting up to play.) At any time during your turn, you may discard this card from play. This card can't be affected by any Special Conditions and can't retreat. If this card is Knocked Out, your opponent can't take any Prize cards for it. | You may play any number of Item cards during your turn.", { HP: '120', Type: 'Colorless' }),
}

test('the new Trainer rule wordings are read and carried out when they can be', () => {
  for (const name of ['StartMon', 'FrontMon', 'DollItem']) assert.ok(readPokemon({ name, text: CARDS[name].Text, hp: CARDS[name].HP }).every(l => l.kind !== 'manual'), name)
})

test('cards in hand may be put down while setting up, as their text allows', t => {
  const setup = (ann: Record<string, number>, bob: Record<string, number>, begins: number) => {
    const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, undefined, CARDS), [a, b] = g.all
    g.load(a, ann); g.load(b, bob); a.do({ do: 'propose', what: 'new-game' }); b.do({ do: 'agree', yes: true })
    const { data } = g.room.game, winner = g.all.find(v => v.seat === data.setup!.winner)!, q = g.last(winner)!.question!, c = q.choices.find(c => c.value === begins)!
    winner.do({ do: 'answer', step: q.step, port: c.port, value: c.value }); return { ...g, a, b, data }
  }
  // Ann goes second, so her Stage 1 with the second-player ability can begin; Bob's Basic does too.
  const g = setup({ StartMon: 40 }, { Plain: 40 }, 1)
  assert.ok(g.a.hand().some(c => c.front.name === 'StartMon'))
  g.put(g.a, 'StartMon', ...ACTIVE, true); g.answer(g.a); g.put(g.b, 'Plain', ...ACTIVE, true); g.answer(g.b)
  assert.equal(g.data.setup, undefined); assert.ok(g.data.table.some(c => g.data.prints[c.print].name === 'StartMon' && c.holder === 0 && c.up))

  // The same card cannot begin when its player goes first.
  const first = table(t, 'pokemon', ['Draw', 'Play'], ['Ann'], undefined, CARDS); first.load(first.all[0], { StartMon: 40 })
  first.all[0].do({ do: 'propose', what: 'new-game' }); assert.equal(first.last(first.all[0])?.question?.title, 'No Basic Pokémon')
  const annFirst = setup({ StartMon: 40 }, { Plain: 40 }, 0)
  assert.equal(annFirst.last(annFirst.a)?.question?.title, 'No Basic Pokémon')

  // A Trainer card with HP and a setup line can be put down as well.
  const doll = setup({ DollItem: 40 }, { Plain: 40 }, 1)
  doll.put(doll.a, 'DollItem', ...ACTIVE, true); doll.answer(doll.a); doll.put(doll.b, 'Plain', ...ACTIVE, true); doll.answer(doll.b)
  assert.equal(doll.data.setup, undefined); assert.ok(doll.data.table.some(c => doll.data.prints[c.print].name === 'DollItem' && c.holder === 0 && c.up))

  // One that may only be Active is refused on the Bench.
  const wrong = setup({ FrontMon: 40 }, { Plain: 40 }, 1)
  wrong.put(wrong.a, 'FrontMon', ...BENCH, true); wrong.answer(wrong.a)
  assert.match(wrong.notices(wrong.a).at(-1) ?? '', /That card cannot be put there/); assert.ok(wrong.data.setup)
})
