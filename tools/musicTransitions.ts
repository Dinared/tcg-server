import { MANA, THEMES as manaThemes, themeFor as manaTeam } from '../client/src/manaThemes.ts'
import { NEUTRAL, THEMES as pokemonThemes, themeAgainst, trackNamed as pokemonTrack } from '../client/src/themes.ts'
import { routeHandoff } from '../shared/harmony.ts'
import { BAR, MESH } from '../shared/music.ts'

type Scope = 'base' | 'mixed' | 'character'
type Pair = readonly [outgoing: string, incoming: string, scope: Scope]

const ordered = (themes: string[]): Pair[] => themes.flatMap(outgoing =>
  themes.map(incoming => [outgoing, incoming, 'base']))
const bothWays = (scope: Scope, pairs: [string, string][]): Pair[] => pairs.flatMap(([a, b]) =>
  [[a, b, scope], [b, a, scope]])

const fireTeam = themeAgainst(['fire', 'water', 'grass'], ['psychic', 'darkness'])
const waterTeam = themeAgainst(['water', 'metal'], ['fire', 'lightning'])
const blueTeam = manaTeam(['blue', 'white', 'black'], ['red', 'green'])
const fireNationTeam = manaTeam(['fire-nation', 'ozai'], ['azula', 'blue'])

const styles = {
  pokemon: {
    find: pokemonTrack,
    pairs: [
      ...ordered([...Object.keys(pokemonThemes), NEUTRAL]),
      ...bothWays('mixed', [[fireTeam, waterTeam], [fireTeam, 'fire'], [waterTeam, 'metal']]),
      ...bothWays('character', [['caterpie', 'metapod'], ['butterfree', 'venomoth'], ['silcoon', fireTeam]]),
    ],
  },
  mana: {
    find: MANA.find,
    pairs: [
      ...ordered(Object.keys(manaThemes)),
      ...bothWays('mixed', [[blueTeam, 'blue'], [blueTeam, 'black+green'], [blueTeam, fireNationTeam]]),
      ...bothWays('character', [[fireNationTeam, 'fire-nation'], ['blue+azula', 'azula+red']]),
    ],
  },
}

export type TransitionStyle = keyof typeof styles
export const transitionStyles = Object.keys(styles) as TransitionStyle[]

export function* transitionMatrix(style: TransitionStyle) {
  const { find, pairs } = styles[style]
  const tracks = new Map([...new Set(pairs.flatMap(([outgoing, incoming]) => [outgoing, incoming]))]
    .map(theme => {
      const track = find(theme)
      if (!track) throw new Error(`Unknown ${style} theme ${theme}`)
      return [theme, track] as const
    }))

  for (const [outgoing, incoming, scope] of pairs) {
    const old = tracks.get(outgoing)!, next = tracks.get(incoming)!
    const same = !!old.tune && old.tune === next.tune
    for (let beat = 0; beat < old.len; beat++) {
      const entry = same ? beat : next.len - (MESH - beat % BAR)
      for (const mix of [0, 1] as const) {
        const route = same ? { kind: 'same' as const } : routeHandoff(old, next, beat, entry, mix)
        yield { style, scope, outgoing, incoming, old, next, beat, entry, mix, route }
      }
    }
  }
}

export function* transitionCsv(style: TransitionStyle) {
  for (const { scope, outgoing, incoming, beat, entry, mix, route } of transitionMatrix(style)) {
    const kind = route.kind
    const conflicts = kind === 'same' ? [] : route.conflicts ?? []
    const common = kind === 'common' ? route.note : undefined
    const resume = kind === 'same' ? undefined : route.resume
    yield [style, scope, outgoing, incoming, Math.floor(beat / BAR) + 1, beat, entry,
      mix ? 'combat' : 'calm', kind, common, resume, conflicts.join(' ')].join(',')
  }
}

if (import.meta.main) {
  console.log('style,scope,outgoing,incoming,outgoing_bar,outgoing_beat,incoming_entry,mode,route,common_midi,pitched_resume,conflicting_midi')
  for (const style of transitionStyles) {
    for (const row of transitionCsv(style)) console.log(row)
  }
}
