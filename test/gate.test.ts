import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Gate, type Place, type Way } from '../server/rules/gate.ts'
import { Trace } from '../server/rules/rulebook.ts'

interface Door { key: boolean; log: string[] }
const places: Place<Door>[] = [{ id: 'out', kind: 'ask', title: 'Outside', text: () => '', choices: () => [{ port: 'open', label: 'Open' }] }, { id: 'hall', kind: 'pass', title: 'Hall' }, { id: 'in', kind: 'end', title: 'Inside' }]
const key = { name: 'they have the key', why: (s: Door) => (s.key ? null : 'It is locked') }
const ways: Way<Door>[] = [{ from: 'out', port: 'open', to: 'hall', when: [key], then: [{ name: 'creak', run: s => { s.log.push('creak') } }] }, { from: 'hall', port: 'on', to: 'in' }]
const about = () => 'Ana'

test('a closed way says why and changes nothing, an open one moves and then has its effects', () => {
  const gate = new Gate('Door', 'out', places, ways), at = gate.begin(), s: Door = { key: false, log: [] }, trace = new Trace()
  assert.equal(gate.settle(at, s, trace, about), false, 'a question waits'); assert.deepEqual(gate.take(at, 'open', s, trace, about), ['It is locked']); assert.deepEqual([at, s.log], [{ at: 'out', step: 0 }, []])
  s.key = true; assert.equal(gate.take(at, 'open', s, trace, about), null); assert.deepEqual([at, s.log], [{ at: 'hall', step: 1 }, ['creak']])
  assert.equal(gate.settle(at, s, trace, about), true); assert.deepEqual(at, { at: 'in', step: 2 }); assert.deepEqual(trace.take()[1].events.map(e => [e.rule, e.result]), [['to "hall" if they have the key', true], ['creak', 'next']])
  assert.throws(() => gate.take(gate.begin(), 'climb', s, trace, about), /no way leads/)
})
test('two ways open at once are a mistake in the map', () => {
  const gate = new Gate('Door', 'out', places, [...ways, { from: 'out', port: 'open', to: 'in' }]); assert.throws(() => gate.take(gate.begin(), 'open', { key: true, log: [] }, new Trace(), about), /2 ways are open/)
})
test('a map that leads nowhere is refused', () => {
  const bad = (p: Place<Door>[], w: Way<Door>[], why: RegExp, entry = 'out') => assert.throws(() => new Gate('Door', entry, p, w), why)
  bad(places, ways.slice(0, 1), /"hall" has no way out/); bad(places, ways, /there is no "x"/, 'x'); bad([...places, { id: 'attic', kind: 'end', title: '' }], ways, /nothing leads to "attic"/)
  bad(places, [...ways, { from: 'in', port: 'on', to: 'out' }], /is an end/); bad(places, [ways[0], { from: 'hall', port: 'on', to: 'out' }], /no end can be reached/); bad(places, [ways[0], { ...ways[1], port: 'go' }], /need the port "on"/)
})
