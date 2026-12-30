import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { match } from './duel.ts'

const wording = "Ability: Vital Dance. All of your Pokemon in play get +40 HP. The effect of Vital Dance doesn't stack."
const cards = {
  Singer: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: `${wording} | [C] Tap: 10 damage.` },
  Target: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: '[C] Tap: 10 damage.' },
  Striker: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: '[C] Hit: 150 damage.' },
  Panic: { Stage: 'Trainer - Pokemon Tool', Text: "Prevent all damage done to the Pokemon this card is attached to by attacks from your opponent's Pokemon that have 40 HP or less remaining." },
  Enigma: { Stage: 'Basic', HP: '100', Type: 'Fire', Text: 'Poke-Power: Puzzle. Once during your turn (before your attack), if Enigma is on your Bench, you may choose a Pokemon in your hand and put it face down. Your opponent guesses a type of that Pokemon. Reveal that card. If your opponent guessed wrong, draw a card. Then, put that card back into your hand.' },
  'Fire Energy': { Stage: 'Energy' },
}

test('all of your Pokemon in play gain HP, without stacking the same Ability', () => {
  const line = readPokemon({ name: 'Singer', hp: '100', text: wording })[0]
  assert.equal(line.kind, 'ability')
  if (line.kind === 'ability') {
    assert.deepEqual(line.always, { rule: 'hp changes', on: { side: 'you' }, n: 40 })
    assert.equal(line.oncePerName, true)
  }
})

test('the HP bonus applies once even with two copies in play', t => {
  const g = match(t, cards, ['Target', 'Singer', 'Singer'], ['Target'], { a: ['Fire Energy'], b: ['Panic'] })
  g.card('Target').counters.white = 13
  g.hit()
  assert.equal(g.harm('Target', 1), 0, '130 damage leaves 10 HP after one bonus, so the Tool prevents damage')
})

test('the hand type guess is optional and draws only on an incorrect completed guess', () => {
  const line = readPokemon({ name: 'Enigma', hp: '100', text: 'Poke-Power: Puzzle. Once during your turn (before your attack), if Enigma is on your Bench, you may choose a Pokemon in your hand and put it face down. Your opponent guesses a type of that Pokemon. Reveal that card. If your opponent guessed wrong, draw a card. Then, put that card back into your hand.' })[0]
  assert.equal(line.kind, 'ability')
  if (line.kind === 'ability') assert.deepEqual(line.steps, [{ do: 'may', steps: [{ do: 'guess hand', what: 'type' }, { do: 'if', test: { both: [{ did: true }, { not: { guessed: true } }] }, steps: [{ do: 'draw', n: 1 }] }] }])
})

test('the opponent guesses the hidden card type, and an incorrect guess draws', t => {
  for (const correct of [true, false]) {
    const g = match(t, cards, ['Target', 'Enigma'], ['Target'], {}, ['Singer'])
    g.room.game.add(0, [{ plugin: 'pokemon', name: 'Striker', set: '', faces: ['x'], fields: cards.Striker }], 'Deck', 'x')
    g.a.do({ do: 'ability', id: g.card('Enigma').id })
    g.answer(g.a)
    if (g.q() && !g.q()?.cards) g.answer(g.a)
    g.pick('Singer')
    const q = g.q(g.b)!; assert.ok(q, 'opponent guesses')
    const choice = q.choices.find(c => c.label === (correct ? 'Fire' : 'Water'))!
    assert.ok(choice); g.b.do({ do: 'answer', step: q.step, port: choice.port, value: choice.value })
    assert.equal(g.a.hand().some(c => c.front.name === 'Striker'), !correct)
    assert.ok(g.a.hand().some(c => c.front.name === 'Singer'))
  }
})

test('an empty hand cannot cause a wrong guess or a draw', t => {
  const g = match(t, cards, ['Target', 'Enigma'], ['Target'])
  g.room.game.add(0, [{ plugin: 'pokemon', name: 'Striker', set: '', faces: ['x'], fields: cards.Striker }], 'Deck', 'x')
  g.a.do({ do: 'ability', id: g.card('Enigma').id })
  for (let i = 0; i < 3 && g.q(); i++) g.answer(g.a)
  assert.equal(g.q(g.b), undefined)
  assert.equal(g.a.hand().length, 0)
})

