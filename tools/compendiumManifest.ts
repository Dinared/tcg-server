/** Types for the committed compendium inventory and rollout backlog. */

export interface ManifestDecision {
  /** Durable decision key, such as modern/571/a or ex/holon-energy-wp/a. */
  key: string
  era: string
  /** Post ID for modern rulings or the heading of the legacy section. */
  parent: string
  url: string
  source: string | null
  date: string | null
  categories: string[]
  printings: string[]
  summary: string
  digest: string
  /** Reviewed required variants, for example ["rule"] or ["heads", "tails"]. */
  required: string[]
}

export interface ManifestSource {
  era: string
  name: string
  url: string
  pages: number
  /** Section headings for legacy pages or unique posts for the modern archive. */
  posts?: number
  decisions: number
  updated?: string
}

export interface CompendiumManifest {
  version: 1
  snapshot: string
  sources: ManifestSource[]
  totals: { pages: number; decisions: number }
  decisions: ManifestDecision[]
}

export interface BacklogEntry {
  reason: string
  nextStep: string
}

export interface CompendiumBacklog {
  version: 1
  /** Reviewed ceiling of missing required variants per era. Missing cases must not grow past it. */
  budget: Record<string, number>
  /** Missing required variants, keyed as "<decision key>#<variant>". */
  entries: Record<string, BacklogEntry>
}

export const MANIFEST_URL = new URL('../test/fixtures/compendium/manifest.json', import.meta.url)
export const BACKLOG_URL = new URL('../test/fixtures/compendium/backlog.json', import.meta.url)
