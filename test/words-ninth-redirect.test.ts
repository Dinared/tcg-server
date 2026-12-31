import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { match as duel } from './duel.ts'

const GUARD = 'Pokemon Power: Bench Guard. As long as this Pokemon is Benched, whenever 1 of your Benched Pokemon is damaged, you may do 10 of that damage to this Pokemon instead. (If more than 1 of your Benched Pokemon is damaged at the same time, you may use this power once for each of them.)'
const mon = (Text = '[C] Tap: 10 damage.') => ({ Stage: 'Basic', HP: '120', Type: 'Fighting', Text })
const CARDS: Record<string, Record<string, string>> = {
  Guardian: mon(GUARD), Front: mon(), Sitter: mon(),
  Sniper: mon('[C] Snipe: This attack does 30 damage to 1 of your opponent\'s Benched Pokemon. (Don\'t apply Weakness and Resistance for Benched Pokemon.)'),
  'Fire Energy': { Stage: 'Energy' },
}
const match = (t: TestContext, anns: string[]) => duel(t, CARDS, anns, ['Sniper'], { b: ['Fire Energy'] })
const attack = (g: ReturnType<typeof match>) => {
  g.a.do({ do: 'turnto', by: 1 }); g.b.do({ do: 'allow' }); g.b.do({ do: 'attack' })
  const q = g.q(g.b)!, c = q.choices.find(c => c.port === 'attack')!
  g.b.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
const snipe = (g: ReturnType<typeof match>, target: string) => {
  attack(g)
  const q = g.q(g.b); if (!q?.cards) return
  const c = q.cards.find(c => c.ok && c.front.name === target)!
  assert.ok(c, `${target} can be chosen`); g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [c.id] })
}
const answer = (g: ReturnType<typeof match>, yes: boolean) => {
  const q = g.q(g.a); assert.ok(q?.choices.some(c => c.port === (yes ? 'yes' : 'no')), 'the owner of the Benched Pokemon is asked')
  g.a.do({ do: 'answer', step: q!.step, port: yes ? 'yes' : 'no' })
}

test('a Benched Pokemon may move 10 of the attack damage to itself', t => {
  const g = match(t, ['Front', 'Guardian', 'Sitter']); snipe(g, 'Sitter'); answer(g, true)
  assert.equal(g.harm('Sitter', 0), 20, 'the damaged Benched Pokemon takes 10 less'); assert.equal(g.harm('Guardian', 0), 10, 'the Guardian takes 10')
  const h = match(t, ['Front', 'Guardian', 'Sitter']); snipe(h, 'Sitter'); answer(h, false)
  assert.equal(h.harm('Sitter', 0), 30); assert.equal(h.harm('Guardian', 0), 0)
})

test('it works only while the Guardian is Benched and only for another Benched Pokemon', t => {
  const g = match(t, ['Guardian', 'Front', 'Sitter']); snipe(g, 'Sitter')
  assert.ok(!g.q(g.a), 'nothing is asked while the Guardian is Active')
  assert.equal(g.harm('Sitter', 0), 30); assert.equal(g.harm('Guardian', 0), 0)
  const h = match(t, ['Front', 'Guardian']); snipe(h, 'Guardian')
  assert.ok(!h.q(h.a), 'a Guardian cannot redirect its own damage')
  assert.equal(h.harm('Guardian', 0), 30)
})
