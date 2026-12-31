import { BAR, MESH, MusicTiming, STEP } from '../../shared/music.ts'
import { reviewStyles, type ReviewVersion } from './musicReviewScenarios.ts'

const labels = {
  light: 'Light return',
  sparse: 'Sparse return',
  'ending-rise': 'High ending',
  'ending-fall': 'Low ending',
}

type Arrangement = keyof typeof labels
interface Passage {
  id: string
  style: keyof typeof reviewStyles
  theme: 'white' | 'grass'
  mode: 'calm' | 'combat'
  arrangement: Arrangement
  label: string
}

const modes = ['calm', 'combat'] as const
const arrangements = Object.keys(labels) as Arrangement[]
export const passages: Passage[] = ([['mana', 'white'], ['pokemon', 'grass']] as const).flatMap(([style, theme]) =>
  modes.flatMap(mode => arrangements.map(arrangement => ({
    id: `${theme}-${mode}-${arrangement}`, style, theme, mode, arrangement, label: labels[arrangement],
  }))),
)

export function preparePassage(passage: Passage, version: ReviewVersion, shortEnding = false) {
  const { theme, mode, arrangement } = passage
  const original = reviewStyles[passage.style]
  const preview = { ...original, previewVariations: true }
  const track = original.find(theme)
  if (!track) throw new Error(`Unknown theme in ${passage.id}`)
  const ending = arrangement === 'ending-rise' || arrangement === 'ending-fall'
  const sectionBeats = 8 * BAR
  const entry = (ending ? 3 : 2) * sectionBeats
  const start = ending && shortEnding ? track.len - 2 * BAR : entry
  // A fresh score enters with a MESH-beat pickup before the first downbeat.
  const startAt = (MESH + start) / STEP
  const endAt = (MESH + entry + sectionBeats) / STEP

  function simulate(style: typeof original, seed: string) {
    const timing = new MusicTiming(style, seed)
    timing.follow({ theme, fighting: mode === 'combat', attacks: 0, heat: 0.5, low: false }, true)
    while (timing.nextStep < startAt - BAR / STEP) timing.step()
    const position = timing.save()
    while (timing.nextStep < startAt) timing.step()
    return { style, position, startAt, endAt, frame: timing.step() }
  }

  // Find the first matching seed by playing through the preceding sections, so
  // the saved position includes the actual arrangement history and intensity.
  for (let attempt = 0; attempt < 32; attempt++) {
    const seed = `passage-review-${attempt}`
    const adaptive = simulate(preview, seed)
    if (adaptive.frame.now?.variation?.arrangement !== arrangement) continue
    // A seed also enables routed instruments. Use the same seed in both clips
    // so only the preview arrangement changes.
    return { track, ...(version === 'adaptive' ? adaptive : simulate(original, seed)) }
  }
  throw new Error(`No matching arrangement for ${passage.id}`)
}
