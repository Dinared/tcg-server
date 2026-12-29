import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const energy = (Text: string) => ({ Stage: 'Energy - Special', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })
const able = (Text: string, more: Record<string, string> = {}) => mon(`Ability: Gift. ${Text} | [C] Tap: 10 damage.`, more)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Heavy: mon('[C][C] Blast: 80 damage.'), WaterHost: mon('[W] Splash: 40 damage.', { HP: '100' }),
  Seed: mon(), Grown: mon('[C][C][C] Blast: 10 damage.', { Stage: 'Stage 1 - Seed' }),
  'Shining Comet': mon('[G][W] Glow: 40 damage.', { HP: '100' }), 'Light Mote': mon('[G][W] Glow: 40 damage.', { HP: '100' }),
  'Team Aqua Scout': mon('[W][D] Mix: 10 damage.'), 'Team Magma Scout': mon('[F][D] Mix: 10 damage. | [F][F] Pair: 10 damage.'),
  Glow: mon('[C] Tap: 10 damage. | You may attach this as an Energy card from your hand to 1 of your Pokemon that already has an Energy card attached to it. When you attach this card, return an Energy card attached to that Pokemon to your hand. While attached, this card is a Special Energy card and provides every type of Energy but 2 Energy at a time. (Has no effect other than providing Energy.)', { HP: '70', Type: 'Lightning' }),
  Spark: mon('[C] Tap: 10 damage. | You may attach this as an Energy card from your hand to 1 of your Pokemon. While attached, this card is a Special Energy card and provides [C] Energy.', { HP: '40', Type: 'Metal' }),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' },
  'Double Energy': energy('This card provides [C][C] Energy.'),
  'Warm Energy': energy('This card provides [W] Energy. The Pokemon this card is attached to takes 30 less damage from attacks (after applying Weakness and Resistance).'),
  'Warm Double': energy('This card provides [W][W] Energy. The Pokemon this card is attached to takes 30 less damage from attacks (after applying Weakness and Resistance).'),
  'Flex Energy': energy('While in play, Flex Energy provides every type of Energy but only 1 Energy at a time.'),
  'Accel Energy': energy('This card can only be attached to Evolution Pokemon. If this card is attached to 1 of your Pokemon, discard it at the end of the turn. This card provides [C][C][C] Energy only while it is attached to an Evolution Pokemon. If this card is attached to anything other than an Evolution Pokemon, discard this card.'),
  'Tide Energy': energy("Tide Energy can be attached only to a Pokemon with Team Aqua in its name. Tide Energy provides [W] and [D] Energy but provides 2 Energy at a time. (Doesn't count as a basic Energy card when not in play and has no other effect than providing Energy.) At the end of your turn, discard Tide Energy."),
  'Cinder Energy': energy("Cinder Energy can be attached only to a Pokemon with Team Magma in its name. Cinder Energy provides Fighting and /or [D] Energy but provides 2 Energy at a time. (Doesn't count as a basic Energy card when not in play and has no other effect than providing Energy.) At the end of your turn, discard Cinder Energy."),
  'Shine Energy': energy("You can't have more than 1 Shine Energy in your deck. Attach Shine Energy to 1 of your Shining or Light Pokemon. At the end of your turn, discard Shine Energy. While in play, Shine Energy counts as every type of Energy but provides only 2 Energy at a time."),
  'Ricochet Energy': energy('Ricochet Energy provides [C][C] Energy. You can attach this card to your Pokemon that has basic Energy cards attached to it. When you play this card from your hand and attach it to 1 of your Pokemon, return a basic Energy card attached to that Pokemon to your hand.'),
  'Rewind Energy': energy('Rewind Energy provides [C] Energy. When you play this card from your hand and attach it to 1 of your Evolved Pokemon, you may remove up to 2 damage counters from that Pokemon and discard the top card from it. (This counts as devolving it.)'),
  'Bond Energy': energy('Bond Energy provides [C] Energy. Attach this card to 1 of your Pokemon that has any damage counters on it.'),
  Beacon: mon('Pokemon Power: Breeze. As long as Beacon is your Active Pokemon, each Special Energy card provides [C] Energy instead of its usual type and its other effects stop working. This power stops working while Beacon is Asleep, Confused, or Paralyzed. | [C] Tap: 50 damage. | [W] Splash: 20 damage. | [C][C] Blast: 40 damage.', { HP: '200' }),
  Quiet: able("All Special Energy attached to Pokemon (both yours and your opponent's) provide [C] Energy and have no other effect.", { HP: '200' }),
  Beach: stadium("Each Special Energy card that provides 2 or more Energy (both yours and your opponent's) now provides only 1 [C] Energy. This isn't affected by any Poke-Powers or Poke-Bodies."),
  Bomber: mon('[C] Boom: Both Bomber and the Defending Pokemon are now Knocked Out. If Bomber has any Special Energy cards attached to it, this attack does nothing. | [C] Tap: 10 damage.', { HP: '70' }),
  Peeker: mon('[C] Peek: Flip a coin. If heads, choose a Special Energy card attached to 1 of your opponent\'s Pokemon. Your opponent shuffles that card into his or her deck. | [C] Tap: 10 damage.', { HP: '30', Type: 'Psychic' }),
  Waver: mon('[C] Wave: 50 damage. You may return an Energy card attached to Waver to your hand. If you do, choose an Energy card attached to the Defending Pokemon and return it to your opponent\'s hand.', { HP: '100', Type: 'Water' }),
  Mooner: mon("Poke-Body: Moon. When your opponent attaches a Special Energy card from his or her hand to 1 of his or her Pokemon, put 1 damage counter on that Pokemon. You can't use more than 1 Moon Poke-Body each turn. | [C] Tap: 10 damage.", { HP: '100' }),
}

