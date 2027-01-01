import { MOVE_KEYS, type MoveName } from '../../../shared/battle.ts'
import { build } from './catalog.ts'

export { FAIRY_MIST_EXAMPLE, MIST_POISON, varyMist } from './presets.ts'
export { buildMist, mist } from './builders.ts'

/** Lift, settle, pull back, charge, one thump at contact, then bounce back to the slot. Any card. */
export const tackle = build('Tackle')
/** Every shared attack name, each with its own family, palette and sound. */
export const MOVES = Object.fromEntries(MOVE_KEYS.map(name => [name, build(name)])) as Record<MoveName, ReturnType<typeof build>>
/** The attacks of the deck, by key. */
export const ATTACKS = {
  'RCL_001/Gnaw': build('RCL_001/Gnaw'), 'RCL_002/Ram': build('RCL_002/Ram'), 'FST_003/Gust': build('FST_003/Gust'), 'RCL_003/Panic Poison': build('RCL_003/Panic Poison'),
  'RCL_003/Cutting Wind': build('RCL_003/Cutting Wind'), 'DAA_001/Dizzying Poison': build('DAA_001/Dizzying Poison'), 'DAA_001/Blasting Wind': build('DAA_001/Blasting Wind'),
  'UNB_009/Radar Eyes': build('UNB_009/Radar Eyes'), 'UNB_009/Flop': build('UNB_009/Flop'), 'UNB_011/Assassin Flight': build('UNB_011/Assassin Flight'),
  'UNB_011/Poison Powder': build('UNB_011/Poison Powder'), 'SIT_002/Miracle Powder': build('SIT_002/Miracle Powder'), 'SIT_002/Gust': build('SIT_002/Gust'),
  'PAL_101/Fairy Wind': build('PAL_101/Fairy Wind'), 'ASR_028/Ram': build('ASR_028/Ram'),
  'PAL_100/Collect': build('PAL_100/Collect'), 'PAL_100/Corkscrew Punch': build('PAL_100/Corkscrew Punch'), 'PAL_101/Scrap Pickup': build('PAL_101/Scrap Pickup'),
  'PAR_084/Alloy Aswing': build('PAR_084/Alloy Aswing'), 'PAL_104/Play Rough': build('PAL_104/Play Rough'), 'PAL_104/Pulverizing Press': build('PAL_104/Pulverizing Press'),
  'PAL_105/Special Hammer': build('PAL_105/Special Hammer'), 'PAR_085/Crushing Blow': build('PAR_085/Crushing Blow'), 'PAR_085/Alloyed Hammer': build('PAR_085/Alloyed Hammer'),
  'PAL_240/Big Hammer': build('PAL_240/Big Hammer'), 'PAL_240/Pulverizing Press': build('PAL_240/Pulverizing Press'), 'RCL_074/Shining Fingers': build('RCL_074/Shining Fingers'),
  'RCL_074/Magical Shot': build('RCL_074/Magical Shot'), 'VIV_064/Magical Shot': build('VIV_064/Magical Shot'), 'SSH_129/Find a Friend': build('SSH_129/Find a Friend'),
  'SSH_129/Crunch': build('SSH_129/Crunch'), 'PAF_036/Minor Errand-Running': build('PAF_036/Minor Errand-Running'), 'PAF_036/Spin Turn': build('PAF_036/Spin Turn'),
  'PGO_015/Water Gun': build('PGO_015/Water Gun'), 'PGO_016/Water Gun': build('PGO_016/Water Gun'), 'PGO_016/Hydro Pump': build('PGO_016/Hydro Pump'),
  'TEU_025/Hydro Tackle': build('TEU_025/Hydro Tackle'), 'PGO_017/Hydro Pump': build('PGO_017/Hydro Pump'), 'ASR_028/Spacing Out': build('ASR_028/Spacing Out'),
  'EVS_025/Psybeam': build('EVS_025/Psybeam'), 'EVS_025/Surf': build('EVS_025/Surf'), 'PGO_023/Ice Beam': build('PGO_023/Ice Beam'), 'PGO_023/Surf': build('PGO_023/Surf'),
  'OBF_157/Tail Snap': build('OBF_157/Tail Snap'), 'ASC_151/Tail Snap': build('ASC_151/Tail Snap'), 'SIT_131/Energy Hurricane': build('SIT_131/Energy Hurricane'),
  'UNM_151/Dragon Impact': build('UNM_151/Dragon Impact'), 'PGO_049/Buster Tail': build('PGO_049/Buster Tail'), 'SSP_134/Humming Charge': build('SSP_134/Humming Charge'),
  'SSP_134/Cotton Wings': build('SSP_134/Cotton Wings'), 'MEW_131/Hop on My Back': build('MEW_131/Hop on My Back'), 'MEW_131/Aqua Edge': build('MEW_131/Aqua Edge'),
  'SSP_148/Disarming Voice': build('SSP_148/Disarming Voice'),
}
