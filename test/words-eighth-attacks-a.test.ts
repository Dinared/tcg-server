import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Colorless', 'Retreat Cost': '0', Text, ...more })
const energy = { Stage: 'Energy' }
const tool = (Text = 'It sits there.') => ({ Stage: 'Trainer - Pokemon Tool', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Basic2: mon(), Hill: mon(), Seed: mon(), Sporeling: mon(undefined, { Type: 'Grass' }), Tiny: mon(undefined, { Stage: 'Baby' }),
  'Dawn Hound': mon('[R][R][C] Gentle Flames: 50 damage. If the Defending Pokemon is a Baby Pokemon, this attack does 10 damage instead of 50. If the Defending Pokemon is a Basic Pokemon, this attack does 30 damage instead of 50.', { Stage: 'Stage 1 - Dawn Pup', Type: 'Fire' }),
  'Dawn Pup': mon(undefined, { Type: 'Fire' }),
  Sporecap: mon('[G] Wild Spores: 20 damage. If Sporecap evolved from Sporeling during this turn, this attack does 40 damage and the Defending Pokemon is now Asleep and Poisoned.', { Stage: 'Stage 1 - Sporeling', Type: 'Grass' }),
  Tentaclaw: mon('[W][C] Dark Tentacle: 30 damage. During your opponent\'s next turn, the Defending Pokemon can\'t evolve except from effects of attacks or Pokemon Powers. (Benching that Pokemon ends this effect.)', { Type: 'Water' }),
  Grown: mon(undefined, { Stage: 'Stage 1 - Seed' }),
  Hiller: mon(undefined, { Stage: 'Stage 1 - Hill' }),
  Bully: mon('[C] Provoke: Look at your opponent\'s hand. If he or she has any Baby Pokemon and/or Basic Pokemon there, you may put any number of them onto your opponent\'s Bench (as long as there\'s room). Then, your opponent looks at your hand. If you have any Baby Pokemon and/or Basic Pokemon there, your opponent may put any number of them onto your Bench (as long as there\'s room).'),
  BabyA: mon(undefined, { Stage: 'Baby' }), BasicA: mon(), Tiny2: mon(undefined, { Stage: 'Baby' }),
  Quill: mon('[R][R][R] Char: 30 damage. If the Defending Pokemon doesn\'t have a Char counter on it, flip a coin. If heads, put a Char counter on it. A Char counter requires your opponent to flip a coin after every turn. If tails, put 2 damage counters on the Pokemon with that Char counter. (Char counters stay on the Pokemon as long as it\'s in play.)', { Type: 'Fire' }),
  'Quill Up': mon(undefined, { Stage: 'Stage 1 - Quill', Type: 'Fire' }),
  Smashhog: mon('[C] Smash Short: 10+ damage. If the Defending Pokemon has a Pokemon Tool card attached to it, this attack does 10 damage plus 30 more damage. Discard that Pokemon Tool card, look at your opponent\'s hand, and discard any Pokemon Tool cards of the same name you find there.'),
  Drainer: mon('[R][R] Dark Drain: Flip a coin for each of your opponent\'s Pokemon. For each heads, this attack does 10 damage to that Pokemon. Don\'t apply Weakness and Resistance. Remove a number of damage counters from Drainer equal to the damage dealt. If Drainer has fewer damage counters than that, remove all of them.', { Type: 'Fire' }),
  Weak1: mon(undefined, { Weakness: 'Fire x2' }), Weak2: mon(undefined, { Weakness: 'Fire x2' }), Weak3: mon(undefined, { Weakness: 'Fire x2' }),
  Gadget: tool(), Gadget2: tool(), 'Trinket': { Stage: 'Trainer - Item', Text: 'Draw a card.' },
  Windshift: mon('[G] Wicked Wind: 40 damage. Until the end of your opponent\'s next turn, each Stadium or Pokemon Tool card in play has no effect. (This includes cards that come into play on that turn.)', { Type: 'Grass' }),
  Nuker: mon('[C] Nuke: 200 damage.'), Tank: mon('[C] Wait: 10 damage.'),
  Charm: { Stage: 'Trainer - Pokemon Tool', Text: 'The Pokemon this card is attached to gets +20 HP.' },
  Field: { Stage: 'Trainer - Stadium', Text: "Each Pokemon that isn't an Evolved Pokemon in play (both yours and your opponent's gets +20 HP." },
  'Fire Energy': energy, 'Water Energy': energy, 'Grass Energy': energy,
}

/** Ann and Bob at their third turn, each with their own piles. The coins of the match fall as `coins` says. */
const match = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[]; bDiscard?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Plain'], o.on, o.hand ?? []), { game } = g.room, { data, rules } = game
  let coin = 0
  game.coin = () => o.coins?.[coin++] ?? true
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.bDiscard ?? [], 1, rules.discard!)
  const give = (seat: number, name: string) => { game.add(seat, [{ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] }], HAND, 'x') }
  const view = (seat = 0) => (seat ? g.b : g.a), q = (seat = 0) => g.q(view(seat))
  const ans = (port: string, value?: number, seat = 0) => {
    const qq = q(seat), c = qq?.choices.find(c => c.port === port && (value === undefined || c.value === value))
    assert.ok(qq && c, `${port} not among ${qq?.choices.map(c => `${c.port}:${c.label}`)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  /** Picks the cards named, and nothing else. */
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const qq = q(seat), cards: Card[] = qq?.cards ?? []; assert.ok(qq && qq.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c: Card | undefined = cards.find(c => c.ok && c.front.name === n && !ids.includes(c.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(c => c.ok).map(c => c.front.name)}`); ids.push(c.id) }
    view(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  /** Uses one attack of the one whose turn it is. */
  const attack = (label: string, seat = 0) => {
    view(seat).do({ do: 'allow' }); view(seat).do({ do: 'attack' })
    const qq = q(seat), c = qq?.choices.find(c => c.port === 'attack' && c.label.startsWith(label))
    assert.ok(qq && c, `${label} not among ${qq?.choices.map(c => c.label)}`); view(seat).do({ do: 'answer', step: qq.step, port: c.port, value: c.value })
  }
  const pass = (seat = 0) => view(seat).do({ do: 'turnto', by: 1 })
  /** Says yes to what may be done, and takes the first cards offered. */
  const rest = () => { for (let i = 0; q(); i++) { assert.ok(i < 9, q()!.hint); const qq = q()!; view(0).do({ do: 'answer', step: qq.step, port: qq.choices[0].port, ...(qq.cards ? { ids: qq.cards.filter(c => c.ok).slice(0, Math.max(1, qq.least ?? 1)).map(c => c.id) } : { value: qq.choices[0].value }) }) } }
  const retreat = (seat = 0) => { view(seat).do({ do: 'allow' }); view(seat).do({ do: 'retreat' }); const qq = q(seat); if (qq?.choices.some(c => c.port === 'yes')) ans('yes', undefined, seat) }
  const lot = (seat: number, zone: string) => (data.seats[seat].piles[zone] ?? []).map(c => data.prints[c.print].name).toSorted()
  const hand = (seat = 0) => lot(seat, HAND), deck = (seat = 0) => lot(seat, rules.deck!), discard = (seat = 0) => lot(seat, rules.discard!)
  const evolve = (seat: number, name: string, on: string) => {
    const card = data.seats[seat].piles[HAND].find(c => data.prints[c.print].name === name), was = data.turn.seat
    assert.ok(card, `${name} in the hand of ${seat}`); data.turn.seat = seat
    try { view(seat).do({ do: 'allow' }); view(seat).do({ do: 'evolve', id: card.id, on: g.card(on, seat)!.id }) } finally { data.turn.seat = was }
  }
  const marks = (name: string, seat = 0, rule?: string) => (data.marks ?? []).filter(m => m.card === g.card(name, seat)?.id && (m.effect as { rule?: string }).rule === rule).map(m => m.effect)
  const log = (seat = 0) => g.lines(view(seat)).join('\n')
  /** Puts a Stadium card of the hand into play. */
  const lay = (name: string, seat = 0) => { const c = data.seats[seat].piles[HAND].find(q => data.prints[q.print].name === name); assert.ok(c, `${name} in hand`); view(seat).do({ do: 'pile', ids: [c.id], zone: rules.zones.find(z => z.label === 'Stadium')!.key, at: 'top' }) }
  /** Makes the named card lie under the one above it, as it does when it has evolved. */
  const under = (name: string, on: string, seat = 1) => { const c = g.card(name, seat), h = g.card(on, seat); assert.ok(c && h, `${name} under ${on}`); c.on = h.id; c.under = true }
  return { ...g, game, data, rules, q, ans, pick, attack, pass, rest, retreat, give, hand, deck, discard, evolve, marks, log, lay, under, coins: () => coin }
}

