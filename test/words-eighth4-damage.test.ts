import assert from 'node:assert/strict'
import { test } from 'node:test'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Water', Text, ...more })
const SHELL = "Pokemon Power: Shell Armor. You may reduce all damage done by attacks to NAME by 10 (after applying Weakness and Resistance). (Any other effects of attacks still happen). This power can't be used if NAME is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Third: mon(), Foe: mon(), 'Bench Foe': mon(), 'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
  Splash: mon("[C] Wave: This attack does 20 damage to each of your opponent's Pokemon.", { Type: 'Fire' }),
  Shellback: mon(SHELL.replace(/NAME/g, 'Shellback')),
  Clamp: mon(SHELL.replace(/NAME/g, 'Clamp')),
  Bulwark: mon(`${SHELL.replace(/NAME/g, 'Bulwark')} As long as this Pokemon is on your Bench, prevent all damage done to this Pokemon by attacks.`),
  Warden: mon("Poke-Body: Ward. If Warden is damaged by an opponent's attack, you may discard up to 4 cards from your hand. If you do, any damage done to Warden is reduced by 10 for each card you discarded. | [C] Tap: 10 damage.", { Type: 'Grass' }),
  Picker: mon("[C] Pick: Choose 1 of your opponent's Pokemon. This attack does 40 damage to that Pokemon.", { Type: 'Fire' }),
  Charm: { Stage: 'Trainer', Text: 'Attach Charm to your Active Pokemon. Unless that Pokemon gets Knocked Out, return Charm to your hand at the end of your turn. If that Pokemon attacks and does damage to the Defending Pokemon, you may reduce that damage by any amount (rounded to the nearest 10).' },
  Swimmer: mon("Pokemon Power: Escape. If an attack does damage to Swimmer while it's your Active Pokemon, you may switch it with 1 of your Benched Pokemon, which prevents all other effects of that attack on Swimmer. This power can't be used if Swimmer is already Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage."),
  Leaf: mon("[C] Leaf: 30 damage. The Defending Pokemon is now Asleep. Put 1 damage counter on each of your opponent's Benched Pokemon.", { Type: 'Fire' }),
}
const answer = (g: ReturnType<typeof duel>, v = g.a, port: string, value?: number) => {
  const q = g.q(v)!, c = q.choices.find(c => c.port === port && (value === undefined || c.value === value))!
  assert.ok(c, `${port} ${value ?? ''} is offered`)
  v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
}
const attack = (g: ReturnType<typeof duel>, v = g.a, label = 'Tap') => {
  v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v)
  if (q?.choices?.some(c => c.port === 'attack')) { const c = q.choices.find(c => c.label.startsWith(label))!; v.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
}
const bobAttack = (g: ReturnType<typeof duel>, label = 'Smash') => { g.a.do({ do: 'turnto', by: 1 }); attack(g, g.b, label) }

test('every Pokemon with an early reduction is asked when one attack hits several, and each reduction counts only for its own', t => {
  const g = duel(t, CARDS, ['Plain', 'Shellback'], ['Splash', 'Foe'], { b: ['Fire Energy'] })
  bobAttack(g, 'Wave')
  let asked = 0
  for (let i = 0; i < 6 && g.q(g.a); i++) { asked++; answer(g, g.a, 'yes') }
  assert.equal(asked, 1, 'the one Shell Armor is asked')
  assert.equal(g.harm('Shellback', 0), 10, '20 less 10')
  assert.equal(g.harm('Plain', 0), 20, 'the other Pokemon takes all of it')

  const both = duel(t, CARDS, ['Plain', 'Shellback', 'Clamp'], ['Splash', 'Foe'], { b: ['Fire Energy'] })
  bobAttack(both, 'Wave')
  asked = 0
  for (let i = 0; i < 6 && both.q(both.a); i++) { asked++; answer(both, both.a, 'yes') }
  assert.equal(asked, 2, 'each of the two is asked')
  assert.equal(both.harm('Shellback', 0), 10); assert.equal(both.harm('Clamp', 0), 10)
  assert.equal(both.harm('Plain', 0), 20)

  const no = duel(t, CARDS, ['Plain', 'Shellback', 'Clamp'], ['Splash', 'Foe'], { b: ['Fire Energy'] })
  bobAttack(no, 'Wave')
  for (let i = 0; i < 6 && no.q(no.a); i++) answer(no, no.a, 'no')
  assert.equal(no.harm('Shellback', 0), 20, 'declining leaves all of it'); assert.equal(no.harm('Clamp', 0), 20)
})