function match(t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = []) {
  const g = duel(t, CARDS, anns, bobs, on, hand), { rules } = g.room.game
  g.room.game.coin = () => true
  const held = (n: string, seat = 0) => (seat ? g.b : g.a).hand().find(c => c.front.name === n)?.id
  const give = (seat: number, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone === 'discard' ? rules.discard! : zone === 'deck' ? rules.deck! : zone].map(c => g.data.prints[c.print].name)
  const attached = (n: string, seat = 0) => g.data.table.filter(c => c.on === g.card(n, seat)?.id).map(c => g.data.prints[c.print].name)
  const tie = (n: string, to: string, seat = 0, allow = true) => {
    const v = seat ? g.b : g.a, id = held(n, seat); assert.ok(id, `${n} is not in hand`)
    if (allow) v.do({ do: 'allow' })
    v.do({ do: 'attach', ids: [id], to: g.card(to, seat)!.id })
  }
  const labels = (v = g.a) => { v.do({ do: 'attack' }); const q = g.q(v); const out = q?.choices.map(c => c.label); if (q) v.do({ do: 'answer', step: q.step, port: q.choices.at(-1)!.port, value: q.choices.at(-1)!.value }); return out ?? [] }
  return { ...g, held, give, pile, attached, tie, labels }
}

