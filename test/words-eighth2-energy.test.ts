import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '150', Type: 'Fire', Text, ...more })
const special = (Text: string) => ({ Stage: 'Energy - Special', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Blaze: mon('[R][W] Mix: 20 damage. | [R][R] Pair: 20 damage. | [W][W] Wash: 20 damage. | [G] Leaf: 20 damage. | [C] Tap: 10 damage.', { Type: 'Water' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Metal Energy': { Stage: 'Energy' },
  'Mosaic Shard': special('Mosaic Shard provides 1 Energy of all types (colors) of Basic Energy cards attached to the Pokemon Mosaic Shard is attached to. If there are no basic Energy cards attached to the Pokemon Mosaic Shard is attached to, Mosaic Shard provides [C] Energy.'),
  'Delta Pal': mon('[M] Metal Tap: 20 damage. | [R] Fire Tap: 20 damage. | [R][M] Both: 20 damage. | [M][M] Twin Metal: 20 damage.', { Stage: 'Basic (Delta)', Type: 'Water' }),
  'Delta Spire': stadium("Each player's basic Energy cards attached to Pokemon that has Delta on its card are both their usual Energy type and [M] type but provide only 1 Energy at a time. (Has no effect other than providing Energy.)"),
  'Glow Energy': special('Glow Energy provides [R] Energy.'),
  'Dawn Glow Energy': special('You can attach this card to 1 of your Pokemon only if you discard another card from your hand. As long as this card is attached to a Pokemon, it provides every type of Energy but provides only 1 Energy at a time.'),
  'Metal Tag': mon('[M] Metal Tap: 20 damage. | [R] Fire Tap: 20 damage.'),
  'Static Grub': mon("Ability: Battery. Once during your turn (before your attack), you may attach this card from your hand to 1 of your Zappo or Zappo-GX as a Special Energy card. This card provides 2 [L] Energy only while it's attached to a Pokemon. | [C][C][C] Pierce: 60 damage.", { HP: '80', Type: 'Lightning' }),
  Zappo: mon('[L][L] Zap: 30 damage. | [C][C][C] Pierce: 60 damage.', { Type: 'Lightning' }),
  'Zappo-GX': mon('[L][L] Zap: 30 damage. | [C][C][C] Pierce: 60 damage.', { Type: 'Lightning', Stage: 'Basic (GX)' }),
  'Lightning Energy': { Stage: 'Energy' },
  Sentry: mon('[C] Hidden Power: Choose an Energy card attached to the Defending Pokemon and put it face down. Treat that card as a Special Energy card that provides [C] Energy and doesn\'t have any effect other than providing Energy. Put that card face up at the end of your opponent\'s next turn.', { HP: '100', Type: 'Psychic' }),
  Basking: mon('[R] Heat: 20 damage. | [W] Steam: 20 damage. | [R][R] Blaze: 40 damage. | [C] Tap: 10 damage.', { HP: '150', Type: 'Fire', 'Retreat Cost': '2' }),
  'Spark Energy': special('Spark Energy provides [R][R] Energy. The Pokemon this card is attached to takes 30 less damage from attacks (after applying Weakness and Resistance).'),
}

type Game = ReturnType<typeof duel>
const attackLabels = (g: Game, v = g.a) => {
  v.do({ do: 'attack' }); const q = g.q(v)
  const out = q?.choices?.filter(c => c.port === 'attack').map(c => c.label) ?? []
  const no = q?.choices?.find(c => c.port === 'no'); if (no) v.do({ do: 'answer', step: q!.step, port: 'no', ...(no.value === undefined ? {} : { value: no.value }) })
  return out
}

test('Energy that copies the types of basic Energy on its Pokemon gives one Energy of those types, and Colorless when there are none', t => {
  const none = attackLabels(duel(t, CARDS, ['Blaze'], ['Plain'], { a: ['Mosaic Shard'] }))
  assert.ok(none.some(l => /Tap/.test(l)), 'one Colorless Energy is enough for Tap')
  assert.ok(!none.some(l => /Leaf/.test(l)), 'it is not Grass')

  const fire = duel(t, CARDS, ['Blaze'], ['Plain'], { a: ['Fire Energy', 'Mosaic Shard'] })
  const fireLabels = attackLabels(fire)
  assert.ok(fireLabels.some(l => /Pair/.test(l)), 'Fire and its copy pay two Fire')
  assert.ok(!fireLabels.some(l => /Wash/.test(l)), 'Fire and its copy do not pay two Water')

  const both = attackLabels(duel(t, CARDS, ['Blaze'], ['Plain'], { a: ['Fire Energy', 'Water Energy', 'Mosaic Shard'] }))
  assert.ok(both.some(l => /Mix/.test(l)), 'Fire, Water and their copy can pay Fire and Water')
  assert.ok(both.some(l => /Pair/.test(l)), 'the copy counts as Fire when needed')
  assert.ok(both.some(l => /Wash/.test(l)), 'the copy counts as Water when needed')
  assert.ok(!both.some(l => /Leaf/.test(l)), 'no basic Energy has Grass')
})


test('a Stadium lets basic Energy on a Delta Pokemon count as its own type and Metal, one Energy at a time', t => {
  const metal = attackLabels(duel(t, CARDS, ['Delta Pal'], ['Plain'], { a: ['Fire Energy'] }))
  assert.ok(metal.some(l => /Fire Tap/.test(l)), 'Fire Energy is Fire')
  assert.ok(!metal.some(l => /Metal Tap/.test(l)), 'but not Metal without the Stadium')

  const withSpire = duel(t, CARDS, ['Delta Pal'], ['Plain'], { a: ['Fire Energy'], }, ['Delta Spire'])
  withSpire.lay('Delta Spire')
  const labels = attackLabels(withSpire)
  assert.ok(labels.some(l => /Metal Tap/.test(l)), 'it is Metal as well with the Stadium')
  assert.ok(labels.some(l => /Fire Tap/.test(l)), 'and still Fire')
  assert.ok(!labels.some(l => /Both/.test(l)), 'one Energy card still provides only one at a time')
  assert.ok(!labels.some(l => /Twin Metal/.test(l)), 'it is not two Metal')

  const plain = duel(t, CARDS, ['Metal Tag'], ['Plain'], { a: ['Fire Energy'] }, ['Delta Spire'])
  plain.lay('Delta Spire')
  const plainLabels = attackLabels(plain)
  assert.ok(!plainLabels.some(l => /Metal Tap/.test(l)), 'a Pokemon without Delta gets nothing')
  assert.ok(plainLabels.some(l => /Fire Tap/.test(l)))

  const glow = duel(t, CARDS, ['Delta Pal'], ['Plain'], { a: ['Glow Energy'] }, ['Delta Spire'])
  glow.lay('Delta Spire')
  assert.ok(!attackLabels(glow).some(l => /Metal Tap/.test(l)), 'only basic Energy is changed')
})


test('an Energy that must discard another card from the hand to attach, and then gives only one Energy of every type', t => {
  const none = duel(t, CARDS, ['Blaze'], ['Plain'], {}, ['Dawn Glow Energy'])
  const id0 = none.a.hand().find(c => c.front.name === 'Dawn Glow Energy')!.id
  none.a.do({ do: 'attach', ids: [id0], to: none.card('Blaze')!.id })
  assert.ok(!none.card('Dawn Glow Energy'), 'it is not attached without another card to discard')
  assert.match(none.said() ?? none.lines(none.a).at(-1)!, /can't be attached/)

  const g = duel(t, CARDS, ['Blaze'], ['Plain'], {}, ['Dawn Glow Energy', 'Fire Energy', 'Fire Energy'])
  const id = g.a.hand().find(c => c.front.name === 'Dawn Glow Energy')!.id
  g.a.do({ do: 'attach', ids: [id], to: g.card('Blaze')!.id })
  const q = g.q(g.a); assert.equal(q?.cards?.filter(c => c.ok).length, 2, 'the attaching player chooses another card to discard')
  assert.ok(!g.q(g.b)?.cards, 'the opponent is not asked')
  g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [q!.cards!.find(c => c.ok && c.front.name === 'Fire Energy')!.id] })
  assert.equal(g.card('Dawn Glow Energy')?.on, g.card('Blaze')?.id)
  assert.equal(g.a.hand().filter(c => c.front.name === 'Fire Energy').length, 1, 'one card was discarded')
  const labels = attackLabels(g)
  assert.ok(labels.some(l => /Tap/.test(l)), 'one Colorless Energy is enough for Tap')
  assert.ok(labels.some(l => /Leaf/.test(l)), 'the one Energy can be Grass')
  assert.ok(!labels.some(l => /Mix|Pair|Wash/.test(l)), 'but only one Energy at a time')
})


const power = (g: Game, id: string) => {
  g.a.do({ do: 'ability', id }); const q = g.q(g.a); const c = q?.choices?.find(c => c.port === 'power')
  if (c) g.a.do({ do: 'answer', step: q!.step, port: c.port, value: c.value })
  return g.q(g.a)
}

test('an Ability attaches its Pokemon from the hand as two Lightning Energy, and does not use the normal attachment', t => {
  const g = duel(t, CARDS, ['Zappo'], ['Plain'], {}, ['Static Grub', 'Lightning Energy'])
  const grub = g.a.hand().find(c => c.front.name === 'Static Grub')!.id, zap = g.card('Zappo')!.id
  const choose = power(g, grub)
  if (choose?.cards) g.a.do({ do: 'answer', step: choose.step, port: 'pick', ids: [choose.cards.find(c => c.ok)!.id] })
  assert.equal(g.card('Static Grub')?.on, zap, 'it is attached to Zappo')
  const two = attackLabels(g)
  assert.ok(two.some(l => /Zap/.test(l)), 'two Lightning pay for Zap')
  assert.ok(!two.some(l => /Pierce/.test(l)), 'but not three Energy')
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Lightning Energy')!.id], to: zap })
  assert.ok(attackLabels(g).some(l => /Pierce/.test(l)), 'one more Energy can still be attached by hand that turn')
  assert.ok(!g.lines(g.a).some(l => /Static Grub/.test(l) && /discard/i.test(l)))
})

test('that Ability cannot be used for a Pokemon with another name, and only from the hand', t => {
  const wrong = duel(t, CARDS, ['Plain'], ['Plain'], {}, ['Static Grub'])
  wrong.a.do({ do: 'ability', id: wrong.a.hand().find(c => c.front.name === 'Static Grub')!.id })
  assert.ok(!wrong.q(wrong.a)?.choices?.some(c => c.port === 'power'), 'no use when there is no Zappo to attach it to')
  assert.equal(wrong.card('Zappo'), undefined)

  const onTable = duel(t, CARDS, ['Static Grub'], ['Plain'])
  onTable.a.do({ do: 'ability', id: onTable.card('Static Grub')!.id })
  assert.ok(!onTable.q(onTable.a)?.choices?.some(c => c.port === 'power'), 'not from play')
})


const attackWith = (g: Game, name: string, v = g.a) => {
  v.do({ do: 'attack' }); const q = g.q(v); const c = q?.choices?.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, `${name} is offered`)
  v.do({ do: 'answer', step: q!.step, port: c.port, value: c.value })
}

test('an attack turns an Energy on the Defending Pokemon face down as one Colorless Energy, and turns it up at the end of the opponent next turn', t => {
  const g = duel(t, CARDS, ['Sentry', 'Basking'], ['Basking'], { a: ['Fire Energy'], b: ['Fire Energy', 'Water Energy'] })
  attackWith(g, 'Hidden Power')
  const q = g.q(g.a); assert.equal(q?.cards?.filter(c => c.ok).length, 2, 'the attacker chooses an Energy card on the Defending Pokemon')
  assert.ok(!g.q(g.b)?.cards, 'not the opponent')
  const fire = q!.cards!.find(c => c.ok && c.front.name === 'Fire Energy')!.id
  g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: [fire] })
  const chosen = g.data.table.find(c => c.id === fire)!, water = g.card('Water Energy', 1)!
  assert.equal(chosen.up, false, 'the chosen Energy is face down')
  assert.equal(water.up, true, 'the other stays face up')

  const bob = attackLabels(g, g.b)
  assert.ok(!g.q(g.a)?.choices?.some(c => c.port === 'attack'), 'only Bob is asked')
  assert.ok(bob.some(l => /Tap/.test(l)), 'the face-down card pays one Colorless')
  assert.ok(bob.some(l => /Steam/.test(l)), 'Water still pays for Water')
  assert.ok(!bob.some(l => /Heat/.test(l)), 'the face-down card no longer pays Fire')
  assert.equal(g.data.table.find(c => c.id === fire)!.up, false, 'still face down during the opponent turn')

  g.b.do({ do: 'turnto', by: 1 })
  assert.equal(g.data.table.find(c => c.id === fire)!.up, true, 'it turns face up when that turn ends')
  g.a.do({ do: 'turnto', by: 1 })
  const later = attackLabels(g, g.b)
  assert.ok(later.some(l => /Heat/.test(l)), 'it is Fire again')
  assert.ok(later.some(l => /Steam/.test(l)), 'Water is still Water')
})

