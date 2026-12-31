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
  'OBF_157/Tail Snap', 'ASC_151/Tail Snap', 'SIT_131/Energy Hurricane', 'UNM_151/Dragon Impact', 'PGO_049/Buster Tail',
  'SSP_134/Humming Charge', 'SSP_134/Cotton Wings', 'MEW_131/Hop on My Back', 'MEW_131/Aqua Edge', 'SSP_148/Disarming Voice',
] as const
/** Abilities, Trainers and Stadiums. Those without a named line go by their printing alone. */
export const EFFECT_KEYS = [
  'RCL_001/Adaptive Evolution', 'RCL_002/Adaptive Evolution', 'FST_003/Tricolored Scales', 'UNB_177', 'SSH_178', 'SSH_165', 'UNB_176', 'LOT_187',
  'SSH_163', 'TWM_143', 'SSH_183', 'SSH_171', 'RCL_170',
  'PAL_105/Gather Materials', 'VIV_064/Lunar Blessing', 'TEU_025/Powerful Squall', 'PGO_017/Vitality Spring',
  'CRZ_141', 'RCL_159', 'SVI_175', 'SCR_133', 'TEF_144', 'CRE_140', 'PAL_171', 'PAL_193',
  'ASR_147', 'CRZ_136', 'BST_129', 'RCL_156', 'GRI_120',
  'ASC_151/Evolutionary Guidance', 'EVS_106/Tempting Tune', 'UNM_151/Hurricane Charge', 'SIT_159', 'EVS_144',
] as const
export const MOVE_KEYS = [
  'Tackle',
  'Bite',
  'Ram',
  'Scratch',
  'Slash',
  'Headbutt',
  'Quick Attack',
  'Gnaw',
  'Call for Family',
  'Water Gun',
  'Pound',
  'Collect',
  'Peck',
  'Rollout',
  'Hammer In',
  'Razor Leaf',
  'Psychic',
  'Flare',
  'Combustion',
  'Hidden Power',
  'Wave Splash',
  'Take Down',
  'Fury Swipes',
  'Flamethrower',
  'Wing Attack',
  'Confuse Ray',
  'Reckless Charge',
  'Beat',
  'Gust',
  'Agility',
  'Surprise Attack',
  'Body Slam',
  'Surf',
  'Electro Ball',
  'Stampede',
  'Gentle Slap',
  'Rear Kick',
  'Spinning Attack',
  'Poison Sting',
  'Sharp Fang',
  'Metal Claw',
  'Pierce',
  'Vine Whip',
  'Claw Slash',
  'Ember',
  'Flap',
  'Rain Splash',
  'Smash Kick',
  'Swift',
  'Heat Blast',
  'Low Kick',
  'Thundershock',
  'Corkscrew Punch',
  'Static Shock',
  'Magical Shot',
  'Crunch',
  'Dragon Claw',
  'Seed Bomb',
  'Thunder Shock',
  'Heavy Impact',
  'Hydro Pump',
  'Singe',
  'Solar Beam',
  'Horn Attack',
  'Rolling Tackle',
  'Rock Throw',
  'Searing Flame',
  'Bubble',
  'Live Coal',
  'Rage',
  'Supersonic',
  'Thunderbolt',
  'Guard Press',
  'Hyper Beam',
  'Slam',
  'Ambush',
  'Bug Bite',
  'Mud-Slap',
  'Psybeam',
  'Psyshot',
  'Slap',
  'Tail Whap',
  'Flop',
  'Shred',
  'Super Psy Bolt',
  'Waterfall',
  'Cut',
  'Whirlwind',
  'Flail',
  'Light Punch',
  'Earthquake',
  'Absorb',
  'Electric Ball',
  'Hypnoblast',
  'Lunge',
  'Thunder',
  'Hypnosis',
  'Thunder Wave',
  'Aurora Beam',
  'Clutch',
  'Glide',
  'Mud Shot',
  'Punch',
  'Spiral Drain',
  'Headbutt Bounce',
  'Hook',
  'Mega Punch',
  'Double Kick',
  'Find a Friend',
  'Giga Impact',
  'Outrage',
  'Psy Bolt',
  'Stomp',
  'Tail Slap',
  'Cutting Wind',
  'Dragon Pulse',
  'Fire Spin',
  'Roar',
  'Splash',
  'Fairy Wind',
  'Knock Away',
  'Land Crush',
  'Mega Drain',
  'Strength',
  'Thunder Jolt',
  'Astonish',
  'Feint Attack',
  'Fury Attack',
  'Leech Seed',
  'Nap',
  'Poisonpowder',
  'Psyshock',
  'Smack',
  'Smokescreen',
  'Spooky Shot',
  'Air Slash',
  'Ascension',
  'Darkness Fang',
  'Growl',
  'Ice Beam',
  'Will-O-Wisp',
  'Amnesia',
  'Flame Tail',
  'Linear Attack',
  'Poison Jab',
  'Spark',
  'Strafe',
  'Water Pulse',
  'Corner',
  'Double Slap',
  'Double-Edge',
  'Icy Snow',
  'Knuckle Punch',
  'Stun Spore',
  'Blizzard',
  'Charge',
  'Double Scratch',
  'Double Spin',
  'Hydro Splash',
  'Knock Off',
  'Leafage',
  'Mumble',
  'Overrun',
  'Pin Missile',
  'Sleep Powder',
  'Tail Smack',
  'Double-edge',
  'Drag Off',
  'Fire Blast',
  'Head Bolt',
  'High Jump Kick',
  'Hyper Voice',
  'Icy Wind',
  'Kick',
  'Lunge Out',
  'Razor Fin',
  'Super Singe',
  'Confront',
  'Dig Claws',
  'Double Draw',
  'Firebreathing',
  'Mind Bend',
  'Push Down',
  'Razor Wing',
  'Rock Tumble',
  'Slashing Claw',
  'Slashing Strike',
  'Speed Dive',
  'Steady Firebreathing',
  'Wild Tackle',
  'Drill Peck',
  'Fire Fang',
  'Harden',
  'Jump On',
  'Lightning Ball',
  'Rising Lunge',
  'Union Gain',
  'Zap Kick',
  'Beam',
  'Bind',
  'Blot',
  'Doubleslap',
  'Paralyzing Gaze',
  'Play Rough',
  'Sand Attack',
  'Speed Wing',
  'Venoshock',
  'Big Bite',
  'Boulder Crush',
  'Crabhammer',
  'Jet Headbutt',
  'Power Gem',
  'Recover',
  'Rock Smash',
  'String Shot',
  'Wrap',
  'X-Scissor',
  'Yawn',
  'Zen Headbutt',
  'Fake Out',
  'Fireworks',
  'Fly',
  'Leaf Blade',
  'Perplex',
  'Powder Snow',
  'Rest',
  'Retaliate',
  'Sing',
  'Steel Wing',
  'Water Arrow',
] as const

