import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon('[W] Blast: 40 damage.'), Greedy: mon('[W][L] Zap: 70 damage.'), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Thumper: mon('[C] Whack: 60 damage.'), Tapper: mon('[C] Whack: 50 damage.'), Slammer: mon('[C] Whack: 100 damage.'),
  Scrammer: mon("Pokemon Power: Scram. If Scrammer ever has exactly 10 HP left, shuffle it and all cards attached to it into your deck. This power stops working while Scrammer is Asleep, Confused, or Paralyzed. | [F][F][F] Thrash: 60 damage.", { HP: '70', Type: 'Fighting' }),
  Shifter: mon("Poke-Power: Energy Shift. Once during your turn, if Shifter would be Knocked Out by damage from an attack, you may use this power. Shifter isn't discarded. Instead, attach it as an Energy card to 1 of your Pokemon. While attached, this card is a Special Energy card and provides every type of Energy but provides only 1 Energy at a time. (Has no effect other than providing Energy.) | [L][C] Zap: 40 damage.", { HP: '100', Type: 'Lightning' }),
  Gusher: mon(undefined, { HP: '100', Type: 'Water' }), Rescuer: mon(undefined, { HP: '100', Type: 'Water' }), Ember: mon(undefined, { HP: '100', Type: 'Fire' }),
  'Rescuer LV.X': mon("Poke-Body: Water Rescue. Whenever any of your [W] Pokemon (excluding any Rescuer) is Knocked Out by damage from your opponent's attack, you may put that Pokemon and all cards that were attached to it from your discard pile into your hand.", { Stage: 'Level-Up - Rescuer', HP: '110', Type: 'Water' }),
  Target: mon(), 'Tool-X': { Stage: 'Pokemon Tool', Text: 'Nothing.' }, Ground: { Stage: 'Trainer - Stadium', Text: 'Nothing.' }, Note: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' },
  Sander: mon("Poke-Power: Dust Reset. Once during a game on your turn (before your attack), each player shuffles all cards in play (excluding Pokemon and Supporter cards) into his or her deck. You can't use more than 1 Dust Reset Poke-Power each game. | [C] Chores: 10 damage.", { HP: '140', Type: 'Fighting' }),
}
const match = (t: Parameters<typeof duel>[0], anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => duel(t, CARDS, anns, bobs, on, hand)
type Q = { step: number; choices: { port: string; value?: number }[]; cards?: { id: string; ok: boolean }[]; least?: number }
const answer = (v: { do: (c: { do: 'answer'; step: number; port: string; value?: number; ids?: string[] }) => void }, q: Q, choice = 0) => {
  if (q.cards) { v.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) }); return }
  const c = q.choices[choice]; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
}
const rest = (g: ReturnType<typeof duel>) => { for (let i = 0; i < 10 && (g.q() || g.q(g.b)); i++) { const v = g.q() ? g.a : g.b; answer(v, g.q(v)! as Q) } }

test('a Pokemon that ever has exactly 10 HP left shuffles itself and what is attached into its deck', t => {
  const g = match(t, ['Thumper'], ['Scrammer'], { a: ['Fire Energy'], b: ['Fire Energy'] }), { rules } = g.room.game
  const deck = g.data.seats[1].piles[rules.deck], discard = g.data.seats[1].piles[rules.discard!]
  const name = (c: { print: number }) => g.data.prints[c.print].name
  g.hit(); rest(g)
  assert.ok(!g.card('Scrammer', 1), 'the Pokemon leaves the table')
  assert.ok(deck.some(c => name(c) === 'Scrammer'), 'it is in its deck')
  assert.ok(deck.some(c => name(c) === 'Fire Energy'), 'what was attached goes along into the deck')
  assert.ok(!discard.some(c => name(c) === 'Scrammer' || name(c) === 'Fire Energy'), 'neither goes to the discard pile')
})

