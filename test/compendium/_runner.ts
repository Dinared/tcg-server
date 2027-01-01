import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { TestContext } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { BACKLOG_URL, MANIFEST_URL } from '../../tools/compendiumManifest.ts'
import type { CompendiumBacklog, CompendiumManifest } from '../../tools/compendiumManifest.ts'
import { checkCoverage, coverageReport, inspectScenarios, isFilteredRun, messageOf } from './_coverage.ts'
import type { Outcome, ScenarioModule } from './_coverage.ts'
import type { Scenario } from './_types.ts'

export interface DiscoveredScenarios {
  modules: ScenarioModule[]
  errors: string[]
}

/**
 * Discovers scenario modules in a directory. Files starting with "_" or ending in
 * ".test.ts"/".d.ts" are support modules, not scenarios. Modules are imported at runtime so
 * new scenario files are picked up without editing an index.
 */
export async function discoverScenarios(directory: URL | string = new URL('.', import.meta.url)): Promise<DiscoveredScenarios> {
  const directoryPath = typeof directory === 'string' ? directory : fileURLToPath(directory)
  const files = (await readdir(directoryPath, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith('.ts') && !entry.name.startsWith('_') && !entry.name.endsWith('.test.ts') && !entry.name.endsWith('.d.ts'))
    .map(entry => entry.name)
    .sort()

  const modules: ScenarioModule[] = []
  const errors: string[] = []
  for (const file of files) {
    try {
      const imported = (await import(pathToFileURL(join(directoryPath, file)).href)) as { default?: unknown }
      const scenarios = imported.default
      if (!Array.isArray(scenarios)) {
        errors.push(`${file}: default export must be an array of scenarios`)
        continue
      }
      modules.push({ module: file, scenarios: scenarios as Scenario[] })
    } catch (error) {
      errors.push(`${file}: failed to import scenario module: ${messageOf(error)}`)
    }
  }
  return { modules, errors }
}

const FORBIDDEN_CONTEXT_CALLS = new Set(['skip', 'todo', 'only'])
const FORBIDDEN_TEST_OPTIONS = ['skip', 'todo', 'only', 'expectedFailure', 'expected_failure'] as const

function rejectFlaggedSubtestOptions(args: unknown[]): void {
  for (const argument of args) {
    if (typeof argument !== 'object' || argument === null || Array.isArray(argument)) continue
    for (const flag of FORBIDDEN_TEST_OPTIONS) {
      if (Object.hasOwn(argument, flag)) {
        throw new Error(`compendium scenario passed "${flag}" to t.test(): skipped, todo, only and expected-failure cases cannot count as coverage`)
      }
    }
  }
}

/**
 * Wraps a test context so a scenario that calls t.skip()/t.todo()/t.only() or passes a
 * skip/todo/only/expectedFailure option to t.test() fails instead of silently counting as
 * coverage. Other context members are delegated to the original context.
 */
export function guardContext<T extends object>(context: T): T {
  return new Proxy(context, {
    get(target, property) {
      if (typeof property === 'string' && FORBIDDEN_CONTEXT_CALLS.has(property)) {
        const name = property
        return () => {
          throw new Error(`compendium scenario called t.${name}(): skipped, todo and only cases cannot count as coverage`)
        }
      }
      if (property === 'test') {
        const runSubtest = Reflect.get(target, property, target)
        if (typeof runSubtest === 'function') {
          return (...args: unknown[]) => {
            rejectFlaggedSubtestOptions(args)
            return runSubtest.apply(target, args)
          }
        }
      }
      const value = Reflect.get(target, property, target)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
}

async function readJsonFile(url: URL, description: string, hint: string): Promise<unknown> {
  let text: string
  try {
    text = await readFile(url, 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      throw new Error(`${description} is missing at ${fileURLToPath(url)}. ${hint}`)
    }
    throw new Error(`could not read ${description} at ${url.pathname}: ${messageOf(error)}`)
  }
  try {
    return JSON.parse(text) as unknown
  } catch (error) {
    throw new Error(`${description} at ${url.pathname} is not valid JSON: ${messageOf(error)}`)
  }
}

export interface RegisterOptions {
  directory?: URL | string
  manifestUrl?: URL
  backlogUrl?: URL
}

/**
 * Registers the compendium coverage test, one named test per decision key and variant, and the
 * end-of-run coverage report. Intended to be awaited at the top level of a node:test file.
 */
export async function registerCompendiumRulings(options: RegisterOptions = {}): Promise<void> {
  const directory = options.directory ?? new URL('.', import.meta.url)
  const manifestUrl = options.manifestUrl ?? MANIFEST_URL
  const backlogUrl = options.backlogUrl ?? BACKLOG_URL

  const { modules, errors } = await discoverScenarios(directory)

  let manifest: CompendiumManifest | undefined
  let backlog: CompendiumBacklog | undefined
  const loadErrors: string[] = []
  try {
    manifest = (await readJsonFile(manifestUrl, 'compendium manifest', 'Run "node tools/compendium.ts refresh" to generate the committed inventory.')) as CompendiumManifest
  } catch (error) {
    loadErrors.push(messageOf(error))
  }
  try {
    backlog = (await readJsonFile(backlogUrl, 'compendium backlog', 'Create test/fixtures/compendium/backlog.json with reviewed missing variants (see docs/compendium-tests.md).')) as CompendiumBacklog
  } catch (error) {
    loadErrors.push(messageOf(error))
  }

  if (loadErrors.length > 0 || manifest === undefined || backlog === undefined) {
    test('compendium coverage', () => {
      const lines = ['compendium coverage cannot run:', ...loadErrors]
      if (errors.length > 0) lines.push('scenario discovery errors:', ...errors.map(error => `  - ${error}`))
      assert.fail(lines.join('\n'))
    })
    return
  }

  const loadedManifest = manifest
  const loadedBacklog = backlog
  const discoveryErrors = [...errors]
  const violations = checkCoverage({ manifest: loadedManifest, backlog: loadedBacklog, scenarios: modules, discoveryErrors })

  test('compendium coverage', () => {
    if (violations.length > 0) {
      assert.fail(`compendium coverage failed with ${violations.length} violation(s):\n${violations.map(violation => `  - ${violation}`).join('\n')}`)
    }
  })

  const decisionByKey = new Map(loadedManifest.decisions.map(decision => [decision.key, decision]))
  const outcomes = new Map<string, Outcome>()
  const record = (pair: string, outcome: Outcome) => {
    // A duplicate registration could pass after a failure; a failure must stick.
    if (outcomes.get(pair) === 'failed') return
    outcomes.set(pair, outcome)
  }

  for (const registration of inspectScenarios(modules).registrations) {
    const pair = `${registration.key}#${registration.variant}`
    test(`${registration.key} ${registration.variant}`, async (t) => {
      const decision = decisionByKey.get(registration.key)
      const guarded = guardContext(t) as unknown as TestContext
      try {
        await registration.run(guarded)
      } catch (error) {
        record(pair, 'failed')
        t.diagnostic(`source: ${decision?.url ?? 'unknown source (decision not in manifest)'}`)
        t.diagnostic(`expected: ${registration.expected}`)
        throw error
      }
      record(pair, 'passed')
    })
  }

  after(() => {
    const report = coverageReport({
      manifest: loadedManifest,
      backlog: loadedBacklog,
      scenarios: modules,
      outcomes,
      filtered: isFilteredRun(),
    })
    console.log(report)
  })
}
