import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), 'Fire Energy': { Stage: 'Energy' },
  Omen: mon('[C] Omen: 10 damage. Whenever your opponent flips a coin during their next turn, treat it as tails.'),
  Watch: mon("[C] Watch: 10 damage. During your opponent's next turn, whenever your opponent flips a coin, treat it as tails."),
  Seer: mon("[C] Seer: 10 damage. During your opponent's next turn, whenever they flip a coin, treat it as tails."),
  Hush: mon("Ability: Hush. As long as this Pokemon is your Active Pokemon, whenever your opponent flips a coin during their turn, treat it as tails. | [C] Twin: 10x damage. Flip 2 coins. This attack does 10 damage times the number of heads.", { 'Retreat Cost': '0' }),
  Still: mon("Ability: Still. If this Pokemon is your Active Pokemon, whenever your opponent flips a coin during their turn, treat it as tails. | [C] Twin: 10x damage. Flip 2 coins. This attack does 10 damage times the number of heads.", { 'Retreat Cost': '0' }),
  Ward: mon("Ability: Ward. If this Pokemon is your Active Pokemon, whenever your opponent flips a coin during their turn, treat it as tails. | [C] Bench: 20x damage. Your opponent flips a coin for each of their Benched Pokemon. This attack does 20 damage times the number of tails."),
  Call: mon('[C] Call: 20x damage. Your opponent flips a coin for each of their Benched Pokemon. This attack does 20 damage times the number of tails.'),
  Twin: mon('[C] Twin: 10x damage. Flip 2 coins. This attack does 10 damage times the number of heads.'),
  Spree: mon('[C] Spree: 10x damage. Flip a coin until you get tails. This attack does 10 damage times the number of heads.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, { a: ['Fire Energy'], b: ['Fire Energy'] }, hand), { game } = g.room
  let flips = 0
  game.coin = () => { flips++; return true }
  const use = (v: Viewer, name: string) => {
    v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v); assert.ok(q, `${name} is not asked for`)
    const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, name)
    v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value })
  }
  const pass = (v: Viewer) => v.do({ do: 'turnto', by: 1 })
  const retreat = (v: Viewer) => { v.do({ do: 'retreat' }); if (g.q(v)) g.answer(v) }
  return { ...g, use, pass, retreat, flips: () => flips }
}

test('the wordings for coin flips that count as tails are read', () => {
  const read = (text: string) => readPokemon({ name: 'Zed', text, hp: '100' })
  for (const [who, text] of [['ability', "Ability: Hush. As long as this Pokemon is your Active Pokemon, whenever your opponent flips a coin during his or her turn, treat it as tails."], ['ability', "Ability: Still. If this Pokemon is your Active Pokemon, whenever your opponent flips a coin during his or her turn, treat it as tails."]] as const) {
    const line = read(`${text} | [C] Tap: 10 damage.`)[0]
    assert.equal(line.kind, who); assert.notEqual(line.kind, 'manual'); assert.deepEqual((line as any).always, { rule: 'treat as tails', who: 'opponent', own: true })
  }
  for (const text of ['[C] Omen: 10 damage. Whenever your opponent flips a coin during his or her next turn, treat it as tails.', "[C] Watch: 10 damage. During your opponent's next turn, whenever your opponent flips a coin, treat it as tails.", "[C] Seer: 10 damage. During your opponent's next turn, whenever they flip a coin, treat it as tails."]) {
    const line = read(text)[0]; assert.equal(line.kind, 'attack'); assert.deepEqual((line as any).steps, [{ do: 'lasting', until: "opponent's next turn", effect: { rule: 'treat as tails', who: 'opponent', own: true } }])
  }
})

test("an attack makes the opponent's next coin flips tails, and only then", t => {
  for (const card of ['Omen', 'Watch', 'Seer']) {
    const g = match(t, [card], ['Twin'])
    g.use(g.a, card)
    assert.equal(g.data.turn.seat, 1, 'the next turn belongs to the other player')
    g.use(g.b, 'Twin')
    assert.equal(g.harm(card, 0), 0, `${card}: the opponent's coins show tails`)
    assert.equal(g.data.turn.seat, 0)
    g.pass(g.a)
    g.use(g.b, 'Twin')
    assert.equal(g.harm(card, 0), 20, `${card}: only in the next turn`)
  }
})

test("an Active ability turns only the opponent's own-turn coin flips to tails", t => {
  for (const card of ['Hush', 'Still']) {
    const g = match(t, ['Twin'], [card])
    g.use(g.a, 'Twin')
    assert.equal(g.harm(card, 1), 0, `${card}: the opponent's flips are tails`)
    g.use(g.b, 'Twin')
    assert.equal(g.harm('Twin', 0), 20, `${card}: its own player's flips are heads`)
  }
})

test('an Active ability counts only during the turn of the one who flips', t => {
  const g = match(t, ['Twin'], ['Ward'], ['Next'])
  g.put(g.a, 'Next', BENCH[0], BENCH[1], true)
  g.pass(g.a)
  assert.equal(g.data.turn.seat, 1)
  g.use(g.b, 'Bench')
  assert.equal(g.harm('Twin', 0), 0, 'the opponent flips on the other player\'s turn, so the coins count as they show')
})

test("an attack's next-turn tails effect leaves its own side's flips alone", t => {
  const g = match(t, ['Omen'], ['Call'], ['Next'])
  g.put(g.a, 'Next', BENCH[0], BENCH[1], true)
  g.use(g.a, 'Omen')
  g.use(g.b, 'Call')
  assert.equal(g.harm('Omen', 0), 0, 'the flipper is not the opponent of the effect')
})

test('an Active ability stops working when its Pokemon leaves the Active Spot', t => {
  for (const card of ['Hush', 'Still']) {
    const g = match(t, ['Twin'], [card, 'Plain'])
    g.use(g.a, 'Twin')
    assert.equal(g.harm(card, 1), 0)
    g.retreat(g.b)
    assert.equal(g.slot(card, 1), 'bench')
    g.pass(g.b)
    g.use(g.a, 'Twin')
    assert.equal(g.harm('Plain', 1), 20, `${card}: the flips count as they show again`)
  }
})

test('forced tails is the result of every coin, and a flip until tails stops at once', t => {
  const g = match(t, ['Spree'], ['Hush']), before = g.flips()
  g.use(g.a, 'Spree')
  assert.equal(g.harm('Hush', 1), 0)
  assert.equal(g.flips() - before, 1, 'the first coin is tails, so there is no second')
  const h = match(t, ['Twin'], ['Hush']), then = h.flips(); h.a.got = []
  h.use(h.a, 'Twin')
  assert.equal(h.harm('Hush', 1), 0)
  assert.equal(h.flips() - then, 2, 'both coins are still flipped, and both are tails')
  const rolls = h.a.got.filter(m => m.t === 'roll').map(m => m.t === 'roll' ? m.text : '')
  assert.ok(rolls.some(l => /tails, tails/.test(l) && !/heads/.test(l)), `everybody sees tails: ${rolls.join(' | ')}`)
})
