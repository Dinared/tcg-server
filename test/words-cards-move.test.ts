import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { BENCH } from './course.ts'
import { match as duel } from './duel.ts'
import { readAttacks, readPokemon } from '../plugins/pokemon/text.ts'
import { planned, playable } from '../plugins/pokemon/play.ts'

const mon = (Text = '[C] Nudge: 20 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more })
const item = (Text: string) => ({ Stage: 'Trainer - Item', Text })
const supporter = (Text: string) => ({ Stage: 'Trainer - Supporter', Text })
const tool = (Text = 'Nothing.') => ({ Stage: 'Trainer - Item - Pokemon Tool', Text })
const energy = (Type = 'Fire') => ({ Stage: 'Energy', Text: Type === 'Water' ? 'Provides [W].' : 'Provides [R].' })
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Zed: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(undefined, { HP: '80', Type: 'Grass' }), Spore: mon(undefined, { Type: 'Grass' }), Bonus: supporter('Draw 2 cards.'), Bonus1: supporter('Draw a card.'),
  'Fire Energy': energy(), 'Water Energy': energy('Water'), 'Twin Energy': { Stage: 'Energy - Special', Text: 'Provides [C][C].' }, Tool: tool(),
  'Ultra One': { Stage: 'Basic (Ultra Beast)', HP: '100', Type: 'Psychic', Text: '[C] Nudge: 10 damage.' },
  'Ultra Two': { Stage: 'Basic (Ultra Beast)', HP: '100', Type: 'Psychic', Text: '[C] Nudge: 10 damage.' },
  PrizesFromHand: supporter("Look at your face-down Prize cards and put 1 of them into your hand. Then, shuffle this PrizesFromHand into your remaining Prize cards and put them back face down. If you didn't play this PrizesFromHand from your hand, it does nothing."),
  PrizeBasic: item("Look at your face-down Prize cards. You may reveal a Basic Pokemon you find there, put it into your hand, and put this PrizeBasic in its place as a face-down Prize card. (If you don't reveal a Basic Pokemon, put this card in the discard pile.) Then, shuffle your face-down Prize cards."),
  PrizeBeast: item("Look at your face-down Prize cards. You may reveal an Ultra Beast card you find there, put it into your hand, and put this PrizeBeast in its place. (If you don't reveal an Ultra Beast card, put this card in the discard pile.) Then, shuffle your face-down Prize cards."),
  BenchPrize: mon("Ability: Prize Peek. Once during your turn, when you put BenchPrize from your hand onto your Bench, you may look at all of your face-down Prize cards. If you do, you may choose 1 Pokemon you find there, show it to your opponent, and put it into your hand. Then, choose 1 card in your hand and put it as a Prize card face down. | [C] Nudge: 20 damage."),
  FlipTop: item('Flip a coin. If heads, put all cards in your hand on top of your deck. Then, search your deck for any 1 card and put it into your hand. Shuffle your deck afterward.'),
  BorrowSupport: mon('[C] Borrow Move: Choose a Supporter card from your discard pile and use the effect of that card as the effect of this attack. | [C] Nudge: 10 damage.'),
  Mischief: mon("[C] Mischief: Flip a coin. If heads, choose a card from your opponent's discard pile and put it on top of their deck."),
  HandOver: mon("[C] Hand Over: 30 damage. You may search your opponent's discard pile for any 1 card, show it to your opponent, and put it on top of their deck."),
  DigTwo: mon("[C] Dig Two: Discard the top card of your deck, and if that card is a Pokemon that doesn't have a Rule Box, choose 1 of its attacks and use it as this attack."),
  GrabSupporter: mon('[C] Grab Supporter: Discard the top card of your deck, and if that card is a Supporter card, use the effect of that card as the effect of this attack.'),
  Borrowed: mon('[C] Zing: 70 damage.'), Zinger: mon('[C] Zing2: 40 damage.'), Tagged: mon('[C] Big: 90 damage.', { Stage: 'Basic (GX)' }),
  Hitter: mon('[C] Smack: 120 damage.', { HP: '200' }),
  ReturnKO: mon("Ability: Back Home. If this Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, put it into your hand instead of the discard pile. (Discard all attached cards.) | [C] Nudge: 10 damage.", { HP: '100' }),
  ReturnKO2: mon("Ability: Back Hand. If this Pokemon is Knocked Out by damage from an opponent's attack, put it into your hand instead of the discard pile. (Discard all cards attached to it.) | [C] Nudge: 10 damage.", { HP: '100' }),
  FetchKO: mon('Ability: Gather. When this Pokemon is Knocked Out, search your deck for up to 2 Spore and put them onto your Bench. Then, shuffle your deck. | [C] Nudge: 10 damage.', { HP: '100' }),
  Diver: mon("Ability: Water Grab. When 1 of your [W] Pokemon is Knocked Out by damage from an attack from your opponent's Pokemon, you may put all Basic [W] Energy attached to that Pokemon into your hand instead of the discard pile. | [C] Nudge: 10 damage.", { HP: '100', Type: 'Water' }),
  Fade: mon('[R] Withdraw: 20 damage. Return this Pokemon and all Energy cards attached to it to your hand. (Discard all other cards attached to this Pokemon.)'),
  FadeBasic: mon('[C] Scoot: 20 damage. Return this Pokemon and all basic Energy cards attached to it to your hand. If you have no Benched Pokemon, this attack does nothing.'),
  Anchor: mon(),
  LookDeck: item("Your opponent reveals their hand. If they do, look at the top card of your opponent's deck."),
}

