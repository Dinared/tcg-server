import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'

const mon = (Text = '[C] Tap: 10 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '100', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const stadium = (Text: string) => ({ Stage: 'Trainer - Stadium', Text })

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Zed: mon(),
  R1: mon(undefined, { 'Retreat Cost': '1' }), R2: mon(undefined, { 'Retreat Cost': '2' }), R3: mon(undefined, { 'Retreat Cost': '3' }),
  Pip: mon(), Bop: mon(), Dodo: mon(undefined, { Stage: 'Stage 1 - Pip' }),
  Ex: mon(undefined, { Stage: 'Basic (ex)' }),
  StageOne: mon(undefined, { Stage: 'Stage 1 - Pip', 'Retreat Cost': '1' }),
  Sprout: mon(undefined, { Type: 'Grass' }), Sprout2: mon(undefined, { Stage: 'Stage 1 - Sprout', Type: 'Grass' }),
  'Fire Energy': { Stage: 'Energy' }, 'Metal Energy': { Stage: 'Energy' }, 'Water Energy': { Stage: 'Energy' }, 'Grass Energy': { Stage: 'Energy' }, 'Lightning Energy': { Stage: 'Energy' },

  WholeSwitch: mon("[M][C] Snatch: 20 damage. Before doing damage, you may choose 1 of your opponent's Benched Pokemon with no damage counters on it and switch the Defending Pokemon with it."),
  Scout: mon('[C] Search and Go: Search your deck for up to 3 Basic Pokemon and put them onto your Bench. Then, shuffle your deck. If you put any Pokemon onto your Bench in this way, you may switch this Pokemon with 1 of your Benched Pokemon.'),
  KinSearch: mon('[C] Kin: Search your deck for Dodo, Pip, or any Basic Pokemon and put as many of them as you like onto your Bench. Shuffle your deck afterward. Treat the new Benched Pokemon as Basic Pokemon.'),
  OwnSearch: mon('[C] Own: Search your deck for as many Pip as you like and put them onto your Bench. Shuffle your deck afterward.'),
  NamedSearch: mon('[C] Named: Search your deck for Pip and put as many of them as you like onto your Bench. Shuffle your deck afterward.'),

  Sink: mon("Poke-Body: Sinkhole. If your opponent's Active Pokemon retreats, put 2 damage counters on that Pokemon. | [-] Tap: 10 damage."),
  Spikes: mon("Ability: Spikes. Whenever your opponent's Active Pokemon retreats, their new Active Pokemon is Poisoned. | [-] Tap: 10 damage."),
  Haze: stadium("Whenever a player tries to retreat a Pokemon during his or her turn, that player flips a coin. If heads, that player retreats that Pokemon (and discard Energy normally). If tails, that Pokemon can't retreat this turn (the player doesn't discard any Energy)."),
  Lev: mon("Poke-Body: Levitate. If Lev has any Energy attached to it Lev's Retreat Cost is 0. | [-] Tap: 10 damage.", { 'Retreat Cost': '2' }),
  Float: mon('Poke-Body: Float. If you have any [M] Energy attached to your Active Pokemon, the Retreat Cost for that Pokemon is 0. | [-] Tap: 10 damage.', { 'Retreat Cost': '2' }),
  Scramble: mon("Poke-Body: Scramble. As long as your opponent has any Pokemon-ex as their Active Pokemon, the Retreat Cost for Scramble is 0. | [-] Tap: 10 damage.", { 'Retreat Cost': '2' }),
  Jelly: mon("Ability: Stickiness. The Retreat Cost of each of your opponent's Pokemon in play is [C] more. | [-] Tap: 10 damage."),
  Sticky: mon("Poke-Body: Sticky. The Retreat Cost for each player's Pokemon (excluding Sticky) is [C] more. | [-] Tap: 10 damage.", { 'Retreat Cost': '1' }),
  Ambition: mon("Ability: Ambition. If your opponent's Active Pokemon is a Basic Pokemon, its Retreat Cost is [C] more. | [-] Tap: 10 damage."),

  Ice: mon("[C] Crush: 60+ damage. Does 10 more damage for each Colorless in the Defending Pokemon's Retreat Cost."),
  Ice2: mon('[C] Crush: 40+ damage. This attack does 40 damage plus 10 more damage for each [C] Energy in the Defending Pokemon\'s Retreat Cost. Damage is calculated using the Defending Pokemon\'s Retreat Cost after applying effects to the Retreat Cost.'),

  Spark: mon('[L] Bolt: 20 damage. Take 1 [L] Energy card attached to Spark and attach it to 1 of your Benched Pokemon. If you have no Benched Pokemon, discard that Energy card.'),
  Cairn: item('Choose a Pokemon on your Bench. Shuffle it and any cards attached to it into your deck.'),
  Home: mon('[F] Home: If you have any Benched Pokemon, shuffle 1 of them and all cards attached to it into your deck.'),
  Morph: mon('[C][C] Morph: Flip a coin. If heads, search your deck for a Pokemon and switch it with this Pokemon. Any attached cards, damage counters, Special Conditions, turns in play, and any other effects remain on the new Pokemon. If you switched a Pokemon in this way, put this card into your deck. Then, shuffle your deck.'),
  Freedom: mon('Ability: Freedom. Once during your turn, you may use this Ability. If this Pokemon is on the Bench, switch it with your Active Pokemon. Or, if this Pokemon is in the Active Spot, switch it with 1 of your Benched Pokemon. | [-] Tap: 10 damage.'),
  Persuade: mon("[F][F] Persuade: 30 damage. Your opponent switches the Defending Pokemon with 1 of his or her Benched Pokemon. The new Defending Pokemon can't retreat during your opponent's next turn."),
  Sweep: mon("[L][L] Sweep: 30 damage. Choose 3 of your opponent's Benched Pokemon and this attack does 10 damage to each of them. (Don't apply Weakness and Resistance for Benched Pokemon.) If your opponent has fewer than 3 Benched Pokemon, do the damage to each of them."),
  LockAttack: mon("[C] Lock: Choose 1 of your opponent's Pokemon. This attack does 80 damage to that Pokemon (Don't apply Weakness and Resistance for Benched Pokemon.) LockAttack can't attack during your next turn."),
  Empty: mon("[C] Alert: Draw a card. Then, switch Empty with 1 of your Benched Pokemon. You can't use this attack if your Bench is empty."),

  Dimmer: mon('Poke-Body: Dimmer. The number of Benched Pokemon your opponent can have is now 4. If your opponent has 5 Benched Pokemon, your opponent must discard 1 of them and all cards attached to it. | [-] Tap: 10 damage.'),
  Wide: stadium('Each player can have 8 Pokemon on their Bench. (When this card leaves play, each player discards Benched Pokemon until they have 5 Pokemon on the Bench. The owner of this card discards first.)'),
  Grow: stadium("Each player's [G] Pokemon can evolve into [G] Pokemon during the turn they play those Pokemon, except during their first turn."),
  Primal: mon("Poke-Body: Primal Aura. As long as Primal is your Active Pokemon, neither player can play Basic Pokemon or Evolution cards from his or her hand to evolve Benched Pokemon. | [-] Tap: 10 damage."),
  Remove: mon("Poke-Power: Tidy. Once during your turn (before your attack), you may remove 1 damage counter from 1 of your Pokemon (excluding Remove). This power can't be used if Remove is affected by a Special Condition. | [-] Tap: 10 damage."),
}

