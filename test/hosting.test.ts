import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import type { IncomingMessage } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { Admin } from '../server/admin.ts'
import { isHost, Limit, parsePublicUrl, whoIs } from '../server/limits.ts'
import type { Plugins } from '../server/plugins.ts'
import { Uploads } from '../server/uploads.ts'
import { deck, setup, Viewer } from './room.ts'

const req = (remoteAddress: string, headers: Record<string, string>) => ({ socket: { remoteAddress }, headers }) as unknown as IncomingMessage
const png = (n: number, extra = 60) => { const b = Buffer.alloc(40 + extra); b.writeUInt32BE(0x89504e47, 0); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(300, 16); b.writeUInt32BE(200, 20); b.writeUInt32BE(n, 36); return b }

test('only the computer itself is the host, and tunnels cannot pretend', () => {
  assert.ok(isHost(req('127.0.0.1', { host: 'localhost:3000' }))); assert.ok(isHost(req('::1', { host: '[::1]:3000' })))
  for (const r of [req('192.168.1.5', { host: 'localhost' }), req('127.0.0.1', { host: 'x.ts.net' }), req('127.0.0.1', { host: 'localhost', 'x-forwarded-for': '1.2.3.4' }), req('127.0.0.1', { host: 'localhost', 'cf-connecting-ip': '1.2.3.4' })]) assert.ok(!isHost(r))
  assert.equal(whoIs(req('127.0.0.1', { 'x-forwarded-for': '9.9.9.9, 1.2.3.4' })), '1.2.3.4'); assert.equal(whoIs(req('5.5.5.5', { 'x-forwarded-for': '1.2.3.4' })), '5.5.5.5'); assert.equal(whoIs(req('127.0.0.1', { 'x-forwarded-for': '<x>' })), '127.0.0.1')
  const nas = new Set(['192.168.0.9']); assert.equal(whoIs(req('::ffff:192.168.0.9', { 'x-forwarded-for': '1.2.3.4' }), nas), '1.2.3.4'); assert.equal(whoIs(req('192.168.0.8', { 'x-forwarded-for': '1.2.3.4' }), nas), '192.168.0.8')
  assert.ok(!isHost(req('192.168.0.9', { host: 'localhost' })), 'a proxy is never the host')
})
test('a limit allows a burst and then a steady pace, for each address apart', () => {
  const l = new Limit(3, 1), t = 1e6; assert.deepEqual([0, 0, 0, 0].map(() => l.ok('a', t)), [true, true, true, false]); assert.ok(l.ok('b', t)); assert.ok(l.ok('a', t + 1100)); assert.ok(!l.ok('a', t + 1200))
})
test('a password is asked of new people only, and never stored or sent', t => {
  const { rooms, again, dir } = setup(t), room = rooms.create('test', 'sesame'), ok = (k: string | null, p?: unknown) => room.admits(k, p)
  assert.match(ok(null), /has a password/); assert.match(ok(null, 'wrong'), /not the password/); assert.match(ok('no such key', { x: 1 }), /has a password/); assert.equal(ok(null, 'sesame'), 'yes')
  const a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'); assert.equal(ok(a.key), 'yes'); assert.ok(a.got.some(m => m.t === 'players' && m.locked))
  b.do({ do: 'password', password: 'mine' }); assert.equal(ok(null, 'sesame'), 'yes')
  for (let i = 0; i < 20; i++) ok(null, `guess ${i}`)
  assert.match(ok(null, 'sesame'), /Too many/); assert.equal(ok(a.key), 'yes')
  a.do({ do: 'password', password: 'walnut' }); room.save(); const text = readFileSync(join(dir, `${room.id}.json`), 'utf8'); assert.ok(!text.includes('walnut') && !text.includes('sesame'))
  for (const v of [a, b]) assert.ok(!JSON.stringify(v.got).includes(room.saved.password!.hash))
  rooms.close(); const back = again().get(room.id)!; assert.match(back.admits(null, 'sesame'), /not the/); assert.equal(back.admits(null, 'walnut'), 'yes')
  const c = new Viewer(back, null, a.key); c.do({ do: 'password', password: '' }); assert.equal(back.admits(null, undefined), 'yes')
})
test('a table lets in only so many, but always those who sit there', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'); for (let i = 0; i < 39; i++) new Viewer(room, null)
  assert.equal(room.admits(null, undefined), 'full'); assert.equal(room.admits(a.key, undefined), 'yes')
})
test('the host can send away a connected player, with all their windows, who cannot come back', t => {
  const { rooms, again } = setup(t), room = rooms.create('test', 'sesame'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), two = new Viewer(room, null, b.key), c = new Viewer(room, 'Cid'), w = new Viewer(room, 'Wim', null, true)
  const people = (v: Viewer) => v.got.findLast(m => m.t === 'players')!, bye = (v: Viewer) => v.got.findLast(m => m.t === 'gone'), id = (seat: number) => people(a).players.find(p => p.seat === seat)!.id
  for (const v of [a, c, w]) assert.ok(!JSON.stringify(v.got).includes(b.key!), 'nobody learns the key of somebody else')
  b.do({ do: 'deck', name: 'B', text: deck('B') }); b.do({ do: 'voice', on: true }); b.do({ do: 'gaze', gaze: { eye: [0, 1, 1], yaw: 0, pitch: 0 } }); c.do({ do: 'propose', what: 'shuffle-all' })
  // Only the host can, and not themselves.
  const bob = id(1); c.do({ do: 'sendaway', id: bob }); assert.match(JSON.stringify(c.got.at(-1)), /Only the host/); w.do({ do: 'sendaway', id: bob }); a.do({ do: 'sendaway', id: id(0) }); assert.match(JSON.stringify(a.got.at(-1)), /yourself/)
  a.do({ do: 'remove', seat: 1 }); assert.match(JSON.stringify(a.got.at(-1)), /connected again/); assert.ok(room.has(b.key!) && !b.closed && !a.closed)
  a.do({ do: 'sendaway', id: bob }); assert.ok(b.closed && two.closed && !a.closed && !c.closed && !w.closed); for (const v of [b, two]) { const m = bye(v); assert.ok(m?.t === 'gone' && m.away); assert.match(m.text, /sent you away/) }
  assert.deepEqual(people(c).players.map(p => p.name), ['Ann', 'Cid']); assert.equal(c.pile('Deck', 1), undefined); const voice = c.got.findLast(m => m.t === 'voice'); assert.ok(voice?.t === 'voice' && !voice.voices.length)
  const vote = c.got.findLast(m => m.t === 'vote'); assert.ok(vote?.t === 'vote' && vote.what === null); assert.ok(!new Viewer(room, null).got.some(m => m.t === 'gaze')); assert.match(JSON.stringify(c.got), /was sent away by the host/)
  // The old key is known, also without the password. Nothing they try gives them a place.
  assert.equal(room.admits(b.key, undefined), 'yes'); assert.match(room.admits(null, undefined), /password/)
  for (const back of [new Viewer(room, null, b.key), new Viewer(room, 'Bob', b.key), new Viewer(room, 'Bob', b.key, true)]) { assert.equal(back.c, null); assert.ok(back.closed); assert.equal(back.got.length, 1); assert.match(JSON.stringify(back.got), /neither watch nor sit down/) }
  // The seat is free for others. Once the table is closed it is all forgotten.
  assert.equal(new Viewer(room, 'Dan').seat, 1); assert.notEqual(id(1), bob); a.do({ do: 'sendaway', id: bob }); assert.ok(room.saved.players[1], 'the id is not that of the seat')
  rooms.close(); assert.equal(new Viewer(again().get(room.id)!, 'Bob', b.key).seat, 3)
})
test('a player who is not connected can come back after being removed, but not after being sent away', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), c = new Viewer(room, 'Cid'), id = a.got.findLast(m => m.t === 'players')!.players[2].id
  room.leave(b.c!); a.do({ do: 'remove', seat: 1 }); assert.ok(!room.has(b.key!)); assert.equal(new Viewer(room, 'Bob', b.key).seat, 1)
  // The connection broke while the host was asked.
  room.leave(c.c!); a.do({ do: 'sendaway', id }); assert.ok(!room.has(c.key!)); assert.equal(new Viewer(room, 'Cid', c.key).c, null)
})
test('saved games: everybody agrees, hands come back, newcomers start empty', t => {
  const { rooms, dir } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob')
  a.do({ do: 'deck', name: 'A', text: deck('A') }); b.do({ do: 'deck', name: 'B', text: deck('B') }); a.do({ do: 'draw', n: 3 }); b.do({ do: 'draw', n: 2 })
  const hand = a.hand().map(c => c.front.name); b.do({ do: 'save', name: ' first ' }); const list = b.got.findLast(m => m.t === 'saves'); assert.ok(list?.t === 'saves' && list.saves[0].name === 'first'); assert.ok(!JSON.stringify(list).includes('card'))
  a.do({ do: 'draw', n: 5 }); a.do({ do: 'stat', index: 0, op: '=', n: 3 }); const c = new Viewer(room, 'Cid'); c.do({ do: 'deck', name: 'C', text: deck('C') })
  a.do({ do: 'propose', what: 'load', name: 'nope' }); assert.match(JSON.stringify(a.got.at(-1)), /no such saved/)
  a.do({ do: 'propose', what: 'load', name: 'first' }); assert.ok(b.got.some(m => m.t === 'vote' && m.what === 'load' && m.name === 'first' && m.ask)); b.do({ do: 'agree', yes: true }); assert.equal(a.hand().length, 8); c.do({ do: 'agree', yes: true })
  assert.deepEqual(a.hand().map(q => q.front.name), hand); assert.equal(b.hand().length, 2); assert.equal(c.hand().length, 0); assert.equal(room.game.data.seats[0].stats[0], 20)
  // Nobody learns more than before from going back.
  assert.equal(typeof b.pile('hand', 0), 'number')
  a.do({ do: 'draw', n: 1 }); b.do({ do: 'leave' }); a.do({ do: 'propose', what: 'load', name: 'first' }); c.do({ do: 'agree', yes: true }); assert.equal(a.hand().length, 3); assert.equal(room.game.data.seats[1], undefined)
  c.do({ do: 'unsave', name: 'first' }); a.do({ do: 'saves' }); assert.ok((a.got.at(-1) as { saves: unknown[] }).saves.length === 1); a.do({ do: 'unsave', name: 'first' }); assert.ok((a.got.at(-1) as { saves: unknown[] }).saves.length === 0)
  for (const m of [{ do: 'save' }, { do: 'save', name: 5 }, { do: 'unsave' }, { do: 'propose', what: 'load' }]) room.receive(a.c!, m)
  assert.ok(existsSync(join(dir, `${room.id}.saves.json`)))
})
test('shared pictures have a limit together, and unused ones go', t => {
  const dir = mkdtempSync(join(tmpdir(), 'up-')); t.after(() => rmSync(dir, { recursive: true })); const u = new Uploads(dir, 250), a = u.add(png(1))!, b = u.add(png(2))!
  assert.throws(() => u.add(png(3)), /no room/); assert.equal(u.add(png(1)), a); u.tidy(new Set([a]), Date.now() - 1000); assert.equal(readdirSync(dir).length, 2)
  u.tidy(new Set([a]), Date.now() + 1000); assert.deepEqual(readdirSync(dir), [a]); assert.ok(u.add(png(2)) === b)
})
test('backups bring back deleted tables, and old tables go by themselves', async t => {
  const { rooms, dir: at } = setup(t), data = mkdtempSync(join(tmpdir(), 'data-')); t.after(() => rmSync(data, { recursive: true, force: true }))
  rmSync(at, { recursive: true }); mkdirSync(at); const link = join(data, 'rooms'); (await import('node:fs')).symlinkSync(at, link); const uploads = new Uploads(join(data, 'uploads'))
  const plugins = { installed: new Map() } as unknown as Plugins, admin = new Admin({ data, plugins, rooms, uploads, days: 30 })
  const room = rooms.create('test'), a = new Viewer(room, 'Ann'), pic = uploads.add(png(1))!; room.setPicture(a.key!, 'portrait', pic); a.do({ do: 'say', text: 'hello' }); a.do({ do: 'save', name: 'one' }); const empty = rooms.create('test')
  const s = await admin.status(); assert.equal(s.tables.length, 2); assert.deepEqual(s.tables.find(q => q.id === room.id)?.players, ['Ann']); assert.ok(s.free > 0); assert.ok(!JSON.stringify(s).includes(a.key!))
  const name = admin.backup(); rooms.remove(room.id); assert.ok(a.closed); assert.equal(rooms.get(room.id), null); a.do({ do: 'say', text: 'ghost' }); room.save(); assert.ok(!existsSync(join(at, `${room.id}.json`)))
  assert.throws(() => admin.putBack('../rooms')); assert.equal(admin.putBack(name), 1); const back = rooms.get(room.id)!; assert.ok(back.has(a.key!)); assert.ok(existsSync(join(at, `${room.id}.saves.json`)))
  // What is written later does not change the backup.
  const before = readFileSync(join(data, 'backups', name, 'rooms', `${room.id}.json`), 'utf8'), again = new Viewer(back, null, a.key); again.do({ do: 'say', text: 'later' }); back.save(); assert.equal(readFileSync(join(data, 'backups', name, 'rooms', `${room.id}.json`), 'utf8'), before)
  back.leave(again.c!); rooms.close()
  const old = (id: string, days: number) => { const d = new Date(Date.now() - days * 86_400_000); utimesSync(join(at, `${id}.json`), d, d) }; old(room.id, 20); old(empty.id, 2); admin.daily(); assert.deepEqual(rooms.list().map(q => q.id), [room.id])
  old(room.id, 40); admin.daily(); assert.equal(rooms.list().length, 1, 'only once a day'); admin.daily(Date.now() + 86_400_000); assert.equal(rooms.list().length, 0); assert.equal(admin.putBack(admin.backups()[0]), 1)
  writeFileSync(join(at, 'AAAAAAAAAAAA.json'), 'broken'); assert.equal(rooms.list().length, 2); assert.equal(rooms.get('AAAAAAAAAAAA'), null)
  for (let i = 1; i < 15; i++) admin.backup(`2020-01-${String(i).padStart(2, '0')}`); assert.equal(admin.backups().length, 10)
})
test('a portrait shows for the others, also for who comes later, until it is replaced or taken away', t => {
  const { rooms, again, dir } = setup(t), up = new Uploads(join(dir, 'up')), room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob')
  const seen = (v: Viewer) => { const m = v.got.findLast(q => q.t === 'players'); return m?.t === 'players' ? m.players.map(p => p.portrait) : null }
  const one = up.add(png(1))!, two = up.add(png(2))!; assert.deepEqual(seen(b), [null, null])
  assert.ok(room.setPicture(a.key!, 'portrait', one)); assert.deepEqual(seen(b), [`/up/${one}`, null]); assert.deepEqual(readFileSync(up.path(one)!), png(1)); assert.deepEqual(seen(new Viewer(room, null)), [`/up/${one}`, null])
  assert.ok(room.setPicture(a.key!, 'portrait', two)); assert.deepEqual(seen(b), [`/up/${two}`, null])
  // A new name or colour keeps the portrait, and nobody without a seat can change it.
  a.do({ do: 'profile', profile: { name: 'Anna', color: '#445566' } }); assert.ok(!room.setPicture('no such key', 'portrait', one)); assert.deepEqual(seen(b), [`/up/${two}`, null])
  rooms.close(); const back = again().get(room.id)!, a2 = new Viewer(back, null, a.key), c = new Viewer(back, 'Cid'); assert.equal(a2.seat, 0); assert.deepEqual(seen(c), [`/up/${two}`, null, null])
  assert.ok(back.setPicture(a.key!, 'portrait', null)); assert.deepEqual(seen(c), [null, null, null]); assert.deepEqual(seen(new Viewer(back, null)), [null, null, null])
})
test('parsePublicUrl validates origins and clears empty values', () => {
  assert.equal(parsePublicUrl(null), null)
  assert.equal(parsePublicUrl('   '), null)
  assert.equal(parsePublicUrl('https://foo-bar.trycloudflare.com/some/path?x=1'), 'https://foo-bar.trycloudflare.com')
  assert.equal(parsePublicUrl(' http://127.0.0.1:8080/ '), 'http://127.0.0.1:8080')
  for (const bad of ['javascript:alert(1)', 'ftp://example.com', 'https://user:pass@example.com', 'not a url', 123, {}]) {
    assert.equal(parsePublicUrl(bad), undefined, `expected invalid for ${String(bad)}`)
  }
})
test('rooms.setAddress broadcasts live address updates and applies to new joiners', t => {
  const { rooms } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann')
  assert.equal(rooms.address, null)
  const firstWelcome = a.got.find(m => m.t === 'welcome')
  assert.ok(firstWelcome?.t === 'welcome' && firstWelcome.room.address === null)

  rooms.setAddress('https://live-test.trycloudflare.com')
  assert.equal(rooms.address, 'https://live-test.trycloudflare.com')
  assert.deepEqual(a.got.at(-1), { t: 'address', address: 'https://live-test.trycloudflare.com' })

  const b = new Viewer(room, 'Bob')
  const bWelcome = b.got.find(m => m.t === 'welcome')
  assert.ok(bWelcome?.t === 'welcome' && bWelcome.room.address === 'https://live-test.trycloudflare.com')

  rooms.setAddress(null)
  assert.equal(rooms.address, null)
  assert.deepEqual(a.got.at(-1), { t: 'address', address: null })
  assert.deepEqual(b.got.at(-1), { t: 'address', address: null })

  const c = new Viewer(room, 'Cid')
  const cWelcome = c.got.find(m => m.t === 'welcome')
  assert.ok(cWelcome?.t === 'welcome' && cWelcome.room.address === null)
})