function match(t: TestContext, opts: { anns?: string[]; bobs?: string[]; on?: { a?: string[]; b?: string[] }; hand?: string[]; coins?: boolean[] } = {}) {
  const g = duel(t, CARDS, opts.anns ?? ['Plain'], opts.bobs ?? ['Zed'], opts.on ?? {}, opts.hand ?? []), { game } = g.room, { rules } = game
  let flips = 0; const coins = opts.coins ?? [true]; game.coin = () => coins[Math.min(flips++, coins.length - 1)]
  const v = (seat = 0) => (seat ? g.b : g.a)
  const add = (names: string[], seat = 0, zone = rules.deck!) => game.add(seat, names.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), zone, 'x')
  const pile = (zone: string, seat = 0) => (g.data.seats[seat].piles[zone] ?? []).map(c => g.data.prints[c.print].name)
  const raw = (zone: string, seat = 0) => g.data.seats[seat].piles[zone] ?? []
  const hand = (seat = 0) => pile(HAND, seat).toSorted()
  const q = (seat = 0) => g.q(v(seat)) ?? undefined
  const play = (name: string, seat = 0) => g.put(v(seat), name, 1.32 + seat * 5, -0.72, true)
  const bench = (name: string, seat = 0) => g.put(v(seat), name, BENCH[0] + seat * 5, BENCH[1], true)
  const pick = (names: string[], seat = 0) => {
    const qq = q(seat); assert.ok(qq?.cards, `nothing to pick ${names.join(', ')} from`)
    const ids: string[] = []
    for (const n of names) { const c: { id: string; ok: boolean; front: { name: string } } | undefined = qq.cards.find(o => o.ok && o.front.name === n && !ids.includes(o.id)); assert.ok(c, `${n} cannot be chosen among ${qq.cards.filter(o => o.ok).map(o => o.front.name).join(', ')}`); ids.push(c.id) }
    v(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids })
  }
  const pickDone = (seat = 0) => { const qq = q(seat); assert.ok(qq?.cards, 'no card question'); v(seat).do({ do: 'answer', step: qq.step, port: 'pick', ids: [] }) }
  const answer = (port = 'pick', value?: number, seat = 0) => {
    const qq = q(seat); assert.ok(qq, `no question for seat ${seat}`)
    assert.ok(qq.choices.some(c => c.port === port), `no ${port} among ${qq.choices.map(c => c.port)}`)
    v(seat).do({ do: 'answer', step: qq.step, port, ...(value === undefined ? {} : { value }) })
  }
  const attack = (name: string, seat = 0) => {
    const vv = v(seat); vv.do({ do: 'allow' }); vv.do({ do: 'attack' })
    const qq = q(seat); assert.ok(qq, 'no attack question')
    const c = qq.choices.find(o => o.port === 'attack' && o.label.startsWith(name)); assert.ok(c, `${name} is not offered among ${qq.choices.map(o => o.label)}`)
    vv.do({ do: 'answer', step: qq.step, port: 'attack', value: c.value })
  }
  const turn = (seat: number) => { if (g.data.turn.seat === seat) return; v(g.data.turn.seat ?? 0).do({ do: 'turnto', by: 1 }); assert.equal(g.data.turn.seat, seat) }
  const attached = (name: string, seat = 0) => { const c = g.card(name, seat); return c ? g.data.table.filter(q => q.on === c.id).map(q => g.data.prints[q.print].name).toSorted() : [] }
  const logs = (seat = 0) => v(seat).got.flatMap(m => (m.t === 'log' ? m.lines : [])).map(l => `${l.name} ${l.text}`).join('\n')
  const settle = (limit = 30) => {
    for (let i = 0; i < limit; i++) {
      const seat = q(0) ? 0 : q(1) ? 1 : -1; if (seat < 0) return
      const vv = v(seat), qq = q(seat)!
      if (qq.cards) {
        const ok = qq.cards.filter(c => c.ok); const ids = ok.length ? [ok[0].id] : []
        vv.do({ do: 'answer', step: qq.step, port: 'pick', ids })
      } else {
        const c = qq.choices.find(c => c.port === 'yes') ?? qq.choices[0]
        vv.do({ do: 'answer', step: qq.step, port: c.port, ...(c.value === undefined ? {} : { value: c.value }) })
      }
    }
    assert.fail('the game kept asking questions')
  }
  return { ...g, game, rules, v, add, pile, raw, hand, q, play, bench, pick, pickDone, answer, attack, turn, attached, logs, settle }
}

