import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseLine } from '../shared/commands.ts'
import { type ToClient, WATCHERS } from '../shared/messages.ts'
import { voiceServers } from '../server/voice.ts'
import { setup, Viewer } from './room.ts'

type Voices = Extract<ToClient, { t: 'voice' }>
const last = (v: Viewer) => v.got.findLast((m): m is Voices => m.t === 'voice')
const signals = (v: Viewer) => v.got.filter(m => m.t === 'signal')

test('players who talk are introduced to each other, and signals reach only the one they are for', t => {
  const room = setup(t).rooms.create('test'), [a, b, c] = ['Ann', 'Bob', 'Cid'].map(n => new Viewer(room, n)), w = new Viewer(room, null)
  a.do({ do: 'signal', to: 'x', data: 'early' }); a.do({ do: 'voice', on: true }); b.do({ do: 'voice', on: true, muted: true })
  const [ia, ib] = [last(a)!.you!, last(b)!.you!]; assert.ok(ia && ib && ia !== ib); assert.deepEqual(last(c)!.voices, [{ id: ia, seat: 0, muted: false }, { id: ib, seat: 1, muted: true }]); assert.equal(last(c)!.you, null)
  a.do({ do: 'signal', to: ib, data: 'hi' }); assert.deepEqual(signals(b), [{ t: 'signal', from: ia, data: 'hi' }]); assert.equal(signals(a).length + signals(c).length + signals(w).length, 0)
  // Those who are not in the voice chat, and those who watch without a name, cannot reach anybody. Neither can huge or odd messages.
  c.do({ do: 'signal', to: ia, data: 'no' }); w.do({ do: 'voice', on: true }); w.do({ do: 'signal', to: ia, data: 'no' }); b.do({ do: 'signal', to: ia, data: 'x'.repeat(20_001) }); room.receive(b.c!, { do: 'signal', to: ia, data: { a: 1 } })
  assert.equal(signals(a).length, 0); assert.equal(last(a)!.voices.length, 2)
  b.do({ do: 'voice', on: true }); assert.equal(last(b)!.you, ib); assert.equal(last(a)!.voices[1].muted, false)
  assert.equal(last(new Viewer(room, 'Dan'))!.voices.length, 2)
})
test('a player has one voice, and it goes with them', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), again = new Viewer(room, null, a.key)
  a.do({ do: 'voice', on: true }); b.do({ do: 'voice', on: true }); const old = last(a)!.you
  again.do({ do: 'voice', on: true }); assert.equal(last(a)!.you, null); assert.notEqual(last(again)!.you, old); assert.equal(last(b)!.voices.length, 2)
  room.leave(again.c!); assert.deepEqual(last(b)!.voices.map(v => v.seat), [1]); b.do({ do: 'voice', on: false }); assert.deepEqual(last(a)!.voices, [])
})
test('those who watch are heads with a portrait who can talk and listen, but not play', t => {
  const s = setup(t), room = s.rooms.create('test'), a = new Viewer(room, 'Ann'), w = new Viewer(room, 'Wim', null, true), x = new Viewer(room, 'Xi', null, true), unseen = new Viewer(room, null)
  const people = (v: Viewer) => v.got.findLast(m => m.t === 'players')!, gazes = (v: Viewer) => v.got.filter(m => m.t === 'gaze')
  assert.deepEqual([w.seat, w.head, x.head, unseen.head, unseen.key], [null, WATCHERS, WATCHERS + 1, null, null])
  assert.deepEqual(people(a).watchers.map(q => q.name), ['Wim', 'Xi']); assert.equal(people(a).players.length, 1); assert.equal(people(a).watching, 3)
  const gaze = { eye: [1, 5, -9], yaw: 3, pitch: 0.2 }; w.do({ do: 'gaze', gaze }); unseen.do({ do: 'gaze', gaze })
  for (const v of [a, x, unseen, new Viewer(room, 'Bob')]) assert.deepEqual(gazes(v), [{ t: 'gaze', seat: WATCHERS, gaze }]); assert.equal(gazes(w).length, 0)
  a.do({ do: 'voice', on: true }); w.do({ do: 'voice', on: true, listens: true }); assert.equal(last(a)!.voices[1].listens, true); const id = last(w)!.you!
  w.do({ do: 'signal', to: last(a)!.you!, data: 'hi' }); assert.equal(signals(a).length, 1)
  // Taking up the microphone keeps the connections. Two who watch do not push each other out.
  w.do({ do: 'voice', on: true }); x.do({ do: 'voice', on: true }); assert.equal(last(w)!.you, id); assert.deepEqual(last(a)!.voices.map(v => [v.seat, v.listens]), [[0, undefined], [WATCHERS, undefined], [WATCHERS + 1, undefined]])
  assert.ok(room.knows(w.key!) && !room.has(w.key!)); assert.ok(room.setPicture(w.key!, 'portrait', 'w.jpg')); assert.ok(!room.setPicture(w.key!, 'mat', 'w.jpg'))
  assert.equal(people(a).watchers[0].portrait, '/up/w.jpg'); assert.ok(s.rooms.pictures().has('w.jpg'))
  w.do({ do: 'profile', profile: { name: 'Will', color: '#445566' } }); assert.equal(people(a).watchers[0].name, 'Will')
  const lines = room.saved.log.length; w.do({ do: 'draw', n: 1 }); w.do({ do: 'say', text: 'no' }); w.do({ do: 'leave' }); assert.equal(room.saved.log.length, lines)
  room.leave(w.c!); assert.deepEqual(people(a).watchers.map(q => q.name), ['Xi']); assert.equal(last(a)!.voices.length, 2); assert.ok(!s.rooms.pictures().has('w.jpg')); assert.ok(!room.knows(w.key!))
  const back = new Viewer(room, 'Wim', null, true); assert.equal(back.head, WATCHERS); assert.equal(gazes(back).length, 0)
})
test('the host can send away somebody who watches, who can neither watch nor sit down again', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), w = new Viewer(room, 'Wim', null, true), x = new Viewer(room, 'Xi', null, true), two = new Viewer(room, 'Wim', w.key, true)
  const people = (v: Viewer) => v.got.findLast(m => m.t === 'players')!, id = people(a).watchers[0].id, sent = (v: Viewer) => v.got.findLast(m => m.t === 'gone')?.text
  assert.equal(two.key, w.key); assert.deepEqual(people(a).watchers.map(q => q.id === id), [true, false, true]); for (const v of [a, b, x]) assert.ok(!JSON.stringify(v.got).includes(w.key!), 'nobody learns the key of somebody else')
  room.setPicture(w.key!, 'portrait', 'w.jpg'); assert.deepEqual(people(a).watchers.map(q => q.portrait), ['/up/w.jpg', null, '/up/w.jpg'])
  b.do({ do: 'sendaway', id }); assert.match(JSON.stringify(b.got.at(-1)), /Only the host/); x.do({ do: 'sendaway', id }); a.do({ do: 'sendaway', id: 'nobody' }); room.receive(a.c!, { do: 'sendaway' }); assert.equal(people(a).watchers.length, 3)
  w.do({ do: 'voice', on: true }); a.do({ do: 'sendaway', id }); assert.ok(w.closed && two.closed && !x.closed && !b.closed); assert.match(sent(w)!, /sent you away/); assert.deepEqual(people(a).watchers.map(q => q.name), ['Xi']); assert.deepEqual(last(a)!.voices, [])
  for (const back of [new Viewer(room, 'Other', w.key, true), new Viewer(room, null, w.key), new Viewer(room, 'Wim', w.key)]) { assert.equal(back.c, null); assert.ok(back.closed); assert.match(sent(back)!, /sent you away/); assert.equal(back.got.length, 1) }
  assert.equal(people(a).watching, 1); assert.equal(people(a).players.length, 2)
  // Without the key they are somebody new.
  assert.ok(new Viewer(room, 'Wim', null, true).c)
})
test('the host can send away one of those who watch without a profile, and learns nothing about them', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), cid = new Viewer(room, 'Cid'), people = (v: Viewer) => v.got.findLast(m => m.t === 'players')!, was = people(a).players[2].id
  // Cid lost the seat, and comes back in a browser that has no profile any more.
  room.leave(cid.c!); a.do({ do: 'remove', seat: 2 }); const w = new Viewer(room, 'Wim', null, true), [x, y, z] = [cid.key, null, null].map(key => new Viewer(room, null, key)), two = new Viewer(room, null, cid.key)
  const list = () => people(a).unnamed, id = list()[0].id; assert.deepEqual(list().map(q => q.n), [1, 2, 3, 4]); assert.equal(new Set(list().map(q => q.id)).size, 4); assert.deepEqual(Object.keys(list()[0]).sort(), ['id', 'n']); assert.equal(people(a).watching, 5)
  for (const v of [a, b, w, x, y]) assert.ok(!JSON.stringify(people(v).unnamed).includes(was) && !JSON.stringify(v.got).includes(cid.key!), 'not even that they sat here before')
  b.do({ do: 'sendaway', id }); assert.match(JSON.stringify(b.got.at(-1)), /Only the host/); w.do({ do: 'sendaway', id }); a.do({ do: 'sendaway', id: was }); room.receive(a.c!, { do: 'sendaway' }); assert.equal(list().length, 4)
  // Both windows of one browser go. The others keep their numbers, and somebody new gets a free one.
  a.do({ do: 'sendaway', id }); assert.ok(x.closed && two.closed && ![a, b, w, y, z].some(v => v.closed)); assert.match(JSON.stringify(x.got.at(-1)), /sent you away.*"away":true/); assert.deepEqual(list().map(q => q.n), [2, 3]); assert.match(JSON.stringify(b.got), /sends away Unnamed 1, who was watching/)
  for (const back of [new Viewer(room, null, cid.key), new Viewer(room, 'Cid', cid.key), new Viewer(room, 'Cid', cid.key, true)]) { assert.equal(back.c, null); assert.match(JSON.stringify(back.got), /neither watch nor sit down/) }
  // Without a key one goes alone.
  a.do({ do: 'sendaway', id: list()[0].id }); assert.ok(y.closed && !z.closed && !w.closed); const late = new Viewer(room, null); assert.deepEqual(list().map(q => q.n), [3, 1]); room.leave(late.c!); assert.deepEqual(list().map(q => q.n), [3])
})
test('the host can keep a table to players only', t => {
  const { rooms, again } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), w = new Viewer(room, 'Wim', null, true), unseen = new Viewer(room, null), only = (v: Viewer) => v.got.findLast(m => m.t === 'players')!.playersOnly
  for (const v of [b, w]) v.do({ do: 'playersonly', on: true }); assert.ok(!only(a)); assert.match(JSON.stringify(b.got.at(-1)), /Only the host/)
  a.do({ do: 'playersonly', on: true }); assert.ok(only(b)); assert.ok(w.closed && unseen.closed && !a.closed && !b.closed); assert.match(JSON.stringify(w.got.at(-1)), /players only/)
  for (const v of [new Viewer(room, 'Wim', w.key, true), new Viewer(room, null)]) { assert.equal(v.c, null); assert.match(JSON.stringify(v.got), /You cannot watch: .*players only/) }
  rooms.close(); const back = again().get(room.id)!, a2 = new Viewer(back, null, a.key), b2 = new Viewer(back, null, b.key, true); assert.deepEqual([a2.seat, b2.seat], [0, 1]); assert.ok(only(a2))
  for (let i = 2; i < 10; i++) assert.equal(new Viewer(back, `P${i}`).seat, i)
  const late = new Viewer(back, 'Late'); assert.equal(late.c, null); assert.match(JSON.stringify(late.got), /All seats are taken, and you cannot watch/)
  a2.do({ do: 'playersonly', on: false }); assert.ok(new Viewer(back, 'Late').head !== null)
})
test('voice servers are read from the setting', () => {
  assert.deepEqual(voiceServers(''), []); assert.deepEqual(voiceServers('stun:a.example:3478  turn:me:s3:cret@b.example:3478'), [{ urls: 'stun:a.example:3478' }, { urls: 'turn:b.example:3478', username: 'me', credential: 's3:cret' }])
  for (const bad of ['a.example', 'turn:b.example:3478', 'https://a.example']) assert.throws(() => voiceServers(bad), /VOICE_SERVERS/)
})
test('/tts is read aloud once, by those who are there', t => {
  const line = (s: string) => parseLine(s, { room: { zones: [] } as never, ids: [], me: 0, spots: () => [] })
  assert.deepEqual(line('/tts Hello, 2 you').steps, [{ do: 'say', text: 'Hello, 2 you', aloud: true }]); assert.match(line('/tts').errors[0], /such as/)
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), w = new Viewer(room, null), heard = (v: Viewer) => v.got.flatMap(m => (m.t === 'log' ? m.lines : [])).filter(l => l.text === 'Hello')
  a.do({ do: 'say', text: 'Hello', aloud: true }); for (const v of [a, w]) assert.deepEqual(heard(v), [{ seat: 0, name: 'Ann', text: 'Hello', chat: true, aloud: true }])
  assert.deepEqual(heard(new Viewer(room, null)), [{ seat: 0, name: 'Ann', text: 'Hello', chat: true }])
})
