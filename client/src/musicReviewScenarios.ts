import { BAR, MESH, MusicTiming, STEP, type MusicEvent, type Now } from '../../shared/music.ts'
import { MANA, themeFor as manaTeam } from './manaThemes.ts'
import { HANDHELD } from './music.ts'
import { themeAgainst } from './themes.ts'

export const reviewStyles = { mana: MANA, pokemon: HANDHELD }
type ReviewStyle = keyof typeof reviewStyles
type ReviewMode = 'calm' | 'combat'
export type ReviewVersion = 'baseline' | 'adaptive'

interface Scenario {
  id: string
  style: ReviewStyle
  label: string
  outgoing: string
  incoming: string
  beat: number
  mode: ReviewMode
}

const blueChanges = [1, 4, 7].map(beat => ({
  id: `white-blue-${beat}`, style: 'mana', label: 'White → Blue',
  outgoing: 'white', incoming: 'blue', beat, mode: 'calm',
} as const))

export const scenarios: Scenario[] = [
  ...blueChanges,
  { id: 'mana-mixed', style: 'mana', label: 'Blue team → Fire Nation team',
    outgoing: manaTeam(['blue', 'white', 'black'], ['red', 'green']),
    incoming: manaTeam(['fire-nation', 'ozai'], ['azula', 'blue']), beat: 8, mode: 'calm' },
  { id: 'mana-character', style: 'mana', label: 'Azula + Red → Ozai', outgoing: 'azula+red', incoming: 'ozai', beat: 8, mode: 'combat' },
  { id: 'grass-fire-8', style: 'pokemon', label: 'Grass → Fire', outgoing: 'grass', incoming: 'fire', beat: 8, mode: 'calm' },
  { id: 'pokemon-mixed', style: 'pokemon', label: 'Fire team → Water team',
    outgoing: themeAgainst(['fire', 'water', 'grass'], ['psychic', 'darkness']),
    incoming: themeAgainst(['water', 'metal'], ['fire', 'lightning']), beat: 8, mode: 'combat' },
  { id: 'pokemon-character', style: 'pokemon', label: 'Caterpie → Metapod', outgoing: 'caterpie', incoming: 'metapod', beat: 8, mode: 'calm' },
]

export function prepareReview(scenario: Scenario, version: ReviewVersion) {
  const { style: name, outgoing, incoming, beat, mode } = scenario
  const style = reviewStyles[name]
  const from = style.find(outgoing), to = style.find(incoming)
  if (!from || !to) throw new Error(`Unknown theme in ${scenario.id}`)
  const timing = new MusicTiming(style, version === 'adaptive' ? 'transition-review' : undefined)
  const input = (theme: string): Now => ({ theme, fighting: mode === 'combat', attacks: 0, heat: 0.3, low: false })
  timing.follow(input(outgoing), true)
  // Finish the initial entrance before the audible excerpt. Replay the last bar
  // of the loop first, so notes are already ringing when a change lands on beat 1.
  for (let step = 0; step < MESH / STEP; step++) timing.step()
  timing.medley.now!.seek(from.len - BAR)
  const position = timing.save()
  const event: MusicEvent = { at: position.at + (BAR + beat) / STEP, input: input(incoming) }
  while (timing.nextStep < event.at) timing.step()
  const frame = timing.step([event])
  const route = frame.same ? 'same tune' : frame.route?.kind ?? 'original blend'
  return { style, from, to, position, event, route, frame }
}
