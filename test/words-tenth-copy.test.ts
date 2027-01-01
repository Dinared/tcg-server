import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { Viewer } from './room.ts'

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
  'Zap Meleon': mon('[C] Call: 10+ damage. If this Pokemon has Zap in its name, this attack does 50 more damage.', { Stage: 'Stage 1 - Sprig', HP: '90', Type: 'Lightning' }),
  'Double Energy': { Stage: 'Energy - Special', Text: 'Double Energy provides [C][C] Energy.' },
  Gasser: mon('Pokemon Power: Bad Air. Ignore all Pokemon Powers other than Bad Airs.'),
  Venomling: mon('[C] Venom: The Defending Pokemon is now Poisoned.', { HP: '60', Type: 'Grass' }),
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

test('a copy Knocked Out by its own HP, once it is Asleep, Confused or Paralyzed, and then its own card has 50 HP', t => {
  for (const move of ['Slumber', 'Daze', 'Shock']) {
    const g = match(t, ['Doppeling', 'Sprig'], ['Jabberling'], { on: { a: ['Water Energy'], b: ['Fire Energy'] } })
    g.card('Doppeling')!.counters.white = 6
    g.turn(); g.attack(move, 1)
    const q = g.q(g.a)
    assert.ok(q?.choices.some(c => c.port === 'out'), `${move}: its own 50 HP is exceeded by 60 damage, so the owner is asked about its Knock Out`)
    g.answer(g.a, q!, 'out')
    assert.equal(g.card('Doppeling'), undefined, `${move}: Doppeling is Knocked Out`)
  }
})

test('a copy on the Bench is not a copy, so damage above its own HP Knocks it Out when it is retreated', t => {
  // Copying Jabberling (100 HP, Retreat Cost 2) with 60 damage on it. Once on the Bench its own 50 HP is exceeded.
  const g = match(t, ['Doppeling', 'Sprig'], ['Jabberling'], { on: { a: ['Water Energy', 'Water Energy'] } })
  g.card('Doppeling')!.counters.white = 6
  g.a.do({ do: 'retreat' }); while (g.q(g.a)) g.choose(g.a, ['Sprig'])
  assert.equal(g.card('Doppeling'), undefined, 'at once: 60 damage on its own 50 HP')
})

test('an Energy attached to a copy counts as any type only while the copy works', t => {
  // Two Fire Energy pay [W][W] for Torrent while Doppeling copies Zap Emberling.
  const g = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Fire Energy', 'Fire Energy'] } })
  assert.ok(g.attacks().includes('Torrent'))
  // Asleep, the copy is gone: the same Fire Energy does not pay Torrent, and Doppeling has no attack of its own.
  const s = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Fire Energy', 'Fire Energy'] } })
  s.turn(); s.attack('Slumber', 1)
  assert.deepEqual(s.attacks(), [], 'no copied attack is left, so no Torrent')
})

test('two Doppeling facing each other copy nothing, and neither loops', t => {
  const g = match(t, ['Doppeling'], ['Doppeling'])
  assert.deepEqual(g.attacks(0), [])
  assert.deepEqual(g.attacks(1), [])
  assert.ok(g.card('Doppeling', 0) && g.card('Doppeling', 1))
})

test('a copy keeps its state when the game is saved and reloaded', t => {
  const g = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Water Energy'] } })
  const room = g.again(), v = new Viewer(room, null, g.a.key)
  v.do({ do: 'allow' }); v.do({ do: 'attack' })
  const names = (g.last(v)?.question?.choices ?? []).filter(c => c.port === 'attack').map(c => c.label.split(' ')[0]).sort()
  assert.deepEqual(names, ['Call', 'Daze', 'Grow', 'Probe', 'Pulse', 'Shock', 'Slam', 'Slumber', 'Torrent'], 'the copy of Zap Emberling is still there after reloading')
})

test('the power is named as its card names it, not as Shapeshift', () => {
  const text = CARDS.Shiftling.Text.replace('Pokemon Power: Shapeshift.', 'Pokemon Power: Morph.')
  const [line] = readPokemon({ name: 'Shiftling', text, hp: '70' })
  assert.equal(line.kind, 'several')
  if (line.kind === 'several') {
    const [attach, discard] = line.parts
    assert.equal(attach.kind === 'ability' && attach.name, 'Morph')
    assert.equal(discard.kind === 'ability' && discard.name, 'Morph')
    assert.equal(attach.kind === 'ability' && attach.label, 'Pokemon Power')
  }
})

