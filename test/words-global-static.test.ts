import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const able = (text: string, more: Record<string, string> = {}, name = 'Trait', label = 'Ability') => mon(`${label}: ${name}. ${text} | [C] Tap: 50 damage.`, more)
const trainer = (Text: string, stage = 'Trainer - Supporter') => ({ Stage: stage, Text })
const STADIUM = 'You may play only 1 Stadium card during your turn. Put it next to the Active Spot, and discard it if another Stadium comes into play. A Stadium with the same name can\'t be played.'
const SUPPORTER = 'You may play only 1 Supporter card during your turn (before your attack).'
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Seed: mon(), 'Fire Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' },
  Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, Grown: { ...mon('[C] Tap: 50 damage.'), Stage: 'Stage 1 - Seed' },
  Gate: able('As long as this Pokemon is your Active Pokemon, neither player can play Basic Pokemon or Evolution cards from their hand to evolve Benched Pokemon.', {}, 'Primal Aura', 'Poke-Body'),
  Guard: able("As long as this Pokemon is your Active Pokemon, prevent all effects of your opponent's GX attacks, including damage, done to your Pokemon."),
  Bruiser: mon('[C] Tap: 50 damage. | [C] Doom GX: 50 damage. The Defending Pokemon is now Asleep. (You can\'t use more than 1 GX attack in a game.)'),
  Zone: able("Don't apply [P] Weakness when Pokemon (both yours and your opponent's) take damage from attacks."),
  Psychic: mon('[C] Tap: 50 damage.', { Type: 'Psychic' }),
  WeakP: mon(undefined, { Type: 'Fire', Weakness: 'Psychic x2' }),
  Damp: able("Pokemon in play (both yours and your opponent's) lose all Abilities that require those Pokemon to be Knocked Out."),
  Boom: able('You must Knock Out this Pokemon in order to use this Ability. Once during your turn, you may put 5 damage counters on 1 of your opponent\'s Pokemon.'),
  Draw: able('Once during your turn, you may draw a card.'),
  Cage: { Stage: 'Trainer - Stadium', Text: "Prevent all damage counters from being placed on Benched Pokemon (both yours and your opponent's) by effects of attacks and Abilities from the opponent's Pokemon. (Damage from attacks is still taken.) | " + STADIUM },
  Spreader: able("Once during your turn, you may put 2 damage counters on 1 of your opponent's Benched Pokemon."),
  Sniper: mon("[C] Snipe: Choose 1 of your opponent's Benched Pokemon. This attack does 20 damage to that Pokemon. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Veil: able("Prevent all damage counters from being placed on your Benched Pokemon by effects of attacks used by your opponent's Basic Pokemon."),
  Piercer: mon("[C] Piece: Put 2 damage counters on 1 of your opponent's Benched Pokemon."),
  Piercer2: mon("[C] Piece: Put 2 damage counters on 1 of your opponent's Benched Pokemon.", { Stage: 'Stage 1 - Seed' }),
  ColorChange: able("As long as this Pokemon is your Active Pokemon, this Pokemon is the same type as your opponent's Active Pokemon.", {}, 'Color Change'),
  WetFoe: mon(undefined, { Type: 'Water', Weakness: 'Water x2' }),
  Growler: able("Your Stoneguard's attacks do 10 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance)."),
  Stoneguard: mon('[C] Tap: 50 damage.'),
  PairBoost: able("Your PairBoost's and PairBoost-GX's attacks do 20 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance)."),
  'PairBoost-GX': mon('[C] Tap: 50 damage.'),
  Cheer: able("As long as this Pokemon is on your Bench, your Stoneguard's attacks do 30 more damage to your opponent's Active Evolution Pokemon (before applying Weakness and Resistance)."),
  Order: able('As long as this Pokemon is in the Active Spot, your turn does not end when you use Finish.'),
  Extend: able('As long as this Pokemon is your Active Pokemon, your turn does not end when you play Finish.'),
  Finish: trainer('Draw a card. Your turn ends. | ' + SUPPORTER),
  Spring: { Stage: 'Trainer - Stadium', Text: 'Whenever a Pokemon (yours or your opponent\'s) is healed, double the amount of damage healed. | ' + STADIUM },
  Doctor: able('Once during your turn (before your attack), you may heal 30 damage from this Pokemon.'),
  Shade: able("As long as this Pokemon is on your Bench, {*} (Prism Star) Pokemon in play (both yours and your opponent's) can't attack and have no Abilities."),
  PrismPal: mon('[C] Tap: 50 damage.', { Stage: 'Basic (Prism Star)' }),
  PrismSearch: trainer('Search your deck for up to 2 {*} (Prism Star) cards, reveal them, and put them into your hand. Then, shuffle your deck. | ' + SUPPORTER),
  PrismA: { ...mon(), Stage: 'Basic (Prism Star)' }, PrismB: { ...mon(), Stage: 'Trainer - Supporter (Prism Star)' },
  'Sky VSTAR': { ...mon('[C] Mark: 100 damage. | [C] Star Blank: Until this Pokemon leaves play, it gains an Ability that has the effect \'\'Your opponent\'s Pokemon V in play, except any Sky VSTAR, have no Abilities.\'\' (You can\'t use more than 1 VSTAR Power in a game.)', { Type: 'Psychic', HP: '250' }), Stage: 'VSTAR - Sky V' },
  OtherV: able('Once during your turn, you may draw a card.', { Stage: 'Basic (V)' }),
  StarWeak: { ...mon('[C] Star Cipher: Until this Pokemon leaves play, it gains an Ability that has the effect \'\'The Weakness of each of your opponent\'s Pokemon in play is now [P]. (The amount of Weakness doesn\'t change.)\'\' (You can\'t use more than 1 VSTAR Power in a game.) | [P] Blast: 50 damage.', { Type: 'Psychic', HP: '250' }), Stage: 'VSTAR - Star Weak' },
  Flame: mon(undefined, { Type: 'Fire', Weakness: 'Water x2' }),
  Hunter: mon('[C] Strike: If the Defending Pokemon is a Team Plasma Pokemon, it is Knocked Out. (If the Defending Pokemon is not a Team Plasma Pokemon, this attack does nothing.)'),
  PlasmaFoe: mon(undefined, { Stage: 'Basic (Plasma)' }),
  Silence: trainer("Until the end of your opponent's next turn, each Pokemon in play, in each player's hand, and in each player's discard pile has no Abilities. (This includes cards that come into play on that turn.) | " + SUPPORTER),
  ShadowHit: mon('[C] Shade: 40 damage. Until the end of your opponent\'s next turn, each Pokemon your opponent has in play, in their hand, and in their discard pile has no Abilities. (This includes cards that come into play on that turn.)'),
  Riser: mon('Ability: Return. Once during your turn, if this Pokemon is in your discard pile, you may put it onto your Bench. If you do, put 3 damage counters on this Pokemon. | [C] Tap: 10 damage.'),
  RiserGX: mon('Ability: Return. Once during your turn, if this Pokemon is in your discard pile, you may put it onto your Bench. If you do, put 3 damage counters on this Pokemon. | [C] Tap: 10 damage.', { Stage: 'Basic (GX)' }),
  Freezing: able("As long as this Pokemon is your Active Pokemon, your opponent's Pokemon-GX and Pokemon-EX in play, in their hand, and in their discard pile have no Abilities, except for Freezing Gaze.", {}, 'Freezing Gaze'),
  Freezer: mon('[C] Freeze: 10 damage. Until the end of your next turn, each player can\'t play any Supporter or Stadium cards from his or her hand.'),
  Yell: trainer('Draw a card. | ' + SUPPORTER),
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game; game.coin = () => false
  const add = (seat: number, names: string[], zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const q = (v: import('./room.ts').Viewer | number = g.a) => g.last(typeof v === 'number' ? (v ? g.b : g.a) : v)?.question
  const pick = (v: import('./room.ts').Viewer, names: string[]) => {
    const qq = q(v); assert.ok(qq?.cards, 'there is a card to pick')
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = (qq.cards as { id: string; ok: boolean; front: { name: string } }[]).find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} can be chosen`); ids.push(c.id) }
    v.do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const rest = (seat = 0) => {
    const v = seat ? g.b : g.a
    for (let i = 0; i < 20; i++) {
      const qq = q(seat); if (!qq) break
      if (qq.cards) { const l = (qq.cards as { id: string; ok: boolean }[]).filter(c => c.ok).slice(0, Math.max(qq.least ?? 1, 1)); v.do({ do: 'answer', step: qq.step, port: 'pick', ids: l.map(c => c.id) }) }
      else { const c = qq.choices[0]; v.do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
    }
  }
  const use = (name: string, seat = 0) => { const v = seat ? g.b : g.a; v.do({ do: 'ability', id: g.card(name, seat)!.id }) }
  const attack = (name: string, seat = 0) => {
    const v = seat ? g.b : g.a
    v.do({ do: 'attack' }); const qq = q(seat)
    if (qq?.choices.some(c => c.port === 'attack')) { const c = qq.choices.find(c => c.label.startsWith(name)); assert.ok(c, `attack ${name}`); v.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value }) }
  }
  const play = (n: string) => g.put(g.a, n, 1.32, -0.72, true)
  const lay = (n: string) => g.a.do({ do: 'pile', ids: [g.a.hand().find(c => c.front.name === n)!.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' })
  return { ...g, add, pile, q, pick, rest, use, attack, play, lay }
}

test('the wordings of global passives are read as data', () => {
  const read = (text: string, name = 'Zed') => readPokemon({ name, text, hp: '100' })[0]
  const ability = (text: string, name = 'Zed') => { const l = read(`Ability: Trait. ${text} | [C] Tap: 10 damage.`, name); assert.equal(l.kind, 'ability', text); return l.kind === 'ability' ? l : undefined! }
  assert.deepEqual(ability('As long as this Pokemon is your Active Pokemon, neither player can play Basic Pokemon or Evolution cards from their hand to evolve Benched Pokemon.').always, { rule: 'cannot evolve', who: 'both', at: 'bench' })
  assert.deepEqual(ability("As long as this Pokemon is your Active Pokemon, prevent all effects of your opponent's GX attacks, including damage, done to your Pokemon.").always, { rule: 'prevent', on: { side: 'you' }, what: 'all', foe: true, gx: true })
  assert.deepEqual(ability("Don't apply [P] Weakness when Pokemon (both yours and your opponent's) take damage from attacks.").always, { rule: 'no weakness', on: { side: 'both' }, weak: 'P' })
  assert.deepEqual(ability("Pokemon in play (both yours and your opponent's) lose all Abilities that require those Pokemon to be Knocked Out.").always, { rule: 'no abilities', on: { side: 'both' }, labels: ['Ability'], fatal: true })
  assert.deepEqual(ability('As long as this Pokemon is in the Active Spot, your turn does not end when you use Finish.').always, { rule: 'turn goes on', on: { who: 'this' }, played: 'Finish' })
  assert.deepEqual(ability('Prevent all damage counters from being placed on your Benched Pokemon by effects of attacks used by your opponent\'s Basic Pokemon.').always, { rule: 'no counters', on: { side: 'you', at: 'bench' }, attack: true, from: [{ is: 'pokemon', stage: 'basic' }] })
  const vstar = read('[C] Star: Until this Pokemon leaves play, it gains an Ability that has the effect \'\'Your opponent\'s Pokemon V in play, except any Thing VSTAR, have no Abilities.\'\' (You can\'t use more than 1 VSTAR Power in a game.)', 'Thing VSTAR')
  assert.equal(vstar.kind, 'attack')
  if (vstar.kind === 'attack') assert.deepEqual(vstar.steps, [{ do: 'lasting', until: 'it leaves', effect: { rule: 'no abilities', on: { side: 'opponent', tag: 'V' }, labels: ['Ability'], unless: [{ is: 'pokemon', named: 'Thing VSTAR' }] }, bond: 'this' }])
  assert.equal(vstar.kind === 'attack' && vstar.vstar, true)
  const locked = read('Ability: Trait. As long as this Pokemon is on your Bench, {*} (Prism Star) Pokemon in play (both yours and your opponent\'s) can\'t attack and have no Abilities. | [C] Tap: 10 damage.')
  assert.equal(locked.kind, 'ability'); if (locked.kind === 'ability') {
    assert.deepEqual(locked.always, { rule: 'no attack', on: { side: 'both', trait: 'Prism Star' } })
    assert.deepEqual(locked.also, [{ rule: 'no abilities', on: { side: 'both', trait: 'Prism Star' }, labels: ['Ability'] }])
  }
  const prism = read('Search your deck for up to 2 {*} (Prism Star) cards, reveal them, and put them into your hand. Then, shuffle your deck.')
  assert.equal(prism.kind, 'play'); if (prism.kind === 'play') assert.deepEqual(prism.steps[0], { do: 'take', take: [{ n: 2, upTo: true, of: [{ is: 'card', trait: 'Prism Star' }] }], from: { zone: 'deck', who: 'you' }, reveal: true, to: { zone: 'hand', who: 'you' } })
  const until = read('[C] Freeze: 10 damage. Until the end of your next turn, each player can\'t play any Supporter or Stadium cards from his or her hand.')
  assert.equal(until.kind, 'attack'); if (until.kind === 'attack') assert.deepEqual(until.steps, [
    { do: 'lasting', until: "opponent's next turn", effect: { rule: 'cannot play', who: 'both', of: [{ is: 'supporter' }, { is: 'stadium' }] } },
    { do: 'lasting', until: 'your next turn', effect: { rule: 'cannot play', who: 'both', of: [{ is: 'supporter' }, { is: 'stadium' }] } },
  ])
})

test('neither player evolves Benched Pokemon while the active ability forbids it', t => {
  const g = match(t, ['Gate', 'Seed'], ['Plain', 'Seed']); g.add(0, ['Sprout'], HAND); g.add(1, ['Sprout'], HAND)
  const a = g.data.seats[0].piles[HAND].find(c => g.data.prints[c.print].name === 'Sprout')!, b = g.data.seats[1].piles[HAND].find(c => g.data.prints[c.print].name === 'Sprout')!
  g.a.do({ do: 'evolve', id: a.id, on: g.card('Seed')!.id }); assert.ok(!g.card('Sprout', 0), 'the Bench is blocked'); assert.ok(g.card('Seed', 0))
  g.b.do({ do: 'evolve', id: b.id, on: g.card('Seed', 1)!.id }); assert.ok(!g.card('Sprout', 1), 'for the other side too')
  const h = match(t, ['Plain', 'Gate', 'Seed'], ['Plain']); h.add(0, ['Sprout'], HAND); const c = h.data.seats[0].piles[HAND].find(c => h.data.prints[c.print].name === 'Sprout')!
  h.a.do({ do: 'evolve', id: c.id, on: h.card('Seed')!.id }); assert.ok(h.card('Sprout', 0), 'it only counts in the Active Spot')
})

test('GX attacks are stopped only by the active guard', t => {
  for (const active of [true, false]) {
    const g = match(t, active ? ['Guard'] : ['Plain', 'Guard'], ['Bruiser'], { b: ['Fire Energy'] }); g.data.turn.seat = 1
    g.b.do({ do: 'attack' }); const q = g.q(g.b)!; const choice = q.choices.find(c => c.label.startsWith('Doom GX'))!; assert.ok(choice)
    g.b.do({ do: 'answer', step: q.step, port: 'attack', value: choice.value }); g.rest(1)
    assert.equal(g.harm(active ? 'Guard' : 'Plain', 0), active ? 0 : 50, active ? 'active' : 'on the Bench')
    assert.equal(g.card(active ? 'Guard' : 'Plain', 0)!.turn, active ? 0 : 3, active ? 'the effect is stopped too' : 'asleep applies')
  }
  const g = match(t, ['Guard'], ['Bruiser'], { b: ['Fire Energy'] }); g.data.turn.seat = 1; g.attack('Tap', 1); g.rest(1); assert.equal(g.harm('Guard', 0), 50, 'another attack still works')
})

test('Weakness of one type can be ignored, for both sides', t => {
  for (const [withZone, left] of [[true, 50], [false, 100]] as const) {
    const g = match(t, withZone ? ['Psychic', 'Zone'] : ['Psychic'], ['WeakP'], { a: ['Fire Energy'] }); g.hit(); assert.equal(g.harm('WeakP'), left, withZone ? 'ignored' : 'applied')
  }
})

test('Abilities that require Knocking Out the user do not work while damp', t => {
  const g = match(t, ['Boom', 'Draw'], ['Plain', 'Damp']); g.use('Boom'); assert.match(g.said()!, /can't use Trait, because of Damp/); g.add(0, ['Plain']); g.use('Draw'); g.rest(); assert.equal(g.pile(HAND, 0).length, 1)
  const h = match(t, ['Boom'], ['Plain']); h.use('Boom'); assert.ok(h.q())
})

test('damage counters on the Bench are stopped by a stadium or by a basic-only veil', t => {
  const g = match(t, ['Plain', 'Next'], ['Spreader', 'Plain'], {}, ['Cage']); g.lay('Cage'); g.data.turn.seat = 1; g.use('Spreader', 1); g.rest(1); assert.equal(g.harm('Next', 0), 0, 'the stadium stops counters from an Ability')
  const h = match(t, ['Plain', 'Next'], ['Sniper'], { b: ['Fire Energy'] }, ['Cage']); h.lay('Cage'); h.data.turn.seat = 1; h.attack('Snipe', 1); if (h.q(h.b)) h.pick(h.b, ['Next']); h.rest(1); assert.equal(h.harm('Next', 0), 20, 'damage from an attack still lands')
  const i = match(t, ['Veil', 'Next'], ['Piercer'], { b: ['Fire Energy'] }); i.data.turn.seat = 1; i.attack('Piece', 1); if (i.q(i.b)) i.pick(i.b, ['Next']); i.rest(1); assert.equal(i.harm('Next', 0), 0, 'a Basic attack is stopped')
  const j = match(t, ['Veil', 'Next'], ['Piercer2'], { b: ['Fire Energy'] }); j.data.turn.seat = 1; j.attack('Piece', 1); if (j.q(j.b)) j.pick(j.b, ['Next']); j.rest(1); assert.equal(j.harm('Next', 0), 20, 'an Evolution attack is not stopped')
  const k = match(t, ['Veil', 'Next'], ['Spreader', 'Plain']); k.data.turn.seat = 1; k.use('Spreader', 1); k.rest(1); assert.equal(k.harm('Next', 0), 20, 'an Ability is not an attack')
})

test('a Pokemon can take the type of the active Pokemon of the opponent', t => {
  for (const [active, left] of [[true, 100], [false, 50]] as const) {
    const g = match(t, active ? ['ColorChange'] : ['Plain', 'ColorChange'], ['WetFoe'], { a: ['Fire Energy'] }); g.hit(); g.rest(); assert.equal(g.harm('WetFoe'), left, active ? 'Active' : 'Bench')
  }
})

test('abilities boost a named Pokemon or the named Pokemon on the Bench', t => {
  const g = match(t, ['Stoneguard', 'Growler'], ['Plain'], { a: ['Fire Energy'] }); g.hit(); assert.equal(g.harm('Plain'), 60)
  const h = match(t, ['Plain', 'Growler'], ['Plain'], { a: ['Fire Energy'] }); h.hit(); assert.equal(h.harm('Plain'), 50)
  const i = match(t, ['Stoneguard', 'Cheer'], ['Grown'], { a: ['Fire Energy'] }); i.hit(); assert.equal(i.harm('Grown'), 80)
  const j = match(t, ['Stoneguard', 'Cheer'], ['Plain'], { a: ['Fire Energy'] }); j.hit(); assert.equal(j.harm('Plain'), 50)
  const k = match(t, ['PairBoost'], ['Plain'], { a: ['Fire Energy'] }); k.hit(); assert.equal(k.harm('Plain'), 70)
  const l = match(t, ['PairBoost-GX', 'PairBoost'], ['Plain'], { a: ['Fire Energy'] }); l.hit(); assert.equal(l.harm('Plain'), 70)
  const m = match(t, ['Plain', 'PairBoost'], ['Plain'], { a: ['Fire Energy'] }); m.hit(); assert.equal(m.harm('Plain'), 50)
})

test('a turn does not end when its active ability says so', t => {
  const g = match(t, ['Order'], ['Plain'], {}, ['Finish']); g.play('Finish'); assert.equal(g.data.turn.seat, 0)
  const h = match(t, ['Extend'], ['Plain'], {}, ['Finish']); h.play('Finish'); assert.equal(h.data.turn.seat, 0)
  const i = match(t, ['Plain', 'Order'], ['Plain'], {}, ['Finish']); i.play('Finish'); assert.equal(i.data.turn.seat, 1)
  const j = match(t, ['Plain'], ['Extend'], {}, ['Finish']); j.play('Finish'); assert.equal(j.data.turn.seat, 1, 'that of the opponent does not count')
})

test('healing is doubled for both sides by a stadium', t => {
  for (const [stadium, left] of [[true, 30], [false, 60]] as const) {
    const g = match(t, ['Doctor'], ['Plain'], {}, stadium ? ['Spring'] : []); if (stadium) g.lay('Spring'); g.card('Doctor')!.counters.white = 9; g.use('Doctor'); g.rest(); assert.equal(g.harm('Doctor', 0), left)
  }
})

test('Prism Star cards are searched and can be silenced by a bench ability', t => {
  const g = match(t, ['Plain'], ['Plain'], {}, ['PrismSearch']); g.add(0, ['PrismA', 'PrismB', 'Plain']); g.play('PrismSearch'); g.pick(g.a, ['PrismA', 'PrismB']); g.rest(); assert.deepEqual(g.pile(HAND, 0).filter(n => /^Prism/.test(n)).sort(), ['PrismA', 'PrismB'])
  const h = match(t, ['Plain', 'Shade'], ['PrismPal'], { b: ['Fire Energy'] }); h.data.turn.seat = 1; h.b.do({ do: 'attack' });
  assert.equal(h.q(h.b), undefined);
  assert.equal(h.harm('Plain', 0), 0)
  const i = match(t, ['Plain'], ['PrismPal'], { b: ['Fire Energy'] }); i.data.turn.seat = 1; i.attack('Tap', 1); i.rest(1); assert.equal(i.harm('Plain', 0), 50)
})

test('a VSTAR Power gains an Ability until its Pokemon leaves play and changes Weakness', t => {
  const g = match(t, ['Sky VSTAR'], ['OtherV'], { a: ['Fire Energy'] }); g.attack('Star Blank'); g.rest(); assert.equal(g.data.turn.seat, 1)
  g.b.do({ do: 'ability', id: g.card('OtherV', 1)!.id }); assert.match(g.notices(g.b).at(-1) ?? '', /because of Star Blank/)
  const drew = g.data.seats[1].piles[HAND].length
  g.add(1, ['Plain'])
  g.a.do({ do: 'pile', ids: [g.card('Sky VSTAR')!.id], zone: g.room.game.rules.discard!, at: 'top' })
  g.b.do({ do: 'ability', id: g.card('OtherV', 1)!.id }); g.rest(1)
  assert.equal(g.data.seats[1].piles[HAND].length, drew + 1, 'the Ability goes when the VSTAR leaves play')
  const h = match(t, ['Plain'], ['OtherV']); h.data.turn.seat = 1; h.add(1, ['Plain']); h.use('OtherV', 1); h.rest(1); assert.equal(h.pile(HAND, 1).length, 1, 'its ability works before')
  const i = match(t, ['StarWeak'], ['Flame'], { a: ['Psychic Energy'] }); i.attack('Star Cipher'); i.rest(); assert.ok(i.data.standing?.some(s => (s.effect as { rule?: string }).rule === 'weakness is'))
  i.data.turn.seat = 0; i.data.turn.n += 4
  i.a.do({ do: 'allow' }); i.attack('Blast'); i.rest(); assert.equal(i.harm('Flame'), 100)
})

test('a Team Plasma target is Knocked Out by the attack', t => {
  for (const [foe, gone] of [['PlasmaFoe', true], ['Plain', false]] as const) {
    const g = match(t, ['Hunter'], [foe], { a: ['Fire Energy'] }); g.attack('Strike'); g.rest(); g.rest(1); assert.equal(!g.card(foe, 1), gone, foe)
  }
})

test('Abilities are gone from hand and discard until the end of the next turn', t => {
  const g = match(t, ['ShadowHit'], ['Plain'], { a: ['Fire Energy'] }); g.attack('Shade'); g.rest(); g.rest(1); assert.equal(g.data.turn.seat, 1)
  g.add(1, ['Riser'], g.room.game.rules.discard!); const id = g.data.seats[1].piles[g.room.game.rules.discard!].find(c => g.data.prints[c.print].name === 'Riser')!.id
  g.b.do({ do: 'ability', id }); assert.match(g.notices(g.b).at(-1) ?? '', /can't use Return/)
  const h = match(t, ['Plain'], ['Plain'], {}, ['Silence']); h.play('Silence'); assert.ok(h.data.standing?.some(s => (s.effect as { rule?: string }).rule === 'no abilities')); assert.equal(h.data.turn.seat, 0)
})

test('an Ability in a pile is silenced only when its kind is named', t => {
  const g = match(t, ['Freezing'], ['Plain']); g.data.turn.seat = 1; g.add(1, ['Riser', 'RiserGX'], g.room.game.rules.discard!)
  const pile = (name: string) => g.data.seats[1].piles[g.room.game.rules.discard!].find(c => g.data.prints[c.print].name === name)!.id
  g.b.do({ do: 'ability', id: pile('Riser') }); g.rest(1); assert.ok(g.card('Riser', 1), 'not a GX or EX')
  g.b.do({ do: 'ability', id: pile('RiserGX') }); assert.match(g.notices(g.b).at(-1) ?? '', /can't use Return, because of Freezing/)
  const h = match(t, ['Freezing'], ['Plain']); h.add(0, ['RiserGX'], h.room.game.rules.discard!)
  const own = h.data.seats[0].piles[h.room.game.rules.discard!].find(c => h.data.prints[c.print].name === 'RiserGX')!.id
  h.a.do({ do: 'ability', id: own }); h.rest(); assert.ok(h.card('RiserGX', 0), 'not their Pokemon')
})

test('neither player can play named cards until the end of the next turn', t => {
  const g = match(t, ['Freezer'], ['Plain'], { a: ['Fire Energy'] }, ['Yell']); g.attack('Freeze'); g.rest(); assert.equal(g.data.turn.seat, 1)
  g.add(1, ['Yell']); g.b.do({ do: 'draw', n: 1 })
  const hand = (seat: number) => g.data.seats[seat].piles[HAND].filter(c => g.data.prints[c.print].name === 'Yell').length
  g.put(g.b, 'Yell', 1.32, -0.72, true); assert.equal(hand(1), 1, 'the opponent')
  g.b.do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, 0)
  g.put(g.a, 'Yell', 1.32, -0.72, true); assert.equal(hand(0), 1, 'and its caster next turn')
  g.a.do({ do: 'turnto', by: 1 }); g.put(g.b, 'Yell', 1.32, -0.72, true); assert.equal(hand(1), 0, 'then it is over')
})