test('a card can be attached as Special Energy, counting as two of any type', t => {
  const g = match(t, ['Heavy'], ['Next'], {}, ['Glow'])
  g.tie('Glow', 'Heavy', 0, false)
  assert.ok(!g.card('Glow'), 'it did not go onto a Pokémon without Energy')
  assert.match(g.said() ?? g.lines(g.a).at(-1)!, /can't be attached/)
  const h = match(t, ['Heavy'], ['Next'], { a: ['Fire Energy'] }, ['Glow'])
  h.tie('Glow', 'Heavy')
  const q = h.q()!
  assert.ok(q?.cards, 'it asks which Energy card goes back')
  h.pick('Fire Energy')
  assert.deepEqual([h.attached('Heavy').toSorted(), h.pile(HAND)], [['Glow'], ['Fire Energy']])
  assert.ok(h.labels().some(l => /Blast/.test(l)), 'it provides two Energy of any type')
  const j = match(t, ['Plain'], ['Next'], {}, ['Spark'])
  j.tie('Spark', 'Plain')
  assert.ok(j.labels().some(l => /Tap/.test(l)), 'it provides one Colorless Energy')
})

test('energy with a restriction on being attached, and returned when attached', t => {
  const g = match(t, ['Plain'], ['Next'], {}, ['Ricochet Energy'])
  g.tie('Ricochet Energy', 'Plain', 0, false)
  assert.match(g.said() ?? g.lines(g.a).at(-1)!, /can't be attached/)
  const h = match(t, ['Heavy'], ['Next'], { a: ['Fire Energy'] }, ['Ricochet Energy'])
  h.tie('Ricochet Energy', 'Heavy')
  assert.deepEqual([h.attached('Heavy').toSorted(), h.pile(HAND)], [['Ricochet Energy'], ['Fire Energy']], 'the basic Energy went back, not the new card')
  assert.ok(h.labels().some(l => /Blast/.test(l)), 'it provides two Colorless Energy')
  const a = match(t, ['Plain'], ['Next'], {}, ['Bond Energy'])
  a.tie('Bond Energy', 'Plain', 0, false)
  assert.match(a.said() ?? a.lines(a.a).at(-1)!, /can't be attached/)
  a.card('Plain').counters.white = 1
  a.tie('Bond Energy', 'Plain', 0, false)
  assert.equal(a.card('Bond Energy')?.on, a.card('Plain')?.id)
  a.a.do({ do: 'counter', ids: [a.card('Plain')!.id], color: 'white', by: -1 })
  assert.equal(a.card('Bond Energy')?.on, a.card('Plain')?.id, 'it stays after the damage is gone')
})

test('an Energy card for Evolution Pokémon, and one for a team name', t => {
  const bad = match(t, ['Seed'], ['Next'], {}, ['Accel Energy'])
  bad.tie('Accel Energy', 'Seed', 0, false)
  assert.match(bad.said() ?? bad.lines(bad.a).at(-1)!, /can't be attached/)
  const g = match(t, ['Grown'], ['Next'], {}, ['Accel Energy'])
  g.tie('Accel Energy', 'Grown', 0, false)
  assert.ok(g.labels().some(l => /Blast \[C\]\[C\]\[C\]/.test(l)))
  g.a.do({ do: 'turnto', by: 1 })
  assert.ok(g.pile('discard').includes('Accel Energy'), 'it goes at the end of the turn')

  const tide = match(t, ['Team Aqua Scout'], ['Next'], {}, ['Tide Energy'])
  tide.tie('Tide Energy', 'Team Aqua Scout', 0, false)
  assert.ok(tide.labels().some(l => /Mix/.test(l)))
  tide.a.do({ do: 'turnto', by: 1 })
  assert.ok(tide.pile('discard').includes('Tide Energy'))
  const wrong = match(t, ['Team Magma Scout'], ['Next'], {}, ['Tide Energy'])
  wrong.tie('Tide Energy', 'Team Magma Scout', 0, false)
  assert.match(wrong.said() ?? wrong.lines(wrong.a).at(-1)!, /can't be attached/)

  const fire = match(t, ['Team Magma Scout'], ['Next'], {}, ['Cinder Energy'])
  fire.tie('Cinder Energy', 'Team Magma Scout', 0, false)
  assert.ok(fire.labels().filter(l => /Mix|Pair/.test(l)).length === 2, 'both Fighting and Darkness, or two of one')
  fire.a.do({ do: 'turnto', by: 1 })
  assert.ok(fire.pile('discard').includes('Cinder Energy'))
})

test('Energy only on Shining or Light Pokémon, with a limit of one in a deck', t => {
  const parsed = readPokemon({ name: 'Shine Energy', text: CARDS['Shine Energy'].Text }).flatMap(l => l.kind === 'several' ? l.parts : [l])
  assert.ok(parsed.some(l => l.kind === 'rule' && l.rule === 'one in deck'))
  for (const host of ['Shining Comet', 'Light Mote']) {
    const g = match(t, [host], ['Next'], {}, ['Shine Energy'])
    g.tie('Shine Energy', host, 0, false)
    assert.ok(g.labels().some(l => /Glow/.test(l)), host)
    g.a.do({ do: 'turnto', by: 1 })
    assert.ok(g.pile('discard').includes('Shine Energy'), host)
  }
  const bad = match(t, ['Plain'], ['Next'], {}, ['Shine Energy'])
  bad.tie('Shine Energy', 'Plain', 0, false)
  assert.match(bad.said() ?? bad.lines(bad.a).at(-1)!, /can't be attached/)
})

test('an Energy that makes the Pokémon devolve when it is played', t => {
  for (const yes of [true, false]) {
    const g = match(t, ['Seed'], ['Next'], {}, ['Grown', 'Rewind Energy'])
    g.card('Seed').counters.white = 2
    g.a.do({ do: 'evolve', id: g.held('Grown')!, on: g.card('Seed')!.id })
    assert.ok(g.card('Grown'))
    g.tie('Rewind Energy', 'Grown')
    assert.ok(g.q(g.a), 'it asks whether to remove damage counters')
    while (g.q(g.a)) { const q = g.q(g.a)!; g.answer(g.a, q.choices.some(c => c.label === 'Yes') ? (yes ? 0 : 1) : q.choices.length - 1) }
    assert.ok(!g.card('Grown'), 'the top card is gone')
    assert.ok(g.pile('discard').includes('Grown'))
    assert.ok(g.card('Seed'))
    assert.equal(g.harm('Seed', 0), yes ? 0 : 20, 'only the damage counters are optional')
    assert.deepEqual(g.attached('Seed'), ['Rewind Energy'])
  }
})

test('a Special Energy provides Colorless instead, or only one, while others stop its effects', t => {
  const g = match(t, ['Beacon'], ['Next'], { a: ['Double Energy'] }, ['Beach'])
  assert.ok(g.labels().some(l => /Blast \[C\]\[C\]/.test(l)), 'it keeps how many Energy the card provides')
  g.lay('Beach')
  assert.ok(!g.labels().some(l => /Blast \[C\]\[C\]/.test(l)), 'the Stadium cuts it to one Colorless')
  const w = match(t, ['Beacon'], ['Next'], { a: ['Warm Energy'] })
  assert.ok(!w.labels().some(l => /Splash/.test(l)), 'its Water Energy is now Colorless')
  w.card('Beacon').turn = 2
  assert.ok(w.labels().some(l => /Splash/.test(l)), 'the power stops while it is Confused')
  const a = match(t, ['Beacon'], ['Next'], { a: ['Double Energy'], b: ['Warm Energy'] })
  a.hit()
  assert.equal(a.harm('Next', 1), 50, 'the other effect stops working')
  const b = match(t, ['Plain', 'Beacon'], ['Next'], { a: ['Fire Energy'], b: ['Warm Energy'] })
  b.hit()
  assert.equal(b.harm('Next', 1), 20, 'not while Beacon is on the Bench')
  const c = match(t, ['Plain'], ['Next'], { a: ['Fire Energy'], b: ['Warm Double'] }, ['Beach'])
  c.lay('Beach')
  c.hit()
  assert.equal(c.harm('Next', 1), 20, 'the Stadium does not stop its other effect')
  const d = match(t, ['WaterHost'], ['Next'], { a: ['Warm Double'] }, ['Beach'])
  d.lay('Beach')
  assert.ok(!d.labels().some(l => /Splash/.test(l)), 'the Stadium changes what it provides')
  const q = match(t, ['Heavy', 'Quiet'], ['Next'], { a: ['Double Energy'] })
  assert.ok(!q.labels().some(l => /Blast/.test(l)), 'the ability cuts it to one Colorless')
  const r = match(t, ['Plain', 'Quiet'], ['Next'], { a: ['Fire Energy'], b: ['Warm Energy'] })
  r.hit()
  assert.equal(r.harm('Next', 1), 50, 'and its other effect stops working')
  const s = match(t, ['Beacon'], ['Next'], { a: ['Fire Energy'] }, ['Ricochet Energy'])
  s.tie('Ricochet Energy', 'Beacon')
  assert.deepEqual([s.pile(HAND), s.attached('Beacon').toSorted()], [['Fire Energy'], ['Ricochet Energy']], 'playing from the hand still works')
  assert.ok(s.labels().some(l => /Blast \[C\]\[C\]/.test(l)))
})
test('a few more Energy wordings', t => {
  for (const [text, units] of [['While in play, this card provides every type of Energy but only 1 Energy at a time.', ['*']], ['While attached, this card is a Special Energy card and provides [C] Energy.', ['C']]] as const) {
    const l = readPokemon({ name: 'Flex Energy', text })[0]
    assert.equal(l.kind, 'provides')
    if (l.kind === 'provides') assert.deepEqual(l.units, units)
  }
})

test('a coin chooses one Special Energy of the opponent, which goes into their deck', t => {
  const g = match(t, ['Peeker'], ['Plain', 'Next'], { a: ['Fire Energy'], b: ['Double Energy'] })
  g.a.do({ do: 'attack' }); g.answer(g.a)
  assert.ok(!g.q(), 'there is only one to choose')
  assert.ok(!g.card('Double Energy', 1))
  assert.ok(!g.pile('discard', 1).includes('Double Energy'))
  assert.ok(g.pile(HAND, 1).includes('Double Energy') || g.pile('deck', 1).includes('Double Energy'))
  const h = match(t, ['Peeker'], ['Plain', 'Next'], { a: ['Fire Energy'], b: ['Double Energy', 'Double Energy'] })
  h.a.do({ do: 'attack' }); h.answer(h.a)
  assert.ok(h.q(h.a)?.cards, 'Ann chooses which card goes')
  assert.ok(!h.q(h.b), 'Bob is not asked')
  h.pick('Double Energy')
  assert.equal(h.attached('Plain', 1).filter(n => n === 'Double Energy').length, 1)
  const i = match(t, ['Peeker'], ['Plain', 'Next'], { a: ['Fire Energy'], b: ['Double Energy'] })
  i.room.game.coin = () => false
  i.a.do({ do: 'attack' }); i.answer(i.a)
  assert.ok(i.card('Double Energy', 1), 'tails leaves it there')
})

test('both Active Pokémon are Knocked Out, unless a Special Energy is attached', t => {
  const g = match(t, ['Bomber'], ['Next'], { a: ['Fire Energy'] })
  g.hit()
  assert.ok(!g.card('Bomber'))
  assert.ok(!g.card('Next', 1))
  for (const attached of ['Double Energy', 'Spark']) {
    const h = match(t, ['Bomber'], ['Next'], { a: [attached] })
    h.hit()
    assert.ok(h.card('Bomber'), attached)
    assert.ok(h.card('Next', 1), attached)
  }
})

test('the opponent attaching Special Energy is noticed once for all of them', t => {
  const g = match(t, ['Plain'], ['Mooner', 'Mooner'], {}, ['Fire Energy', 'Double Energy', 'Double Energy'])
  g.tie('Fire Energy', 'Plain')
  assert.equal(g.harm('Plain', 0), 0, 'a basic Energy does not count')
  g.tie('Double Energy', 'Plain')
  assert.equal(g.harm('Plain', 0), 10, 'two copies do not add up')
  g.tie('Double Energy', 'Plain')
  assert.equal(g.harm('Plain', 0), 20, 'but it works each time a Special Energy is attached')
})

test('returning Energy from both Active Pokémon, only if you return one first', t => {
  const use = (g: ReturnType<typeof match>) => { g.a.do({ do: 'attack' }); const q = g.q(g.a)!; const c = q.choices.find(c => /Wave/.test(c.label))!; g.a.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
  const g = match(t, ['Waver'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy'] })
  use(g); assert.ok(g.q(g.a)?.choices.some(c => c.label === 'Yes'), 'it asks whether to return the Energy')
  g.answer(g.a, 0)
  assert.ok(g.pile(HAND).includes('Fire Energy'))
  assert.ok(g.pile(HAND, 1).includes('Water Energy'))
  assert.ok(!g.card('Fire Energy'))
  assert.ok(!g.card('Water Energy', 1))
  const h = match(t, ['Waver'], ['Plain'], { a: ['Fire Energy'], b: ['Water Energy'] })
  use(h); h.answer(h.a, 1)
  assert.ok(h.card('Fire Energy'), 'the first one stayed')
  assert.ok(h.card('Water Energy', 1), 'so the other stayed too')
})
