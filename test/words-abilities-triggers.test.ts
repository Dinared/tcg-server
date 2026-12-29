import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { seats, toTable } from '../shared/layout.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (name: string, text: string, label = 'Ability', more: Record<string, string> = {}) => mon(`${label}: ${name}. ${text} | [C] Tap: 50 damage.`, more)
const trainer = (stage: string, Text: string) => ({ Stage: `Trainer - ${stage}`, Text })
const supporter = (Text: string) => trainer('Supporter', Text), stadium = (Text: string) => trainer('Stadium', Text)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Weak: mon(undefined, { Weakness: 'Fire x2' }),
  PWeak: mon('[C] Tap: 50 damage.', { Type: 'Grass', Weakness: 'Psychic x2' }), DWeak: mon('[C] Tap: 50 damage.', { Type: 'Water', Weakness: 'Darkness x2' }),
  Psychic: mon('[C] Tap: 50 damage.', { Type: 'Psychic' }), Dark: mon('[C] Tap: 50 damage.', { Type: 'Darkness' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' },
  Fatal: able('Nim', "You must Knock Out this Pokemon in order to use this Ability. Once during your turn, you may put 5 damage counters on 1 of your opponent's Pokemon."),
  Drawer: able('Nim', 'Once during your turn, you may draw a card.'),
  Silent: able('Pell', "Pokemon in play (both yours and your opponent's) lose all Abilities that require those Pokemon to be Knocked Out."),
  Curfew: supporter("Until the end of your opponent's next turn, each Pokemon in play, in each player's hand, and in each player's discard pile has no Abilities. (This includes cards that come into play on that turn.)"),
  Shade: mon("[C] Shade: 40 damage. Until the end of your opponent's next turn, each Pokemon your opponent has in play, in his or her hand, and in his or her discard pile has no Abilities. (This includes cards that come into play on that turn.)"),
  HealBlock: able('Quiet', "Damage can't be healed from any Pokemon (both yours and your opponent's). (Damage counters can still be moved.)"),
  MoonBlock: able('Quiet', "If you have Lunar in play, damage counters can't be removed from any Pokemon (both yours and your opponent's). (Damage counters can still be moved.)"),
  Lunar: mon(), Mend: mon('[C] Mend: 20 damage. Heal 30 damage from this Pokemon.'),
  Lod: mon(), Lorn: mon("Ability: Healer. Once during your turn, when you play Lorn from your hand to evolve 1 of your Pokemon, you may remove all damage counters from all of your Pokemon and your opponent's Pokemon (excluding Pokemon-ex). | [C] Tap: 50 damage.", { Stage: 'Stage 1 - Lod' }),
  Grand: mon(undefined, { Stage: 'Basic (ex)' }),
  Bod: mon(), Bonn: mon("Ability: Nurse. Once during your turn, when you play Bonn from your hand to evolve 1 of your Pokemon, you may remove all damage counters from all of your Pokemon. If you do, discard all Energy attached to those Pokemon that had any damage counters on them. | [C] Tap: 50 damage.", { Stage: 'Stage 1 - Bod' }),
  Ingo: mon("Pokemon Power: Sneak. When you play Ingo from your hand, you may choose 1 of your opponent's Pokemon. If you do, Ingo does 10 damage to that Pokemon. Apply Weakness and Resistance. | [C] Tap: 50 damage."),
  Twirl: able('Pattern', "As long as this Pokemon is your Active Pokemon, whenever your opponent's Basic Pokemon tries to attack, your opponent flips a coin. If tails, that attack does nothing. You can't use more than 1 Pattern Poke-Body each turn.", 'Poke-Body'),
  Stage1: mon('[C] Bash: 50 damage.', { Stage: 'Stage 1 - Plain' }), Stage2: mon('[C] Bash: 50 damage.', { Stage: 'Stage 2 - Stage1' }),
  Ward: able('Veil', "As long as this Pokemon is your Active Pokemon, prevent all effects of your opponent's GX attacks, including damage, done to your Pokemon."),
  GXer: mon("[C] Boom GX: 120 damage. (You can't use more than 1 GX attack in a game.)"),
  ZoneCard: able('Zone', "Don't apply [P] Weakness when Pokemon (both yours and your opponent's) take damage from attacks."),
  DarkZone: able('Hole', "As long as this Pokemon is on your Bench, don't apply [D] Weakness for all of your Pokemon in play."),
  HalfA: able('Armor', 'Whenever an attack (even your own) does damage to this Pokemon (after applying Weakness and Resistance), that attack does only half the damage to this Pokemon (rounded down to the nearest 10). (Any other effects of attacks still happen.)', 'Pokemon Power'),
  HalfB: able('Armor', 'Whenever an attack (even your own) does damage to this Pokemon (after applying Weakness and Resistance), that attack does half the damage to this Pokemon (rounded down to the nearest 10). (Any other effects of attacks still happen.)', 'Pokemon Power'),
  Eyer: able('Eye', "As long as this Pokemon is your Active Pokemon, whenever your opponent puts a Basic Pokemon from his or her hand onto his or her Bench, put 2 damage counters on that Pokemon.", 'Poke-Body'),
  Spiker: able('Spikes', "During your opponent's turn, whenever 1 of your opponent's Benched Pokemon becomes his or her Active Pokemon, Spiker does 10 damage to it. (Don't apply Weakness and Resistance.) This power stops working if Spiker is Asleep, Confused, or Paralyzed.", 'Pokemon Power'),
  Kiln: able('Hot', "As long as this Pokemon is your Active Pokemon, whenever a player puts a Baby Pokemon or Basic Pokemon onto his or her Bench from his or her hand, this power does 10 damage to that Pokemon. (Don't apply Weakness and Resistance.) This power stops working if this Pokemon is Asleep, Confused, or Paralyzed.", 'Pokemon Power'),
  BabyCard: mon(undefined, { Stage: 'Baby', HP: '60' }),
  PulseA: able('Pulse', "As long as this Pokemon is in play, whenever your opponent plays an Evolution card from his or her hand to evolve 1 of his or her Pokemon, put 2 damage counters on that Pokemon. You can't use more than 1 Pulse Poke-Body each turn.", 'Poke-Body'),
  PulseB: able('Pulse', "As long as this Pokemon is in play, whenever your opponent plays an Evolution card from his or her hand to evolve 1 of his or her Pokemon, put 2 damage counters on that Pokemon. You can't use more than 1 Pulse Poke-Body each turn.", 'Poke-Body'),
  PulseC: able('Pulse', "Whenever your opponent plays a Pokemon from their hand to evolve 1 of their Pokemon, put 4 damage counters on that Pokemon. The effect of Pulse doesn't stack."),
  Shock: able('Shock', 'Whenever any player attaches an Energy card from their hand to 1 of their Pokemon V, put 2 damage counters on that Pokemon.'),
  Vee: mon(undefined, { Stage: 'Basic (V)' }), Rally: stadium('Whenever any player puts a Basic non-[D] Pokemon onto their Bench during their turn, place 2 damage counters on that Pokemon.'),
  Finder: { Stage: 'Trainer - Item', Text: 'Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck.' },
  Caller: mon('[C] Call: Search your deck for a Basic Pokemon and put it onto your Bench. Then, shuffle your deck.'),
  DarkBasic: mon(undefined, { Type: 'Darkness' }),
  LostClaw: mon('[C] Claw: 70 damage. Choose 1 Pokemon from your hand and put it in the Lost Zone. (If you can\'t put a Pokemon in the Lost Zone, this attack does nothing.)'),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; let flips = 0
  game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const give = (names: string[], seat = 0, zone = HAND) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const view = (seat: number): Viewer => (seat === 0 ? g.a : g.b)
  const held = (n: string, seat = 0) => game.data.seats[seat].piles[HAND].find(c => game.data.prints[c.print].name === n)!.id
  const use = (n: string, seat = 0) => { view(seat).do({ do: 'ability', id: g.card(n, seat).id }) }
  const tie = (n: string, to: string, seat = 0) => { view(seat).do({ do: 'attach', ids: [held(n, seat)], to: g.card(to, seat).id }) }
  const place = (n: string, seat = 0, x = 0) => { const id = held(n, seat); view(seat).do({ do: 'place', moves: [{ id, ...toTable(seats(10)[seat], BENCH[0] + x * 0.66, BENCH[1]) }], up: true }) }
  const evolve = (from: string, to: string, seat = 0) => { const c = g.card(from, seat); delete (c as unknown as { since?: number }).since; view(seat).do({ do: 'evolve', id: held(to, seat), on: c.id }) }
  const settle = () => {
    for (let i = 0; i < 30 && (g.q() || g.q(g.b)); i++) {
      const v = g.q() ? g.a : g.b, q = g.q(v)!
      if (q.cards) { const ok = q.cards.filter(c => c.ok).slice(0, Math.max(q.least ?? 1, 1)); v.do({ do: 'answer', step: q.step, port: 'pick', ids: ok.map(c => c.id) }) }
      else { const c = q.choices[0]; v.do({ do: 'answer', step: q.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) }
    }
  }
  const attack = (n?: string, seat = 0) => { const v = view(seat); v.do({ do: 'allow' }); v.do({ do: 'attack' }); const q = g.q(v); if (q?.choices[0]?.port === 'attack') { const c = n ? q.choices.find(c => c.label.startsWith(n)) : q.choices[0]; if (!c) return false; v.do({ do: 'answer', step: q.step, port: 'attack', value: c.value }) } return true }
  const pass = (seat = 0) => view(seat).do({ do: 'turnto', by: 1 })
  return { ...g, game, rules, give, held, use, tie, place, evolve, settle, attack, pass, view }
}

test('an ability that beats its own Pokemon can be taken away by the other wording', t => {
  const g = match(t, ['Fatal', 'Drawer'], ['Plain', 'Silent'])
  g.use('Fatal'); assert.match(g.said()!, /can't use Nim, because of Silent/)
  const h = match(t, ['Fatal', 'Drawer'], ['Plain']); h.use('Fatal'); assert.ok(h.q())
})

test('abilities are gone until the end of the next turn, including cards that come later', t => {
  const h = match(t, ['Drawer'], ['Drawer'], {}, ['Curfew'])
  h.put(h.a, 'Curfew', 1.32, -0.72, true)
  h.use('Drawer', 0); assert.match(h.notices(h.a).at(-1)!, /can't use Nim, because of Curfew/)
  h.pass(0)
  h.use('Drawer', 1); assert.match(h.notices(h.b).at(-1)!, /can't use Nim, because of Curfew/)
  assert.ok(!h.q(h.b))
  h.give(['Drawer'], 1); h.place('Drawer', 1, 1)
  h.use('Drawer', 1); assert.match(h.notices(h.b).at(-1)!, /can't use Nim, because of Curfew/)
  h.pass(1)
  h.use('Drawer', 0); assert.ok(h.q(h.a), 'back after that turn')
})

test('an attack can take abilities away from the opponent alone', t => {
  const h = match(t, ['Shade', 'Drawer'], ['Drawer'])
  assert.ok(h.attack('Shade')); h.settle()
  h.use('Drawer', 1); assert.match(h.notices(h.b).at(-1)!, /can't use Nim, because of Shade/)
  h.pass(1)
  h.use('Drawer', 0); assert.ok(h.q(h.a), 'your own still works')
})

test('damage cannot be healed or removed from either side', t => {
  const g = match(t, ['HealBlock'], ['Mend']); g.card('Mend', 1).counters.white = 3
  g.pass(0); g.attack('Mend', 1); assert.equal(g.harm('Mend', 1), 30)
  const h = match(t, ['MoonBlock'], ['Mend']); h.card('Mend', 1).counters.white = 3
  h.pass(0); h.attack('Mend', 1); assert.equal(h.harm('Mend', 1), 0, 'heals without Lunar')
  const i = match(t, ['MoonBlock', 'Lunar'], ['Mend']); i.card('Mend', 1).counters.white = 3
  i.pass(0); i.attack('Mend', 1); assert.equal(i.harm('Mend', 1), 30, 'no healing with Lunar')
})

test('healing abilities can heal both sides, but not ex Pokemon', t => {
  const g = match(t, ['Lod'], ['Grand', 'Plain'], {}, ['Lorn'])
  g.card('Lod').counters.white = 2; g.card('Grand', 1).counters.white = 2; g.card('Plain', 1).counters.white = 2
  g.evolve('Lod', 'Lorn'); g.settle()
  assert.equal(g.harm('Lorn', 0), 0); assert.equal(g.harm('Plain', 1), 0); assert.equal(g.harm('Grand', 1), 20)
  const h = match(t, ['Bod', 'Next'], ['Plain'], {}, ['Bonn'])
  h.give(['Fire Energy', 'Fire Energy'], 0); h.tie('Fire Energy', 'Bod'); h.tie('Fire Energy', 'Next')
  h.card('Bod').counters.white = 2; h.card('Plain', 1).counters.white = 2
  h.evolve('Bod', 'Bonn'); h.settle()
  assert.equal(h.harm('Bonn', 0), 0); assert.equal(h.harm('Plain', 1), 20, 'only your Pokemon are healed')
  assert.ok(!h.card('Fire Energy', 0), 'Energy on the damaged Pokemon is gone')
})

test('a power played from the hand does damage with Weakness and Resistance', t => {
  const g = match(t, ['Plain'], ['Weak'], {}, ['Ingo']); g.place('Ingo', 0, 3); g.settle()
  assert.equal(g.harm('Weak'), 20)
  const h = match(t, ['Plain'], ['Next'], {}, ['Ingo']); h.place('Ingo'); h.settle(); assert.equal(h.harm('Next'), 10)
  const i = match(t, ['Plain'], ['Plain', 'Weak'], {}, ['Ingo']); i.place('Ingo'); assert.ok(i.q())
})

test('a Basic attacker can be made to flip for every attack while the body is Active', t => {
  const g = match(t, ['Twirl'], ['Plain'], {}, [], [false]); g.pass(0); g.attack('Tap', 1); assert.equal(g.harm('Twirl', 0), 0)
  const h = match(t, ['Twirl'], ['Plain'], {}, [], [true]); h.pass(0); h.attack('Tap', 1); assert.equal(h.harm('Twirl', 0), 50)
  const i = match(t, ['Plain', 'Twirl'], ['Plain'], {}, [], [false]); i.pass(0); i.attack('Tap', 1); assert.equal(i.harm('Plain', 0), 50, 'only while Active')
  const j = match(t, ['Twirl'], ['Stage1'], {}, [], [false]); j.pass(0); j.attack('Bash', 1); assert.equal(j.harm('Twirl', 0), 50, 'only a Basic attacker')
})

test('GX attacks do nothing to your Pokemon while the guard is Active', t => {
  const cases: [string[], number][] = [[['Ward'], 0], [['Plain'], 120]]
  for (const [bobs, left] of cases) {
    const g = match(t, ['GXer'], bobs); g.attack('Boom', 0); assert.equal(g.harm(bobs[0], 1), left)
  }
  const h = match(t, ['GXer'], ['Ward', 'Next']); h.pass(0); h.attack('Tap', 1); assert.equal(h.harm('GXer', 0), 50, 'only GX attacks')
})

test('Weakness of one type can be left out', t => {
  const g = match(t, ['Psychic'], ['PWeak', 'ZoneCard']); g.attack('Tap'); assert.equal(g.harm('PWeak'), 50)
  const h = match(t, ['Dark'], ['DWeak', 'DarkZone']); h.attack('Tap'); assert.equal(h.harm('DWeak'), 50)
  const i = match(t, ['Dark'], ['DWeak']); i.attack('Tap'); assert.equal(i.harm('DWeak'), 100)
})

test('a body damages the opposing Benched Pokemon that becomes Active', t => {
  const g = match(t, ['Spiker'], ['Plain', 'Weak']); g.pass(0); g.view(1).do({ do: 'retreat' }); g.settle()
  assert.equal(g.harm('Weak', 1), 10)
  const h = match(t, ['Spiker'], ['Plain', 'Weak']); h.pass(0); h.card('Spiker').turn = 3; h.view(1).do({ do: 'retreat' }); h.settle()
  assert.equal(h.harm('Weak', 1), 0, 'it does not work while Asleep')
})

test('half the damage, rounded down to the nearest 10', t => {
  for (const name of ['HalfA', 'HalfB'] as const) {
    const g = match(t, ['Plain'], [name]); g.attack('Tap'); assert.equal(g.harm(name), 20, name)
    const h = match(t, ['Psychic'], [name]); h.card(name, 1).counters.white = 1; h.attack('Tap'); assert.equal(h.harm(name, 1), 30)
  }
})

test('a body watches for Basic Pokemon coming onto the Bench and damages them', t => {
  const g = match(t, ['Eyer'], ['Plain'], {}, []); g.pass(0); g.give(['Next'], 1); g.place('Next', 1, 1)
  assert.equal(g.harm('Next', 1), 20)
  const h = match(t, ['Eyer'], ['Plain'], {}, ['Next']); h.place('Next', 0, 1); assert.equal(h.harm('Next', 0), 0, 'only the opponent')
  const i = match(t, ['Plain', 'Eyer'], ['Plain'], {}, []); i.pass(0); i.give(['Next'], 1); i.place('Next', 1, 1); assert.equal(i.harm('Next', 1), 0, 'only while Active')
})

test('a power that damages every Baby or Basic Pokemon coming onto the Bench ignores Weakness and Resistance', t => {
  const g = match(t, ['Kiln'], ['Plain'], {}, []); g.pass(0); g.give(['Weak'], 1); g.place('Weak', 1, 1); assert.equal(g.harm('Weak', 1), 10)
  const h = match(t, ['Kiln'], ['Plain'], {}, ['BabyCard']); h.place('BabyCard', 0, 1); assert.equal(h.harm('BabyCard', 0), 10)
  const i = match(t, ['Kiln'], ['Plain'], {}, []); i.pass(0); i.give(['Next'], 1); i.card('Kiln').turn = 3; i.place('Next', 1, 1); assert.equal(i.harm('Next', 1), 0)
})

test('Pokemon that evolve trigger once for each evolution, but one body does not stack', t => {
  const g = match(t, ['PulseA'], ['Plain'], {}, []); g.give(['Stage1', 'Stage2'], 1); g.pass(0); g.evolve('Plain', 'Stage1', 1)
  assert.equal(g.harm('Stage1', 1), 20)
  g.evolve('Stage1', 'Stage2', 1); assert.equal(g.harm('Stage2', 1), 40)
  const h = match(t, ['PulseA', 'PulseB'], ['Plain'], {}, []); h.give(['Stage1'], 1); h.pass(0); h.evolve('Plain', 'Stage1', 1); assert.equal(h.harm('Stage1', 1), 20)
  const i = match(t, ['PulseC'], ['Plain'], {}, []); i.give(['Stage1'], 1); i.pass(0); i.evolve('Plain', 'Stage1', 1); assert.equal(i.harm('Stage1', 1), 40)
})

test('Energy attached from the hand to a Pokemon V triggers for either player', t => {
  const g = match(t, ['Shock', 'Vee'], ['Plain', 'Vee'], {}, ['Fire Energy'])
  g.tie('Fire Energy', 'Vee'); assert.equal(g.harm('Vee', 0), 20)
  g.pass(0)
  g.give(['Water Energy', 'Psychic Energy'], 1); g.tie('Water Energy', 'Vee', 1); assert.equal(g.harm('Vee', 1), 20)
  g.tie('Psychic Energy', 'Plain', 1); assert.equal(g.harm('Plain', 1), 0)
})

test('a Stadium puts damage counters on Basic non-Darkness Pokemon coming from the hand', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['Rally', 'Next', 'DarkBasic'])
  g.lay('Rally'); g.place('Next', 0, 1); assert.equal(g.harm('Next', 0), 20)
  g.place('DarkBasic', 0, 2); assert.equal(g.harm('DarkBasic', 0), 0)
  g.pass(0); g.give(['Next'], 1); g.place('Next', 1, 1); assert.equal(g.harm('Next', 1), 20)
})

test('putting a card in the Lost Zone fails the attack when there is none to put', t => {
  const g = match(t, ['LostClaw'], ['Plain']); g.attack('Claw'); assert.equal(g.harm('Plain'), 0)
  const h = match(t, ['LostClaw'], ['Plain'], {}, ['Next']); h.attack('Claw'); assert.equal(h.harm('Plain'), 70)
})

test('the new wordings read as whole cards', () => {
  const read = (text: string) => readPokemon({ name: 'Zed', text, hp: '100' })
  assert.ok(read(CARDS.Curfew.Text).every(l => l.kind !== 'manual'))
  assert.ok(read(CARDS.Shade.Text).every(l => l.kind !== 'manual'))
  assert.ok(read(CARDS.Eyer.Text).every(l => l.kind !== 'manual'))
  assert.ok(read(CARDS.Kiln.Text).every(l => l.kind !== 'manual'))
  assert.ok(read(CARDS.PulseC.Text).every(l => l.kind !== 'manual'))
})

test('a Stadium that does not name the hand also sees Pokemon from the deck, other wordings do not', t => {
  const find = (g: ReturnType<typeof match>) => { const q = g.q()!; g.a.do({ do: 'answer', step: q.step, port: 'pick', ids: [q.cards!.find(c => c.ok && c.front.name === 'Next')!.id] }) }
  const g = match(t, ['Plain'], ['Plain'], {}, ['Rally', 'Finder']); g.give(['Next'], 0, g.rules.deck!); g.lay('Rally'); g.put(g.a, 'Finder', 1.32, -0.72, true); find(g); assert.equal(g.harm('Next', 0), 20)
  const h = match(t, ['Caller'], ['Plain'], { a: ['Fire Energy'] }, ['Rally']); h.give(['Next'], 0, h.rules.deck!); h.lay('Rally'); h.attack('Call'); find(h); assert.equal(h.harm('Next', 0), 20, 'also when that ends the turn'); assert.equal(h.data.turn.seat, 1)
  const i = match(t, ['Plain'], ['Eyer'], {}, ['Finder']); i.give(['Next'], 0, i.rules.deck!); i.put(i.a, 'Finder', 1.32, -0.72, true); find(i); assert.ok(i.card('Next')); assert.equal(i.harm('Next', 0), 0, 'only from the hand')
})
