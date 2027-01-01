import type { CardPose } from '../actionCam.ts'
import { ABILITIES } from './abilities.ts'
import { ATTACKS, MOVES, tackle } from './attacks.ts'
import { SHARED } from './authoring.ts'
import { bounds } from './moves.ts'
import { burstEnd, prop, put, Scene, targets } from './parts.ts'
import { FALLBACK, MOVE_KEYS, TACKLE, type BattleKey, type MoveName, type RegistryKey } from '../../../shared/battle.ts'
import { fallbackDefinition } from './fallback.ts'
import type { BuiltDefinition, Cast, Definition, SharedDefaults, SoundName, Timeline } from './types.ts'

/** The sound that says what an animation is: played at its moment of contact, or its start. Each is different within attacks, and within abilities. */
const MOVE_MAIN = Object.fromEntries(MOVE_KEYS.map(name => [name, name === TACKLE ? 'thump' : `move:${name}`])) as Record<MoveName, SoundName>
export const MAIN: Record<RegistryKey, SoundName> = {
  'RCL_001/Gnaw': 'crunch', 'RCL_002/Ram': 'knock', 'FST_003/Gust': 'flutter', 'RCL_003/Panic Poison': 'pop', 'RCL_003/Cutting Wind': 'whistle', 'DAA_001/Dizzying Poison': 'bubble', 'DAA_001/Blasting Wind': 'gale',
  'UNB_009/Radar Eyes': 'ping', 'UNB_009/Flop': 'slap', 'UNB_011/Assassin Flight': 'zip', 'UNB_011/Poison Powder': 'hiss', 'SIT_002/Miracle Powder': 'chime', 'SIT_002/Gust': 'airbeat',
  'RCL_001/Adaptive Evolution': 'shimmer', 'RCL_002/Adaptive Evolution': 'pop', 'FST_003/Tricolored Scales': 'rattle', 'UNB_177': 'dart', 'SSH_178': 'paper', 'SSH_165': 'tap', 'UNB_176': 'whisper', 'LOT_187': 'click', 'SSH_163': 'plume', 'TWM_143': 'rustle', 'SSH_183': 'slide', 'SSH_171': 'ratchet', 'RCL_170': 'breeze',
  'PAL_101/Fairy Wind': 'trill', 'ASR_028/Ram': 'rubber',
  'PAL_100/Collect': 'flick', 'PAL_100/Corkscrew Punch': 'snap', 'PAL_101/Scrap Pickup': 'clink', 'PAR_084/Alloy Aswing': 'clang',
  'PAL_104/Play Rough': 'bump', 'PAL_104/Pulverizing Press': 'smack', 'PAL_105/Special Hammer': 'bell', 'PAR_085/Crushing Blow': 'clank',
  'PAR_085/Alloyed Hammer': 'anvil', 'PAL_240/Big Hammer': 'slam', 'PAL_240/Pulverizing Press': 'crash', 'RCL_074/Shining Fingers': 'twinkle',
  'RCL_074/Magical Shot': 'plink', 'VIV_064/Magical Shot': 'pulse', 'SSH_129/Find a Friend': 'chirp', 'SSH_129/Crunch': 'grind',
  'PAF_036/Minor Errand-Running': 'patter', 'PAF_036/Spin Turn': 'whirl',
  'PGO_015/Water Gun': 'squeeze', 'PGO_016/Water Gun': 'spurt', 'PGO_016/Hydro Pump': 'rush', 'TEU_025/Hydro Tackle': 'wetthud', 'PGO_017/Hydro Pump': 'roar',
  'ASR_028/Spacing Out': 'bloop', 'EVS_025/Psybeam': 'buzz', 'EVS_025/Surf': 'swash', 'PGO_023/Ice Beam': 'crack', 'PGO_023/Surf': 'breaker',
  'OBF_157/Tail Snap': 'tick', 'ASC_151/Tail Snap': 'dart', 'SIT_131/Energy Hurricane': 'squall', 'UNM_151/Dragon Impact': 'rattle', 'PGO_049/Buster Tail': 'sweep',
  'SSP_134/Humming Charge': 'plume', 'SSP_134/Cotton Wings': 'breeze', 'MEW_131/Hop on My Back': 'rustle', 'MEW_131/Aqua Edge': 'splash', 'SSP_148/Disarming Voice': 'whisper',
  'PAL_105/Gather Materials': 'sweep', 'VIV_064/Lunar Blessing': 'glassy', 'TEU_025/Powerful Squall': 'squall', 'PGO_017/Vitality Spring': 'spring',
  'CRZ_141': 'rise', 'RCL_159': 'cleanse', 'SVI_175': 'riffle', 'SCR_133': 'sizzle', 'TEF_144': 'plop', 'CRE_140': 'glass',
  'PAL_171': 'brush', 'PAL_193': 'release', 'ASR_147': 'tinkle', 'CRZ_136': 'recede', 'BST_129': 'latch', 'RCL_156': 'slosh', 'GRI_120': 'trickle',
  'ASC_151/Evolutionary Guidance': 'chirp', 'EVS_106/Tempting Tune': 'whistle', 'UNM_151/Hurricane Charge': 'gale', 'SIT_159': 'chime', 'EVS_144': 'twinkle',
  ...MOVE_MAIN,
}
/** Every key with its own definition. */
export const ANIMATIONS: Record<RegistryKey, Definition> = { ...ATTACKS, ...MOVES, ...ABILITIES, [TACKLE]: tackle }
/** How long the calm highlight lasts. */
export const CALM_MS = SHARED.calm.ms

