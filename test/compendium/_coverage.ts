import type { BacklogEntry, CompendiumBacklog, CompendiumManifest, ManifestDecision } from '../../tools/compendiumManifest.ts'
import type { Scenario, Variant } from './_types.ts'

/** One scenario module discovered at runtime from test/compendium/*.ts. */
export interface ScenarioModule {
  /** File name, used in diagnostics and duplicate reports. */
  module: string
  scenarios: Scenario[]
}

/** A scenario variant that is legal to register and run. */
export interface Registration {
  module: string
  key: string
  variant: string
  expected: string
  run: Variant['run']
}

/** A key/variant pair encountered in a scenario module, even if malformed. */
export interface ScenarioEntry {
  module: string
  key: string
  variant: string
  expected: string | null
  run: Variant['run'] | null
}

export interface ScenarioInspection {
  entries: ScenarioEntry[]
  registrations: Registration[]
  /** Every "<key>#<variant>" named by a scenario, whether or not it is runnable. */
  pairs: Set<string>
  violations: string[]
}

export interface CoverageInput {
  manifest: CompendiumManifest | null | undefined
  backlog: CompendiumBacklog | null | undefined
  scenarios: ScenarioModule[]
  /** Errors raised while importing scenario modules. */
  discoveryErrors?: string[]
}

export type Outcome = 'passed' | 'failed' | 'not-run'
export type OutcomeMap = ReadonlyMap<string, Outcome> | Record<string, Outcome>

export interface ReportInput {
  manifest: CompendiumManifest
  backlog?: CompendiumBacklog | null
  scenarios: ScenarioModule[]
  outcomes: OutcomeMap
  /** True for --test-name-pattern / --test-only runs, which carry no overall verdict. */
  filtered?: boolean
}

export type DecisionStatus = 'passing' | 'partial' | 'failure' | 'untouched'

export interface DecisionReport {
  key: string
  era: string
  url: string
  status: DecisionStatus
  required: string[]
  passed: string[]
  failed: string[]
  /** Required variants that are registered but produced no passed/failed outcome. */
  notRun: string[]
  /** Required variants with no scenario registration at all (must be in the backlog). */
  unregistered: string[]
}

export interface EraReport {
  era: string
  total: number
  passing: number
  partial: number
  failure: number
  untouched: number
  /** Decisions that are not fully passing. */
  remaining: number
  decisions: DecisionReport[]
}

export interface CoverageSummary {
  filtered: boolean
  eras: EraReport[]
  overall: {
    total: number
    passing: number
    partial: number
    failure: number
    untouched: number
    remaining: number
  }
}

const FORBIDDEN_FLAGS = ['skip', 'todo', 'only', 'expectedFailure', 'expected_failure'] as const

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function formatModules(modules: string[]): string {
  const counts = new Map<string, number>()
  for (const name of modules) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts.entries()].map(([name, count]) => (count > 1 ? `${name} (x${count})` : name)).join(', ')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

/**
 * Validates scenario module shapes, flags and duplicate declarations within a module.
 * Returns every named key/variant pair, runnable registrations and all violations.
 */
