import type { ActionCue } from './messages.ts'
import type { CardFront } from './types.ts'

/** Attacks, by the printing and the name of the line. */
export const ATTACK_KEYS = [
  'RCL_001/Gnaw', 'RCL_002/Ram', 'FST_003/Gust', 'RCL_003/Panic Poison', 'RCL_003/Cutting Wind', 'DAA_001/Dizzying Poison', 'DAA_001/Blasting Wind',
  'UNB_009/Radar Eyes', 'UNB_009/Flop', 'UNB_011/Assassin Flight', 'UNB_011/Poison Powder', 'SIT_002/Miracle Powder', 'SIT_002/Gust',
  'PAL_100/Collect', 'PAL_100/Corkscrew Punch', 'PAL_101/Scrap Pickup', 'PAL_101/Fairy Wind', 'PAR_084/Alloy Aswing', 'PAL_104/Play Rough', 'PAL_104/Pulverizing Press',
  'PAL_105/Special Hammer', 'PAR_085/Crushing Blow', 'PAR_085/Alloyed Hammer', 'PAL_240/Big Hammer', 'PAL_240/Pulverizing Press', 'RCL_074/Shining Fingers',
  'RCL_074/Magical Shot', 'VIV_064/Magical Shot', 'SSH_129/Find a Friend', 'SSH_129/Crunch', 'PAF_036/Minor Errand-Running', 'PAF_036/Spin Turn', 'ASR_028/Ram',
  'PGO_015/Water Gun', 'PGO_016/Water Gun', 'PGO_016/Hydro Pump', 'TEU_025/Hydro Tackle', 'PGO_017/Hydro Pump', 'ASR_028/Spacing Out',
  'EVS_025/Psybeam', 'EVS_025/Surf', 'PGO_023/Ice Beam', 'PGO_023/Surf',
] as const
/** Abilities, Trainers and Stadiums. Those without a named line go by their printing alone. */
export const EFFECT_KEYS = [
  'RCL_001/Adaptive Evolution', 'RCL_002/Adaptive Evolution', 'FST_003/Tricolored Scales', 'UNB_177', 'SSH_178', 'SSH_165', 'UNB_176', 'LOT_187',
  'SSH_163', 'TWM_143', 'SSH_183', 'SSH_171', 'RCL_170',
  'PAL_105/Gather Materials', 'VIV_064/Lunar Blessing', 'TEU_025/Powerful Squall', 'PGO_017/Vitality Spring',
  'CRZ_141', 'RCL_159', 'SVI_175', 'SCR_133', 'TEF_144', 'CRE_140', 'PAL_171', 'PAL_193',
  'ASR_147', 'CRZ_136', 'BST_129', 'RCL_156', 'GRI_120',
] as const
/** Tackle looks the same on whatever card it is printed. */
export const TACKLE = 'Tackle'
export type BattleKey = typeof ATTACK_KEYS[number] | typeof EFFECT_KEYS[number] | typeof TACKLE
const KEYS: ReadonlySet<string> = new Set<string>([...ATTACK_KEYS, ...EFFECT_KEYS, TACKLE])

/** The animation for a printed line, or null if it has none and keeps the ordinary close look. `line` is left out for a Trainer or a Stadium. */
export function battleKey(print: { faces: string[] }, line?: string): BattleKey | null {
  if (line === TACKLE) return TACKLE
  const key = line === undefined ? print.faces[0] : `${print.faces[0]}/${line}`
  return KEYS.has(key) ? key as BattleKey : null
}

export type Condition = 'poisoned' | 'burned' | 'confused' | 'asleep' | 'paralyzed'
/** A place, as it was when the rules decided what happens. The card may have moved or gone since. */
export type BattlePlace =
  /** A card that lay on the table: its middle in the units of the table, its quarter turns, and whose it is, which says which way it faces. */
  | { at: 'card'; id: string; seat: number; x: number; z: number; turn: number; front: CardFront }
  /** A pile or a hand. It says nothing about what lies there. */
  | { at: 'zone'; seat: number; zone: string }
/** What happened, in the order in which the rules did it. */
export type BattleOutcome =
  /** An attack reached this one. `damage` may be 0 without anything having prevented it. */
  | { what: 'hit'; target: BattlePlace; damage: number; /** An effect said that it does nothing. */ prevented?: true }
  | { what: 'condition'; target: BattlePlace; which: Condition }
  /** A target got HP back and/or recovered from conditions. A cure without healing has `healed: 0`. */
  | { what: 'recovery'; target: BattlePlace; healed: number; cured: Condition[] }
  /** The two changed places. Both are where they were before. */
  | { what: 'switch'; from: BattlePlace; to: BattlePlace }
  /** Cards went from one place to another. `n` is only there when this viewer can count them, and `fronts` when everybody saw them. */
  | { what: 'cards'; from: BattlePlace; to: BattlePlace; n?: number; fronts?: CardFront[] }
  /** Cards were attached to a host. `from` is the pile or card they came from, if one. `n` is how many were attached together. */
  | { what: 'attach'; host: BattlePlace; cards: BattlePlace[]; n: number; from?: BattlePlace }
  /** Cards were taken off a host. `to` is the pile they went to, if one. */
  | { what: 'detach'; host: BattlePlace; cards: BattlePlace[]; n: number; to?: BattlePlace }
  /** A card was put onto the Bench. `from` is the pile or card it came from, if one. */
  | { what: 'bench'; card: BattlePlace; from?: BattlePlace }
  /** A card evolved the one beneath it. `from` is the earlier stage, `to` the card on top now, and `pile` where the new card came from, if one. */
  | { what: 'evolve'; from: BattlePlace; to: BattlePlace; pile?: BattlePlace }
/** An attack, ability or card that was carried out to its end, for one viewer. Only for that moment: it is never saved as such. */
export interface BattleAction {
  /** Another one each time. */ id: string
  key: BattleKey
  /** Who did it. */ seat: number
  /** What the panel of the Action Cam says. */ cue: ActionCue
  /** The card that did it, or the zone of a Stadium. */ source: BattlePlace
  /** Missed by a coin that Confusion or another effect asked for. Nothing reached the opponent then. */ missed?: true
  outcomes: BattleOutcome[]
}
