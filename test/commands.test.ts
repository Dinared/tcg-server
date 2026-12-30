import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { action, cardAction, type Context, parseLine, parseScripts } from '../shared/commands.ts'
import { lostLife, type RoomInfo, type ToServer } from '../shared/messages.ts'
import { HAND, SHARED, TABLE } from '../shared/zones.ts'
import { deck, setup, Viewer } from './room.ts'

/** Two players with a deck; `type` runs what the first one types, the way the page does. */
function table(t: TestContext, n = 2) {
  const { rooms, again, dir } = setup(t), room = rooms.create('test'), all = ['Ann', 'Bob', 'Cy', 'Di'].slice(0, n).map(q => new Viewer(room, q)), [a, b] = all
  all.forEach((v, i) => v.do({ do: 'deck', name: 'x', text: deck('ABCD'[i]) }))
  const info = (a.got[0] as { room: RoomInfo }).room
  const context = (ids: string[]): Context => ({ room: info, ids, me: 0, spots: k => Array.from({ length: k }, (_, i) => ({ x: i, z: 1 })) })
  const type = (line: string, ids: string[] = [], v = a) => { const r = parseLine(line, context(ids)); for (const s of r.steps) if ('do' in s) v.do(s); return r }
  const play = (v = a, up = true) => { v.do({ do: 'draw', n: 1 }); v.do({ do: 'place', moves: [{ id: v.hand().at(-1)!.id, x: 0, z: 1 }], up }); return v.view.table.at(-1)! }
  const said = (v = a) => v.got.flatMap(m => (m.t === 'log' ? m.lines : [])).at(-1)!.text, card = (id: string, v = a) => v.view.table.find(c => c.id === id)!
  return { rooms, again, dir, room, all, a, b, info, context, type, play, said, card, data: room.game.data }
}