test('a damage replacement gives one amount to a Baby, another to a Basic, and the printed amount to an evolved Basic', t => {
  const baby = match(t, { anns: ['Dawn Hound'], bobs: ['Tiny'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] } })
  baby.attack('Gentle Flames'); assert.equal(baby.harm('Tiny', 1), 10, 'a Baby Pokemon takes 10')
  const basic = match(t, { anns: ['Dawn Hound'], bobs: ['Plain'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] } })
  basic.attack('Gentle Flames'); assert.equal(basic.harm('Plain', 1), 30, 'a Basic Pokemon takes 30')
  const grew = match(t, { anns: ['Dawn Hound'], bobs: ['Plain', 'Tiny'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] } })
  grew.under('Tiny', 'Plain'); grew.attack('Gentle Flames'); assert.equal(grew.harm('Plain', 1), 50, 'a Basic that evolved from a Baby is Evolved, so takes 50')
})

test('more damage and conditions when this Pokemon evolved from one during this turn', t => {
  const g = match(t, { anns: ['Sporeling'], bobs: ['Plain'], on: { a: ['Grass Energy'] }, coins: [false] })
  g.give(0, 'Sporecap'); g.evolve(0, 'Sporecap', 'Sporeling'); g.attack('Wild Spores')
  assert.equal(g.harm('Plain', 1), 50, '40 instead of 20, and 10 more from the Poison between turns')
  assert.equal(g.card('Plain', 1)!.turn, 3, 'Asleep')
  assert.equal(g.card('Plain', 1)!.counters[g.rules.ours!.texts!.poisoned as string], 1, 'Poisoned')
  const plain = match(t, { anns: ['Sporecap'], bobs: ['Plain'], on: { a: ['Grass Energy'] } })
  plain.attack('Wild Spores')
  assert.equal(plain.harm('Plain', 1), 20, 'not evolved from it, so only 20')
  assert.equal(plain.card('Plain', 1)!.turn, 0, 'and no condition')
  assert.equal(plain.card('Plain', 1)!.counters[plain.rules.ours!.texts!.poisoned as string], undefined)
  const late = match(t, { anns: ['Sporeling'], bobs: ['Plain'], on: { a: ['Grass Energy'] } })
  late.give(0, 'Sporecap'); late.evolve(0, 'Sporecap', 'Sporeling'); late.pass(0); late.pass(1)
  late.attack('Wild Spores'); assert.equal(late.harm('Plain', 1), 20, 'the turn after evolving is too late')
  assert.equal(late.card('Plain', 1)!.turn, 0, 'and no condition then either')
})

