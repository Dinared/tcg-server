const ORDER = ['opening', 'bridge', 'light', 'ending-rise'] as const
const RETURNS = ['light', 'sparse'] as const
const ENDINGS = ['ending-rise', 'ending-fall'] as const

type Return = typeof RETURNS[number]
type Ending = typeof ENDINGS[number]
type Arrangement = typeof ORDER[number] | Return | Ending
type Pilot = 'fire' | 'blue' | 'grass' | 'white' | 'water' | 'green' | 'lightning' | 'red' | 'psychic' | 'black' | 'pokemon-colorless' | 'mana-colorless' | 'fighting' | 'darkness' | 'metal' | 'fairy' | 'dragon'

export interface Variation {
  tune: Pilot
  /** Absolute section number within this tune's uninterrupted playback. */
  section: number
  arrangement: Arrangement
  /** The opening and bridge share a backing pattern for this cycle. */
  pattern?: 'offbeat' | 'downbeat'
  lastEnding?: Ending
  lastReturn?: Return
}

interface Section {
  beats: number
  /** Chord degrees in the pilot's scale. M denotes a major third. */
  entry: string
  exit: string
  successors: readonly Arrangement[]
  /** Pitched voices at the center of the arrangement in each mode. */
  parts: Record<'idle' | 'combat', readonly string[]>
}

const section = (entry: string, exit: string, successors: readonly Arrangement[], idle: readonly string[], combat: readonly string[]): Section =>
  ({ beats: 32, entry, exit, successors, parts: { idle, combat } })

