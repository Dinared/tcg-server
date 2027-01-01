import { MOVE_KEYS, TACKLE, type BattleKey, type BattleOutcome, type BattlePlace, type Condition } from '../shared/battle.ts'
import type { CardFront } from '../shared/types.ts'
import { MOVE_SPECS } from '../client/src/battle/moveCatalog.ts'

/** Checked-in printing, line and outcome fixture for every battle animation key, independent of the local card database. */
export const FIXTURE_FRONT: CardFront = { name: 'Fixture card', text: '', url: '' }

type CardPlace = Extract<BattlePlace, { at: 'card' }>
export const cardPlace = (id: string, extra: Partial<CardPlace> = {}): CardPlace => ({ at: 'card', id, seat: 1, x: 0, z: -1.5, turn: 1, front: FIXTURE_FRONT, ...extra })
export const tgt = (extra: Partial<CardPlace> = {}): BattlePlace => cardPlace('tgt', extra)
export const src = (): BattlePlace => cardPlace('src', { seat: 0, x: 0, z: 1.5, turn: 0 })
export const bench = (seat = 0): BattlePlace => cardPlace('bench', { seat, x: 2, z: -1.5, turn: 0 })
export const zone = (name: string, seat = 0): BattlePlace => ({ at: 'zone', seat, zone: name })
export const hit = (target: BattlePlace = tgt(), damage = 30, prevented?: true): BattleOutcome => ({ what: 'hit', target, damage, ...(prevented ? { prevented: true as const } : {}) })
export const condition = (which: Condition, target: BattlePlace = tgt()): BattleOutcome => ({ what: 'condition', target, which })
export const recovery = (target: BattlePlace, healed: number, cured: Condition[] = []): BattleOutcome => ({ what: 'recovery', target, healed, cured: [...cured] })
export const cards = (from: string, to: string, n: number, fronts?: readonly CardFront[]): BattleOutcome => ({ what: 'cards', from: zone(from), to: zone(to), n, ...(fronts ? { fronts: [...fronts] } : {}) })
export const detach = (host: BattlePlace = tgt(), n = 1, to = 'discard'): BattleOutcome => ({ what: 'detach', host, cards: [zone(to, host.at === 'card' ? host.seat : 0)], n, to: zone(to, host.at === 'card' ? host.seat : 0) })
export const attach = (host: BattlePlace, cards: readonly BattlePlace[], from?: BattlePlace): BattleOutcome => ({ what: 'attach', host, cards: [...cards], n: cards.length, ...(from ? { from } : {}) })
export const benchOutcome = (card: BattlePlace, from?: BattlePlace): BattleOutcome => ({ what: 'bench', card, ...(from ? { from } : {}) })
export const evolveOutcome = (from: BattlePlace, to: BattlePlace, pile?: BattlePlace): BattleOutcome => ({ what: 'evolve', from, to, ...(pile ? { pile } : {}) })
export const swap = (from: BattlePlace = src(), to: BattlePlace = bench(0)): BattleOutcome => ({ what: 'switch', from, to })

export type FixtureCategory = 'attack' | 'ability' | 'trainer' | 'stadium' | 'energy' | 'tackle' | 'move'
export interface KeyFixture {
  readonly key: BattleKey
  readonly printing: string
  /** The printed line, for attacks, abilities and Tackle. */
  readonly line?: string
  readonly card: string
  readonly category: FixtureCategory
  /** What this key is meant to show, as the rules would record it. */
  readonly outcomes: readonly BattleOutcome[]
}

const attack = (printing: string, line: string, card: string, outcomes: readonly BattleOutcome[]): KeyFixture => ({ key: `${printing}/${line}` as BattleKey, printing, line, card, category: 'attack', outcomes })
const ability = (printing: string, line: string, card: string, outcomes: readonly BattleOutcome[]): KeyFixture => ({ key: `${printing}/${line}` as BattleKey, printing, line, card, category: 'ability', outcomes })
const trainer = (printing: string, card: string, outcomes: readonly BattleOutcome[]): KeyFixture => ({ key: printing as BattleKey, printing, card, category: 'trainer', outcomes })
const stadium = (printing: string, card: string, outcomes: readonly BattleOutcome[]): KeyFixture => ({ key: printing as BattleKey, printing, card, category: 'stadium', outcomes })
const energy = (printing: string, card: string, outcomes: readonly BattleOutcome[]): KeyFixture => ({ key: printing as BattleKey, printing, card, category: 'energy', outcomes })

