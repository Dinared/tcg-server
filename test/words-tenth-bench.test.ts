import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { seats, toTable } from '../shared/layout.ts'
import { slotOf } from '../shared/ours.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { playable } from '../plugins/pokemon/play.ts'
import { plugins } from './course.ts'
import { match as duel } from './duel.ts'

const TEXT = "Put 1 card from your hand face down onto your Bench. (You can't play this card if your Bench is full.) Treat that card as a Basic Pokemon as long as it's face down. Flip the card if either player needs to know what it is in order to use an attack, a Pokemon Power, or a Trainer card. Flip the card if it ever uses an attack or Pokemon Power, evolves, retreats, is damaged by an attack, or is otherwise affected by an attack. At any time during your turn, you may flip the card over. When you flip that card over, if it isn't a Basic Pokemon, discard it and all cards attached to it."
const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', 'Retreat Cost': '0', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(), Next: mon(), Small: mon(),
  Rise: mon(undefined, { Stage: 'Stage 1 - Small', HP: '160' }),
  Deep: mon(undefined, { Stage: 'Stage 1 - Plain', HP: '160' }),
  Huge: mon(undefined, { Stage: 'Stage 2 - Deep', HP: '200' }),
  Powered: mon('Poke-Power: Draw. Once during your turn (before your attack), you may draw a card. | [C] Tap: 10 damage.'),
  Sweep: mon("[C] Spread: Place 2 damage counters on each of your opponent's Pokemon."),
  Tough: mon(undefined, { HP: '300' }),
  Look: mon("[C] Gaze: Choose 1 of your opponent's Benched Basic Pokemon. This attack does 30 damage to that Pokemon.", { Type: 'Water' }),
  Swap: item("Choose 1 of your opponent's Benched Pokemon and switch it with 1 of the Defending Pokemon. Your opponent chooses the Defending Pokemon to switch."),
  'Bench Plan': item(TEXT),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' },
}

type Options = { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; bHand?: string[]; deck?: string[]; bDeck?: string[]; discard?: string[]; bDiscard?: string[] }