export const PILOT_SECTIONS: Record<Pilot, Record<Arrangement, Section>> = {
  fire: {
    opening: section('1', '5M', ['bridge'], ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('6', '5M', RETURNS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5M', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5M', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('4', '5M', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('4', '5M', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  blue: {
    opening: section('1', '5', ['bridge'], ['lead', 'pad', 'figure', 'bass'], ['lead', 'pad', 'figure', 'bass']),
    bridge: section('3', '5', RETURNS, ['leadB', 'pad', 'figure', 'bass'], ['leadB', 'pad', 'figure', 'bass']),
    light: section('1', '5', ENDINGS, ['lead', 'pad', 'figure', 'bass'], ['lead', 'pad', 'figure', 'bass']),
    sparse: section('1', '5', ENDINGS, ['lead', 'pad', 'bass'], ['lead', 'pad', 'bass']),
    'ending-rise': section('4', '5', ['opening'], ['lead', 'duet', 'pad', 'bass'], ['lead', 'duet', 'pad', 'bass']),
    'ending-fall': section('4', '5', ['opening'], ['lead', 'duet', 'pad', 'bass'], ['lead', 'duet', 'pad', 'bass']),
  },
  grass: {
    opening: section('1', '5', ['bridge'], ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('6', '5', RETURNS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('4', '5', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('4', '5', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  white: {
    opening: section('1', '5', ['bridge'], ['lead', 'pad', 'figure', 'bass'], ['lead', 'pad', 'figure', 'bass']),
    bridge: section('6', '5', RETURNS, ['leadB', 'pad', 'figure', 'bass'], ['leadB', 'pad', 'figure', 'bass']),
    light: section('1', '5', ENDINGS, ['lead', 'pad', 'figure', 'bass'], ['lead', 'pad', 'figure', 'bass']),
    sparse: section('1', '5', ENDINGS, ['lead', 'pad', 'bass'], ['lead', 'pad', 'bass']),
    'ending-rise': section('4', '5', ['opening'], ['lead', 'duet', 'glory', 'pad', 'bass'], ['lead', 'duet', 'glory', 'pad', 'bass']),
    'ending-fall': section('4', '5', ['opening'], ['lead', 'duet', 'pad', 'bass'], ['lead', 'duet', 'pad', 'bass']),
  },
  water: {
    opening: section('1', '1', ['bridge'], ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('7', '5', RETURNS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '1', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '1', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('3', '7', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('3', '7', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  green: {
    opening: section('1', '1', ['bridge'], ['lead', 'pad', 'figure', 'bass'], ['lead', 'pad', 'figure', 'bass']),
    bridge: section('4', '5', RETURNS, ['leadB', 'pad', 'figure', 'bass'], ['leadB', 'pad', 'figure', 'bass']),
    light: section('1', '1', ENDINGS, ['lead', 'pad', 'figure', 'bass'], ['lead', 'pad', 'figure', 'bass']),
    sparse: section('1', '1', ENDINGS, ['lead', 'pad', 'bass'], ['lead', 'pad', 'bass']),
    'ending-rise': section('1', '1', ['opening'], ['lead', 'duet', 'glory', 'pad', 'bass'], ['lead', 'duet', 'glory', 'pad', 'bass']),
    'ending-fall': section('1', '1', ['opening'], ['lead', 'duet', 'pad', 'bass'], ['lead', 'duet', 'pad', 'bass']),
  },
  lightning: {
    opening: section('1', '5M', ['bridge'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('1', '5M', RETURNS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5M', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5M', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('6', '5M', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('6', '5M', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  red: {
    opening: section('1', '5M', ['bridge'], ['lead', 'figure', 'pad', 'bass'], ['lead', 'figure', 'pad', 'bass']),
    bridge: section('6', '5M', RETURNS, ['leadB', 'figure', 'pad', 'bass'], ['leadB', 'figure', 'pad', 'bass']),
    light: section('1', '5M', ENDINGS, ['lead', 'motif', 'figure', 'pad', 'bass'], ['lead', 'motif', 'figure', 'pad', 'bass']),
    sparse: section('1', '5M', ENDINGS, ['lead', 'pad', 'bass'], ['lead', 'pad', 'bass']),
    'ending-rise': section('1', '5M', ['opening'], ['lead', 'duet', 'glory', 'pad', 'bass'], ['lead', 'duet', 'glory', 'pad', 'bass']),
    'ending-fall': section('1', '5M', ['opening'], ['lead', 'duet', 'glory', 'pad', 'bass'], ['lead', 'duet', 'glory', 'pad', 'bass']),
  },
  psychic: {
    opening: section('1', '5M', ['bridge'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('6', '5M', RETURNS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5M', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5M', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    'ending-rise': section('1', '5M', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('1', '5M', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  black: {
    opening: section('1', '5M', ['bridge'], ['lead', 'figure', 'pad', 'bass'], ['lead', 'figure', 'pad', 'bass']),
    bridge: section('6', '5M', RETURNS, ['leadB', 'figure', 'pad', 'bass'], ['leadB', 'figure', 'pad', 'bass']),
    light: section('1', '5M', ENDINGS, ['lead', 'motif', 'figure', 'pad', 'bass'], ['lead', 'motif', 'figure', 'pad', 'bass']),
    sparse: section('1', '5M', ENDINGS, ['lead', 'pad', 'bass'], ['lead', 'pad', 'bass']),
    'ending-rise': section('1', '1', ['opening'], ['lead', 'duet', 'glory', 'pad', 'bass'], ['lead', 'duet', 'glory', 'pad', 'bass']),
    'ending-fall': section('1', '1', ['opening'], ['lead', 'duet', 'glory', 'pad', 'bass'], ['lead', 'duet', 'glory', 'pad', 'bass']),
  },
  'pokemon-colorless': {
    opening: section('1', '5', ['bridge'], ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('6', '5', RETURNS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('7', '5', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('7', '5', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'bass']),
  },
  'mana-colorless': {
    opening: section('1', '5', ['bridge'], ['lead', 'figure', 'pad', 'bass'], ['lead', 'figure', 'pad', 'bass']),
    bridge: section('3', '2', RETURNS, ['leadB', 'figure', 'pad', 'bass'], ['leadB', 'figure', 'pad', 'bass']),
    light: section('1', '5', ENDINGS, ['lead', 'motif', 'figure', 'pad', 'bass'], ['lead', 'motif', 'figure', 'pad', 'bass']),
    sparse: section('1', '5', ENDINGS, ['lead', 'figure', 'pad', 'bass'], ['lead', 'figure', 'pad', 'bass']),
    'ending-rise': section('2', '5', ['opening'], ['lead', 'duet', 'glory', 'figure', 'pad', 'bass'], ['lead', 'duet', 'glory', 'figure', 'pad', 'bass']),
    'ending-fall': section('2', '5', ['opening'], ['lead', 'duet', 'figure', 'pad', 'bass'], ['lead', 'duet', 'figure', 'pad', 'bass']),
  },
  fighting: {
    opening: section('1', '5', ['bridge'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('6', '5M', RETURNS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('1', '5M', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('1', '5M', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  darkness: {
    opening: section('1', '1', ['bridge'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('4', '2', RETURNS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '1', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '1', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('6', '1', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('6', '1', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  metal: {
    opening: section('1', '1', ['bridge'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('3', '5', RETURNS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '1', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '1', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    'ending-rise': section('1', '5', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('1', '5', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  fairy: {
    opening: section('1', '5', ['bridge'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('6', '5', RETURNS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5', ENDINGS, ['lead2', 'pad', 'bass2'], ['lead', 'bass']),
    'ending-rise': section('2', '5', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('2', '5', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
  dragon: {
    opening: section('1', '5M', ['bridge'], ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    bridge: section('4', '5M', RETURNS, ['lead2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    light: section('1', '5M', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    sparse: section('1', '5M', ENDINGS, ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'harm', 'bass']),
    'ending-rise': section('6', '5M', ['opening'], ['lead2', 'harm2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
    'ending-fall': section('6', '5M', ['opening'], ['lead2', 'pad', 'bass2'], ['lead', 'extra', 'harm', 'bass']),
  },
}

// This arrangement choice uses its own seed and never consumes the game's random stream.
function hashChoice(seed: string, tune: Pilot, section: number, previous: Variation | undefined) {
  let hash = 2166136261
  for (const character of JSON.stringify([seed, tune, section, previous?.lastEnding, previous?.lastReturn])) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619)
  }
  return hash >>> 0
}

export function hasVariations(tune: string): tune is Pilot {
  return Object.hasOwn(PILOT_SECTIONS, tune)
}

// Keep the familiar opening every third cycle. Between those statements,
// play both alternatives in a seeded order independent of the return and cadence.
function backing(seed: string, tune: Pilot, section: number): Variation['pattern'] {
  const cycle = Math.floor(section / ORDER.length)
  const slot = cycle % 3
  if (!slot) return
  const first = hashChoice(seed, tune, Math.floor(cycle / 3), undefined) >>> 31
  return slot === first + 1 ? 'offbeat' : 'downbeat'
}

/** Choose at entry. At most one previous ending and one previous return are remembered. */
export function variation(seed: string, tune: string, section: number, previous: Variation | undefined, active: boolean): Variation | undefined {
  if (!hasVariations(tune)) return
  const history = previous?.tune === tune && previous.section <= section ? previous : undefined
  if (history?.section === section) return history
  const slot = section % ORDER.length
  let arrangement: Arrangement = ORDER[slot]
  let lastEnding = history?.lastEnding, lastReturn = history?.lastReturn
  if (slot === 2) {
    // Sustained action can thin an A, with a full melody over a light A between sparse returns.
    const sparse = active && (lastReturn === 'light' || lastReturn === undefined && hashChoice(seed, tune, section, history) % 2 === 1)
    arrangement = lastReturn = sparse ? 'sparse' : 'light'
  }
  if (slot === 3) {
    const index = lastEnding === undefined ? hashChoice(seed, tune, section, history) % 2 : 1 - ENDINGS.indexOf(lastEnding)
    arrangement = lastEnding = ENDINGS[index]
  }
  const pattern = backing(seed, tune, section)
  return { tune, section, arrangement, lastEnding, lastReturn, ...(pattern && { pattern }) }
}
