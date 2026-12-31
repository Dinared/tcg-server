import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '80', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const ZAP_ATTACKS = '[C] Pulse: 20 damage. | [C] Slam: 60 damage. | [W][W] Torrent: 50 damage. | [C] Probe: 10+ damage. If this Pokemon is [L], this attack does 30 more damage. | [C] Call: 10+ damage. If this Pokemon has Zap in its name, this attack does 50 more damage.'
const TURNED = '[C] Slumber: The Defending Pokemon is now Asleep. | [C] Daze: The Defending Pokemon is now Confused. | [C] Shock: The Defending Pokemon is now Paralyzed.'
const CARDS: Record<string, Record<string, string>> = {
  // Becomes the Defending Pokemon while Active, and is itself again while turned.
  Doppeling: mon(
    "Pokemon Power: Transform. If Doppeling is your Active Pokemon, treat it as if it were the same card as the Defending Pokemon, including type, Hit Points, Weakness, and so on, except Doppeling can't evolve, always has this Pokemon Power, and you may treat any Energy attached to Doppeling as Energy of any type. Doppeling isn't a copy of any other Pokemon while Doppeling is Asleep, Confused, or Paralyzed.",
    { HP: '50', Type: 'Colorless', Weakness: 'Fighting x2', Resistance: 'Psychic -30', 'Retreat Cost': '1' },
  ),
  // Attaches an Evolution card from the hand and becomes it.
  Shiftling: mon(
    "Pokemon Power: Shapeshift. Once during your turn (before your attack), you may attach an Evolution card from your hand to Shiftling. (This doesn't count as evolving Shiftling.) Treat Shiftling as if it were that Pokemon instead. It can't evolve, devolve, or use the Pokemon Power of that Pokemon. During your turn, you may discard the Evolution card attached to Shiftling. This power can't be used if Shiftling is Asleep, Confused, or Paralyzed. If Shiftling becomes Asleep, Confused, or Paralyzed, discard all Evolution cards attached to it. | [R][R] Ember: 30 damage.",
    { Stage: 'Stage 1 - Sprig', HP: '70', Type: 'Fire', Weakness: 'Water x2', 'Retreat Cost': '1' },
  ),
  Sprig: mon('[C] Nudge: 10 damage.'),
  'Big Doppeling': mon('[C] Tap: 10 damage.', { Stage: 'Stage 1 - Doppeling' }),
  'Big Shiftling': mon('[C] Tap: 10 damage.', { Stage: 'Stage 2 - Shiftling', HP: '120' }),
  // Sources that can be copied.
  'Zap Emberling': mon(`Poke-Power: Surge. Once during your turn (before your attack), you may draw a card. | ${ZAP_ATTACKS} | ${TURNED} | [C] Grow: Put any Evolution card from your hand onto this Pokemon to evolve it.`, { HP: '130', Type: 'Lightning', Weakness: 'Lightning x2', Resistance: 'Fighting -30', 'Retreat Cost': '3' }),
  Drakeling: mon('[C] Wreck: 70 damage. | [C] Probe: 10+ damage. If this Pokemon is [L], this attack does 30 more damage. | [C] Call: 10+ damage. If this Pokemon has Zap in its name, this attack does 50 more damage.', { HP: '60', Type: 'Water', Weakness: 'Water x2', 'Retreat Cost': '0' }),
  Jabberling: mon(`[C] Strike: 40 damage. | ${TURNED}`, { HP: '100', Type: 'Fighting', Weakness: 'Grass x2', Resistance: 'Fighting -30', 'Retreat Cost': '2' }),
  Steamling: mon('Poke-Power: Draw. Once during your turn (before your attack), you may draw a card. | [C] Steam: 40 damage. | [C] Grow: Put any Evolution card from your hand onto this Pokemon to evolve it.', { Stage: 'Stage 1 - Emberling', HP: '110', Type: 'Water', Weakness: 'Lightning x2', 'Retreat Cost': '2' }),
  Zapper: mon('[L] Zap: 30 damage. | [L] Bolt: 40 damage.', { Type: 'Lightning' }),
  Dryad: mon('[C] Tap: 10 damage.', { Type: 'Fire', Weakness: 'Water x2' }),
  Crusher: mon("[C] Crush: 10 damage. If your opponent's Active Pokemon is an evolved Pokemon, devolve it by putting all of the Evolution cards on it into your opponent's hand."),
  'Blazer ex': mon('[C] Tap: 10 damage. | When this Pokemon is Knocked Out, your opponent takes 2 Prize cards.', { HP: '60', Type: 'Fire' }),
  'Fire Energy': energy, 'Water Energy': energy, 'Lightning Energy': energy, 'Fighting Energy': energy, 'Grass Energy': energy,
}