test('the power does nothing at 20 HP left', t => {
  const g = match(t, ['Tapper'], ['Scrammer'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.hit(); rest(g)
  assert.equal(g.harm('Scrammer', 1), 50, 'the attack left 50 damage')
  assert.ok(g.card('Scrammer', 1), 'it is still there at 20 HP left')
})

test('the power stops working while Asleep, Confused, or Paralyzed', t => {
  for (const turned of [3, 2, 1]) {
    const g = match(t, ['Thumper'], ['Scrammer'], { a: ['Fire Energy'], b: ['Fire Energy'] })
    g.room.game.coin = () => false
    g.card('Scrammer', 1)!.turn = turned
    g.hit(); rest(g)
    assert.equal(g.harm('Scrammer', 1), 60, 'the attack left 10 HP')
    assert.ok(g.card('Scrammer', 1), `still there while turned (${turned})`)
  }
})

test('a Pokemon that would be Knocked Out may become an Energy card on another, still counts as Knocked Out, and gives a Prize', t => {
  const g = match(t, ['Slammer'], ['Shifter', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  const { rules } = g.room.game, prize = g.data.seats[0].piles.Prizes
  g.room.game.add(0, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), 'Deck', 'x')
  g.a.do({ do: 'transfer', from: 'Deck', pick: 'top', to: 'Prizes', at: 'top', up: false, n: 3 })
  assert.equal(prize.length, 3)
  g.hit()
  const q = g.q(g.b); assert.ok(q, 'the owner of the Pokemon is asked whether to use the power')
  assert.ok(!g.q(g.a), 'the opponent is not asked')
  answer(g.b, q!)
  for (let i = 0; i < 10 && (g.q() || g.q(g.b)); i++) { const v = g.q() ? g.a : g.b; answer(v, g.q(v)! as Q) }
  assert.equal(prize.length, 2, 'a Prize card is taken for the Knock Out')
  const next = g.card('Next', 1)!, shifter = g.data.table.find(c => g.data.prints[c.print].name === 'Shifter')
  assert.ok(shifter && shifter.on === next.id, 'it is attached to the other Pokemon as an Energy card')
  assert.ok(!g.data.seats[1].piles[rules.discard!].some(c => g.data.prints[c.print].name === 'Shifter'), 'it was not discarded')
  g.b.do({ do: 'attack' }); if (g.q(g.b)) answer(g.b, g.q(g.b)! as Q)
  assert.equal(g.harm('Slammer', 0), 40, 'as a Special Energy it provides a type the other Pokemon can attack with')
})

test('the converted Energy card provides only 1 Energy at a time', t => {
  const g = match(t, ['Slammer'], ['Shifter', 'Greedy'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.hit(); const q = g.q(g.b); assert.ok(q); answer(g.b, q!)
  for (let i = 0; i < 10 && (g.q() || g.q(g.b)); i++) { const v = g.q() ? g.a : g.b; answer(v, g.q(v)! as Q) }
  const greedy = g.card('Greedy', 1)!; assert.ok(greedy)
  g.b.do({ do: 'attack' })
  assert.equal(g.q(g.b) ?? null, null, 'one Energy cannot pay for two')
  assert.match(g.notices(g.b).at(-1) ?? g.lines(g.b).at(-1) ?? '', /no attack it can use now/)
  g.room.game.add(1, [{ plugin: 'pokemon', name: 'Water Energy', set: '', faces: ['x'], fields: CARDS['Water Energy'] }], 'hand', 'x')
  const water = g.data.seats[1].piles.hand.find(c => g.data.prints[c.print].name === 'Water Energy')!
  g.b.do({ do: 'attach', ids: [water.id], to: greedy.id })
  g.b.do({ do: 'attack' }); if (g.q(g.b)) answer(g.b, g.q(g.b)! as Q)
  assert.equal(g.harm('Slammer', 0), 70, 'with one more Energy the attack works')
})

test('declining the power leaves the Pokemon Knocked Out and discarded, and it is not offered without another Pokemon', t => {
  const g = match(t, ['Slammer'], ['Shifter', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  g.hit()
  const q = g.q(g.b); assert.ok(q)
  g.b.do({ do: 'answer', step: q.step, port: 'no' })
  rest(g)
  assert.ok(!g.card('Shifter', 1), 'it is Knocked Out')
  assert.ok(g.data.seats[1].piles[g.room.game.rules.discard!].some(c => g.data.prints[c.print].name === 'Shifter'), 'and discarded')
  const h = match(t, ['Slammer'], ['Shifter'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  h.hit()
  assert.ok(!h.q(h.b)?.choices.some(c => c.port === 'yes'), 'the power is not offered when there is no other Pokemon to attach it to')
  rest(h)
  assert.ok(!h.card('Shifter', 1))
})

test('a beaten Water Pokemon and all cards attached to it come back from the discard pile to the hand', t => {
  const g = match(t, ['Slammer'], ['Gusher', 'Rescuer LV.X'], { a: ['Fire Energy'], b: ['Water Energy', 'Water Energy'] })
  g.room.game.add(0, Array.from({ length: 4 }, () => ({ plugin: 'pokemon', name: 'Plain', set: '', faces: ['x'], fields: CARDS.Plain })), 'Deck', 'x')
  g.a.do({ do: 'transfer', from: 'Deck', pick: 'top', to: 'Prizes', at: 'top', up: false, n: 3 })
  g.hit()
  const q = g.q(g.b); assert.ok(q, 'the owner of the Water Pokemon is asked')
  assert.ok(!g.q(g.a), 'the opponent is not asked')
  answer(g.b, q!)
  rest(g)
  assert.equal(g.data.seats[0].piles.Prizes.length, 2, 'the Knock Out still gives a Prize card')
  assert.deepEqual(g.data.seats[1].piles.hand.map(c => g.data.prints[c.print].name).sort(), ['Gusher', 'Water Energy', 'Water Energy'])
  assert.ok(!g.data.seats[1].piles[g.room.game.rules.discard!].some(c => ['Gusher', 'Water Energy'].includes(g.data.prints[c.print].name)), 'nothing of it is left in the discard pile')
  assert.ok(g.card('Rescuer LV.X', 1), 'the other Pokemon becomes Active')
})

test('Water Rescue is not used when it is declined, for another type, or for a namesake', t => {
  const g = match(t, ['Slammer'], ['Gusher', 'Rescuer LV.X'], { a: ['Fire Energy'], b: ['Water Energy'] })
  g.hit(); const q = g.q(g.b); assert.ok(q); answer(g.b, q!, 1)
  rest(g)
  assert.ok(g.data.seats[1].piles[g.room.game.rules.discard!].some(c => g.data.prints[c.print].name === 'Gusher'), 'declined: the Pokemon stays in the discard pile')
  assert.ok(!g.data.seats[1].piles.hand.some(c => g.data.prints[c.print].name === 'Gusher'))
  for (const victim of ['Ember', 'Rescuer']) {
    const h = match(t, ['Slammer'], [victim, 'Rescuer LV.X'], { a: ['Fire Energy'], b: ['Water Energy'] })
    h.hit()
    assert.ok(!h.q(h.b)?.choices.some(c => c.port === 'yes'), `not offered for ${victim}`)
    rest(h)
    assert.ok(h.data.seats[1].piles[h.room.game.rules.discard!].some(c => h.data.prints[c.print].name === victim), `${victim} is discarded`)
  }
})

test('a once-a-game power shuffles every card in play except Pokemon and Supporter cards into its owner deck', t => {
  const g = match(t, ['Sander'], ['Target'], { a: ['Fire Energy'], b: ['Fire Energy', 'Tool-X'] }, ['Ground', 'Note'])
  const { rules } = g.room.game, play = g.room.game.rules.ours!.slots.find(s => s.key === 'play')!.at
  g.lay('Ground')
  const note = g.a.hand().find(c => c.front.name === 'Note')!
  g.a.do({ do: 'place', moves: [{ id: note.id, x: play[0], z: play[1] }], up: true })
  assert.ok(g.data.table.some(c => c.id === note.id), 'the Supporter lies in play')
  g.a.do({ do: 'ability', id: g.card('Sander')!.id })
  const question = g.q(g.a); assert.ok(question); answer(g.a, question!)
  const names = (seat: number, zone: string) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  assert.deepEqual(names(0, rules.deck).toSorted(), ['Fire Energy', 'Ground'], 'both players shuffle into their own decks')
  assert.deepEqual(names(1, rules.deck).toSorted(), ['Fire Energy', 'Tool-X'])
  assert.ok(g.card('Sander'), 'Pokemon stay in play')
  assert.ok(g.card('Target', 1), 'Pokemon stay in play on both sides')
  assert.ok(g.data.table.some(c => c.id === note.id), 'the Supporter card stays in play')
})

test('each player may use a once-a-game power once in the game', t => {
  const g = match(t, ['Sander'], ['Sander'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  const use = (seat: number) => {
    const v = seat === 0 ? g.a : g.b, id = g.card('Sander', seat)!.id
    v.do({ do: 'ability', id }); const q = g.q(v); assert.ok(q, `asked at seat ${seat}`); answer(v, q! as Q)
  }
  use(0); assert.ok(!g.q(g.a) && !g.q(g.b))
  g.a.do({ do: 'turnto', by: 1 })
  g.room.game.add(1, [{ plugin: 'pokemon', name: 'Fire Energy', set: '', faces: ['x'], fields: CARDS['Fire Energy'] }], 'hand', 'x')
  const bEnergy = g.data.seats[1].piles.hand.find(c => g.data.prints[c.print].name === 'Fire Energy')!
  g.b.do({ do: 'attach', ids: [bEnergy.id], to: g.card('Sander', 1)!.id })
  use(1)
  assert.deepEqual(g.data.done, ['0 Dust Reset', '1 Dust Reset'])
  g.b.do({ do: 'turnto', by: 1 })
  g.a.take()
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'Fire Energy', set: '', faces: ['x'], fields: CARDS['Fire Energy'] }], 'hand', 'x')
  const aEnergy = g.data.seats[0].piles.hand.find(c => g.data.prints[c.print].name === 'Fire Energy')!
  g.a.do({ do: 'attach', ids: [aEnergy.id], to: g.card('Sander', 0)!.id })
  g.a.do({ do: 'ability', id: g.card('Sander', 0)!.id })
  assert.ok(g.a.take().some(m => m.t === 'notice' && /already/i.test(m.text)), 'the same player cannot use it again in the game')
  assert.ok(g.data.table.some(c => c.on === g.card('Sander', 0)!.id), 'the second use did nothing')
})
