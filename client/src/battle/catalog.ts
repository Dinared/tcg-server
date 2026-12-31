import type { BattleKey } from '../../../shared/battle.ts'
import {
  assassin, blasting, bugCatching, charge, cutting, dizzying, flop, gnaw, gust, gustSit, hopping, incense, janine, koga, leafCurl, miracle, mist,
  netBall, panic, professor, radar, rod, shellSplit, switchTrails, tricolored, turffield,
} from './builders.ts'
import { PRESETS } from './presets.ts'
import type { BuiltDefinition } from './types.ts'

type AnyBuilder = (preset: never) => BuiltDefinition
/** Every key's reusable builder, by key. */
export const BUILDERS: Record<BattleKey, AnyBuilder> = {
  'RCL_001/Gnaw': gnaw, 'RCL_002/Ram': charge, 'FST_003/Gust': gust, 'RCL_003/Panic Poison': panic, 'RCL_003/Cutting Wind': cutting,
  'DAA_001/Dizzying Poison': dizzying, 'DAA_001/Blasting Wind': blasting, 'UNB_009/Radar Eyes': radar, 'UNB_009/Flop': flop,
  'UNB_011/Assassin Flight': assassin, 'UNB_011/Poison Powder': mist, 'SIT_002/Miracle Powder': miracle, 'SIT_002/Gust': gustSit,
  'RCL_001/Adaptive Evolution': leafCurl, 'RCL_002/Adaptive Evolution': shellSplit, 'FST_003/Tricolored Scales': tricolored, 'UNB_177': koga,
  'SSH_178': professor, 'SSH_165': hopping, 'UNB_176': janine, 'LOT_187': netBall, 'SSH_163': incense, 'TWM_143': bugCatching,
  'SSH_183': switchTrails, 'SSH_171': rod, 'RCL_170': turffield, Tackle: charge,
  'PAL_101/Fairy Wind': mist, 'ASR_028/Ram': charge,
}
/** The preset of each key, already frozen. */
export { PRESETS }
/** Builds the definition of a key, with the default preset or a temporary override. */
export function build(key: BattleKey, preset: object = PRESETS[key]): BuiltDefinition {
  const builder = BUILDERS[key]
  if (!builder) throw new Error(`no battle animation builder for ${key}`)
  return (builder as unknown as (p: object) => BuiltDefinition)(preset)
}
