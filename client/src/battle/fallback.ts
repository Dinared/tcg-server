import type { BattleOutcome } from '../../../shared/battle.ts'
import { vary, type HexColor } from './authoring.ts'
import {
  attachFlow, benchBounce, cardFlow, cardLift, evolveBands, fanFlow, gather, incense, prismGather, recovery, ribbonFlow, scanSearch, stadiumBench, status, switchTrails,
} from './builders.ts'
import type { MoveFamily, MoveSpec } from './moveCatalog.ts'
import { moveVariant } from './moveCatalog.ts'
import { accentColour, fallbackMove } from './movePresets.ts'
import {
  BROOKLET_HILL, BUDDY_POFFIN, COLLECT, DISARMING_VOICE, EVOLUTION_INCENSE, FIND_A_FRIEND, FOG_CRYSTAL, FULL_HEAL, GATHER_MATERIALS, IRIDA, JACQ, NESSA,
  POWERFUL_SQUALL, RARE_CANDY, SWITCH, VITALITY_SPRING,
} from './presets.ts'
import type { BuiltDefinition, Cast, SoundName } from './types.ts'

type AnyBuilder = (preset: never) => BuiltDefinition
type Palette = readonly [HexColor, HexColor]
const PALETTES = {
  water: ['#6fb3e6', '#bfe8ff'], fire: ['#e8795a', '#ffd08a'], grass: ['#8cc66b', '#d6f0a0'], electric: ['#f2d35c', '#ffe9a0'],
  psychic: ['#b98ad0', '#e0b3ff'], fighting: ['#cf9560', '#ffd4c0'], dark: ['#6d7487', '#9aa3b8'], metal: ['#b4bcc4', '#e8eef4'],
  dragon: ['#c9a26b', '#9fe6d8'], fairy: ['#f2a6c8', '#ffd6ef'], ice: ['#a8e8ff', '#e8fbff'], ground: ['#c9b58a', '#a9b4c0'],
  bug: ['#9fd86a', '#d0e8a0'], ghost: ['#9a7cff', '#c8b8ff'], normal: ['#d8d4c8', '#e8e0d0'],
} as const satisfies Record<string, Palette>
type PaletteName = keyof typeof PALETTES

const spec = (family: MoveFamily, palette: PaletteName, extra: Partial<MoveSpec> = {}): MoveSpec => {
  const [color, rim] = PALETTES[palette]
  return { family, color, rim, ...extra }
}
const FAMILY_CYCLE: readonly MoveFamily[] = ['charge', 'claw', 'press', 'jab', 'orb', 'ray', 'gust', 'star']
const PALETTE_CYCLE: readonly PaletteName[] = ['normal', 'psychic', 'fighting', 'dark', 'grass', 'water', 'fire', 'electric']
const pick = <T>(list: readonly T[], v: number): T => list[Math.floor(v * list.length) % list.length]!