test('a Poke-Body that discards cards reduces only its own damage when the attack also hits another Pokemon', t => {
  const g = duel(t, CARDS, ['Plain', 'Warden'], ['Splash', 'Foe'], { b: ['Fire Energy'] }, ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'])
  bobAttack(g, 'Wave')
  assert.ok(g.q(g.a), 'the owner of the Poke-Body is asked'); assert.ok(!g.q(g.b))
  answer(g, g.a, 'yes')
  const q = g.q(g.a)!; assert.equal(q.most, 4, 'up to 4 cards'); const ids = q.cards!.filter(c => c.ok).slice(0, 2).map(c => c.id)
  g.a.do({ do: 'answer', step: q.step, port: 'pick', ids })
  assert.equal(g.harm('Warden', 0), 0, '20 less 20 for two cards')
  assert.equal(g.harm('Plain', 0), 20, 'the reduction does not count for the other Pokemon')
  assert.equal(g.a.hand().length, 3, 'two cards were discarded')
})

test('a reduction on a Pokemon that takes no damage on the Bench does not reduce the next Pokemon hit', t => {
  const g = duel(t, CARDS, ['Next', 'Bulwark', 'Plain'], ['Splash', 'Foe'], { b: ['Fire Energy'] })
  bobAttack(g, 'Wave')
  for (let i = 0; i < 6 && g.q(g.a); i++) answer(g, g.a, 'yes')
  assert.equal(g.harm('Bulwark', 0), 0, 'the Bench prevents all of it')
  assert.equal(g.harm('Plain', 0), 20, 'a leftover reduction is not spent on Plain')
  assert.equal(g.harm('Next', 0), 20)
})

test('a Pokemon that may reduce the damage of an attack that chooses a Pokemon can be asked up to the damage done to the Defending Pokemon', t => {
  const g = duel(t, CARDS, ['Picker'], ['Foe', 'Bench Foe'], { b: ['Fire Energy'] }, ['Charm'])
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Charm')!.id], to: g.card('Picker')!.id })
  attack(g, g.a, 'Pick'); g.pick('Foe')
  const q = g.q(g.a)
  assert.ok(q, 'the attacker is asked whether to reduce'); assert.ok(!g.q(g.b))
  assert.deepEqual(q!.choices.map(c => c.label), ['0', '10', '20', '30', '40'], 'up to the 40 damage')
  answer(g, g.a, 'n', 2)
  assert.equal(g.harm('Foe', 1), 20, '40 less 20')
})

test('the same attached reduction is not asked when the chosen Pokemon is not the Defending Pokemon', t => {
  const g = duel(t, CARDS, ['Picker'], ['Foe', 'Bench Foe'], { b: ['Fire Energy'] }, ['Charm'])
  g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === 'Charm')!.id], to: g.card('Picker')!.id })
  attack(g, g.a, 'Pick'); g.pick('Bench Foe')
  assert.ok(!g.q(g.a), 'nothing to reduce on the Bench')
  assert.equal(g.harm('Bench Foe', 1), 40)
})

test('a Pokemon Power that switches out the damaged Active Pokemon protects it, not only the new Active', t => {
  const g = duel(t, CARDS, ['Swimmer', 'Next', 'Third'], ['Leaf', 'Foe'], { b: ['Fire Energy'] })
  bobAttack(g, 'Leaf')
  answer(g, g.a, 'yes'); g.pick('Next')
  assert.equal(g.slot('Swimmer', 0), 'bench'); assert.equal(g.slot('Next', 0), 'active')
  assert.equal(g.harm('Swimmer', 0), 30, 'the damage stays, and no counter comes after the switch')
  assert.equal(g.harm('Third', 0), 10, 'the other Benched Pokemon still gets its counter')
  assert.equal(g.card('Next', 0)!.turn ?? 0, 0, 'the new Active gets no Special Condition')
  assert.equal(g.card('Swimmer', 0)!.turn ?? 0, 0, 'nor does the card that fled')
})

test('declining the switch leaves the Leaf effects on the Active Pokemon as usual', t => {
  const g = duel(t, CARDS, ['Swimmer', 'Next', 'Third'], ['Leaf', 'Foe'], { b: ['Fire Energy'] })
  bobAttack(g, 'Leaf')
  answer(g, g.a, 'no')
  assert.equal(g.slot('Swimmer', 0), 'active')
  assert.equal(g.harm('Swimmer', 0), 30)
  assert.equal(g.harm('Next', 0), 10); assert.equal(g.harm('Third', 0), 10)
})
