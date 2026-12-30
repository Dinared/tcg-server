import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const body = (text: string, label = 'Ability', more: Record<string, string> = {}) => mon(`${label}: Trait. ${text} | [C] Tap: 10 damage.`, more)
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(),
  'Fire Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Psychic Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },

  AuraOne: body('As long as this Pokemon is your Active Pokemon, put 2 damage counters on each Pokemon that remains Asleep between turns.', 'Poke-Body'),
  RestOne: body('If this Pokemon remains Asleep between turns, remove 2 damage counters from this Pokemon (remove 1 if there is only 1).', 'Poke-Body'),
  AchyOne: body('If this Pokemon remains affected by any Special Conditions between turns, remove 2 damage counters from this Pokemon.', 'Poke-Body', { Type: 'Water' }),
  GoodSleepOne: body('If this Pokemon remains Asleep during Pokemon Checkup, heal all damage from this Pokemon.'),
  MirrorOne: body("If this Pokemon is Burned or Poisoned by an opponent's attack (even if this Pokemon is Knocked Out), the Attacking Pokemon is now affected by the same Special Conditions (1 if there is only 1).", 'Poke-Body'),
  FragileOne: body("If this Pokemon is Burned or Poisoned by an opponent's attack (even if this Pokemon is Knocked Out), the Attacking Pokemon is now affected by the same Special Conditions (1 if there is only 1).", 'Poke-Body', { HP: '40' }),
  CleanOne: body('Once during your turn (before your attack), you may heal 10 damage and remove a Special Condition from your Active Pokemon.'),
  ChillOne: body("Each of your Pokemon that has any [W] Energy attached to it can't be Paralyzed. (If any of those Pokemon are Paralyzed, remove that Special Condition.)"),
  PollenOne: mon('[G] Pollen: Flip a coin. If heads, remove 2 damage counters from this Pokemon (1 if it only has 1). Then, if you have any Benched Pokemon with damage counters on them, choose 1 of them and remove 2 damage counters from it (1 if it only has 1).'),
  ShiftOne: mon('[-] Shift: Move up to 2 damage counters from 1 of your Pokemon to your other Pokemon in any way you like.'),
  PickOne: mon("[-] Pick: Your opponent chooses 1 of their Pokemon. Put 2 damage counters on that Pokemon."),
  PutOne: mon('[-] Put: Put up to 2 damage counters on this Pokemon.'),
  SalveOne: mon('[W] Salve: Remove up to 2 damage counters from 1 of your Pokemon.'),
  BurnOne: mon('[R] Scorch: The Defending Pokemon is now Burned.'),
  ScorchOne: mon('[R] Scorch: 40 damage. The Defending Pokemon is now Burned.'),
  SourOne: mon('[G] Sour: The Defending Pokemon is now Poisoned.'),
  LullOne: mon('[P] Lull: The Defending Pokemon is now Asleep.'),
  ShakeOne: mon('[L] Shake: The Defending Pokemon is now Paralyzed.'),
}