/** Chooses an existing attack family and palette from an attack name, so a card with no key of its own reuses one. */
export function classifyMove(name: string): MoveSpec {
  const n = name.toLowerCase(), v = moveVariant(name)
  const condition = (): Partial<MoveSpec> => {
    if (/poison|toxic|venom/.test(n)) return { condition: 'poisoned' }
    if (/sleep|hypno|yawn|spore|lullaby|sing\b/.test(n)) return { condition: 'asleep' }
    if (/confus|supersonic|swagger|flatter|teeter/.test(n)) return { condition: 'confused' }
    if (/paraly|thunder wave|stun spore|glare|stun/.test(n)) return { condition: 'paralyzed' }
    if (/burn/.test(n)) return { condition: 'burned' }
    return {}
  }
  if (/recover|heal|rest\b|refresh|nurse|wish|moonlight|synthesis|morning sun|ingrain/.test(n)) return spec('recover', 'grass', condition())
  if (/gaze|glare|song|sing\b|voice|tune|howl|roar|screech|wail|echo|spore|powder|scent|aroma|charm|attract|taunt|torment|encore|disable|amnesia|leer|growl|yawn|hypnosis|supersonic|confuse|stun|paralyz|poison gas|toxic|sleep|swagger|flatter/.test(n)) {
    const targeted = !/harden|withdraw|agility|focus energy|meditate|nasty plot|calm mind|swords dance|belly drum|endure|defense curl|minimize|double team|barrier/.test(n)
    return spec('status', /electric|thunder|paraly/.test(n) ? 'electric' : /fire|burn/.test(n) ? 'fire' : /poison|toxic/.test(n) ? 'ghost' : 'psychic', { targeted, ...condition() })
  }
  if (/bite|fang|gnaw|crunch|chomp|jaw|maw/.test(n)) return spec('jaws', 'dark')
  if (/claw|slash|scratch|\bcut\b|scissor|rake|rend|scythe/.test(n)) return spec('claw', 'dark')
  if (/wing|gust|wind|flutter|tornado|cyclone|\bair\b|feather|gale|tempest/.test(n)) return spec('gust', 'ice')
  if (/water|aqua|hydro|surf|wave|tide|bubble|splash|rain|geyser|spring|whirlpool|torrent|flood|\bsea\b|ocean|dive|steam/.test(n)) return spec(v > 0.5 ? 'wave' : 'waterJet', 'water')
  if (/fire|flame|ember|flare|blaze|scorch|magma|lava|inferno|pyro|torch|combust|\bheat\b/.test(n)) return spec(/thrower|breath|stream|jet|blast/.test(n) ? 'flameJet' : 'fireBurst', 'fire')
  if (/leaf|vine|seed|absorb|drain|leech|bloom|petal|solar/.test(n)) return spec(/drain|absorb|leech/.test(n) ? 'drain' : 'leaf', 'grass')
  if (/thunder|lightning|spark|zap|bolt|shock|static|electro|volt|discharge/.test(n)) return spec('ray', 'electric')
  if (/ice\b|frost|freeze|blizzard|snow|cold|chill|icy/.test(n)) return spec(v > 0.5 ? 'wave' : 'ray', 'ice')
  if (/psych|psy\b|mind|tele|dream|mesmer|psybeam|psyshot|psybolt|future sight|extrasensory/.test(n)) return spec('ray', 'psychic')
  if (/beam|ray|laser|prism|signal/.test(n)) return spec('ray', 'psychic')
  if (/punch|kick|jab|slap|chop|karate|comet|brick|knuckle|blow|strike|beat|hook|knee|elbow/.test(n)) return spec('jab', 'fighting')
  if (/press|slam|stomp|smash|crush|impact|hammer|heavy|drop|\bland\b|boulder|earthquake|tumble|weight/.test(n)) return spec('press', 'ground')
  if (/roll|spin|wheel|tumble/.test(n)) return spec('roll', 'normal')
  if (/tackle|ram\b|charge|rush|dash|\brun\b|\bfly\b|streak|blitz|sprint|skull|headbutt|take down|double-edge|wild|reckless|barge/.test(n)) return spec('charge', 'normal')
  if (/orb|ball|sphere|bomb|meteor|rock|stone|shot|pellet|bullet/.test(n)) return spec(v > 0.5 ? 'star' : 'orb', 'ground')
  if (/star|swift|shining|twinkle|sparkle|glitter|magical|fairy|moon/.test(n)) return spec('star', 'fairy')
  if (/sand|dust|mud|smoke|powder/.test(n)) return spec('dust', 'ground')
  if (/draw|card|deck|search|find|look|scan|call|summon|fetch|recall/.test(n)) return spec(/draw|card/.test(n) ? 'cards' : /bench|call|summon/.test(n) ? 'bench' : 'search', 'normal')
  if (/flop|struggle|thrash/.test(n)) return spec('flop', 'water')
  return spec(pick(FAMILY_CYCLE, v), pick(PALETTE_CYCLE, moveVariant(`${name}#`)))
}

