import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const CARDS: Record<string, Record<string, string>> = {
  Foe: mon(),
  Wet: mon(undefined, { Type: 'Water' }),
  Flare: mon(undefined, { Type: 'Fire' }),
  FoeWater: mon(undefined, { Type: 'Water' }),
  FoeFire: mon(undefined, { Type: 'Fire' }),
  Hot: mon(undefined, { Type: 'Colorless', Weakness: 'Water x2' }),
  Cold: mon(undefined, { Type: 'Colorless', Weakness: 'Water x2' }),
  Shifty: mon("Pokemon Power: Shift. Once during your turn (before your attack), you may change the type of this Pokemon to the type of any other Pokemon in play other than Colorless. This power can't be used if this Pokemon is Asleep, Confused, or Paralyzed. | [C] Tap: 50 damage.", { Type: 'Fire', Weakness: 'Water x2' }),
  Base: mon(undefined, { Type: 'Water' }),
  Rank: mon("Poke-Body: Inherit. Rank's type is the same as its previous Level. | [C] Probe: 10+ damage. If this Pokemon is [W], this attack does 30 more damage.", { Stage: 'Level-Up - Base', Type: 'Colorless' }),
  Twist: mon('[C] Twist: If the Defending Pokemon has a Weakness, you may change it to a type of your choice other than Colorless. | [C] Tap: 50 damage.', { Type: 'Fire' }),
  Resist: mon("[C] Bend: Change this Pokemon's Resistance to a type of your choice other than Colorless.", { Type: 'Fire', Resistance: 'Fighting -30' }),
  Aqua: mon('[W] Splash: 50 damage.', { Type: 'Water' }),
  Burn: mon("Poke-Power: Burn. Once during your turn (before your attack), you may turn all basic Energy attached to all of your Pokemon into [R] Energy for the rest of the turn. This power can't be used if this Pokemon is affected by a Special Condition. | [R] Warm: 50 damage.", { Type: 'Fire' }),
  Coat: mon("Poke-Power: Coat. You may use this power once during each of your turns (before your attack). All [L] Energy attached to your Active Pokemon becomes [W] Energy for the rest of the turn. (This effect ends if your Active Pokemon retreats or is returned to your hand.) This power can't be used if this Pokemon is affected by a Special Condition. | [W] Wave: 50 damage.", { Type: 'Lightning' }),
  Slide: mon("Pokemon Power: Dip. Once during your turn (before your attack), you may change this Pokemon's type to [W] until the end of your turn. This power can't be used if this Pokemon is Asleep, Confused, or Paralyzed. If this Pokemon becomes Asleep, Confused, or Paralyzed after you have used this power, its type changes back to [L]. | [C] Probe: 10+ damage. If this Pokemon is [W], this attack does 30 more damage.", { Type: 'Lightning' }),
  Convert: mon("Pokemon Power: Current. Once during your turn (before your attack), you may choose 1 basic Energy card attached to 1 of your Pokemon and choose an Energy type. Treat that Energy card as that type until the end of your turn. This power can't be used if this Pokemon is Asleep, Confused, or Paralyzed. If this Pokemon becomes Asleep, Confused, or Paralyzed, the Energy card goes back to its original type. | [R] Warm: 50 damage.", { Type: 'Colorless' }),
  Shift: mon("Poke-Power: Convert. Once during your turn (before your attack), you may discard a basic Energy card from your hand. This Pokemon is the same type as that Energy card until the end of your turn. This power can't be used if this Pokemon is affected by a Special Condition. | [C] Probe: 10+ damage. If this Pokemon is [W], this attack does 30 more damage.", { Type: 'Colorless' }),
  Shared: mon('[C] Mix: 10+ damage. If any of your Pokemon in play are the same type as any of your opponent\'s Pokemon in play, this attack does 20 more damage.', { Type: 'Colorless' }),
  Synch: mon('[C] Sync: 10+ damage. If any basic Energy card attached to this Pokemon is the same type as any Energy attached to the Defending Pokemon, this attack does 10 damage plus 30 more damage.', { Type: 'Colorless' }),
  Dish: mon('[C] Dish: Draw a card from the top and the bottom of your deck.'),
  Evolve: mon("Pokemon Power: Rise. Whenever you attach an Energy card to this Pokemon, flip a coin. If heads, search your deck for a card that evolves from this Pokemon that is the same type as the Energy card you attached to this Pokemon. Attach that card to this Pokemon. This counts as evolving this Pokemon. Shuffle your deck afterward. This power can't be used if this Pokemon is Asleep, Confused, or Paralyzed. | [C] Tap: 10 damage.", { Type: 'Colorless' }),
  Evolve2: mon("Poke-Power: Root. Whenever you attach an Energy card from your hand to this Pokemon, you may search your deck for a card that evolves from this Pokemon that is the same type as the Energy card you attached to this Pokemon. Put that card onto this Pokemon. (This counts as evolving this Pokemon.) Shuffle your deck afterward. This power can't be used when you attach an Energy card to this Pokemon as part of an attack's effect. | [C] Tap: 10 damage.", { Type: 'Colorless' }),
  'Evo Fire': mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Evolve', Type: 'Fire' }),
  'Evo Water': mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Evolve', Type: 'Water' }),
  'Evo2 Fire': mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Evolve2', Type: 'Fire' }),
  'Evo2 Water': mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Evolve2', Type: 'Water' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },
  'Special Water': { Stage: 'Energy - Special', Text: 'Special Water provides [W] Energy.' },
}
const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const view = (seat = 0) => (seat ? g.b : g.a), q = (seat = 0) => g.q(view(seat))
  const ans = (port: string, value?: number, seat = 0) => { const qq = q(seat)!; const c = qq.choices.find(c => c.port === port && (value === undefined || c.value === value)); assert.ok(c, `${port}=${value} not in ${qq.choices.map(c => `${c.port}:${c.value}:${c.label}`)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  const pick = (...want: string[]) => { const qq = q()!; const ids: string[] = []; for (const n of want) ids.push(qq.cards!.find(c => c.ok && c.front.name === n && !ids.includes(c.id))!.id); g.a.do({ do: 'answer', step: qq.step, port: 'pick', ids }) }
  const choose = (label: string) => { const qq = q()!, c = qq.choices.find(c => c.label === label); assert.ok(c, `${label} not in ${qq.choices.map(c => c.label)}`); g.a.do({ do: 'answer', step: qq.step, port: c.port, value: c.value }) }
  const use = (name: string, yes = true, seat = 0) => {
    view(seat).do({ do: 'ability', id: g.card(name, seat).id })
    if (q(seat)?.choices.some(c => c.port === 'power')) ans('power', undefined, seat)
    if (q(seat)?.choices.some(c => c.port === 'yes')) ans(yes ? 'yes' : 'no', undefined, seat)
  }
  const attack = (name: string, seat = 0) => {
    view(seat).do({ do: 'attack' })
    const qq = q(seat); assert.ok(qq, `no question for ${name}: ${g.notices(view(seat)).at(-1)}`)
    const c = qq.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, `${name} not in ${qq.choices.map(c => c.label)}`)
    view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const end = () => view(game.data.turn.seat === 1 ? 1 : 0).do({ do: 'turnto', by: 1 })
  const deck = (names: string[], seat = 0) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), game.rules.deck!, 'x')
  return { ...g, q, ans, pick, choose, use, attack, end, deck, harm: (n: string, seat = 1) => (g.card(n, seat)?.counters.white ?? 0) * 10 }
}

test('a Pokemon takes the type of another, and the Level below it', t => {
  const g = match(t, ['Shifty', 'Wet', 'Flare'], ['Hot'], { a: ['Fire Energy'] })
  g.use('Shifty'); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).sort(), ['Flare', 'Wet']); g.pick('Wet')
  g.attack('Tap'); assert.equal(g.harm('Hot'), 100)
  const h = match(t, ['Shifty', 'Wet', 'Flare'], ['Hot'], { a: ['Fire Energy'] }); h.attack('Tap'); assert.equal(h.harm('Hot'), 50)
  const l = match(t, ['Base'], ['Foe'], { a: ['Fire Energy'] }, ['Rank'])
  l.a.do({ do: 'allow' }); l.a.do({ do: 'evolve', id: l.a.hand().find(c => c.front.name === 'Rank')!.id, on: l.card('Base').id }); delete l.data.allow
  l.attack('Probe'); assert.equal(l.harm('Foe'), 40)
  const variant = readPokemon({ name: 'Rank2', text: "Poke-Body: Inherit. Rank2's type is the same type as its previous Level.", hp: '200' })[0]
  assert.equal(variant.kind, 'ability'); assert.match(JSON.stringify(variant), /"previous":true/)
})

test('a chosen type changes Weakness and Resistance, and the type can change back', t => {
  const g = match(t, ['Twist'], ['Foe'], { a: ['Fire Energy'] })
  g.attack('Twist'); assert.equal(g.q(), undefined, 'nothing to ask without a Weakness')
  const tw = match(t, ['Twist'], ['Cold'], { a: ['Fire Energy'] })
  tw.attack('Twist'); if (tw.q()?.choices.some(c => c.port === 'yes')) tw.ans('yes'); tw.choose('Fire')
  tw.end(); tw.attack('Tap'); assert.equal(tw.harm('Cold'), 100)
  const r = match(t, ['Resist'], ['Aqua'], { a: ['Fire Energy'], b: ['Water Energy'] })
  r.attack('Bend'); r.choose('Water'); r.attack('Splash', 1); assert.equal(r.harm('Resist', 0), 20)
  const r2 = match(t, ['Resist'], ['Aqua'], { b: ['Water Energy'] }); r2.end(); r2.attack('Splash', 1); assert.equal(r2.harm('Resist', 0), 50)
  const s = match(t, ['Slide'], ['Foe'], { a: ['Fire Energy'] })
  s.use('Slide'); s.attack('Probe'); assert.equal(s.harm('Foe'), 40)
  s.end(); s.card('Foe', 1).counters.white = 0; s.attack('Probe'); assert.equal(s.harm('Foe'), 10, 'only this turn')
  const s2 = match(t, ['Slide'], ['Foe'], { a: ['Fire Energy'] }); s2.use('Slide'); s2.card('Slide').turn = 2; s2.attack('Probe'); assert.equal(s2.harm('Foe'), 10)
})

test('basic Energy becomes another type for the turn, but only with its own power', t => {
  const g = match(t, ['Burn'], ['Foe'], { a: ['Water Energy'] })
  g.use('Burn'); g.attack('Warm'); assert.equal(g.harm('Foe'), 50)
  const h = match(t, ['Burn'], ['Foe'], { a: ['Water Energy'] })
  h.a.do({ do: 'attack' }); assert.equal(h.q(), undefined); assert.match(h.said()!, /no attack it can use/)
  const sp = match(t, ['Burn'], ['Foe'], { a: ['Special Water'] })
  sp.use('Burn'); sp.a.do({ do: 'attack' }); assert.equal(sp.q(), undefined); assert.match(sp.said()!, /no attack it can use/, 'special Energy is not basic')
  const c = match(t, ['Coat'], ['Foe'], { a: ['Lightning Energy', 'Fire Energy'] })
  c.use('Coat'); c.attack('Wave'); assert.equal(c.harm('Foe'), 50)
  const l = match(t, ['Coat'], ['Foe'], { a: ['Lightning Energy'] }); l.use('Coat'); l.attack('Wave'); assert.equal(l.harm('Foe'), 50)
  const f = match(t, ['Coat'], ['Foe'], { a: ['Fire Energy'] })
  f.use('Coat'); f.a.do({ do: 'attack' }); assert.equal(f.q(), undefined); assert.match(f.said()!, /no attack it can use/)
})

test('one attached Energy card changes type until the end of the turn', t => {
  const g = match(t, ['Convert'], ['Foe'], { a: ['Water Energy', 'Special Water'] })
  g.use('Convert'); assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Water Energy']); g.pick('Water Energy'); g.choose('Fire')
  g.attack('Warm'); assert.equal(g.harm('Foe'), 50)
  g.end(); g.a.do({ do: 'attack' }); assert.equal(g.q(), undefined, 'only this turn')
  const b = match(t, ['Convert'], ['Foe'], { a: ['Water Energy'] }); b.use('Convert'); b.pick('Water Energy'); b.choose('Fire')
  b.card('Convert').counters[b.room.game.rules.ours!.texts!.burned as string] = 1; b.attack('Warm'); assert.equal(b.harm('Foe'), 50, 'Burned does not end it')
  const c = match(t, ['Convert'], ['Foe'], { a: ['Water Energy'] }); c.use('Convert'); c.pick('Water Energy'); c.choose('Fire'); c.card('Convert').turn = 2
  c.a.do({ do: 'attack' }); assert.equal(c.q(), undefined); assert.match(c.said()!, /no attack it can use/, 'Confused ends it')
})

test('discarding a basic Energy makes this Pokemon that type for the turn', t => {
  const g = match(t, ['Shift'], ['Foe'], { a: ['Fire Energy'] }, ['Water Energy'])
  g.use('Shift'); g.attack('Probe'); assert.equal(g.harm('Foe'), 40)
  const h = match(t, ['Shift'], ['Foe'], { a: ['Fire Energy'] }, ['Fire Energy']); h.use('Shift'); h.attack('Probe'); assert.equal(h.harm('Foe'), 10, 'same type as the Energy card discarded')
  const n = match(t, ['Shift'], ['Foe'], { a: ['Fire Energy'] })
  n.use('Shift'); assert.match(n.said()!, /would do nothing/); n.attack('Probe'); assert.equal(n.harm('Foe'), 10)
})

test('same types and Energy types at play', t => {
  const a = match(t, ['Shared', 'Wet'], ['FoeWater'], { a: ['Fire Energy'] }); a.attack('Mix'); assert.equal(a.harm('FoeWater'), 30)
  const b = match(t, ['Shared', 'Wet'], ['FoeFire'], { a: ['Fire Energy'] }); b.attack('Mix'); assert.equal(b.harm('FoeFire'), 10)
  const c = match(t, ['Synch'], ['FoeWater'], { a: ['Fire Energy'], b: ['Fire Energy'] }); c.attack('Sync'); assert.equal(c.harm('FoeWater'), 40)
  const d = match(t, ['Synch'], ['FoeWater'], { a: ['Fire Energy'], b: ['Water Energy'] }); d.attack('Sync'); assert.equal(d.harm('FoeWater'), 10)
})

test('drawing from the top and the bottom of the deck', t => {
  const g = match(t, ['Dish'], ['Foe'], { a: ['Fire Energy'] }); g.deck(['Water Energy', 'Fire Energy']); g.attack('Dish')
  const hand = g.a.hand().map(c => c.front.name); assert.ok(hand.includes('Water Energy') && hand.includes('Fire Energy'))
})

test('Energy Evolution looks for an evolution of the attached Energy type', t => {
  const attach = (g: ReturnType<typeof match>, card: string, energy: string) => g.a.do({ do: 'attach', ids: [g.a.hand().find(c => c.front.name === energy)!.id], to: g.card(card).id })
  const g = match(t, ['Evolve'], ['Foe'], {}, ['Fire Energy']); g.deck(['Evo Fire', 'Evo Water']); attach(g, 'Evolve', 'Fire Energy')
  assert.deepEqual(g.q()!.cards!.map(c => [c.front.name, c.ok]), [['Evo Fire', true], ['Evo Water', false]]); g.pick('Evo Fire'); assert.equal(g.slot('Evo Fire'), 'active')
  const h = match(t, ['Evolve'], ['Foe'], {}, ['Fire Energy'], [false]); h.deck(['Evo Fire', 'Evo Water']); attach(h, 'Evolve', 'Fire Energy')
  assert.equal(h.q(), undefined); assert.equal(h.card('Evo Fire'), undefined)
  const m = match(t, ['Evolve2'], ['Foe'], {}, ['Fire Energy']); m.deck(['Evo2 Fire', 'Evo2 Water']); attach(m, 'Evolve2', 'Fire Energy')
  assert.ok(m.q()?.choices.some(c => c.port === 'yes'), 'this one asks whether to search'); m.ans('yes'); m.pick('Evo2 Fire'); assert.equal(m.slot('Evo2 Fire'), 'active')
})