const match = (t: TestContext, anns: string[], bobs: string[], on: { a?: string[]; b?: string[] } = {}, hand: string[] = [], coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, on, hand), { game } = g.room, { rules } = game
  let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name)
  const give = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const q = (v = g.a) => g.q(v)
  const claim = (port: string, label?: string | number, v = g.a) => {
    const x = q(v); assert.ok(x, 'nothing is asked')
    const c = x.choices.find(c => c.port === port && (label === undefined || (typeof label === 'number' ? c.value === label : c.label?.includes(label))))
    assert.ok(c, `no ${port} ${label}: ${x.choices.map(c => `${c.port}:${c.label}:${c.value}`).join(' | ')}`)
    v.do({ do: 'answer', step: x.step, port: c.port, value: c.value })
  }
  const pick = (name: string, v = g.a) => {
    const x = q(v); assert.ok(x?.cards, 'no cards are asked for')
    const c = x.cards.find(c => c.ok && c.front.name === name)
    assert.ok(c, `no ${name}: ${x.cards.map(c => `${c.front.name}${c.ok ? '' : '!'}`).join(',')}`)
    v.do({ do: 'answer', step: x.step, port: 'pick', ids: [c.id] })
  }
  const use = (n: string, v = g.a, seat = 0) => { v.do({ do: 'ability', id: g.card(n, seat).id }); if (q(v)?.choices[0]?.port === 'power') claim('power', undefined, v) }
  const go = (v = g.a) => { v.do({ do: 'allow' }); v.do({ do: 'attack' }); const x = q(v); if (x?.choices[0]?.port === 'attack') v.do({ do: 'answer', step: x.step, port: 'attack', value: x.choices[0].value }) }
  const pass = (v = g.a) => v.do({ do: 'turnto', by: 1 })
  const harm = (n: string, seat = 1) => (g.card(n, seat)?.counters.white ?? 0) * 10
  const hurt = (n: string, k: number, seat = 0) => { g.card(n, seat)!.counters.white = k }
  return { ...g, game, rules, pile, give, q, claim, pick, use, go, pass, harm, hurt, flips: () => flips }
}

test('the counter and condition wordings are read', () => {
  const read = (text: string, hp = '100') => readPokemon({ name: 'Zed', text, hp })[0]
  const steps = (text: string) => { const l = read(`[C] Act: ${text}`); assert.equal(l.kind, 'attack', l.kind === 'manual' ? l.rest : text); return l.kind === 'attack' ? l.steps : [] }
  assert.deepEqual(read(CARDS.RestOne.Text).kind, 'ability')
  assert.deepEqual(read(CARDS.AuraOne.Text).kind, 'ability')
  assert.deepEqual(read(CARDS.MirrorOne.Text).kind, 'ability')
  assert.deepEqual(read(CARDS.AchyOne.Text).kind, 'ability')
  assert.deepEqual(read(CARDS.GoodSleepOne.Text).kind, 'ability')
  assert.deepEqual(read(CARDS.CleanOne.Text).kind, 'ability')
  assert.deepEqual(read(CARDS.ChillOne.Text).kind, 'ability')
  assert.deepEqual(steps('Flip a coin. If heads, remove 2 damage counters from this Pokemon (1 if it only has 1). Then, if you have any Benched Pokemon with damage counters on them, choose 1 of them and remove 2 damage counters from it (1 if it only has 1).'), [
    { do: 'flip', coins: 1 }, { do: 'if', test: { coins: 'heads' }, steps: [
      { do: 'heal', n: 20, on: { who: 'this' } },
      { do: 'heal', n: 20, on: { side: 'you', at: 'bench', pick: 1, damaged: true } },
    ] },
  ])
  assert.deepEqual(read(CARDS.ShiftOne.Text).kind, 'attack')
  assert.deepEqual(read(CARDS.PutOne.Text).kind, 'attack')
})

test('remaining Asleep at the checkup puts counters and heals fewer than asked', t => {
  const g = match(t, ['AuraOne'], ['Plain'], {}, [], [false]); g.card('AuraOne')!.turn = 3; g.card('Plain', 1)!.turn = 3
  g.pass()
  assert.deepEqual([g.harm('AuraOne', 0), g.harm('Plain'), g.card('AuraOne', 0)!.turn], [20, 20, 3], 'both sleeping Pokemon got counters')
  const no = match(t, ['AuraOne'], ['Plain'], {}, [], [false]); no.pass(); assert.deepEqual([no.harm('AuraOne', 0), no.harm('Plain')], [0, 0], 'nothing when awake')
  const off = match(t, ['Plain', 'AuraOne'], ['Plain'], {}, [], [false]); off.card('Plain', 1)!.turn = 3; off.pass(off.b); assert.equal(off.harm('Plain'), 0, 'only while Active')

  const h = match(t, ['RestOne'], ['Plain'], {}, [], [false]); h.card('RestOne')!.turn = 3; h.hurt('RestOne', 2); h.pass(); assert.equal(h.harm('RestOne', 0), 0)
  const one = match(t, ['RestOne'], ['Plain'], {}, [], [false]); one.card('RestOne')!.turn = 3; one.hurt('RestOne', 1); one.pass(); assert.equal(one.harm('RestOne', 0), 0, 'removes the only counter')
  const zero = match(t, ['RestOne'], ['Plain'], {}, [], [false]); zero.card('RestOne')!.turn = 3; zero.pass(); assert.equal(zero.harm('RestOne', 0), 0, 'nothing to remove')
  const awake = match(t, ['RestOne'], ['Plain'], {}, [], [true]); awake.hurt('RestOne', 2); awake.pass(); assert.equal(awake.harm('RestOne', 0), 20, 'not Asleep')

  const a = match(t, ['AchyOne'], ['Plain'], {}, [], [true]); a.card('AchyOne')!.turn = 2; a.hurt('AchyOne', 2); a.pass(); assert.equal(a.harm('AchyOne', 0), 0, 'Confused is a condition')
  const all = match(t, ['GoodSleepOne'], ['Plain'], {}, [], [false]); all.card('GoodSleepOne')!.turn = 3; all.hurt('GoodSleepOne', 5); all.pass(); assert.equal(all.harm('GoodSleepOne', 0), 0, 'heals all damage')
})