test('Shapeshift is optional, and only an Evolution Pokemon from the hand can be attached, of any stage', t => {
  const decline = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling'] })
  delete decline.card('Sprig')!.since; decline.evolve('Sprig', 'Shiftling')
  decline.a.do({ do: 'ability', id: decline.card('Shiftling')!.id })
  const yes = decline.q(decline.a)!; decline.answer(decline.a, yes, 'no')
  assert.deepEqual(decline.attached('Shiftling'), [], 'declined: nothing is attached')
  assert.ok(decline.a.hand().some(c => c.front.name === 'Steamling'), 'and the card stays in the hand')
  const any = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Big Shiftling', 'Dryad', 'Fire Energy'] })
  delete any.card('Sprig')!.since; any.evolve('Sprig', 'Shiftling')
  any.a.do({ do: 'ability', id: any.card('Shiftling')!.id })
  const may = any.q(any.a)!, use = may.choices.find(c => c.port === 'power')!; any.answer(any.a, may, use.port, use.value)
  const pick = any.q(any.a)!, offered = pick.cards!.filter(c => c.ok).map(c => c.front.name).sort()
  assert.deepEqual(offered, ['Big Shiftling', 'Steamling'], 'a Basic, an Energy and a Trainer are not offered; Stage 1 and Stage 2 are')
  any.answer(any.a, pick, 'pick', undefined, [pick.cards!.find(c => c.front.name === 'Big Shiftling')!.id])
  assert.deepEqual(any.attached('Shiftling'), ['Big Shiftling'])
  assert.deepEqual(any.attacks(), ['Tap'], 'it is Big Shiftling, with its attack')
})

test('discarding the attached card needs a card attached, and is refused on the other turn', t => {
  const none = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling'] })
  delete none.card('Sprig')!.since; none.evolve('Sprig', 'Shiftling')
  none.a.do({ do: 'ability', id: none.card('Shiftling')!.id })
  assert.equal(none.q(none.a), undefined, 'nothing is attached, and no Evolution card is in hand: nothing is offered')
  const other = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling'] })
  delete other.card('Sprig')!.since; other.evolve('Sprig', 'Shiftling')
  other.use('Shiftling', 0, 'Steamling')
  other.turn()
  other.a.do({ do: 'ability', id: other.card('Shiftling')!.id })
  assert.deepEqual(other.attached('Shiftling'), ['Steamling'], 'on the other turn the card cannot be discarded')
})

test('a second Evolution card can be attached on a later turn, but not twice in one turn', t => {
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Steamling'] })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling'); g.use('Shiftling', 0)
  g.use('Shiftling', 0, 'Steamling')
  assert.deepEqual(g.attached('Shiftling'), [], 'the power was used this turn already')
  g.turn(); g.attack('Strike', 1)
  g.use('Shiftling', 0, 'Steamling')
  assert.deepEqual(g.attached('Shiftling'), ['Steamling'], 'on a later turn it can be used again')
})

test('Asleep, Confused or Paralyzed discards the attached card at once, while Poisoned does not', t => {
  for (const move of ['Slumber', 'Daze', 'Shock']) {
    const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling'] })
    delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
    g.use('Shiftling', 0, 'Steamling')
    g.turn(); g.attack(move, 1)
    assert.deepEqual(g.attached('Shiftling'), [], `${move}: the attached card is discarded`)
    assert.ok(g.pile('Discard').includes('Steamling'), `${move}: and it is in the discard pile`)
  }
  const p = match(t, ['Sprig'], ['Venomling'], { hand: ['Shiftling', 'Steamling'] })
  delete p.card('Sprig')!.since; p.evolve('Sprig', 'Shiftling')
  p.use('Shiftling', 0, 'Steamling')
  p.turn(); p.attack('Venom', 1)
  assert.deepEqual(p.attached('Shiftling'), ['Steamling'], 'Poisoned: the card stays attached')
  assert.ok(p.card('Shiftling'))
})

