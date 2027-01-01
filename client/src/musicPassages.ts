import { BAR, MESH, MusicTiming, STEP, type MusicEvent } from '../../shared/music.ts'
import type { Style } from './music.ts'
import { blackTeam, darknessTeam, dragonTeam, fairyTeam, fightingTeam, greenTeam, lightningTeam, manaColorlessTeam, metalTeam, pokemonColorlessTeam, psychicTeam, redTeam, reviewStyles, waterTeam, type ReviewVersion } from './musicReviewScenarios.ts'

const labels = {
  light: 'Light return',
  sparse: 'Sparse return',
  'ending-rise': 'High ending',
  'ending-fall': 'Low ending',
}

type Arrangement = keyof typeof labels
const themes = [
  ['mana', 'white', 'white'],
  ['pokemon', 'grass', 'grass'],
  ['pokemon', 'water', 'water'],
  ['pokemon', 'water-mixed', waterTeam],
  ['mana', 'green', 'green'],
  ['mana', 'green-mixed', greenTeam],
  ['pokemon', 'lightning', 'lightning'],
  ['pokemon', 'lightning-mixed', lightningTeam],
  ['mana', 'red', 'red'],
  ['mana', 'red-mixed', redTeam],
  ['pokemon', 'psychic', 'psychic'],
  ['pokemon', 'psychic-mixed', psychicTeam],
  ['mana', 'black', 'black'],
  ['mana', 'black-mixed', blackTeam],
  ['pokemon', 'pokemon-colorless', 'colorless'],
  ['pokemon', 'pokemon-colorless-mixed', pokemonColorlessTeam],
  ['pokemon', 'fighting', 'fighting'],
  ['pokemon', 'fighting-mixed', fightingTeam],
  ['pokemon', 'darkness', 'darkness'],
  ['pokemon', 'darkness-mixed', darknessTeam],
  ['pokemon', 'metal', 'metal'],
  ['pokemon', 'metal-mixed', metalTeam],
  ['pokemon', 'fairy', 'fairy'],
  ['pokemon', 'fairy-mixed', fairyTeam],
  ['pokemon', 'dragon', 'dragon'],
  ['pokemon', 'dragon-mixed', dragonTeam],
  ['mana', 'mana-colorless', 'colorless'],
  ['mana', 'mana-colorless-mixed', manaColorlessTeam],
] as const

interface Passage {
  id: string
  style: keyof typeof reviewStyles
  theme: typeof themes[number][1]
  trackId: string
  mode: 'calm' | 'combat'
  arrangement: Arrangement
  label: string
}

const modes = ['calm', 'combat'] as const
const arrangements = Object.keys(labels) as Arrangement[]
export const passages: Passage[] = themes.flatMap(([style, theme, trackId]) =>
  modes.flatMap(mode => arrangements.map(arrangement => ({
    id: `${theme}-${mode}-${arrangement}`, style, theme, trackId, mode, arrangement, label: labels[arrangement],
  }))),
)

function passageTrack(passage: Passage) {
  const style = reviewStyles[passage.style]
  const track = style.find(passage.trackId)
  if (!track) throw new Error(`Unknown theme in ${passage.id}`)
  return { style, track }
}

export function preparePassage(passage: Passage, version: ReviewVersion, shortEnding = false) {
  const { trackId: theme, mode, arrangement } = passage
  const { style, track } = passageTrack(passage)
  const ending = arrangement === 'ending-rise' || arrangement === 'ending-fall'
  const sectionBeats = 8 * BAR
  const entry = (ending ? 3 : 2) * sectionBeats
  const start = ending && shortEnding ? track.len - 2 * BAR : entry
  // A fresh score enters with a MESH-beat pickup before the first downbeat.
  const startAt = (MESH + start) / STEP
  const endAt = (MESH + entry + sectionBeats) / STEP

  function simulate(style: Style, seed: string) {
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
    const adaptive = simulate(style, seed)
    if (adaptive.frame.now?.variation?.arrangement !== arrangement) continue
    // A seed also enables routed instruments. Use the same seed in both clips
    // so only the arrangement changes.
    return { track, ...(version === 'adaptive' ? adaptive : simulate({ ...style, fixedArrangement: true }, seed)) }
  }
  throw new Error(`No matching arrangement for ${passage.id}`)
}

/** Start at the pickup, or replay up to one bar before a later opening. */
export function prepareCycles(passage: Passage, version: ReviewVersion, skip: 0 | 1 | 2 = 0) {
  const { style: preview, track } = passageTrack(passage)
  const style = version === 'adaptive' ? preview : { ...preview, fixedArrangement: true }
  const timing = new MusicTiming(style, 'cycle-review')
  const input = { theme: passage.trackId, fighting: skip > 0 && passage.mode === 'combat', attacks: 0, heat: 0.25, low: false }
  timing.follow(input, true)
  if (skip) {
    const start = (MESH + skip * track.len - BAR) / STEP
    while (timing.nextStep < start) timing.step()
    return { style, track, position: timing.save(), events: [] }
  }
  const events: MusicEvent[] = [{
    at: (MESH + 4 * BAR) / STEP,
    input: { ...input, fighting: true, heat: 0.65 },
  }]
  return { style, track, position: timing.save(), events }
}