test('a condition from an attack is mirrored to the attacker, even if the Pokemon is Knocked Out', t => {
  const g = match(t, ['MirrorOne'], ['BurnOne'], { b: ['Fire Energy'] }, [], [false]); g.pass(); g.go(g.b)
  assert.equal(g.card('MirrorOne')!.counters[rules_red(g)], 1, 'MirrorOne is Burned'); assert.equal(g.card('BurnOne', 1)!.counters[rules_red(g)], 1, 'the attacker is Burned too')
  const p = match(t, ['MirrorOne'], ['SourOne'], { b: ['Grass Energy'] }, [], [false]); p.pass(); p.go(p.b)
  assert.equal(p.card('SourOne', 1)!.counters[rules_blue(p)], 1, 'Poisoned is mirrored too')
  const s = match(t, ['MirrorOne'], ['LullOne'], { b: ['Psychic Energy'] }, [], [false]); s.pass(); s.go(s.b)
  assert.equal(s.card('LullOne', 1)!.turn, 0, 'Asleep is not mirrored')
  const ko = match(t, ['FragileOne', 'Next'], ['ScorchOne'], { b: ['Fire Energy'] }, [], [false]); ko.pass(); ko.go(ko.b)
  for (let i = 0; i < 4 && (ko.q(ko.a) || ko.q(ko.b)); i++) { const v = ko.q(ko.a) ? ko.a : ko.b, x = ko.q(v)!; const c = x.choices.find(c => c.port === 'out') ?? x.choices[0]; v.do({ do: 'answer', step: x.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) }) }
  assert.ok(!ko.card('FragileOne'), 'it was Knocked Out'); assert.equal(ko.card('ScorchOne', 1)!.counters[rules_red(ko)], 1, 'the attacker is still Burned')
})

function rules_red(g: ReturnType<typeof match>) { return g.rules.ours!.texts!.burned as string }
function rules_blue(g: ReturnType<typeof match>) { return g.rules.ours!.texts!.poisoned as string }

test('removing one condition asks which one, and immunity keeps a condition away', t => {
  const g = match(t, ['CleanOne'], ['Plain'], { a: ['Water Energy'] }); g.hurt('CleanOne', 2); g.card('CleanOne')!.counters[rules_red(g)] = 1; g.card('CleanOne')!.counters[rules_blue(g)] = 1
  g.use('CleanOne'); assert.ok(g.q()?.choices.some(c => c.port === 'special')); g.claim('special', 'Burned')
  assert.equal(g.card('CleanOne')!.counters[rules_red(g)], undefined); assert.equal(g.card('CleanOne')!.counters[rules_blue(g)], 1, 'one condition stays'); assert.equal(g.harm('CleanOne', 0), 10)

  const i = match(t, ['ChillOne'], ['ShakeOne'], { a: ['Water Energy'], b: ['Lightning Energy'] }); i.pass(); i.go(i.b); assert.equal(i.card('ChillOne')!.turn, 0, 'Water Pokemon cannot be Paralyzed')
  const j = match(t, ['ChillOne'], ['ShakeOne'], { b: ['Lightning Energy'] }); j.pass(); j.go(j.b); assert.equal(j.card('ChillOne')!.turn, 1, 'without Water Energy it can')
  const k = match(t, ['ChillOne'], ['Plain'], {}, ['Water Energy']); k.card('ChillOne')!.turn = 1; k.a.do({ do: 'attach', ids: [k.a.hand().find(c => c.front.name === 'Water Energy')!.id], to: k.card('ChillOne')!.id }); assert.equal(k.card('ChillOne')!.turn, 0, 'attaching Water Energy removes it')
})