test('the Defending Pokemon cannot evolve in the next turn, by a card from the hand, and benching it ends that', t => {
  const g = match(t, { anns: ['Tentaclaw'], bobs: ['Seed'], on: { a: ['Water Energy', 'Water Energy'] } })
  g.give(1, 'Grown'); g.attack('Dark Tentacle')
  assert.equal(g.data.turn.seat, 1, 'Bob has the next turn')
  g.b.do({ do: 'evolve', id: g.b.hand().find(c => c.front.name === 'Grown')!.id, on: g.card('Seed', 1)!.id })
  assert.ok(!g.card('Grown', 1), 'the hand Evolution cannot be played on the Defending Pokemon this turn')
  // Another Pokemon of Bob can still be evolved.
  const other = match(t, { anns: ['Tentaclaw'], bobs: ['Seed', 'Hill'], on: { a: ['Water Energy', 'Water Energy'] } })
  other.give(1, 'Hiller'); other.give(1, 'Grown'); other.attack('Dark Tentacle')
  other.b.do({ do: 'evolve', id: other.b.hand().find(c => c.front.name === 'Hiller')!.id, on: other.card('Hill', 1)!.id })
  assert.ok(other.card('Hiller', 1), 'the Benched Pokemon evolved')
  assert.ok(!other.card('Grown', 1), 'the Defending Pokemon did not')
  // The turn after the next one is not covered.
  const late = match(t, { anns: ['Tentaclaw'], bobs: ['Seed'], on: { a: ['Water Energy', 'Water Energy'] } })
  late.give(1, 'Grown'); late.attack('Dark Tentacle'); late.pass(1); late.pass(0)
  late.b.do({ do: 'evolve', id: late.b.hand().find(c => c.front.name === 'Grown')!.id, on: late.card('Seed', 1)!.id })
  assert.ok(late.card('Grown', 1), "allowed again after the opponent's next turn")
  // Benching the Defending Pokemon ends the effect.
  const away = match(t, { anns: ['Tentaclaw'], bobs: ['Seed', 'Hill'], on: { a: ['Water Energy', 'Water Energy'] } })
  away.give(1, 'Grown'); away.attack('Dark Tentacle')
  away.retreat(1)
  assert.equal(away.slot('Hill', 1), 'active', 'Bob retreated the Defending Pokemon')
  away.b.do({ do: 'evolve', id: away.b.hand().find(c => c.front.name === 'Grown')!.id, on: away.card('Seed', 1)!.id })
  assert.ok(away.card('Grown', 1), 'it can evolve once it is Benched')
})

