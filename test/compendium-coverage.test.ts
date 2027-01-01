import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { BacklogEntry, CompendiumBacklog, CompendiumManifest, ManifestDecision } from '../tools/compendiumManifest.ts'
import { checkCoverage, coverageReport, coverageSummary, isFilteredRun } from './compendium/_coverage.ts'
import type { Outcome, ReportInput, ScenarioModule } from './compendium/_coverage.ts'
import { guardContext } from './compendium/_runner.ts'
import type { Scenario, Variant } from './compendium/_types.ts'

const missingEntry: BacklogEntry = {
  reason: 'Not yet covered during rollout',
  nextStep: 'Write a scenario for this ruling and raise its required variants in review',
}

function decision(key: string, required: string[] = ['rule'], era = 'modern'): ManifestDecision {
  return {
    key,
    era,
    parent: key,
    url: `https://compendium.test/${key}`,
    source: null,
    date: null,
    categories: [],
    printings: [],
    summary: `summary for ${key}`,
    digest: `digest for ${key}`,
    required,
  }
}

function makeManifest(decisions: ManifestDecision[]): CompendiumManifest {
  const eras = [...new Set(decisions.map(entry => entry.era))]
  const sources = eras.map(era => ({
    era,
    name: era,
    url: `https://compendium.test/${era}`,
    pages: 1,
    decisions: decisions.filter(entry => entry.era === era).length,
  }))
  return {
    version: 1,
    snapshot: '2026-01-01',
    sources,
    totals: { pages: sources.length, decisions: decisions.length },
    decisions,
  }
}

function variantOf(name: string, expected = `${name} is demonstrated`): Variant {
  return { name, expected, run: () => {} }
}

function scenarioOf(key: string, ...variantNames: string[]): Scenario {
  return { key, variants: variantNames.map(name => variantOf(name)) }
}

function moduleOf(module: string, ...scenarios: Scenario[]): ScenarioModule {
  return { module, scenarios }
}

function backlogOf(budget: Record<string, number>, entries: Record<string, BacklogEntry> = {}): CompendiumBacklog {
  return { version: 1, budget, entries }
}

test('empty inventory is rejected', () => {
  const missing = checkCoverage({ manifest: undefined, backlog: backlogOf({}), scenarios: [] })
  assert.ok(missing.some(violation => violation.includes('empty inventory')))

  const empty = checkCoverage({ manifest: makeManifest([]), backlog: backlogOf({}), scenarios: [] })
  assert.ok(empty.some(violation => violation.includes('empty inventory')))
})

test('inconsistent manifest totals and sources are rejected', () => {
  const base = makeManifest([decision('modern/1')])
  const scenarios = [moduleOf('a.ts', scenarioOf('modern/1', 'rule'))]
  const backlog = backlogOf({ modern: 0 })

  const badDecisionTotal = { ...base, totals: { ...base.totals, decisions: 2 } }
  assert.ok(checkCoverage({ manifest: badDecisionTotal, backlog, scenarios }).some(violation => violation.includes('totals') && violation.includes('decisions')))

  const badPageTotal = { ...base, totals: { ...base.totals, pages: 9 } }
  assert.ok(checkCoverage({ manifest: badPageTotal, backlog, scenarios }).some(violation => violation.includes('totals') && violation.includes('pages')))

  const badSourceTotal = { ...base, sources: base.sources.map(source => ({ ...source, decisions: 4 })) }
  assert.ok(checkCoverage({ manifest: badSourceTotal, backlog, scenarios }).some(violation => violation.includes('sources') && violation.includes('decisions')))
})

test('a decision with no required variants is rejected', () => {
  const violations = checkCoverage({
    manifest: makeManifest([decision('modern/1', [])]),
    backlog: backlogOf({ modern: 0 }),
    scenarios: [],
  })
  assert.ok(violations.some(violation => violation.includes('decision "modern/1" has no required variants')))
})

test('duplicate registrations are rejected across and within modules', () => {
  const manifest = makeManifest([decision('modern/1')])

  const across = checkCoverage({
    manifest,
    backlog: backlogOf({ modern: 0 }),
    scenarios: [
      moduleOf('a.ts', scenarioOf('modern/1', 'rule')),
      moduleOf('b.ts', scenarioOf('modern/1', 'rule')),
    ],
  })
  assert.ok(across.some(violation => violation.startsWith('duplicate registration for "modern/1#rule"')))

  const within = checkCoverage({
    manifest,
    backlog: backlogOf({ modern: 0 }),
    scenarios: [moduleOf('a.ts', scenarioOf('modern/1', 'rule'), scenarioOf('modern/1', 'rule'))],
  })
  assert.ok(within.some(violation => violation.includes('duplicate scenario key "modern/1" in a.ts')))
  assert.ok(within.some(violation => violation.startsWith('duplicate registration for "modern/1#rule"')))
})

