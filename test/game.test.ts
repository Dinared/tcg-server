import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseCommand, type GameCard } from '../server/game.ts'
import { pictureSize } from '../server/uploads.ts'
import type { ToServer } from '../shared/messages.ts'
import { HAND, SHARED, TABLE, zonesOf } from '../shared/zones.ts'
import { deck, setup, Viewer } from './room.ts'

test('no message ever tells a viewer about a card they may not see', t => {
  const { rooms } = setup(t)
  for (let game = 0; game < 12; game++) {
    const room = rooms.create('test'), players = ['Ann', 'Bob', 'Cy'].map(n => new Viewer(room, n)), all = [...players, new Viewer(room, null)]
    assert.equal(all[3].seat, null)
    players.forEach((p, i) => p.do({ do: 'deck', name: 'x', text: deck('ABC'[i]) }))
    const g = room.game, nameOf = (c: GameCard) => g.data.prints[c.print].name
    const cards = () => g.cards()
    const sees = (v: Viewer, c: GameCard) => (c.zone === TABLE ? c.up && (!g.data.seats[c.holder].hidden || c.holder === v.seat) : c.zone === 'Discard' || c.zone === '*Stack' || (c.zone === '*Known' && v.seat !== null) || (c.holder === v.seat && (c.zone === HAND || c.zone === 'Side')))
    // What a viewer can honestly know: they saw the card, and it has not been out of their sight in a hidden zone since.
    const known = new Map(all.map(v => [v, new Set<GameCard>()])), idNames = new Map(all.map(v => [v, new Map<string, string>()]))
    const learn = () => { for (const v of all) for (const c of cards()) if (sees(v, c)) known.get(v)!.add(c); else if (c.zone !== TABLE) known.get(v)!.delete(c) }
    const read = (v: Viewer) => {
      const ids = idNames.get(v)!; for (const m of v.states()) for (const c of [...m.table.set, ...Object.values(m.zones).flatMap(z => (Array.isArray(z) ? z : []))]) if (c?.front) ids.set(c.id, c.front.name)
    }
    learn(); for (const v of all) { read(v); v.take() }
    const pick = <T>(l: readonly T[]) => l[Math.floor(Math.random() * l.length)], zones = [HAND, 'Deck', 'Discard', 'Prizes', 'Side', '*Stack', '*Pool', '*Known'], any = () => { const p = pick(players), mine = [...p.view.table.filter(c => c.holder === p.seat).map(c => c.id), ...zones.flatMap(z => { const at = z[0] === '*' ? SHARED : p.seat, q = p.pile(z, at); return Array.isArray(q) ? q.flatMap((c, i) => (c ? [c.id] : [`~${at}.${i}.${z}`])) : Array.from({ length: q ?? 0 }, (_, i) => `~${at}.${i}.${z}`) })]; return { p, ids: Array.from({ length: 1 + Math.floor(Math.random() * 3) }, () => pick(mine) ?? 'x') } }
    for (let step = 0; step < 150; step++) {
      const { p, ids } = any(), before = new Map(all.map(v => [v, new Set(cards().filter(c => sees(v, c)).map(nameOf))])), spot = () => Math.random() * 8 - 4
      const kind = pick(['draw', 'pile', 'pile', 'place', 'place', 'flip', 'shuffle', 'turn', 'counter', 'peek', 'browse', 'all', 'transfer', 'control', 'attach', 'detach', 'hide', 'show', 'swap', 'note', 'arrow', 'hands'] as const)
      const m: ToServer = kind === 'draw' ? { do: 'draw', n: pick([1, 2]) } : kind === 'pile' ? { do: 'pile', ids, zone: pick(zones), at: pick(['top', 'bottom', 1] as const), reveal: pick([true, false]) } : kind === 'place' ? { do: 'place', moves: ids.map(id => ({ id, x: spot(), z: spot() })), up: pick([true, false, undefined]), reveal: pick([true, false]) }
        : kind === 'shuffle' ? { do: 'shuffle', zone: pick(zones) } : kind === 'turn' ? { do: 'turn', ids, turn: 'next' } : kind === 'counter' ? { do: 'counter', ids, color: 'red', by: 1 } : kind === 'peek' ? { do: 'peek', id: ids[0] } : kind === 'browse' ? { do: 'browse', zone: pick(zones), n: pick([1, 3, undefined]) as number } : kind === 'all' ? { do: 'all', turn: 0 }
        : kind === 'transfer' ? { do: 'transfer', from: pick(zones), to: pick([...zones, TABLE]), pick: pick(['top', 'bottom', 'random'] as const), at: pick(['top', 'bottom'] as const), n: pick([1, 3]), reveal: pick([true, false]), up: pick([true, false]), spots: [{ x: 0, z: 0 }] } : kind === 'control' ? { do: 'control', ids: [pick(g.data.table)?.id ?? 'x'] } : kind === 'attach' ? { do: 'attach', ids, to: pick(g.data.table)?.id ?? 'x' } : kind === 'detach' ? { do: 'attach', ids, to: null }
        : kind === 'hide' ? { do: 'hide' } : kind === 'show' ? { do: 'show', zone: pick(zones), n: 2, to: pick([null, 0, 1, 2]) } : kind === 'note' ? { do: 'note', ids, text: 'hm' } : kind === 'arrow' ? { do: 'arrow', from: { id: pick(g.data.table)?.id ?? 'x' }, to: { x: 1, z: 1 } } : kind === 'hands' ? { do: 'fill', n: 4 } : kind === 'swap' ? { do: 'propose', what: pick(['swap-clockwise', 'swap-counterclockwise', 'shuffle-all'] as const) } : { do: 'flip', ids }
      p.do(m); if (kind === 'swap') for (const q of players) if (q !== p) q.do({ do: 'agree', yes: true })
      if (kind === 'shuffle' && 'zone' in m) for (const v of all) for (const c of cards()) if ((c.holder === p.seat || c.holder === SHARED) && c.zone === m.zone && !sees(v, c)) known.get(v)!.delete(c)
      learn()
      for (const v of all) {
        read(v); const now = new Set(cards().filter(c => sees(v, c)).map(nameOf))
        for (const msg of v.take()) {
          if (msg.t === 'state') assert.ok((msg.played ?? []).every(id => v.view.table.some(c => c.id === id && c.front)), `${kind}: viewer ${v.seat} was told that a hidden card was played`)
          if (v === p && (msg.t === 'peek' || msg.t === 'browse')) continue
          assert.ok(msg.t !== 'peek' && msg.t !== 'browse', 'looking at cards is private')
          if ('reveal' in m && m.reveal) {
            if (msg.t === 'shown') { assert.ok(msg.brief && !/~|"id"/.test(JSON.stringify(msg))); continue }
            if (msg.t === 'log' && /reveals/.test(msg.lines[0].text)) continue
          } else assert.ok(msg.t !== 'shown' || !msg.brief, 'revealed without being asked')
          if (kind === 'show') {
            const to: number | null = (m as { to: number | null }).to; assert.ok(msg.t !== 'shown' || to === null || to === v.seat, 'shown to the wrong player')
            if (msg.t === 'shown') { assert.ok(!/~|"id"/.test(JSON.stringify(msg))); continue }
            if (msg.t === 'log' && to === null) continue
          }
          for (const [name] of JSON.stringify(msg).matchAll(/[ABC](card|side)\d+end/g)) assert.ok(now.has(name) || before.get(v)!.has(name), `${kind}: viewer ${v.seat} was told about ${name}`)
        }
        // A face-down card may only carry a name-tag the viewer could have followed with their own eyes.
        for (const c of cards()) if (!sees(v, c) && c.zone === TABLE && !(v === p && c.holder === v.seat)) { const name = idNames.get(v)!.get(c.id); if (name) assert.ok(known.get(v)!.has(c), `${kind}: viewer ${v.seat} can recognise ${name}`) }
        // Changes add up to exactly what a newcomer would be sent.
        assert.deepEqual(v.view, JSON.parse(JSON.stringify(g.view(v.seat, (q, inPlay) => ({ url: `/img/${q.name}`, name: q.name, text: q.fields.Text, ...(inPlay ? { art: { url: `/art/${q.name}` } } : {}) }), () => '/img/other'))))
        assert.ok(all.every(w => w.view.table.every(c => c.up === !!c.front)))
        assert.ok(g.data.table.every(c => !c.on || g.data.table.some(h => h.id === c.on && !h.on)), 'attached to nothing')
        for (const [seat, s] of Object.entries(g.data.seats)) for (const [z, l] of Object.entries(s.piles)) assert.ok(l.every(c => c.zone === z && c.holder === Number(seat) && !c.on))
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
  for (const v of [b, w]) for (const m of [{ do: 'flip', ids: [id] }, { do: 'pile', ids: [id, '~0.3.Deck'], zone: HAND, at: 'top' }, { do: 'place', moves: [{ id, x: 0, z: 0 }] }, { do: 'peek', id }, { do: 'counter', ids: [id], color: 'red', by: 3 }, { do: 'turn', ids: [id], turn: 1 }, { do: 'note', ids: [id], text: 'x' }, { do: 'clone', ids: [id], at: [{ x: 0, z: 0 }] }, { do: 'attach', ids: [id], to: null }, { do: 'show', ids: [id], to: null }] as ToServer[]) v.do(m)
  assert.equal(JSON.stringify(room.game.data), before); assert.ok(!b.got.some(m => m.t === 'peek'))
  a.do({ do: 'peek', id }); assert.ok(a.got.some(m => m.t === 'peek')); assert.ok(b.got.some(m => m.t === 'log' && /looks at one of/.test(m.lines[0].text)))
})
test('a seat, its cards and the log survive a reload and a server restart', t => {
  const { rooms, again } = setup(t), room = rooms.create('test'), a = new Viewer(room, 'Ann'), b = new Viewer(room, 'Bob')
  a.do({ do: 'deck', name: 'My deck', text: deck('A') }); a.do({ do: 'draw', n: 4 }); a.do({ do: 'stat', index: 0, op: '-', n: 3 }); a.do({ do: 'say', text: 'hello' })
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
  a.do({ do: 'deck', name: 'x', text: '3 One\n2 Nope\nPrizes:\n1 Two\nOdd zone:\n1 Three' }); assert.equal(a.pile('Deck'), 4); assert.equal(a.pile('Prizes'), 1)
  assert.match(JSON.stringify(a.got.at(-1)), /Nope/)
  a.do({ do: 'draw', n: 2 }); a.do({ do: 'restart' }); assert.equal(a.pile('Deck'), 4); assert.equal(a.hand().length, 0)
})
test('odd messages are ignored', t => {
  const room = setup(t).rooms.create('test'), a = new Viewer(room, 'Ann'); a.do({ do: 'deck', name: 'x', text: deck('A') }); const before = JSON.stringify(room.game.data)
  for (const m of [{}, { do: 'draw' }, { do: 'draw', n: 0.5 }, { do: 'draw', n: -1 }, { do: 'pile', ids: 'x', zone: 'Deck', at: 'top' }, { do: 'pile', ids: [1], zone: 'Deck', at: 'top' }, { do: 'pile', ids: ['~0.1.Deck'], zone: '__proto__', at: 'top' }, { do: 'place', moves: [{ id: '~0.1.Deck', x: NaN, z: 0 }] }, { do: 'place', moves: [null] }, { do: 'turn', ids: ['a'], turn: 9 }, { do: 'flip', ids: ['~0.0.constructor', '~0.0.__proto__', '~1.0.Deck', '~0.999.Deck'] }, { do: 'gaze', gaze: { eye: [1, 2], yaw: 0, pitch: 0 } }, { do: 'roll', sides: 1, n: 1 }, { do: 'roll', sides: 6, n: 1e6 }, { do: 'roll', dice: ['d6'] }, { do: 'counter', ids: ['~0.1.Deck'], color: '__proto__', by: 1 }, { do: 'counter', ids: ['a'], color: 'red' }, { do: 'propose', what: 'constructor' }, { do: 'whisper', to: '__proto__', text: 'x' }, { do: 'spawn', name: 'x', at: [{}] }, { do: 'spawn', at: [{ x: 0, z: 0 }] }, { do: 'arrow', from: null, to: { x: 0, z: 0 } }, { do: 'show', zone: 'Deck' }, { do: 'show', zone: 'Deck', to: 7 }, { do: 'transfer', from: 'Deck', to: 'constructor', pick: 'top', at: 'top' }, { do: 'transfer', from: '*Nope', to: TABLE, pick: 'top', at: 'top' }, { do: 'stat', index: 0, op: '^', n: 1 }, { do: 'stat', index: 9, op: '+', n: 1 }, { do: 'random', low: 5, high: 1, n: 1 }, { do: 'agree', yes: true }, { do: 'reveal' }, { do: 'profile', profile: { name: ' ', color: 'red' } }, { do: 'remove', seat: '__proto__' }, { do: 'out' }, { do: 'out', on: 'yes' }, { do: 'out', on: true, seat: 10 }, { do: 'out', on: true, seat: 5 }, { do: 'constructor' }]) room.receive(a.c!, m)
  assert.equal(JSON.stringify(room.game.data), before); assert.equal(parseCommand({ do: 'stat', index: 0, op: '+', n: 1e9 }), null)
})
test('every plugin gets a hand, a deck and separate places on the mat', () => {
  const z = zonesOf({ zones: Array.from({ length: 18 }, (_, i) => ({ label: `Zone ${i}`, owner: true, others: true, shared: false })), deckZones: [] })
  assert.ok(z.zones.some(q => q.key === HAND)); const at = z.zones.filter(q => q.key !== HAND).map(q => `${q.x} ${q.z}`); assert.equal(new Set(at).size, 18)
})
test('uploaded pictures are measured by content', () => {
  const png = Buffer.alloc(60); png.writeUInt32BE(0x89504e47, 0); png.write('IHDR', 12, 'latin1'); png.writeUInt32BE(300, 16); png.writeUInt32BE(200, 20); assert.deepEqual(pictureSize(png), { type: 'png', w: 300, h: 200 })
  assert.equal(pictureSize(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null); assert.equal(pictureSize(Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(60)])), null)
})