test('/draw, /shuffle, /say, /whisper and joined commands', t => {
  const { type, a, b, all, said } = table(t, 3)
  type('/draw7'); assert.equal(a.hand().length, 7); type('/d 2'); type('/d'); assert.equal(a.hand().length, 10)
  const old = a.hand().map(c => c.id); type('/shuffle 1'); assert.match(said(), /shuffles their hand/); assert.ok(!a.hand().some(c => old.includes(c.id)))
  for (const l of ['/shuffle', '/shuffle 2', '/shuffle Deck', '/shuffleseat 1']) { type(l); assert.match(said(), /shuffles their Deck/) }
  assert.ok(type('/shuffleseat 2').errors.length)
  type('hello; /d'); assert.equal(said(b), 'hello; /d'); type('/s hey'); assert.equal(said(b), 'hey')
  type('/d; /say done;'); assert.equal(a.hand().length, 11); assert.equal(said(b), 'done')
  for (const v of all) v.take(); type('/w 2 psst'); assert.ok(b.got.some(m => m.t === 'whisper' && m.text === 'psst' && m.from === 'Ann')); assert.equal(all[2].got.length, 0); assert.ok(a.got.some(m => m.t === 'whisper'))
  assert.ok(type('/nonsense').errors[0].includes('no command')); assert.ok(type('/getdeck').errors.length)
})
test('/secret stays secret until /reveal, also in what others are sent', t => {
  const { type, b, said } = table(t); b.take(); type('/secret the butler'); assert.ok(!JSON.stringify(b.got).includes('butler')); type('/reveal'); assert.match(said(b), /butler/)
})
test('dice, coins, random numbers and players', t => {
  const { type, a, b } = table(t)
  const rolled = (line: string) => { b.take(); type(line); const r = b.got.find(m => m.t === 'roll'); return r?.t === 'roll' ? r : null }
  assert.match(rolled('/roll')!.text, /^rolls a D6: [1-6]$/); assert.match(rolled('/roll d20 3')!.text, /^rolls 3 D20: \d+, \d+, \d+ – \d+ together$/); assert.match(rolled('/flip')!.text, /^flips a coin: (heads|tails)$/); assert.match(rolled('/flip 2')!.text, /× heads$/)
  assert.equal(rolled('/r d100')!.result.dice.length, 2); assert.equal(rolled('/roll d7')!.result.dice[0].kind, 'any'); assert.equal(rolled('/r3')!.result.dice.length, 3)
  assert.equal(rolled('/flip 50'), null); assert.ok(b.got.some(m => m.t === 'log' && /flips 50 coins: \d+ × heads/.test(m.lines[0].text)))
  b.take(); type('/random 5,7 40'); const m = b.got.find(q => q.t === 'log'); assert.ok(m?.t === 'log' && m.lines[0].text.split(': ').at(-1)!.split(', ').every(n => ['5', '6', '7'].includes(n)))
  type('/playerchoose'); type('/pc', [], a); assert.ok(b.got.some(q => q.t === 'log' && /lets chance pick a player: (Ann|Bob)/.test(q.lines[0].text)))
})
test('turns, phases and statistics', t => {
  const { type, room, b, said, data } = table(t), turn = () => data.turn, stats = (s: number) => data.seats[s].stats
  type('/nt'); assert.deepEqual(turn(), { n: 1, phase: 0, seat: 0 }); type('/np'); assert.equal(turn().phase, 1); type('/np'); assert.deepEqual(turn(), { n: 2, phase: 0, seat: 1 })
  type('/nextturn'); assert.deepEqual(turn(), { n: 3, phase: 0, seat: 0 }); type('/prevturn'); assert.deepEqual(turn(), { n: 2, phase: 0, seat: 1 }); type('/setturn 9'); assert.equal(turn().n, 9); type('/setphase 1'); assert.equal(turn().phase, 1); type('/pp'); assert.equal(turn().phase, 0)
  assert.ok(b.got.some(m => m.t === 'table' && m.info.turn.n === 9)); room.leave(b.c!); b.c = room.join({ send() {}, close() {} }, b.key, null)
  type('/p1=30'); type('/p1s2+3'); type('/p2-4'); type('/p*2'); assert.deepEqual([stats(0), stats(1)], [[60, 3], [16, 0]]); assert.match(said(), /Life is now 60/)
  type('/p2=5'); assert.match(said(), /sets Life of Bob to 5/); type('/g+4'); type('/g1*3'); assert.equal(data.globals[0], 15); type('/=2'); assert.equal(data.globals[0], 2)
})
test('turns skip players who are out, until they come back or a new game begins', t => {
  const { type, all, said, data, room } = table(t, 4), [a, b, c, d] = all, order = () => { const l = []; for (let i = 0; i < 4; i++) { type('/nt'); l.push(data.turn.seat) } return l }, info = () => { const m = d.got.findLast(q => q.t === 'table')!; return m.t === 'table' ? m.info : null }
  type('/nt'); const [x, y, z] = order(), rest = (...no: number[]) => [x, y, z, 0].filter(s => !no.includes(s!))
  // The next one in the order goes out, by themselves or by the host, and is passed over both ways.
  const v = all[x!]; v.do({ do: 'draw', n: 2 }); type('/out', [], v); assert.match(said(), /^is out of the game$/); assert.deepEqual(info()!.out, [x]); assert.equal(data.turn.seat, 0); assert.equal(v.hand().length, 2)
  assert.deepEqual(order().slice(0, 3), rest(x!)); type('/setturn 9'); assert.equal(data.turn.n, 9); const now = data.turn.seat; type('/pt'); type('/nt'); assert.equal(data.turn.seat, now)
  v.do({ do: 'say', text: 'still here' }); assert.equal(said(), 'still here'); type('/in', [], v); assert.match(said(), /back in the game/); assert.deepEqual(info()!.out, [])
  // Only the host does it for others.
  b.take(); type('/out 3', [], b); assert.ok(b.got.some(m => m.t === 'notice')); assert.ok(!data.seats[2].out); type('/out 2', [], b); assert.ok(data.seats[1].out); type('/in 2'); assert.match(said(), /brings Bob back/); type('/out 3'); assert.match(said(d), /takes Cy out/); type('/in 3', [], b); assert.ok(data.seats[2].out)
  type('/in 3'); type('/out 9'); assert.equal(info()!.out.length, 0)
  type('/out 2'); for (let i = 0; i < 40; i++) { type('/pc'); assert.doesNotMatch(said(), /Bob/, 'chance picks among those still in') } type('/in 2')
  // In their own turn it passes on, once.
  while (data.turn.seat !== 0) type('/nt'); type('/np'); const n = data.turn.n; type('/out'); assert.deepEqual(data.turn, { n: n + 1, phase: 0, seat: x }); type('/out'); assert.equal(data.turn.n, n + 1)
  // Everybody out: nobody's turn, and no endless search. Who comes back can begin.
  for (const q of [b, c, d]) type('/out', [], q); assert.equal(data.turn.seat, null); a.take(); for (const l of ['/nt', '/pt', '/np', '/np']) type(l); assert.equal(data.turn.seat, null); assert.ok(a.got.some(m => m.t === 'notice'))
  type('/in', [], c); type('/nt'); assert.equal(data.turn.seat, 2); type('/nt'); assert.equal(data.turn.seat, 2)
  type('/newgame'); for (const q of [b, c, d]) q.do({ do: 'agree', yes: true }); assert.deepEqual(info()!.out, []); assert.equal(data.turn.seat, null)
  // The seat of somebody who left carries nothing over.
  type('/out', [], d); d.do({ do: 'leave' }); assert.equal(new Viewer(room, 'Eve').seat, 3); assert.ok(!data.seats[3].out)
})
test('who is out is saved with the table, and running out of life only makes the page ask', t => {
  const { type, rooms, again, room, a, data, info } = table(t); type('/out 2'); type('/p1=0'); assert.ok(!data.seats[0].out)
  rooms.close(); const back = new Viewer(again().get(room.id)!, null, a.key), m = back.got.findLast(q => q.t === 'table')!; assert.deepEqual(m.t === 'table' && m.info.out, [1])
  assert.ok(lostLife(info, [3, 0], [0, 0]) && lostLife(info, [3, 0], [-2, 0])); assert.ok(!lostLife(info, undefined, [0, 0]) && !lostLife(info, [0, 0], [-1, 0]) && !lostLife(info, [3, 5], [3, 0]))
  const ours = { versus: { label: 'Damage', limit: 21, stat: 'Poison' } } as unknown as RoomInfo['ours']; assert.ok(lostLife({ ...info, ours }, [3, 5], [3, 0])); assert.ok(!lostLife({ stats: ['Coins'], ours: null }, [1], [0]))
})
test('counters, notes, hover, still, turning, clearing', t => {
  const { type, play, card, a, b, context, said } = table(t), { id } = play(), run = (kind: string, color?: string) => { for (const s of cardAction({ kind, label: '', button: false, color }, context([id])) as ToServer[]) a.do(s) }
  type('/ccred=3; /ccb+2; /ccred-1', [id]); assert.deepEqual(card(id, b).counters, { red: 2, blue: 2 }); type('/ccred=0', [id]); assert.deepEqual(card(id, b).counters, { blue: 2 }); assert.ok(type('/ccpink=1', [id]).errors.length); assert.ok(type('/ch').errors.length)
  type('/ch;/ci;/cr90', [id]); const c = card(id, b); assert.ok(c.hover && c.still && c.turn === 1)
  a.do({ do: 'all', turn: 0 }); assert.equal(card(id).turn, 1); run('TOGGLETURNALLIMMUNITY'); a.do({ do: 'all', turn: 0 }); assert.equal(card(id).turn, 0)
  run('ADDCOUNTER', 'green'); run('ADDCOUNTER', 'green'); run('REMOVECOUNTER', 'green'); run('MAKERIGHT180DEGREES'); assert.equal(card(id).counters!.green, 1); assert.equal(card(id).turn, 2)
  a.do({ do: 'note', ids: [id], text: 'a\u0001b\n' }); assert.equal(card(id, b).note, 'a b'); assert.match(said(b), /writes "a b" on Acard/)
  run('CLEARCARD'); assert.deepEqual(Object.keys(card(id)).sort(), ['front', 'holder', 'id', 'owner', 'turn', 'up', 'x', 'z']); run('TURNOVER'); assert.equal(card(id, b).front, null)
  a.do({ do: 'counter', ids: [id], color: 'red', by: 1 }); a.do({ do: 'pile', ids: [id], zone: HAND, at: 'top' }); a.do({ do: 'place', moves: [{ id: a.hand().at(-1)!.id, x: 0, z: 0 }], up: true }); assert.equal(a.view.table[0].counters, undefined, 'counters stay on the table')
})
test('cards that are not on the table get no counters, and the answer says why', t => {
  const { type, play, a, b, data } = table(t), { id } = play(); a.do({ do: 'draw', n: 1 }); const hand = a.hand()[0].id, before = JSON.stringify(data)
  const answer = (v: Viewer, m: ToServer) => { v.take(); v.do(m); return v.got.flatMap(q => (q.t === 'notice' ? [q.text] : [])).join() }
  a.take(); type('/ccgreen+1', [hand]); assert.match(JSON.stringify(a.got), /have to be on the table/)
  const all = (one: string): ToServer[] => [{ do: 'counter', ids: [one], color: 'green', by: 1 }, { do: 'note', ids: [one], text: 'x' }, { do: 'mark', ids: [one], what: 'hover' }, { do: 'clear', ids: [one] }, { do: 'clone', ids: [one], at: [{ x: 0, z: 0 }] }, { do: 'attach', ids: [one], to: null }, { do: 'devolve', id: one }]
  for (const m of all(hand)) assert.match(answer(a, m), /have to be on the table/, m.do)
  // Whether a card of somebody else lies on the table, is hidden or does not exist: the answer is the same.
  for (const one of [id, hand, '~0.0.hand', '~0.0.Deck', 'nothing']) for (const m of all(one)) assert.equal(answer(b, m), 'Those are not your cards', `${m.do} ${one}`)
  assert.equal(JSON.stringify(data), before)
  a.do({ do: 'counter', ids: [hand, id], color: 'green', by: 1 }); assert.equal(a.view.table[0].counters!.green, 1, 'those on the table still get theirs')
})
test('clones and tokens are gone when they leave the table; other copies are not', t => {
  const { type, play, a, b, data } = table(t), c = play(); type('/c1', [c.id]); a.do({ do: 'clone', ids: [c.id], at: [{ x: 1, z: 1 }] }); assert.equal(b.view.table.length, 2); assert.ok(b.view.table.every(q => q.front!.name === c.front!.name))
  type('/spawnx2 Tok; /spawn No such card'); assert.equal(a.view.table.length, 5); assert.equal(a.view.table.at(-1)!.front!.name, 'No such card')
  const before = data.seats[0].piles.Discard.length; a.do({ do: 'pile', ids: a.view.table.slice(-3).map(q => q.id), zone: 'Discard', at: 'top' }); assert.equal(room(a), before); assert.equal(a.view.table.length, 2)
  function room(v: Viewer) { return (v.pile('Discard') as unknown[]).length }
  const down = play(a, false); a.take(); a.do({ do: 'clone', ids: [down.id], at: [{ x: 1, z: 1 }] }); assert.equal(a.view.table.length, 3); assert.ok(a.got.some(m => m.t === 'notice'))
})
test('taking control: the new holder moves it, but it goes home to its owner', t => {
  const { play, a, b, card, said } = table(t), { id } = play(); b.do({ do: 'control', ids: [id] }); assert.equal(card(id).holder, 1); assert.equal(card(id).owner, 0); assert.match(said(), /takes control of Acard\d+end from Ann/)
  a.do({ do: 'turn', ids: [id], turn: 1 }); assert.equal(card(id).turn, 0); b.do({ do: 'turn', ids: [id], turn: 1 }); assert.equal(card(id).turn, 1)
  b.do({ do: 'pile', ids: [id], zone: 'Discard', at: 'top' }); assert.equal((a.pile('Discard', 0) as unknown[]).length, 1); assert.equal((a.pile('Discard', 1) as unknown[]).length, 0)
  const again = play(); b.do({ do: 'control', ids: [again.id] }); b.do({ do: 'leave' }); assert.equal(card(again.id).holder, 0)
})
test('attached cards lie under their host, move with it and come off again', t => {
  const { play, a, b, card, data } = table(t), h = play(), x = play(), y = play(); a.do({ do: 'attach', ids: [x.id], to: h.id }); a.do({ do: 'attach', ids: [y.id], to: x.id })
  assert.equal(card(y.id).on, h.id); a.do({ do: 'place', moves: [{ id: h.id, x: 1, z: 0.5 }] }); assert.ok(card(x.id, b).x === 1 && card(x.id).z < 0.5 && card(y.id).z < card(x.id).z)
  const order = b.view.table.map(c => c.id); assert.ok(order.indexOf(h.id) > order.indexOf(x.id) && order.indexOf(x.id) > order.indexOf(y.id))
  a.do({ do: 'place', moves: [{ id: x.id, x: -1, z: 1 }] }); assert.equal(card(x.id).on, undefined); a.do({ do: 'attach', ids: [y.id], to: null }); assert.equal(card(y.id).on, undefined)
  a.do({ do: 'attach', ids: [x.id, y.id], to: h.id }); a.do({ do: 'pile', ids: [h.id], zone: 'Discard', at: 'top' }); assert.ok(!card(x.id).on && !card(y.id).on)
  a.do({ do: 'attach', ids: [x.id], to: y.id }); a.do({ do: 'pile', ids: [y.id], zone: 'Discard', at: 'top', all: true }); assert.equal(data.table.length, 0)
})
test('attached cards are laid out for the side of whoever has the host now', t => {
  const { play, a, b, card, said, data } = table(t, 3), [h, x, y] = [play(), play(), play()]; a.do({ do: 'place', moves: [{ id: h.id, x: 0.5, z: 1 }] }); a.do({ do: 'attach', ids: [x.id, y.id], to: h.id })
  /** Which way they show from under the host: towards the other side of the table. */
  const laid = (k: 1 | -1, note: string) => { for (const [i, q] of [y, x].entries()) { assert.ok(Math.abs(card(h.id).z - card(q.id).z - k * 0.21 * (i + 1)) < 1e-9 && card(q.id).x === card(h.id).x, `${note}: ${card(q.id).z} under ${card(h.id).z}`); assert.equal(card(q.id).on, h.id) } }
  const at = { x: card(h.id).x, z: card(h.id).z }; laid(1, 'attached'); b.do({ do: 'control', ids: [h.id] }); assert.match(said(), /takes control/); laid(-1, 'taken'); assert.deepEqual({ x: card(h.id).x, z: card(h.id).z }, at, 'the host does not move')
  assert.equal(card(x.id).holder, 0, 'only the host changes hands'); a.do({ do: 'control', ids: [h.id] }); laid(1, 'taken back'); b.do({ do: 'control', ids: [h.id] })
  // Whoever had it leaves, and it goes back to its owner.
  b.do({ do: 'leave' }); assert.equal(card(h.id).holder, 0); laid(1, 'given back'); assert.equal(data.table.length, 3)
})
test('looking at the top, putting back in order, showing, random cards', t => {
  const { type, a, b, all, said, info, context } = table(t, 3); for (const v of all) v.take()
  type('/vp1pt3'); const m = a.got.find(q => q.t === 'browse')!; assert.ok(m.t === 'browse' && m.cards.length === 3 && m.part); assert.ok(!b.got.some(q => q.t === 'browse')); assert.match(said(b), /looks at the top 3 cards of their Deck/)
  const [low, mid, top] = m.t === 'browse' ? m.cards : []; a.do({ do: 'pile', ids: [low.id], zone: 'Deck', at: 'top' }); a.do({ do: 'pile', ids: [top.id], zone: 'Deck', at: 'bottom' }); type('/d 2'); assert.deepEqual(a.hand().map(c => c.front.name), [low.front.name, mid.front.name])
  b.take(); all[2].take(); type('/vp1at1'); assert.ok(b.got.some(q => q.t === 'shown' && q.cards.length === 1)); b.take(); all[2].take()
  a.do({ do: 'show', zone: HAND, to: 1 }); assert.ok(b.got.some(q => q.t === 'shown' && q.cards.length === 2)); assert.ok(!all[2].got.some(q => q.t === 'shown')); assert.ok(!JSON.stringify(all[2].got).includes('Acard'))
  a.do({ do: 'transfer', from: HAND, to: 'Discard', pick: 'random', at: 'top', up: true }); assert.equal((b.pile('Discard', 0) as unknown[]).length, 1)
  // Buttons as plugins write them, in both formats.
  const press = (options: Record<string, string>) => { const r = action({ kind: 'TRANSFERCARD', label: 'x', button: true, options }, context([])); assert.ok(Array.isArray(r), String(r)); for (const s of r) if ('do' in s) a.do(s) }
  press({ sourcegamezone: 'Deck', sourceposition: 'Bottom', destinationowner: 'Table', destinationposition: 'FaceDown' }); assert.equal(a.view.table.length, 1); assert.equal(a.view.table[0].up, false)
  press({ sourcegamezone: 'Deck', destinationowner: 'Shared', destinationgamezone: 'Stack' }); assert.equal((b.pile('*Stack', SHARED) as unknown[]).length, 1); press({ legacy: '-1 1 T -1 0 B' }); assert.equal(a.hand().length, 2); press({ legacy: '-1 1 T -1 -1 U' }); assert.equal(a.view.table.length, 2)
  for (const kind of ['DRAWCARD', 'FILLHAND', 'DRAWCARDTOTABLE', 'NEXTPHASE', 'PREVIOUSPHASE', 'NEXTTURN', 'PREVIOUSTURN', 'ROLLD6', 'ROLLD20', 'FLIPCOIN', 'SPAWNCARD', 'ALLYOURCARDSMAKERIGHT0DEGREES']) assert.ok(Array.isArray(action({ kind, label: 'x', button: true }, context([]))), kind)
  assert.equal(typeof action({ kind: 'TRANSFERCARD', label: 'x', button: true, options: { sourcegamezone: 'Nope', destinationgamezone: 'Hand' } }, context([])), 'string'); assert.equal(info.zones.filter(z => z.shared).length, 3)
})
test('shared zones belong to everybody', t => {
  const { a, b, play, data } = table(t), c = play(); a.do({ do: 'pile', ids: [c.id], zone: '*Stack', at: 'top' }); const [q] = b.pile('*Stack', SHARED) as { id: string }[]
  b.do({ do: 'place', moves: [{ id: q.id, x: 0, z: 0 }], up: true }); assert.equal(data.table[0].holder, 1); assert.equal(data.table[0].owner, 0); b.do({ do: 'pile', ids: [data.table[0].id], zone: HAND, at: 'top' }); assert.equal(a.hand().length, 1)
  a.do({ do: 'pile', ids: [a.hand()[0].id], zone: '*Pool', at: 'top' }); assert.equal(b.pile('*Pool', SHARED), 1); b.do({ do: 'draw', n: 1 }); b.do({ do: 'pile', ids: [`~${SHARED}.0.*Pool`], zone: 'Discard', at: 'top' }); assert.equal(b.pile('*Pool', SHARED), 0); a.do({ do: 'leave' }); assert.ok(data.table.every(x => x.owner === 1))
})
test('hidden mode turns a player\'s cards dark for everybody else', t => {
  const { type, play, b, a, card } = table(t), { id } = play(); type('/hm'); assert.equal(card(id, b).front, null); assert.ok(card(id).front); type('/ccred=1', [id]); assert.ok(!JSON.stringify(b.states().slice(-2)).includes('Acard'))
  type('/hiddenmode'); assert.equal(card(id, b).front?.name, card(id, a).front?.name)
})
test('what changes the game for everybody needs everybody', t => {
  const { type, a, b, all, data } = table(t, 3); all.forEach((v, i) => v.do({ do: 'draw', n: i + 1 }))
  const held = () => all.map(v => v.hand().length), first = a.hand()[0].front.name; type('/ecw'); b.do({ do: 'agree', yes: true }); assert.deepEqual(held(), [1, 2, 3]); assert.ok(all[2].got.some(m => m.t === 'vote' && m.ask)); all[2].do({ do: 'agree', yes: true })
  assert.deepEqual([...held()].sort(), [1, 2, 3]); assert.notDeepEqual(held(), [1, 2, 3]); assert.ok(all.some(v => v !== a && v.hand().some(c => c.front.name === first)))
  type('/eccw'); for (const v of all) v.do({ do: 'agree', yes: true }); assert.deepEqual(held(), [1, 2, 3]); assert.equal(a.hand()[0].front.name, first)
  const n = data.turn.n; type('/newgame'); b.do({ do: 'agree', yes: false }); all[2].do({ do: 'agree', yes: true }); assert.deepEqual(held(), [1, 2, 3]); assert.equal(data.turn.n, n)
  // Somebody who left the room for a moment cannot hold everybody up.
  type('/newgame'); b.do({ do: 'agree', yes: true }); all[2].room.leave(all[2].c!); assert.deepEqual([a, b].map(v => v.hand().length), [0, 0]); assert.equal(data.seats[0].piles.Deck.length, 30)
  type('/sod'); type('/ct'); assert.ok(a.got.some(m => m.t === 'notice')); b.do({ do: 'agree', yes: true }); type('/ct'); b.do({ do: 'agree', yes: true }); assert.equal(data.table.length, 0)
})
test('arrows follow the table and can be wiped', t => {
  const { type, a, b, play, data } = table(t), c = play(); for (let i = 0; i < 20; i++) a.do({ do: 'arrow', from: { id: c.id }, to: { x: i, z: 0 } }); assert.equal(data.arrows.length, 12); b.do({ do: 'arrow', from: { x: 0, z: 0 }, to: { x: 1, z: 1 } })
  a.do({ do: 'pile', ids: [c.id], zone: HAND, at: 'top' }); assert.equal(data.arrows.length, 1); type('/erasedrawing'); assert.equal(data.arrows.length, 0)
})
test('card scripts: labels, automatic ones, bare commands, tokens of a deck', t => {
  assert.deepEqual(parseScripts('<s><a>y</a><l>Go</l><f>/ch;/ci</f></s><s><f>/d</f></s>'), [{ label: 'Go', line: '/ch;/ci', auto: true }, { label: '/d', line: '/d', auto: false }]); assert.deepEqual(parseScripts('/ch'), [{ label: 'Card script', line: '/ch', auto: true }]); assert.deepEqual(parseScripts(''), [])
  const { a, type } = table(t); a.do({ do: 'deck', name: 'x', text: '1 Maker' }); a.take(); a.do({ do: 'tokens' }); const m = a.got.find(q => q.t === 'tokens'); assert.ok(m?.t === 'tokens' && m.cards.length === 1 && m.cards[0].front.name === '[x] Tok' || m?.t === 'tokens' && m.cards.map(c => c.front.name).includes('[x] Tok'))
  type(parseScripts('<s><l>Make</l><f>/spawnx2 [x] Tok; /spawn Nowhere</f></s>')[0].line); assert.equal(a.view.table.length, 3)
})
test('a table saved by the previous version opens with everything in place', t => {
  const { rooms, again, room, dir, a, play } = table(t); play(); a.do({ do: 'draw', n: 2 }); rooms.close()
  const s = JSON.parse(JSON.stringify(room.saved)), old = (c: Record<string, unknown>) => { for (const k of ['holder', 'counters', 'note', 'hover', 'still', 'on', 'made']) delete c[k]; c.damage = 0 }
  for (const k of ['shared', 'globals', 'turn', 'arrows']) delete s.game[k]; s.game.table.forEach(old); s.game.table[0].damage = 3
  for (const q of Object.values(s.game.seats) as { hidden?: boolean; piles: Record<string, Record<string, unknown>[]> }[]) { delete q.hidden; for (const l of Object.values(q.piles)) l.forEach(old) }
  s.rules = { zones: s.rules.zones.filter((z: { shared: boolean }) => !z.shared).map(({ shared: _, ...z }: { shared: boolean }) => z), deck: s.rules.deck, discard: s.rules.discard, loads: s.rules.loads, stats: s.rules.stats, step: 1, peek: true }
  writeFileSync(join(dir, `${s.id}.json`), JSON.stringify(s)); const back = new Viewer(again().get(s.id)!, null, a.key)
  assert.equal(back.hand().length, 2); assert.deepEqual(back.view.table[0].counters, { white: 3 }); back.do({ do: 'turnto', by: 1 }); back.do({ do: 'global', index: 0, op: '+', n: 1 }); back.do({ do: 'pile', ids: [back.view.table[0].id], zone: 'Discard', at: 'top' }); assert.equal(back.view.table.length, 0); assert.ok(!back.got.some(m => m.t === 'notice')); assert.equal((back.c, TABLE), 'table')
})
test("only a card's own sound is played: moves, phases and chat have no spoken default", t => {
  const { a, b } = table(t), did = (does: () => void) => { b.take(); does(); return b.take().flatMap(m => (m.t === 'log' ? m.lines : [])).at(-1)! }
  a.do({ do: 'spawn', name: 'Chime', at: [{ x: 0, z: 0 }] }); const loud = a.view.table.at(-1)!.id
  assert.equal(did(() => a.do({ do: 'pile', ids: [loud], zone: 'Discard', at: 'top' })).sound, 'chime', 'the card\'s own sound is kept')
  a.do({ do: 'spawn', name: 'Tok', at: [{ x: 0, z: 0 }] }); const plain = a.view.table.at(-1)!.id
  const quiet = did(() => a.do({ do: 'pile', ids: [plain], zone: 'Discard', at: 'top' })); assert.match(quiet.text, /moves/); assert.equal(quiet.sound, undefined, 'a card without one is quiet')
  const phase = did(() => a.do({ do: 'phase', n: 1 })); assert.match(phase.text, /Main/); assert.equal(phase.sound, undefined, 'a phase is quiet')
  assert.equal(did(() => a.do({ do: 'say', text: 'Pass or play?' })).sound, 'gamechat', 'chat always uses the chat sound')
  assert.equal(did(() => a.do({ do: 'say', text: 'gg' })).sound, 'gamechat')
})
test('every command and its short form is understood', t => {
  const { context } = table(t), x = context(['id']), does = (l: string) => { const r = parseLine(l, x); assert.deepEqual(r.errors, [], l); return r.steps.map(s => ('do' in s ? s.do : s.local)).join() }
  const want: Record<string, string[]> = {
    say: ['hi', '/s hi', '/say hi'], whisper: ['/w 1 hi', '/whisper 1 hi', '/t 1 hi', '/tell 1 hi'], secret: ['/secret hi'], reveal: ['/reveal'], draw: ['/d', '/draw', '/d7', '/draw 7', '/DRAW7'], roll: ['/r', '/roll', '/roll d8', '/rolld20', '/roll 3', '/flip', '/flip3', '/flip 3'],
    random: ['/random 1,6', '/random 1,6 3', '/rand 1, 6'], pick: ['/pc', '/playerchoose'], turnto: ['/nt', '/nextturn', '/pt', '/previousturn', '/setturn 3', '/turnset 3'], phase: ['/np', '/nextphase', '/pp', '/previousphase', '/setphase 2', '/phaseset 2'],
    out: ['/out', '/OUT 2', '/in', '/in 2'], stat: ['/p1s1=20', '/p1+3', '/p2s2*2', '/player 1 stat 1 = 5'], global: ['/g=1', '/g1+1', '/global 1 = 5', '/+1'], shuffle: ['/shuffle', '/shuffle 2', '/shuffleseat 1'], propose: ['/sod', '/shufflealldecks', '/ecw', '/exchangeclockwise', '/eccw', '/exchangecounterclockwise', '/ct', '/cleartable', '/new', '/newgame'],
    browse: ['/vp1pt3', '/vp1p1'], show: ['/vp1at3'], spawn: ['/spawn', '/spawn Island', '/spawnx3 Island'], erase: ['/erasedrawing', '/clearmarks'], hide: ['/hm', '/hiddenmode'], mark: ['/ch', '/ci'], turn: ['/cr0', '/cr90', '/cr180', '/cr270'],
    counter: ['/ccred=1', '/ccr+1', '/cck-1', '/ccwhite +2', '/ccpurple=3'], clear: ['/clear'], home: ['/pancenter', '/zoom 100%'], beep: ['/beep'], fullscreen: ['/fs', '/fullscreen'],
  }
  for (const [what, lines] of Object.entries(want)) for (const l of lines) assert.equal(does(l), what, l)
  for (const l of ['/f 99', '/cf 99', '/vp9pt1', '/shuffle 77', '/roll d1', '/send x', '/host', '/']) assert.equal(parseLine(l, x).errors.length, 1, l)
})
test('moving several cards from either end, in order, revealed only when wanted', t => {
  const { a, b, all, data, said } = table(t, 3), names = (z: string, s = 0) => data.seats[s].piles[z].map(c => data.prints[c.print].name), before = names('Deck'), brief = (v: Viewer) => v.got.filter(m => m.t === 'shown' && m.brief)
  for (const v of all) v.take(); a.do({ do: 'transfer', from: 'Deck', to: 'Prizes', pick: 'top', n: 3, at: 'top', up: true }); assert.deepEqual(names('Prizes'), before.slice(-3).reverse()); assert.equal(said(b), 'moves 3 cards from the top of their Deck to their Prizes'); assert.equal(brief(b).length, 0)
  for (const v of all) v.take(); a.do({ do: 'transfer', from: 'Deck', to: HAND, pick: 'bottom', n: 2, at: 'top', up: true, reveal: true }); assert.deepEqual(names(HAND), before.slice(0, 2)); assert.equal(said(b), `reveals and moves ${before[0]}, ${before[1]} from the bottom of their Deck to their hand`)
  for (const v of all) { const m = brief(v)[0]; assert.ok(m.t === 'shown' && m.cards.map(c => c.name).join() === before.slice(0, 2).join()) }
  // The order stays when the top cards go below the pile, and that is not shown even if asked.
  const deck = names('Deck'); for (const v of all) v.take(); a.do({ do: 'transfer', from: 'Deck', to: 'Deck', pick: 'top', n: 2, at: 'bottom', up: true, reveal: true }); assert.deepEqual(names('Deck'), [...deck.slice(-2), ...deck.slice(0, -2)]); assert.equal(brief(b).length, 0); assert.ok(!JSON.stringify(b.got).includes('Acard'))
  a.do({ do: 'transfer', from: 'Deck', to: TABLE, pick: 'random', n: 500, at: 'top', up: false, spots: [{ x: 0, z: 1 }] }); assert.equal(names('Deck').length, 0); assert.equal(data.table.length, 25); assert.ok(b.view.table.every(c => !c.front))
  // From the windows: chosen cards of a pile, and to the table face down.
  a.do({ do: 'browse', zone: 'Prizes' }); const m = a.got.find(q => q.t === 'browse')!, ids = m.t === 'browse' ? m.cards.map(c => c.id) : []; b.take()
  a.do({ do: 'pile', ids: [ids[0]], zone: 'Prizes', at: 'top', reveal: true }); assert.equal(brief(b).length, 0); a.do({ do: 'pile', ids: [ids[1]], zone: HAND, at: 'top', reveal: true }); assert.equal(brief(b).length, 1); assert.match(said(b), /reveals and moves Acard\d+end from their Prizes to their hand/)
  a.do({ do: 'place', moves: [{ id: ids[2], x: 0, z: 0 }], up: false, reveal: true }); assert.equal(brief(b).length, 2); assert.match(said(b), /reveals and puts Acard\d+end from their Prizes on the table face down/)
})
test('the whole hand goes to the discard pile or the deck in one step, and says no more than its size', t => {
  const { a, b, data, said } = table(t), names = (z: string) => data.seats[0].piles[z].map(c => data.prints[c.print].name), lines = (v: Viewer) => v.got.flatMap(m => (m.t === 'log' ? m.lines : [])).length
  const whole = (to: string, at: 'top' | 'bottom' | 'shuffle', n = 20) => { a.do({ do: 'draw', n }); const hand = names(HAND), ids = a.hand().map(c => c.id); a.take(); b.take(); a.do({ do: 'hand', to, at }); assert.equal(a.hand().length, 0); assert.equal(lines(b), 1); assert.equal(b.states().length, 1); return { hand, ids } }
  let { hand } = whole('Discard', 'top'); assert.equal(said(b), 'moves their whole hand (20 cards) to their Discard'); assert.deepEqual(names('Discard').sort(), [...hand].sort())
  a.do({ do: 'restart' }); ({ hand } = whole('Discard', 'top')); assert.notDeepEqual(names('Discard'), hand, 'the order does not tell what was drawn last')
  assert.deepEqual(b.states()[0].moves.map(m => m[0]), Array.from({ length: 20 }, (_, i) => `~0.${19 - i}.hand`))
  a.do({ do: 'restart' }); ({ hand } = whole('Deck', 'bottom')); assert.equal(said(b), 'moves their whole hand (20 cards) to the bottom of their Deck'); assert.deepEqual(names('Deck').slice(0, 20), hand); assert.ok(!JSON.stringify(b.got).includes('Acard'))
  a.do({ do: 'restart' }); let ids: string[]; ({ hand, ids } = whole('Deck', 'shuffle')); assert.equal(said(b), 'shuffles their whole hand (20 cards) into their Deck'); assert.equal(names('Deck').length, 30); assert.notDeepEqual(names('Deck').slice(-20), hand); assert.ok(!JSON.stringify(b.got).includes('Acard'))
  // Not even the player learns where the cards went.
  assert.deepEqual(a.states()[0].moves, ids.map((id, i) => [id, `~0.${29 - i}.Deck`])); assert.ok(!data.seats[0].piles.Deck.some(c => ids.includes(c.id)))
  a.take(); a.do({ do: 'hand', to: 'Deck', at: 'top' }); assert.ok(a.got.some(m => m.t === 'notice' && m.text === 'There are no cards in your hand'))
  a.do({ do: 'draw', n: 1 }); for (const m of [{ do: 'hand', to: HAND, at: 'top' }, { do: 'hand', to: 'Deck', at: 3 }, { do: 'hand', to: 'Nowhere', at: 'top' }, { do: 'hand', to: TABLE, at: 'top' }, { do: 'hand', at: 'top' }]) a.do(m as ToServer)
  assert.equal(a.hand().length, 1)
})
test('cards of others in a hand go home, and their deck is shuffled too', t => {
  const { a, b, data, type } = table(t); a.do({ do: 'draw', n: 20 }); type('/ecw'); b.do({ do: 'agree', yes: true }); assert.equal(b.hand().length, 20)
  const own = data.seats[0].piles.Deck.map(c => c.id); b.do({ do: 'hand', to: 'Deck', at: 'shuffle' })
  assert.equal(data.seats[0].piles.Deck.length, 30); assert.equal(data.seats[1].piles.Deck.length, 30); assert.ok(!data.seats[0].piles.Deck.some(c => own.includes(c.id)))
})

