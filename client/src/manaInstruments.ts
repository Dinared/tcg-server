import type { Player } from './music.ts'

// Keep short bow strokes separate so a rhythmic part retains its articulation.
export const families = {
  brass: ['tuba', 'horn', 'brass', 'trombone', 'trumpet'],
  wind: ['piccolo', 'oboe', 'clarinet', 'bassoon', 'flute', 'panflute', 'whistle', 'shakuhachi'],
  bowed: ['viola', 'strings', 'slow', 'violin', 'fiddle', 'tremolo', 'cello', 'contrabass'],
  short: ['stringsShort', 'celloShort', 'contrabassShort'],
  plucked: ['harp', 'pizzicato', 'guitar', 'dulcimer', 'overdrive', 'palm'],
  bass: ['bass', 'fingered'],
  voice: ['seh', 'fee', 'roh', 'choir', 'ooh'],
  organ: ['organ', 'drawbar'],
  mallet: ['piano', 'xylophone', 'bells', 'glockenspiel', 'marimba', 'kalimba', 'steel', 'vibraphone', 'celesta'],
  synth: ['glass', 'halo'],
  drums: ['drums'], timpani: ['timpani'],
} as const

type Family = keyof typeof families
type Roster = { [K in Family]: typeof families[K][number] }
const percussion = { drums: 'drums', timpani: 'timpani' } as const
// Every theme has a player for each family, even those absent from its own score.
export const rosters: Record<string, Roster> = {
  white: { ...percussion, brass: 'trumpet', wind: 'oboe', bowed: 'strings', short: 'stringsShort', plucked: 'harp', bass: 'bass', voice: 'choir', organ: 'organ', mallet: 'bells', synth: 'halo' },
  blue: { ...percussion, brass: 'horn', wind: 'flute', bowed: 'violin', short: 'stringsShort', plucked: 'pizzicato', bass: 'fingered', voice: 'ooh', organ: 'drawbar', mallet: 'celesta', synth: 'glass' },
  black: { ...percussion, brass: 'trombone', wind: 'bassoon', bowed: 'cello', short: 'contrabassShort', plucked: 'harp', bass: 'bass', voice: 'choir', organ: 'organ', mallet: 'bells', synth: 'glass' },
  red: { ...percussion, brass: 'brass', wind: 'whistle', bowed: 'fiddle', short: 'stringsShort', plucked: 'overdrive', bass: 'fingered', voice: 'choir', organ: 'drawbar', mallet: 'steel', synth: 'halo' },
  green: { ...percussion, brass: 'horn', wind: 'panflute', bowed: 'fiddle', short: 'celloShort', plucked: 'guitar', bass: 'fingered', voice: 'ooh', organ: 'organ', mallet: 'marimba', synth: 'halo' },
  colorless: { ...percussion, brass: 'trumpet', wind: 'clarinet', bowed: 'tremolo', short: 'stringsShort', plucked: 'pizzicato', bass: 'bass', voice: 'ooh', organ: 'drawbar', mallet: 'vibraphone', synth: 'glass' },
  sephiroth: { ...percussion, brass: 'horn', wind: 'clarinet', bowed: 'viola', short: 'stringsShort', plucked: 'harp', bass: 'bass', voice: 'choir', organ: 'organ', mallet: 'bells', synth: 'halo' },
  azula: { ...percussion, brass: 'horn', wind: 'shakuhachi', bowed: 'tremolo', short: 'celloShort', plucked: 'dulcimer', bass: 'fingered', voice: 'ooh', organ: 'drawbar', mallet: 'kalimba', synth: 'glass' },
  ozai: { ...percussion, brass: 'trombone', wind: 'bassoon', bowed: 'strings', short: 'contrabassShort', plucked: 'harp', bass: 'bass', voice: 'choir', organ: 'organ', mallet: 'bells', synth: 'halo' },
  'fire-nation': { ...percussion, brass: 'brass', wind: 'bassoon', bowed: 'cello', short: 'celloShort', plucked: 'pizzicato', bass: 'bass', voice: 'choir', organ: 'drawbar', mallet: 'bells', synth: 'halo' },
}

const lookup = new Map<string, Family>()
for (const family of Object.keys(families) as Family[]) for (const name of families[family]) lookup.set(name, family)

export function substitute(players: Player[], theme: string): Player[] {
  return players.map(p => {
    const family = lookup.get(p.of)
    if (!family) throw new Error(`Missing instrument family for ${p.of}`)
    return { ...p, of: rosters[theme][family] }
  })
}
