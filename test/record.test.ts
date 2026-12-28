import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { Rooms, type Services } from '../server/rooms.ts'
import { deck, setup, Viewer } from './room.ts'

type Line = { what: string; seat?: number; text?: string; message?: Record<string, unknown>; changes?: Record<string, unknown> }
test('a recorded table writes down what players do, every card, and no passwords', t => {
  const s = setup(t), rooms = new Rooms({ ...(s.rooms as unknown as { s: Services }).s, records: join(s.dir, 'records') }); t.after(() => rooms.close())
  const room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), told = (v: Viewer) => JSON.stringify(v.got).includes('This table is recorded'); assert.ok(told(a) && told(b))
  a.do({ do: 'deck', text: deck('a'), name: 'mine' }); a.do({ do: 'draw', n: 2 }); a.do({ do: 'turnto', by: 1 }); a.do({ do: 'whisper', to: 1, text: 'psst' }); b.do({ do: 'reveal' }); a.do({ do: 'password', password: 'hunter2' }); a.do({ do: 'voice', on: true }); a.do({ do: 'signal', to: 'x', data: '192.168.7.7' }); room.leave(b.c!)
  const text = readFileSync(join(s.dir, 'records', `${room.id}.jsonl`), 'utf8'), lines = text.trim().split('\n').map(l => JSON.parse(l) as Line)
  for (const no of ['hunter2', a.key!, b.key!, '192.168.7.7']) assert.ok(!text.includes(no)); assert.equal(lines[0].what, 'open')
  assert.ok(lines.some(l => l.what === 'sent' && l.seat === 0 && l.message?.text === 'psst')); assert.ok(lines.some(l => l.what === 'refused' && l.seat === 1)); assert.ok(lines.some(l => l.what === 'log' && l.text === 'loads a deck of 32 cards')); assert.ok(lines.some(l => l.what === 'goes' && l.seat === 1))
  // Playing the changes back gives the hidden hand.
  const now: Record<string, unknown> = {}; for (const l of lines) Object.assign(now, l.changes); assert.deepEqual((now['pile 0/hand'] as string[][]).map(c => c[1]), a.hand().map(c => c.front.name)); assert.equal((now['pile 0/Deck'] as unknown[]).length, 28); assert.deepEqual(now.turn, { n: 1, phase: 0, seat: 0 })
})
test('without the setting nothing is recorded', t => {
  const { rooms, dir } = setup(t), a = new Viewer(rooms.create('test'), 'Ann'); a.do({ do: 'say', text: 'hi' }); assert.ok(!JSON.stringify(a.got).includes('recorded')); assert.ok(!existsSync(join(dir, 'records'))); assert.ok(readdirSync(dir).length)
})
test('somebody without a seat can speak, but not under the name of a player', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'); a.take(); room.speak('Claudio', ' Nice! ', 'en-US')
  assert.deepEqual(a.take(), [{ t: 'log', lines: [{ seat: null, name: 'Claudio', text: 'Nice!', chat: true, aloud: true, lang: 'en-US' }] }])
  assert.throws(() => room.speak('ann', 'x')); assert.throws(() => room.speak('Claudio', ' ')); room.speak('Claudio', 'Hm', '"><b>'); assert.ok(!JSON.stringify(a.take()).includes('lang'))
  const again = JSON.stringify(new Viewer(room, null).got); assert.ok(again.includes('Nice!') && !again.includes('aloud'))
})
test('what somebody without a seat says can stay silent', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'); a.take(); room.speak('Claudio', 'Psst', 'en-US', false)
  assert.deepEqual(a.take(), [{ t: 'log', lines: [{ seat: null, name: 'Claudio', text: 'Psst', chat: true }] }])
})
