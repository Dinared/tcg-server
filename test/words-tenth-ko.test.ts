import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'

const mon = (Text = '[C] Tap: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Small: mon(undefined, { HP: '60', Type: 'Water' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Special Energy': { Stage: 'Energy - Special', Text: 'This card provides [C] Energy.' },
  'Tool-X': { Stage: 'Trainer - Pokemon Tool', Text: 'Nothing here.' },
  Arena: { Stage: 'Trainer - Stadium', Text: 'Nothing here.' },
  Remove: { Stage: 'Trainer - Item', Text: 'Discard a Stadium card in play.' },
  SupportDrop: { Stage: 'Trainer - Supporter', Text: 'Discard a Stadium card in play.' },
  Strong: mon('[C] Smash: 120 damage. | [C] Wreck: Discard a Stadium card in play.'),
  Hexer: mon("[C] Hex: 100 damage. During your opponent's next turn, the Defending Pokemon can't attack."),
  SelfBurn: mon('[C] Boom: This Pokemon does 100 damage to itself.'),
  Grief: mon("Poke-Body: Grief. When any of your Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, draw 2 cards."),
  Cinderling: mon("Poke-Power: Rise. Once during your opponent's turn, if Cinderling would be Knocked Out by damage from an attack, you may flip a coin. If heads, Cinderling isn't discarded. Instead, remove all damage counters, Special Conditions, and other effects from Cinderling. Then, discard all cards attached to Cinderling (except for Energy cards). This counts as Cinderling being Knocked Out and your opponent takes a Prize card. | [C] Wing: 20 damage.", { HP: '100', Type: 'Fire' }),
  Nocthorn: mon(undefined, { HP: '100', Type: 'Psychic' }),
  'Nocthorn LV.X': mon("Poke-Power: Haunt. If Nocthorn is your Active Pokemon and would be Knocked Out by damage from your opponent's attack, you may discard all cards attached to Nocthorn LV.X and put Nocthorn LV.X as a Stadium card into play instead of discarding it. This counts as Nocthorn being Knocked Out and your opponent takes a Prize card. As long as you have Nocthorn LV.X as a Stadium card in play, put 1 damage counter on each of your opponent's Pokemon between turns. If another Stadium card comes into play or Nocthorn LV.X is discarded by the effects of any attacks, Poke-Powers, Poke-Bodies, Trainer, or Supporter cards, return Nocthorn LV.X to your hand. | Put this card onto your Active Nocthorn. Nocthorn LV.X can use any attack, Poke-Power, or Poke-Body from its previous Level.", { Stage: 'Level-Up - Nocthorn', HP: '120', Type: 'Psychic' }),
  Clearer: mon("Poke-Power: Clear. Once during your turn (before your attack), you may discard a Stadium card in play. | [C] Tap: 10 damage."),
  BodyClearer: mon("Poke-Body: Clear. Once during your turn, you may discard a Stadium card in play. | [C] Tap: 10 damage."),
  AbilityClearer: mon("Ability: Clear. Once during your turn, you may discard a Stadium card in play. | [C] Tap: 10 damage."),
  Double: mon("Ability: Twin. This Pokemon may attack twice a turn. (If the first attack Knocks Out your opponent's Active Pokemon, you may attack again after your opponent chooses a new Active Pokemon.) | [C] Smash: 120 damage."),
}