test('a Pokemon becomes two Energy after being Knocked Out', t => {
  const convert = { Stage: 'Basic', HP: '100', Type: 'Lightning', Text: 'Ability: Spark Change. Once during your turn (before your attack), you may Knock Out this Pokemon and attach it to one of your [L] Pokemon as a Special Energy card. This card provides 2 [L] Energy only while this card is attached to a Pokemon.' }
  const host = { Stage: 'Basic', HP: '200', Type: 'Lightning', Text: '[L][L] Zap: 70 damage.' }
  const g = match(t, { ...cards, Convert: convert, Host: host }, ['Host', 'Convert'], ['Target'])
  g.room.game.add(1, [{ plugin: 'pokemon', name: 'Striker', set: '', faces: ['x'], fields: cards.Striker }], 'Prizes', 'x')
  g.a.do({ do: 'ability', id: g.card('Convert').id })
  if (g.q() && !g.q()?.cards) g.answer(g.a)
  if (g.q() && !g.q()?.cards) g.answer(g.a)
  const q = g.q(); assert.ok(q?.cards)
  assert.deepEqual(q.cards.filter(c => c.ok).map(c => c.front.name), ['Host'], 'the source is excluded')
  g.pick('Host')
  assert.equal(g.card('Convert').on, g.card('Host').id)
  assert.equal(g.data.seats[1].piles.Prizes.length, 0, 'the opponent takes a Prize for the Knock Out')
  g.a.do({ do: 'attack' })
  if (g.q()) g.answer(g.a)
  assert.equal(g.harm('Target', 1), 70, 'the attached card pays two Lightning')
})

test('a maximum HP condition checks all opposing Pokemon and ignores damage', t => {
  const rush = { Stage: 'Basic', HP: '200', Type: 'Fire', Text: "Poke-Body: Rush. If your opponent has any Pokemon in play that has maximum HP of 120 or more, ignore all [C] Energy necessary to use this Pokemon's attacks. | [R][C] Hit: 50 damage." }
  const small = { Stage: 'Basic', HP: '110', Type: 'Fire', Text: '[C] Tap: 10 damage.' }
  const large = { Stage: 'Basic', HP: '120', Type: 'Fire', Text: '[C] Tap: 10 damage.' }
  for (const big of [false, true]) {
    const g = match(t, { ...cards, Rush: rush, Small: small, Large: large }, ['Rush'], big ? ['Small', 'Large'] : ['Small'], { a: ['Fire Energy'] })
    if (big) g.card('Large', 1).counters.white = 5
    g.a.do({ do: 'attack' })
    if (g.q()) g.answer(g.a)
    assert.equal(g.harm('Small', 1), big ? 50 : 0)
  }
})

test('the counter lock prevents moves from either side while it is in play', t => {
  const mover = { Stage: 'Basic', HP: '200', Type: 'Fire', Text: 'Ability: Move. Once during your turn (before your attack), you may move 1 damage counter from 1 of your Pokemon to another of your Pokemon. | [C] Tap: 10 damage.' }
  const lock = { Stage: 'Basic', HP: '200', Type: 'Fire', Text: "Ability: Watch. Damage counters on each Pokemon (both yours and your opponent's) can't be moved to other Pokemon. | [C] Tap: 10 damage." }
  for (const locked of [false, true]) {
    const g = match(t, { ...cards, Mover: mover, Lock: lock }, ['Mover', 'Target'], locked ? ['Lock'] : ['Target'])
    g.card('Mover').counters.white = 1
    g.a.do({ do: 'ability', id: g.card('Mover').id })
    for (let i = 0; i < 5 && g.q(); i++) g.answer(g.a)
    assert.equal(g.harm('Mover', 0), locked ? 10 : 0)
    assert.equal(g.harm('Target', 0), locked ? 0 : 10)
  }
})

