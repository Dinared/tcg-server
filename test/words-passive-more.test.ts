import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const tool = (Text: string) => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Big: mon(undefined, { HP: '50' }), 'Fire Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' },
  Guard: tool('Any damage done to the Pokemon this card is attached to by attacks is reduced by 20 (after applying Weakness and Resistance).'),
  Charm: tool('Any damage done to the Pokemon this card is attached to by attacks is reduced by 20 (after applying Weakness and Resistance).'),
  Panic: tool("Prevent all damage done to the Pokemon this card is attached to by attacks from your opponent's Pokemon that have 40 HP or less remaining."),
  Lock: tool("As long as the Pokemon this card is attached to is in the Active Spot, Pokemon Tools attached to your opponent's Active Pokemon have no effect, except for Charm."),
  Mute: mon('Ability: Mute. Each Pokemon Tool card in play has no effect. | [C] Tap: 50 damage.'),
  Watch: mon('Ability: Watch. As long as this Pokemon is your Active Pokemon, each Pokemon Tool card in play has no effect. | [C] Tap: 50 damage.'),
  Seal: mon("Ability: Seal. Pokemon Tool cards attached to your opponent's Pokemon have no effect. | [C] Tap: 50 damage."),
  'Wall VMAX': mon("Ability: Veil. Prevent all damage done to this Pokemon by attacks from your opponent's Pokemon VMAX, except any Wall VMAX. | [C] Tap: 50 damage.", { Stage: 'VMAX - Seed' }),
  'Big VMAX': mon('[C] Tap: 50 damage.', { Stage: 'VMAX - Seed' }),
  Aegis: mon("Ability: Guard. Prevent all effects of your opponent's Pokemon's Abilities done to each of your Pokemon that has any [P] Energy attached, except any Aegis. | [C] Tap: 50 damage."),
  Keeper: mon("Ability: Keep. Prevent all effects of your opponent's Pokemon's Abilities done to each of your Pokemon that has any [P] Energy attached, except any Aegis. | [C] Tap: 50 damage."),
  Hood: tool("Prevent all effects of your opponent's Abilities done to the Pokemon this card is attached to. Remove any such existing effects."),
  Zapper: mon("Ability: Zap. Once during your turn (before your attack), put 2 damage counters on your opponent's Active Pokemon. | [C] Tap: 50 damage."),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}) => duel(t, CARDS, anns, bobs, on)
const zap = (g: ReturnType<typeof match>) => {
  if (g.data.turn.seat !== 1) g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'ability', id: g.card('Zapper', 1).id })
  if (g.q(g.b)) g.answer(g.b)
}

