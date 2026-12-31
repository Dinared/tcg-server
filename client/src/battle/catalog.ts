import { MOVE_KEYS, TACKLE, type MoveName, type RegistryKey } from '../../../shared/battle.ts'
import { deepFreeze } from './authoring.ts'
import {
  assassin, attachFlow, benchBounce, blasting, bugCatching, cardFlow, cardLift, charge, cutting, dizzying, dustBump, evolveBands, fanFlow, flop, gather, gnaw, gust, gustSit, hammerPress,
  hammerSwing, helixJab, hopping, hydroTackle, incense, janine, jaws, koga, leafCurl, miracle, mist, netBall, panic, prismGather, professor, radar, ray, recovery, ribbonFlow, rod,
  scanSearch, shellSplit, spacingOut, spinTurn, splitSparks, stadiumBench, starShot, status, surfWave, switchTrails, tricolored, turffield, waterJet,
} from './builders.ts'
import { MOVE_BUILDERS, MOVE_PRESETS, accentedMovePreset } from './movePresets.ts'
import { PRESETS as BASE_PRESETS } from './presets.ts'
import type { BuiltDefinition, Cast } from './types.ts'

type AnyBuilder = (preset: never) => BuiltDefinition
/** Every key's reusable builder, by key. */
export const BUILDERS: Record<RegistryKey, AnyBuilder> = {
  'RCL_001/Gnaw': gnaw, 'RCL_002/Ram': charge, 'FST_003/Gust': gust, 'RCL_003/Panic Poison': panic, 'RCL_003/Cutting Wind': cutting,
  'DAA_001/Dizzying Poison': dizzying, 'DAA_001/Blasting Wind': blasting, 'UNB_009/Radar Eyes': radar, 'UNB_009/Flop': flop,
  'UNB_011/Assassin Flight': assassin, 'UNB_011/Poison Powder': mist, 'SIT_002/Miracle Powder': miracle, 'SIT_002/Gust': gustSit,
  'RCL_001/Adaptive Evolution': leafCurl, 'RCL_002/Adaptive Evolution': shellSplit, 'FST_003/Tricolored Scales': tricolored, 'UNB_177': koga,
  'SSH_178': professor, 'SSH_165': hopping, 'UNB_176': janine, 'LOT_187': netBall, 'SSH_163': incense, 'TWM_143': bugCatching,
  'SSH_183': switchTrails, 'SSH_171': rod, 'RCL_170': turffield,
  'PAL_100/Collect': cardLift, 'PAL_100/Corkscrew Punch': helixJab, 'PAL_101/Scrap Pickup': cardLift, 'PAL_101/Fairy Wind': mist, 'PAR_084/Alloy Aswing': hammerSwing,
  'PAL_104/Play Rough': dustBump, 'PAL_104/Pulverizing Press': hammerPress, 'PAL_105/Special Hammer': hammerPress, 'PAR_085/Crushing Blow': hammerPress,
  'PAR_085/Alloyed Hammer': hammerSwing, 'PAL_240/Big Hammer': hammerPress, 'PAL_240/Pulverizing Press': hammerPress, 'RCL_074/Shining Fingers': starShot,
  'RCL_074/Magical Shot': starShot, 'VIV_064/Magical Shot': starShot, 'SSH_129/Find a Friend': scanSearch, 'SSH_129/Crunch': jaws,
  'PAF_036/Minor Errand-Running': scanSearch, 'PAF_036/Spin Turn': spinTurn, 'ASR_028/Ram': charge,
  'PGO_015/Water Gun': waterJet, 'PGO_016/Water Gun': waterJet, 'PGO_016/Hydro Pump': waterJet, 'TEU_025/Hydro Tackle': hydroTackle,
  'PGO_017/Hydro Pump': waterJet, 'ASR_028/Spacing Out': spacingOut, 'EVS_025/Psybeam': ray, 'EVS_025/Surf': surfWave,
  'PGO_023/Ice Beam': ray, 'PGO_023/Surf': surfWave,
  'OBF_157/Tail Snap': cutting, 'ASC_151/Tail Snap': cutting, 'SIT_131/Energy Hurricane': gust, 'UNM_151/Dragon Impact': jaws, 'PGO_049/Buster Tail': cutting,
  'SSP_134/Humming Charge': attachFlow, 'SSP_134/Cotton Wings': gust, 'MEW_131/Hop on My Back': scanSearch, 'MEW_131/Aqua Edge': waterJet, 'SSP_148/Disarming Voice': status,
  'PAL_105/Gather Materials': gather, 'VIV_064/Lunar Blessing': recovery, 'TEU_025/Powerful Squall': attachFlow, 'PGO_017/Vitality Spring': attachFlow,
  'CRZ_141': evolveBands, 'RCL_159': recovery, 'SVI_175': fanFlow, 'SCR_133': splitSparks, 'TEF_144': benchBounce, 'CRE_140': prismGather,
  'PAL_171': stadiumBench, 'PAL_193': recovery, 'ASR_147': ribbonFlow, 'CRZ_136': cardFlow, 'BST_129': cardFlow, 'RCL_156': cardFlow, 'GRI_120': stadiumBench,
  'ASC_151/Evolutionary Guidance': scanSearch, 'EVS_106/Tempting Tune': incense, 'UNM_151/Hurricane Charge': attachFlow, 'SIT_159': fanFlow, 'EVS_144': recovery,
  ...MOVE_BUILDERS,
}
/** The preset of each key, already frozen. */
export const PRESETS: Record<RegistryKey, object> = deepFreeze({ ...BASE_PRESETS, ...MOVE_PRESETS })
const ACCENTED: ReadonlySet<string> = new Set(MOVE_KEYS.filter(name => name !== TACKLE))
const accentCache = new Map<string, BuiltDefinition>()
/** A lazily built variant of a shared move's definition for one accent token, cached, or undefined for an unknown token. */
function accented(key: MoveName, preset: object, token: string): BuiltDefinition | undefined {
  const id = `${key}\n${token}`, hit = accentCache.get(id)
  if (hit) return hit
  const variant = accentedMovePreset(key, token)
  if (!variant) return undefined
  const built = (BUILDERS[key] as unknown as (p: object) => BuiltDefinition)(variant)
  accentCache.set(id, built)
  return built
}
/** Builds the definition of a key, with the default preset or a temporary override. Shared moves take the action's type accent. */
export function build(key: RegistryKey, preset: object = PRESETS[key]): BuiltDefinition {
  const builder = BUILDERS[key]
  if (!builder) throw new Error(`no battle animation builder for ${key}`)
  const base = (builder as unknown as (p: object) => BuiltDefinition)(preset)
  if (!ACCENTED.has(key) || preset !== PRESETS[key]) return base
  const definition = ((cast: Cast) => {
    const token = cast.action.accent
    if (token) {
      const variant = accented(key as MoveName, preset, token)
      if (variant) return variant(cast)
    }
    return base(cast)
  }) as BuiltDefinition
  return Object.assign(definition, { shared: base.shared })
}
