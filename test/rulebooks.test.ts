import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { readOurs } from '../server/ours.ts'
import { catalog } from '../server/rules/catalog.ts'
import { after, before, type Contract, HIGH, LOW, MEDIUM, readable, type Rule, Rulebook, Trace } from '../server/rules/rulebook.ts'
import { type BetweenTurns, type IntoPlay, tableBooks } from '../server/rules/table.ts'

interface Loan { late?: boolean; staff?: boolean; allowed?: boolean; seen: string[] }
const contract: Contract = { name: 'Can borrow', asks: '', decides: '', stops: '' }
const rule = (name: string, priority: number, more: Partial<Rule<Loan>> = {}): Rule<Loan> => ({ name, priority, execute: s => { s.seen.push(name); return 'next' }, ...more })
const ask = (rules: Rule<Loan>[], s: Partial<Loan> = {}, trace = new Trace()) => { const subject: Loan = { seen: [], ...s }; new Rulebook(contract, rules).run(subject, trace, () => 'Ana'); return { ...subject, runs: trace.take() } }

test('rules run by priority, and in the order they came when it is the same', () => {
  const late = rule('late', MEDIUM); assert.deepEqual(ask([rule('low', LOW), late, rule('same', MEDIUM), rule('after', after(late)), rule('before', before(late)), rule('high', HIGH)]).seen, ['high', 'before', 'late', 'same', 'after', 'low'])
})
test('a rule can stop the ones after it, and one that does not apply does nothing', () => {
  const late = rule('late', MEDIUM, { check: s => !!s.late, execute: s => { s.allowed = false; return 'stop' } }), staff = rule('staff', before(late), { check: s => !!s.staff, execute: s => { s.allowed = true; return 'stop' } }), other = rule('other', LOW, { execute: s => { s.allowed = true; return 'next' } })
  assert.deepEqual([{}, { late: true }, { late: true, staff: true }].map(s => ask([other, late, staff], s).allowed), [true, false, true])
})
test('every rule needs a name of its own', () => {
  assert.throws(() => new Rulebook(contract, [rule('a', LOW), rule('a', HIGH)]), /name of its own/); assert.throws(() => new Rulebook(contract, [rule(' ', LOW)]), /name of its own/)
})
test('the trace says what was tried, in plain data and for people', () => {
  const { runs } = ask([rule('Staff can', HIGH, { check: s => !!s.staff }), rule('Late cannot', MEDIUM, { check: s => !!s.late, execute: () => 'stop' }), rule('Never', LOW)], { late: true })
  assert.deepEqual(runs, [{ id: 1, book: 'Can borrow', about: 'Ana', stopped: 'Late cannot', events: [{ rule: 'Staff can', phase: 'check', result: false }, { rule: 'Late cannot', phase: 'check', result: true }, { rule: 'Late cannot', phase: 'execute', result: 'stop' }] }])
  assert.deepEqual(JSON.parse(JSON.stringify(runs)), runs); assert.deepEqual(readable(runs), ['Can borrow (Ana)', '  Staff can: does not apply', '  Late cannot: done, and no more rules'])
})
test('a rule that asks another rulebook shows up inside, and errors go on', () => {
  const trace = new Trace(), inner = new Rulebook(contract, [rule('inner', LOW, { execute: () => { throw new Error('broken') } })])
  assert.throws(() => ask([rule('outer', LOW, { execute: s => { inner.run(s, trace, () => { throw new Error('no text') }); return 'next' } })], {}, trace), /broken/)
  const runs = trace.take(); assert.deepEqual(runs.map(r => [r.id, r.parent, r.about, r.error]), [[1, undefined, 'Ana', 'broken'], [2, 1, '?', 'broken']]); assert.deepEqual(readable(runs).at(-1), '    inner: failed: broken')
  ask([rule('later', LOW)], {}, trace); assert.equal(ask([], {}, trace).runs[0].parent, undefined, 'nothing is left open')
})
test('the trace does not grow without end', () => {
  const trace = new Trace(), book = new Rulebook(contract, [rule('a', LOW)]); for (let i = 0; i < 700; i++) book.run({ seen: [] }, trace, () => `${i}`)
  const runs = trace.take(); assert.equal(runs.length, 500); assert.equal(runs.at(-1)!.about, '699'); assert.deepEqual(trace.take(), [])
})

const ours = readOurs('plugins'), zones = [{ key: 'Command', label: 'Command', shared: false }], pokemon = tableBooks({ ours: ours.get('pokemon')!, zones: [] }), magic = tableBooks({ ours: ours.get('magic')!, zones })
test('Poison and Burn are added to the Active Pokémon that can take them', () => {
  const add = (more: object, card: object = {}) => { const s = { slot: 'active', out: false, add: [], ...more, card: { up: true, on: null, counters: { blue: 1, red: 1 }, ...card } } as unknown as BetweenTurns; pokemon.between.run(s, new Trace(), () => ''); return s.add.map(a => [a.by, a.amount]) }
  assert.deepEqual(add({}), [['blue', 10], ['red', 20]]); assert.deepEqual(add({}, { counters: { red: 1 } }), [['red', 20]])
  for (const [more, card] of [[{ slot: 'bench' }], [{ out: true }], [{}, { up: false }], [{}, { on: 'x' }]]) assert.deepEqual(add(more!, card), [])
})
test('the commander tax counts only cards from the command zone that were not free', () => {
  const tax = (from: string, free = false) => { const s: IntoPlay = { card: {} as IntoPlay['card'], from, free, tax: 0 }; magic.intoPlay.run(s, new Trace(), () => ''); return s.tax }
  assert.deepEqual([tax('Command'), tax('Command', true), tax('hand')], [2, 0, 0])
})
test('without a plugin of ours nothing happens by itself', () => { const b = tableBooks({ ours: null, zones }); assert.deepEqual([b.between.rules, b.intoPlay.rules], [[], []]) })
test('docs/rulebooks.md is up to date', () => assert.equal(readFileSync('docs/rulebooks.md', 'utf8'), catalog(ours), 'Run node tools/rulebooks.ts'))
test('the server knows no game by itself: words and cards of one belong to its plugin', () => {
  for (const f of readdirSync('server', { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts'))) {
    // Only which plugins a new server begins with is written down there.
    const text = readFileSync(`server/${f}`, 'utf8').replace(/'http[^']*updatelist\.txt'/g, ''); assert.deepEqual(text.match(/pok[eé]mon|magic\b|knocked out|supporter|commander/gi) ?? [], [], f)
  }
  const codeText = readFileSync('server/rules/code.ts', 'utf8')
  assert.deepEqual(codeText.match(/\b(?:benchMax|discardStadium|tradePrize|swapPrize|shufflePrizes|addPrizes|topToPrizes|prizesToHand|prizesToDeck|stadium)\b/g) ?? [], [], 'server/rules/code.ts must stay free of game-specific adapter helpers')
})