test('the invented cards for moving cards are read', () => {
  for (const name of ['PrizesFromHand', 'PrizeBasic', 'PrizeBeast', 'FlipTop', 'LookDeck']) {
    const lines = readPokemon({ name, text: CARDS[name].Text }); assert.ok(lines.every(l => l.kind !== 'manual'), `${name} is manual: ${JSON.stringify(lines)}`)
    assert.ok(playable(lines), `${name} is not playable`)
  }
  for (const name of ['BenchPrize', 'BorrowSupport', 'Mischief', 'HandOver', 'DigTwo', 'GrabSupporter', 'Hitter', 'ReturnKO', 'ReturnKO2', 'FetchKO', 'Diver', 'Fade', 'FadeBasic']) {
    const card = { name, text: CARDS[name].Text, hp: CARDS[name].HP }; assert.ok(readPokemon(card).every(l => l.kind !== 'manual'), `${name} is manual: ${JSON.stringify(readPokemon(card))}`)
    assert.ok(readAttacks(card).every(a => planned(a).whole), `${name} has an attack that is not whole`)
  }
})

test('Prize cards looked at are taken privately, and the Supporter then joins the remaining Prizes face down', t => {
  const g = match(t, { hand: ['PrizesFromHand'] })
  g.add(['Plain', 'Seed', 'Zed'], 0, 'Prizes')
  g.play('PrizesFromHand')
  assert.ok(g.q()?.cards && g.q()!.cards!.every(c => !c.ok), 'the acting player sees the Prizes face down')
  assert.equal(g.q(1), undefined, 'the opponent does not see them')
  g.pickDone()
  assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Plain', 'Seed', 'Zed'])
  assert.equal(g.q(1), undefined)
  g.pick(['Seed'])
  assert.ok(!g.q())
  assert.deepEqual(g.hand(), ['Seed'])
  assert.deepEqual(g.pile('Prizes').toSorted(), ['Plain', 'PrizesFromHand', 'Zed'])
  assert.deepEqual(g.pile('Discard'), [])
  assert.ok(g.raw('Prizes').every(c => !c.up), 'the Prizes lie face down again')
  assert.doesNotMatch(g.logs(1), /Plain|Seed|Zed/)
  assert.match(g.logs(0), /Prize/i)
})

test('a Supporter used by an attack was not played from the hand and does nothing', t => {
  const h = match(t, { anns: ['BorrowSupport'], bobs: ['Zed'], on: { a: ['Fire Energy'] } })
  h.add(['PrizesFromHand'], 0, 'Discard'); h.add(['Plain', 'Seed'], 0, 'Prizes')
  h.attack('Borrow Move')
  assert.ok(!h.q(), 'there is nothing to take from the Prizes')
  assert.deepEqual(h.hand(), [])
  assert.deepEqual(h.pile('Prizes').toSorted(), ['Plain', 'Seed'])
  assert.ok(h.pile('Discard').includes('PrizesFromHand'))
  assert.doesNotMatch(h.logs(1), /Plain|Seed/)
})