export function inspectScenarios(modules: ScenarioModule[] | null | undefined): ScenarioInspection {
  const entries: ScenarioEntry[] = []
  const registrations: Registration[] = []
  const violations: string[] = []
  const pairs = new Set<string>()

  if (!Array.isArray(modules)) {
    return { entries, registrations, pairs, violations: ['scenario modules must be an array'] }
  }

  modules.forEach((module, moduleIndex) => {
    const moduleName = isRecord(module) && nonEmptyString(module.module) ? module.module : `module#${moduleIndex}`
    if (!isRecord(module)) {
      violations.push(`scenario module ${moduleName} is not an object with module and scenarios`)
      return
    }
    if (!Array.isArray(module.scenarios)) {
      violations.push(`${moduleName}: scenarios must be an array`)
      return
    }

    const seenKeys = new Set<string>()
    for (const scenario of module.scenarios) {
      if (!isRecord(scenario)) {
        violations.push(`${moduleName}: scenario entry is not an object`)
        continue
      }
      for (const flag of FORBIDDEN_FLAGS) {
        if (Object.hasOwn(scenario, flag)) {
          violations.push(`${moduleName}: scenario${nonEmptyString(scenario.key) ? ` "${scenario.key}"` : ''} carries unsupported flag "${flag}" (skip/todo/only/expectedFailure cannot count as coverage)`)
        }
      }
      const key = scenario.key
      if (!nonEmptyString(key)) {
        violations.push(`${moduleName}: scenario has an empty decision key`)
        continue
      }
      if (seenKeys.has(key)) {
        violations.push(`duplicate scenario key "${key}" in ${moduleName}`)
      } else {
        seenKeys.add(key)
      }
      if (!Array.isArray(scenario.variants) || scenario.variants.length === 0) {
        violations.push(`scenario "${key}" in ${moduleName} has no variants`)
        continue
      }
      for (const variant of scenario.variants) {
        if (!isRecord(variant)) {
          violations.push(`scenario "${key}" in ${moduleName} has a variant that is not an object`)
          continue
        }
        const name = variant.name
        const variantLabel = nonEmptyString(name) ? `"${key}" variant "${name}"` : `scenario "${key}"`
        for (const flag of FORBIDDEN_FLAGS) {
          if (Object.hasOwn(variant, flag)) {
            violations.push(`${moduleName}: ${variantLabel} carries unsupported flag "${flag}" (skip/todo/only/expectedFailure cannot count as coverage)`)
          }
        }
        if (!nonEmptyString(name)) {
          violations.push(`scenario "${key}" in ${moduleName} has a variant with an empty name`)
          continue
        }
        const pair = `${key}#${name}`
        pairs.add(pair)
        const expected = nonEmptyString(variant.expected) ? variant.expected : null
        if (expected === null) {
          violations.push(`variant "${pair}" in ${moduleName} has no expected outcome`)
        }
        const run = typeof variant.run === 'function' ? (variant.run as Variant['run']) : null
        if (run === null) {
          violations.push(`variant "${pair}" in ${moduleName} has no run function`)
        }
        entries.push({ module: moduleName, key, variant: name, expected, run })
        if (expected !== null && run !== null) {
          registrations.push({ module: moduleName, key, variant: name, expected, run })
        }
      }
    }
  })

  const occurrences = new Map<string, string[]>()
  for (const entry of entries) {
    const pair = `${entry.key}#${entry.variant}`
    const list = occurrences.get(pair) ?? []
    list.push(entry.module)
    occurrences.set(pair, list)
  }
  for (const [pair, moduleNames] of occurrences) {
    if (moduleNames.length > 1) {
      violations.push(`duplicate registration for "${pair}" in ${formatModules(moduleNames)}`)
    }
  }

  return { entries, registrations, pairs, violations }
}

interface ManifestInfo {
  decisions: ManifestDecision[]
  byKey: Map<string, ManifestDecision>
  violations: string[]
}