/** Every key in the registry, with its printing, line where applicable, category and explicit outcome sample. */
export const BATTLE_KEY_FIXTURES: readonly KeyFixture[] = [
  attack('RCL_001', 'Gnaw', 'Caterpie', [hit(tgt(), 10)]),
  attack('RCL_002', 'Ram', 'Metapod', [hit(tgt(), 20)]),
  attack('FST_003', 'Gust', 'Butterfree', [hit(tgt(), 90)]),
  attack('RCL_003', 'Panic Poison', 'Butterfree', [hit(tgt(), 30), condition('burned'), condition('confused'), condition('poisoned')]),
  attack('RCL_003', 'Cutting Wind', 'Butterfree', [hit(tgt(), 80)]),
  attack('DAA_001', 'Dizzying Poison', 'Butterfree V', [condition('confused'), condition('poisoned')]),
  attack('DAA_001', 'Blasting Wind', 'Butterfree V', [hit(tgt(), 130)]),
  attack('UNB_009', 'Radar Eyes', 'Venonat', [cards('deck', 'hand', 1)]),
  attack('UNB_009', 'Flop', 'Venonat', [hit(tgt(), 20)]),
  attack('UNB_011', 'Assassin Flight', 'Venomoth', [hit(bench(1), 90)]),
  attack('UNB_011', 'Poison Powder', 'Venomoth', [hit(tgt(), 30), condition('poisoned')]),
  attack('SIT_002', 'Miracle Powder', 'Venomoth', [hit(tgt(), 30), condition('asleep')]),
  attack('SIT_002', 'Gust', 'Venomoth', [hit(tgt(), 70)]),
  attack('PAL_101', 'Fairy Wind', 'Tinkatink', [hit(tgt(), 30)]),
  attack('PAL_100', 'Collect', 'Tinkatink', [cards('deck', 'hand', 1)]),
  attack('PAL_100', 'Corkscrew Punch', 'Tinkatink', [hit(tgt(), 20)]),
  attack('PAL_101', 'Scrap Pickup', 'Tinkatink', [cards('discard', 'hand', 1, [FIXTURE_FRONT])]),
  attack('PAR_084', 'Alloy Aswing', 'Tinkatuff', [hit(tgt(), 60)]),
  attack('PAL_104', 'Play Rough', 'Tinkatuff', [hit(tgt(), 30)]),
  attack('PAL_104', 'Pulverizing Press', 'Tinkatuff', [hit(tgt(), 60)]),
  attack('PAL_105', 'Special Hammer', 'Tinkaton', [hit(tgt(), 90)]),
  attack('PAR_085', 'Crushing Blow', 'Tinkaton', [hit(tgt(), 30), detach(tgt(), 1)]),
  attack('PAR_085', 'Alloyed Hammer', 'Tinkaton', [hit(tgt(), 60)]),
  attack('PAL_240', 'Big Hammer', 'Tinkaton ex', [hit(tgt(), 90)]),
  attack('PAL_240', 'Pulverizing Press', 'Tinkaton ex', [hit(tgt(), 140)]),
  attack('RCL_074', 'Shining Fingers', 'Clefairy', [condition('asleep')]),
  attack('RCL_074', 'Magical Shot', 'Clefairy', [hit(tgt(), 10)]),
  attack('VIV_064', 'Magical Shot', 'Clefable', [hit(tgt(), 80)]),
  attack('SSH_129', 'Find a Friend', 'Mawile', [cards('deck', 'hand', 1, [FIXTURE_FRONT])]),
  attack('SSH_129', 'Crunch', 'Mawile', [hit(tgt(), 40), detach(tgt(), 1)]),
  attack('PAF_036', 'Minor Errand-Running', 'Dedenne', [cards('deck', 'hand', 2, [FIXTURE_FRONT, FIXTURE_FRONT])]),
  attack('PAF_036', 'Spin Turn', 'Dedenne', [hit(tgt(), 50), swap()]),
  attack('ASR_028', 'Ram', 'Psyduck', [hit(tgt(), 20)]),
  attack('PGO_015', 'Water Gun', 'Squirtle', [hit(tgt(), 20)]),
  attack('PGO_016', 'Water Gun', 'Wartortle', [hit(tgt(), 30)]),
  attack('PGO_016', 'Hydro Pump', 'Wartortle', [hit(tgt(), 50)]),
  attack('TEU_025', 'Hydro Tackle', 'Blastoise', [hit(tgt(), 150), hit(src(), 30)]),
  attack('PGO_017', 'Hydro Pump', 'Blastoise', [hit(tgt(), 90)]),
  attack('ASR_028', 'Spacing Out', 'Psyduck', [recovery(src(), 10)]),
  attack('EVS_025', 'Psybeam', 'Golduck', [hit(tgt(), 20), condition('confused')]),
  attack('EVS_025', 'Surf', 'Golduck', [hit(tgt(), 70)]),
  attack('PGO_023', 'Ice Beam', 'Lapras', [hit(tgt(), 20), condition('paralyzed')]),
  attack('PGO_023', 'Surf', 'Lapras', [hit(tgt(), 110)]),
  attack('OBF_157', 'Tail Snap', 'Dratini', [hit(tgt(), 20)]),
  attack('ASC_151', 'Tail Snap', 'Dragonair', [hit(tgt(), 60)]),
  attack('SIT_131', 'Energy Hurricane', 'Dragonite', [
    hit(tgt(), 180),
    attach(bench(0), [cardPlace('energy1', { seat: 0, x: 2.2, z: -1.5, turn: 0 })], zone('deck')),
  ]),
  attack('UNM_151', 'Dragon Impact', 'Dragonite', [hit(tgt(), 170), detach(src(), 3)]),
  attack('PGO_049', 'Buster Tail', 'Dragonite V', [hit(tgt(), 160)]),
  attack('SSP_134', 'Humming Charge', 'Altaria', [
    attach(bench(0), [
      cardPlace('energy1', { seat: 0, x: 2.2, z: -1.5, turn: 0 }),
      cardPlace('energy2', { seat: 0, x: 2.4, z: -1.5, turn: 0 }),
    ], zone('deck')),
  ]),
  attack('SSP_134', 'Cotton Wings', 'Altaria', [hit(tgt(), 100)]),
  attack('MEW_131', 'Hop on My Back', 'Lapras', [cards('deck', 'hand', 2, [FIXTURE_FRONT, FIXTURE_FRONT])]),
  attack('MEW_131', 'Aqua Edge', 'Lapras', [hit(tgt(), 90)]),
  attack('SSP_148', 'Disarming Voice', 'Swablu', [hit(tgt(), 10), condition('confused')]),
  ability('RCL_001', 'Adaptive Evolution', 'Caterpie', []),
  ability('RCL_002', 'Adaptive Evolution', 'Metapod', []),
  ability('FST_003', 'Tricolored Scales', 'Butterfree', [condition('burned'), condition('confused'), condition('poisoned')]),
  trainer('UNB_177', "Koga's Trap", [condition('confused'), condition('poisoned')]),
  trainer('SSH_178', "Professor's Research", [cards('hand', 'discard', 1, [FIXTURE_FRONT]), cards('deck', 'hand', 7)]),
  trainer('SSH_165', 'Hop', [cards('deck', 'hand', 3)]),
  trainer('UNB_176', 'Janine', [cards('deck', 'hand', 2)]),
  trainer('LOT_187', 'Net Ball', [cards('deck', 'hand', 1, [FIXTURE_FRONT])]),
  trainer('SSH_163', 'Evolution Incense', [cards('deck', 'hand', 1, [FIXTURE_FRONT])]),
  trainer('TWM_143', 'Bug Catching Set', [cards('deck', 'hand', 1, [FIXTURE_FRONT])]),
  trainer('SSH_183', 'Switch', [swap()]),
  trainer('SSH_171', 'Ordinary Rod', [cards('discard', 'deck', 2)]),
  stadium('RCL_170', 'Turffield Stadium', [cards('deck', 'hand', 1, [FIXTURE_FRONT])]),
  ability('PAL_105', 'Gather Materials', 'Tinkaton', [cards('hand', 'discard', 1, [FIXTURE_FRONT]), cards('deck', 'hand', 2)]),
  ability('VIV_064', 'Lunar Blessing', 'Clefable', [recovery(src(), 30, ['poisoned'])]),
  ability('TEU_025', 'Powerful Squall', 'Blastoise', [
    attach(cardPlace('own', { seat: 0, x: 1, z: 1, turn: 0 }), [
      cardPlace('energy1', { seat: 0, x: 1.2, z: 1.1, turn: 0 }),
      cardPlace('energy2', { seat: 0, x: 1.4, z: 1.1, turn: 0 }),
    ], zone('deck')),
  ]),
  ability('PGO_017', 'Vitality Spring', 'Blastoise', [
    attach(cardPlace('own', { seat: 0, x: 1, z: 1, turn: 0 }), [
      cardPlace('energy1', { seat: 0, x: 1.2, z: 1.1, turn: 0 }),
      cardPlace('energy2', { seat: 0, x: 1.4, z: 1.1, turn: 0 }),
    ], zone('hand')),
  ]),
  trainer('CRZ_141', 'Rare Candy', [evolveOutcome(tgt(), cardPlace('evolved', { x: 0, z: -1.5, turn: 1 }), zone('deck'))]),
  trainer('RCL_159', 'Full Heal', [recovery(tgt(), 0, ['poisoned'])]),
  trainer('SVI_175', 'Jacq', [cards('deck', 'hand', 2, [FIXTURE_FRONT, FIXTURE_FRONT])]),
  trainer('SCR_133', 'Crispin', [
    cards('deck', 'hand', 2, [FIXTURE_FRONT, FIXTURE_FRONT]),
    attach(tgt(), [cardPlace('energy', { seat: 1, x: 1, z: -1.5, turn: 0 })], zone('hand')),
  ]),
  trainer('TEF_144', 'Buddy-Buddy Poffin', [
    benchOutcome(bench(0), zone('deck')),
    benchOutcome(cardPlace('bench2', { seat: 0, x: 2.6, z: -1.5, turn: 0 }), zone('deck')),
  ]),
  trainer('CRE_140', 'Fog Crystal', [cards('deck', 'hand', 1, [FIXTURE_FRONT])]),
  stadium('PAL_171', 'Artazon', [benchOutcome(bench(0), zone('deck'))]),
  energy('PAL_193', 'Therapeutic Energy', [recovery(tgt(), 0, ['poisoned'])]),
  trainer('ASR_147', 'Irida', [cards('deck', 'hand', 2, [FIXTURE_FRONT, FIXTURE_FRONT])]),
  trainer('CRZ_136', 'Nessa', [cards('discard', 'hand', 2, [FIXTURE_FRONT, FIXTURE_FRONT])]),
  trainer('BST_129', 'Level Ball', [cards('deck', 'hand', 1)]),
  trainer('RCL_156', 'Capacious Bucket', [cards('deck', 'hand', 3)]),
  stadium('GRI_120', 'Brooklet Hill', [benchOutcome(bench(0), zone('deck'))]),
  ability('ASC_151', 'Evolutionary Guidance', 'Dragonair', [cards('deck', 'hand', 1, [FIXTURE_FRONT])]),
  ability('EVS_106', 'Tempting Tune', 'Altaria', []),
  ability('UNM_151', 'Hurricane Charge', 'Dragonite', [
    attach(cardPlace('own', { seat: 0, x: 1, z: 1, turn: 0 }), [
      cardPlace('energy1', { seat: 0, x: 1.2, z: 1.1, turn: 0 }),
      cardPlace('energy2', { seat: 0, x: 1.4, z: 1.1, turn: 0 }),
    ], zone('hand')),
  ]),
  trainer('SIT_159', 'Lance', [cards('deck', 'hand', 3, [FIXTURE_FRONT, FIXTURE_FRONT, FIXTURE_FRONT])]),
  stadium('EVS_144', 'Crystal Cave', [recovery(tgt(), 30), recovery(src(), 30)]),
  ...MOVE_KEYS.filter(name => name !== TACKLE).map((name): KeyFixture => {
    const spec = MOVE_SPECS[name]
    const outcomes: BattleOutcome[] = []
    if (spec.family === 'cards') outcomes.push(cards('deck', 'hand', 1))
    else if (spec.family === 'search') outcomes.push(cards('deck', 'hand', 1, [FIXTURE_FRONT]))
    else if (spec.family === 'bench') outcomes.push(benchOutcome(bench(0), zone('deck')))
    else if (spec.family === 'recover') outcomes.push(recovery(src(), 30))
    else if (spec.family === 'status') { if (spec.targeted && spec.condition) outcomes.push(condition(spec.condition)) }
    else if (spec.family === 'drain') outcomes.push(hit(tgt(), 20), recovery(src(), 10))
    else {
      outcomes.push(hit(tgt(), 30))
      if (spec.condition) outcomes.push(condition(spec.condition))
      if (spec.self) outcomes.push(hit(src(), 10))
      if (spec.detach) outcomes.push(detach(tgt(), 1))
    }
    return { key: name as BattleKey, printing: 'MOVE', line: name, card: 'Fixture creature', category: 'move', outcomes }
  }),
  { key: TACKLE, printing: 'Tackle', line: 'Tackle', card: 'Any card with Tackle', category: 'tackle', outcomes: [hit(tgt(), 10)] },
]

const BY_KEY = new Map<BattleKey, KeyFixture>(BATTLE_KEY_FIXTURES.map(entry => [entry.key, entry]))
/** The fixture of a key. */
export function fixtureOf(key: BattleKey): KeyFixture {
  const entry = BY_KEY.get(key)
  if (!entry) throw new Error(`no key fixture for ${key}`)
  return entry
}
export { BY_KEY as BATTLE_KEY_FIXTURE }
