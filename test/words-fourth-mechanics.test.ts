import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const energy = { Stage: 'Energy' }
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Weakling: mon('[C] Poke: 10 damage.'), Hard: mon('[C] Bash: 70 damage.'), Brute: mon('[C] Smash: 200 damage.'), Slam: mon('[C] Slam: 60 damage.'),
  Rager: mon('[C] Rage: 50 damage. Rager does 30 damage to itself.'),
  Soother: mon("Pokemon Power: Calm. As long as Soother is your Active Pokemon, whenever an attack (even your own) does damage to any Pokemon (after applying Weakness and Resistance), that attack only does half the damage to that Pokemon (rounded up to the nearest 10). (Any other effects of attacks still happen.) This power stops working while Soother is Asleep, Confused, or Paralyzed. | [C] Sting: 50 damage. Soother does 30 damage to itself."),
  Shell: mon('Poke-Body: Shell. Prevent all damage done to Shell by attacks from your Pokemon.'),
  Quake: mon("[C] Quake: 10 damage. This attack does 20 damage to each Benched Pokemon (both yours and your opponent's). (Don't apply Weakness and Resistance for Benched Pokemon.)"),
  Moth: mon("Poke-Body: Dust. Prevent all effects of attacks, including damage, done to Moth by your opponent's Pokemon that is affected by 2 or more Special Conditions."),
  Mime: mon('Poke-Body: Wall. If Mime would be Knocked Out by damage from an attack that does 70 or more damage (after applying Weakness and Resistance), Mime is not Knocked Out and its remaining HP becomes 10 instead.'),
  Timer: mon("Pokemon Power: Travel. If an opponent's attack would Knock Out Timer, flip a coin. If heads, Timer isn't Knocked Out and you shuffle it and all cards attached to it into your deck. This power doesn't work if Timer is already Asleep, Confused, or Paralyzed."),
  Twin: mon("Poke-Body: Aura. If you have Friend or Friend ex in play, the attack cost of Twin's Extra Bite is now [W]. | [R][R][R] Extra Bite: 60 damage."), Friend: mon(),
  Star: mon('Poke-Body: Light. As long as your opponent has any Pokemon-ex or Stage 2 Evolved Pokemon in play, Star pays [C] less Energy to use Beam or Big Bolt. | [R][C] Beam: 20 damage. | [R][C][C] Big Bolt: 30 damage. | [R][C] Other: 40 damage.'),
  Tall: mon(undefined, { Stage: 'Stage 2 - Plain' }),
  Angry: mon("Poke-Body: Rage. If you have more Prize cards left than your opponent, ignore all [C] Energy necessary to use Angry's Loop and Sky-high Cut attacks. | [R][C][C] Loop: 20 damage. | [R][C] Sky-high Cut: 30 damage."),
  Binder: mon("Poke-Body: Bind. Your opponent can't play any Basic Pokemon or Evolution cards from his or her hand to evolve an Asleep Pokemon and can't attach any Energy cards from his or her hand to an Asleep Pokemon."),
  Plainer: mon(undefined, { Stage: 'Stage 1 - Plain' }),
  Hurt: mon('Ability: HURT. Once during your turn (before your attack), if this Pokemon is your Active Pokemon, and if there are 6 or more damage counters on your Benched Pokemon, you may use this Ability. If you do, you win this game.'),
  Absent: mon('Ability: GONE. Once during your turn (before your attack), if this Pokemon is your Active Pokemon, and if your opponent has 2 or more Supporter cards in the Lost Zone, you may use this Ability. If you do, you win this game.'),
  Helper: { Stage: 'Trainer - Supporter', Text: 'Draw 2 cards.' }, 'Fire Energy': energy, 'Water Energy': energy,
}
const FIRE = { a: ['Fire Energy'], b: ['Fire Energy'] }
/** Ann attacks Bob; `coins` is how the next coins fall. */
const start = (t: TestContext, anns: string[], bobs: string[], on = FIRE as { a?: string[]; b?: string[] }, coins: boolean[] = [true], hand: string[] = []) => {
  const g = duel(t, CARDS, anns, bobs, on, hand); let n = 0; g.room.game.coin = () => coins[Math.min(n++, coins.length - 1)]
  return g
}
type G = ReturnType<typeof duel>
const deck = (g: G, seat: number) => g.data.seats[seat].piles.Deck?.length ?? 0
/** The attacks that Ann can pay for. With only one it is used at once. */
const offered = (g: G) => { g.a.do({ do: 'attack' }); return g.q()?.choices.filter(c => c.port === 'attack').map(c => c.label.replace(/ \[.*/, '')) ?? [] }
const add = (g: G, seat: number, zone: string, names: string[]) => g.room.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')

test('half of the damage is rounded up, for either side and for what an attack does to itself', t => {
  const g = start(t, ['Plain'], ['Soother']); g.hit(); assert.equal(g.harm('Soother'), 30, 'half of 50')
  const own = start(t, ['Soother'], ['Plain']); own.hit(); assert.equal(own.harm('Plain'), 30); assert.equal(own.harm('Soother', 0), 20, 'half of 30')
  const bench = start(t, ['Plain'], ['Weakling', 'Soother']); bench.hit(); assert.equal(bench.harm('Weakling'), 50, 'not from the Bench')
  const ill = start(t, ['Plain'], ['Soother']); ill.card('Soother', 1)!.turn = 3; ill.hit(); assert.equal(ill.harm('Soother'), 50, 'not while Asleep')
  const self = start(t, ['Rager'], ['Plain']); self.hit(); assert.equal(self.harm('Rager', 0), 30, 'nothing halves it here')
})

test('damage from Pokemon of its own player is prevented, and from others it is not', t => {
  const g = start(t, ['Quake', 'Shell', 'Plain'], ['Shell', 'Plain']); g.hit()
  assert.equal(g.harm('Shell', 0), 0); assert.equal(g.harm('Plain', 0), 20); assert.equal(g.harm('Shell'), 10)
})

test('attacks of a Pokemon with two Special Conditions do nothing, with one they do', t => {
  for (const [blue, dealt] of [[0, 50], [1, 0]]) {
    const g = start(t, ['Plain'], ['Moth']), c = g.card('Plain')!; c.counters.red = 1; if (blue) c.counters.blue = 1
    g.hit(); assert.equal(g.harm('Moth'), dealt)
  }
})

test('only a strong attack leaves it with 10 HP', t => {
  const g = start(t, ['Brute'], ['Mime', 'Plain']); g.hit(); assert.equal(g.harm('Mime'), 90)
  const weak = start(t, ['Slam'], ['Mime', 'Plain']); weak.card('Mime', 1)!.counters.white = 5; weak.hit()
  assert.ok(!weak.card('Mime', 1) || weak.harm('Mime') >= 100, '60 damage is not enough to be saved')
  const just = start(t, ['Hard'], ['Mime', 'Plain']); just.card('Mime', 1)!.counters.white = 5; just.hit(); assert.equal(just.harm('Mime'), 90)
})

test('heads shuffles it into the deck with what is attached, instead of being Knocked Out', t => {
  const g = start(t, ['Brute'], ['Timer', 'Plain', 'Weakling']), before = deck(g, 1); g.hit()
  assert.equal(g.card('Timer', 1), undefined); assert.equal(deck(g, 1), before + 2); assert.ok(!g.data.seats[1].piles.Discard?.length)
  assert.ok(g.q(g.b)?.cards, 'Bob chooses the next Active Pokemon')
  for (const [coin, turn] of [[false, 0], [true, 3]] as const) {
    const h = start(t, ['Brute'], ['Timer', 'Plain', 'Weakling'], FIRE, [coin]); h.card('Timer', 1)!.turn = turn; const had = deck(h, 1); h.hit()
    assert.equal(deck(h, 1), had, 'tails, or Asleep, saves nothing')
  }
})

test('a friend in play changes what one attack costs, and the printed cost does not count then', t => {
  const pays = (friend: boolean, energies: string[]) => { const g = start(t, friend ? ['Twin', 'Friend'] : ['Twin'], ['Plain'], { a: energies }); return offered(g).join() }
  assert.equal(pays(true, ['Water Energy']), 'Extra Bite'); assert.equal(pays(false, ['Water Energy']), '')
  assert.equal(pays(true, ['Fire Energy', 'Fire Energy', 'Fire Energy']), ''); assert.equal(pays(false, ['Fire Energy', 'Fire Energy', 'Fire Energy']), 'Extra Bite')
})

test('two named attacks cost one Colorless less against a Stage 2 Pokemon, and no other does', t => {
  assert.deepEqual(offered(start(t, ['Star'], ['Tall'], { a: ['Fire Energy', 'Water Energy'] })), ['Beam', 'Big Bolt', 'Other'])
  assert.deepEqual(offered(start(t, ['Star'], ['Tall'], { a: ['Fire Energy'] })), ['Beam'])
  assert.deepEqual(offered(start(t, ['Star'], ['Plain'], { a: ['Fire Energy'] })), [])
})

test('behind on Prize cards two named attacks need no Colorless Energy', t => {
  const g = start(t, ['Angry'], ['Plain'], { a: ['Fire Energy'] }); add(g, 0, 'Prizes', ['Plain', 'Plain']); add(g, 1, 'Prizes', ['Plain'])
  assert.deepEqual(offered(g), ['Loop', 'Sky-high Cut'])
  const h = start(t, ['Angry'], ['Plain'], { a: ['Fire Energy'] }); add(h, 0, 'Prizes', ['Plain']); add(h, 1, 'Prizes', ['Plain']); assert.deepEqual(offered(h), [])
})

test('an Asleep Pokemon of the opponent gets no Energy and does not evolve', t => {
  for (const asleep of [true, false]) {
    const g = start(t, ['Plain', 'Weakling'], ['Binder'], {}, [true], ['Fire Energy', 'Plainer']), c = g.card('Plain')!; delete (c as { since?: number }).since; if (asleep) c.turn = 3
    const id = (n: string) => g.a.hand().find(q => q.front.name === n)!.id
    g.a.do({ do: 'attach', ids: [id('Fire Energy')], to: c.id }); assert.equal(g.data.table.some(q => q.on === c.id), !asleep)
    g.a.do({ do: 'evolve', id: id('Plainer'), on: c.id }); assert.equal(!!g.card('Plainer'), !asleep)
    if (asleep) { g.a.do({ do: 'attach', ids: [id('Fire Energy')], to: g.card('Weakling').id }); assert.ok(g.data.table.some(q => q.on === g.card('Weakling').id), 'others still do') }
  }
})

test('an Ability wins the game only when its condition is met and its player agrees', t => {
  const use = (g: G, n: string, yes = true) => { g.lines(g.b); g.a.do({ do: 'ability', id: g.card(n).id }); const q = g.q(), c = q?.choices.find(c => yes ? c.port !== 'no' : c.port === 'no'); if (c) { g.a.do({ do: 'answer', step: q!.step, port: c.port, value: c.value }); const more = g.q(); if (more) g.a.do({ do: 'answer', step: more.step, port: 'yes' }) } return /wins the game/.test(g.lines(g.b).join()) }
  const hurt = (n: number) => { const g = start(t, ['Hurt', 'Plain', 'Weakling'], ['Plain']); g.card('Plain').counters.white = n; g.card('Weakling').counters.white = 3; return g }
  assert.ok(use(hurt(3), 'Hurt')); assert.ok(!use(hurt(2), 'Hurt')); assert.ok(!use(hurt(3), 'Hurt', false))
  const gone = (mine: number, theirs: number) => {
    const g = start(t, ['Absent'], ['Plain']), { zones } = g.room.game.rules
    if (!zones.some(z => z.label === 'Lost Zone')) zones.push({ ...zones.find(z => z.key === g.room.game.rules.discard)!, key: 'Lost Zone', label: 'Lost Zone' })
    for (const seat of [0, 1]) g.data.seats[seat].piles['Lost Zone'] = []
    if (mine) add(g, 0, 'Lost Zone', Array(mine).fill('Helper')); if (theirs) add(g, 1, 'Lost Zone', Array(theirs).fill('Helper')); return g
  }
  assert.ok(use(gone(0, 2), 'Absent')); assert.ok(!use(gone(2, 1), 'Absent'))
})

Object.assign(CARDS, {
  Focus: mon("[C] Focus: During your next turn, Focus's Double Hit attack's damage (base damage and damage to itself) is doubled. | [C] Double Hit: 20 damage. Focus does 10 damage to itself."),
  Aim: mon("[C] Aim: During your next turn, Aim's Swift Cut attack's damage is doubled. | [C] Swift Cut: 20+ damage. Flip a coin. If heads, this attack does 20 damage plus 10 more damage. | [C] Other: 10 damage."),
  Fang: mon('[C] Fang: 30 damage. If, before Fang does damage, the Defending Pokemon has no damage counters on it and is then damaged by this attack (after applying Weakness and Resistance), the Defending Pokemon is now Paralyzed.'),
  Hider: mon("Poke-Body: Hide. If any basic Energy card attached to Hider is the same type as the Attacking Pokemon's type, any damage done by attacks from that Pokemon to Hider is reduced by 40 (after applying Weakness and Resistance)."),
  Sturdy: mon(undefined, { Resistance: 'Fire -30' }), Smooth: { Stage: 'Trainer - Stadium', Text: "Each Pokemon's Resistance is reduced by 20. (If a Pokemon's Resistance is -30, it becomes -10.)" },
  Limit: { Stage: 'Trainer - Stadium', Text: "At the end of each player's turn, if that player has 8 or more cards in his or her hand, that player discards a number of cards until that player has 7 cards left in his or her hand." },
  Tagger: mon('[C] Tag: Choose [G] [R] [W] [L] [P] [F] [D] [M] or [C] type. Put 1 damage counter on each Pokemon your opponent has in play of the type you chose.'),
  Wet: mon(undefined, { Type: 'Water' }),
  Core: mon("[C] Core: Choose an Energy type other than [C]. This attack does 20 damage to each of your opponent's Pokemon with any Energy cards of that type attached to it. Don't apply Weakness and Resistance."),
  Rainbow: mon("[C] Wave: Choose 1 basic Energy card attached to Rainbow. This attack does 20 damage to each of your opponent's Pokemon that is the same type as the basic Energy card that you chose. (Don't apply Weakness and Resistance for Benched Pokemon.)"),
})
/** Uses the attack with this name, answers what it asks and waits for nothing else. */
const strike = (g: G, name: string, ...choices: string[]) => {
  g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  for (const want of [name, ...choices]) { const q = g.q(), c = q?.choices.find(c => c.label.startsWith(want)); if (c) g.a.do({ do: 'answer', step: q!.step, port: c.port, value: c.value }); else if (want !== name) assert.fail(`${want} can be chosen, not only ${q?.choices.map(c => c.label)}`) }
}
/** After an attack it is Bob's turn, who does nothing. */
const round = (g: G) => { assert.equal(g.data.turn.seat, 1); g.b.do({ do: 'turnto', by: 1 }) }

test('all damage of a named attack is doubled in the next turn, and not in the one after that', t => {
  const g = start(t, ['Focus'], ['Plain']); strike(g, 'Focus'); round(g); strike(g, 'Double Hit')
  assert.equal(g.harm('Plain'), 40); assert.equal(g.harm('Focus', 0), 20)
  round(g); strike(g, 'Double Hit'); assert.equal(g.harm('Plain'), 60); assert.equal(g.harm('Focus', 0), 30)
  const heads = start(t, ['Aim'], ['Plain']); strike(heads, 'Aim'); round(heads); strike(heads, 'Swift Cut'); assert.equal(heads.harm('Plain'), 60, 'with what a coin adds')
  const other = start(t, ['Aim'], ['Plain']); strike(other, 'Aim'); round(other); strike(other, 'Other'); assert.equal(other.harm('Plain'), 10)
})

test('only one without damage before the attack is Paralyzed by it', t => {
  const g = start(t, ['Fang'], ['Plain']); g.hit(); assert.equal(g.card('Plain', 1)!.turn, 1)
  const h = start(t, ['Fang'], ['Plain']); h.card('Plain', 1)!.counters.white = 1; h.hit(); assert.equal(h.harm('Plain'), 40); assert.equal(h.card('Plain', 1)!.turn, 0)
})

test('less damage only from the type of a basic Energy attached to it', t => {
  for (const [energy, dealt] of [['Fire Energy', 10], ['Water Energy', 50]] as const) { const g = start(t, ['Plain'], ['Hider'], { a: ['Fire Energy'], b: [energy] }); g.hit(); assert.equal(g.harm('Hider'), dealt) }
})

test('a Stadium makes Resistance smaller', t => {
  const g = start(t, ['Plain'], ['Sturdy'], FIRE, [true], ['Smooth']); g.lay('Smooth'); g.hit(); assert.equal(g.harm('Sturdy'), 40)
  const h = start(t, ['Plain'], ['Sturdy']); h.hit(); assert.equal(h.harm('Sturdy'), 20)
})

test('each player discards down to seven at the end of their own turn', t => {
  const g = start(t, ['Plain'], ['Plain'], {}, [true], ['Limit', ...Array(9).fill('Weakling')]); g.lay('Limit'); assert.equal(g.a.hand().length, 9)
  add(g, 1, HAND, Array(10).fill('Weakling')); const theirs = g.b.hand().length
  g.a.do({ do: 'turnto', by: 1 }); const q = g.q(); assert.ok(q?.cards, 'Ann chooses'); assert.ok(!g.q(g.b)); assert.equal(q!.least, 2)
  g.a.do({ do: 'answer', step: q!.step, port: 'pick', ids: q!.cards!.slice(0, 2).map(c => c.id) }); assert.equal(g.a.hand().length, 7); assert.ok(g.b.hand().length >= theirs, 'not in the turn of Ann')
  assert.equal(g.data.turn.seat, 1)
  g.b.do({ do: 'turnto', by: 1 }); const r = g.q(g.b); assert.ok(r?.cards, 'Bob chooses in his turn'); assert.ok(!g.q())
  g.b.do({ do: 'answer', step: r!.step, port: 'pick', ids: r!.cards!.slice(0, r!.least).map(c => c.id) }); assert.equal(g.b.hand().length, 7)
})

test('a type is chosen for all Pokemon of it, or for those with such Energy', t => {
  const g = start(t, ['Tagger'], ['Plain', 'Wet', 'Weakling']); strike(g, 'Tag', 'Fire'); assert.deepEqual(['Plain', 'Wet', 'Weakling'].map(n => g.harm(n)), [10, 0, 10])
  const h = start(t, ['Core'], ['Plain', 'Wet'], { a: ['Fire Energy'], b: ['Water Energy'] }); strike(h, 'Core', 'Water'); assert.deepEqual([h.harm('Plain'), h.harm('Wet')], [20, 0])
})

test('only types of basic Energy attached to the attacker can be chosen', t => {
  const g = start(t, ['Rainbow'], ['Plain', 'Wet'], { a: ['Fire Energy', 'Water Energy'] }); g.a.do({ do: 'allow' }); g.a.do({ do: 'attack' })
  if (g.q()?.choices[0].port === 'attack') g.answer(g.a)
  assert.deepEqual(g.q()!.choices.map(c => c.label), ['Fire', 'Water']); g.answer(g.a, 1); assert.deepEqual([g.harm('Plain'), g.harm('Wet')], [0, 20])
})

test('basic Energy of the type of the Defending Pokemon makes the attack stronger', t => {
  const CARD = "[C] Hue: 50+ damage. If this Pokemon has any basic Energy attached to it that is the same type as the Defending Pokemon, this attack does 40 more damage."
  CARDS.Hue = mon(CARD, { HP: '200' }); CARDS.Rock = mon(undefined, { Type: 'Fighting', HP: '200' }); CARDS.Ember = mon(undefined, { HP: '200' })
  for (const [name, dealt] of [['Ember', 90], ['Rock', 50]] as const) { const g = start(t, ['Hue'], [name, 'Plain']); g.hit(); assert.equal(g.harm(name), dealt) }
})

test('healing by the own type reaches both sides, and leaves other types out', t => {
  CARDS.Kind = mon("[C] Heal: Remove 2 damage counters from Kind and each Pokemon that's the same type (color) as Kind."); CARDS.Rock = mon(undefined, { Type: 'Fighting' })
  const g = start(t, ['Kind', 'Weakling', 'Rock'], ['Plain']), hurt = [g.card('Kind')!, g.card('Weakling')!, g.card('Rock')!, g.card('Plain', 1)!]
  for (const c of hurt) c.counters.white = 3
  g.hit(); assert.deepEqual([g.harm('Kind', 0), g.harm('Weakling', 0), g.harm('Rock', 0), g.harm('Plain')], [10, 10, 30, 10])
})

test('each player may win by a Stadium when their opponent has enough Pokemon in the Lost Zone', t => {
  CARDS.Void = { Stage: 'Trainer - Stadium', Text: "Once during each player's turn, if that player's opponent has 6 or more Pokemon in the Lost Zone, the player may choose to win the game." }
  const won = (turn: number, lost: [number, number], agree = true, card = 'Plain') => {
    const g = start(t, ['Plain'], ['Plain'], {}, [], ['Void']), { zones } = g.room.game.rules, me = turn ? g.b : g.a
    if (!zones.some(z => z.label === 'Lost Zone')) zones.push({ ...zones.find(z => z.key === g.room.game.rules.discard)!, key: 'Lost Zone', label: 'Lost Zone' })
    for (const seat of [0, 1]) g.data.seats[seat].piles['Lost Zone'] = []
    for (const seat of [0, 1]) if (lost[seat]) add(g, seat, 'Lost Zone', Array(lost[seat]).fill(card))
    g.lay('Void'); if (turn) g.a.do({ do: 'turnto', by: 1 }); g.lines(g.a); const id = Object.values(g.data.shared).flat().find(c => g.data.prints[c.print].name === 'Void')!.id
    me.do({ do: 'ability', id })
    for (let i = 0; i < 3 && g.q(me); i++) { const q = g.q(me)!, c = q.choices.find(c => c.port === (agree ? 'yes' : 'no')) ?? q.choices[0]; me.do({ do: 'answer', step: q.step, port: c.port, value: c.value }) }
    return g.lines(g.a).find(l => /wins the game/.test(String(l)))
  }
  assert.match(String(won(0, [0, 6])), /Ann/); assert.match(String(won(1, [6, 0])), /Bob/)
  assert.equal(won(0, [6, 5]), undefined, 'the own cards do not count'); assert.equal(won(0, [0, 6], false), undefined, 'only if they want'); assert.equal(won(0, [0, 6], true, 'Helper'), undefined, 'only Pokemon count')
})

test('damage counters until so many HP remain are worked out for each Benched Pokemon', t => {
  CARDS.Jail = mon("[C] Jail: Put damage counters on each of your opponent's Benched Pokemon until its remaining HP is 30.")
  const g = start(t, ['Jail'], ['Plain', 'Plainer', 'Weakling']); g.card('Weakling', 1)!.counters.white = 4; g.hit()
  assert.deepEqual([g.harm('Plain'), g.harm('Plainer'), g.harm('Weakling')], [0, 70, 70])
})