/** Tackle looks the same on whatever card it is printed. */
export const TACKLE = 'Tackle'
/** Any attack name that has a shared animation. */
export type MoveName = typeof MOVE_KEYS[number]
/** A card line with no tuned or shared animation of its own: the client picks an existing one to reuse. */
export const FALLBACK = '*'
export type BattleKey = typeof ATTACK_KEYS[number] | typeof EFFECT_KEYS[number] | MoveName | typeof FALLBACK
/** The keys that have their own tuned animation. */
export type RegistryKey = Exclude<BattleKey, typeof FALLBACK>
const NAMED: ReadonlySet<string> = new Set<string>([...ATTACK_KEYS, ...EFFECT_KEYS])
const MOVES: ReadonlySet<string> = new Set<string>(MOVE_KEYS)
const PLAIN: ReadonlySet<string> = new Set<string>(EFFECT_KEYS)

/** The animation for a printed line, or the fallback that reuses an existing one when it has none. `line` is left out for a Trainer or a Stadium. */
export function battleKey(print: { faces: string[] }, line?: string): BattleKey {
  if (line !== undefined) {
    const exact = `${print.faces[0]}/${line}`
    if (NAMED.has(exact)) return exact as BattleKey
    if (PLAIN.has(print.faces[0])) return print.faces[0] as BattleKey
    if (MOVES.has(line)) return line as MoveName
    return FALLBACK
  }
  return PLAIN.has(print.faces[0]) ? print.faces[0] as BattleKey : FALLBACK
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
  /** An opaque token for the source card's printed type accent, when the plugin supplies one and the card is face up to this viewer. */
  accent?: string
  /** Missed by a coin that Confusion or another effect asked for. Nothing reached the opponent then. */ missed?: true
  outcomes: BattleOutcome[]
}
