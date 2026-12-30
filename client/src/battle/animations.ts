import type { CardPose } from '../actionCam.ts'
import { ABILITIES } from './abilities.ts'
import { ATTACKS, tackle } from './attacks.ts'
import { bounds } from './moves.ts'
import { prop, put, Scene, targets } from './parts.ts'
import { TACKLE, type BattleKey } from '../../../shared/battle.ts'
import type { Cast, Definition, SoundName, Timeline } from './types.ts'

/** The sound that says what an animation is: played at its moment of contact, or its start. Each is different within attacks, and within abilities. */
export const MAIN: Record<BattleKey, SoundName> = {
  'RCL_001/Gnaw': 'crunch', 'RCL_002/Ram': 'knock', 'FST_003/Gust': 'flutter', 'RCL_003/Panic Poison': 'pop', 'RCL_003/Cutting Wind': 'whistle', 'DAA_001/Dizzying Poison': 'bubble', 'DAA_001/Blasting Wind': 'gale',
  'UNB_009/Radar Eyes': 'ping', 'UNB_009/Flop': 'slap', 'UNB_011/Assassin Flight': 'zip', 'UNB_011/Poison Powder': 'hiss', 'SIT_002/Miracle Powder': 'chime', 'SIT_002/Gust': 'airbeat',
  'RCL_001/Adaptive Evolution': 'shimmer', 'RCL_002/Adaptive Evolution': 'pop', 'FST_003/Tricolored Scales': 'rattle', 'UNB_177': 'dart', 'SSH_178': 'paper', 'SSH_165': 'tap', 'UNB_176': 'whisper', 'LOT_187': 'click', 'SSH_163': 'plume', 'TWM_143': 'rustle', 'SSH_183': 'slide', 'SSH_171': 'ratchet', 'RCL_170': 'breeze',
  [TACKLE]: 'thump',
}
/** Every key with its own definition. */
export const ANIMATIONS: Record<BattleKey, Definition> = { ...ATTACKS, ...ABILITIES, [TACKLE]: tackle }
/** How long the calm highlight lasts. */
export const CALM_MS = 900
const GLOW = '#fff0b8'

/** Reduced motion: no moving card and no bursts. Still glows on the source and on the places that were reached, which fade, with the main sound. */
export function calm(cast: Cast): Timeline {
  const s = new Scene(cast), missed = !!cast.action.missed
  const glow = (pose: CardPose) => s.add(prop('glow', GLOW, 0, CALM_MS, (k, out) => { put(out, pose.p.x, pose.p.y + 0.03, pose.p.z, pose.s * 1.05); return 0.7 * (1 - k) }))
  glow(cast.source)
  if (!missed) for (const t of targets(cast)) glow(s.see(t.pose))
  s.mark(0, missed ? 'swish' : MAIN[cast.action.key])
  return s.seal(CALM_MS)
}

/** The timeline of one action for this viewer. Misses say so with a swish, and never with contact. */
export function animate(cast: Cast): Timeline {
  if (cast.calm) return calm(cast)
  const tl = ANIMATIONS[cast.action.key](cast), all = targets(cast)
  // Every place reached stays in the picture, whichever way its animation drew it.
  tl.bounds.push(...bounds(all.map(t => t.pose)))
  if (cast.action.missed) { if (!tl.markers.some(m => m.sound === 'swish')) tl.markers.push({ at: 400, sound: 'swish' }) }
  else {
    // A prevented hit is a shield, whichever animation it is in.
    const pv = all.find(t => t.prevented)
    if (pv && !tl.markers.some(m => m.sound === 'shield')) {
      const c = pv.pose.p
      tl.props.push(prop('shield', '#9fe8ff', 300, 1000, (k, out) => { put(out, c.x, c.y + 0.04, c.z, 0.5 + 0.6 * k); return 1 - k }))
      tl.markers.push({ at: 300, sound: 'shield' })
    }
  }
  tl.markers.sort((a, b) => a.at - b.at)
  return tl
}