test('Provoke puts Baby and Basic Pokemon from the opponent hand onto their Bench and theirs from yours', t => {
  const g = match(t, { anns: ['Bully'], bobs: ['Plain'], on: { a: ['Fire Energy'] } })
  for (const n of ['Tiny', 'Basic2', 'Trinket']) g.give(1, n)
  for (const n of ['BabyA', 'BasicA', 'Trinket']) g.give(0, n)
  g.attack('Provoke')
  assert.ok(g.q()?.cards, 'Ann chooses from the hand of Bob'); assert.ok(!g.q(1), 'Bob is not asked yet')
  assert.deepEqual(g.q()!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Basic2', 'Tiny'], 'only Baby and Basic Pokemon')
  g.pick(['Tiny', 'Basic2'])
  assert.deepEqual(g.hand(1).filter(n => ['Tiny', 'Basic2'].includes(n)).length, 0, 'they left the hand of Bob')
  assert.equal(g.slot('Tiny', 1), 'bench'); assert.equal(g.slot('Basic2', 1), 'bench')
  assert.ok(g.q(1)?.choices.some(c => c.port === 'yes'), 'Bob is asked about the hand of Ann')
  g.ans('yes', undefined, 1)
  assert.deepEqual(g.q(1)!.cards!.filter(c => c.ok).map(c => c.front.name).toSorted(), ['BabyA', 'BasicA'], 'only Ann Baby and Basic Pokemon')
  g.pick(['BasicA'], 1)
  assert.equal(g.slot('BasicA', 0), 'bench', 'Bob put the Basic onto the Bench of Ann')
  assert.deepEqual(g.hand(0).filter(n => n === 'BasicA' || n === 'BabyA'), ['BabyA'], 'the other stayed in the hand of Ann')

  const decl = match(t, { anns: ['Bully'], bobs: ['Plain'], on: { a: ['Fire Energy'] } })
  decl.give(0, 'BabyA')
  decl.attack('Provoke'); decl.ans('no', undefined, 1)
  assert.ok(decl.hand(0).includes('BabyA'), 'Bob declined, so BabyA stays in the hand of Ann')
  assert.ok(decl.hand(0).includes('BabyA'))

  const none = match(t, { anns: ['Bully'], bobs: ['Plain'], on: { a: ['Fire Energy'] } })
  none.give(0, 'Trinket'); none.give(1, 'Trinket')
  none.attack('Provoke'); assert.ok(!none.q() && !none.q(1), 'there is no Baby or Basic in either hand, so nothing is asked')
})

test('a Char counter makes the opponent flip after every turn, and tails puts two damage counters on its Pokemon', t => {
  const g = match(t, { anns: ['Quill'], bobs: ['Plain'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, coins: [true, true, false, true, true] })
  g.attack('Char')
  assert.equal(g.marks('Plain', 1, 'marker').length, 1, 'the coin was heads, so the counter is there')
  assert.equal((g.marks('Plain', 1, 'marker')[0] as { flip?: number }).flip, 2)
  assert.equal(g.harm('Plain', 1), 30, 'only the attack damage so far')
  g.pass(1)
  assert.equal(g.harm('Plain', 1), 50, 'after the turn Bob flips tails, so 2 damage counters go on it')
  assert.equal(g.marks('Plain', 1, 'marker').length, 1, 'the Char counter stays on it')
  g.pass(0); g.pass(1)
  assert.equal(g.harm('Plain', 1), 50, 'heads after the next turn means no more counters')

  const tails = match(t, { anns: ['Quill'], bobs: ['Plain'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, coins: [false] })
  tails.attack('Char'); assert.equal(tails.marks('Plain', 1, 'marker').length, 0, 'tails on the attack means no counter')
  assert.equal(tails.harm('Plain', 1), 30)

  // A second Char does not put another counter on it, and does not flip a coin for it.
  const again = match(t, { anns: ['Quill'], bobs: ['Plain'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, coins: [true, true, true, true] })
  again.attack('Char'); again.pass(1); again.pass(0); again.pass(1)
  again.attack('Char')
  assert.equal(again.marks('Plain', 1, 'marker').length, 1, 'still only one Char counter')

  // It stays when evolved, and on the Bench.
  const grown = match(t, { anns: ['Quill'], bobs: ['Plain', 'Hill'], on: { a: ['Fire Energy', 'Fire Energy', 'Fire Energy'] }, coins: [true, true, true, true] })
  grown.give(1, 'Grown'); grown.attack('Char')
  grown.retreat(1); assert.equal(grown.slot('Plain', 1), 'bench')
  assert.equal(grown.marks('Plain', 1, 'marker').length, 1, 'the Char counter stays while the Pokemon is in play')
  grown.evolve(1, 'Grown', 'Plain')
  assert.ok(grown.card('Grown', 1), 'it evolved')
  assert.equal(grown.marks('Grown', 1, 'marker').length, 1, 'and it goes on to the evolution')
})

test('a Tool on the Defending Pokemon adds damage, goes away, and Tools of its name leave the hand', t => {
  const g = match(t, { anns: ['Smashhog'], bobs: ['Plain'], on: { a: ['Fire Energy'], b: ['Gadget'] } })
  for (const n of ['Gadget', 'Gadget2', 'Trinket']) g.give(1, n)
  g.attack('Smash Short')
  assert.equal(g.harm('Plain', 1), 40, '10 plus 30 because the Tool was attached')
  assert.ok(g.discard(1).includes('Gadget'), 'the attached Tool was discarded')
  assert.ok(!g.q(), 'all Tools of that name are discarded, so nothing is asked')
  assert.deepEqual(g.hand(1).filter(n => n === 'Gadget2' || n === 'Trinket'), ['Gadget2', 'Trinket'], 'the Tool of another name and the other card stay')
  assert.equal(g.hand(1).filter(n => n === 'Gadget').length, 0, 'the Tool of the same name left the hand')

  const none = match(t, { anns: ['Smashhog'], bobs: ['Plain'], on: { a: ['Fire Energy'] } })
  none.give(1, 'Gadget'); none.attack('Smash Short')
  assert.equal(none.harm('Plain', 1), 10, 'no Tool, so only 10')
  assert.ok(!none.q(), 'nothing is chosen')
  assert.ok(none.hand(1).includes('Gadget'), 'and the hand is untouched')

  const both = match(t, { anns: ['Smashhog'], bobs: ['Plain'], on: { a: ['Fire Energy'], b: ['Gadget'] } })
  for (const n of ['Gadget', 'Gadget', 'Gadget2']) both.give(1, n)
  both.attack('Smash Short')
  assert.equal(both.hand(1).filter(n => n === 'Gadget').length, 0, 'all Tools of that name are discarded')
  assert.equal(both.hand(1).filter(n => n === 'Gadget2').length, 1, 'the other Tool stays')
})

test('a Stadium and a Tool in play have no effect until the end of the opponent next turn', t => {
  const tool = match(t, { anns: ['Windshift'], bobs: ['Nuker'], on: { a: ['Grass Energy', 'Charm'], b: ['Fire Energy'] } })
  tool.attack('Wicked Wind'); tool.attack('Nuke', 1); tool.rest()
  assert.ok(!tool.card('Windshift', 0), 'the Tool is silenced, so Windshift has 200 HP and is Knocked Out by 200')

  const plainTool = match(t, { anns: ['Tank'], bobs: ['Nuker'], on: { a: ['Fire Energy', 'Charm'], b: ['Fire Energy'] } })
  plainTool.pass(0); plainTool.attack('Nuke', 1)
  assert.ok(plainTool.card('Tank', 0), 'without Wicked Wind the Tool gives 20 more HP and it stays')

  const field = match(t, { anns: ['Windshift'], bobs: ['Nuker'], on: { a: ['Grass Energy'], b: ['Fire Energy'] } })
  field.give(0, 'Field'); field.lay('Field'); field.attack('Wicked Wind'); field.attack('Nuke', 1); field.rest()
  assert.ok(!field.card('Windshift', 0), 'the Stadium is silenced too, so Windshift is Knocked Out')

  const plainField = match(t, { anns: ['Tank'], bobs: ['Nuker'], on: { a: ['Fire Energy'], b: ['Fire Energy'] } })
  plainField.give(0, 'Field'); plainField.lay('Field'); plainField.pass(0); plainField.attack('Nuke', 1)
  assert.ok(plainField.card('Tank', 0), 'without Wicked Wind the Stadium gives 20 more HP and it stays')

  const late = match(t, { anns: ['Windshift'], bobs: ['Nuker'], on: { a: ['Grass Energy'], b: ['Fire Energy'] } })
  late.give(0, 'Field'); late.lay('Field'); late.attack('Wicked Wind'); late.pass(1); late.pass(0); late.attack('Nuke', 1)
  assert.ok(late.card('Windshift', 0), 'after the opponent next turn the Stadium works again')
  assert.equal(late.harm('Windshift', 0), 200, 'it took 200 but had 220')
  const lateTool = match(t, { anns: ['Windshift'], bobs: ['Nuker'], on: { a: ['Grass Energy', 'Charm'], b: ['Fire Energy'] } })
  lateTool.attack('Wicked Wind'); lateTool.pass(1); lateTool.pass(0); lateTool.attack('Nuke', 1)
  assert.ok(lateTool.card('Windshift', 0), 'and the Tool works again too')
  assert.equal(lateTool.harm('Windshift', 0), 200, 'it took 200 but had 220 from the Tool')
})

test('a coin for each of the opponent Pokemon does 10 damage through Weakness, and this Pokemon heals what was dealt', t => {
  const g = match(t, { anns: ['Drainer'], bobs: ['Weak1', 'Weak2', 'Weak3'], on: { a: ['Fire Energy', 'Fire Energy'] }, coins: [true, true, true] })
  g.card('Drainer', 0)!.counters.white = 4
  g.attack('Dark Drain')
  for (const n of ['Weak1', 'Weak2', 'Weak3']) assert.equal(g.harm(n, 1), 10, `${n}: 10, not 20 from Weakness`)
  assert.equal(g.harm('Drainer', 0), 10, 'healed 3 damage counters, so 4 left 1')

  const tails = match(t, { anns: ['Drainer'], bobs: ['Weak1', 'Weak2'], on: { a: ['Fire Energy', 'Fire Energy'] }, coins: [false, false] })
  tails.card('Drainer', 0)!.counters.white = 2
  tails.attack('Dark Drain')
  assert.equal(tails.harm('Weak1', 1), 0); assert.equal(tails.harm('Weak2', 1), 0)
  assert.equal(tails.harm('Drainer', 0), 20, 'nothing was dealt, so nothing is healed')

  const few = match(t, { anns: ['Drainer'], bobs: ['Weak1', 'Weak2'], on: { a: ['Fire Energy', 'Fire Energy'] }, coins: [true, true] })
  few.card('Drainer', 0)!.counters.white = 1
  few.attack('Dark Drain')
  assert.equal(few.harm('Drainer', 0), 0, 'it had fewer damage counters than the damage dealt, so all are removed')
})