test('a Knocked Out Shapeshift card takes the attached Evolution card to the discard pile', t => {
  const g = match(t, ['Sprig', 'Dryad'], ['Zapper'], { hand: ['Shiftling', 'Steamling'], on: { b: ['Lightning Energy'] } })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  g.card('Shiftling')!.counters.white = 10
  g.turn(); g.attack('Bolt', 1)
  const q = g.q(g.a)!; g.answer(g.a, q, 'out')
  while (g.q(g.a)) g.choose(g.a, ['Dryad'])
  assert.ok(g.pile('Discard').includes('Steamling'), 'the attached card goes with it')
  assert.ok(!g.card('Shiftling'))
})

test('retreat takes the attached Evolution card along to the Bench', t => {
  const g = match(t, ['Sprig', 'Dryad'], ['Jabberling'], { hand: ['Shiftling', 'Steamling'], on: { a: ['Fire Energy'] } })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  g.a.do({ do: 'retreat' }); while (g.q(g.a)) g.choose(g.a, ['Dryad'])
  assert.ok(g.card('Shiftling'), 'it is on the Bench')
  assert.ok(g.attached('Shiftling').includes('Steamling'), 'and the card is still attached to it')
})

test('a Shapeshift question open while the game is saved is still there after it is reloaded', t => {
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Big Shiftling'] })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.a.do({ do: 'ability', id: g.card('Shiftling')!.id })
  const may = g.q(g.a)!, use = may.choices.find(c => c.port === 'power')!; g.answer(g.a, may, use.port, use.value)
  const room = g.again(), v = new Viewer(room, null, g.a.key)
  const q = g.last(v)?.question
  assert.ok(q?.cards?.some(c => c.ok && c.front.name === 'Steamling'), 'the question to pick the card is still open')
  v.do({ do: 'answer', step: q!.step, port: 'pick', ids: [q!.cards!.find(c => c.ok && c.front.name === 'Steamling')!.id] })
  const on = room.game.data.table.filter(c => c.on === g.card('Shiftling')!.id && !c.under).map(c => room.game.data.prints[c.print].name)
  assert.deepEqual(on, ['Steamling'], 'and the card goes on after reloading')
})

/** An attack the way a player makes it: no `allow`, so its Energy cost is checked. False if it is refused. */
const paid = (g: ReturnType<typeof match>, name: string, seat = 0) => {
  const v = seat ? g.b : g.a
  v.do({ do: 'attack' })
  const q = g.q(v), c = q?.choices.find(o => o.port === 'attack' && o.label.startsWith(name))
  if (!q || !c) return false
  g.answer(v, q, 'attack', c.value)
  for (let i = 0; i < 20 && g.q(v); i++) {
    const qq = g.q(v)!
    if (qq.cards) { g.answer(v, qq, 'pick', undefined, qq.cards.filter(o => o.ok).slice(0, qq.least ?? 0).map(o => o.id)); continue }
    const c2 = qq.choices.find(o => o.port === 'yes') ?? qq.choices[0]; g.answer(v, qq, c2.port, c2.value)
  }
  return true
}

test('an attack is refused without the Energy it costs, and a Shapeshift card does not pay for it', t => {
  const basic = match(t, ['Sprig'], ['Jabberling'])
  assert.equal(paid(basic, 'Nudge'), false, 'a Basic with no Energy cannot use a [C] attack')
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling'] })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  assert.deepEqual(g.attached('Shiftling'), ['Steamling'])
  assert.equal(paid(g, 'Steam'), false, 'Steam costs [C]: the attached Steamling is not Energy')
  assert.equal(g.harm('Jabberling'), 0)
})

test('the Energy of a copy pays for the copied attacks as any type, and only while the copy works', t => {
  const two = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Fire Energy', 'Fire Energy'] } })
  assert.equal(paid(two, 'Torrent'), true, 'two Fire Energy pay [W][W]')
  assert.equal(two.harm('Zap Emberling'), 100, 'and Torrent does its damage')
  const one = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Fire Energy'] } })
  assert.equal(paid(one, 'Torrent'), false, 'one Fire Energy does not pay [W][W]')
  const asleep = match(t, ['Doppeling'], ['Zap Emberling'], { on: { a: ['Fire Energy', 'Fire Energy'] } })
  asleep.turn(); asleep.attack('Slumber', 1)
  assert.equal(paid(asleep, 'Torrent'), false, 'once Asleep, the copy is gone and so is Torrent')
})