function inspectManifest(manifest: CompendiumManifest | null | undefined): ManifestInfo {
  const violations: string[] = []
  const decisions: ManifestDecision[] = []
  const byKey = new Map<string, ManifestDecision>()

  if (!isRecord(manifest)) {
    violations.push('empty inventory: compendium manifest is missing or unreadable (run "node tools/compendium.ts refresh")')
    return { decisions, byKey, violations }
  }
  const rawDecisions = Array.isArray(manifest.decisions) ? manifest.decisions : null
  if (rawDecisions === null || rawDecisions.length === 0) {
    violations.push('empty inventory: compendium manifest contains no decisions')
    return { decisions, byKey, violations }
  }

  const totals = isRecord(manifest.totals) ? manifest.totals : null
  if (totals === null) {
    violations.push('manifest totals are missing')
  } else {
    if (typeof totals.decisions !== 'number') {
      violations.push('manifest totals is missing a numeric decisions count')
    } else if (totals.decisions !== rawDecisions.length) {
      violations.push(`manifest totals are inconsistent: totals.decisions is ${totals.decisions} but the manifest lists ${rawDecisions.length} decisions`)
    }
    if (typeof totals.pages !== 'number') {
      violations.push('manifest totals is missing a numeric pages count')
    }
  }

  const sources = Array.isArray(manifest.sources) ? manifest.sources : null
  if (sources === null) {
    violations.push('manifest sources are missing')
  } else {
    let sourceDecisions = 0
    let sourcePages = 0
    const eraFromSources = new Map<string, number>()
    for (const source of sources) {
      if (!isRecord(source)) {
        violations.push('manifest sources contains an entry that is not an object')
        continue
      }
      const count = typeof source.decisions === 'number' ? source.decisions : 0
      const pages = typeof source.pages === 'number' ? source.pages : 0
      sourceDecisions += count
      sourcePages += pages
      if (typeof source.era === 'string') {
        eraFromSources.set(source.era, (eraFromSources.get(source.era) ?? 0) + count)
      }
    }
    if (sourceDecisions !== rawDecisions.length) {
      violations.push(`manifest sources are inconsistent: sources list ${sourceDecisions} decisions but the manifest lists ${rawDecisions.length}`)
    }
    if (totals !== null && typeof totals.pages === 'number' && sourcePages !== totals.pages) {
      violations.push(`manifest totals are inconsistent: totals.pages is ${totals.pages} but sources total ${sourcePages} pages`)
    }
    const eraFromDecisions = new Map<string, number>()
    for (const decision of rawDecisions) {
      if (isRecord(decision) && typeof decision.era === 'string') {
        eraFromDecisions.set(decision.era, (eraFromDecisions.get(decision.era) ?? 0) + 1)
      }
    }
    for (const era of new Set([...eraFromDecisions.keys(), ...eraFromSources.keys()])) {
      const declared = eraFromSources.get(era) ?? 0
      const actual = eraFromDecisions.get(era) ?? 0
      if (declared !== actual) {
        violations.push(`manifest sources are inconsistent for era "${era}": sources list ${declared} decisions but the manifest lists ${actual}`)
      }
    }
  }

  rawDecisions.forEach((decision, index) => {
    if (!isRecord(decision)) {
      violations.push(`manifest decision at index ${index} is not an object`)
      return
    }
    if (!nonEmptyString(decision.key)) {
      violations.push(`manifest decision at index ${index} has an empty key`)
      return
    }
    const key = decision.key
    if (byKey.has(key)) {
      violations.push(`manifest contains duplicate decision key "${key}"`)
      return
    }
    const entry = decision as unknown as ManifestDecision
    byKey.set(key, entry)
    decisions.push(entry)

    if (typeof entry.era !== 'string' || !entry.era.trim()) {
      violations.push(`decision "${key}" has no era`)
    }
    if (!Array.isArray(entry.required) || entry.required.length === 0) {
      violations.push(`decision "${key}" has no required variants`)
    } else {
      const seen = new Set<string>()
      for (const variant of entry.required as unknown[]) {
        if (!nonEmptyString(variant)) {
          violations.push(`decision "${key}" has an empty required variant name`)
          continue
        }
        if (seen.has(variant)) {
          violations.push(`decision "${key}" lists required variant "${variant}" more than once`)
        }
        seen.add(variant)
      }
    }
  })

  return { decisions, byKey, violations }
}

function requiredVariants(decision: ManifestDecision): string[] {
  return Array.isArray(decision.required) ? decision.required.filter(variant => nonEmptyString(variant)) : []
}