const start = (t: TestContext, o: Options = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Zed'], o.on, o.hand ?? []), { game } = g.room, { rules } = game, data = g.data
  const who = (seat = 0) => (seat ? g.b : g.a)
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x') }
  add(o.deck ?? []); add(o.bDeck ?? [], 1); add(o.discard ?? [], 0, rules.discard!); add(o.bDiscard ?? [], 1, rules.discard!)
  if (o.bHand?.length) add(o.bHand, 1, HAND)
  const hand = (seat = 0) => data.seats[seat].piles[HAND].map(c => data.prints[c.print].name)
  const discard = (seat = 0) => data.seats[seat].piles[rules.discard!].map(c => data.prints[c.print].name)
  const card = (name: string, seat = 0) => data.table.find(c => c.holder === seat && data.prints[c.print].name === name)
  const slot = (c: { holder: number; x: number; z: number }) => slotOf({ ours: plugins.get('pokemon')!, me: c.holder, seat: seats(2)[c.holder] }, { ...c, zone: 'table' })
  const play = (name: string, seat = 0) => {
    const v = who(seat), h = v.hand().find(c => c.front.name === name); assert.ok(h, `${name} in hand`)
    const p = toTable(seats(2)[seat], 1.32, -0.72)
    v.do({ do: 'place', moves: [{ id: h.id, ...p }], up: true })
  }
  const pick = (names: string[] = [], seat = 0) => {
    const v = who(seat), q = g.q(v); assert.ok(q?.cards, `nothing to pick ${names.join(', ')}`)
    const ids: string[] = []
    for (const n of names) {
      const c: { id: string; ok: boolean; front: { name: string } } | undefined = q.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id))
      assert.ok(c, `${n} cannot be chosen among ${q.cards.filter(o => o.ok).map(o => o.front.name).join(', ')}`)
      ids.push(c.id)
    }
    v.do({ do: 'answer', step: q.step, port: 'pick', ids })
  }
  const answer = (port: string, seat = 0) => {
    const v = who(seat), q = g.q(v); assert.ok(q, 'there is a question')
    const c = q.choices.find(o => o.port === port); assert.ok(c, `${port} offered`)
    v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
  }
  const attack = (name: string, seat = 0) => {
    const v = who(seat); v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const q = g.q(v)
    if (q?.choices.some(c => c.port === 'attack')) {
      const c = q.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); assert.ok(c, `${name} offered`)
      v.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
    }
  }
  const flip = (name: string, seat = 0) => {
    const c = card(name, seat); assert.ok(c, `${name} in play`)
    who(seat).do({ do: 'ability', id: c.id })
    const q = g.q(who(seat))
    if (q?.choices.some(c => c.port === 'power')) { const p = q.choices.find(c => c.port === 'power' && c.label === 'Use it') ?? q.choices.find(c => c.port === 'power')!; who(seat).do({ do: 'answer', step: q.step, port: p.port, value: p.value }) }
  }
  const attach = (name: string, to: string, seat = 0) => {
    const v = who(seat), h = v.hand().find(c => c.front.name === name); assert.ok(h, `${name} in hand`)
    v.do({ do: 'attach', ids: [h.id], to: card(to, seat)!.id })
  }
  const putDown = (name: string, seat = 0) => { play('Bench Plan', seat); if (g.q(who(seat))?.cards) pick([name], seat) }
  const evolve = (name: string, onto: string, seat = 0) => {
    const v = who(seat), h = v.hand().find(c => c.front.name === name); assert.ok(h, `${name} in hand`)
    v.do({ do: 'evolve', id: h.id, on: card(onto, seat)!.id })
  }
  const pass = (seat = 0) => who(seat).do({ do: 'turnto', by: 1 })
  const log = (seat = 0) => who(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`.trim()).join('\n')
  const view = (seat = 0) => who(seat).view.table
  const toActive = (name: string, seat = 0) => {
    const down = card(name, seat), act = data.table.find(c => c.holder === seat && !c.on && c.up && slot(c) === 'active')
    assert.ok(down && act, `${name} and an Active Pokemon`)
    who(seat).do({ do: 'place', moves: [{ id: down.id, x: act.x, z: act.z }] })
    who(seat).do({ do: 'pile', ids: [act.id], zone: rules.discard!, at: 'top' })
    return down
  }
  const retreat = (seat = 0) => {
    who(seat).do({ do: 'retreat' })
    const q = g.q(who(seat)); if (q?.choices.some(c => c.port === 'yes')) who(seat).do({ do: 'answer', step: q.step, port: 'yes' })
    const next = g.q(who(seat)); if (next?.cards) { const c = next.cards.find(c => c.ok)!; who(seat).do({ do: 'answer', step: next.step, port: 'pick', ids: [c.id] }) }
  }
  return { ...g, game, rules, data, who, add, hand, discard, card, slot, play, putDown, pick, answer, attack, flip, attach, evolve, pass, log, view, toActive, retreat }
}

test('the invented wording is read whole and can be played', () => {
  const lines = readPokemon({ name: 'Bench Plan', text: TEXT })
  assert.ok(lines.every(l => l.kind !== 'manual'), `manual: ${JSON.stringify(lines)}`)
  assert.ok(playable(lines), 'the card cannot be played')
})

test('playing it puts a chosen card face down on the Bench, hidden from the opponent', t => {
  const g = start(t, { hand: ['Bench Plan', 'Small', 'Zed'] })
  g.play('Bench Plan')
  assert.ok(g.q(g.a)?.cards, 'Ann chooses a card from her hand')
  assert.ok(!g.q(g.b), 'Bob is not asked')
  g.pick(['Small'])
  assert.ok(!g.q(g.a) && !g.q(g.b), 'nothing more is asked')
  const down = g.card('Small', 0); assert.ok(down, 'the chosen card is in play'); assert.equal(down.up, false, 'it lies face down')
  assert.match(JSON.stringify(g.data.marks), /"face down"/)
  assert.match(JSON.stringify(g.data.marks), /counts as basic/)
  assert.ok(g.discard(0).includes('Bench Plan'), 'the Trainer itself is discarded')
  const seen = g.view(1).find(v => v.id === down.id); assert.ok(seen); assert.equal(seen.up, false); assert.equal(seen.front, null, 'the opponent is not told its front')
  assert.doesNotMatch(g.log(1), /\bSmall\b/, 'the opponent is not told its name')
  assert.equal(g.view(0).find(v => v.id === down.id)?.front, null, 'and not the owner either while it lies face down')
})

test('it cannot be played when the Bench is full', t => {
  const g = start(t, { anns: ['Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'], hand: ['Bench Plan', 'Small'] })
  const id = g.a.hand().find(c => c.front.name === 'Bench Plan')!.id
  assert.ok(!(id in g.room.game.playable(0)), 'the card is not offered for play')
  g.play('Bench Plan')
  assert.ok(!g.q(g.a), 'no card can be chosen')
  assert.equal(g.card('Small', 0), undefined, 'nothing is put onto the Bench')
})

test('flipping a Basic card turns it face up with its properties and keeps what is attached', t => {
  const g = start(t, { hand: ['Bench Plan', 'Small', 'Zed', 'Fire Energy'] })
  g.putDown('Small')
  const down = g.card('Small', 0)!
  g.attach('Fire Energy', 'Small')
  assert.equal(g.card('Fire Energy', 0)?.on, down.id)
  g.flip('Small')
  assert.equal(down.up, true, 'the card is face up')
  assert.equal(g.view(1).find(v => v.id === down.id)?.front?.name, 'Small', 'both players see its front now')
  assert.deepEqual(g.discard(0), ['Bench Plan'], 'only the Trainer is in the discard pile')
  assert.equal(g.card('Fire Energy', 0)?.on, down.id, 'the attached card stays')
})

test('flipping a card that is not Basic discards it and all cards attached to it', t => {
  const g = start(t, { hand: ['Bench Plan', 'Deep', 'Zed', 'Fire Energy'] })
  g.putDown('Deep')
  const down = g.card('Deep', 0)!
  g.attach('Fire Energy', 'Deep')
  g.flip('Deep')
  assert.equal(g.card('Deep', 0), undefined, 'the card is gone from play')
  assert.equal(g.card('Fire Energy', 0), undefined, 'so is what was attached to it')
  assert.ok(g.discard(0).includes('Deep') && g.discard(0).includes('Fire Energy') && g.discard(0).includes('Bench Plan'))
  assert.match(g.log(0), /not a Basic Pokemon/)
})

test('being damaged by an attack flips the card first, then lets a Basic take the damage', t => {
  const g = start(t, { anns: ['Plain'], bobs: ['Sweep'], on: { b: ['Fire Energy'] }, hand: ['Bench Plan', 'Small', 'Zed'] })
  g.putDown('Small')
  const down = g.card('Small', 0)!
  g.pass(0)
  g.attack('Spread', 1)
  assert.equal(down.up, true, 'the card turned face up')
  assert.equal(down.counters.white, 2, 'it then took the damage')
})

test('being affected by an attack discards a face-down card that is not Basic', t => {
  const g = start(t, { anns: ['Plain'], bobs: ['Sweep'], on: { b: ['Fire Energy'] }, hand: ['Bench Plan', 'Deep', 'Zed', 'Fire Energy'] })
  g.putDown('Deep')
  g.attach('Fire Energy', 'Deep')
  g.pass(0)
  g.attack('Spread', 1)
  assert.match(g.log(0), /turns Deep face up/, 'it flipped first')
  assert.equal(g.card('Deep', 0), undefined, 'it was discarded')
  assert.equal(g.card('Fire Energy', 0), undefined, 'with what was attached to it')
})

test('damage to a Bench card flips it and a non-Basic is discarded before damage', t => {
  const g = start(t, { anns: ['Plain'], bobs: ['Sweep'], on: { b: ['Fire Energy'] }, hand: ['Bench Plan', 'Deep', 'Zed'] })
  g.putDown('Deep')
  g.pass(0)
  g.attack('Spread', 1)
  assert.equal(g.card('Deep', 0), undefined)
  assert.ok(g.discard(0).includes('Deep'))
})

test('evolving a face-down Basic flips it and then evolves it', t => {
  const g = start(t, { hand: ['Bench Plan', 'Small', 'Zed', 'Rise'] })
  g.putDown('Small')
  const down = g.card('Small', 0)!
  down.since = 2
  g.evolve('Rise', 'Small')
  assert.equal(down.up, true, 'it turned face up')
  assert.equal(down.on, g.card('Rise', 0)!.id, 'the evolution came on top')
})

test('evolving a face-down card that is not Basic discards it and stops the evolution', t => {
  const g = start(t, { hand: ['Bench Plan', 'Deep', 'Zed', 'Huge'] })
  g.putDown('Deep')
  g.card('Deep', 0)!.since = 2
  g.evolve('Huge', 'Deep')
  assert.equal(g.card('Deep', 0), undefined, 'discarded')
  assert.ok(g.discard(0).includes('Deep'))
  assert.ok(g.hand(0).includes('Huge'), 'the evolution stays in the hand')
})

test('a face-down Basic that uses its Poke-Power flips first', t => {
  const g = start(t, { hand: ['Bench Plan', 'Powered', 'Zed'], deck: ['Next'] })
  g.putDown('Powered')
  const down = g.card('Powered', 0)!
  g.flip('Powered')
  assert.equal(down.up, true)
  assert.ok(!g.hand(0).includes('Next'), 'the power has not been used just by flipping')
  g.flip('Powered')
  assert.ok(g.hand(0).includes('Next'), 'the ability can be used once it is face up')
})

test('a face-down Active Pokemon flips when it attacks', t => {
  const g = start(t, { hand: ['Bench Plan', 'Small', 'Zed', 'Fire Energy'] })
  g.putDown('Small')
  g.attach('Fire Energy', 'Small')
  const down = g.toActive('Small')
  g.attack('Tap')
  assert.equal(down.up, true, 'it turned face up to attack')
  assert.equal(g.card('Zed', 1)?.counters.white, 1, 'its attack did its damage')
})

test('a face-down Active Pokemon flips when it retreats', t => {
  const g = start(t, { anns: ['Plain', 'Zed'], hand: ['Bench Plan', 'Small', 'Zed'] })
  g.putDown('Small')
  const down = g.toActive('Small')
  g.retreat()
  assert.equal(down.up, true, 'it turned face up to retreat')
  assert.equal(g.slot(down), 'bench', 'it went to the Bench')
})

test('a Trainer that must choose an opposing Pokemon turns a face-down one face up first', t => {
  const g = start(t, { anns: ['Plain', 'Small'], bobs: ['Zed'], bHand: ['Bench Plan', 'Small', 'Zed'], hand: ['Swap'] })
  // Bob puts a card face down on his Bench during his own turn, then Ann plays the switch Trainer.
  g.pass(0)
  g.putDown('Small', 1)
  const down = g.card('Small', 1)!
  assert.equal(down.up, false)
  g.pass(1)
  g.play('Swap')
  assert.equal(down.up, true, 'the face-down card turned face up when the Trainer needed to choose it')
  assert.equal(g.slot(g.card('Small', 1)!), 'active', 'and it became the new Active Pokemon')
})

test('a face-down card counts as a Basic Pokemon while it lies face down', t => {
  const g = start(t, { anns: ['Plain'], bobs: ['Look'], on: { b: ['Fire Energy'] }, hand: ['Bench Plan', 'Small', 'Zed'] })
  g.putDown('Small')
  const down = g.card('Small', 0)!
  assert.equal(down.up, false)
  assert.equal(g.slot(down), 'bench', 'it lies on its owner\'s Bench')
  g.pass(0)
  g.attack('Gaze', 1)
  assert.equal(down.up, true, 'the attack that chooses a Basic Pokemon found it and turned it face up')
  assert.equal(down.counters.white, 3, 'and did its damage')
})

test('the opponent cannot turn the card face up', t => {
  const g = start(t, { hand: ['Bench Plan', 'Small', 'Zed'] })
  g.putDown('Small')
  const down = g.card('Small', 0)!
  g.b.do({ do: 'ability', id: down.id })
  assert.equal(down.up, false, 'Bob cannot flip Ann\'s card')
})

test('the face-down card offers a flip action only to its owner in their turn', t => {
  const g = start(t, { hand: ['Bench Plan', 'Small', 'Zed'] })
  g.putDown('Small')
  const down = g.card('Small', 0)!
  assert.ok(g.room.game.availability(0).options[down.id]?.activate?.some(o => o.label === 'Flip over'), 'Ann may flip it')
  assert.equal(g.room.game.availability(1).options[down.id], undefined, 'Bob has no such action')
})