test('the wordings are read as an effect for all, for one side, or with a condition', () => {
  const read = (text: string, name = 'Off') => readPokemon({ name, text, hp: text.startsWith('Ability:') ? '100' : undefined })
  const all = read('Ability: Stop. Each Pokemon Tool card in play has no effect.')[0]
  assert.equal(all.kind, 'ability'); if (all.kind === 'ability') assert.deepEqual(all.always, { rule: 'no tools' })
  const active = read('Ability: Stop. As long as this Pokemon is your Active Pokemon, each Pokemon Tool card in play has no effect.')[0]
  assert.equal(active.kind, 'ability'); if (active.kind === 'ability') {
    assert.deepEqual(active.needs, { on: { who: 'this' }, at: 'active' }); assert.deepEqual(active.always, { rule: 'no tools' })
  }
  const theirs = read("Ability: Stop. Pokemon Tool cards attached to your opponent's Pokemon have no effect.")[0]
  assert.equal(theirs.kind, 'ability'); if (theirs.kind === 'ability') assert.deepEqual(theirs.always, { rule: 'no tools', on: { side: 'opponent' } })
  const lock = read("As long as the Pokemon this card is attached to is in the Active Spot, Pokemon Tools attached to your opponent's Active Pokemon have no effect, except for Lock.", 'Lock')[0]
  assert.equal(lock.kind, 'always'); if (lock.kind === 'always') {
    assert.deepEqual(lock.needs, { on: { who: 'attached' }, at: 'active' })
    assert.deepEqual(lock.effect, { rule: 'no tools', on: { side: 'opponent', at: 'active' }, but: [{ is: 'tool', named: 'Lock' }] })
  }
  const veil = read("Ability: Veil. Prevent all damage done to this Pokemon by attacks from your opponent's Pokemon VMAX, except any Wall VMAX.", 'Wall VMAX')[0]
  assert.equal(veil.kind, 'ability'); if (veil.kind === 'ability') assert.deepEqual(veil.always, {
    rule: 'prevent', on: { who: 'this' }, what: 'damage', foe: true, from: [{ is: 'pokemon', tag: 'VMAX', but: [{ is: 'pokemon', named: 'Wall VMAX' }] }],
  })
  const guard = read("Ability: Guard. Prevent all effects of your opponent's Pokemon's Abilities done to each of your Pokemon that has any [P] Energy attached, except any Aegis.", 'Aegis')[0]
  assert.equal(guard.kind, 'ability'); if (guard.kind === 'ability') assert.deepEqual(guard.always, {
    rule: 'no ability effects', on: { side: 'you', but: [{ is: 'pokemon', named: 'Aegis' }], powered: 'P' },
  })
  const hood = read("Prevent all effects of your opponent's Abilities done to the Pokemon this card is attached to. Remove any such existing effects.", 'Hood')[0]
  assert.equal(hood.kind, 'always'); if (hood.kind === 'always') assert.deepEqual(hood.effect, { rule: 'no ability effects', on: { who: 'attached' } })
  const edge = read("Prevent all effects of your opponent's attacks, except damage, done to the Pokemon this card is attached to. (Existing effects are not removed.)", 'Edge')[0]
  assert.equal(edge.kind, 'always'); if (edge.kind === 'always') assert.deepEqual(edge.effect, { rule: 'prevent', on: { who: 'attached' }, what: 'effects', foe: true })
  const calm = read("Ability: Calm. As long as this Pokemon is your Active Pokemon, prevent all effects of your opponent's attacks, except damage, done to each of your Pokemon. (Existing effects are not removed.)")[0]
  assert.equal(calm.kind, 'ability'); if (calm.kind === 'ability') {
    assert.deepEqual(calm.needs, { on: { who: 'this' }, at: 'active' })
    assert.deepEqual(calm.always, { rule: 'prevent', on: { side: 'you', pick: 'all' }, what: 'effects', foe: true })
  }
  const parry = read('[C] Parry: 100 damage. During your opponent\'s next turn, prevent all damage done to this Pokemon by attacks from Pokemon that have an Ability, except any Off.', 'Off')[0]
  assert.equal(parry.kind, 'attack'); if (parry.kind === 'attack') assert.deepEqual(parry.steps, [{
    do: 'lasting', until: "opponent's next turn", effect: { rule: 'prevent', on: { who: 'this' }, what: 'damage', from: [{ is: 'pokemon', able: true, but: [{ is: 'pokemon', named: 'Off' }] }] },
  }])
  const pair = read("Prevent all damage done to the Pokemon this card is attached to by attacks from your opponent's Pokemon-GX and Pokemon-EX that have Abilities.", 'Pair')[0]
  assert.equal(pair.kind, 'always'); if (pair.kind === 'always') assert.deepEqual(pair.effect, {
    rule: 'prevent', on: { who: 'attached' }, what: 'damage', foe: true, from: [{ is: 'pokemon', tag: 'GX', able: true }, { is: 'pokemon', tag: 'EX', able: true }],
  })
})

