import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { HAND } from '../shared/zones.ts'
import { match as duel } from './duel.ts'
import type { Viewer } from './room.ts'

const mon = (Text = '[-] Tap: 50 damage.', more: Record<string, string> = {}) => ({ Stage: 'Basic', HP: '200', Type: 'Fire', Text, ...more }), hex = (what: string, more?: Record<string, string>) => mon(`[-] Hex: ${what}`, more)
const THEIRS = "During your opponent's next turn,", YOURS = 'During your next turn,', LAST = "at the end of your opponent's next turn"
const CARDS: Record<string, Record<string, string>> = {
  Plain: mon(), Next: mon(), Wet: mon(undefined, { Type: 'Water' }), Seed: mon(), Sprout: { ...mon(), Stage: 'Stage 1 - Seed' }, Weak: mon(undefined, { Weakness: 'Water x2' }), Giver: mon("Poke-Power: Gift. Once during your turn (before your attack), you may draw a card. | [-] Tap: 50 damage."),
  'Fire Energy': { Stage: 'Energy' },
  Chain: hex(`${THEIRS} the Defending Pokemon can't attack or retreat.`), Rest: hex(`20 damage. ${YOURS} this Pokemon can't use Hex.`), Itself: mon(`[-] Hex: 20 damage. This attack can't be used during your next turn. | [-] Tap: 50 damage.`), Coins: hex(`${THEIRS} if the Defending Pokemon tries to attack, your opponent flips 2 coins. If either of them is tails, that attack does nothing.`),
  Hungry: hex(`${THEIRS} Energy can't be attached from your opponent's hand to the Defending Pokemon.`), Stunt: hex(`${THEIRS} Pokemon can't be played from your opponent's hand to evolve the Defending Pokemon.`), Thorn: hex(`${THEIRS} whenever your opponent attaches an Energy card from their hand to the Defending Pokemon, put 3 damage counters on that Pokemon.`), Mute: hex("Your opponent can't use any Poke-Powers on their Pokemon during your opponent's next turn."),
  Half: hex(`${THEIRS} whenever this Pokemon takes damage, divide that damage in half (rounded down to the nearest 10).`), Shell: hex(`${THEIRS} any damage done to this Pokemon by attacks is reduced by 20 (before applying Weakness and Resistance).`, { Weakness: 'Fire x2' }), Payer: hex(`${THEIRS} if this Pokemon is damaged by an attack (even if this Pokemon is Knocked Out), put damage counters on the Attacking Pokemon equal to the damage done to this Pokemon.`),
  Along: hex(`${THEIRS} if this Pokemon would be Knocked Out by damage from an attack, the Attacking Pokemon is Knocked Out.`, { HP: '50' }), Tough: hex(`${THEIRS} if this Pokemon would be Knocked Out by damage from an attack, flip a coin. If heads, this Pokemon is not Knocked Out and its remaining HP become 10 instead.`, { HP: '50' }), Glass: mon(`[-] Hex: ${YOURS} if the Defending Pokemon is damaged by an attack, it is Knocked Out. | [-] Tap: 50 damage.`),
  Charge: mon(`[-] Focus: ${YOURS} this Pokemon's Tap attack's base damage is 120 instead of 50. | [-] Tap: 50 damage.`), Double: mon(`[-] Focus: ${YOURS} this Pokemon's Tap attack's base damage is doubled. | [-] Tap: 50 damage.`), Doom: hex(`The Defending Pokemon is Knocked Out ${LAST}.`), Drowse: hex(`The Defending Pokemon is now Asleep ${LAST}.`), Spent: mon("[-] Hex: 50 damage. You can't use this attack again as long as this Pokemon stays in play (even putting this Pokemon on the Bench won't let you use it again). | [-] Tap: 10 damage."),
  Again: mon("[-] Loop: 20 damage. If 1 of your Pokemon used Loop during your last turn, this attack can't be used. | [-] Tap: 10 damage."), Ever: mon("[-] Rise GX: For the rest of this game, your Pokemon's attacks do 30 more damage to your opponent's Active Pokemon (before applying Weakness and Resistance). (You can't use more than 1 GX attack in a game.) | [-] Tap: 50 damage."),
  Warden: hex(`${THEIRS} prevent all damage done to each of your Pokemon by attacks from your opponent's Pokemon. (If this Pokemon is no longer your Active Pokemon, this effect ends.)`), Pull: { Stage: 'Trainer - Supporter', Text: "Switch 1 of your opponent's Benched Pokemon with their Active Pokemon." },
  Closer: mon("[-] Shut GX: For the rest of this game, your opponent can't use any GX attacks. (You can't use more than 1 GX attack in a game.)"), Big: mon("[-] Big GX: 100 damage. (You can't use more than 1 GX attack in a game.) | [-] Tap: 50 damage."), Hold: hex("The Defending Pokemon can't retreat as long as this Pokemon remains your Active Pokemon."), Turner: hex("Choose [G], [R], or [W] type. The Defending Pokemon's Weakness is now that type until the end of your next turn. (The amount of Weakness doesn't change.)"),
}
const match = (t: TestContext, anns: string[], bobs: string[], hands: { a?: string[]; b?: string[] } = {}, coins: boolean[] = [true]) => {
  const g = duel(t, CARDS, anns, bobs, {}, hands.a), { game } = g.room; let flips = 0; game.coin = () => coins[Math.min(flips++, coins.length - 1)]; if (hands.b) game.add(1, hands.b.map(name => ({ plugin: 'pokemon', name, set: '', faces: ['x'], fields: CARDS[name] })), HAND, 'x')
  const held = (seat: number, name: string) => g.data.seats[seat].piles[HAND].find(c => g.data.prints[c.print].name === name)!
  /** Uses an attack by name. False if it cannot be chosen. */
  const uses = (v: Viewer, name: string) => { v.do({ do: 'attack' }); const q = g.q(v), c = q?.choices.find(c => c.port === 'attack' && c.label.startsWith(name)); if (!c) return false; v.do({ do: 'answer', step: q!.step, port: 'attack', value: c.value }); return true }
  return { ...g, uses, held, pass: (v: Viewer) => v.do({ do: 'turnto', by: 1 }), feed: (seat: number, name: string) => (seat ? g.b : g.a).do({ do: 'attach', ids: [held(seat, 'Fire Energy').id], to: g.card(name, seat).id }), grow: (seat: number) => (seat ? g.b : g.a).do({ do: 'evolve', id: held(seat, 'Sprout').id, on: g.card('Seed', seat).id }) }
}

