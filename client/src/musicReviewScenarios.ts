import { BAR, MESH, MusicTiming, STEP, type MusicEvent, type Now } from '../../shared/music.ts'
import { MANA, themeFor as manaTeam } from './manaThemes.ts'
import { HANDHELD } from './music.ts'
import { themeAgainst } from './themes.ts'

export const reviewStyles = {
  mana: { ...MANA, previewVariations: true },
  pokemon: { ...HANDHELD, previewVariations: true },
}
export const waterTeam = themeAgainst(['water', 'metal', 'lightning'], ['fire', 'grass'])
export const greenTeam = manaTeam(['green', 'white', 'red'], ['blue', 'black'])
export const lightningTeam = themeAgainst(['lightning', 'metal', 'water'], ['grass', 'fire'])
export const redTeam = manaTeam(['red', 'white', 'green'], ['blue', 'black'])
export const psychicTeam = themeAgainst(['psychic', 'water', 'lightning'], ['darkness', 'metal'])
export const blackTeam = manaTeam(['black', 'blue', 'red'], ['white', 'green'])
export const pokemonColorlessTeam = themeAgainst(['colorless', 'water', 'lightning'], ['metal', 'grass'])
export const manaColorlessTeam = manaTeam(['colorless', 'white', 'blue'], ['green', 'black'])
export const fightingTeam = themeAgainst(['fighting', 'water', 'lightning'], ['metal', 'grass'])
export const darknessTeam = themeAgainst(['darkness', 'water', 'lightning'], ['metal', 'grass'])
export const metalTeam = themeAgainst(['metal', 'water', 'lightning'], ['fighting', 'grass'])
export const fairyTeam = themeAgainst(['fairy', 'water', 'lightning'], ['metal', 'grass'])
export const dragonTeam = themeAgainst(['dragon', 'water', 'lightning'], ['metal', 'grass'])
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
  passage?: { label: string; cycle: number; seed: string }
}

const blueChanges = [1, 4, 7].map(beat => ({
  id: `white-blue-${beat}`, style: 'mana', label: 'White → Blue',
  outgoing: 'white', incoming: 'blue', beat, mode: 'calm',
} as const))