const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const give = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const handOf = (seat = 0) => pile('hand', seat)
  const discard = (seat = 0) => pile(rules.discard!, seat)
  const stadium = () => (g.data.shared['*Stadium'] ?? []).map(c => g.data.prints[c.print].name)
  const prizes = (seat = 0) => g.data.seats[seat].piles.Prizes.length
  const answer = (v = g.b, port = 'yes') => { const q = g.q(v); assert.ok(q, 'there is a question'); const c = q.choices.find(k => k.port === port); assert.ok(c, `no ${port}: ${q.choices.map(k => k.port).join(', ')}`); v.do({ do: 'answer', step: q.step, port, ...(c.value === undefined ? {} : { value: c.value }) }) }
  const rest = () => { for (let i = 0; i < 30 && (g.q() || g.q(g.b)); i++) { const v = g.q() ? g.a : g.b, q = g.q(v)!; if (q.cards) { v.do({ do: 'answer', step: q.step, port: 'pick', ids: q.cards.filter(c => c.ok).slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) }) } else { const c = q.choices.find(k => k.port === 'out') ?? q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) } } }
  const endTurn = () => g.a.do({ do: 'turnto', by: 1 })
  const attachedTo = (n: string, seat = 1) => { const c = g.card(n, seat); return g.data.table.filter(k => k.on === c?.id).map(k => g.data.prints[k.print].name).toSorted() }
  const inHand = (seat: number, name: string) => g.data.seats[seat].piles.hand.find(c => g.data.prints[c.print].name === name)!.id
  const layStadium = (seat: number, name: string) => (seat ? g.b : g.a).do({ do: 'pile', ids: [inHand(seat, name)], zone: '*Stadium', at: 'top', ...(stadium().length ? { old: rules.discard! } : {}) })
  const playCard = (seat: number, name: string) => (seat ? g.b : g.a).do({ do: 'place', moves: [{ id: inHand(seat, name), x: 1.32, z: -0.72 }], up: true })
  return { ...g, game, rules, give, pile, handOf, discard, stadium, prizes, answer, rest, endTurn, attachedTo, layStadium, playCard }
}

test('both wordings are read whole from invented cards', () => {
  const sw = readPokemon({ name: 'Cinderling', text: CARDS.Cinderling.Text, hp: '100' })
  assert.equal(sw.length, 2); const first = sw[0]; assert.equal(first.kind, 'ability')
  if (first.kind !== 'ability') throw new Error('not an ability')
  assert.ok(first.use === 'once' && first.turn === 'theirs' && first.when === 'beaten')
  const sf = readPokemon({ name: 'Nocthorn LV.X', text: CARDS['Nocthorn LV.X'].Text, hp: '120' })
  assert.equal(sf[0].kind, 'several')
  assert.ok(sf.every(l => l.kind !== 'manual'))
  const parts = sf[0].kind === 'several' ? sf[0].parts : []
  assert.ok(parts.some(p => p.kind === 'ability' && p.when === 'beaten' && !!p.needs && 'on' in p.needs && 'who' in p.needs.on! && p.needs.on.who === 'this' && 'at' in p.needs && p.needs.at === 'active'))
  assert.ok(parts.some(p => p.kind === 'checkup' && !!p.needs && 'groundThis' in p.needs))
  assert.ok(parts.some(p => p.kind === 'groundReturns'))
})

test('a Knock Out replaced in place stays, counts as Knocked Out, and gives a Prize', t => {
  const g = match(t, ['Hexer'], ['Cinderling', 'Grief'], { a: ['Fire Energy'], b: ['Fire Energy', 'Water Energy', 'Tool-X'] }, [], [true])
  g.give(Array<string>(3).fill('Plain'), 0, 'Prizes'); g.give(Array<string>(5).fill('Plain'), 1, g.rules.deck!)
  g.card('Cinderling', 1).counters.red = 1
  g.card('Cinderling', 1).turn = 2
  const before = g.handOf(1).length
  g.hit()
  const ask = g.q(g.b); assert.ok(ask, 'the owner of the Pokemon is asked'); assert.deepEqual(ask.choices.map(c => c.port), ['yes', 'no'])
  assert.ok(!g.q(g.a), 'the attacker is not asked')
  g.answer(g.b, 'yes'); g.rest()
  assert.equal(g.harm('Cinderling'), 0, 'all damage counters are removed')
  assert.equal(g.card('Cinderling', 1)?.turn, 0, 'the Special Condition is gone')
  assert.equal(g.card('Cinderling', 1)?.counters.red, undefined)
  assert.deepEqual(g.attachedTo('Cinderling').filter(n => n.includes('Energy')), ['Fire Energy', 'Water Energy'], 'only the Energy cards stay')
  assert.ok(!g.attachedTo('Cinderling').includes('Tool-X'), 'the Tool is discarded')
  assert.equal(g.prizes(0), 2, 'a Prize card was taken')
  assert.equal(g.handOf(1).length, before + 3, 'a trigger for being Knocked Out drew 2 cards, and the next turn drew 1')
  assert.ok(!g.discard(1).includes('Cinderling'), 'the card stayed in play')
})