test('unknown decision keys and variants are rejected', () => {
  const manifest = makeManifest([decision('modern/1', ['rule'])])
  const violations = checkCoverage({
    manifest,
    backlog: backlogOf({ modern: 0 }),
    scenarios: [
      moduleOf('a.ts', scenarioOf('modern/1', 'rule', 'extra')),
      moduleOf('b.ts', scenarioOf('ghost/9', 'rule')),
    ],
  })
  assert.ok(violations.some(violation => violation.includes('unknown decision key "ghost/9"')))
  assert.ok(violations.some(violation => violation.includes('unknown variant "extra" for decision "modern/1"')))
})

test('a missing required variant must be in the backlog', () => {
  const violations = checkCoverage({
    manifest: makeManifest([decision('modern/1')]),
    backlog: backlogOf({ modern: 1 }),
    scenarios: [],
  })
  assert.deepEqual(violations, [
    'missing required variant "modern/1#rule" is neither registered nor in the backlog (add a scenario or a reviewed backlog entry)',
  ])
})

test('a missing backlog is rejected', () => {
  const violations = checkCoverage({
    manifest: makeManifest([decision('modern/1')]),
    backlog: undefined,
    scenarios: [],
  })
  assert.ok(violations.some(violation => violation.includes('compendium backlog is missing or invalid')))
})

test('stale backlog entries are rejected', () => {
  const manifest = makeManifest([decision('modern/1')])
  const scenarios = [moduleOf('a.ts', scenarioOf('modern/1', 'rule'))]

  const registered = checkCoverage({
    manifest,
    backlog: backlogOf({ modern: 0 }, { 'modern/1#rule': missingEntry }),
    scenarios,
  })
  assert.ok(registered.some(violation => violation.includes('stale backlog entry "modern/1#rule"') && violation.includes('already registered')))

  const unknownKey = checkCoverage({
    manifest,
    backlog: backlogOf({ modern: 0 }, { 'ghost/1#rule': missingEntry }),
    scenarios,
  })
  assert.ok(unknownKey.some(violation => violation.includes('stale backlog entry "ghost/1#rule"') && violation.includes('not in the manifest')))

  const notRequired = checkCoverage({
    manifest,
    backlog: backlogOf({ modern: 0 }, { 'modern/1#bogus': missingEntry }),
    scenarios,
  })
  assert.ok(notRequired.some(violation => violation.includes('stale backlog entry "modern/1#bogus"') && violation.includes('not required')))

  const malformed = checkCoverage({
    manifest,
    backlog: backlogOf({ modern: 0 }, { 'modern/1': missingEntry }),
    scenarios,
  })
  assert.ok(malformed.some(violation => violation.includes('malformed backlog entry "modern/1"')))
})

test('backlog entries need a non-empty reason and nextStep', () => {
  const violations = checkCoverage({
    manifest: makeManifest([decision('modern/1')]),
    backlog: backlogOf({ modern: 1 }, { 'modern/1#rule': { reason: '   ', nextStep: '' } }),
    scenarios: [],
  })
  assert.deepEqual(violations, [
    'backlog entry "modern/1#rule" is missing a reason',
    'backlog entry "modern/1#rule" is missing a nextStep',
  ])
})

test('backlog growth beyond budget and missing or invalid budgets are rejected', () => {
  const manifest = makeManifest([decision('modern/1', ['a', 'b'])])
  const entries = { 'modern/1#a': missingEntry, 'modern/1#b': missingEntry }

  const growth = checkCoverage({ manifest, backlog: backlogOf({ modern: 1 }, entries), scenarios: [] })
  assert.deepEqual(growth, [
    'unreviewed backlog growth in era "modern": 2 missing required variants exceed the reviewed budget of 1 (cover the gap or raise the budget in review)',
  ])

  const missingBudget = checkCoverage({ manifest, backlog: backlogOf({}, entries), scenarios: [] })
  assert.ok(missingBudget.some(violation => violation.includes('backlog budget for era "modern" is missing')))

  const negativeBudget = checkCoverage({ manifest, backlog: backlogOf({ modern: -1 }, entries), scenarios: [] })
  assert.ok(negativeBudget.some(violation => violation.includes('backlog budget for era "modern" is invalid')))
})