test('a Basic Pokemon revealed from the Prizes replaces it with the Item, or the Item is discarded', t => {
  const g = match(t, { hand: ['PrizeBasic'] })
  g.add(['Plain', 'Bonus', 'Seed'], 0, 'Prizes')
  g.play('PrizeBasic')
  assert.ok(g.q()?.cards && g.q()!.cards!.every(c => !c.ok)); assert.equal(g.q(1), undefined)
  assert.doesNotMatch(g.logs(1), /Plain|Bonus|Seed/)
  g.pickDone()
  assert.ok(g.q()?.choices.some(c => c.port === 'yes')); assert.equal(g.q(1), undefined)
  g.answer('yes')
  assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Plain', 'Seed'], 'only Basic Pokemon are offered')
  assert.equal(g.q(1), undefined)
  g.pick(['Seed'])
  assert.ok(!g.q())
  assert.deepEqual(g.hand(), ['Seed'])
  assert.deepEqual(g.pile('Prizes').toSorted(), ['Bonus', 'Plain', 'PrizeBasic'])
  assert.ok(g.raw('Prizes').every(c => !c.up))
  assert.match(g.logs(1), /Seed/, 'the chosen card is revealed')
  assert.doesNotMatch(g.logs(1), /Plain|Bonus|Zed/)

  const none = match(t, { hand: ['PrizeBasic'] })
  none.add(['Bonus'], 0, 'Prizes'); none.play('PrizeBasic'); none.pickDone(); none.answer('yes')
  assert.ok(!none.q(), 'there is no Basic Pokemon to reveal')
  assert.deepEqual(none.hand(), []); assert.deepEqual(none.pile('Prizes'), ['Bonus']); assert.deepEqual(none.pile('Discard'), ['PrizeBasic'])

  const faceUp = match(t, { hand: ['PrizeBasic'] })
  faceUp.add(['Seed'], 0, 'Prizes'); faceUp.raw('Prizes')[0].up = true
  faceUp.play('PrizeBasic'); faceUp.pickDone(); faceUp.answer('yes')
  assert.ok(!faceUp.q(), 'a face-up Prize is not a face-down Prize card')
  assert.deepEqual(faceUp.hand(), []); assert.deepEqual(faceUp.pile('Prizes'), ['Seed']); assert.deepEqual(faceUp.pile('Discard'), ['PrizeBasic'])
})

test('an Ultra Beast revealed from the Prizes is taken and replaced, and a declined reveal discards the Item', t => {
  const g = match(t, { hand: ['PrizeBeast'] })
  g.add(['Plain', 'Ultra One', 'Ultra Two'], 0, 'Prizes')
  g.play('PrizeBeast'); g.pickDone(); g.answer('yes')
  assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Ultra One', 'Ultra Two'], 'only Ultra Beast cards are offered')
  assert.equal(g.q(1), undefined)
  g.pick(['Ultra One'])
  assert.ok(!g.q()); assert.deepEqual(g.hand(), ['Ultra One']); assert.deepEqual(g.pile('Prizes').toSorted(), ['Plain', 'PrizeBeast', 'Ultra Two'])
  assert.ok(g.raw('Prizes').every(c => !c.up))
  assert.match(g.logs(1), /Ultra One/); assert.doesNotMatch(g.logs(1), /Plain|Ultra Two/)

  const h = match(t, { hand: ['PrizeBeast'] })
  h.add(['Ultra One'], 0, 'Prizes'); h.play('PrizeBeast'); h.pickDone(); h.answer('no')
  assert.ok(!h.q()); assert.deepEqual(h.hand(), []); assert.deepEqual(h.pile('Prizes'), ['Ultra One']); assert.deepEqual(h.pile('Discard'), ['PrizeBeast'])
})