test('nobody attacks or retreats for a turn, and then they can', t => {
  const g = match(t, ['Chain'], ['Plain', 'Next']); assert.ok(g.uses(g.a, 'Hex')); assert.ok(!g.uses(g.b, 'Tap')); assert.match(g.notices(g.b).at(-1)!, /can't attack/); g.b.do({ do: 'retreat' }); assert.equal(g.slot('Plain', 1), 'active'); g.pass(g.b); g.pass(g.a); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Chain', 0), 50)
})
test('an attack rests for a turn, and the others do not', t => {
  for (const who of ['Rest', 'Itself']) { const g = match(t, [who], ['Plain']); assert.ok(g.uses(g.a, 'Hex')); g.pass(g.b); assert.ok(!g.uses(g.a, 'Hex'), who); if (who === 'Itself') assert.ok(g.uses(g.a, 'Tap')); else g.pass(g.a); g.pass(g.b); assert.ok(g.uses(g.a, 'Hex'), who) }
  const h = match(t, ['Again'], ['Plain']); assert.ok(h.uses(h.a, 'Loop')); h.pass(h.b); assert.ok(!h.uses(h.a, 'Loop')); assert.ok(h.uses(h.a, 'Tap')); h.pass(h.b); assert.ok(h.uses(h.a, 'Loop'))
  const s = match(t, ['Spent'], ['Plain']); assert.ok(s.uses(s.a, 'Hex')); for (let i = 0; i < 2; i++) { s.pass(s.b); assert.ok(!s.uses(s.a, 'Hex')); assert.ok(s.uses(s.a, 'Tap')) }
})
test('an attack needs both of two coins', t => {
  for (const [coins, n] of [[[true, true], 50], [[true, false], 0]] as const) { const g = match(t, ['Coins'], ['Plain'], {}, [...coins]); g.uses(g.a, 'Hex'); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Coins', 0), n) }
})
test('nothing is attached or evolved for a turn, or it hurts', t => {
  const g = match(t, ['Hungry'], ['Plain', 'Next'], { b: ['Fire Energy'] }); g.uses(g.a, 'Hex'); g.feed(1, 'Plain'); assert.ok(g.held(1, 'Fire Energy')); g.feed(1, 'Next'); assert.ok(!g.held(1, 'Fire Energy'), 'another one can have it')
  const s = match(t, ['Stunt'], ['Seed'], { b: ['Sprout'] }); s.uses(s.a, 'Hex'); s.grow(1); assert.ok(s.held(1, 'Sprout')); s.pass(s.b); s.pass(s.a); s.grow(1); assert.ok(!s.held(1, 'Sprout'))
  const h = match(t, ['Thorn'], ['Plain'], { b: ['Fire Energy'] }); h.uses(h.a, 'Hex'); assert.equal(h.harm('Plain'), 0); h.feed(1, 'Plain'); assert.equal(h.harm('Plain'), 30)
})
test('powers stop for a turn', t => {
  const g = match(t, ['Mute'], ['Giver']), n = () => g.b.hand().length; g.uses(g.a, 'Hex'); const had = n(); g.b.do({ do: 'ability', id: g.card('Giver', 1).id }); assert.equal(g.q(g.b), undefined); assert.equal(n(), had); g.pass(g.b); g.pass(g.a); g.b.do({ do: 'ability', id: g.card('Giver', 1).id }); assert.ok(g.q(g.b))
})
test('damage is halved, reduced before Weakness, or given back', t => {
  for (const [who, mine, his] of [['Half', 20, 0], ['Shell', 60, 0], ['Payer', 50, 50]] as const) { const g = match(t, [who], ['Plain']); g.uses(g.a, 'Hex'); g.uses(g.b, 'Tap'); assert.equal(g.harm(who, 0), mine, who); assert.equal(g.harm('Plain'), his, who) }
})
test('whoever would be beaten stays, or takes the other one along', t => {
  for (const [heads, n] of [[true, 40], [false, 50]] as const) { const g = match(t, ['Tough', 'Next'], ['Plain'], {}, [heads]); g.uses(g.a, 'Hex'); g.uses(g.b, 'Tap'); assert.equal(g.harm('Tough', 0), n) }
  const g = match(t, ['Along', 'Next'], ['Plain', 'Wet']); g.uses(g.a, 'Hex'); g.uses(g.b, 'Tap'); assert.ok(!g.card('Plain', 1)); assert.ok(g.card('Wet', 1))
})
test('any damage beats it in the next turn', t => {
  const g = match(t, ['Glass'], ['Plain', 'Wet']); g.uses(g.a, 'Hex'); g.pass(g.b); assert.ok(g.card('Plain', 1)); g.uses(g.a, 'Tap'); assert.ok(!g.card('Plain', 1)); assert.ok(g.card('Wet', 1))
})
test('the next attack has another base', t => {
  for (const [who, n] of [['Charge', 120], ['Double', 100]] as const) { const g = match(t, [who], ['Plain']); g.uses(g.a, 'Focus'); g.pass(g.b); g.uses(g.a, 'Tap'); assert.equal(g.harm('Plain'), n); g.pass(g.b); g.uses(g.a, 'Tap'); assert.equal(g.harm('Plain'), n + 50, 'only once') }
})
test("something happens at the end of the opponent's turn", t => {
  const g = match(t, ['Doom'], ['Plain', 'Next']); g.uses(g.a, 'Hex'); assert.ok(g.card('Plain', 1)); g.pass(g.b); assert.ok(!g.card('Plain', 1)); assert.ok(g.card('Next', 1))
  const h = match(t, ['Doom'], ['Plain', 'Next']); h.uses(h.a, 'Hex'); h.b.do({ do: 'allow' }); h.b.do({ do: 'retreat' }); if (h.q(h.b)) h.answer(h.b); assert.equal(h.slot('Plain', 1), 'bench'); h.pass(h.b); assert.ok(h.card('Plain', 1), 'it left its place')
})
test('for the rest of the game', t => {
  const g = match(t, ['Ever'], ['Plain']); assert.ok(g.uses(g.a, 'Rise')); for (const n of [80, 160]) { g.pass(g.b); g.uses(g.a, 'Tap'); assert.equal(g.harm('Plain'), n) }
  const h = match(t, ['Closer'], ['Big']); assert.ok(h.uses(h.a, 'Shut')); assert.ok(!h.uses(h.b, 'Big')); assert.ok(h.uses(h.b, 'Tap'))
})
test('it is held as long as the other one stays Active', t => {
  const g = match(t, ['Hold', 'Next'], ['Plain', 'Wet']); g.uses(g.a, 'Hex'); g.b.do({ do: 'retreat' }); assert.equal(g.slot('Plain', 1), 'active'); g.pass(g.b); g.a.do({ do: 'retreat' }); if (g.q()) g.answer(g.a); assert.equal(g.slot('Next'), 'active'); g.pass(g.a); g.b.do({ do: 'retreat' }); if (g.q(g.b)) g.answer(g.b); assert.equal(g.slot('Plain', 1), 'bench')
})
test('a type is chosen for the Weakness, which counts as much as before', t => {
  const g = match(t, ['Turner', 'Next'], ['Weak']); g.uses(g.a, 'Hex'); const q = g.q()!; assert.equal(q.choices.length, 3); g.a.do({ do: 'answer', step: q.step, port: 'choose', value: q.choices[1].value }); g.pass(g.b); g.a.do({ do: 'allow' }); g.a.do({ do: 'retreat' }); if (g.q()) g.answer(g.a); g.uses(g.a, 'Tap'); assert.equal(g.harm('Weak'), 100)
})
test('what one Pokémon does for all of them ends when it leaves the Active Spot', t => {
  const g = match(t, ['Warden', 'Plain'], ['Next']); assert.ok(g.uses(g.a, 'Hex')); assert.ok(g.uses(g.b, 'Tap')); assert.equal(g.harm('Warden', 0), 0)
  const h = match(t, ['Warden', 'Plain'], ['Next'], { b: ['Pull'] }); assert.ok(h.uses(h.a, 'Hex')); h.put(h.b, 'Pull', 1.32, -0.72, true); if (h.q(h.b)?.cards) h.b.do({ do: 'answer', step: h.q(h.b)!.step, port: 'pick', ids: [h.card('Plain', 0).id] }); assert.equal(h.slot('Plain'), 'active'); assert.ok(h.uses(h.b, 'Tap')); assert.equal(h.harm('Plain', 0), 50)
})
