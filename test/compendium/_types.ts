import type { TestContext } from 'node:test'

/** One required answer a compendium decision must demonstrate. */
export interface Variant {
  /** Variant name recorded in the manifest, such as "rule", "heads" or "tails". */
  name: string
  /** Concise expected outcome for failure messages and coverage reports. */
  expected: string
  /** Runs one independent test against a fresh room. */
  run: (t: TestContext) => void | Promise<void>
}

/** One compendium decision and the variants registered for it. */
export interface Scenario {
  /** Durable decision key from the committed manifest, such as modern/571/a. */
  key: string
  variants: Variant[]
}