test('the attack that was cleared no longer keeps it from attacking', t => {
  const g = match(t, ['Hexer'], ['Cinderling'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [], [true])
  g.hit(); assert.ok(g.q(g.b)); g.answer(g.b, 'yes'); g.rest()
  assert.equal(g.data.turn.seat, 1, 'the turn went on to the other player')
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const ask = g.q(g.b); assert.ok(ask?.choices.some(c => c.port === 'attack'), 'it can use its attack now')
})

test('tails, a declined power, damage counters and an own attack do not replace the Knock Out', t => {
  const tails = match(t, ['Strong'], ['Cinderling', 'Next'], { a: ['Fire Energy'] }, [], [false])
  tails.give(Array<string>(3).fill('Plain'), 0, 'Prizes'); tails.hit(); assert.ok(tails.q(tails.b)); tails.answer(tails.b, 'yes'); tails.rest()
  assert.ok(!tails.card('Cinderling', 1)); assert.ok(tails.discard(1).includes('Cinderling')); assert.equal(tails.prizes(0), 2)
  const no = match(t, ['Strong'], ['Cinderling', 'Next'], { a: ['Fire Energy'] }, [], [true])
  no.give(Array<string>(3).fill('Plain'), 0, 'Prizes'); no.hit(); assert.ok(no.q(no.b)); no.answer(no.b, 'no'); no.rest()
  assert.ok(!no.card('Cinderling', 1)); assert.ok(no.discard(1).includes('Cinderling')); assert.equal(no.prizes(0), 2)
  const counters = match(t, ['Plain'], ['Cinderling', 'Next'])
  counters.card('Cinderling', 1).counters.white = 10; counters.a.do({ do: 'allow' }); counters.rest()
  assert.ok(!counters.q(counters.b)?.choices.some(c => c.port === 'yes'), 'not offered for damage counters')
  assert.ok(!counters.card('Cinderling', 1) && counters.discard(1).includes('Cinderling'))
  const own = match(t, ['Cinderling', 'Next'], ['Plain'], {}, [], [true])
  own.card('Cinderling', 0).turn = 0; own.give(Array<string>(3).fill('Plain'), 1, 'Prizes')
  own.a.do({ do: 'allow' }); own.a.do({ do: 'attack' }); own.rest()
  assert.ok(!own.q(own.b)?.choices.some(c => c.port === 'yes'), 'not offered to the other player for its own attack')
})

test('a power that keeps a Pokemon in play may be used only once in a turn', t => {
  const g = match(t, ['Double'], ['Cinderling', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [], [true, true])
  g.give(Array<string>(4).fill('Plain'), 0, 'Prizes')
  g.hit(); assert.ok(g.q(g.b)); g.answer(g.b, 'yes'); g.rest()
  assert.ok(g.card('Cinderling', 1), 'it stayed after heads')
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' }); const ask = g.q(g.a); assert.ok(ask); const atk = ask.choices.find(c => c.port === 'attack' && c.label?.startsWith('Smash')); assert.ok(atk); g.a.do({ do: 'answer', step: ask.step, port: 'attack', value: atk.value })
  assert.ok(!g.q(g.b)?.choices.some(c => c.port === 'yes'), 'the power is not offered a second time in the same turn')
  g.rest()
  assert.ok(!g.card('Cinderling', 1), 'the second Knock Out discards it')
})

test('a Pokemon put into play as a Stadium counts as Knocked Out, gives a Prize, and is promoted over', t => {
  const g = match(t, ['Strong'], ['Nocthorn LV.X', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy', 'Water Energy', 'Tool-X'] }, [], [true])
  g.give(Array<string>(3).fill('Plain'), 0, 'Prizes')
  g.hit(); const ask = g.q(g.b); assert.ok(ask, 'the owner is asked'); g.answer(g.b, 'yes'); g.rest()
  assert.equal(g.prizes(0), 2, 'the opponent takes a Prize card')
  assert.deepEqual(g.stadium(), ['Nocthorn LV.X'], 'the card is the Stadium in play')
  assert.ok(!g.card('Nocthorn LV.X', 1), 'it is no longer a Pokemon in play')
  assert.ok(!g.discard(1).includes('Nocthorn LV.X'), 'it was not discarded')
  assert.deepEqual(g.discard(1).filter(n => ['Fire Energy', 'Water Energy', 'Tool-X'].includes(n)).toSorted(), ['Fire Energy', 'Tool-X', 'Water Energy'], 'all cards attached were discarded')
  assert.equal(g.slot('Next', 1), 'active', 'another Pokemon took its place')
})

test('between turns the Stadium card puts counters only on the opponent of its owner, and only while it is a Stadium', t => {
  const g = match(t, ['Strong', 'Plain'], ['Nocthorn LV.X', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [], [true])
  g.hit(); assert.ok(g.q(g.b)); g.answer(g.b, 'yes'); g.rest()
  assert.equal(g.harm('Strong', 0), 10, 'the Active Pokemon of the opponent got a counter')
  assert.equal(g.harm('Plain', 0), 10, 'and the Benched one too')
  assert.equal(g.harm('Next'), 0, 'none of the owner of the Stadium got one')
  const h = match(t, ['Strong', 'Plain'], ['Nocthorn LV.X', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] })
  h.endTurn(); assert.equal(h.harm('Strong', 0), 0); assert.equal(h.harm('Plain', 0), 0)
})

test('another Stadium returns it to its hand, and a Trainer, Supporter, attack or Power that discards it does too', t => {
  const setup = (anns: string[], hand: string[] = []) => { const g = match(t, anns, ['Nocthorn LV.X', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] }, hand, [true]); g.hit(); assert.ok(g.q(g.b)); g.answer(g.b, 'yes'); g.rest(); assert.deepEqual(g.stadium(), ['Nocthorn LV.X']); g.b.do({ do: 'turnto', by: 1 }); return g }
  const a = setup(['Strong'], ['Arena']); a.layStadium(0, 'Arena')
  assert.ok(a.handOf(1).includes('Nocthorn LV.X'), 'another Stadium came into play')
  assert.deepEqual(a.stadium(), ['Arena']); assert.ok(!a.discard(1).includes('Nocthorn LV.X'))
  const b = setup(['Strong'], ['Remove']); b.put(b.a, 'Remove', 1.32, -0.72, true)
  assert.ok(b.handOf(1).includes('Nocthorn LV.X'), 'a Trainer card discarded it'); assert.deepEqual(b.stadium(), [])
  const c = setup(['Strong'], ['SupportDrop']); c.put(c.a, 'SupportDrop', 1.32, -0.72, true)
  assert.ok(c.handOf(1).includes('Nocthorn LV.X'), 'a Supporter card discarded it')
  const d = setup(['Strong']); d.a.do({ do: 'allow' }); d.a.do({ do: 'attack' })
  const ask = d.q(d.a); assert.ok(ask); const c2 = ask.choices.find(c => c.port === 'attack' && c.label?.startsWith('Wreck')); assert.ok(c2); d.a.do({ do: 'answer', step: ask.step, port: 'attack', value: c2.value }); d.rest()
  assert.ok(d.handOf(1).includes('Nocthorn LV.X'), 'an attack discarded it')
  const e = setup(['Strong', 'Clearer']); e.a.do({ do: 'ability', id: e.card('Clearer')!.id }); const q = e.q(e.a); assert.ok(q); e.answer(e.a, 'power'); e.rest()
  assert.ok(e.handOf(1).includes('Nocthorn LV.X'), 'a Poke-Power discarded it')
})

test('it does not return to its hand for an Ability or when discarded by other means', t => {
  const setup = (anns: string[]) => { const g = match(t, anns, ['Nocthorn LV.X', 'Next'], { a: ['Fire Energy'], b: ['Fire Energy'] }, [], [true]); g.hit(); assert.ok(g.q(g.b)); g.answer(g.b, 'yes'); g.rest(); g.b.do({ do: 'turnto', by: 1 }); return g }
  const a = setup(['Strong', 'AbilityClearer']); a.a.do({ do: 'ability', id: a.card('AbilityClearer')!.id }); const ask = a.q(a.a); assert.ok(ask); a.answer(a.a, 'power'); a.rest()
  assert.ok(!a.handOf(1).includes('Nocthorn LV.X'), 'not by an Ability'); assert.ok(a.discard(1).includes('Nocthorn LV.X'))
  const b = setup(['Strong']); const id = b.data.shared['*Stadium'][0].id; b.a.do({ do: 'pile', ids: [id], zone: b.rules.discard!, at: 'top' })
  assert.ok(!b.handOf(1).includes('Nocthorn LV.X'), 'not by another reason'); assert.ok(b.discard(1).includes('Nocthorn LV.X'))
})
