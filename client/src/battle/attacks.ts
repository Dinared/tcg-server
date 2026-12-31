import { build } from './catalog.ts'

export { FAIRY_MIST_EXAMPLE, MIST_POISON, varyMist } from './presets.ts'
export { buildMist, mist } from './builders.ts'

/** Lift, settle, pull back, charge, one thump at contact, then bounce back to the slot. Any card. */
export const tackle = build('Tackle')
/** The attacks of the deck, by key. */
export const ATTACKS = {
  'RCL_001/Gnaw': build('RCL_001/Gnaw'), 'RCL_002/Ram': build('RCL_002/Ram'), 'FST_003/Gust': build('FST_003/Gust'), 'RCL_003/Panic Poison': build('RCL_003/Panic Poison'),
  'RCL_003/Cutting Wind': build('RCL_003/Cutting Wind'), 'DAA_001/Dizzying Poison': build('DAA_001/Dizzying Poison'), 'DAA_001/Blasting Wind': build('DAA_001/Blasting Wind'),
  'UNB_009/Radar Eyes': build('UNB_009/Radar Eyes'), 'UNB_009/Flop': build('UNB_009/Flop'), 'UNB_011/Assassin Flight': build('UNB_011/Assassin Flight'),
  'UNB_011/Poison Powder': build('UNB_011/Poison Powder'), 'SIT_002/Miracle Powder': build('SIT_002/Miracle Powder'), 'SIT_002/Gust': build('SIT_002/Gust'),
  'PAL_101/Fairy Wind': build('PAL_101/Fairy Wind'), 'ASR_028/Ram': build('ASR_028/Ram'),
}