test('opponent chooses the Pokemon to put counters on, and choices may be fewer or none', t => {
  const g = match(t, ['PickOne'], ['Plain', 'Next'], { a: ['Fire Energy'] }); g.go()
  assert.ok(!g.q(g.a), 'the attacker is not asked'); assert.ok(g.q(g.b), 'the opponent is asked')
  const q = g.q(g.b)!; const card = q.cards!.find(c => c.ok && c.front.name === 'Next')!; g.b.do({ do: 'answer', step: q.step, port: 'pick', ids: [card.id] })
  assert.deepEqual([g.harm('Plain'), g.harm('Next')], [0, 20])

  const z = match(t, ['PutOne'], ['Plain']); z.go(); assert.deepEqual(z.q()!.choices.map(c => c.value), [0, 1, 2]); z.claim('n', 0); assert.equal(z.harm('PutOne', 0), 0, 'zero counters chosen')
  const s = match(t, ['SalveOne', 'Next'], ['Plain'], { a: ['Water Energy'] }); s.hurt('Next', 1); s.go(); s.pick('Next'); assert.equal(s.harm('Next', 0), 0, 'one counter is fewer than two')
  const salveZero = match(t, ['SalveOne'], ['Plain'], { a: ['Water Energy'] }); salveZero.go(); assert.ok(!salveZero.q()); assert.equal(salveZero.harm('SalveOne', 0), 0, 'nothing to heal')
})

test('removing counters from damaged Benched Pokemon and moving them in any way you like', t => {
  const g = match(t, ['PollenOne', 'Next', 'Wet'], ['Plain'], { a: ['Grass Energy'] }, [], [true]); g.hurt('PollenOne', 1); g.hurt('Next', 1); g.hurt('Wet', 1); g.go()
  assert.ok(g.q()?.cards, 'the damaged Bench is chosen'); g.pick('Next'); assert.deepEqual([g.harm('PollenOne', 0), g.harm('Next', 0), g.harm('Wet', 0)], [0, 0, 10], 'fewer counters are removed from the chosen Bench')
  const none = match(t, ['PollenOne', 'Next'], ['Plain'], { a: ['Grass Energy'] }, [], [true]); none.hurt('PollenOne', 1); none.go(); assert.ok(!none.q(), 'no damaged Bench means no second choice'); assert.equal(none.harm('PollenOne', 0), 0)

  const m = match(t, ['ShiftOne', 'Next', 'Wet'], ['Plain']); m.hurt('ShiftOne', 3); m.hurt('Next', 2); m.go(); m.pick('ShiftOne'); m.claim('n', 2); m.pick('Wet')
  assert.deepEqual([m.harm('ShiftOne', 0), m.harm('Next', 0), m.harm('Wet', 0)], [10, 20, 20], 'two counters came from the same chosen Pokemon, in any way')
})

test('a card that stops conditions can be read and protects the whole side', () => {
  const reading = readPokemon({ name: 'Zed', text: "Play this card as if it were a 70-HP Basic [C] Pokemon. At any time during your turn, you may discard this card from play. This card can't be affected by any Special Conditions, and it can't retreat.", hp: '' })
  assert.ok(reading.every(l => l.kind !== 'manual'))
})
