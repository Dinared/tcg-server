import assert from 'node:assert/strict'
import { HAND } from '../../shared/zones.ts'
import { driven, mon } from '../driven.ts'
import type { Scenario, Variant } from './_types.ts'

// Modern rulings about Knock Outs, Prizes and game timing.
// Each card below is a minimal card with the wording that the ruling is about.

const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(),
  Next: mon(),
  Next2: mon(),
  Zed: mon('[C] Tap: 50 damage.', { HP: '150' }),
  Tiny: mon(undefined, { HP: '30' }),
  Frail: mon(undefined, { HP: '50' }),
  Darkling: mon(undefined, { HP: '50', Type: 'Darkness' }),
  Victim: mon('[C] Tap: 10 damage.', { HP: '50', Type: 'Darkness' }),
  'Fire Energy': { Stage: 'Energy' },
  'Water Energy': { Stage: 'Energy' },
  'Darkness Energy': { Stage: 'Energy' },
  'Fighting Energy': { Stage: 'Energy' },
  'Metal Energy': { Stage: 'Energy' },
  'Psychic Energy': { Stage: 'Energy' },

  // 810 / 813: an Ability that Knocks Out one of its owner's own Pokemon during the turn.
  Sacrificer: mon('Ability: Sacrifice. Once during your turn, you may choose 1 of your Pokemon in play and that Pokemon is Knocked Out. | [C] Tap: 10 damage.', { HP: '100' }),

  // 812: a Knock Out attack that also applies a Special Condition.
  Lickster: mon('[C] Lick: 30 damage. Flip a coin. If heads, the Defending Pokemon is now Paralyzed.', { HP: '100' }),

  // 814: an already Poisoned Pokemon.
  Vile: mon('[C] Venom: 20 damage. The Defending Pokemon is now Poisoned.', { HP: '100' }),

  // 819: attacks that Knock Out several Pokemon.
  Spreader: mon("[C] Spread: This attack does 60 damage to each of your opponent's Pokemon. This Pokemon does 60 damage to itself.", { HP: '60' }),
  Sprayer: mon("[C] Spray: This attack does 60 damage to each of your opponent's Pokemon.", { HP: '200' }),

  // 817 / 887 / 2200: plain attacks.
  Smack: mon('[C] Smack: 60 damage.', { HP: '100' }),
  Bash: mon('[C] Bash: 50 damage.', { HP: '200' }),
  Basher: mon('[C] Bash: 150 damage.', { HP: '200' }),
  Kaboom: mon('[C] Kaboom: Both Active Pokemon are Knocked Out.', { HP: '60' }),

  // 808: Wishful Baton and Black Market.
  'Wishful Baton': { Stage: 'Trainer - Item - Pokemon Tool', Text: "Attach a Pokemon Tool to 1 of your Pokemon that doesn't already have a Pokemon Tool attached to it. | If the Pokemon this card is attached to is your Active Pokemon and is Knocked Out by damage from an opponent's attack, move up to 3 basic Energy cards from that Pokemon to 1 of your Benched Pokemon." },
  'Black Market': { Stage: 'Trainer - Stadium', Text: "When a [D] Pokemon (yours or your opponent's) that has any [D] Energy attached to it is Knocked Out by damage from an opponent's attack, that player takes 1 fewer Prize card. | This card stays in play when you play it. Discard this card if another Stadium comes into play." },

  // 2262 / 2245: Mega Gengar ex's Shadowy Concealment.
  'Mega Gengar ex': mon("Ability: Shadowy Concealment. If 1 of your [D] Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon ex, that player takes 1 fewer Prize card. The effect of Shadowy Concealment doesn't stack. | When your Mega Evolution Pokemon ex is Knocked Out, your opponent takes 3 Prize cards.", { Stage: 'Stage 2 (ex) (Mega) - Haunter', HP: '350', Type: 'Darkness' }),
  'Attacker ex': mon('[C] Smack: 60 damage.', { Stage: 'Basic (ex)', HP: '200', Type: 'Psychic' }),

  // 2200 / 2245: last-turn Knock Out attacks and Legacy Energy.
  Terrakion: mon("[F][C] Retaliate: 30+ damage. If any of your Pokemon were Knocked Out by damage from an opponent's attack during their last turn, this attack does 60 more damage.", { HP: '130', Type: 'Fighting' }),
  Krookodile: mon("[F][C] Vengeful Fang: 30+ damage. If any of your Pokemon were Knocked Out by damage from an attack from your opponent's Pokemon during their last turn, this attack does 120 more damage.", { HP: '150', Type: 'Fighting' }),
  'Legacy Energy': { Stage: 'Energy - Special', Text: "As long as this card is attached to a Pokemon, it provides every type of Energy but provides only 1 Energy at a time. If the Pokemon this card is attached to is Knocked Out by damage from an attack from your opponent's Pokemon, that player takes 1 fewer Prize card. This effect of your Legacy Energy can't be applied more than once per game." },

  // 2246: Toxtricity's Sinister Surge.
  Toxtricity: mon('Ability: Sinister Surge. Once during your turn, you may put 2 damage counters on 1 of your Pokemon. | [C] Tap: 10 damage.', { HP: '130' }),

  // 2307 / 2308: Gengar's Infinite Shadow.
  Gastly: mon(undefined, { HP: '60' }),
  Haunter: mon(undefined, { Stage: 'Stage 1 - Gastly', HP: '80' }),
  Gengar: mon("Ability: Infinite Shadow. If this Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, put it into your hand instead of the discard pile. (Discard all cards attached to it.) | [C] Nudge: 10 damage.", { Stage: 'Stage 2 - Haunter', HP: '100' }),

  // 2153: Team Rocket's Koffing's Smog Signals.
  "Team Rocket's Koffing": mon("Ability: Smog Signals. When this Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, search your deck for up to 2 Pokemon with Koffing in their names and put them onto your Bench. Then, shuffle your deck. | [C] Tap: 10 damage.", { HP: '60' }),

  // 1522: Injection GX and Revenge Blast.
  Injector: mon("[C] Injection GX: Add a card from your opponent's discard pile to their Prize cards face down. (You can't use more than 1 GX attack in a game.) | When your Pokemon-GX is Knocked Out, your opponent takes 2 Prize cards.", { Stage: 'Basic (GX)', HP: '200', Type: 'Psychic', 'Retreat Cost': '0' }),
  Dubwool: mon('[C][C] Revenge Blast: 120+ damage. This attack does 30 more damage for each Prize card your opponent has taken. | When your Pokemon V is Knocked Out, your opponent takes 2 Prize cards.', { Stage: 'Basic (V)', HP: '210', Type: 'Colorless' }),

  // 619: Stinger GX and Assembly GX.
  'Naganadel GX': mon("[C][C][C] Stinger GX: Both players shuffle their Prize cards into their decks. Then, each player puts the top 3 cards of their deck face down as their Prize cards. (You can't use more than 1 GX attack in a game.) | When your Pokemon-GX is Knocked Out, your opponent takes 2 Prize cards.", { Stage: 'Basic (GX)', HP: '210', Type: 'Psychic' }),
  'Stakataka GX': mon("[M][M][C] Assembly GX: 50+ damage. This attack does 50 more damage for each Prize card you have taken. (You can't use more than 1 GX attack in a game.) | When your Pokemon-GX is Knocked Out, your opponent takes 2 Prize cards.", { Stage: 'Basic (GX)', HP: '180', Type: 'Metal' }),

  // 2243: Flygon's Sandy Flapping.
  Vibrava: mon(undefined, { Stage: 'Stage 1 - Trapinch', HP: '90', Type: 'Fighting' }),
  Flygon: mon("Ability: Sandy Flapping. Once during your turn, when you play this Pokemon from your hand to evolve 1 of your Pokemon, you may use this Ability. You may also use this Ability if this Pokemon is in the Active Spot and is Knocked Out by damage from an attack from your opponent's Pokemon. Search your deck for up to 2 Basic [F] Energy cards and attach them to your Benched Pokemon in any way you like. Then, shuffle your deck. | [C] Tap: 10 damage.", { Stage: 'Stage 2 - Vibrava', HP: '150', Type: 'Fighting' }),
}