test('tokens are told apart from cards that can go back to a hand', t => {
  const { a, type } = table(t); a.do({ do: 'draw', n: 1 }); a.do({ do: 'place', moves: [{ id: a.hand()[0].id, x: 0, z: 0 }], up: true }); type('/spawn Tok')
  assert.deepEqual(a.view.table.map(c => c.token), [undefined, true])
  a.do({ do: 'pile', ids: a.view.table.map(c => c.id), zone: HAND, at: 'top' }); assert.equal(a.view.table.length, 0); assert.equal(a.hand().length, 1)
})

test('what is dropped on a hand leaves tokens and cards of others in place, and the menu still takes them', t => {
  const { a, b, type, play, said, card } = table(t), drop = (ids: string[], v = a) => v.do({ do: 'pile', ids, zone: HAND, at: 'top', all: true, mine: true })
  const token = () => { type('/spawn Tok'); return a.view.table.at(-1)!.id }, tok = token(), own = play().id, his = play(b).id; a.do({ do: 'control', ids: [his] }); a.do({ do: 'draw', n: 2 })
  drop([tok]); assert.match(said(b), /leaves Tok in place/); drop([his]); assert.equal(a.view.table.length, 3); assert.equal(a.hand().length, 2); assert.equal(b.hand().length, 0)
  // With its attachments, and together with others: only what can go to the hand goes there.
  a.do({ do: 'attach', ids: [tok], to: own }); drop([own, his]); assert.equal(a.hand().length, 3); assert.deepEqual(a.view.table.map(c => c.id).sort(), [tok, his].sort()); assert.equal(card(tok).on, undefined)
  // A card of somebody else that came to this hand can still change its place in it.
  a.do({ do: 'pile', ids: [tok, his], zone: HAND, at: 'top', all: true }); assert.equal(a.view.table.length, 0); assert.equal(b.hand().length, 1); assert.equal(a.hand().length, 3)
  a.do({ do: 'propose', what: 'swap-clockwise' }); b.do({ do: 'agree', yes: true }); assert.equal(a.hand().length, 1); assert.equal(b.hand().length, 3)
  const first = b.hand()[0]; drop([first.id], b); assert.equal(b.hand().at(-1)!.front.name, first.front.name); assert.equal(b.hand().length, 3)
})
test('whose card lies in a shared zone is told only to those who see the card', t => {
  const { a, b, play, said } = table(t), into = (zone: string) => b.do({ do: 'pile', ids: [play(b).id], zone, at: 'top' })
  const drop = (zone: string) => { const pile = a.pile(zone, SHARED), top = Array.isArray(pile) ? pile[0] : null; a.do({ do: 'pile', ids: [top ? top.id : `~${SHARED}.0.${zone}`], zone: HAND, at: 'top', all: true, mine: true }) }
  into('*Stack'); into('*Pool'); assert.equal((a.pile('*Stack', SHARED) as { owner?: number }[])[0].owner, 1); assert.equal(a.pile('*Pool', SHARED), 1)
  drop('*Stack'); drop('*Pool'); assert.match(said(b), /leaves a card in place/); assert.equal(b.hand().length, 0); assert.equal(a.pile('*Pool', SHARED), 1); assert.equal((a.pile('*Stack', SHARED) as unknown[]).length, 1)
})
test('cards made while the cards on the table are hidden stay nameless', t => {
  const { type, a, b, all, said, again, rooms, room } = table(t, 3), links = (v = b) => v.got.flatMap(m => (m.t === 'log' ? m.lines : [])).at(-1)!.links
  type('/spawn Tok'); assert.equal(said(b), 'makes Tok'); assert.equal(links()![0].front.name, 'Tok'); type('/spawnx2 Tok'); assert.equal(said(b), 'makes 2 × Tok')
  a.do({ do: 'hide' }); const watcher = new Viewer(room, null); for (const v of [...all, watcher]) v.take()
  type('/spawn TokSecret'); assert.equal(said(b), 'makes a card'); assert.ok(!links()); type('/spawnx3 NoSecret'); assert.equal(said(b), 'makes 3 cards')
  a.do({ do: 'clone', ids: [a.view.table.at(-1)!.id], at: [{ x: 1, z: 1 }] }); assert.equal(said(b), 'makes a copy of a card')
  assert.equal(a.view.table.at(-1)!.front!.name, 'NoSecret', 'its owner sees it')
  // The hidden cards of somebody else change nothing.
  b.do({ do: 'spawn', name: 'Tok', at: [{ x: 0, z: 0 }] }); assert.equal(said(b), 'makes Tok')
  rooms.close(); const back = again().get(room.id)!
  for (const v of [b, all[2], watcher, new Viewer(back, null), new Viewer(back, null, b.key)]) assert.ok(!JSON.stringify(v.got).includes('Secret'))
  assert.ok(!JSON.stringify(back.saved.log).includes('Secret'))
})
test('the log names every place that cards come from', t => {
  const { a, b, said, play } = table(t), side = () => (a.pile('Side') as { id: string }[])[0].id, shown = () => b.got.flatMap(m => (m.t === 'shown' ? [m.from] : [])).at(-1)
  const both = (up: boolean, reveal = false) => { a.do({ do: 'draw', n: 1 }); b.take(); a.do({ do: 'place', moves: [a.hand().at(-1)!.id, '~0.3.Deck'].map(id => ({ id, x: 0, z: 0 })), up, ...(reveal ? { reveal } : {}) }) }
  both(true); assert.equal(said(b), 'puts 2 cards from their hand and their Deck on the table')
  both(false); assert.equal(said(b), 'puts 2 cards from their hand and their Deck on the table face down'); assert.ok(!/card\d+end/.test(JSON.stringify(b.got.filter(m => m.t === 'log'))))
  both(true, true); assert.match(said(b), /^reveals and puts Acard\d+end, Acard\d+end from their hand and their Deck on the table$/); assert.equal(shown(), 'their hand and their Deck')
  a.do({ do: 'draw', n: 2 }); a.do({ do: 'place', moves: a.hand().map(c => ({ id: c.id, x: 0, z: 0 })), up: true }); assert.equal(said(b), 'puts 2 cards from their hand on the table')
  // Into a pile: several places are left out of the log, and what is shown names them all.
  a.do({ do: 'draw', n: 1 }); a.do({ do: 'pile', ids: [a.hand()[0].id, side()], zone: 'Discard', at: 'top', reveal: true }); assert.match(said(b), /^reveals and moves \w+, \w+ to their Discard$/); assert.equal(shown(), 'their hand and their Side')
  a.do({ do: 'pile', ids: [play().id], zone: 'Discard', at: 'top', reveal: true }); assert.equal(shown(), 'the table')
  const [up, down] = [play(), play(a, false)]; a.do({ do: 'flip', ids: [up.id, down.id] }); assert.equal(said(b), 'turns 2 cards over, some of them face up'); a.do({ do: 'flip', ids: [down.id] }); a.do({ do: 'flip', ids: [up.id, down.id] }); assert.equal(said(b), 'turns 2 cards face up')
})
test('while a player hides their cards, the log does not tell which side of one is up', t => {
  const { a, b, room, said } = table(t), last = () => a.view.table.at(-1)!.id, log = (does: () => void) => { b.take(); does(); return said(b) }
  const put = (up: boolean, more = {}) => log(() => { a.do({ do: 'draw', n: 1 }); a.do({ do: 'place', moves: [{ id: a.hand()[0].id, x: 0, z: 0 }], up, ...more }) }), off = (up: boolean) => log(() => a.do({ do: 'transfer', from: 'Deck', to: TABLE, pick: 'top', at: 'top', up }))
  put(true); const [up] = a.view.table.map(c => c.id); put(false); const down = last(), flip = (...ids: string[]) => log(() => a.do({ do: 'flip', ids }))
  a.do({ do: 'hide' }); const from = room.saved.log.length
  for (const _ of [1, 2]) { assert.equal(flip(up), 'turns a card over'); assert.equal(flip(up, down), 'turns 2 cards over') }
  flip(up); assert.equal(flip(up, down), 'turns 2 cards over', 'both of them the same way'); flip(up)
  for (const side of [true, false, true]) assert.equal(log(() => a.do({ do: 'place', moves: [{ id: up, x: 1, z: 0 }], up: side })), 'turns over a card')
  assert.equal(put(true), put(false)); assert.equal(off(true), off(false)); assert.equal(put(false), 'puts a card from their hand on the table')
  assert.match(put(false, { reveal: true }), /^reveals and puts Acard\d+end from their hand on the table$/)
  assert.equal(log(() => a.do({ do: 'peek', id: last() })), 'looks at one of their cards on the table')
  assert.ok(room.saved.log.length > from); assert.ok(!/face.(up|down)/.test(JSON.stringify(room.saved.log.slice(from))))
  // Once they are shown again, it does.
  a.do({ do: 'hide' }); assert.match(flip(up), /^turns Acard\d+end face down$/); assert.match(put(false), / face down$/); assert.match(off(false), /, face down$/)
})