test('Tools in play or on one side do nothing, and active spot matters', t => {
  const muted = match(t, ['Mute'], ['Plain'], { b: ['Guard'] }); muted.hit(); assert.equal(muted.harm('Plain'), 50, 'the Tool is suppressed')
  const open = match(t, ['Plain'], ['Plain'], { b: ['Guard'] }); open.hit(); assert.equal(open.harm('Plain'), 30, 'without it the Tool counts')
  const rear = match(t, ['Plain', 'Mute'], ['Plain'], { a: ['Fire Energy'], b: ['Guard'] }); rear.hit(); assert.equal(rear.harm('Plain'), 50, 'it still counts from the Bench')
  const front = match(t, ['Watch'], ['Plain'], { a: ['Fire Energy'], b: ['Guard'] }); front.hit(); assert.equal(front.harm('Plain'), 50, 'Active, the Tool is suppressed')
  const bench = match(t, ['Plain', 'Watch'], ['Plain'], { a: ['Fire Energy'], b: ['Guard'] }); bench.hit(); assert.equal(bench.harm('Plain'), 30, 'on the Bench it does not')
})

test('Tools on the other side alone do nothing, while your own still count', t => {
  const g = match(t, ['Seal'], ['Plain'], { a: ['Guard', 'Fire Energy'], b: ['Guard', 'Fire Energy'] })
  g.hit(); assert.equal(g.harm('Plain'), 50, "the opponent's Tool is suppressed")
  if (g.data.turn.seat !== 1) g.a.do({ do: 'turnto', by: 1 })
  g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' }); if (g.q(g.b)) g.answer(g.b)
  assert.equal(g.harm('Seal', 0), 30, 'your own Tool still counts')
})

test('a Tool on the Active Spot stops the other Active Tools, except the name it says', t => {
  const blocked = match(t, ['Plain'], ['Plain'], { a: ['Lock', 'Fire Energy'], b: ['Guard'] }); blocked.hit(); assert.equal(blocked.harm('Plain'), 50)
  const spared = match(t, ['Plain'], ['Plain'], { a: ['Lock', 'Fire Energy'], b: ['Charm'] }); spared.hit(); assert.equal(spared.harm('Plain'), 30)
})

test('damage prevention from VMAX attackers leaves out the name it says, or the card itself', t => {
  for (const [attacker, left] of [['Big VMAX', 0], ['Plain', 50]] as const) {
    const g = match(t, [attacker], ['Wall VMAX'], { a: ['Fire Energy'] }); g.hit(); assert.equal(g.harm('Wall VMAX'), left, attacker)
  }
  const same = match(t, ['Wall VMAX'], ['Wall VMAX'], { a: ['Fire Energy'] }); same.hit(); assert.equal(same.harm('Wall VMAX'), 50, 'a namesake is not spared')
})

test('a Tool that prevents damage from weak attackers looks at HP left', t => {
  for (const [counters, left] of [[0, 50], [1, 0]] as const) {
    const g = match(t, ['Big'], ['Plain'], { a: ['Fire Energy'], b: ['Panic'] }); g.card('Big').counters.white = counters; g.hit(); assert.equal(g.harm('Plain'), left, `${counters} counters`)
  }
})

test('Abilities of the other side do nothing to your Pokémon with that Energy, except a name', t => {
  const protectedOne = match(t, ['Plain', 'Aegis'], ['Zapper'], { a: ['Psychic Energy'] }); zap(protectedOne); assert.equal(protectedOne.harm('Plain', 0), 0)
  const bare = match(t, ['Plain', 'Aegis'], ['Zapper']); zap(bare); assert.equal(bare.harm('Plain', 0), 20)
  const excepted = match(t, ['Aegis'], ['Zapper'], { a: ['Psychic Energy'] }); zap(excepted); assert.equal(excepted.harm('Aegis', 0), 20, 'the name is left out')
  const named = match(t, ['Plain', 'Keeper'], ['Zapper'], { a: ['Psychic Energy'] }); zap(named); assert.equal(named.harm('Plain', 0), 0)
  const namedOut = match(t, ['Aegis', 'Keeper'], ['Zapper'], { a: ['Psychic Energy'] }); zap(namedOut); assert.equal(namedOut.harm('Aegis', 0), 20)
})

test('a Tool stops Abilities of the other side from touching its holder', t => {
  const hooded = match(t, ['Plain'], ['Zapper'], { a: ['Hood'] }); zap(hooded); assert.equal(hooded.harm('Plain', 0), 0)
  const bare = match(t, ['Plain'], ['Zapper']); zap(bare); assert.equal(bare.harm('Plain', 0), 20)
})
