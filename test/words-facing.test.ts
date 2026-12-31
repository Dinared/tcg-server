import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { ACTIVE, BENCH, NO_AUTO, table } from './course.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Type = 'Fire', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type, Text: '[C] Tap: 50 damage.', ...more })
const FACE = 'Choose which way this card faces before you play it. '
const CARDS: Record<string, Record<string, string>> = {
  Ann: mon(), Bob: mon('Metal'), A1: mon(), A2: mon(), A3: mon(), A4: mon(), B1: mon(), B2: mon(), B3: mon(), B4: mon(),
  Halves: { Stage: 'Trainer - Stadium', Text: `${FACE}Any damage done by attacks from this player's [G], [R], or [W] Pokemon is reduced by 20 (before applying Weakness and Resistance). | ${FACE}This player can't have more than 3 Benched Pokemon. (When this card comes into play, this player discards Benched Pokemon until he or she has 3 Pokemon on the Bench.)` },
  Slope: { Stage: 'Trainer - Stadium', Text: `${FACE}The attacks of this player's [R] Pokemon do 10 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance). | ${FACE}Any damage done to this player's [M] Pokemon by an opponent's attack is reduced by 20 (after applying Weakness and Resistance).` },
  Calm: { Stage: 'Trainer - Stadium', Text: `${FACE}This player's Pokemon can't be Asleep or Paralyzed. (If those Pokemon are already Asleep or Paralyzed, remove those Special Conditions.) | ${FACE}This player's Pokemon can't be Confused or Poisoned. (If those Pokemon are already Confused or Poisoned, remove those Special Conditions.)` },
  Doze: mon('Fire', { Text: "[C] Lull: 10 damage. Your opponent's Active Pokemon is now Asleep and Poisoned." }), 'Fire Energy': { Stage: 'Energy' },
}

function match(t: TestContext, anns: string[], bobs: string[], hand: string[]) {
  const g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, NO_AUTO, CARDS), { room, all: [a, b], load, put } = g, { data } = room.game
  const lay = (v: Viewer, names: string[], extra: string[]) => {
    load(v, Object.fromEntries([...names, ...extra].map(n => [n, 1]))); v.do({ do: 'draw', n: names.length + extra.length })
    names.forEach((c, i) => put(v, c, i ? BENCH[0] + (i - 1) * 0.35 : ACTIVE[0], i ? BENCH[1] : ACTIVE[1], true))
  }
  lay(a, anns, hand); lay(b, bobs, []); data.turn.n = 3; data.turn.seat = 0; g.lines(a); g.lines(b)
  const q = (v: Viewer) => g.last(v)?.question ?? null
  const play = (n: string) => { const c = a.hand().find(c => c.front.name === n)!; a.do({ do: 'pile', ids: [c.id], zone: '*Stadium', at: 'top' }) }
  const face = (value: number) => { const now = q(a); assert.ok(now, 'the player is asked'); a.do({ do: 'answer', step: now!.step, port: 'side', value }) }
  const benched = (seat: number) => data.table.filter(c => c.holder === seat).length - 1
  return { ...g, a, b, data, q, play, face, benched }
}

test('both halves of a Stadium that faces one way are read and numbered', () => {
  const lines = readPokemon({ name: 'Halves', text: CARDS.Halves.Text })
  assert.deepEqual(lines.map(l => l.kind === 'always' && [l.half, l.effect.rule]), [[1, 'deals less'], [2, 'bench limit']])
  // With one half that is not understood, the other one keeps its number.
  const [first, second] = readPokemon({ name: 'Halves', text: `${FACE}Something strange happens. | ${CARDS.Halves.Text.split(' | ')[1]}` })
  assert.equal(first.kind, 'manual'); assert.equal(second.kind === 'always' && second.half, 2)
})

test('its player says how a Stadium lies, and the limit reaches whoever sits on that side', t => {
  const m = match(t, ['Ann', 'A1', 'A2', 'A3', 'A4'], ['Bob', 'B1', 'B2', 'B3', 'B4'], ['Halves'])
  m.play('Halves'); assert.equal(m.q(m.b), null); assert.equal(m.benched(0), 4); assert.equal(m.benched(1), 4)
  m.face(0); assert.equal(m.q(m.a), null)
  const q = m.q(m.b)!; assert.ok(q, 'the opponent has to discard')
  m.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards![0].id] })
  assert.equal(m.benched(1), 3); assert.equal(m.benched(0), 4)
})

test('turned the other way, the same limit is for the player themselves', t => {
  const m = match(t, ['Ann', 'A1', 'A2', 'A3', 'A4'], ['Bob', 'B1', 'B2', 'B3', 'B4'], ['Halves'])
  m.play('Halves'); m.face(1)
  const q = m.q(m.a)!; assert.ok(q); m.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards![0].id] })
  assert.equal(m.benched(0), 3); assert.equal(m.benched(1), 4)
})

test('how it lies is saved as plain data, and forgotten when the Stadium leaves', t => {
  const m = match(t, ['Ann'], ['Bob'], ['Halves'])
  const kept = () => JSON.parse(JSON.stringify(m.data)).saved?.facing
  m.play('Halves'); assert.equal(kept(), undefined); m.face(1)
  assert.deepEqual(Object.values(kept()), [[1, 0]])
  const old = m.data.shared['*Stadium']![0]; m.a.do({ do: 'pile', ids: [old.id], zone: m.room.game.rules.discard!, at: 'top' }); assert.equal(kept(), undefined); assert.equal(m.q(m.a), null)
})

test('each half changes only the damage of the side it faces', t => {
  // Ann attacks with Fire for 50, and Bob has Metal that takes 20 less.
  for (const [value, done] of [[0, 40], [1, 50]] as const) {
    const g = duel(t, CARDS, ['Ann'], ['Bob'], { a: ['Fire Energy'] }, ['Slope'])
    g.lay('Slope'); assert.equal(g.q()?.choices.length, 2); g.answer(g.a, value); g.hit()
    assert.equal(g.harm('Bob'), done, `facing ${value}`)
  }
  for (const [value, done] of [[0, 30], [1, 50]] as const) {
    const g = duel(t, CARDS, ['Ann'], ['Bob'], { a: ['Fire Energy'] }, ['Halves'])
    g.lay('Halves'); g.answer(g.a, value); g.hit(); assert.equal(g.harm('Bob'), done, `facing ${value}`)
  }
})

test('each half keeps only its two conditions from the side it faces', t => {
  for (const [value, asleep, poisoned] of [[0, true, false], [1, false, true]] as const) {
    const g = duel(t, CARDS, ['Doze'], ['Bob'], { a: ['Fire Energy'] }, ['Calm'])
    g.lay('Calm'); g.room.game.coin = () => false; g.answer(g.a, value); g.hit(); const bob = g.card('Bob', 1)
    assert.deepEqual([!!bob.turn, !!bob.counters.blue], [asleep, poisoned], `facing ${value}`)
  }
})
