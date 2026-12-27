import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { parseCommand, type GameCard, type Print } from '../server/game.ts'
import { type Room, Rooms, type Services } from '../server/rooms.ts'
import { pictureSize } from '../server/uploads.ts'
import { parsePluginInfo } from '../shared/lackey/plugininfo.ts'
import { applyState, type StateMessage, type TableView, type ToClient, type ToServer } from '../shared/messages.ts'
import { HAND, TABLE, zonesOf } from '../shared/zones.ts'

const zone = (l: string, owner: string, others: string) => `<gamezone><label>${l}</label><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`
const INFO = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Deck', 'no', 'no')}${zone('Discard', 'yes', 'yes')}${zone('Prizes', 'no', 'no')}${zone('Side', 'yes', 'no')}
  <deckzone><label>Main</label><shuffle>yes</shuffle><gamezonetoloadto>Deck</gamezonetoloadto></deckzone><deckzone><label>Side</label><gamezonetoloadto>Side</gamezonetoloadto></deckzone>
  <playerstat><label>Life</label><initialvalue>20</initialvalue></playerstat><definition><kind>ISYOURFACEDOWNVISIBLE</kind></definition></plugin>`)

function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'rooms-'))
  const pictures = { state: () => 'here', wantOnly: () => {} }
  const s = {
    dir, plugins: { installed: new Map([['test', { data: { info: INFO }, pictures }]]), folder: () => dir }, downloads: { keepOnly: () => {} },
    db: { find: (plugin: string, c: { name: string }): Print | undefined => (c.name.startsWith('No') ? undefined : { plugin, name: c.name, set: 'S', faces: [c.name], fields: { Text: `text ${c.name}` } }) },
    fronts: { front: (p: Print) => ({ url: `/img/${p.name}`, name: p.name, text: p.fields.Text }), back: () => '/img/back', face: () => null },
  } as unknown as Services
  const open = () => { const r = new Rooms(s); t.after(() => r.close()); return r }
  const rooms = open(); t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { rooms, again: open }
}
class Viewer {
  got: ToClient[] = []; view: TableView = { zones: {}, table: [] }; key: string | null = null; seat: number | null = null; closed = false
  c: ReturnType<Room['join']>; room: Room
  constructor(room: Room, name: string | null, key: string | null = null) {
    this.room = room
    this.c = room.join({ send: m => { this.got.push(JSON.parse(JSON.stringify(m))); if (m.t === 'state') this.view = applyState(this.view, m); if (m.t === 'welcome') { this.key = m.key; this.seat = m.you } }, close: () => { this.closed = true } }, key, name ? { name, color: '#112233' } : null)
  }
  do(m: ToServer) { this.room.receive(this.c!, m as unknown as Record<string, unknown>) }
  take() { const g = this.got; this.got = []; return g }
  pile(zone: string, seat = this.seat) { return this.view.zones[`${seat}/${zone}`] }
  hand() { return this.pile(HAND) as { id: string; front: { name: string } }[] }
  states() { return this.got.filter((m): m is StateMessage => m.t === 'state') }
}
const deck = (who: string, n = 30) => [...Array.from({ length: n }, (_, i) => `1 ${who}card${i}end`), 'Side:', `1 ${who}side0end`, `1 ${who}side1end`].join('\n')

test('no message ever tells a viewer about a card they may not see', t => {
  const { rooms } = setup(t)
  for (let game = 0; game < 12; game++) {
    const room = rooms.create('test'), players = ['Ann', 'Bob', 'Cy'].map(n => new Viewer(room, n)), all = [...players, new Viewer(room, null)]
    assert.equal(all[3].seat, null)
    players.forEach((p, i) => p.do({ do: 'deck', name: 'x', text: deck('ABC'[i]) }))
    const g = room.game, nameOf = (c: GameCard) => g.data.prints[c.print].name
    const cards = () => [...g.data.table, ...Object.values(g.data.seats).flatMap(s => Object.values(s.piles).flat())]
    const sees = (v: Viewer, c: GameCard) => (c.zone === TABLE ? c.up : c.zone === 'Discard' || (c.owner === v.seat && (c.zone === HAND || c.zone === 'Side')))
    // What a viewer can honestly know: they saw the card, and it has not been out of their sight in a hidden zone since.
    const known = new Map(all.map(v => [v, new Set<GameCard>()])), idNames = new Map(all.map(v => [v, new Map<string, string>()]))
    const learn = () => { for (const v of all) for (const c of cards()) if (sees(v, c)) known.get(v)!.add(c); else if (c.zone !== TABLE) known.get(v)!.delete(c) }
    const read = (v: Viewer) => {
      const ids = idNames.get(v)!; for (const m of v.states()) for (const c of [...m.table.set, ...Object.values(m.zones).flatMap(z => (Array.isArray(z) ? z : []))]) if (c.front) ids.set(c.id, c.front.name)
    }
    learn(); for (const v of all) { read(v); v.take() }
    const pick = <T>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)], zones = [HAND, 'Deck', 'Discard', 'Prizes', 'Side'], any = () => { const p = pick(players), mine = [...p.view.table.filter(c => c.owner === p.seat).map(c => c.id), ...zones.flatMap(z => { const q = p.pile(z); return Array.isArray(q) ? q.map(c => c.id) : Array.from({ length: q ?? 0 }, (_, i) => `~${p.seat}.${i}.${z}`) })]; return { p, ids: Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => pick(mine) ?? 'x') } }
    for (let step = 0; step < 150; step++) {
      const { p, ids } = any(), before = new Map(all.map(v => [v, new Set(cards().filter(c => sees(v, c)).map(nameOf))])), spot = () => Math.random() * 8 - 4
      const kind = pick(['draw', 'pile', 'pile', 'place', 'place', 'flip', 'shuffle', 'turn', 'damage', 'peek', 'browse', 'untap'] as const)
      const m: ToServer = kind === 'draw' ? { do: 'draw', n: pick([1, 2]) } : kind === 'pile' ? { do: 'pile', ids, zone: pick(zones), at: pick(['top', 'bottom', 1] as const) } : kind === 'place' ? { do: 'place', moves: ids.map(id => ({ id, x: spot(), z: spot() })), up: pick([true, false, undefined]) }
        : kind === 'shuffle' ? { do: 'shuffle', zone: pick(zones) } : kind === 'turn' ? { do: 'turn', ids, turn: 'next' } : kind === 'damage' ? { do: 'damage', ids, by: 1 } : kind === 'peek' ? { do: 'peek', id: ids[0] } : kind === 'browse' ? { do: 'browse', zone: pick(zones) } : kind === 'untap' ? { do: 'untap' } : { do: 'flip', ids }
      p.do(m)
      if (kind === 'shuffle' && 'zone' in m) for (const v of all) for (const c of cards()) if (c.owner === p.seat && c.zone === m.zone && !sees(v, c)) known.get(v)!.delete(c)
      learn()
      for (const v of all) {
        read(v); const now = new Set(cards().filter(c => sees(v, c)).map(nameOf))
        for (const msg of v.take()) {
          if (v === p && (msg.t === 'peek' || msg.t === 'browse')) continue
          assert.ok(msg.t !== 'peek' && msg.t !== 'browse', 'looking at cards is private')
          for (const [name] of JSON.stringify(msg).matchAll(/[ABC](card|side)\d+end/g)) assert.ok(now.has(name) || before.get(v)!.has(name), `${kind}: viewer ${v.seat} was told about ${name}`)
        }
        // A face-down card may only carry a name-tag the viewer could have followed with their own eyes.
        for (const c of cards()) if (!sees(v, c) && c.zone === TABLE && !(v === p && c.owner === v.seat)) { const name = idNames.get(v)!.get(c.id); if (name) assert.ok(known.get(v)!.has(c), `${kind}: viewer ${v.seat} can recognise ${name}`) }
        // Changes add up to exactly what a newcomer would be sent.
        assert.deepEqual(v.view, JSON.parse(JSON.stringify(g.view(v.seat, q => ({ url: `/img/${q.name}`, name: q.name, text: q.fields.Text })))))
        assert.ok(all.every(w => w.view.table.every(c => c.up === !!c.front)))
      }
      assert.equal(cards().length, 96); assert.equal(new Set(cards().map(c => c.id)).size, 96)
    }
  }
})
test('hidden zones are only numbers, and shuffling gives new names', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'); a.do({ do: 'deck', name: 'x', text: deck('A') })
  assert.equal(b.pile('Deck', 0), 30); assert.equal(a.pile('Deck'), 30); assert.equal(b.pile('Side', 0), 2); assert.equal((a.pile('Side') as unknown[]).length, 2)
  a.do({ do: 'draw', n: 3 }); assert.equal(b.pile(HAND, 0), 3); assert.equal(a.hand().length, 3)
  assert.deepEqual(a.states().at(-1)!.moves.map(m => m[0]), ['~0.29.Deck', '~0.28.Deck', '~0.27.Deck']); assert.deepEqual(b.states().at(-1)!.moves.map(m => m[1]), ['~0.2.hand', '~0.1.hand', '~0.0.hand'])
  const ids = a.hand().map(c => c.id); a.do({ do: 'shuffle', zone: HAND }); assert.ok(a.hand().every(c => !ids.includes(c.id)))
})
test('playing the oldest or newest card of a hand looks the same to others', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'); a.do({ do: 'deck', name: 'x', text: deck('A') }); a.do({ do: 'draw', n: 5 })
  for (const i of [0, 3]) { a.do({ do: 'place', moves: [{ id: a.hand()[i].id, x: 0, z: 0 }], up: false }); assert.match(b.states().at(-1)!.moves[0][0], /^~0\.(4|3)\.hand$/) }
  assert.deepEqual(b.states().slice(-2).map(m => m.moves[0][0]), ['~0.4.hand', '~0.3.hand'])
})
test('players can only touch their own cards', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob'), w = new Viewer(room, null)
  a.do({ do: 'deck', name: 'x', text: deck('A') }); a.do({ do: 'draw', n: 1 }); a.do({ do: 'place', moves: [{ id: a.hand()[0].id, x: 1, z: 1 }], up: false })
  const before = JSON.stringify(room.game.data), id = a.view.table[0].id
  for (const v of [b, w]) for (const m of [{ do: 'flip', ids: [id] }, { do: 'pile', ids: [id, '~0.3.Deck'], zone: HAND, at: 'top' }, { do: 'place', moves: [{ id, x: 0, z: 0 }] }, { do: 'peek', id }, { do: 'damage', ids: [id], by: 3 }, { do: 'turn', ids: [id], turn: 1 }] as ToServer[]) v.do(m)
  assert.equal(JSON.stringify(room.game.data), before); assert.ok(!b.got.some(m => m.t === 'peek'))
  a.do({ do: 'peek', id }); assert.ok(a.got.some(m => m.t === 'peek')); assert.ok(b.got.some(m => m.t === 'log' && /looks at one of/.test(m.lines[0].text)))
})
test('a seat, its cards and the log survive a reload and a server restart', t => {
  const { rooms, again } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob')
  a.do({ do: 'deck', name: 'My deck', text: deck('A') }); a.do({ do: 'draw', n: 4 }); a.do({ do: 'stat', index: 0, by: -3 }); a.do({ do: 'say', text: 'hello' })
  const hand = a.hand(); room.leave(a.c!); rooms.close()
  const later = again().get(room.id)!, back = new Viewer(later, null, a.key), stranger = new Viewer(later, null, 'wrong')
  assert.equal(back.seat, 0); assert.deepEqual(back.hand(), hand); assert.equal(stranger.seat, null); assert.equal(stranger.pile(HAND, 0), 4)
  const p = back.got.findLast(m => m.t === 'players'); assert.ok(p?.t === 'players' && p.players[0].stats[0] === 17 && p.players[0].deck === 'My deck' && p.players[0].online && !p.players[1].online)
  assert.ok(back.got.some(m => m.t === 'log' && m.lines.some(l => l.text === 'hello')))
  assert.ok(!JSON.stringify(back.got).includes(b.key!), 'keys of others stay secret'); assert.ok(!JSON.stringify(stranger.got).includes(a.key!))
  assert.equal(again().get('../../etc/pwd'), null); assert.equal(again().get('AAAAAAAAAAAA'), null); later.close()
})
test('seats fill up, are freed again, and only the host removes absent players', t => {
  const room = setup(t).rooms.create('test'), v = Array.from({ length: 10 }, (_, i) => new Viewer(room, `P${i}`)); assert.deepEqual(v.map(p => p.seat), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  assert.equal(new Viewer(room, 'Late').seat, null)
  v[3].do({ do: 'deck', name: 'x', text: deck('A') }); v[3].do({ do: 'place', moves: [{ id: '~3.0.Deck', x: 0, z: 0 }], up: true }); v[3].do({ do: 'leave' })
  assert.ok(v[3].closed); assert.equal(v[0].view.table.length, 0); assert.equal(v[0].pile('Deck', 3), undefined); assert.equal(new Viewer(room, 'New').seat, 3)
  v[0].do({ do: 'remove', seat: 5 }); assert.ok(room.saved.players[5]); room.leave(v[5].c!); v[1].do({ do: 'remove', seat: 5 }); assert.ok(room.saved.players[5]); v[0].do({ do: 'remove', seat: 5 }); assert.ok(!room.saved.players[5])
  v[0].do({ do: 'leave' }); assert.equal(room.saved.host, 1)
})
test('decks: zones, unknown cards, wrong files, starting again', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann')
  a.do({ do: 'deck', name: 'x', text: 'garbage' }); a.do({ do: 'deck', name: 'x', file: '../../secret.dek' }); a.do({ do: 'draw', n: 1 }); assert.equal(a.got.filter(m => m.t === 'notice').length, 3)
  a.do({ do: 'deck', name: 'x', text: '3 One\n2 Nope\nPrizes:\n1 Two\nOdd zone:\n1 Three' }); assert.equal(a.pile('Deck'), 3); assert.equal(a.pile('Prizes'), 1)
  assert.match(JSON.stringify(a.got.at(-1)), /Nope.*Odd zone/)
  a.do({ do: 'draw', n: 2 }); a.do({ do: 'restart' }); assert.equal(a.pile('Deck'), 3); assert.equal(a.hand().length, 0)
})
test('odd messages are ignored', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'); a.do({ do: 'deck', name: 'x', text: deck('A') }); const before = JSON.stringify(room.game.data)
  for (const m of [{}, { do: 'draw' }, { do: 'draw', n: 0.5 }, { do: 'draw', n: -1 }, { do: 'pile', ids: 'x', zone: 'Deck', at: 'top' }, { do: 'pile', ids: [1], zone: 'Deck', at: 'top' }, { do: 'pile', ids: ['~0.1.Deck'], zone: '__proto__', at: 'top' }, { do: 'place', moves: [{ id: '~0.1.Deck', x: NaN, z: 0 }] }, { do: 'place', moves: [null] }, { do: 'turn', ids: ['a'], turn: 9 }, { do: 'flip', ids: ['~0.0.constructor', '~0.0.__proto__', '~1.0.Deck', '~0.999.Deck'] }, { do: 'gaze', gaze: { eye: [1, 2], yaw: 0, pitch: 0 } }, { do: 'roll', dice: ['d7'] }, { do: 'profile', profile: { name: ' ', color: 'red' } }, { do: 'remove', seat: '__proto__' }, { do: 'constructor' }]) room.receive(a.c!, m)
  assert.equal(JSON.stringify(room.game.data), before); assert.equal(parseCommand({ do: 'stat', index: 0, by: 1e9 }), null)
})
test('every plugin gets a hand, a deck and separate places on the mat', () => {
  const z = zonesOf({ zones: Array.from({ length: 18 }, (_, i) => ({ label: `Zone ${i}`, owner: true, others: true, shared: false })), deckZones: [] })
  assert.ok(z.zones.some(q => q.key === HAND)); const at = z.zones.filter(q => q.key !== HAND).map(q => `${q.x} ${q.z}`); assert.equal(new Set(at).size, 18)
})
test('uploaded pictures are measured by content', () => {
  const png = Buffer.alloc(60); png.writeUInt32BE(0x89504e47, 0); png.write('IHDR', 12, 'latin1'); png.writeUInt32BE(300, 16); png.writeUInt32BE(200, 20); assert.deepEqual(pictureSize(png), { type: 'png', w: 300, h: 200 })
  assert.equal(pictureSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null); assert.equal(pictureSize(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(60)])), null)
})