test('a Bench Ability looks at all Prizes, takes a revealed Pokemon, and puts a hand card back face down', t => {
  const g = match(t, { hand: ['BenchPrize', 'Zed', 'Bonus'] })
  g.add(['Plain', 'Bonus', 'Seed'], 0, 'Prizes')
  g.bench('BenchPrize')
  assert.ok(g.q()?.choices.some(c => c.port === 'yes')); assert.equal(g.q(1), undefined)
  g.answer('yes')
  assert.ok(g.q()?.cards && g.q()!.cards!.every(c => !c.ok), 'the acting player looks at the Prizes'); assert.equal(g.q(1), undefined)
  g.pickDone()
  assert.ok(g.q()?.choices.some(c => c.port === 'yes'))
  g.answer('yes')
  assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Plain', 'Seed'], 'only Pokemon in the Prizes can be chosen')
  assert.equal(g.q(1), undefined)
  g.pick(['Seed'])
  g.pick(['Zed'])
  assert.ok(!g.q())
  assert.deepEqual(g.hand(), ['Bonus', 'Seed'])
  assert.deepEqual(g.pile('Prizes').toSorted(), ['Bonus', 'Plain', 'Zed'])
  assert.equal(g.slot('BenchPrize'), 'bench')
  assert.ok(g.raw('Prizes').every(c => !c.up))
  assert.match(g.logs(1), /Seed/); assert.doesNotMatch(g.logs(1), /Plain|Bonus|Zed/)

  const no = match(t, { hand: ['BenchPrize'] })
  no.add(['Plain', 'Seed'], 0, 'Prizes'); no.bench('BenchPrize')
  assert.ok(no.q()?.choices.some(c => c.port === 'yes')); no.answer('no')
  assert.ok(!no.q()); assert.deepEqual(no.pile('Prizes').toSorted(), ['Plain', 'Seed']); assert.deepEqual(no.hand(), [])
})