interface MatchOptions { on?: { a?: string[]; b?: string[] }; hand?: string[]; deck?: string[] }
const match = (t: TestContext, anns: string[], bobs: string[], opts: MatchOptions = {}) => {
  const g = duel(t, CARDS, anns, bobs, opts.on, opts.hand), { game } = g.room
  game.coin = () => false
  const add = (names: string[], seat = 0, zone = game.rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  add(opts.deck ?? [])
  const view = (seat = 0) => (seat ? g.b : g.a)
  const answer = (v: typeof g.a, q: NonNullable<ReturnType<typeof g.q>>, port: string, value?: number, ids?: string[]) => v.do({ do: 'answer', step: q.step, port, ...(value === undefined ? {} : { value }), ...(ids ? { ids } : {}) })
  const fresh = (v: typeof g.a) => { v.got = v.got.filter(m => m.t !== 'asked') }
  const choose = (v: typeof g.a, labels: string[]) => {
    for (let i = 0; i < 20 && g.q(v); i++) {
      const q = g.q(v)!
      if (q.cards) {
        const ok = q.cards.filter(c => c.ok), want: string[] = []
        for (const n of labels) { const c = ok.find(o => o.front.name === n && !want.includes(o.id)); if (c) want.push(c.id) }
        for (const c of ok) if (want.length < (q.least ?? 0) && !want.includes(c.id)) want.push(c.id)
        answer(v, q, 'pick', undefined, want); continue
      }
      const c = q.choices.find(o => o.port === 'yes') ?? q.choices.find(o => o.port === 'power') ?? q.choices.find(o => o.port === 'attack') ?? q.choices[0]
      assert.ok(c, `a choice is offered: ${JSON.stringify(q)}`); answer(v, q, c.port, c.value)
    }
  }
  const use = (name: string, seat = 0, pick?: string) => {
    const v = view(seat); fresh(v); v.do({ do: 'ability', id: g.card(name, seat)!.id })
    for (let i = 0; i < 20 && g.q(v); i++) {
      const q = g.q(v)!
      if (q.cards) { const ok = q.cards.filter(c => c.ok), c = pick ? ok.find(o => o.front.name === pick) : ok[0]; assert.ok(c, `a card can be picked: ${ok.map(o => o.front.name)}`); answer(v, q, 'pick', undefined, [c.id]); continue }
      const c = q.choices.find(o => o.port === 'power') ?? q.choices.find(o => o.port === 'yes') ?? q.choices[0]
      answer(v, q, c.port, c.value)
    }
  }
  const attack = (name: string, seat = 0) => {
    const v = view(seat); fresh(v); v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const q = g.q(v); assert.ok(q, `a question for an attack: ${g.notices(v).at(-1)}`)
    const c = q.choices.find(o => o.port === 'attack' && o.label.startsWith(name)); assert.ok(c, `${name} is offered: ${q.choices.map(o => o.label)}`)
    answer(v, q, 'attack', c.value)
    for (let i = 0; i < 20 && g.q(v); i++) {
      const qq = g.q(v)!
      if (qq.cards) { const ok = qq.cards.filter(o => o.ok); answer(v, qq, 'pick', undefined, ok.slice(0, qq.least ?? 0).map(o => o.id)); continue }
      const c2 = qq.choices.find(o => o.port === 'yes') ?? qq.choices[0]; answer(v, qq, c2.port, c2.value)
    }
  }
  const attacks = (seat = 0) => {
    const v = view(seat); fresh(v); v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const q = g.q(v), names = q ? q.choices.filter(c => c.port === 'attack').map(c => c.label.split(' ')[0]).sort() : []
    if (q) { const no = q.choices.find(c => c.port === 'no'); if (no) answer(v, q, no.port, no.value) }
    return names
  }
  const turn = () => g.a.do({ do: 'turnto', by: 1 })
  const evolve = (from: string, to: string, seat = 0) => {
    const v = view(seat), toCard = v.hand().find(c => c.front.name === to); assert.ok(toCard, `${to} is in the hand`)
    v.do({ do: 'allow' }); v.do({ do: 'evolve', id: toCard.id, on: g.card(from, seat)!.id }); delete g.data.allow
  }
  const attached = (name: string, seat = 0) => g.data.table.filter(c => c.on === g.card(name, seat)?.id && !c.under).map(c => g.data.prints[c.print].name)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  return { ...g, add, view, answer, choose, use, attack, attacks, turn, evolve, attached, pile }
}

test('the wordings for becoming another card are read as data', () => {
  const [active] = readPokemon({ name: 'Doppeling', text: CARDS.Doppeling.Text, hp: '50' })
  assert.equal(active.kind, 'ability')
  if (active.kind === 'ability') {
    assert.deepEqual(active.always, { rule: 'becomes', on: { who: 'this' }, like: { who: 'defending' }, locks: ['evolve'] })
    assert.equal(active.notSpecial, 'turned')
    assert.deepEqual(active.needs, { on: { who: 'this' }, at: 'active' })
    assert.deepEqual(active.also, [{ rule: 'energy is', on: { who: 'this' }, types: ['*'] }])
  }
  const [shifted] = readPokemon({ name: 'Shiftling', text: CARDS.Shiftling.Text, hp: '70' })
  assert.equal(shifted.kind, 'several')
  if (shifted.kind === 'several') {
    const [attach, discard] = shifted.parts
    assert.equal(attach.kind, 'ability'); assert.equal(discard.kind, 'ability')
    if (attach.kind === 'ability' && discard.kind === 'ability') {
      assert.equal(attach.use, 'once'); assert.equal(attach.notSpecial, 'turned')
      assert.deepEqual(attach.always, { rule: 'becomes', on: { who: 'this' }, attached: [{ is: 'pokemon', stage: 'evolution' }], powers: false, drop: [{ is: 'pokemon', stage: 'evolution' }], locks: ['evolve', 'devolve'] })
      assert.deepEqual(attach.steps, [{ do: 'may', steps: [{ do: 'take', take: [{ n: 1, of: [{ is: 'pokemon', stage: 'evolution' }] }], from: { zone: 'hand', who: 'you' }, to: { who: 'this' }, attach: true }] }])
      assert.equal(discard.use, 'often')
      assert.deepEqual(discard.steps, [{ do: 'may', steps: [{ do: 'strip', take: [{ n: 1, of: [{ is: 'pokemon', stage: 'evolution' }] }], from: { who: 'this' } }] }])
    }
  }
})

test('the Active copy takes the attacks, type, Weakness, HP and name of the Defending Pokemon', t => {
  const g = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Water Energy'] } })
  assert.deepEqual(g.attacks(), ['Call', 'Daze', 'Grow', 'Probe', 'Pulse', 'Shock', 'Slam', 'Slumber', 'Torrent'], 'its attacks are those of the Defending Pokemon')
  // Its copied type is Lightning: Probe adds 30; its target is also weak to Lightning.
  g.attack('Probe', 0); assert.equal(g.harm('Zap Emberling'), 80)
  // Its copied name has Zap in it: Call adds 50; its target is weak to Lightning.
  const c = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Water Energy'] } })
  c.attack('Call', 0); assert.equal(c.harm('Zap Emberling'), 120)
  // A copy of Drakeling is Water, and its name has no Zap: Probe 10 and Call 10 are each doubled by Water Weakness.
  const d = match(t, ['Doppeling'], ['Drakeling'], { on: { a: ['Water Energy'] } })
  d.attack('Probe', 0); assert.equal(d.harm('Drakeling'), 20)
  const e = match(t, ['Doppeling'], ['Drakeling'], { on: { a: ['Water Energy'] } })
  e.attack('Call', 0); assert.equal(e.harm('Drakeling'), 20)
  // Any Energy can pay for a copied attack of a chosen type.
  const f = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Fire Energy', 'Fire Energy'] } })
  assert.ok(f.attacks().includes('Torrent')); f.attack('Torrent', 0); assert.equal(f.harm('Zap Emberling'), 100)
  // A copy of a Water card weak to Water is Knocked Out by Wreck 70 (140 with Weakness); a copy of 130-HP Zap Emberling survives Pulse 20 (40 with Weakness).
  const small = match(t, ['Doppeling'], ['Drakeling']); small.turn(); small.attack('Wreck', 1)
  assert.equal(small.harm('Doppeling', 0), 140, 'a 60-HP copy is Knocked Out by 140 damage')
  const big = match(t, ['Doppeling'], ['Zap Emberling']); big.turn(); big.attack('Slam', 1)
  assert.ok(big.card('Doppeling')); assert.equal(big.harm('Doppeling', 0), 120, 'a 130-HP copy survives 120 damage; its own 50 HP would not')
  assert.ok(big.attacks().includes('Pulse'), 'it is still in play and still a copy')
})

test('Resistance and Retreat Cost are copied, and only while it is a copy', t => {
  // Copying Jabberling gives Resistance Fighting -30: its own Strike 40 does 10.
  const res = match(t, ['Doppeling'], ['Jabberling']); res.turn(); res.attack('Strike', 1)
  assert.equal(res.harm('Doppeling', 0), 10)
  // Copying Drakeling gives Retreat Cost 0: it retreats without Energy.
  const away = match(t, ['Doppeling', 'Sprig'], ['Drakeling'])
  away.a.do({ do: 'retreat' }); while (away.q(away.a)) away.choose(away.a, [])
  assert.ok(away.card('Doppeling'), 'it is on the Bench now')
  // Copying Zap Emberling gives Retreat Cost 3: one Energy is not enough.
  const stuck = match(t, ['Doppeling', 'Sprig'], ['Zap Emberling'], { on: { a: ['Fire Energy'] } })
  stuck.a.do({ do: 'retreat' }); assert.ok(stuck.card('Doppeling'))
})

test('the copied Pokemon Power is used, and this Pokemon Power stays after becoming one without a power', t => {
  const g = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Water Energy'] }, deck: ['Fire Energy'] })
  const before = g.a.hand().length; g.use('Doppeling', 0)
  assert.equal(g.a.hand().length, before + 1, 'Surge is copied and draws a card')
  // Copying Drakeling, which has no power, still uses Transform to copy its attacks.
  const h = match(t, ['Doppeling'], ['Drakeling'])
  assert.deepEqual(h.attacks(), ['Call', 'Probe', 'Wreck'])
})

test('a copy cannot evolve while it is one, but its own card can while it is not Active', t => {
  // Grow is a copied attack that tries to evolve it from the hand; it is refused while it is a copy.
  const g = match(t, ['Doppeling'], ['Zap Emberling'], { hand: ['Big Doppeling'] })
  g.attack('Grow', 0)
  assert.ok(g.a.hand().some(c => c.front.name === 'Big Doppeling'), 'the evolution card stays in the hand')
  // On the Bench it is not a copy, so it can evolve.
  const h = match(t, ['Sprig', 'Doppeling'], ['Zap Emberling'], { hand: ['Big Doppeling'] })
  delete h.card('Doppeling')!.since
  h.evolve('Doppeling', 'Big Doppeling')
  assert.ok(h.card('Big Doppeling'), 'it evolves while not Active')
})

test('the copy ends while Asleep, Confused or Paralyzed', t => {
  for (const move of ['Slumber', 'Daze', 'Shock']) {
    const g = match(t, ['Doppeling'], ['Jabberling'], { on: { a: ['Water Energy'], b: ['Fire Energy'] } })
    assert.ok(g.attacks().includes('Strike'))
    // While copying Jabberling it has 100 HP; its own card has 50 HP, so 60 damage Knocks it Out only once the copy ends.
    g.card('Doppeling')!.counters.white = 6
    g.turn(); g.attack(move, 1)
    const q = g.q(g.a)
    assert.ok(q?.choices.some(c => c.port === 'out'), `its own 50 HP return while ${move}`)
  }
})

test('the source leaving the Active Spot changes the copy', t => {
  const g = match(t, ['Doppeling', 'Sprig'], ['Zap Emberling', 'Drakeling'], { on: { a: ['Fire Energy'], b: ['Fire Energy', 'Fire Energy', 'Fire Energy'] } })
  assert.deepEqual(g.attacks(), ['Call', 'Daze', 'Grow', 'Probe', 'Pulse', 'Shock', 'Slam', 'Slumber', 'Torrent'])
  g.turn(); g.b.do({ do: 'retreat' }); while (g.q(g.b)) g.choose(g.b, ['Drakeling'])
  assert.ok(g.card('Drakeling', 1), 'Drakeling is the new Active Pokemon')
  g.turn()
  assert.deepEqual(g.attacks(), ['Call', 'Probe', 'Wreck'])
  g.attack('Call', 0)
  assert.equal(g.harm('Drakeling'), 20, 'its name is no longer Zap Emberling')
})

test('attaching an Evolution card makes it that Pokemon, without its power; discarding it ends the copy', t => {
  const g = match(t, ['Sprig'], ['Zapper'], { hand: ['Shiftling', 'Steamling'], on: { a: ['Fire Energy'], b: ['Lightning Energy'] } })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  assert.deepEqual(g.attacks(), ['Ember'])
  g.use('Shiftling', 0, 'Steamling')
  assert.deepEqual(g.attached('Shiftling').sort(), ['Fire Energy', 'Steamling'])
  assert.deepEqual(g.attacks(), ['Grow', 'Steam'], 'its own attack is gone while it is Steamling')
  // Steamling has Poke-Power Draw; only Shapeshift can be used on Shiftling while it is Steamling.
  g.a.got = g.a.got.filter(m => m.t !== 'asked'); g.a.do({ do: 'ability', id: g.card('Shiftling')!.id })
  const q = g.q(g.a); assert.ok(q); assert.ok(q.choices.some(c => c.label === 'Use it'), 'only one power is offered')
  assert.ok(!q.choices.some(c => c.label.includes('Draw')), 'no copied power is offered'); g.answer(g.a, q, 'no')
  // Its type, Weakness and HP are Steamling's: Water, weak to Lightning x2, 110 HP.
  g.turn(); g.attack('Bolt', 1)
  assert.equal(g.harm('Shiftling', 0), 80, 'Water Weakness is not Lightning, but the copied Weakness is')
  assert.ok(g.card('Shiftling'), '110 HP survives 80 damage')
  assert.ok(g.attacks().includes('Steam'), 'it is still Steamling')
  // Discarding the attached Evolution card makes its own 70 HP return, so 80 damage Knocks it Out.
  g.use('Shiftling', 0)
  assert.ok(g.pile('Discard').includes('Steamling'))
  assert.ok(!g.card('Shiftling'), 'its own HP is too low for the damage it has')
  // With less damage the discard ends the copy and it stays, with its own attack.
  const h = match(t, ['Sprig'], ['Zapper'], { hand: ['Shiftling', 'Steamling'], on: { b: ['Lightning Energy'] } })
  delete h.card('Sprig')!.since; h.evolve('Sprig', 'Shiftling')
  h.use('Shiftling', 0, 'Steamling')
  h.turn(); h.attack('Zap', 1)
  assert.equal(h.harm('Shiftling', 0), 60)
  h.use('Shiftling', 0)
  assert.deepEqual(h.attached('Shiftling'), [])
  assert.ok(h.pile('Discard').includes('Steamling'))
  assert.ok(h.card('Shiftling'))
  assert.deepEqual(h.attacks(), ['Ember'])
})

test('Shapeshift: once a turn, no evolving or devolving while copied, and a Special Condition discards what is attached', t => {
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Steamling'] })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  assert.deepEqual(g.attached('Shiftling'), ['Steamling'])
  g.use('Shiftling', 0)
  assert.deepEqual(g.attached('Shiftling'), [])
  g.use('Shiftling', 0, 'Steamling')
  assert.deepEqual(g.attached('Shiftling'), [], 'the power cannot be used again in the same turn')
  // The copied Grow attack cannot evolve it from the hand while it is Steamling.
  const e = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Big Shiftling'] })
  delete e.card('Sprig')!.since; e.evolve('Sprig', 'Shiftling')
  // Before Shapeshift it can evolve into Big Shiftling; after it, it cannot.
  e.a.do({ do: 'allow' }); e.a.do({ do: 'evolve', id: e.a.hand().find(c => c.front.name === 'Big Shiftling')!.id, on: e.card('Shiftling')!.id }); delete e.data.allow
  assert.ok(e.card('Big Shiftling'), 'it evolves normally before Shapehifting')
  const f = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Big Shiftling'] })
  delete f.card('Sprig')!.since; f.evolve('Sprig', 'Shiftling')
  f.use('Shiftling', 0, 'Steamling')
  f.attack('Grow', 0)
  assert.ok(f.a.hand().some(c => c.front.name === 'Big Shiftling'), 'it cannot evolve while it is Steamling')
  // Cannot be devolved while it is Steamling; after discarding the card it can.
  const d = match(t, ['Sprig'], ['Crusher'], { hand: ['Shiftling', 'Steamling'], on: { b: ['Fire Energy'] } })
  delete d.card('Sprig')!.since; d.evolve('Sprig', 'Shiftling')
  d.use('Shiftling', 0, 'Steamling')
  d.turn(); d.attack('Crush', 1)
  assert.ok(d.card('Shiftling'), 'it is not devolved while Shapeshifted')
  assert.deepEqual(d.attached('Shiftling'), ['Steamling'])
  // Once the Evolution card is discarded, it is its own card and can be devolved.
  d.use('Shiftling', 0)
  d.turn(); d.attack('Crush', 1)
  assert.ok(!d.card('Shiftling') && d.card('Sprig'), 'it is devolved once it is itself again')
  assert.ok(d.a.hand().some(c => c.front.name === 'Shiftling'))
  // A Special Condition discards the Evolution cards attached.
  const s = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling'], on: { b: ['Fire Energy'] } })
  delete s.card('Sprig')!.since; s.evolve('Sprig', 'Shiftling')
  s.use('Shiftling', 0, 'Steamling')
  s.turn(); s.attack('Slumber', 1)
  assert.ok(s.card('Shiftling'), 'it is still in play')
  assert.deepEqual(s.attached('Shiftling'), [])
  assert.ok(s.pile('Discard').includes('Steamling'))
  s.card('Shiftling')!.turn = 0
  assert.deepEqual(s.attacks(), ['Ember'])
})

test('a copy of a Pokemon-ex gives up the Prize cards of that ex', t => {
  // Doppeling copies Blazer ex: 60 HP and 2 Prize cards. 50 damage is on it, so Blazer's Tap (10) Knocks it Out.
  const g = match(t, ['Doppeling', 'Sprig'], ['Blazer ex'], { on: { b: ['Fire Energy'] } })
  g.card('Doppeling')!.counters.white = 5
  g.turn(); g.attack('Tap', 1)
  const q = g.q(g.a)!; assert.equal(q.choices[0].port, 'out', 'the owner is asked whether it is Knocked Out')
  g.answer(g.a, q, 'out')
  assert.match(g.lines(g.a).join('\n'), /may take 2 Prize cards/, 'two Prize cards are taken, as for Blazer ex')
})