test('Shapeshift can be used in the turn the Pokemon evolved', t => {
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling'] })
  g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  assert.deepEqual(g.attached('Shiftling'), ['Steamling'], 'attaching is allowed on the turn of the evolution')
})

test('the copied name counts for effects that count names', t => {
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Zap Meleon'], on: { a: ['Fire Energy'] } })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Zap Meleon')
  g.attack('Call', 0)
  assert.equal(g.harm('Jabberling'), 60, 'it is Zap Meleon, so Call does 50 more')
})

test('a Double Energy on a copy gives two of any type, so it pays [W][W]', t => {
  const g = match(t, ['Doppeling'], ['Zap Emberling'], { hand: [], on: { a: ['Double Energy'] } })
  assert.equal(paid(g, 'Torrent'), true, 'the two units pay the two Water of Torrent')
})

test('a copy shows the original card of a Shapeshifted Pokemon it faces', t => {
  const g = match(t, ['Sprig'], ['Doppeling'], { hand: ['Shiftling', 'Steamling'], on: { a: ['Fire Energy'] } })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  g.turn()
  assert.deepEqual(g.attacks(1), ['Ember'], 'Doppeling copies Shiftling, not Steamling')
})

test('an earlier card attached for Shapeshift has no effect once the latest is discarded', t => {
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Big Shiftling'], on: { a: ['Fire Energy'] } })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  g.turn(); g.attack('Strike', 1)
  g.use('Shiftling', 0, 'Big Shiftling')
  assert.deepEqual(g.attached('Shiftling').filter(n => n !== 'Fire Energy').sort(), ['Big Shiftling', 'Steamling'])
  assert.deepEqual(g.attacks(), ['Tap'], 'it is the latest attached: Big Shiftling')
  g.a.do({ do: 'ability', id: g.card('Shiftling')!.id })
  const q = g.q(g.a)!, use = q.choices.find(c => c.port === 'power')!
  g.answer(g.a, q, use.port, use.value); g.choose(g.a, ['Big Shiftling'])
  assert.deepEqual(g.attached('Shiftling').filter(n => n !== 'Fire Energy'), ['Steamling'], 'the earlier card stays attached')
  assert.deepEqual(g.attacks(), ['Ember'], 'and Shiftling is itself again, with no effect from Steamling')
})

test('an effect that turns off Pokemon Powers discards the Evolution cards attached to a Shapeshift Pokemon', t => {
  const g = match(t, ['Sprig'], ['Jabberling'], { hand: ['Shiftling', 'Steamling', 'Gasser'], on: { a: ['Fire Energy'] } })
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling')
  g.use('Shiftling', 0, 'Steamling')
  g.put(g.a, 'Gasser', BENCH[0] + 0.66, BENCH[1], true)
  assert.ok(!g.attached('Shiftling').includes('Steamling'), 'at once: Bad Air shuts Shapeshift off, so the card is discarded')
  assert.ok(g.pile('Discard').includes('Steamling'))
})

test('a copy that attached a card for a copied Shapeshift loses the card with the power', t => {
  const g = match(t, ['Sprig', 'Jabberling'], ['Doppeling'], { hand: ['Shiftling'] })
  g.room.game.add(1, [{ plugin: 'pokemon', name: 'Steamling', set: '', faces: ['x'], fields: CARDS.Steamling }], HAND, 'x')
  delete g.card('Sprig')!.since; g.evolve('Sprig', 'Shiftling'); g.turn()
  g.use('Doppeling', 1, 'Steamling')
  assert.deepEqual(g.attached('Doppeling', 1), ['Steamling'])
  const [front, back] = [g.card('Shiftling')!, g.card('Jabberling')!], at = { x: front.x, z: front.z }
  Object.assign(front, { x: back.x, z: back.z }); Object.assign(back, at)
  g.b.do({ do: 'note', ids: [g.card('Doppeling', 1)!.id], text: 'x' })
  assert.deepEqual(g.attached('Doppeling', 1), []); assert.ok(g.pile('Discard', 1).includes('Steamling'))
})