function isValidBudget(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/**
 * Pure coverage checks run before any scenario executes.
 * Returns human-readable violation messages; an empty list means the rollout is covered or
 * every missing required variant is accounted for inside the reviewed backlog budget.
 */
export function checkCoverage(input: CoverageInput): string[] {
  const violations: string[] = [...(input.discoveryErrors ?? [])]

  const inspection = inspectScenarios(input.scenarios)
  violations.push(...inspection.violations)

  const manifestInfo = inspectManifest(input.manifest)
  violations.push(...manifestInfo.violations)
  if (manifestInfo.decisions.length === 0) {
    return violations
  }
  const { decisions, byKey } = manifestInfo

  // Registered keys and variants must come from the reviewed inventory.
  const namedPairs = new Map<string, { key: string; variant: string; modules: string[] }>()
  for (const entry of inspection.entries) {
    const pair = `${entry.key}#${entry.variant}`
    const existing = namedPairs.get(pair)
    if (existing) existing.modules.push(entry.module)
    else namedPairs.set(pair, { key: entry.key, variant: entry.variant, modules: [entry.module] })
  }
  for (const [pair, named] of namedPairs) {
    const decision = byKey.get(named.key)
    if (!decision) {
      violations.push(`unknown decision key "${named.key}" registered as "${pair}" in ${named.modules.join(', ')} (not in the reviewed manifest)`)
      continue
    }
    const required = requiredVariants(decision)
    if (!required.includes(named.variant)) {
      violations.push(`unknown variant "${named.variant}" for decision "${named.key}" (registered in ${named.modules.join(', ')}; required variants: ${required.join(', ') || 'none'})`)
    }
  }

  // Backlog shape.
  const rawBacklog = input.backlog
  let entries: Record<string, unknown> = {}
  let budget: Record<string, unknown> = {}
  let backlogUsable = true
  if (!isRecord(rawBacklog)) {
    violations.push('compendium backlog is missing or invalid: expected a backlog JSON object with budget and entries')
    backlogUsable = false
  } else {
    if (isRecord(rawBacklog.entries)) {
      entries = rawBacklog.entries
    } else {
      violations.push('compendium backlog is missing an "entries" object')
      backlogUsable = false
    }
    if (isRecord(rawBacklog.budget)) {
      budget = rawBacklog.budget
    }
    // A missing budget object is reported per era below.
  }

  if (backlogUsable) {
    for (const [era, cap] of Object.entries(budget)) {
      if (!isValidBudget(cap)) {
        violations.push(`backlog budget for era "${era}" is invalid: ${JSON.stringify(cap)} (expected a non-negative integer)`)
      }
    }

    for (const [entryKey, rawEntry] of Object.entries(entries)) {
      const entry = isRecord(rawEntry) ? (rawEntry as unknown as Partial<BacklogEntry>) : null
      if (entry === null) {
        violations.push(`backlog entry "${entryKey}" is not an object with reason and nextStep`)
      } else {
        if (typeof entry.reason !== 'string' || entry.reason.trim().length === 0) {
          violations.push(`backlog entry "${entryKey}" is missing a reason`)
        }
        if (typeof entry.nextStep !== 'string' || entry.nextStep.trim().length === 0) {
          violations.push(`backlog entry "${entryKey}" is missing a nextStep`)
        }
      }

      const parts = entryKey.split('#')
      if (parts.length !== 2 || parts[0].length === 0 || parts[1].length === 0) {
        violations.push(`malformed backlog entry "${entryKey}" (expected "<decision key>#<variant>")`)
        continue
      }
      const [key, variant] = parts
      const decision = byKey.get(key)
      if (!decision) {
        violations.push(`stale backlog entry "${entryKey}": decision key "${key}" is not in the manifest`)
        continue
      }
      if (!requiredVariants(decision).includes(variant)) {
        violations.push(`stale backlog entry "${entryKey}": variant "${variant}" is not required for "${key}"`)
        continue
      }
      if (inspection.pairs.has(entryKey)) {
        violations.push(`stale backlog entry "${entryKey}": the required variant is already registered; remove it from the backlog`)
      }
    }
  }

  // Missing required variants: each must either be registered or present in the backlog.
  const missingByEra = new Map<string, number>()
  for (const decision of decisions) {
    const era = typeof decision.era === 'string' && decision.era.trim() ? decision.era : 'unknown'
    for (const variant of requiredVariants(decision)) {
      const pair = `${decision.key}#${variant}`
      if (inspection.pairs.has(pair)) continue
      missingByEra.set(era, (missingByEra.get(era) ?? 0) + 1)
      if (!Object.hasOwn(entries, pair)) {
        violations.push(`missing required variant "${pair}" is neither registered nor in the backlog (add a scenario or a reviewed backlog entry)`)
      }
    }
  }

  if (backlogUsable) {
    const eras: string[] = []
    for (const decision of decisions) {
      const era = typeof decision.era === 'string' && decision.era.trim() ? decision.era : 'unknown'
      if (!eras.includes(era)) eras.push(era)
    }
    for (const era of eras) {
      const missing = missingByEra.get(era) ?? 0
      if (!Object.hasOwn(budget, era)) {
        violations.push(`backlog budget for era "${era}" is missing (missing required variants: ${missing}; review the rollout ceiling)`)
        continue
      }
      const cap = budget[era]
      if (isValidBudget(cap) && missing > cap) {
        violations.push(`unreviewed backlog growth in era "${era}": ${missing} missing required variants exceed the reviewed budget of ${cap} (cover the gap or raise the budget in review)`)
      }
    }
  }

  return violations
}

function outcomeFor(outcomes: OutcomeMap, pair: string): Outcome {
  let raw: unknown
  if (typeof (outcomes as ReadonlyMap<string, Outcome>).get === 'function') {
    raw = (outcomes as ReadonlyMap<string, Outcome>).get(pair)
  } else if (isRecord(outcomes) && Object.hasOwn(outcomes, pair)) {
    raw = (outcomes as Record<string, unknown>)[pair]
  }
  return raw === 'passed' || raw === 'failed' ? raw : 'not-run'
}

/** Pure computation of the per-era and overall coverage report. Filtered runs carry no verdict. */
export function coverageSummary(input: ReportInput): CoverageSummary {
  const emptyOverall = { total: 0, passing: 0, partial: 0, failure: 0, untouched: 0, remaining: 0 }
  if (input.filtered) {
    return { filtered: true, eras: [], overall: emptyOverall }
  }

  const pairs = inspectScenarios(input.scenarios).pairs
  const manifest = input.manifest

  const eraOrder: string[] = []
  const rememberEra = (era: unknown) => {
    if (typeof era === 'string' && era.trim() && !eraOrder.includes(era)) eraOrder.push(era)
  }
  if (Array.isArray(manifest.sources)) {
    for (const source of manifest.sources) {
      if (isRecord(source)) rememberEra(source.era)
    }
  }
  if (Array.isArray(manifest.decisions)) {
    for (const decision of manifest.decisions) {
      if (isRecord(decision)) rememberEra(decision.era)
    }
  }

  const decisionsByEra = new Map<string, DecisionReport[]>()
  for (const decision of Array.isArray(manifest.decisions) ? manifest.decisions : []) {
    if (!isRecord(decision) || !nonEmptyString(decision.key)) continue
    const era = typeof decision.era === 'string' && decision.era.trim() ? decision.era : 'unknown'
    if (!eraOrder.includes(era)) eraOrder.push(era)
    const required = requiredVariants(decision as unknown as ManifestDecision)
    const passed: string[] = []
    const failed: string[] = []
    const notRun: string[] = []
    const unregistered: string[] = []
    for (const variant of required) {
      const pair = `${decision.key}#${variant}`
      if (!pairs.has(pair)) {
        unregistered.push(variant)
        continue
      }
      const outcome = outcomeFor(input.outcomes, pair)
      if (outcome === 'passed') passed.push(variant)
      else if (outcome === 'failed') failed.push(variant)
      else notRun.push(variant)
    }
    let status: DecisionStatus
    if (failed.length > 0) status = 'failure'
    else if (required.length > 0 && passed.length === required.length) status = 'passing'
    else if (passed.length > 0) status = 'partial'
    else status = 'untouched'

    const report: DecisionReport = {
      key: decision.key,
      era,
      url: typeof decision.url === 'string' ? decision.url : '',
      status,
      required,
      passed,
      failed,
      notRun,
      unregistered,
    }
    const list = decisionsByEra.get(era) ?? []
    list.push(report)
    decisionsByEra.set(era, list)
  }

  const eras: EraReport[] = []
  const overall = { ...emptyOverall }
  for (const era of eraOrder) {
    const decisions = decisionsByEra.get(era) ?? []
    const counts = { total: decisions.length, passing: 0, partial: 0, failure: 0, untouched: 0 }
    for (const decision of decisions) {
      if (decision.status === 'passing') counts.passing += 1
      else if (decision.status === 'partial') counts.partial += 1
      else if (decision.status === 'failure') counts.failure += 1
      else counts.untouched += 1
    }
    const report: EraReport = { era, ...counts, remaining: counts.total - counts.passing, decisions }
    eras.push(report)
    overall.total += report.total
    overall.passing += report.passing
    overall.partial += report.partial
    overall.failure += report.failure
    overall.untouched += report.untouched
  }
  overall.remaining = overall.total - overall.passing

  return { filtered: false, eras, overall }
}

/** Pure formatter for the end-of-run coverage report. */
export function coverageReport(input: ReportInput): string {
  const summary = coverageSummary(input)
  if (summary.filtered) return 'compendium coverage: filtered run - no overall verdict'

  const snapshot = isRecord(input.manifest) && typeof input.manifest.snapshot === 'string' ? input.manifest.snapshot : 'unknown'
  const lines: string[] = [`compendium coverage (snapshot ${snapshot}):`]
  for (const era of summary.eras) {
    lines.push(`${era.era}: ${era.total} decisions, ${era.passing} fully passing, ${era.partial} partial, ${era.failure} failure(s), ${era.untouched} untouched, ${era.remaining} ruling(s) remain untested`)
    for (const decision of era.decisions) {
      if (decision.status === 'passing') continue
      lines.push(`  gap ${decision.status} ${decision.key} ${decision.url || '(no source url)'}`)
    }
  }
  const overall = summary.overall
  lines.push(`overall: ${overall.total} decisions, ${overall.passing} fully passing, ${overall.partial} partial, ${overall.failure} failure(s), ${overall.untouched} untouched, ${overall.remaining} ruling(s) remain untested`)
  return lines.join('\n')
}

/** Detects a filtered node:test run from process.execArgv. */
export function isFilteredRun(execArgv: readonly string[] = process.execArgv): boolean {
  return execArgv.some(arg => arg.startsWith('--test-name-pattern') || arg === '--test-only')
}

/** Exposed for diagnostics: concise error message extraction. */
export { messageOf }