for (const n of ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'B8']) CARDS[n] = mon()
const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`)

const make = (t: TestContext, o: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; bHand?: string[]; deck?: string[]; bDeck?: string[]; discard?: string[]; coins?: boolean[] } = {}) => {
  const g = duel(t, CARDS, o.anns ?? ['Plain'], o.bobs ?? ['Next'], o.on, o.hand ?? []), { game } = g.room, rules = game.rules
  let coin = 0; game.coin = () => o.coins?.[coin++] ?? true
  const add = (names: string[], seat = 0, zone = rules.deck!) => { if (names.length) game.add(seat, names.map(name => { const f = CARDS[name]; assert.ok(f, name); return { plugin: 'pokemon', name, set: '', faces: ['x'], fields: f } }), zone, 'x') }
  add(o.deck ?? []); add(o.bDeck ?? [], 1); add(o.bHand ?? [], 1, HAND); add(o.discard ?? [], 0, rules.discard!)
  const pile = (zone: string, seat = 0) => g.data.seats[seat].piles[zone].map(c => g.data.prints[c.print].name), who = (seat: number) => (seat ? g.b : g.a)
  const raw = (zone: string, seat: number, name: string) => g.data.seats[seat].piles[zone].find(c => g.data.prints[c.print].name === name)
  const hand = (seat = 0) => pile(HAND, seat), deck = (seat = 0) => pile(rules.deck!, seat), gone = (seat = 0) => pile(rules.discard!, seat)
  const tied = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name) : [] }
  const q = (seat = 0) => g.q(who(seat))
  const say = (label: string, seat = 0) => { const question = q(seat); assert.ok(question, `no question for ${label}`); const c = question.choices.find(x => x.label === label || x.label.startsWith(label)); assert.ok(c, `${label} is not among ${question.choices.map(x => x.label)}`); who(seat).do({ do: 'answer', step: question.step, port: c.port, value: c.value }) }
  const pick = (names: string[] = [], seat = 0) => {
    type Card = { ok: boolean; id: string; front: { name: string } }
    const question = q(seat), cards: Card[] = question?.cards ?? []; assert.ok(question && question.cards, `nothing to pick ${names}`); const ids: string[] = []
    for (const n of names) { const c = cards.find(x => x.ok && x.front.name === n && !ids.includes(x.id)); assert.ok(c, `${n} cannot be chosen among ${cards.filter(x => x.ok).map(x => x.front.name)}`); ids.push(c.id) }
    who(seat).do({ do: 'answer', step: question.step, port: 'pick', ids })
  }
  const auto = (seat = 0) => {
    for (let i = 0; i < 20 && q(seat); i++) {
      const question = q(seat)!
      if (question.cards) { const ok = question.cards.filter(c => c.ok); const n = Math.max(question.least ?? 1, 1); who(seat).do({ do: 'answer', step: question.step, port: 'pick', ids: ok.slice(0, Math.min(question.most ?? ok.length, n)).map(c => c.id) }) }
      else { const c = question.choices.find(x => x.port === 'yes') ?? question.choices[0]; who(seat).do({ do: 'answer', step: question.step, port: c.port, value: c.value }) }
    }
  }
  const tryAttack = (seat: number, name: string, free = false) => {
    const v = who(seat); if (free) v.do({ do: 'allow' }); v.do({ do: 'attack' })
    const question = q(seat); if (!question) return false
    const c = question.choices.find(x => x.port === 'attack' && (x.label === name || x.label.startsWith(`${name} `) || x.label.startsWith(name)))
    if (!c) { const none = question.choices.find(x => x.port === 'no'); if (none) v.do({ do: 'answer', step: question.step, port: none.port, value: none.value }); return false }
    v.do({ do: 'answer', step: question.step, port: c.port, value: c.value }); return true
  }
  const attack = (seat: number, name: string) => tryAttack(seat, name, true)
  const retreat = (seat = 0, names: string[] = []) => { who(seat).do({ do: 'retreat' }); if (q(seat)?.cards) { pick(names, seat); auto(seat) } else auto(seat) }
  const attach = (name: string, to: string, seat = 0) => { if (!raw(HAND, seat, name)) add([name], seat, HAND); const c = raw(HAND, seat, name)!, was = game.data.turn.seat; if (seat) game.data.turn.seat = seat; who(seat).do({ do: 'attach', ids: [c.id], to: g.card(to, seat)!.id }); if (seat) game.data.turn.seat = was }
  const play = (name: string, seat = 0) => g.put(who(seat), name, 1.32, -0.72, true)
  const stadiumKey = rules.zones.find(z => z.label === 'Stadium')!.key
  const playStadium = (name: string, seat = 0) => { const c = who(seat).hand().find(x => x.front.name === name)!; who(seat).do({ do: 'pile', ids: [c.id], zone: stadiumKey, at: 'top', ...(g.data.shared[stadiumKey]?.length ? { old: 'Discard' } : {}) }) }
  const end = () => g.a.do({ do: 'turnto', by: 1 })
  return { ...g, game, rules, add, pile, raw, hand, deck, gone, tied, q, say, pick, auto, tryAttack, attack, retreat, attach, play, playStadium, end }
}

test('the new wordings are read in full', () => {
  const names = ['WholeSwitch', 'Scout', 'KinSearch', 'OwnSearch', 'NamedSearch', 'Sink', 'Spikes', 'Haze', 'Lev', 'Float', 'Scramble', 'Jelly', 'Sticky', 'Ambition', 'Ice', 'Ice2', 'Spark', 'Cairn', 'Home', 'Morph', 'Freedom', 'Persuade', 'Sweep', 'LockAttack', 'Empty', 'Dimmer', 'Wide', 'Grow', 'Primal', 'Remove']
  for (const name of names) {
    const f = CARDS[name], lines = readPokemon({ name, text: f.Text ?? '', hp: f.HP })
    assert.ok(lines.length && lines.every(l => l.kind !== 'manual'), `${name} is read in full: ${JSON.stringify(lines.filter(l => l.kind === 'manual'))}`)
  }
})

test('a Switch before the damage can take an undamaged Benched Pokemon only', t => {
  const g = make(t, { anns: ['WholeSwitch'], bobs: ['Plain', 'Next'] })
  g.card('Next', 1).counters.white = 1
  g.attack(0, 'Snatch'); g.say('Yes')
  assert.equal(g.slot('Plain', 1), 'active'); assert.equal(g.slot('Next', 1), 'bench'); assert.equal(g.harm('Plain'), 20); assert.equal(g.harm('Next'), 10)
  const h = make(t, { anns: ['WholeSwitch'], bobs: ['Plain', 'Next'] })
  h.card('Plain', 1).counters.white = 1; h.attack(0, 'Snatch'); h.say('Yes')
  assert.equal(h.slot('Plain', 1), 'bench'); assert.equal(h.slot('Next', 1), 'active'); assert.equal(h.harm('Plain'), 10); assert.equal(h.harm('Next'), 20)
  const i = make(t, { anns: ['WholeSwitch'], bobs: ['Plain', 'Next'] })
  i.attack(0, 'Snatch'); i.say('No')
  assert.equal(i.slot('Plain', 1), 'active'); assert.equal(i.harm('Plain'), 20); assert.equal(i.slot('Next', 1), 'bench')
})

test('a search onto the Bench may switch the attacker after any were put there', t => {
  const g = make(t, { anns: ['Scout'], deck: ['Pip', 'Bop', 'Plain'] })
  g.attack(0, 'Search and Go'); g.pick(['Pip', 'Bop']); g.say('Yes')
  assert.ok(g.q(0)?.cards, 'chooses which one'); g.pick(['Bop'])
  assert.equal(g.slot('Bop'), 'active'); assert.equal(g.slot('Scout'), 'bench'); assert.equal(g.slot('Pip'), 'bench'); assert.ok(!g.q())
  const h = make(t, { anns: ['Scout'], deck: ['Pip', 'Bop'] })
  h.attack(0, 'Search and Go'); h.pick([])
  assert.ok(!h.q()); assert.equal(h.slot('Scout'), 'active'); assert.equal(h.card('Pip'), undefined)
})

test('a search for names or any Basic puts as many as wanted onto the Bench and marks them Basic', t => {
  const g = make(t, { anns: ['KinSearch'], deck: ['Dodo', 'Pip', 'Bop', 'Plain'] })
  g.attack(0, 'Kin'); g.pick(['Dodo', 'Pip', 'Bop'])
  assert.equal(g.slot('Dodo'), 'bench'); assert.equal(g.slot('Pip'), 'bench'); assert.equal(g.slot('Bop'), 'bench'); assert.match(JSON.stringify(g.data.marks), /counts as basic/)
  assert.ok(g.deck().includes('Plain'))
  const h = make(t, { anns: ['OwnSearch'], deck: ['Pip', 'Pip', 'Bop'] })
  h.attack(0, 'Own'); assert.deepEqual(h.q()!.cards!.filter(c => c.ok).map(c => c.front.name), ['Pip', 'Pip']); h.pick(['Pip', 'Pip'])
  assert.equal(h.data.table.filter(c => c.holder === 0 && !c.on && h.data.prints[c.print].name === 'Pip').length, 2)
  const i = make(t, { anns: ['NamedSearch'], deck: ['Pip', 'Pip', 'Bop'] })
  i.attack(0, 'Named'); i.pick(['Pip'])
  assert.equal(i.data.table.filter(c => c.holder === 0 && !c.on && i.data.prints[c.print].name === 'Pip').length, 1)
})

test('a retreated Pokemon takes damage and the new Active Pokemon is Poisoned', t => {
  const g = make(t, { anns: ['Sink'], bobs: ['Plain', 'Next'], on: { b: ['Fire Energy'] } })
  g.end(); g.retreat(1)
  assert.equal(g.slot('Next', 1), 'active'); assert.equal(g.harm('Plain', 1), 20)
  const h = make(t, { anns: ['Spikes'], bobs: ['Plain', 'Next'], on: { b: ['Fire Energy'] } })
  h.end(); h.retreat(1)
  assert.equal(h.slot('Next', 1), 'active'); assert.equal(h.card('Next', 1).counters.blue, 1); assert.ok(!h.card('Plain', 1).counters.blue)
})

test('a Stadium coin decides whether a retreat happens and pays its cost', t => {
  const tails = make(t, { anns: ['Plain'], bobs: ['R1', 'Next'], on: { b: ['Fire Energy'] }, hand: ['Haze'], coins: [false] })
  tails.playStadium('Haze'); tails.end(); tails.retreat(1)
  assert.equal(tails.slot('R1', 1), 'active'); assert.ok(tails.tied('R1', 1).includes('Fire Energy'))
  const heads = make(t, { anns: ['Plain'], bobs: ['R1', 'Next'], on: { b: ['Fire Energy'] }, hand: ['Haze'], coins: [true] })
  heads.playStadium('Haze'); heads.end(); heads.retreat(1)
  assert.equal(heads.slot('Next', 1), 'active'); assert.deepEqual(heads.gone(1), ['Fire Energy'])
})

test('Retreat Cost changes from Energy, an opposing ex, and both sides in play', t => {
  const g = make(t, { anns: ['Lev', 'Plain'], on: { a: ['Fire Energy'] } })
  g.a.do({ do: 'retreat' }); g.auto(0); assert.equal(g.slot('Plain'), 'active'); assert.ok(g.tied('Lev').includes('Fire Energy'))
  const no = make(t, { anns: ['Lev', 'Plain'], bobs: ['Plain', 'Next'] })
  no.a.do({ do: 'retreat' }); assert.match(no.notices(no.a).at(-1) ?? '', /takes 2 Energy/)
  const f = make(t, { anns: ['Float', 'Plain'], on: { a: ['Metal Energy'] } })
  f.a.do({ do: 'retreat' }); f.auto(0); assert.equal(f.slot('Plain'), 'active')
  const wrong = make(t, { anns: ['Float', 'Plain'], on: { a: ['Fire Energy'] }, bobs: ['Plain', 'Next'] })
  wrong.a.do({ do: 'retreat' }); assert.match(wrong.notices(wrong.a).at(-1) ?? '', /takes 2 Energy/)
  const ex = make(t, { anns: ['Scramble', 'Plain'], bobs: ['Ex', 'Next'] })
  ex.a.do({ do: 'retreat' }); ex.auto(0); assert.equal(ex.slot('Plain'), 'active')
  const notEx = make(t, { anns: ['Scramble', 'Plain'], bobs: ['Plain', 'Next'] })
  notEx.a.do({ do: 'retreat' }); assert.match(notEx.notices(notEx.a).at(-1) ?? '', /takes 2 Energy/)
})

test('an Ability raises the Retreat Cost of opposing Pokemon, and a Sticky one all but itself', t => {
  const g = make(t, { anns: ['Jelly'], bobs: ['R1', 'Next'], on: { b: ['Fire Energy'] } })
  g.end(); g.retreat(1); assert.equal(g.slot('R1', 1), 'active'); assert.ok(g.tied('R1', 1).includes('Fire Energy'))
  const h = make(t, { anns: ['Sticky', 'Plain'], on: { a: ['Fire Energy'] } })
  h.a.do({ do: 'retreat' }); assert.match(h.q()!.hint ?? '', /costs 1 Energy/); h.auto(0); assert.equal(h.slot('Plain'), 'active')
  const i = make(t, { anns: ['Sticky'], bobs: ['R1', 'Next'], on: { b: ['Fire Energy'] } })
  i.end(); i.retreat(1); assert.equal(i.slot('R1', 1), 'active')
  const j = make(t, { anns: ['Ambition'], bobs: ['R1', 'Next'], on: { b: ['Fire Energy'] } })
  j.end(); j.retreat(1); assert.equal(j.slot('R1', 1), 'active')
  const k = make(t, { anns: ['Ambition'], bobs: ['StageOne', 'Next'], on: { b: ['Fire Energy'] } })
  k.end(); k.retreat(1); assert.equal(k.slot('Next', 1), 'active')
})

test('attacks count Colorless in the Defending Retreat Cost, with changes from effects', t => {
  const g = make(t, { anns: ['Ice'], bobs: ['R3'] })
  g.attack(0, 'Crush'); assert.equal(g.harm('R3'), 90)
  const h = make(t, { anns: ['Ice2', 'Jelly'], bobs: ['R1'] })
  h.attack(0, 'Crush'); assert.equal(h.harm('R1'), 60)
})

test('Energy taken from the attacker goes to the Bench, or is discarded when there is none', t => {
  const g = make(t, { anns: ['Spark', 'Pip'], on: { a: ['Lightning Energy'] } })
  g.attack(0, 'Bolt'); assert.deepEqual(g.tied('Pip'), ['Lightning Energy']); assert.deepEqual(g.tied('Spark'), [])
  const h = make(t, { anns: ['Spark'], on: { a: ['Lightning Energy'] } })
  h.attack(0, 'Bolt'); assert.ok(h.gone(0).includes('Lightning Energy')); assert.deepEqual(h.tied('Spark'), [])
})

test('a chosen Benched Pokemon and its cards are shuffled into the deck', t => {
  const g = make(t, { anns: ['Plain', 'Pip', 'Bop'], hand: ['Cairn'] })
  g.attach('Fire Energy', 'Pip'); g.play('Cairn'); g.pick(['Pip'])
  assert.ok(!g.card('Pip')); assert.ok(g.deck().includes('Pip') && g.deck().includes('Fire Energy')); assert.ok(g.card('Bop'))
  const h = make(t, { anns: ['Home', 'Pip'] })
  h.attach('Fire Energy', 'Pip'); h.attack(0, 'Home')
  assert.ok(h.deck().includes('Pip') && h.deck().includes('Fire Energy')); assert.equal(h.slot('Home'), 'active')
})

test('a Pokemon searched from the deck takes the place of this Pokemon with all that is on it', t => {
  const g = make(t, { anns: ['Morph'], bobs: ['Plain'], on: { a: ['Fire Energy'] }, deck: ['Pip', 'Zed'] })
  g.card('Morph').counters.white = 2; g.attack(0, 'Morph')
  assert.ok(g.q(0)?.cards, 'chooses a Pokemon'); g.pick(['Pip'])
  assert.equal(g.slot('Pip'), 'active'); assert.deepEqual(g.tied('Pip'), ['Fire Energy']); assert.equal(g.harm('Pip', 0), 20)
  assert.ok(g.deck().includes('Morph')); assert.ok(g.deck().includes('Zed'))
  const tails = make(t, { anns: ['Morph'], bobs: ['Plain'], deck: ['Pip'], coins: [false] })
  tails.attack(0, 'Morph'); assert.equal(tails.slot('Morph'), 'active'); assert.ok(!tails.card('Pip'))
})

test('an Ability switches itself in or out, and the new Active cannot retreat', t => {
  const g = make(t, { anns: ['Plain', 'Freedom'] })
  g.a.do({ do: 'ability', id: g.card('Freedom').id }); g.auto(0)
  assert.equal(g.slot('Freedom'), 'active'); assert.equal(g.slot('Plain'), 'bench')
  const h = make(t, { anns: ['Freedom', 'Plain'] })
  h.a.do({ do: 'ability', id: h.card('Freedom').id }); h.auto(0)
  assert.equal(h.slot('Plain'), 'active'); assert.equal(h.slot('Freedom'), 'bench')
  const p = make(t, { anns: ['Persuade'], bobs: ['Plain', 'Next'] })
  p.attack(0, 'Persuade'); assert.equal(p.slot('Next', 1), 'active')
  p.retreat(1); assert.equal(p.slot('Next', 1), 'active'); assert.match(p.notices(p.b).at(-1) ?? '', /can't retreat/)
})

test('three Benched Pokemon are hit, or all that are there', t => {
  const g = make(t, { anns: ['Sweep'], bobs: ['Plain', 'B1', 'B2', 'B3', 'B4'] })
  g.attack(0, 'Sweep'); g.pick(['B1', 'B2', 'B3'])
  assert.deepEqual(['B1', 'B2', 'B3', 'B4'].map(n => g.harm(n)), [10, 10, 10, 0])
  const h = make(t, { anns: ['Sweep'], bobs: ['Plain', 'B1', 'B2'] })
  h.attack(0, 'Sweep'); assert.ok(!h.q()); assert.deepEqual(['B1', 'B2'].map(n => h.harm(n)), [10, 10])
})

test('a chosen Pokemon is damaged without Weakness on the Bench, and the attacker cannot attack next turn', t => {
  const g = make(t, { anns: ['LockAttack'], bobs: ['Plain', 'B1'], on: { a: ['Fire Energy'] } })
  g.attack(0, 'Lock'); g.pick(['B1']); assert.equal(g.harm('B1'), 80)
  const h = make(t, { anns: ['LockAttack'], bobs: ['Plain', 'B1'], on: { a: ['Fire Energy'] } })
  assert.equal(h.tryAttack(0, 'Lock'), true); h.pick(['B1']); h.end()
  assert.equal(h.tryAttack(0, 'Lock'), false)
})

test('an attack that switches needs a non-empty Bench', t => {
  const g = make(t, { anns: ['Empty', 'Pip'], bobs: ['Plain'], on: { a: ['Fire Energy'] } })
  assert.equal(g.tryAttack(0, 'Alert'), true); g.auto(0); assert.equal(g.slot('Pip'), 'active')
  const h = make(t, { anns: ['Empty'], bobs: ['Plain'], on: { a: ['Fire Energy'] } })
  assert.equal(h.tryAttack(0, 'Alert'), false)
})

test('a Benched limit from an Ability cuts the Bench, and a Stadium allows eight', t => {
  const g = make(t, { anns: ['Plain'], bobs: ['Plain', ...many('B', 5)], hand: ['Dimmer'] })
  g.put(g.a, 'Dimmer', BENCH[0] + 0.2, BENCH[1], true)
  assert.ok(g.q(1)); assert.equal(g.q(1)!.least, 1); g.pick(['B1'], 1)
  assert.equal(g.data.table.filter(c => c.holder === 1 && !c.on && g.slot(g.data.prints[c.print].name, 1) === 'bench').length, 4)
  const h = make(t, { anns: ['Plain', ...many('B', 5)], bobs: ['Plain'], hand: ['Wide', 'B6', 'B7', 'B8'] })
  h.playStadium('Wide')
  for (const n of ['B6', 'B7', 'B8']) h.put(h.a, n, BENCH[0] + 0.2, BENCH[1], true)
  assert.equal(h.data.table.filter(c => c.holder === 0 && !c.on && h.slot(h.data.prints[c.print].name, 0) === 'bench').length, 8)
})

test('an evolution Stadium lets Grass evolve on the turn played, not in the first turn', t => {
  const g = make(t, { anns: ['Sprout'], bobs: ['Plain'], hand: ['Grow', 'Sprout2'] })
  g.playStadium('Grow')
  const sp = g.card('Sprout')!; sp.since = g.data.turn.n
  const evo = g.a.hand().find(c => c.front.name === 'Sprout2')!
  g.a.do({ do: 'evolve', id: evo.id, on: sp.id })
  assert.ok(g.card('Sprout2'))
  const h = make(t, { anns: ['Sprout'], bobs: ['Plain'], hand: ['Grow', 'Sprout2'] })
  h.data.turn.n = 1; h.playStadium('Grow')
  const sp2 = h.card('Sprout')!; sp2.since = 1
  const evo2 = h.a.hand().find(c => c.front.name === 'Sprout2')!
  h.a.do({ do: 'evolve', id: evo2.id, on: sp2.id })
  assert.ok(!h.card('Sprout2'))
})

test('a Poke-Body stops playing Evolution cards from the hand onto the Bench', t => {
  const g = make(t, { anns: ['Primal'], bobs: ['Plain', 'Pip'], bHand: ['StageOne'] })
  g.end(); g.b.got = []
  const evo = g.raw(HAND, 1, 'StageOne')!, pip = g.card('Pip', 1)!
  g.b.do({ do: 'evolve', id: evo.id, on: pip.id })
  assert.ok(!g.card('StageOne', 1)); assert.ok(g.raw(HAND, 1, 'StageOne'))
  assert.match(g.notices(g.b)[0] ?? '', /keeps you from playing/)
})

test('a choice of your Pokemon excludes the one whose text names it', t => {
  const g = make(t, { anns: ['Remove', 'Pip'], bobs: ['Plain'] })
  g.card('Remove').counters.white = 2; g.card('Pip').counters.white = 2
  g.a.do({ do: 'ability', id: g.card('Remove').id }); g.auto(0)
  assert.equal(g.harm('Remove', 0), 20); assert.equal(g.harm('Pip', 0), 10)
})
