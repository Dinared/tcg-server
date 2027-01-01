import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { typeOf } from '../server/themes.ts'
import type { ActionReference, ToClient } from '../shared/messages.ts'
import { plugins, table } from './course.ts'
import { match as duel } from './duel.ts'
import { Viewer } from './room.ts'

const mon = (Type: string, more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type, Text: '[C] Tap: 10 damage.', ...more })
const CARDS: Record<string, Record<string, string>> = {
  Pup: mon('Fire'), Fin: mon('Water'), Imp: mon('Darkness/Metal'), Hound: mon('Fire', { Stage: 'Stage 1 - Pup' }), Whale: mon('Water', { Stage: 'Stage 1 - Minnow' }),
  'Fire Energy': { Stage: 'Energy' }, 'Odd Energy': { Stage: 'Energy - Special', Text: 'Odd Energy provides [C] Energy.' }, Band: { Stage: 'Trainer - Pokemon Tool', Text: '' }, Hill: { Stage: 'Trainer - Stadium', Text: '' },
  Boss: { Stage: 'Trainer - Supporter', Text: 'Draw a card.' }, Aide: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, Tea: { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  Scribe: mon('Psychic', { Text: 'Ability: Gift. Once during your turn, you may draw 2 cards. | [C] Tap: 10 damage.' }), Lamp: mon('Metal', { Text: 'Ability: Glow. Once during your turn, if this Pokemon is in the Active Spot, you may draw a card. | [C][C] Tap: 10 damage.' }),
  Sniper: mon('Grass', { Text: "[C] Shot: 10 damage. This attack can be used even if this Pokemon is on the Bench." }), Bank: { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, that player may draw a card." },
  Mimic: mon('Psychic', { Text: "Poke-Power: Psymimic. Once during your turn, instead of Mimic's normal attack, you may choose 1 of your opponent's Pokemon's attacks. Mimic copies that attack including its Energy costs and anything else required in order to use that attack, such as discarding Energy cards. (No matter what type that Pokemon is, Mimic's type is still Psychic.) This power can't be used if Mimic is affected by a Special Condition." }),
  Duo: { Stage: 'Trainer - Item', Text: "You must play 2 Duo cards at once. (This effect works one time for 2 cards.) | Switch 1 of your opponent's Benched Pokemon with their Active Pokemon." },
  Either: { Stage: 'Trainer - Item', Text: "You may play 2 Either cards at once. - If you played 1 card, draw a card. - If you played 2 cards, switch 1 of your opponent's Benched Pokemon with their Active Pokemon. (This effect works one time for 2 cards.)" },
  Held: { Stage: 'Trainer - Supporter', Text: "Draw a card. If you didn't play this Held from your hand, it does nothing." },
  Costly: { Stage: 'Trainer - Item', Text: "Discard 2 cards from your hand. (If you can't discard 2 cards, you can't play this card.) Draw 3 cards." },
}
const told = (v: Viewer) => (v.got.findLast((m): m is Extract<ToClient, { t: 'playable' }> => m.t === 'playable')?.cards ?? {})
/** What a player was told, by name. What the duel said while it was laid out is gone, so it is said again. */
const glow = (v: Viewer) => Object.fromEntries(Object.entries(told(v)).map(([id, type]) => [v.hand().find(c => c.id === id)!.front.name, type]).sort())
const match = (t: TestContext, hand: string[]) => {
  const g = duel(t, CARDS, ['Pup'], ['Fin'], {}, hand)
  // Drawing Trainers need cards in the deck to have an effect.
  g.room.game.add(0, Array.from({ length: 12 }, () => ({ plugin: 'pokemon', name: 'Fin', set: '', faces: ['x'], fields: CARDS.Fin })), g.room.game.rules.deck, 'x')
  g.room.mode.resetPlayable(); g.a.do({ do: 'stat', index: 0, op: '+', n: 1 }); return { ...g, id: (n: string) => g.a.hand().find(c => c.front.name === n)!.id }
}

test('a player is told which cards of their hand they can play, and the type of each', t => {
  const { a, b } = match(t, ['Imp', 'Fin', 'Hound', 'Whale', 'Fire Energy', 'Odd Energy', 'Band', 'Hill', 'Boss', 'Tea', 'Costly'])
  assert.deepEqual(glow(a), { Band: '', Boss: '', Costly: '', Fin: 'water', 'Fire Energy': 'fire', Hill: '', Hound: 'fire', Imp: 'darkness', 'Odd Energy': '', Tea: '' })
  assert.deepEqual(told(b), {}, 'it is not their turn'); assert.ok(!b.got.some(m => m.t === 'playable' && Object.keys(m.cards).length), 'nobody else is told')
})
test('what was played this turn counts, and the turn of another player ends it', t => {
  const { a, b, id, card } = match(t, ['Fire Energy', 'Odd Energy', 'Boss', 'Aide', 'Fin'])
  a.do({ do: 'attach', ids: [id('Fire Energy')], to: card('Pup').id }); assert.deepEqual(glow(a), { Aide: '', Boss: '', Fin: 'water' })
  a.do({ do: 'place', moves: [{ id: id('Boss'), x: 1.32, z: 1.16 }], up: true }); assert.ok(!('Aide' in glow(a)))
  a.do({ do: 'turnto', by: 1 }); assert.deepEqual(glow(a), {}); assert.deepEqual(told(b), {}, 'they have nothing in their hand'); b.do({ do: 'turnto', by: 1 }); assert.deepEqual(glow(a), { Aide: '', Fin: 'water', 'Odd Energy': '' })
})
test('a card whose price cannot be paid cannot be played', t => {
  assert.deepEqual(glow(match(t, ['Costly', 'Whale']).a), {}); assert.ok('Costly' in glow(match(t, ['Costly', 'Whale', 'Whale']).a))
})
test('asking changes nothing, leaves no trace, and agrees with what the game lets you do', t => {
  const hand = ['Imp', 'Hound', 'Whale', 'Fire Energy', 'Band', 'Hill', 'Boss', 'Costly'], { room, data } = match(t, hand), { game } = room
  game.trace.take(); const before = JSON.stringify(data), can = game.playable(0); assert.equal(JSON.stringify(data), before); assert.deepEqual(game.trace.take(), [])
  assert.deepEqual(Object.keys(can).length, 7); assert.deepEqual(game.playable(0), can); assert.deepEqual(game.playable(1), {}); assert.deepEqual(game.playable(9), {})
  for (const name of hand) {
    const g = match(t, hand), id = g.id(name), pup = g.card('Pup').id, kind = CARDS[name].Stage
    g.a.got = g.a.got.filter(m => m.t !== 'notice'); const could = id in told(g.a)
    if (/^Energy|Tool/.test(kind)) g.a.do({ do: 'attach', ids: [id], to: pup }); else if (/Stage 1/.test(kind)) g.a.do({ do: 'evolve', id, on: pup }); else if (/Stadium/.test(kind)) g.lay(name); else g.a.do({ do: 'place', moves: [{ id, x: 1.32, z: 1.16 }], up: true })
    assert.equal(g.notices(g.a).length === 0, could, name)
  }
})
test('a full Bench, a question that is open and a game without limits', t => {
  const g = match(t, ['Fin', 'Fin', 'Fin', 'Fin', 'Fin', 'Fin', 'Tea']); assert.equal(Object.values(told(g.a)).length, 7)
  for (let i = 0; i < 5; i++) g.put(g.a, 'Fin', -1.32 + i * 0.66, 0.58, true); assert.deepEqual(glow(g.a), { Tea: '' })
  const m = table(t, 'magic'), [ann] = m.all; m.load(ann, { 'Basic One': 9 }); ann.do({ do: 'draw', n: 3 }); ann.do({ do: 'turnto', by: 1 }); assert.deepEqual(told(ann), {})
})
test('only cards of the kinds that say so are read by their name', () => {
  const { themes } = plugins.get('pokemon')!, p = (name: string, fields: Record<string, string> = {}) => ({ plugin: '', name, set: '', faces: [], fields })
  assert.equal(typeOf(themes, p('Water Energy (BS)'), 'energy'), 'water'); assert.equal(typeOf(themes, p('Fire Water Energy'), 'energy'), ''); assert.equal(typeOf(themes, p('Fire Crystal'), 'trainer'), ''); assert.equal(typeOf(undefined, p('Fire Energy'), 'energy'), '')
})

/** The names of the cards in play that shine, for Ann. */
const inPlay = (g: ReturnType<typeof duel>) => { const l = g.room.game.playable(0), d = g.data; return [...d.table, ...Object.values(d.shared).flat()].filter(c => c.id in l).map(c => d.prints[c.print].name).sort() }
const ATTACK_PHASE = 2, lay = (t: TestContext, anns: string[], a: string[] = [], hand: string[] = []) => duel(t, CARDS, anns, ['Fin'], { a }, hand)
test('an ability shines while it can be used', t => {
  const g = lay(t, ['Pup', 'Scribe', 'Lamp'], [], Array(6).fill('Fire Energy')); assert.deepEqual(inPlay(g), ['Scribe'], 'the other one has to be Active')
  for (const c of g.a.hand()) g.a.do({ do: 'pile', ids: [c.id], zone: 'Deck', at: 'top' })
  g.a.do({ do: 'ability', id: g.card('Scribe').id }); assert.deepEqual(g.room.game.playable(0), {}, 'a question is open'); g.answer(g.a); assert.deepEqual(inPlay(g), [], 'it was used')
  g.a.do({ do: 'turnto', by: 1 }); assert.deepEqual(inPlay(g), []); g.b.do({ do: 'turnto', by: 1 }); assert.deepEqual(inPlay(g), ['Scribe']); assert.equal(g.room.game.playable(0)[g.card('Scribe').id], 'psychic'); assert.deepEqual(told(g.a), g.room.game.playable(0))
  g.a.do({ do: 'hide' }); assert.deepEqual(inPlay(g), [], 'hidden cards do nothing')
})
test('a Stadium that can be used shines too', t => {
  const g = lay(t, ['Pup'], [], ['Bank', ...Array(4).fill('Fire Energy')]); g.lay('Bank'); assert.deepEqual(inPlay(g), ['Bank']); g.a.do({ do: 'ability' }); g.answer(g.a); assert.deepEqual(inPlay(g), [])
})
test('a Pokémon that can attack shines only in the attack phase', t => {
  const g = lay(t, ['Pup'], ['Fire Energy']), { turn } = g.data; for (const [phase, want] of [[0, []], [1, []], [ATTACK_PHASE, ['Pup']], [3, []]] as const) { turn.phase = phase; assert.deepEqual(inPlay(g), want, `phase ${phase}`) }
  turn.phase = ATTACK_PHASE; g.card('Pup').turn = 3; assert.deepEqual(inPlay(g), [], 'it is asleep'); g.card('Pup').turn = 0; (g.data.played ??= {}).attack = 1; assert.deepEqual(inPlay(g), [], 'it has attacked')
  const poor = lay(t, ['Pup']); poor.data.turn.phase = ATTACK_PHASE; assert.deepEqual(inPlay(poor), [], 'it has no Energy')
  const before = JSON.stringify(g.data); g.room.game.playable(0); assert.equal(JSON.stringify(g.data), before)
})
test('a Pokémon that can attack from the Bench shines there, also when the Active one cannot attack', t => {
  const g = lay(t, ['Pup', 'Sniper'], [], ['Fire Energy']); g.data.turn.phase = ATTACK_PHASE; assert.deepEqual(inPlay(g), []); g.a.do({ do: 'attach', ids: [g.a.hand()[0].id], to: g.card('Sniper').id }); assert.deepEqual(inPlay(g), ['Sniper'])
})
test('in the attack phase the Bench does not shine for abilities that come before the attack', t => {
  const g = lay(t, ['Pup', 'Scribe'], ['Fire Energy'], ['Bank', ...Array(4).fill('Fire Energy')]); g.lay('Bank'); assert.deepEqual(inPlay(g), ['Bank', 'Scribe']); g.data.turn.phase = ATTACK_PHASE; assert.deepEqual(inPlay(g), ['Pup'])
  const active = lay(t, ['Scribe', 'Pup'], [], ['Fire Energy']); assert.deepEqual(inPlay(active), ['Scribe']); active.data.turn.phase = ATTACK_PHASE; assert.deepEqual(inPlay(active), [], 'nor does the Active one that cannot attack')
})
test('an ability that is used instead of an attack shines from the Bench in the attack phase too, until somebody has attacked', t => {
  const g = lay(t, ['Pup', 'Mimic']), { turn } = g.data; turn.phase = ATTACK_PHASE; assert.deepEqual(inPlay(g), ['Mimic'], 'the Active one has no Energy'); (g.data.played ??= {}).attack = 1; assert.deepEqual(inPlay(g), [])
})
test('nothing in the hand shines in the attack phase', t => {
  const g = match(t, ['Fin', 'Fire Energy', 'Tea']); assert.equal(Object.keys(told(g.a)).length, 3); g.a.do({ do: 'phase', n: ATTACK_PHASE }); assert.deepEqual(told(g.a), {}, 'and the player is told'); g.a.do({ do: 'phase', n: 1 }); assert.equal(Object.keys(told(g.a)).length, 3)
})
test('a card that has to be played with another of its name shines only with enough of them', t => {
  const two = ['Duo', 'Duo'], bench = (cards: string[]) => { const g = duel(t, CARDS, ['Pup'], ['Fin', 'Fin'], {}, cards); return Object.keys(g.room.game.playable(0)).length }
  assert.equal(bench(['Duo']), 0); assert.equal(bench(two), 2)
  assert.equal(bench(['Either']), 1, 'one alone does something else'); assert.equal(bench(['Either', 'Either']), 2)
})
test('a card shines by where it came from, as it asks when it is played', t => {
  const g = duel(t, CARDS, ['Pup'], ['Fin'], {}, ['Held', 'Tea']), id = g.a.hand().find(c => c.front.name === 'Held')!.id
  assert.ok(id in g.room.game.playable(0), 'it is played from the hand')
})

/** What a player can do with the card of that name, in their hand or in play. */
const idOf = (g: ReturnType<typeof duel>, name: string) => g.a.hand().find(c => c.front.name === name)?.id ?? g.card(name).id
const doable = (g: ReturnType<typeof duel>, name: string, seat = 0): { play: ActionReference[]; activate: ActionReference[]; attack: ActionReference[] } => { const o = g.room.game.availability(seat).options[idOf(g, name)]; return o ?? { play: [], activate: [], attack: [] } }
const labels = (refs: ActionReference[]) => refs.map(r => r.label)
const TWO = { ...CARDS, Twin: mon('Fire', { Text: '[C] Ember: 10 damage. | [C][C] Blaze: 30 damage.' }), Two: mon('Psychic', { Text: 'Ability: Gift. Once during your turn, you may draw 2 cards. | Ability: Glow. Once during your turn, you may draw a card.' }) }
test('play options: a Basic Pokémon goes to the Bench only while the Active place is taken, and energy and evolution go to each host', t => {
  const g = match(t, ['Fin', 'Fire Energy', 'Hound']), pup = g.card('Pup').id, energy = idOf(g, 'Fire Energy')
  assert.deepEqual(doable(g, 'Fin').play.map(r => [r.label, r.button?.label]), [['Bench', 'Bench']], 'the Active place is full')
  assert.deepEqual(doable(g, 'Fire Energy').play, [{ label: 'Attach to Pup', command: { do: 'attach', ids: [energy], to: pup } }])
  assert.deepEqual(doable(g, 'Hound').play, [{ label: 'Evolve Pup', command: { do: 'evolve', id: idOf(g, 'Hound'), on: pup } }], 'one reference for each button that says it')
  const two = duel(t, CARDS, ['Pup', 'Pup'], ['Fin'], {}, ['Fire Energy', 'Hound']), fire = two.a.hand().find(c => c.front.name === 'Fire Energy')!.id, [, bench] = two.data.table.filter(c => c.holder === 0)
  assert.deepEqual(labels(doable(two, 'Fire Energy').play), ['Attach to Pup (active)', 'Attach to Pup (bench 1)'], 'names that are told apart by where they lie')
  assert.ok(doable(two, 'Fire Energy').play.some(r => JSON.stringify(r.command) === JSON.stringify({ do: 'attach', ids: [fire], to: bench.id })))
  assert.deepEqual(labels(doable(two, 'Hound').play), ['Evolve Pup (active)', 'Evolve Pup (bench 1)'], 'and Hound goes on either of them')
  const full = duel(t, CARDS, ['Pup', 'Fin', 'Fin', 'Fin', 'Fin', 'Fin', 'Fin'], ['Fin'], {}, ['Fin']); assert.deepEqual(doable(full, 'Fin').play, [], 'a full Bench and Active place play nothing')
})
test('an ability is an option before the attack phase, with the rest of the card left out', t => {
  const g = lay(t, ['Scribe']), id = g.card('Scribe').id
  assert.deepEqual(doable(g, 'Scribe'), { play: [], attack: [], activate: [{ label: 'Gift', text: doable(g, 'Scribe').activate[0].text, command: { do: 'ability', id } }] }, 'one ability needs no key')
  assert.equal(g.room.game.availability(0).cards[id], 'psychic')
})
test('attack options name each attack with its cost and damage, and an attacker on the Bench is one too', t => {
  const g = lay(t, ['Pup'], ['Fire Energy']), pup = g.card('Pup').id; g.data.turn.phase = ATTACK_PHASE
  assert.deepEqual(doable(g, 'Pup').attack, [{ label: 'Tap', cost: '[C]', damage: '10', command: { do: 'attack', id: pup } }])
  const b = lay(t, ['Pup', 'Sniper'], [], ['Fire Energy']); b.data.turn.phase = ATTACK_PHASE; b.a.do({ do: 'attach', ids: [b.a.hand()[0].id], to: b.card('Sniper').id })
  assert.deepEqual(doable(b, 'Sniper').attack, [{ label: 'Shot', cost: '[C]', damage: '10', command: { do: 'attack', id: b.card('Sniper').id } }])
  assert.deepEqual(doable(b, 'Pup').attack, [], 'the Active one has no Energy')
})
test('an ability used instead of an attack shows beside the attack in the attack phase', t => {
  const g = lay(t, ['Pup', 'Mimic'], ['Fire Energy']); g.data.turn.phase = ATTACK_PHASE
  assert.deepEqual(labels(doable(g, 'Pup').attack), ['Tap']); assert.deepEqual(labels(doable(g, 'Mimic').activate), ['Psymimic'])
  assert.ok(g.card('Pup').id in g.room.game.availability(0).cards && g.card('Mimic').id in g.room.game.availability(0).cards)
  ;(g.data.played ??= {}).attack = 1; assert.deepEqual(doable(g, 'Mimic').activate, [], 'and not once somebody has attacked')
})
test('an ability that is used is no longer an option, and no energy means no attack', t => {
  const g = lay(t, ['Pup', 'Scribe'], [], Array(6).fill('Fire Energy'))
  for (const c of g.a.hand()) g.a.do({ do: 'pile', ids: [c.id], zone: 'Deck', at: 'top' })
  g.a.do({ do: 'ability', id: g.card('Scribe').id }); g.answer(g.a); assert.deepEqual(doable(g, 'Scribe').activate, [], 'it was used')
  const poor = lay(t, ['Pup']); poor.data.turn.phase = ATTACK_PHASE; assert.deepEqual(poor.room.game.availability(0).cards, {}, 'no Energy, no attack')
})
test("the turn of another player has no options", t => {
  const g = match(t, ['Fin', 'Fire Energy']), { room } = g
  g.a.do({ do: 'turnto', by: 1 }); assert.deepEqual(room.game.availability(0), { cards: {}, options: {} }); assert.deepEqual(room.game.availability(1).cards, {}, 'it is their turn now, with nothing they can do')
})
test('a change of options alone is sent, and the other player and a watcher get no options of their own', t => {
  const g = match(t, ['Fin', 'Fin', 'Fire Energy']), watcher = new Viewer(g.room, null); g.a.take(); watcher.take(); g.b.take()
  g.a.do({ do: 'place', moves: [{ id: g.a.hand().find(c => c.front.name === 'Fin')!.id, x: -1.32, z: 0.58 }], up: true })
  const sent = g.a.take().filter((m): m is Extract<ToClient, { t: 'playable' }> => m.t === 'playable'); assert.equal(sent.length, 1, 'the bench now has another attach')
  assert.deepEqual(Object.keys(sent[0].cards).sort(), Object.keys(g.room.game.playable(0)).sort())
  assert.ok(labels(doable(g, 'Fire Energy').play).includes('Attach to Fin'))
  assert.ok(!g.b.take().some(m => m.t === 'playable' && (Object.keys(m.cards).length > 0 || Object.keys(m.options).length > 0)), 'the other player has no options'); assert.ok(!watcher.take().some(m => m.t === 'playable'), 'a watcher is told nothing')
})
test('an attack named with its card asks the usual question, and with its key goes straight on', t => {
  const g = duel(t, TWO, ['Twin'], ['Fin'], { a: ['Fire Energy', 'Fire Energy'] }), twin = g.card('Twin').id; g.data.turn.phase = ATTACK_PHASE
  const keys = Object.fromEntries(doable(g, 'Twin').attack.map(r => [r.label, r.command!]))
  assert.deepEqual(keys, { Ember: { do: 'attack', id: twin, key: 'Ember' }, Blaze: { do: 'attack', id: twin, key: 'Blaze' } })
  g.a.do({ do: 'attack', id: twin }); assert.deepEqual(g.last(g.a)?.question?.choices.map(c => c.port), ['attack', 'attack', 'no'], 'asks which attack')
  const h = duel(t, TWO, ['Twin'], ['Fin'], { a: ['Fire Energy', 'Fire Energy'] }); h.data.turn.phase = ATTACK_PHASE
  h.a.do({ do: 'attack', id: h.card('Twin').id, key: 'Blaze' }); assert.equal(h.harm('Fin'), 30, 'Blaze was used at once'); assert.ok(!h.last(h.a)?.question, 'and nothing was asked')
})
test('a stale or made-up key is refused with nothing changed', t => {
  const g = duel(t, TWO, ['Twin', 'Two'], ['Fin'], { a: ['Fire Energy', 'Fire Energy'] }), twin = g.card('Twin').id; g.data.turn.phase = ATTACK_PHASE
  const before = JSON.stringify(g.data), notes = g.notices(g.a).length
  g.a.do({ do: 'attack', id: twin, key: 'Nope' }); assert.equal(JSON.stringify(g.data), before, 'nothing changed'); assert.equal(g.notices(g.a).length, notes + 1)
  g.a.do({ do: 'ability', id: g.card('Two').id, key: '9' }); assert.equal(JSON.stringify(g.data), before, 'an ability that is not there is refused too')
})
test('an ability with its key is used at once, and whatever it asks still comes', t => {
  const g = duel(t, TWO, ['Two'], ['Fin'], {}, ['Fire Energy', 'Fire Energy']); for (const c of g.a.hand()) g.a.do({ do: 'pile', ids: [c.id], zone: 'Deck', at: 'top' })
  const two = g.card('Two').id, glow = doable(g, 'Two').activate.find(r => r.label === 'Glow')!.command!, hand = g.a.hand().length
  assert.deepEqual(glow, { do: 'ability', id: two, key: '1' })
  g.a.do(glow); assert.equal(g.a.hand().length, hand + 1, 'Glow was used at once, and drew a card'); assert.ok(!(g.last(g.a)?.question?.choices ?? []).some(c => c.port === 'power'), 'the question about which ability is not asked again')
})
test('Magic has no options at all', t => {
  const m = table(t, 'magic'), [ann] = m.all; m.load(ann, { 'Basic One': 9 }); ann.do({ do: 'draw', n: 3 })
  assert.deepEqual(m.room.game.availability(0), { cards: {}, options: {} })
})