/** The existing effect builders and presets that a line without a key of its own can reuse. */
type EffectFamily = 'attachRain' | 'attachArcs' | 'recovery' | 'evolveBands' | 'switchTrails' | 'stadiumBench' | 'benchBounce' | 'gather' | 'cardFlow' | 'scanSearch' | 'fanFlow' | 'statusTarget' | 'statusSelf' | 'incense' | 'prismGather' | 'ribbonFlow' | 'cardLift'
const EFFECT_CYCLE: readonly EffectFamily[] = ['incense', 'prismGather', 'ribbonFlow', 'cardLift', 'statusSelf']
const clouds = (n: number, accent: HexColor | undefined, fallback: readonly string[]): { color: HexColor }[] => Array.from({ length: n }, (_, i) => ({ color: accent ?? fallback[i % fallback.length] as HexColor }))
const EFFECT_DEFS: Record<EffectFamily, { builder: AnyBuilder; main: SoundName; preset: (accent: HexColor | undefined) => object }> = {
  attachRain: {
    builder: attachFlow, main: 'squall', preset: a => vary(POWERFUL_SQUALL, { rain: { color: a ?? '#bfe8ff' }, drops: { color: a ?? '#bfe8ff' }, land: { color: a ?? '#8fd4f4' } }),
  },
  attachArcs: {
    builder: attachFlow, main: 'spring', preset: a => vary(VITALITY_SPRING, { arcs: { color: a ?? '#9fe4ff' }, pops: { color: a ?? '#e8fbff' }, land: { color: a ?? '#8ff0ff' } }),
  },
  recovery: {
    builder: recovery, main: 'cleanse', preset: a => vary(FULL_HEAL, { sweep: { color: a ?? '#e8fbff' }, heal: { color: a ?? '#b8f5d0' }, cure: { color: a ?? '#c8f6ff' } }),
  },
  evolveBands: {
    builder: evolveBands, main: 'rise', preset: a => vary(RARE_CANDY, { bands: [{ color: a ?? '#ffe9a8' }, { color: a ?? '#ffb86a' }] }),
  },
  switchTrails: {
    builder: switchTrails, main: 'slide', preset: a => vary(SWITCH, { trails: [{ color: a ?? '#9fd8ff' }, { color: a ?? '#c8ecff' }] }),
  },
  stadiumBench: {
    builder: stadiumBench, main: 'trickle', preset: a => vary(BROOKLET_HILL, { trail: { color: a ?? '#6fd0ff' }, motes: { color: a ?? '#c8f4ff' }, land: { color: a ?? '#8ff0ff' } }),
  },
  benchBounce: {
    builder: benchBounce, main: 'plop', preset: a => vary(BUDDY_POFFIN, { crumbs: { color: a ?? '#f0d8a8' }, land: { color: a ?? '#ffe8b8' } }),
  },
  gather: {
    builder: gather, main: 'sweep', preset: a => vary(GATHER_MATERIALS, { sweep: { color: a ?? '#f6eed8' } }),
  },
  cardFlow: {
    builder: cardFlow, main: 'recede', preset: a => vary(NESSA, { wash: { color: a ?? '#4fb8e8' } }),
  },
  scanSearch: {
    builder: scanSearch, main: 'chirp', preset: a => vary(FIND_A_FRIEND, { scan: { color: a ?? '#dff6ff' }, ring: { color: a ?? '#9fe8ff' }, sparkle: { color: a ?? '#fffbe0' } }),
  },
  fanFlow: {
    builder: fanFlow, main: 'riffle', preset: a => vary(JACQ, { fan: { rim: a ?? '#9a5566' }, sparkle: { color: a ?? '#fffbe0' } }),
  },
  statusTarget: {
    builder: status, main: 'shimmer', preset: a => vary(DISARMING_VOICE, { targeted: true, sounds: { launch: { sound: 'shimmer', atMs: 0 } }, swirl: { color: a ?? '#ffc8e8' }, ring: { color: a ?? '#e0b3ff' }, glow: { color: a ?? '#ffc8e8' }, contact: { sound: 'shimmer' } }),
  },
  statusSelf: {
    builder: status, main: 'shimmer', preset: a => vary(DISARMING_VOICE, { targeted: false, sounds: { launch: { sound: 'shimmer', atMs: 0 } }, swirl: { color: a ?? '#ffc8e8' }, ring: { color: a ?? '#e0b3ff' }, glow: { color: a ?? '#ffc8e8' }, contact: { sound: 'shimmer' } }),
  },
  incense: {
    builder: incense, main: 'plume', preset: a => vary(EVOLUTION_INCENSE, { clouds: clouds(5, a, ['#d6f2e0', '#c8e8d4']) }),
  },
  prismGather: {
    builder: prismGather, main: 'glass', preset: a => vary(FOG_CRYSTAL, { clouds: clouds(3, a, ['#b07cff', '#8d5cff', '#d0b8ff']), prism: { color: a ?? '#e8dcff', rim: a ?? '#8d5cff' } }),
  },
  ribbonFlow: {
    builder: ribbonFlow, main: 'tinkle', preset: a => vary(IRIDA, { ribbon: { color: a ?? '#8fd8ff' }, sparkle: { color: a ?? '#e8fbff' } }),
  },
  cardLift: {
    builder: cardLift, main: 'flick', preset: a => vary(COLLECT, { flick: { color: a ?? '#f6eed8' } }),
  },
}

