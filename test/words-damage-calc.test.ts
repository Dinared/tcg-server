import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(undefined, { Weakness: 'Fighting x2' }), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Big: mon('[C] Wait: 10 damage.', { HP: '400' }),
  Evolved: mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Plain' }),
  'EvolvedFire': mon('[C] Tap: 50 damage.', { Stage: 'Stage 1 - Plain' }),
  Dark: mon('[C] Tap: 60 damage.', { Type: 'Darkness' }), Metal: mon('[C] Tap: 60 damage.', { Type: 'Metal' }), Colorless: mon('[C] Tap: 60 damage.', { Type: 'Colorless' }),
  Light: mon('[C] Tap: 30 damage.'), Spark: mon(undefined, { Type: 'Water', Weakness: 'Lightning x2' }),
  Guard: { Stage: 'Trainer - Pokemon Tool', Text: 'Any damage done to the Pokemon this card is attached to by attacks is reduced by 20 (after applying Weakness and Resistance).' },
  'Fire Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Metal Energy': { Stage: 'Energy' },
  Swallow: mon("[C] Swallow: 50+ damage. If, before doing damage, your opponent's Active Pokemon has fewer remaining HP than this Pokemon, this attack does 50 more damage."),
  SwallowMore: mon("[C] Swallow: 30+ damage. If, before doing damage, your opponent's Active Pokemon has more remaining HP than this Pokemon, this attack does 60 more damage."),
  Assure: mon("[C] Assure: 30 damage. As long as the Defending Pokemon's remaining HP is 60 or less, this attack's base damage is 60 instead of 30."),
  Fangs: mon("[C] Fangs: 40 damage. If, before this Pokemon does damage, the Defending Pokemon has no damage counters on it, this attack does nothing."),
  Relay: mon('[C] Tap: 50 damage.'), Partner: mon('[C] Tap: 50 damage.'),
  Selfish: mon("Ability: Rally. Your Selfish's attacks do 10 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance). | [C] Tap: 50 damage."),
  Huddle: mon("Ability: Huddle. As long as this Pokemon is on your Bench, your Relay's attacks do 30 more damage to your opponent's Active Evolution Pokemon (before applying Weakness and Resistance). | [C] Tap: 50 damage."),
  Duo: mon("Ability: Duo. As long as this Pokemon is on your Bench, your Relay's and Partner's attacks do 20 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance). | [C] Tap: 50 damage."),
  WardD: mon("Poke-Body: Shade. Whenever a [D] Pokemon damages 1 of your Pokemon, reduce that damage by 30 (after applying Weakness and Resistance). This power stops working if you have more than 1 WardD in play. (This power works even if WardD is Asleep, Confused, or Paralyzed.) | [C] Tap: 10 damage."),
  WardM: mon("Poke-Body: Shade. Whenever a [M] Pokemon damages 1 of your Pokemon, reduce that damage by 30 (after applying Weakness and Resistance). | [C] Tap: 10 damage."),
  WardC: mon("Poke-Body: Shade. Whenever a [C] Pokemon damages 1 of your Pokemon, reduce that damage by 30 (after applying Weakness and Resistance). | [C] Tap: 10 damage."),
  FangDiff: mon("[C] Fang: 30+ damage. This attack does 30 damage plus 20 damage times the number of your opponent's Benched Pokemon minus the number of your Benched Pokemon. (For example, if your opponent has 3 Benched Pokemon and you have 1, this attack will do 30 damage plus 40 more damage.)"),
  BackDiff: mon("[C] Back: 30+ damage. This attack does 30 damage plus 10 more damage times the number of your Benched Pokemon minus the number of your opponent's Benched Pokemon."),
  Lash: mon('[C] Lash: 50+ damage. Flip a coin until you get tails. This attack does 50 more damage for each heads. If the first flip is tails, the Defending Pokemon is now Paralyzed.'),
  Tally: mon('[C] Tally: 20+ damage. This attack does 100 more damage for each Prize card your opponent took during their last turn.'),
  Snatch: mon('[C] Snatch: Take 2 Prize cards.', { HP: '400' }),
  Many: mon("[C] Many: 70+ damage. This attack does 10 more damage for each other Pokemon in play (both yours and your opponent's)."),
  Circle: mon("[C] Circle: 10x damage. Does 10 damage times the number of Pokemon in play (both yours and your opponent's), excluding Circle."),
  Giga: mon("[L] Giga: 30 damage. Choose 3 of your opponent's Benched Pokemon and this attack does 10 damage to each of them. (Don't apply Weakness and Resistance for Benched Pokemon.) If your opponent has fewer than 3 Benched Pokemon, do the damage to each of them.", { Type: 'Lightning' }),
  Boost: mon('[P] Fume: This Pokemon is now Poisoned. | [P] Boost: 80+ damage. If this Pokemon is Poisoned, this attack does 80 more damage. Then, remove that Special Condition from this Pokemon.'),
  IronSkin: mon('Ability: Iron Skin. If this Pokemon has any [M] Energy attached to it, it has no Weakness. | [C] Tap: 10 damage.', { Type: 'Water', Weakness: 'Fire x2' }),
  Half: mon("Poke-Body: Soft Shell. Whenever an attack (even your own) does damage to this Pokemon (after applying Weakness and Resistance), that attack does half the damage to this Pokemon (rounded down to the nearest 10). (Any other effects of attacks still happen.) | [C] Tap: 10 damage."),
  Thick: mon('Poke-Body: Thick Shell. All damage done by attacks to this Pokemon from Evolved Pokemon is reduced by 10 (after applying Weakness and Resistance). | [C] Tap: 10 damage.'),
  Wall: mon("Ability: Wall. Prevent all damage done to your Benched Pokemon by your opponent's attacks. Your opponent's attacks and Abilities can't put damage counters on your Benched Pokemon. | [C] Tap: 10 damage."),
  Duster: mon("[C] Dust: Put 2 damage counters on each of your opponent's Pokemon."),
  Strip: mon("[C][C] Strip: Choose 1 of your opponent's Pokemon. This attack does 20 damage to that Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.) Before doing damage, discard all Pokemon Tool cards attached to that Pokemon."),
  Stare: mon("[C] Stare: Choose 1 of your opponent's Pokemon. This attack does 10 damage to that Pokemon. Don't apply Weakness and Resistance for this attack. (Any other effects that would happen after applying Weakness and Resistance still happen.) If that Pokemon has a Pokemon Power, that power stops working until the end of your opponent's next turn."),
  Weakling: mon('[C] Tap: 10 damage.', { Weakness: 'Fire x2' }),
  Aura: mon("Pokemon Power: Aura. As long as this Pokemon is your Active Pokemon, this Pokemon's attacks do 30 more damage to the Defending Pokemon (before applying Weakness and Resistance). | [C] Tap: 20 damage."),
  Moon: mon('[P] Moon: For each of your opponent\'s Pokemon in play, attach a [P] Energy card from your discard pile to your Pokemon in any way you like.'),
  Convert: mon('[C] Convert: Choose [R] or [W] type. Until the Defending Pokemon leaves the Active Spot, its Weakness is now that type. (The amount of Weakness doesn\'t change.) | [C] Tap: 50 damage.'),
  Reaction: mon('[G] Reaction: 40+ damage. If the Defending Pokemon is affected by any Special Conditions, this attack does 40 damage plus 40 more damage for each of those Special Conditions.', { Type: 'Grass' }),
  AllBench: mon('[C] Cannon: 100+ damage. If all your Benched Pokemon have at least 1 damage counter on them, this attack does 120 more damage.'),
  Defog: mon('[C][C] Defog: 40 damage. Before doing damage, you may discard any Stadium card in play. If you do, this attack\'s base damage is 70 instead of 40.'),
  Field: { Stage: 'Trainer - Stadium', Text: 'Look around.' },
}
type G = ReturnType<typeof setup>
function setup(t: TestContext, anns: string[], bobs: string[], o: { on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) {
  const on = { a: o.on?.a ?? ['Fire Energy', 'Fire Energy'], b: o.on?.b ?? ['Fire Energy', 'Fire Energy'] }
  const g = duel(t, CARDS, anns, bobs, on, o.hand ?? []), { game } = g.room, { rules } = game
  const coins = [...(o.coins ?? [true])]
  game.coin = () => coins.length > 1 ? coins.shift()! : coins[0]
  const q = (v: any = g.a) => g.q(v)
  const uses = (v: any, name: string) => {
    v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const ask = g.q(v); if (!ask) return false
    const c = ask.choices.find(c => c.port === 'attack' && c.label.startsWith(name))
    if (!c) { const no = ask.choices.find(c => c.port === 'no'); if (no) v.do({ do: 'answer', step: ask.step, port: 'no' }); return false }
    v.do({ do: 'answer', step: ask.step, port: 'attack', value: c.value }); return true
  }
  const pass = (v: any = g.a) => v.do({ do: 'turnto', by: 1 })
  const pick = (...want: string[]) => {
    const ask = q()!; assert.ok(ask, 'a choice is asked'); const ids: string[] = []
    for (const n of want) { const c = ask.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} can be chosen`); ids.push(c.id) }
    g.a.do({ do: 'answer', step: ask.step, port: 'pick', ids })
  }
  const choose = (label: string) => { const ask = q()!; assert.ok(ask, 'a choice is asked'); const c = ask.choices.find(c => c.label === label); assert.ok(c, `choice ${label}`); g.a.do({ do: 'answer', step: ask.step, port: c.port, value: c.value }) }
  const stock = (seat: number, n: number, name = 'Plain') => game.add(seat, Array.from({ length: n }, () => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), 'Prizes', 'x')
  const discard = (seat: number, names: string[]) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), rules.discard!, 'x')
  const attached = (name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat).id).length
  return { ...g, uses, pass, pick, choose, stock, discard, attached, harm: g.harm, card: g.card }
}
const hit = (g: G, name: string, target = 'Plain') => { const before = g.harm(target); assert.ok(g.uses(g.a, name)); return g.harm(target) - before }

test('damage before the attack can depend on remaining HP and base damage', t => {
  const a = setup(t, ['Swallow'], ['Plain']); a.card('Plain', 1).counters.white = 13; assert.equal(hit(a, 'Swallow'), 100)
  const b = setup(t, ['Swallow'], ['Plain']); assert.equal(hit(b, 'Swallow'), 50, 'same HP is not fewer')
  const c = setup(t, ['SwallowMore'], ['Big']); assert.equal(hit(c, 'Swallow', 'Big'), 90)
  const d = setup(t, ['SwallowMore'], ['Plain']); assert.equal(hit(d, 'Swallow'), 30)
  const e = setup(t, ['Assure'], ['Plain']); e.card('Plain', 1).counters.white = 15; assert.equal(hit(e, 'Assure'), 60)
  const f = setup(t, ['Assure'], ['Plain']); f.card('Plain', 1).counters.white = 10; assert.equal(hit(f, 'Assure'), 30)
  const g = setup(t, ['Fangs'], ['Plain']); assert.equal(hit(g, 'Fangs'), 0)
  const h = setup(t, ['Fangs'], ['Plain']); h.card('Plain', 1).counters.white = 1; assert.equal(hit(h, 'Fangs'), 40)
})

test('attacks named by a Pokémon of the same side do more, while on the Bench or for two names', t => {
  assert.equal(hit(setup(t, ['Selfish'], ['Plain']), 'Tap'), 60, 'its own name')
  assert.equal(hit(setup(t, ['Partner', 'Selfish'], ['Plain']), 'Tap'), 50, 'another one is not named')
  const h = setup(t, ['Relay', 'Huddle'], ['Evolved']); assert.equal(hit(h, 'Tap', 'Evolved'), 80)
  const p = setup(t, ['Relay', 'Huddle'], ['Plain']); assert.equal(hit(p, 'Tap'), 50, 'only an evolution is hit harder')
  assert.equal(hit(setup(t, ['Relay', 'Duo'], ['Plain']), 'Tap'), 70)
  assert.equal(hit(setup(t, ['Partner', 'Duo'], ['Plain']), 'Tap'), 70)
})

test('a type of attacker does less to all of your Pokémon, unless another copy is in play', t => {
  for (const [attack, ward] of [['Dark', 'WardD'], ['Metal', 'WardM'], ['Colorless', 'WardC']] as const) {
    const g = setup(t, ['Plain', ward], [attack]); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Plain', 0), 30, attack)
  }
  const h = setup(t, ['Plain', 'WardD'], ['Plain']); h.pass(h.a); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Plain', 0), 50, 'another type')
  const k = setup(t, ['Plain', 'WardD', 'WardD'], ['Dark']); k.pass(k.a); assert.ok(k.uses(k.b, 'Tap')); assert.equal(k.harm('Plain', 0), 60, 'two copies stop it')
  const s = setup(t, ['Plain', 'WardD'], ['Dark']); s.card('WardD', 0).turn = 3; s.pass(s.a); assert.ok(s.uses(s.b, 'Tap')); assert.equal(s.harm('Plain', 0), 30, 'it still works when Asleep')
})

test('the number of Benched Pokémon on each side can be subtracted, but never below none', t => {
  assert.equal(hit(setup(t, ['FangDiff', 'Next'], ['Plain', 'Next', 'Wet']), 'Fang'), 50)
  assert.equal(hit(setup(t, ['FangDiff', 'Next', 'Wet'], ['Plain', 'Next']), 'Fang'), 30)
  assert.equal(hit(setup(t, ['BackDiff', 'Next', 'Wet'], ['Plain', 'Next']), 'Back'), 40)
  assert.equal(hit(setup(t, ['BackDiff', 'Next'], ['Plain', 'Next', 'Wet']), 'Back'), 30)
})

test('until tails: first tails ends the run and applies its condition', t => {
  const g = setup(t, ['Lash'], ['Plain'], { coins: [false] }); assert.equal(hit(g, 'Lash'), 50); assert.equal(g.card('Plain', 1).turn, 1, 'Paralyzed')
  const h = setup(t, ['Lash'], ['Plain'], { coins: [true, true, false] }); assert.equal(hit(h, 'Lash'), 150); assert.equal(h.card('Plain', 1).turn, 0)
})

test('Prize cards the opponent took on their last turn add damage', t => {
  const g = setup(t, ['Tally'], ['Snatch']); g.stock(1, 3); g.pass(g.a); assert.ok(g.uses(g.b, 'Snatch')); assert.equal(hit(g, 'Tally', 'Snatch'), 220)
  const h = setup(t, ['Tally'], ['Snatch']); h.stock(1, 3); assert.equal(hit(h, 'Tally', 'Snatch'), 20)
})

test('Pokémon in play are counted but never this one', t => {
  assert.equal(hit(setup(t, ['Many', 'Next'], ['Plain', 'Wet']), 'Many'), 100)
  assert.equal(hit(setup(t, ['Circle', 'Next'], ['Plain', 'Wet']), 'Circle'), 30)
})

test('fewer than three Benched Pokémon all take the damage without Weakness or Resistance', t => {
  const g = setup(t, ['Giga'], ['Plain', 'Spark', 'Wet'], { on: { a: ['Lightning Energy'], b: [] } }); assert.ok(g.uses(g.a, 'Giga'))
  assert.ok(!g.q()); assert.deepEqual([g.harm('Plain'), g.harm('Spark'), g.harm('Wet')], [30, 10, 10])
})

test('a Special Condition adds damage and is then removed', t => {
  const g = setup(t, ['Boost'], ['Big'], { on: { a: ['Psychic Energy'], b: [] } }); assert.ok(g.uses(g.a, 'Fume')); assert.ok(g.uses(g.b, 'Wait')); assert.ok(g.uses(g.a, 'Boost'))
  assert.equal(g.harm('Big'), 160); assert.equal(g.card('Boost').turn, 0)
  const h = setup(t, ['Boost'], ['Big'], { on: { a: ['Psychic Energy'], b: [] } }); assert.equal(hit(h, 'Boost', 'Big'), 80)
})

test('a Metal Energy takes away Weakness, evolved attackers are softened, and damage is halved', t => {
  assert.equal(hit(setup(t, ['Plain'], ['IronSkin']), 'Tap', 'IronSkin'), 100)
  assert.equal(hit(setup(t, ['Plain'], ['IronSkin'], { on: { a: ['Fire Energy', 'Fire Energy'], b: ['Metal Energy'] } }), 'Tap', 'IronSkin'), 50)
  assert.equal(hit(setup(t, ['Plain'], ['Thick']), 'Tap', 'Thick'), 50)
  assert.equal(hit(setup(t, ['EvolvedFire'], ['Thick']), 'Tap', 'Thick'), 40)
  assert.equal(hit(setup(t, ['Plain'], ['Half']), 'Tap', 'Half'), 20)
  assert.equal(hit(setup(t, ['Light'], ['Half']), 'Tap', 'Half'), 10)
})

test('the Bench is safe from damage and counters', t => {
  const g = setup(t, ['Duster'], ['Wall', 'Next'], { on: { a: ['Fire Energy', 'Fire Energy'], b: [] } }); assert.ok(g.uses(g.a, 'Dust'))
  assert.deepEqual([g.harm('Wall'), g.harm('Next')], [20, 0])
  const h = setup(t, ['Duster'], ['Plain', 'Next'], { on: { a: ['Fire Energy', 'Fire Energy'], b: [] } }); assert.ok(h.uses(h.a, 'Dust'))
  assert.deepEqual([h.harm('Plain'), h.harm('Next')], [20, 20])
})

test('a chosen one is stripped before it is hit, and a chosen Power stops working', t => {
  const g = setup(t, ['Strip'], ['Plain'], { on: { a: ['Fire Energy', 'Fire Energy'], b: ['Guard'] } }); assert.ok(g.uses(g.a, 'Strip'))
  assert.ok(!g.card('Guard')); assert.equal(g.harm('Plain'), 20, 'the Tool is gone before the damage')
  const s = setup(t, ['Stare'], ['Plain', 'Weakling']); assert.ok(s.uses(s.a, 'Stare')); s.pick('Weakling'); assert.equal(s.harm('Weakling'), 10, 'Weakness is not applied to the chosen one'); assert.equal(s.harm('Plain'), 0)
  const p = setup(t, ['Stare'], ['Aura']); assert.ok(p.uses(p.a, 'Stare')); assert.equal(p.harm('Aura'), 10); assert.ok(p.uses(p.b, 'Tap')); assert.equal(p.harm('Stare', 0), 20, 'the Power is off in the next turn')
})

test('each opposing Pokémon lets you attach an Energy in any way you like', t => {
  const g = setup(t, ['Moon'], ['Plain', 'Next'], { on: { a: ['Psychic Energy'], b: [] } }); g.discard(0, ['Psychic Energy', 'Psychic Energy'])
  assert.ok(g.uses(g.a, 'Moon')); while (g.q()) g.pick('Psychic Energy'); assert.equal(g.attached('Moon'), 3)
})

test('a Weakness is chosen while the Defending Pokémon stays Active, and one more Special Condition adds more', t => {
  const g = setup(t, ['Convert'], ['Plain'], { on: { a: ['Fire Energy', 'Fire Energy'], b: ['Fire Energy'] } })
  assert.ok(g.uses(g.a, 'Convert')); g.choose('Fire'); assert.ok(g.uses(g.b, 'Tap')); assert.ok(g.uses(g.a, 'Tap')); assert.equal(g.harm('Plain'), 100)
  const h = setup(t, ['Convert'], ['Plain']); assert.equal(hit(h, 'Tap'), 50)
  const r = setup(t, ['Reaction'], ['Big']); r.card('Big', 1).turn = 3; assert.equal(hit(r, 'Reaction', 'Big'), 80)
})

test('all Benched Pokémon with counters add damage, and a Stadium can be given up for base damage', t => {
  const a = setup(t, ['AllBench', 'Next'], ['Plain']); a.card('Next', 0).counters.white = 1; assert.equal(hit(a, 'Cannon'), 220)
  const b = setup(t, ['AllBench', 'Next'], ['Plain']); assert.equal(hit(b, 'Cannon'), 100)
  const c = setup(t, ['AllBench'], ['Plain']); assert.equal(hit(c, 'Cannon'), 100, 'an empty Bench is not all with counters')
  const d = setup(t, ['Defog'], ['Plain'], { hand: ['Field'] }); d.lay('Field'); assert.ok(d.uses(d.a, 'Defog'))
  const ask = d.q(); assert.ok(ask); const yes = ask.choices.find(c => c.port === 'yes'); assert.ok(yes)
  d.a.do({ do: 'answer', step: ask.step, port: 'yes', value: yes.value }); assert.equal(d.harm('Plain'), 70)
  const e = setup(t, ['Defog'], ['Plain'], { hand: ['Field'] }); e.lay('Field'); assert.ok(e.uses(e.a, 'Defog'))
  const no = e.q()!.choices.find(c => c.port === 'no'); assert.ok(no); e.a.do({ do: 'answer', step: e.q()!.step, port: 'no', value: no.value }); assert.equal(e.harm('Plain'), 40)
})

test('new wordings are read as their effects', () => {
  const ability = (text: string, name = 'Zed') => readPokemon({ name, text, hp: '100' })[0]
  const a = ability('Ability: Soft. Whenever an attack (even your own) does damage to this Pokemon (after applying Weakness and Resistance), that attack does half the damage to this Pokemon (rounded down to the nearest 10). (Any other effects of attacks still happen.)')
  assert.equal(a.kind, 'ability'); if (a.kind === 'ability') assert.deepEqual(a.always, { rule: 'halved', on: { who: 'this' } })
  const w = ability('Ability: Wall. Prevent all damage done to your Benched Pokemon by your opponent\'s attacks. Your opponent\'s attacks and Abilities can\'t put damage counters on your Benched Pokemon.')
  assert.equal(w.kind, 'ability'); if (w.kind === 'ability') assert.deepEqual([w.always, w.also], [{ rule: 'prevent', on: { side: 'you', at: 'bench' }, what: 'damage', foe: true }, [{ rule: 'no counters', on: { side: 'you', at: 'bench' } }]])
  const w2 = ability('Ability: Zone. The Weakness of each of your opponent\'s Pokemon in play is now [P]. (The amount of Weakness doesn\'t change.)')
  assert.equal(w2.kind, 'ability'); if (w2.kind === 'ability') assert.deepEqual(w2.always, { rule: 'weakness is', on: { side: 'opponent' }, types: ['P'], kept: true })
  const lock = ability('Poke-Body: Aura. As long as this Pokemon is your Active Pokemon, neither player can play Basic Pokemon or Evolution cards from his or her hand to evolve Benched Pokemon. | [C] Tap: 10 damage.')
  assert.equal(lock.kind, 'ability'); if (lock.kind === 'ability') {
    assert.deepEqual(lock.needs, { on: { who: 'this' }, at: 'active' }); assert.deepEqual(lock.always, { rule: 'cannot evolve', who: 'both', at: 'bench' })
  }
  const stand = readPokemon({ name: 'Zed', hp: '100', text: "[W] Stand: During your next turn, this Pokemon's Shot attack does 120 damage instead of 40. | [W] Shot: This attack does 40 damage to 1 of your opponent's Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)" })[0]
  assert.equal(stand.kind, 'attack')
  if (stand.kind === 'attack') assert.deepEqual(stand.steps, [{ do: 'lasting', until: 'your next turn', effect: { rule: 'deals more', on: { who: 'this' }, n: 80, attack: 'Shot' } }])
  const iron = readPokemon({ name: 'Iron Test ex', hp: '220', text: "[M][M][C] Iron-Clad Roll: 150 damage. After doing damage, you may discard all Future Booster Energy Capsules from this Pokemon. If you do, during your opponent's next turn, this Pokemon takes 150 less damage from attacks (after applying Weakness and Resistance)." })[0]
  assert.equal(iron.kind, 'attack')
  if (iron.kind === 'attack') assert.deepEqual(iron.steps, [
    { do: 'base', n: 150 },
    { do: 'may', steps: [{ do: 'strip', take: [{ n: 'all', of: [{ is: 'card', named: 'Future Booster Energy Capsule' }] }], from: { who: 'this' } }] },
    { do: 'if', test: { did: true }, steps: [{ do: 'lasting', until: "opponent's next turn", effect: { rule: 'takes less', on: { who: 'this' }, n: 150 } }] },
  ])
  const scorch = readPokemon({ name: 'Scorch', hp: '120', text: "[C] Sudden Scorching: Your opponent discards a card from their hand. If this Pokemon evolved from Seed during this turn, your opponent discards 2 more cards." })[0]
  assert.equal(scorch.kind, 'attack')
  if (scorch.kind === 'attack') assert.deepEqual(scorch.steps, [
    { do: 'by', who: 'opponent', steps: [{ do: 'discard', take: [{ n: 1, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'them' } }] },
    { do: 'if', test: { on: { who: 'this' }, grew: 'Seed' }, steps: [{ do: 'by', who: 'opponent', steps: [{ do: 'discard', take: [{ n: 2, of: [{ is: 'card' }] }], from: { zone: 'hand', who: 'them' } }] }] },
  ])
  assert.equal(readPokemon({ name: 'Zed', hp: '100', text: '[C] Odd: 10 damage. Flip 2 coins. If the first coin is tails, this attack does 20 more damage.' })[0].kind, 'manual', 'the first of two coins is not known')
})