test('chosen and flexible converted Energy pay the appropriate types', t => {
  for (const [flexible, fire] of [[false, true], [false, false], [true, true]] as const) {
    const sentence = flexible
      ? 'Once during your turn, you may Knock Out this Pokemon and attach it to 1 of your other Pokemon as a Special Energy card. While this card is attached to a Pokemon, it provides every type of Energy but provides only 2 Energy at a time.'
      : 'At any time during your turn (before your attack), you may Knock Out this Pokemon and attach it to 1 of your other Pokemon. If you do, choose a type of Energy. this Pokemon is now an Energy card (instead of a Pokemon) that provides 2 energy of that type.'
    const convert = { Stage: 'Basic', HP: '100', Type: 'Fire', Text: `Pokemon Power: Convert. ${sentence}` }
    const host = { Stage: 'Basic', HP: '200', Type: 'Fire', Text: flexible ? '[R][W] Zap: 70 damage.' : '[R][R] Zap: 70 damage.' }
    const g = match(t, { ...cards, Convert: convert, Host: host }, ['Host', 'Convert'], ['Target'])
    g.a.do({ do: 'ability', id: g.card('Convert').id })
    while (g.q() && !g.q()?.cards && !g.q()?.choices.some(c => c.port === 'type')) g.answer(g.a)
    g.pick('Host')
    if (!flexible) { const q = g.q()!; const choice = q.choices.find(c => c.label === (fire ? 'Fire' : 'Water'))!; assert.ok(choice); g.a.do({ do: 'answer', step: q.step, port: choice.port, value: choice.value }) }
    g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a)
    assert.equal(g.harm('Target', 1), fire ? 70 : 0)
  }
})

test('damage scales with opposing GX and EX Pokemon', t => {
  const rage = { Stage: 'Basic', HP: '200', Type: 'Fire', Text: "Ability: Rage. This Pokemon's attacks do 30 more damage to your opponent's Active Pokemon for each of their Pokemon-GX and Pokemon-EX in play. | [C] Hit: 10 damage." }
  const gx = { Stage: 'Basic (GX)', HP: '200', Type: 'Fire', Text: '[C] Tap: 10 damage.' }
  const ex = { ...gx, Stage: 'Basic (EX)' }
  const g = match(t, { ...cards, Rage: rage, GX: gx, EX: ex }, ['Rage'], ['Target', 'GX', 'EX'], { a: ['Fire Energy'] })
  g.a.do({ do: 'attack' }); if (g.q()) g.answer(g.a)
  assert.equal(g.harm('Target', 1), 70)
})

test('a Pokemon that becomes Energy can only be a type of basic Energy', t => {
  const convert = { Stage: 'Basic', HP: '100', Type: 'Lightning', Text: "Pokemon Power: Spark Change. At any time during your turn (before your attack), you may Knock Out Convert and attach it to 1 of your other Pokemon. If you do, choose a type of Energy. Convert is now an Energy card (instead of a Pokemon) that provides 2 energy of that type. You can't use this power if Convert is Asleep, Confused, or Paralyzed." }
  const types = { Grass: 'G', Fire: 'R', Water: 'W', Lightning: 'L', Psychic: 'P', Fighting: 'F', Darkness: 'D', Metal: 'M', Fairy: 'Y' }
  for (const [name, letter] of Object.entries(types)) {
    const host = { Stage: 'Basic', HP: '200', Type: 'Fire', Text: `[${letter}][${letter}] Zap: 70 damage.` }
    const g = match(t, { ...cards, Convert: convert, Host: host }, ['Host', 'Convert'], ['Target'])
    g.a.do({ do: 'ability', id: g.card('Convert').id })
    g.answer(g.a)
    g.pick('Host')
    const q = g.q(); assert.ok(q)
    assert.deepEqual(q.choices.map(c => c.label), Object.keys(types), 'neither Colorless nor Dragon')
    const choice = q.choices.find(c => c.label === name)!
    g.a.do({ do: 'answer', step: q.step, port: choice.port, value: choice.value })
    g.hit()
    assert.equal(g.harm('Target'), 70, `${name} pays for the attack`)
  }
})