const cueText = (cast: Cast): string => `${cast.action.cue?.title ?? ''} ${cast.action.cue?.text ?? ''}`.toLowerCase()
const effectFamily = (cast: Cast): EffectFamily => {
  const outs = cast.action.outcomes, text = cueText(cast), has = (what: BattleOutcome['what']) => outs.some(o => o.what === what)
  if (has('attach')) return outs.some(o => o.what === 'attach' && o.from?.at === 'zone' && /deck/i.test(o.from.zone)) ? 'attachRain' : 'attachArcs'
  if (has('recovery')) return 'recovery'
  if (has('evolve')) return 'evolveBands'
  if (has('switch')) return 'switchTrails'
  if (has('bench')) return /stadium/.test(text) || cast.action.source.at === 'zone' ? 'stadiumBench' : 'benchBounce'
  if (has('cards')) {
    if (outs.some(o => o.what === 'cards' && o.from.at === 'zone' && /hand/i.test(o.from.zone) && o.to.at === 'zone' && /discard/i.test(o.to.zone))) return 'gather'
    if (/evolution|evolve/.test(text)) return 'fanFlow'
    if (/discard/.test(text)) return 'cardFlow'
    if (/search|deck|look at the top|reveal/.test(text)) return 'scanSearch'
    return 'cardFlow'
  }
  if (/heal|recover|remove .*damage|cure|\brest\b/.test(text)) return 'recovery'
  if (/attach/.test(text)) return /deck/.test(text) ? 'attachRain' : 'attachArcs'
  if (/evolve/.test(text)) return 'evolveBands'
  if (/switch/.test(text)) return 'switchTrails'
  if (/draw/.test(text)) return 'cardFlow'
  if (/discard/.test(text)) return 'gather'
  if (/search|look at the top|shuffle|deck/.test(text)) return 'scanSearch'
  if (/poison|burn|confus|asleep|paralyz|condition|damage counter|put .*counter/.test(text)) return 'statusTarget'
  if (/opponent|defending/.test(text)) return 'statusTarget'
  const v = moveVariant(`${cast.action.cue?.name ?? ''} ${cast.action.cue?.title ?? ''} ${cast.action.cue?.text ?? ''}`)
  return EFFECT_CYCLE[Math.floor(v * EFFECT_CYCLE.length) % EFFECT_CYCLE.length]!
}

const attackCache = new Map<string, { definition: BuiltDefinition; main: SoundName }>()
const effectCache = new Map<string, { definition: BuiltDefinition; main: SoundName }>()

/** A definition for an attack with no key of its own, from its name and printed type. */
function attackDefinition(cast: Cast): BuiltDefinition {
  const cue = cast.action.cue, name = cue?.title || cue?.name || '', token = cast.action.accent
  const id = `${name}\n${token ?? ''}`, hit = attackCache.get(id)
  if (hit) return hit.definition
  const built = fallbackMove(name, classifyMove(name), token)
  attackCache.set(id, built)
  return built.definition
}

/** A definition for an ability, Trainer or Stadium with no key of its own, from its outcomes, text and printed type. */
function effectDefinition(cast: Cast): BuiltDefinition {
  const family = effectFamily(cast), accent = accentFrom(cast), id = `${family}\n${accent ?? ''}`, hit = effectCache.get(id)
  if (hit) return hit.definition
  const entry = EFFECT_DEFS[family], preset = entry.preset(accent)
  const built = Object.assign((entry.builder as unknown as (p: object) => BuiltDefinition)(preset), { main: entry.main })
  const result = { definition: built, main: entry.main }
  effectCache.set(id, result)
  return built
}

function accentFrom(cast: Cast): HexColor | undefined {
  return accentColour(cast.action.accent)
}

/** A definition for any line that has no animation key of its own. */
export function fallbackDefinition(cast: Cast): BuiltDefinition {
  return cast.action.cue?.kind === 'attack' ? attackDefinition(cast) : effectDefinition(cast)
}