/** Reduced motion: no moving card and no bursts. Still glows on the source and on the places that were reached, which fade, with the main sound. */
export function calm(cast: Cast, shared: SharedDefaults = SHARED, main?: SoundName): Timeline {
  const s = new Scene(cast, shared), missed = !!cast.action.missed, cfg = shared.calm
  const glow = (pose: CardPose) => s.add(prop('glow', cfg.color, 0, cfg.ms, (k, out) => { put(out, pose.p.x, pose.p.y + 0.03, pose.p.z, pose.s * cfg.size); return cfg.opacity * (1 - k) }))
  glow(cast.source)
  if (!missed) for (const t of targets(cast)) glow(s.see(t.pose))
  s.mark(0, missed ? shared.miss.sound : main ?? MAIN[cast.action.key as RegistryKey])
  return s.seal(cfg.ms)
}

/** Recomputes the sorted markers and duration after every part has been added, never shortening below a second. */
export function finalize(tl: Timeline, shared: SharedDefaults = SHARED): Timeline {
  tl.markers.sort((a, b) => a.at - b.at)
  let end = 0
  for (const m of tl.motions) end = Math.max(end, m.to)
  for (const p of tl.props) end = Math.max(end, p.to)
  for (const k of tl.markers) end = Math.max(end, k.at + burstEnd(k.burst))
  tl.length = Math.max(tl.length, Math.max(1000, Math.ceil(end)), 1000)
  void shared
  return tl
}

/** The timeline of one action for this viewer. Misses say so with a swish, and never with contact. */
export function animate(cast: Cast, definition?: Definition): Timeline {
  const key = cast.action.key
  const def = definition ?? (key === FALLBACK ? fallbackDefinition(cast) : ANIMATIONS[key as RegistryKey])
  const built = def as BuiltDefinition
  const shared = built.shared ?? SHARED
  if (cast.calm) return calm(cast, shared, built.main ?? MAIN[key as RegistryKey])
  const tl = def(cast), all = targets(cast)
  // Every place reached stays in the picture, whichever way its animation drew it.
  tl.bounds.push(...bounds(all.map(t => t.pose)))
  if (cast.action.missed) { if (!tl.markers.some(m => m.sound === shared.miss.sound)) tl.markers.push({ at: shared.miss.fallbackAt, sound: shared.miss.sound }) }
  else {
    // A prevented hit is a shield, whichever animation it is in.
    const pv = all.find(t => t.prevented), fs = shared.fallbackShield
    if (pv && !tl.markers.some(m => m.sound === fs.sound)) {
      const c = pv.pose.p
      tl.props.push(prop('shield', fs.color, fs.at, fs.at + fs.durationMs, (k, out) => { put(out, c.x, c.y + 0.04, c.z, fs.r0 + (fs.r1 - fs.r0) * k); return 1 - k }))
      tl.markers.push({ at: fs.at, sound: fs.sound })
    }
  }
  return finalize(tl, shared)
}
