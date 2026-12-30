import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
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