test('a Special Energy on the Defending Pokemon that is turned face down gives only one Colorless and loses its other effect', t => {
  const g = duel(t, CARDS, ['Sentry'], ['Basking'], { a: ['Fire Energy'], b: ['Spark Energy'] })
  attackWith(g, 'Hidden Power')
  assert.equal(g.card('Spark Energy', 1)?.up, false)
  const bob = attackLabels(g, g.b)
  assert.ok(bob.some(l => /Tap/.test(l)), 'it pays one Colorless')
  assert.ok(!bob.some(l => /Heat/.test(l)), 'it does not pay Fire')
  assert.ok(!bob.some(l => /Blaze/.test(l)), 'it does not pay two Fire')
  g.b.do({ do: 'turnto', by: 1 })
  assert.equal(g.card('Spark Energy', 1)?.up, true)
  g.a.do({ do: 'turnto', by: 1 })
  const later = attackLabels(g, g.b)
  assert.ok(later.some(l => /Heat/.test(l)) && later.some(l => /Blaze/.test(l)), 'it provides two Fire again')
})


test('Hidden Power does nothing when the Defending Pokemon has no Energy attached', t => {
  const g = duel(t, CARDS, ['Sentry'], ['Basking'], { a: ['Fire Energy'] })
  attackWith(g, 'Hidden Power')
  assert.ok(!g.q(g.a)?.cards && !g.q(g.b)?.cards, 'nobody is asked')
  assert.equal(g.data.turn.seat, 1, 'the attack still ends the turn')
})