test('all cards in the hand go on top of the deck, then one is searched privately and the deck is shuffled', t => {
  const g = match(t, { hand: ['FlipTop', 'Bonus', 'Zed'] })
  g.add(['Seed'], 0)
  g.play('FlipTop')
  assert.deepEqual(g.q()?.cards?.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Bonus', 'Seed', 'Zed'])
  assert.equal(g.q(1), undefined)
  g.pick(['Seed'])
  assert.ok(!g.q())
  assert.deepEqual(g.hand(), ['Seed'])
  assert.deepEqual(g.pile('Deck').toSorted(), ['Bonus', 'Zed'], 'the searched card left the deck, and the hand cards stayed in it')
  assert.deepEqual(g.pile('Discard'), ['FlipTop'])
  assert.doesNotMatch(g.logs(1), /Bonus|Seed|Zed/)

  const tails = match(t, { hand: ['FlipTop', 'Bonus', 'Zed'], coins: [false] })
  tails.add(['Seed'], 0); tails.play('FlipTop')
  assert.ok(!tails.q()); assert.deepEqual(tails.hand(), ['Bonus', 'Zed']); assert.deepEqual(tails.pile('Deck'), ['Seed']); assert.deepEqual(tails.pile('Discard'), ['FlipTop'])

  const empty = match(t, { hand: ['FlipTop'] })
  empty.play('FlipTop')
  assert.ok(!empty.q(), 'an empty deck has nothing to search for')
  assert.deepEqual(empty.hand(), []); assert.deepEqual(empty.pile('Deck'), []); assert.deepEqual(empty.pile('Discard'), ['FlipTop'])
})

test('a card of the discard pile of the opponent goes on top of their deck, by choice or by search', t => {
  const g = match(t, { anns: ['Mischief'] })
  g.add(['Bonus', 'Seed'], 1, 'Discard'); g.attack('Mischief')
  assert.equal(g.q(1), undefined, 'only the acting player chooses')
  g.pick(['Bonus'])
  assert.ok(!g.q()); assert.deepEqual(g.hand(1), ['Bonus'], 'the top card is drawn at the start of the next turn'); assert.deepEqual(g.pile('Discard', 1), ['Seed'])

  const tails = match(t, { anns: ['Mischief'], coins: [false] })
  tails.add(['Bonus', 'Seed'], 1, 'Discard'); tails.attack('Mischief')
  assert.ok(!tails.q()); assert.deepEqual(tails.hand(1), []); assert.deepEqual(tails.pile('Discard', 1).toSorted(), ['Bonus', 'Seed'])

  const empty = match(t, { anns: ['Mischief'] })
  empty.attack('Mischief'); assert.ok(!empty.q())

  const serve = match(t, { anns: ['HandOver'] })
  serve.add(['Bonus', 'Seed'], 1, 'Discard'); serve.attack('Hand Over')
  assert.equal(serve.harm('Zed'), 30)
  assert.equal(serve.q(1), undefined); serve.answer('yes'); serve.pick(['Seed'])
  assert.ok(!serve.q()); assert.deepEqual(serve.hand(1), ['Seed']); assert.deepEqual(serve.pile('Discard', 1), ['Bonus'])
  assert.match(serve.logs(1), /Seed/, 'the searched card is shown to the opponent')

  const no = match(t, { anns: ['HandOver'] })
  no.add(['Bonus'], 1, 'Discard'); no.attack('Hand Over'); no.answer('no')
  assert.ok(!no.q()); assert.deepEqual(no.hand(1), []); assert.deepEqual(no.pile('Discard', 1), ['Bonus'])
})

test('the milled top card of the deck and only that card is copied or used', t => {
  const g = match(t, { anns: ['DigTwo'], on: { a: ['Fire Energy'] } })
  g.add(['Borrowed'], 0, 'Discard'); g.add(['Zinger'], 0)
  g.attack('Dig Two')
  assert.ok(!g.q()); assert.equal(g.harm('Zed'), 40); assert.deepEqual(g.pile('Discard').toSorted(), ['Borrowed', 'Zinger'])

  const wrong = match(t, { anns: ['DigTwo'], on: { a: ['Fire Energy'] } })
  wrong.add(['Borrowed'], 0, 'Discard'); wrong.add(['Tagged'], 0)
  wrong.attack('Dig Two')
  assert.ok(!wrong.q()); assert.equal(wrong.harm('Zed'), 0, 'the older card in the discard pile is not used'); assert.deepEqual(wrong.pile('Discard').toSorted(), ['Borrowed', 'Tagged'])

  const sup = match(t, { anns: ['GrabSupporter'], on: { a: ['Fire Energy'] } })
  sup.add(['Bonus'], 0, 'Discard'); sup.add(['Plain', 'Seed', 'Bonus1'], 0)
  sup.attack('Grab Supporter')
  assert.ok(!sup.q()); assert.equal(sup.hand().length, 1, 'Draw a card was used, not Draw 2 cards'); assert.equal(sup.pile('Deck').length, 1); assert.deepEqual(sup.pile('Discard').toSorted(), ['Bonus', 'Bonus1'])

  const wrongSup = match(t, { anns: ['GrabSupporter'], on: { a: ['Fire Energy'] } })
  wrongSup.add(['Bonus'], 0, 'Discard'); wrongSup.add(['Plain'], 0)
  wrongSup.attack('Grab Supporter')
  assert.ok(!wrongSup.q()); assert.deepEqual(wrongSup.hand(), []); assert.deepEqual(wrongSup.pile('Discard').toSorted(), ['Bonus', 'Plain'])

  const guarded = match(t, { anns: ['GrabSupporter'], on: { a: ['Fire Energy'] } })
  guarded.add(['PrizesFromHand'], 0); guarded.add(['Plain', 'Seed'], 0, 'Prizes')
  guarded.attack('Grab Supporter')
  assert.ok(!guarded.q()); assert.deepEqual(guarded.hand(), []); assert.deepEqual(guarded.pile('Prizes').toSorted(), ['Plain', 'Seed']); assert.deepEqual(guarded.pile('Discard'), ['PrizesFromHand'])
})

test('a Pokemon that goes to the hand instead of the discard pile discards what was attached to it', t => {
  for (const name of ['ReturnKO', 'ReturnKO2']) {
    const g = match(t, { anns: [name, 'Anchor'], bobs: ['Hitter'], on: { a: ['Fire Energy', 'Tool'], b: ['Fire Energy'] } })
    g.add(['Plain'], 0, 'Prizes'); g.add(['Seed'], 1, 'Prizes')
    g.turn(1); g.attack('Smack', 1); g.settle()
    assert.ok(g.hand().includes(name), `${name} is in the hand`)
    assert.ok(!g.card(name)); assert.ok(g.card('Anchor'))
    assert.ok(g.pile('Discard').includes('Fire Energy') && g.pile('Discard').includes('Tool'))
    assert.deepEqual(g.hand(1), ['Seed'], 'the Prize for the Knock Out was still taken')
    assert.deepEqual(g.pile('Prizes'), ['Plain'])
  }
})

test('when this Pokemon is Knocked Out, a search finds up to two named cards for the Bench', t => {
  const g = match(t, { anns: ['FetchKO', 'Anchor'], bobs: ['Hitter'], on: { b: ['Fire Energy'] } })
  g.add(['Spore', 'Spore', 'Plain'], 0)
  g.turn(1); g.attack('Smack', 1)
  const qq = g.q(0); assert.ok(qq?.cards)
  assert.deepEqual(qq.cards.filter(c => c.ok).map(c => c.front.name).toSorted(), ['Spore', 'Spore'])
  g.pick(['Spore', 'Spore'])
  g.settle()
  assert.equal(g.data.table.filter(c => c.holder === 0 && !c.on && g.data.prints[c.print].name === 'Spore').length, 2)
  assert.ok(!g.card('FetchKO')); assert.ok(g.pile('Discard').includes('FetchKO'))
  assert.ok(!g.pile('Deck').includes('Spore') && !g.hand().includes('Spore'))
})

test('Basic Energy attached to a Water Pokemon is caught in the hand when it is Knocked Out', t => {
  for (const use of [true, false]) {
    const g = match(t, { anns: ['Diver', 'Anchor'], bobs: ['Hitter'], on: { a: ['Water Energy', 'Fire Energy', 'Twin Energy'], b: ['Fire Energy'] } })
    g.turn(1); g.attack('Smack', 1)
    const qq = g.q(0); assert.ok(qq?.choices.some(c => c.port === 'yes')); assert.equal(g.q(1), undefined)
    g.answer(use ? 'yes' : 'no', undefined, 0)
    g.settle()
    assert.equal(g.hand().includes('Water Energy'), use)
    assert.ok(!g.hand().includes('Fire Energy') && !g.hand().includes('Twin Energy'))
    assert.ok(g.pile('Discard').includes('Diver') && g.pile('Discard').includes('Fire Energy') && g.pile('Discard').includes('Twin Energy'))
    if (!use) assert.ok(g.pile('Discard').includes('Water Energy'))
  }
})

test('returning this Pokemon to the hand brings attached Energy along and discards other cards', t => {
  const g = match(t, { anns: ['Fade'], bobs: ['Zed'], on: { a: ['Fire Energy', 'Twin Energy', 'Tool'] } })
  g.attack('Withdraw')
  assert.ok(!g.q()); assert.equal(g.harm('Zed'), 20)
  assert.deepEqual(g.hand(), ['Fade', 'Fire Energy', 'Twin Energy'].toSorted())
  assert.deepEqual(g.pile('Discard'), ['Tool']); assert.ok(!g.card('Fade'))
})

test('returning this Pokemon and its basic Energy does nothing without a Benched Pokemon', t => {
  const g = match(t, { anns: ['FadeBasic'], bobs: ['Zed'], on: { a: ['Fire Energy', 'Water Energy', 'Twin Energy', 'Tool'] } })
  g.attack('Scoot')
  assert.ok(!g.q()); assert.equal(g.harm('Zed'), 0)
  assert.ok(g.card('FadeBasic')); assert.deepEqual(g.attached('FadeBasic'), ['Fire Energy', 'Tool', 'Twin Energy', 'Water Energy'])
  assert.deepEqual(g.pile('Discard'), [])

  const h = match(t, { anns: ['FadeBasic', 'Anchor'], bobs: ['Zed'], on: { a: ['Fire Energy', 'Water Energy', 'Twin Energy', 'Tool'] } })
  h.attack('Scoot')
  assert.ok(!h.q()); assert.equal(h.harm('Zed'), 20)
  assert.deepEqual(h.hand(), ['FadeBasic', 'Fire Energy', 'Water Energy'].toSorted())
  assert.deepEqual(h.pile('Discard').toSorted(), ['Tool', 'Twin Energy'])
})

test("the opponent reveals their hand, and only then does the player look at the top card of the opponent's deck", t => {
  const g = match(t, { hand: ['LookDeck'] })
  g.add(['Bonus'], 1, HAND); g.add(['Seed'], 1)
  g.play('LookDeck')
  assert.ok(g.q()?.cards?.some(c => c.front.name === 'Seed' && !c.ok), 'the acting player may look at the top card')
  assert.equal(g.q(1), undefined, 'the opponent is not asked about it')
  assert.match(g.logs(1), /Bonus/, 'the hand was revealed')
  assert.doesNotMatch(g.logs(0), /Seed/); assert.doesNotMatch(g.logs(1), /Seed/)
  g.pickDone()
  assert.ok(!g.q()); assert.deepEqual(g.hand(1), ['Bonus']); assert.deepEqual(g.pile('Deck', 1), ['Seed'])
})