type G = ReturnType<ReturnType<typeof driven>>
const v = (g: G, seat: number) => (seat ? g.b : g.a)
const add = (g: G, seat: number, names: string[], zone: string) =>
  g.game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
const pile = (g: G, zone: string, seat = 0) =>
  (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
const rawIds = (g: G, seat: number, zone: string, name: string) =>
  (g.data.seats[seat].piles[zone] ?? []).filter(c => g.data.prints[c.print].name === name).map(c => c.id)
const attachFromHand = (g: G, seat: number, name: string, target: string, n = 1) => {
  const ids = rawIds(g, seat, HAND, name).slice(0, n)
  assert.equal(ids.length, n, `${n} ${name} in seat ${seat}'s hand`)
  v(g, seat).do({ do: 'attach', ids, to: g.card(target, seat)!.id })
}
const question = (g: G, seat: number) => g.q(v(g, seat))
const pickCards = (g: G, seat: number, names: string[]) => {
  const who = v(g, seat), q = question(g, seat)
  assert.ok(q?.cards, `seat ${seat} has cards to choose`)
  const ids: string[] = []
  for (const name of names) {
    const c: { id: string; ok: boolean; front: { name: string } } | undefined = q.cards.find(card => card.ok && card.front.name === name && !ids.includes(card.id))
    assert.ok(c, `${name} can be chosen from ${q.cards.filter(card => card.ok).map(card => card.front.name).join(', ')}`)
    ids.push(c.id)
  }
  who.do({ do: 'answer', step: q.step, port: 'pick', ids })
}
const pickSome = (g: G, seat: number, n: number, name?: string) => {
  const who = v(g, seat), q = question(g, seat)
  assert.ok(q?.cards, `seat ${seat} has cards to choose`)
  const ok = q.cards.filter(c => c.ok && (!name || c.front.name === name))
  const ids = ok.slice(0, n).map(c => c.id)
  assert.equal(ids.length, n, `${n} cards offered`)
  who.do({ do: 'answer', step: q.step, port: 'pick', ids })
}
const answer = (g: G, seat: number, port: string) => {
  const who = v(g, seat), q = question(g, seat)
  assert.ok(q, `seat ${seat} is asked`)
  const c = q.choices?.find(c => c.port === port)
  assert.ok(c, `${port} is among ${q.choices?.map(c => c.port).join(', ')}`)
  who.do({ do: 'answer', step: q.step, port: c.port, value: c.value })
}
/** Answers the prompts that are only a formality in a given scenario: Knock Outs, promotions and any yes/no. */
const finish = (g: G) => {
  for (let i = 0; i < 25 && (question(g, 0) || question(g, 1)); i++) {
    const seat = question(g, 0) ? 0 : 1, q = question(g, seat)!
    if (q.cards) {
      const ok = q.cards.filter(c => c.ok)
      v(g, seat).do({ do: 'answer', step: q.step, port: 'pick', ids: ok.slice(0, Math.max(1, q.least ?? 1)).map(c => c.id) })
    } else {
      const c = q.choices.find(c => c.port === 'out') ?? q.choices.find(c => c.port === 'yes') ?? q.choices[0]
      v(g, seat).do({ do: 'answer', step: q.step, port: c.port, value: c.value })
    }
  }
  assert.ok(!question(g, 0) && !question(g, 1), 'the questions end')
}
const logs = (g: G, seat = 0) =>
  v(g, seat).got.flatMap(m => (m.t === 'log' ? m.lines.map(l => `${l.seat ?? ''}:${l.text}`) : [])).filter(Boolean)

// modern/808/a — Wishful Baton moves all Darkness Energy before Prizes are taken, so Black Market
// cannot also reduce the Prize for that Knock Out.
const wishfulAll: Variant = {
  name: 'all-moved',
  expected: 'Black Market does not save a Prize once Wishful Baton has moved all three Darkness Energy off the Knocked Out Active Pokemon: Ann takes 1 Prize and all three Energy are on the Benched Pokemon.',
  run: t => {
    const g = driven(CARDS)(t, ['Bash'], ['Victim', 'Next'], {
      a: ['Fire Energy'], b: ['Darkness Energy', 'Darkness Energy', 'Darkness Energy', 'Wishful Baton'],
      hand: ['Black Market'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.card('Victim', 1)!.counters.white = 1 // 50 HP with 10 damage: Bash (50) Knocks it Out
    g.put(g.a, 'Black Market', 1.32, -0.72, true)
    g.attack('Bash')
    const wq = question(g, 1)
    assert.ok(wq?.cards, 'Wishful Baton asks its owner what to move')
    assert.deepEqual(wq.cards.filter(c => c.ok).map(c => c.front.name), ['Darkness Energy', 'Darkness Energy', 'Darkness Energy'])
    pickCards(g, 1, ['Darkness Energy', 'Darkness Energy', 'Darkness Energy'])
    const kq = question(g, 1)
    assert.ok(kq?.choices.some(c => c.port === 'out'), 'the Knocked Out question follows the Baton')
    answer(g, 1, 'out')
    assert.equal(pile(g, 'Prizes', 0).length, 1, 'Ann took 1 Prize, as Black Market no longer sees any Darkness Energy')
    assert.ok(pile(g, 'Discard', 1).includes('Victim') && pile(g, 'Discard', 1).includes('Wishful Baton'))
    assert.deepEqual(pile(g, 'Discard', 1).filter(n => n === 'Darkness Energy'), [], 'no Darkness Energy was discarded from Victim')
    assert.deepEqual(g.on('Next', 1).toSorted(), ['Darkness Energy', 'Darkness Energy', 'Darkness Energy'])
  },
}
const wishfulNone: Variant = {
  name: 'none-moved',
  expected: 'Black Market reduces the 1-Prize Knock Out to zero while the Darkness Energy is still attached: Ann takes no Prize when Wishful Baton moves none.',
  run: t => {
    const g = driven(CARDS)(t, ['Bash'], ['Victim', 'Next'], {
      a: ['Fire Energy'], b: ['Darkness Energy', 'Darkness Energy', 'Darkness Energy', 'Wishful Baton'],
      hand: ['Black Market'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.card('Victim', 1)!.counters.white = 1
    g.put(g.a, 'Black Market', 1.32, -0.72, true)
    g.attack('Bash')
    assert.ok(question(g, 1)?.cards, 'Wishful Baton asks what to move')
    pickSome(g, 1, 0, 'Darkness Energy')
    answer(g, 1, 'out')
    assert.equal(pile(g, 'Prizes', 0).length, 2, 'Black Market prevented the Prize card')
    assert.ok(logs(g).some(l => /0 Prize cards instead of 1 for Victim, because of Black Market/.test(l)))
    assert.deepEqual(g.on('Next', 1), [])
    assert.equal(pile(g, 'Discard', 1).filter(n => n === 'Darkness Energy').length, 3)
  },
}

// modern/810/a — Knock Outs and Prizes during a turn are handled at once, not held to the end of the turn.
const midTurnPrize: Variant = {
  name: 'rule',
  expected: 'When Bob Knocks Out his own Pokemon with Sacrifice before attacking, Ann takes the Prize immediately, while it is still Bob\'s turn and before he attacks.',
  run: t => {
    const g = driven(CARDS)(t, ['Plain', 'Victim'], ['Sacrificer', 'Zed'], { deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.pass(0)
    assert.equal(g.data.turn.seat, 1)
    assert.equal(pile(g, 'Prizes', 0).length, 2)
    g.use('Sacrificer', 1)
    pickCards(g, 1, ['Zed'])
    assert.equal(g.data.turn.seat, 1, 'still Bob\'s turn before his attack')
    assert.equal(pile(g, 'Prizes', 0).length, 1, 'Ann took her Prize right away')
    assert.ok(pile(g, 'Discard', 1).includes('Zed'))
    assert.ok(!g.q(g.a) && !g.q(g.b), 'no further step is waiting')
  },
}

// modern/812/a — Attack effects resolve before a replacement Active Pokemon is brought up.
const lickBeforeReplacement: Variant = {
  name: 'rule',
  expected: 'Lick Paralyzes the Defending Pokemon before that Knocked Out Pokemon is replaced, so the newly promoted Active Pokemon is not Paralyzed.',
  run: t => {
    const g = driven(CARDS)(t, ['Lickster'], ['Tiny', 'Next'], {
      a: ['Psychic Energy'], coins: [true], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    g.attack('Lick')
    assert.equal(g.card('Tiny', 1)?.turn, 1, 'Tiny was Paralyzed by the attack while it was still the Defending Pokemon')
    answer(g, 1, 'out')
    assert.equal(g.slot('Next', 1), 'active')
    assert.equal(g.card('Next', 1)?.turn ?? 0, 0, 'the replacement Active is not Paralyzed')
    assert.ok(!g.card('Tiny', 1))
  },
}

// modern/813/a — Knocking Out your own Pokemon still gives the opponent a Prize.
const ownKnockOut: Variant = {
  name: 'rule',
  expected: 'When Ann Knocks Out her own Pokemon, Bob still takes a Prize card.',
  run: t => {
    const g = driven(CARDS)(t, ['Sacrificer', 'Next'], ['Plain'], { deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    assert.equal(g.data.turn.seat, 0)
    g.use('Sacrificer', 0)
    pickCards(g, 0, ['Sacrificer'])
    assert.equal(pile(g, 'Prizes', 1).length, 1, 'Bob took a Prize for Ann\'s own Knock Out')
    assert.ok(pile(g, 'Discard', 0).includes('Sacrificer'))
    assert.equal(g.slot('Next', 0), 'active')
  },
}

// modern/814/a — A Pokemon Knocked Out by Poison still gives the opponent a Prize.
const poisonPrize: Variant = {
  name: 'rule',
  expected: 'The Poisoned Active Pokemon is Knocked Out at checkup and its opponent Bob still takes a Prize card.',
  run: t => {
    const g = driven(CARDS)(t, ['Vile', 'Next'], ['Plain'], { deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.card('Vile', 0)!.counters.white = 9
    g.card('Vile', 0)!.counters.blue = 1
    g.pass(0)
    answer(g, 0, 'out')
    assert.equal(pile(g, 'Prizes', 1).length, 1, 'Bob took a Prize when Poison Knocked Vile Out')
    assert.ok(pile(g, 'Discard', 0).includes('Vile'))
    assert.equal(g.slot('Next', 0), 'active')
  },
}

// modern/817/a — Prizes are taken before a replacement Active Pokemon is promoted.
const prizeBeforePromote: Variant = {
  name: 'rule',
  expected: 'When Ann Knocks Out Bob\'s Active Pokemon, Ann takes the Prize before Bob\'s replacement Active Pokemon is promoted.',
  run: t => {
    const g = driven(CARDS)(t, ['Smack'], ['Tiny', 'Next'], { a: ['Psychic Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    const before = logs(g).length
    g.attack('Smack')
    answer(g, 1, 'out')
    const lines = logs(g).slice(before)
    const prizeAt = lines.findIndex(l => /moves a card from their Prizes to their hand/.test(l))
    const activeAt = lines.findIndex(l => /Next is now Active/.test(l))
    assert.ok(prizeAt >= 0, 'the Prize was taken')
    assert.ok(activeAt > prizeAt, `the Prize came before the new Active (prize ${prizeAt}, active ${activeAt})`)
    assert.equal(pile(g, 'Prizes', 0).length, 1)
    assert.equal(g.slot('Next', 1), 'active')
  },
}

// modern/818/a — When both Active Pokemon are Knocked Out, the player whose turn would be next promotes first.
const nextPlayerPromotesFirst: Variant = {
  name: 'rule',
  expected: 'After both Active Pokemon are Knocked Out, Bob, whose turn is next, places his new Active Pokemon before Ann places hers.',
  run: t => {
    const g = driven(CARDS)(t, ['Kaboom', 'Next2'], ['Tiny', 'Next'], { a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    const before = logs(g).length
    g.attack('Kaboom')
    if (question(g, 0) || question(g, 1)) finish(g)
    assert.equal(g.data.turn.seat, 1, 'Bob\'s turn is next')
    const lines = logs(g).slice(before)
    const bobAt = lines.findIndex(l => /Next is now Active/.test(l))
    const annAt = lines.findIndex(l => /Next2 is now Active/.test(l))
    assert.ok(bobAt >= 0 && annAt > bobAt, `Bob placed his new Active first (Bob ${bobAt}, Ann ${annAt})`)
    assert.equal(g.slot('Next', 1), 'active')
    assert.equal(g.slot('Next2', 0), 'active')
  },
}

// modern/819/a — Every opponent Pokemon Knocked Out in a turn gives a Prize, and the opponent gets
// Prizes for your own Pokemon you Knock Out.
const multiEnemies: Variant = {
  name: 'multiple-enemies',
  expected: 'An attack that Knocks Out two of the opponent\'s Pokemon gives Ann a Prize for each one, two Prizes in all.',
  run: t => {
    const g = driven(CARDS)(t, ['Sprayer', 'Next2'], ['Frail', 'Frail', 'Next'], { a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.attack('Spray')
    finish(g)
    assert.equal(pile(g, 'Prizes', 0).length, 1, 'Ann took a Prize for each of two Knocked Out opponent Pokemon')
    assert.equal(pile(g, 'Discard', 1).filter(n => n === 'Frail').length, 2)
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'Bob took none')
  },
}
const ownAndEnemy: Variant = {
  name: 'own-and-enemy',
  expected: 'When an attack Knocks Out an opponent\'s Pokemon and also Ann\'s own Pokemon, Ann takes a Prize and Bob takes a Prize as well.',
  run: t => {
    const g = driven(CARDS)(t, ['Spreader', 'Next2'], ['Frail', 'Next'], { a: ['Fire Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain', 'Plain'], 'Prizes')
    g.attack('Spread')
    finish(g)
    assert.equal(pile(g, 'Prizes', 0).length, 2, 'Ann took a Prize for the opponent\'s Knocked Out Pokemon')
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'Bob took a Prize for Ann\'s own Knocked Out Pokemon')
  },
}

// modern/887/a — Winning by taking the last Prize happens before the end-of-turn Poison Knock Out.
const winBeforePoison: Variant = {
  name: 'rule',
  expected: 'Ann takes the last Prize card from an attack and wins at once; her Poisoned attacker is not Knocked Out at checkup.',
  run: t => {
    const g = driven(CARDS)(t, ['Smack'], ['Frail'], { a: ['Psychic Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain'], 'Prizes')
    g.card('Smack', 0)!.counters.white = 9 // 10 HP left, and Poisoned
    g.card('Smack', 0)!.counters.blue = 1
    g.attack('Smack')
    answer(g, 1, 'out')
    assert.equal(pile(g, 'Prizes', 0).length, 0)
    assert.ok(logs(g).some(l => /has taken the last Prize card and wins/.test(l)))
    assert.ok(g.card('Smack', 0), 'the Poisoned attacker stays in play because Ann won before the end of the turn')
    assert.ok(!logs(g).some(l => /takes 10 from Blue/.test(l)), 'Poison did not resolve after the win')
  },
}

// modern/1522/a — Prize cards taken are counted from remaining Prizes against the setup count.
const injectionAfter: Variant = {
  name: 'after-injection',
  expected: 'After Injection GX puts a Prize card back into Bob\'s pile (6 remaining), Revenge Blast does 120 damage, 30 less than when the Prize stays taken.',
  run: t => {
    const g = driven(CARDS)(t, ['Injector', 'Dubwool'], ['Zed'], { a: ['Psychic Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain'], 'Discard')
    g.game.add(0, ['Water Energy', 'Water Energy'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
    attachFromHand(g, 0, 'Water Energy', 'Dubwool', 2)
    g.attack('Injection GX')
    assert.equal(pile(g, 'Prizes', 1).length, 6, 'Injection GX added a card to Bob\'s Prize cards')
    assert.equal(pile(g, 'Discard', 1).length, 0)
    g.pass(g.data.turn.seat!)
    assert.equal(g.data.turn.seat, 0)
    g.a.do({ do: 'retreat' })
    answer(g, 0, 'yes')
    assert.equal(g.slot('Dubwool', 0), 'active')
    g.attack('Revenge Blast')
    assert.equal(g.harm('Zed', 1), 120, 'the Prize card back in the pile lowers Revenge Blast to 120')
  },
}
const injectionWithout: Variant = {
  name: 'taken',
  expected: 'While Bob has only 5 Prize cards remaining (one has been taken), Dubwool V\'s Revenge Blast does 150 damage.',
  run: t => {
    const g = driven(CARDS)(t, ['Dubwool'], ['Zed'], { a: ['Water Energy', 'Water Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain', 'Plain', 'Plain', 'Plain'], 'Prizes')
    g.attack('Revenge Blast')
    assert.equal(g.harm('Zed', 1), 150, '5 Prizes remaining counts as 1 Prize taken, so 120 + 30 = 150')
  },
}

// modern/619/a — Assembly GX counts the Prize cards taken from the current remaining Prizes,
// so after Stinger GX resets both players to 3 Prizes it counts only 3.
const stingerReset: Variant = {
  name: 'rule',
  expected: 'After Bob uses Stinger GX to reset both players to 3 Prizes remaining, Ann\'s Assembly GX counts 3 Prizes taken and does 200 damage.',
  run: t => {
    const g = driven(CARDS)(t, ['Stakataka GX'], ['Naganadel GX'], {
      a: ['Metal Energy', 'Metal Energy', 'Water Energy'],
      b: ['Water Energy', 'Water Energy', 'Water Energy'],
      deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain'], 'Prizes') // 1 remaining: 5 had been taken
    add(g, 1, ['Plain', 'Plain', 'Plain'], 'Prizes')
    g.pass(0)
    assert.equal(g.data.turn.seat, 1)
    g.attack('Stinger GX', 1)
    assert.equal(pile(g, 'Prizes', 0).length, 3)
    assert.equal(pile(g, 'Prizes', 1).length, 3)
    assert.equal(g.data.turn.seat, 0, 'Ann\'s next turn begins after the reset')
    g.attack('Assembly GX')
    assert.equal(g.harm('Naganadel GX', 1), 200, '50 base + 50 for each of the 3 Prize cards now taken')
  },
}

// modern/2153/a — Smog Signals fills the Bench with Koffing before the loss for having no Pokemon is checked.
const smogSignals: Variant = {
  name: 'rule',
  expected: 'Team Rocket\'s Koffing uses Smog Signals to put two Koffing onto the Bench before its Knock Out is completed, so Ann does not lose the game.',
  run: t => {
    const g = driven(CARDS)(t, ["Team Rocket's Koffing"], ['Bash'], {
      b: ['Psychic Energy'],
      deck: ["Team Rocket's Koffing", "Team Rocket's Koffing", 'Plain', 'Plain'],
      bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain', 'Plain'], 'Prizes')
    g.card("Team Rocket's Koffing", 0)!.counters.white = 1 // 60 HP with 10 damage: Bash (50) Knocks it Out
    g.pass(0)
    g.attack('Bash', 1)
    const q = question(g, 0)
    assert.ok(q?.cards, 'Smog Signals asks Ann to search her deck')
    assert.ok(!question(g, 1), 'Bob is not asked')
    assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ["Team Rocket's Koffing", "Team Rocket's Koffing"])
    pickSome(g, 0, 2, "Team Rocket's Koffing")
    answer(g, 0, 'out')
    if (question(g, 0)?.cards) pickSome(g, 0, 1)
    assert.ok(!logs(g).some(l => /has no Pokémon left in play/.test(l)), 'Ann did not lose: the new Koffing arrived first')
    assert.equal(g.data.table.filter(c => c.holder === 0 && !c.on).length, 2, 'two Koffing are now in play')
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'Bob still took his Prize for the Knock Out')
  },
}

// modern/2262/a — Shadowy Concealment reduces the 3 Prizes for Mega Gengar ex even though the
// Ability's card is already in the discard pile when Prizes are taken.
const shadowySelf: Variant = {
  name: 'rule',
  expected: 'Knocking Out the opponent\'s only Mega Gengar ex still takes 2 Prizes instead of 3, even though Mega Gengar ex is in the discard pile.',
  run: t => {
    const g = driven(CARDS)(t, ['Attacker ex', 'Plain'], ['Mega Gengar ex', 'Next'], {
      a: ['Psychic Energy'], b: ['Darkness Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain', 'Plain', 'Plain', 'Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain', 'Plain'], 'Prizes')
    g.card('Mega Gengar ex', 1)!.counters.white = 29 // 350 HP with 290 damage: Smack (60) Knocks it Out
    g.attack('Smack')
    answer(g, 1, 'out')
    assert.equal(pile(g, 'Prizes', 0).length, 4, 'Ann took 2 Prizes, one fewer than the 3 printed for Mega Gengar ex')
    assert.ok(pile(g, 'Discard', 1).includes('Mega Gengar ex'))
    assert.equal(g.slot('Next', 1), 'active')
  },
}

// modern/2200/a — A Pokemon Knocked Out while holding Legacy Energy still counts as Knocked Out,
// even when Legacy Energy means no Prize card is taken.
const legacyRetaliate: Variant = {
  name: 'rule',
  expected: 'Bob\'s Frail is Knocked Out with Legacy Energy attached, so Ann takes no Prize; Terrakion\'s Retaliate still does 90 damage (30 + 60) on Bob\'s next turn.',
  run: t => {
    const g = driven(CARDS)(t, ['Smack'], ['Frail', 'Terrakion'], {
      a: ['Psychic Energy'], b: ['Fighting Energy', 'Legacy Energy'],
      deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain', 'Plain'], 'Prizes')
    g.game.add(1, ['Fighting Energy', 'Fighting Energy'].map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
    g.attack('Smack')
    answer(g, 1, 'out')
    assert.equal(pile(g, 'Prizes', 0).length, 3, 'Legacy Energy reduced the 1-Prize Knock Out to no Prizes')
    assert.ok(pile(g, 'Discard', 1).includes('Frail') && pile(g, 'Discard', 1).includes('Legacy Energy'))
    assert.equal(g.slot('Terrakion', 1), 'active')
    assert.equal(g.data.turn.seat, 1)
    attachFromHand(g, 1, 'Fighting Energy', 'Terrakion', 2)
    g.attack('Retaliate', 1)
    assert.equal(g.harm('Smack', 0), 90, 'Retaliate does 30 + 60 even though no Prize was taken for the Knock Out')
  },
}

// modern/2245/a — A Knock Out counts for Vengeful Fang even when Shadowy Concealment stopped a Prize.
const shadowyVengeful: Variant = {
  name: 'rule',
  expected: 'Ann\'s Darkness Pokemon is Knocked Out by Bob\'s Pokemon ex, Shadowy Concealment means Bob takes no Prize, and next turn Krookodile\'s Vengeful Fang still does 150 damage (30 + 120).',
  run: t => {
    const g = driven(CARDS)(t, ['Darkling', 'Mega Gengar ex', 'Krookodile'], ['Attacker ex'], {
      b: ['Psychic Energy'], hand: ['Fighting Energy', 'Fighting Energy'],
      deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.pass(0)
    g.attack('Smack', 1)
    answer(g, 0, 'out')
    const promote = question(g, 0)
    assert.ok(promote?.cards, 'Ann chooses her new Active Pokemon')
    assert.ok(!question(g, 1), 'Bob does not choose it')
    assert.deepEqual(promote.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Krookodile', 'Mega Gengar ex'])
    pickCards(g, 0, ['Krookodile'])
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'Shadowy Concealment kept Bob from taking a Prize')
    assert.equal(g.data.turn.seat, 0)
    attachFromHand(g, 0, 'Fighting Energy', 'Krookodile', 2)
    g.attack('Vengeful Fang')
    assert.equal(g.harm('Attacker ex', 1), 150, 'the Knock Out still counts for Vengeful Fang')
    assert.equal(pile(g, 'Prizes', 1).length, 2)
  },
}

// modern/2246/a — Sinister Surge may Knock Out your own Benched Pokemon; the opponent takes the Prize.
const surgeKO: Variant = {
  name: 'ko',
  expected: 'Sinister Surge puts 2 damage counters on Ann\'s Benched Pokemon with 20 HP left, Knocking it Out, and Bob takes a Prize for it.',
  run: t => {
    const g = driven(CARDS)(t, ['Toxtricity', 'Tiny'], ['Plain'], { deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.card('Tiny', 0)!.counters.white = 1 // 30 HP with 10 damage: 20 HP left
    g.use('Toxtricity')
    pickCards(g, 0, ['Tiny'])
    if (question(g, 0)?.choices.some(c => c.port === 'out')) answer(g, 0, 'out')
    assert.ok(!g.card('Tiny', 0), 'the Benched Pokemon was Knocked Out by the Ability')
    assert.equal(pile(g, 'Prizes', 1).length, 1, 'Bob took the Prize for Ann\'s own Benched Knock Out')
  },
}
const surgeSurvives: Variant = {
  name: 'survives',
  expected: 'Sinister Surge on Ann\'s Benched Pokemon with 30 HP left leaves it with 20 HP and does not give Bob a Prize.',
  run: t => {
    const g = driven(CARDS)(t, ['Toxtricity', 'Tiny'], ['Plain'], { deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.use('Toxtricity')
    pickCards(g, 0, ['Tiny'])
    assert.equal(g.card('Tiny', 0)?.counters.white, 2, 'Tiny took two damage counters')
    assert.equal(pile(g, 'Prizes', 1).length, 2, 'no Knock Out means no Prize')
  },
}

// modern/2307/a — Infinite Shadow sends the Knocked Out Gengar to the hand, and the opponent still takes a Prize.
const infiniteShadowPrize: Variant = {
  name: 'rule',
  expected: 'When Gengar is Knocked Out by an attack, it goes to Ann\'s hand instead of the discard pile and Bob still takes a Prize card.',
  run: t => {
    const g = driven(CARDS)(t, ['Gengar', 'Plain'], ['Bash'], { b: ['Psychic Energy'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain') })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    g.card('Gengar', 0)!.counters.white = 9 // 100 HP with 90 damage: Bash (50) Knocks it Out
    g.pass(0)
    g.attack('Bash', 1)
    if (question(g, 0) || question(g, 1)) finish(g)
    assert.ok(pile(g, HAND, 0).includes('Gengar'), 'Gengar went into Ann\'s hand')
    assert.ok(!pile(g, 'Discard', 0).includes('Gengar'))
    assert.equal(pile(g, 'Prizes', 1).length, 1, 'Bob still took a Prize for the Knock Out')
  },
}

// modern/2308/a — Infinite Shadow also brings the Basic and Stage 1 cards under Gengar into the hand.
const infiniteShadowUnder: Variant = {
  name: 'rule',
  expected: 'When a Stage 2 Gengar is Knocked Out, Infinite Shadow puts Gengar, Haunter and Gastly from under it into the owner\'s hand.',
  run: t => {
    const g = driven(CARDS)(t, ['Gastly', 'Plain'], ['Bash'], {
      b: ['Psychic Energy'], hand: ['Haunter', 'Gengar'], deck: Array(10).fill('Plain'), bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    const haunter = g.a.hand().find(c => c.front.name === 'Haunter')!.id
    g.a.do({ do: 'evolve', id: haunter, on: g.card('Gastly', 0)!.id })
    const inPlay = g.data.table.find(c => c.holder === 0 && !c.on && g.data.prints[c.print].name === 'Haunter')!
    inPlay.since = 2 // evolved in an earlier turn, so it can evolve again now
    const gengar = g.a.hand().find(c => c.front.name === 'Gengar')!.id
    g.a.do({ do: 'evolve', id: gengar, on: inPlay.id })
    g.card('Gengar', 0)!.counters.white = 9
    g.pass(0)
    g.attack('Bash', 1)
    if (question(g, 0) || question(g, 1)) finish(g)
    const hand = pile(g, HAND, 0)
    assert.ok(hand.includes('Gengar'), 'Gengar is in hand')
    assert.ok(hand.includes('Haunter') && hand.includes('Gastly'), 'the underlying Stage 1 and Basic cards came too')
    assert.deepEqual(pile(g, 'Discard', 0).filter(n => ['Gengar', 'Haunter', 'Gastly'].includes(n)), [])
  },
}

// modern/2243/a — Flygon's Sandy Flapping can be used once when it evolves and again when it is Knocked Out.
const sandyFlapping: Variant = {
  name: 'rule',
  expected: 'Flygon uses Sandy Flapping when it evolves from the hand and uses the same Ability again after being Knocked Out by an attack.',
  run: t => {
    const g = driven(CARDS)(t, ['Vibrava', 'Plain'], ['Basher'], {
      hand: ['Flygon'],
      deck: ['Fighting Energy', 'Fighting Energy', 'Fighting Energy', 'Fighting Energy', 'Plain', 'Plain'],
      bobsDeck: Array(10).fill('Plain'),
    })
    add(g, 0, ['Plain', 'Plain'], 'Prizes')
    add(g, 1, ['Plain', 'Plain'], 'Prizes')
    const flygon = g.a.hand().find(c => c.front.name === 'Flygon')!.id
    g.a.do({ do: 'evolve', id: flygon, on: g.card('Vibrava', 0)!.id })
    const first = question(g, 0)
    assert.ok(first?.choices.some(c => c.port === 'yes'), 'Sandy Flapping is offered on evolving')
    assert.ok(!question(g, 1), 'only Flygon\'s owner is asked')
    answer(g, 0, 'yes')
    const energyQ = question(g, 0)
    assert.ok(energyQ?.cards, 'the Ability searches for Basic Fighting Energy')
    assert.ok(energyQ.cards.filter(c => c.ok).every(c => c.front.name === 'Fighting Energy'))
    pickSome(g, 0, 2, 'Fighting Energy')
    assert.equal(g.on('Plain', 0).filter(n => n === 'Fighting Energy').length, 2)
    g.pass(g.data.turn.seat!)
    g.attack('Bash', 1)
    const second = question(g, 0)
    assert.ok(second?.choices.some(c => c.port === 'yes'), 'Sandy Flapping is offered again on being Knocked Out')
    answer(g, 0, 'yes')
    pickSome(g, 0, 2, 'Fighting Energy')
    const ko = question(g, 0)
    assert.ok(ko?.choices.some(c => c.port === 'out'))
    answer(g, 0, 'out')
    assert.equal(g.on('Plain', 0).filter(n => n === 'Fighting Energy').length, 4, 'both uses attached two Basic Fighting Energy')
    assert.ok(!g.card('Flygon', 0))
  },
}

const scenarios: Scenario[] = [
  { key: 'modern/808/a', variants: [wishfulAll, wishfulNone] },
  { key: 'modern/810/a', variants: [midTurnPrize] },
  { key: 'modern/812/a', variants: [lickBeforeReplacement] },
  { key: 'modern/813/a', variants: [ownKnockOut] },
  { key: 'modern/814/a', variants: [poisonPrize] },
  { key: 'modern/817/a', variants: [prizeBeforePromote] },
  { key: 'modern/818/a', variants: [nextPlayerPromotesFirst] },
  { key: 'modern/819/a', variants: [multiEnemies, ownAndEnemy] },
  { key: 'modern/887/a', variants: [winBeforePoison] },
  { key: 'modern/1522/a', variants: [injectionAfter, injectionWithout] },
  { key: 'modern/619/a', variants: [stingerReset] },
  { key: 'modern/2153/a', variants: [smogSignals] },
  { key: 'modern/2262/a', variants: [shadowySelf] },
  { key: 'modern/2200/a', variants: [legacyRetaliate] },
  { key: 'modern/2245/a', variants: [shadowyVengeful] },
  { key: 'modern/2246/a', variants: [surgeKO, surgeSurvives] },
  { key: 'modern/2307/a', variants: [infiniteShadowPrize] },
  { key: 'modern/2308/a', variants: [infiniteShadowUnder] },
  { key: 'modern/2243/a', variants: [sandyFlapping] },
]

export default scenarios