test('skip, todo, only and expectedFailure flags are rejected', () => {
  const flags = ['skip', 'todo', 'only', 'expectedFailure']
  for (const flag of flags) {
    const flaggedVariant = { ...variantOf('rule'), [flag]: true } as unknown as Variant
    const variantViolations = checkCoverage({
      manifest: makeManifest([decision('modern/1')]),
      backlog: backlogOf({ modern: 0 }),
      scenarios: [moduleOf('a.ts', { key: 'modern/1', variants: [flaggedVariant] })],
    })
    assert.ok(variantViolations.some(violation => violation.includes(`unsupported flag "${flag}"`)), `variant flag ${flag}`)

    const flaggedScenario = { key: 'modern/1', variants: [variantOf('rule')], [flag]: true } as unknown as Scenario
    const scenarioViolations = checkCoverage({
      manifest: makeManifest([decision('modern/1')]),
      backlog: backlogOf({ modern: 0 }),
      scenarios: [moduleOf('a.ts', flaggedScenario)],
    })
    assert.ok(scenarioViolations.some(violation => violation.includes(`unsupported flag "${flag}"`)), `scenario flag ${flag}`)
  }
})

test('scenario test contexts cannot skip, todo or only', () => {
  const calls: string[] = []
  const context = {
    skip() { calls.push('skip') },
    todo() { calls.push('todo') },
    only() { calls.push('only') },
    diagnostic(message: string) { calls.push(`diagnostic:${message}`); return true },
    test(name: string, optionsOrFn?: { skip?: boolean } | (() => void), fn?: () => void) {
      calls.push(`test:${name}`)
      if (typeof optionsOrFn === 'function') optionsOrFn()
      else if (fn) fn()
    },
    custom: 42,
  }
  const guarded = guardContext(context)
  assert.throws(() => guarded.skip(), /t\.skip\(\)/)
  assert.throws(() => guarded.todo(), /t\.todo\(\)/)
  assert.throws(() => guarded.only(), /t\.only\(\)/)
  assert.throws(() => guarded.test('sub', { skip: true }, () => {}), /passed "skip" to t\.test\(\)/)
  assert.equal(guarded.diagnostic('hello'), true)
  guarded.test('sub', () => {})
  assert.equal(guarded.custom, 42)
  assert.deepEqual(calls, ['diagnostic:hello', 'test:sub'])
})

test('malformed scenario registrations are rejected', () => {
  const manifest = makeManifest([decision('modern/1')])
  const scenarios = [
    {
      module: 'a.ts',
      scenarios: [
        { key: '', variants: [variantOf('rule')] },
        { key: 'modern/2', variants: [] },
        { key: 'modern/1', variants: [{ name: 'rule', expected: '', run: () => {} }] },
        { key: 'modern/3', variants: [{ name: 'rule', expected: 'works' }] },
      ],
    },
  ] as unknown as ScenarioModule[]
  const violations = checkCoverage({ manifest, backlog: backlogOf({ modern: 2 }, { 'modern/1#rule': missingEntry }), scenarios })
  assert.ok(violations.some(violation => violation.includes('empty decision key')))
  assert.ok(violations.some(violation => violation.includes('scenario "modern/2" in a.ts has no variants')))
  assert.ok(violations.some(violation => violation.includes('no expected outcome')))
  assert.ok(violations.some(violation => violation.includes('no run function')))
})