const passageChanges: Scenario[] = ([
  { id: 'white-blue', style: 'mana', label: 'White → Blue', outgoing: 'white', incoming: 'blue', mode: 'calm', seed: 'transition-review-0', boundary: false },
  { id: 'grass-fire', style: 'pokemon', label: 'Grass → Fire', outgoing: 'grass', incoming: 'fire', mode: 'calm', seed: 'transition-review-1', boundary: false },
  { id: 'water-calm', style: 'pokemon', label: 'Water → Fire', outgoing: 'water', incoming: 'fire', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'water-combat', style: 'pokemon', label: 'Water → Water team', outgoing: 'water', incoming: waterTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'green-calm', style: 'mana', label: 'Green → Blue', outgoing: 'green', incoming: 'blue', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'green-combat', style: 'mana', label: 'Green → Green team', outgoing: 'green', incoming: greenTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'lightning-calm', style: 'pokemon', label: 'Lightning → Water', outgoing: 'lightning', incoming: 'water', mode: 'calm', seed: 'transition-review-1', boundary: true },
  { id: 'lightning-combat', style: 'pokemon', label: 'Lightning → Lightning team', outgoing: 'lightning', incoming: lightningTeam, mode: 'combat', seed: 'transition-review-1', boundary: true },
  { id: 'red-calm', style: 'mana', label: 'Red → Blue', outgoing: 'red', incoming: 'blue', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'red-combat', style: 'mana', label: 'Red → Red team', outgoing: 'red', incoming: redTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'psychic-calm', style: 'pokemon', label: 'Psychic → Water', outgoing: 'psychic', incoming: 'water', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'psychic-combat', style: 'pokemon', label: 'Psychic → Psychic team', outgoing: 'psychic', incoming: psychicTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'black-calm', style: 'mana', label: 'Black → Blue', outgoing: 'black', incoming: 'blue', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'black-combat', style: 'mana', label: 'Black → Black team', outgoing: 'black', incoming: blackTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'pokemon-colorless-calm', style: 'pokemon', label: 'Colorless → Water', outgoing: 'colorless', incoming: 'water', mode: 'calm', seed: 'transition-review-1', boundary: true },
  { id: 'pokemon-colorless-combat', style: 'pokemon', label: 'Pokémon Colorless → Colorless team', outgoing: 'colorless', incoming: pokemonColorlessTeam, mode: 'combat', seed: 'transition-review-1', boundary: true },
  { id: 'mana-colorless-calm', style: 'mana', label: 'Colorless → Blue', outgoing: 'colorless', incoming: 'blue', mode: 'calm', seed: 'transition-review-1', boundary: true },
  { id: 'mana-colorless-combat', style: 'mana', label: 'Magic Colorless → Colorless team', outgoing: 'colorless', incoming: manaColorlessTeam, mode: 'combat', seed: 'transition-review-1', boundary: true },
  { id: 'fighting-calm', style: 'pokemon', label: 'Fighting → Water', outgoing: 'fighting', incoming: 'water', mode: 'calm', seed: 'transition-review-1', boundary: true },
  { id: 'fighting-combat', style: 'pokemon', label: 'Fighting → Fighting team', outgoing: 'fighting', incoming: fightingTeam, mode: 'combat', seed: 'transition-review-1', boundary: true },
  { id: 'darkness-calm', style: 'pokemon', label: 'Darkness → Water', outgoing: 'darkness', incoming: 'water', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'darkness-combat', style: 'pokemon', label: 'Darkness → Darkness team', outgoing: 'darkness', incoming: darknessTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'metal-calm', style: 'pokemon', label: 'Metal → Water', outgoing: 'metal', incoming: 'water', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'metal-combat', style: 'pokemon', label: 'Metal → Metal team', outgoing: 'metal', incoming: metalTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'fairy-calm', style: 'pokemon', label: 'Fairy → Water', outgoing: 'fairy', incoming: 'water', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'fairy-combat', style: 'pokemon', label: 'Fairy → Fairy team', outgoing: 'fairy', incoming: fairyTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
  { id: 'dragon-calm', style: 'pokemon', label: 'Dragon → Water', outgoing: 'dragon', incoming: 'water', mode: 'calm', seed: 'transition-review-0', boundary: true },
  { id: 'dragon-combat', style: 'pokemon', label: 'Dragon → Dragon team', outgoing: 'dragon', incoming: dragonTeam, mode: 'combat', seed: 'transition-review-0', boundary: true },
] as const).flatMap(({ seed, boundary, ...change }) => [
  { id: 'sparse', label: 'Sparse return', beat: change.outgoing === 'grass' ? 69 : 70.25, cycle: 0 },
  { id: 'ending-fall', label: 'Low ending', beat: 126.25, cycle: 0 },
  { id: 'ending-rise', label: 'High ending', beat: 126.25, cycle: 1 },
  ...(boundary ? [{ id: 'boundary', label: 'Just after the ending begins', beat: 96 + STEP, cycle: 0 }] : []),
].map(({ id, label, beat, cycle }) => ({
  ...change, id: `${change.id}-${id}`, beat,
  passage: { label, cycle, seed },
})))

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
  { id: 'family-combat', style: 'pokemon', label: 'Metapod team → Butterfree team',
    outgoing: themeAgainst(['metapod', 'grass'], ['water']), incoming: themeAgainst(['butterfree', 'grass'], ['metal']), beat: 5.5, mode: 'combat' },
  { id: 'family-opening', style: 'pokemon', label: 'Caterpie → Metapod', outgoing: 'caterpie', incoming: 'metapod', beat: 12, mode: 'combat' },
  { id: 'family-wings', style: 'pokemon', label: 'Metapod → Butterfree', outgoing: 'metapod', incoming: 'butterfree', beat: 12, mode: 'calm' },
  { id: 'ozai-opening', style: 'mana', label: 'Ozai → Ozai team', outgoing: 'ozai', incoming: 'ozai+red', beat: 12, mode: 'calm' },
  { id: 'ozai-oath', style: 'mana', label: 'Ozai → Ozai team', outgoing: 'ozai', incoming: 'ozai+red', beat: 60, mode: 'combat',
    passage: { label: 'Before the choir at beat 64', cycle: 0, seed: 'transition-review' } },
  ...passageChanges,
]

export function prepareReview(scenario: Scenario, version: ReviewVersion) {
  const { style: name, outgoing, incoming, beat, mode, passage } = scenario
  const style = reviewStyles[name]
  const from = style.find(outgoing), to = style.find(incoming)
  if (!from || !to) throw new Error(`Unknown theme in ${scenario.id}`)
  const timing = new MusicTiming(style, version === 'adaptive' ? passage?.seed ?? 'transition-review' : undefined)
  const input = (theme: string): Now => ({ theme, fighting: mode === 'combat', attacks: 0, heat: passage ? 0.5 : 0.3, low: false })
  timing.follow(input(outgoing), true)
  let at: number
  if (passage) {
    // Play through the pickup and prior sections to keep their arrangement history.
    at = (MESH + passage.cycle * from.len + beat) / STEP
    while (timing.nextStep < at - BAR / STEP) timing.step()
  } else {
    // Replay the last bar of the loop so notes are ringing before early changes.
    for (let step = 0; step < MESH / STEP; step++) timing.step()
    timing.medley.now!.seek(from.len - BAR)
    at = timing.nextStep + (BAR + beat) / STEP
  }
  const position = timing.save()
  const event: MusicEvent = { at, input: input(incoming) }
  while (timing.nextStep < event.at) timing.step()
  const frame = timing.step([event])
  const route = frame.same ? 'same tune' : frame.route?.kind ?? 'original blend'
  return { style, from, to, position, event, route, frame }
}