test('coverage report separates passing, partial, failure and untouched decisions', () => {
  const manifest = makeManifest([
    decision('modern/1', ['a', 'b']),
    decision('modern/2', ['a', 'b']),
    decision('modern/3', ['rule']),
    decision('modern/4', ['rule']),
    decision('ex/1', ['rule'], 'ex'),
  ])
  const backlog = backlogOf({ modern: 2, ex: 0 }, { 'modern/2#b': missingEntry, 'modern/4#rule': missingEntry })
  const scenarios = [
    moduleOf(
      'modern.ts',
      scenarioOf('modern/1', 'a', 'b'),
      scenarioOf('modern/2', 'a'),
      scenarioOf('modern/3', 'rule'),
    ),
    moduleOf('ex.ts', scenarioOf('ex/1', 'rule')),
  ]
  assert.deepEqual(checkCoverage({ manifest, backlog, scenarios }), [])

  const outcomes: Record<string, Outcome> = {
    'modern/1#a': 'passed',
    'modern/1#b': 'passed',
    'modern/2#a': 'passed',
    'modern/3#rule': 'failed',
    'ex/1#rule': 'passed',
  }
  const input: ReportInput = { manifest, backlog, scenarios, outcomes, filtered: false }
  const summary = coverageSummary(input)
  assert.equal(summary.filtered, false)
  assert.deepEqual(
    summary.eras.map(era => [era.era, era.total, era.passing, era.partial, era.failure, era.untouched, era.remaining]),
    [
      ['modern', 4, 1, 1, 1, 1, 3],
      ['ex', 1, 1, 0, 0, 0, 0],
    ],
  )
  assert.deepEqual(
    summary.eras[0].decisions.map(entry => [entry.key, entry.status]),
    [
      ['modern/1', 'passing'],
      ['modern/2', 'partial'],
      ['modern/3', 'failure'],
      ['modern/4', 'untouched'],
    ],
  )
  assert.deepEqual(summary.overall, { total: 5, passing: 2, partial: 1, failure: 1, untouched: 1, remaining: 3 })

  const report = coverageReport(input)
  const lines = report.split('\n')
  assert.ok(lines[0].includes('snapshot 2026-01-01'))
  assert.ok(report.includes('modern: 4 decisions, 1 fully passing, 1 partial, 1 failure(s), 1 untouched, 3 ruling(s) remain untested'))
  assert.ok(report.includes('ex: 1 decisions, 1 fully passing, 0 partial, 0 failure(s), 0 untouched, 0 ruling(s) remain untested'))
  assert.ok(report.includes('overall: 5 decisions, 2 fully passing, 1 partial, 1 failure(s), 1 untouched, 3 ruling(s) remain untested'))
  assert.deepEqual(
    lines.filter(line => line.startsWith('  gap ')),
    [
      '  gap partial modern/2 https://compendium.test/modern/2',
      '  gap failure modern/3 https://compendium.test/modern/3',
      '  gap untouched modern/4 https://compendium.test/modern/4',
    ],
  )
})

test('a decision is passing only when every required variant ran and passed', () => {
  const manifest = makeManifest([decision('modern/1', ['rule']), decision('modern/2', ['a', 'b'])])
  const backlog = backlogOf({ modern: 0 })
  const scenarios = [moduleOf('modern.ts', scenarioOf('modern/1', 'rule'), scenarioOf('modern/2', 'a', 'b'))]
  assert.deepEqual(checkCoverage({ manifest, backlog, scenarios }), [])

  const summary = coverageSummary({ manifest, backlog, scenarios, filtered: false, outcomes: { 'modern/2#a': 'passed' } })
  assert.deepEqual(
    summary.eras[0].decisions.map(entry => [entry.key, entry.status, entry.notRun]),
    [
      ['modern/1', 'untouched', ['rule']],
      ['modern/2', 'partial', ['b']],
    ],
  )
  assert.equal(summary.overall.passing, 0)
  assert.equal(summary.overall.remaining, 2)

  const explicitNotRun = coverageSummary({
    manifest,
    backlog,
    scenarios,
    filtered: false,
    outcomes: { 'modern/1#rule': 'not-run', 'modern/2#a': 'passed', 'modern/2#b': 'not-run' },
  })
  assert.equal(explicitNotRun.overall.passing, 0)
})

test('filtered runs suppress the overall coverage verdict', () => {
  assert.equal(isFilteredRun(['--test-name-pattern=modern/571/']), true)
  assert.equal(isFilteredRun(['--test-name-pattern', 'modern/571/']), true)
  assert.equal(isFilteredRun(['--test-only']), true)
  assert.equal(isFilteredRun([]), false)

  const manifest = makeManifest([decision('modern/1')])
  const backlog = backlogOf({ modern: 1 }, { 'modern/1#rule': missingEntry })
  const input: ReportInput = { manifest, backlog, scenarios: [], outcomes: {}, filtered: true }
  const summary = coverageSummary(input)
  assert.equal(summary.filtered, true)
  assert.deepEqual(summary.eras, [])
  assert.deepEqual(summary.overall, { total: 0, passing: 0, partial: 0, failure: 0, untouched: 0, remaining: 0 })
  assert.equal(coverageReport(input), 'compendium coverage: filtered run - no overall verdict')
})
