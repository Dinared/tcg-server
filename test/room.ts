import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import type { CardDb } from '../server/cardDb.ts'
import type { Print } from '../server/game.ts'
import { Mentions } from '../server/mentions.ts'
import { cardRooms, type CardRoom, type LegacyCardServices as Services } from '../server/modes/card.ts'
import type { Rooms } from '../server/rooms.ts'
import { parsePluginInfo } from '../shared/lackey/plugininfo.ts'
import type { Ours } from '../shared/ours.ts'
import { applyState, type StateMessage, type TableView, type ToClient, type ToServer } from '../shared/messages.ts'
import { HAND } from '../shared/zones.ts'

const zone = (l: string, owner: string, others: string, shared = 'no') => `<gamezone><label>${l}</label><isshared>${shared}</isshared><visibletoowner>${owner}</visibletoowner><visibletoothers>${others}</visibletoothers></gamezone>`
const INFO = parsePluginInfo(`<plugin>${zone('Hand', 'yes', 'no')}${zone('Deck', 'no', 'no')}${zone('Discard', 'yes', 'yes')}${zone('Prizes', 'no', 'no')}${zone('Side', 'yes', 'no')}${zone('Stack', 'yes', 'yes', 'yes')}${zone('Pool', 'no', 'no', 'yes')}${zone('Known', 'yes', 'no', 'yes')}
  <deckzone><label>Main</label><shuffle>yes</shuffle><gamezonetoloadto>Deck</gamezonetoloadto></deckzone><deckzone><label>Side</label><gamezonetoloadto>Side</gamezonetoloadto></deckzone>
  <playerstat><label>Life</label><initialvalue>20</initialvalue></playerstat><playerstat><label>Poison</label></playerstat><globalstat><label>Storm</label><initialvalue>1</initialvalue></globalstat><phase><label>Untap</label></phase><phase><label>Main</label></phase><definition><kind>ISYOURFACEDOWNVISIBLE</kind></definition><definition><kind>ISALLOWINGMULTIPLECARDBACKS</kind></definition></plugin>`)

const SCRIPTS: Record<string, string> = { Maker: '<s><l>Make it</l><f>/spawnx2 [x] Tok; /spawn Nowhere</f></s>' }
export function setup(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'rooms-'))
  const pictures = { state: () => 'here', wantOnly: () => {} }
  const ours = new Map<string, Ours>(), s = {
    dir, plugins: { installed: new Map([['test', { data: { info: INFO }, pictures }]]), folder: () => dir }, downloads: { keepOnly: () => {} },
    db: { find: (plugin: string, c: { name: string }): Print | undefined => (c.name.startsWith('No') ? undefined : { plugin, name: c.name, set: 'S', faces: /0end/.test(c.name) ? [c.name, 'other'] : [c.name], fields: { Text: `text ${c.name}`, ...(c.name.startsWith('Chime') ? { Sound: 'chime' } : {}), Type: c.name.startsWith('Tok') ? 'Token' : '', Script: SCRIPTS[c.name] ?? '' } }), get: () => undefined, evolvedFrom: () => new Set<string>() },
    ours,
    fronts: { front: (p: Print, _: number, inPlay?: boolean) => ({ url: `/img/${p.name}`, name: p.name, text: p.fields.Text, ...(inPlay ? { art: { url: `/art/${p.name}` } } : {}) }), artFile: () => null, back: () => '/img/back', other: () => '/img/other', face: () => null },
  } as unknown as Services
  // Cards are called "Annacard1end" here.
  s.mentions = new Mentions({ find: s.db.find, titled: () => [], named: (_: string, l: string[]) => new Map(l.filter(n => /^\w+end$/i.test(n)).map(n => [n.toLowerCase(), n])) } as unknown as CardDb, { front: s.fronts.front.bind(s.fronts), keywords: () => new Map([['firststrike', { text: 'FirstStrike', front: { url: '', name: 'First strike', text: 'Hits first.' } }]]) })
  // Hooks run in the order they were added, so one hook does it all: closing a room saves it, which needs the folder.
  const opened: Rooms[] = [], open = (more: Partial<Services> = {}) => { const r = cardRooms({ ...s, ...more }); opened.push(r as unknown as Rooms); return r }
  t.after(() => { for (const r of opened) r.close(); rmSync(dir, { recursive: true, force: true }) })
  return { rooms: open(), again: open, dir, ours, plugins: s.plugins }
}
export class Viewer {
  got: ToClient[] = []; view: TableView = { zones: {}, table: [] }; key: string | null = null; seat: number | null = null; head: number | null = null; closed = false
  c: ReturnType<CardRoom['join']>; room: CardRoom
  constructor(room: CardRoom, name: string | null, key: string | null = null, watch = false) {
    this.room = room
    this.c = room.join({ send: sent => { const m = JSON.parse(JSON.stringify(sent)) as ToClient; this.got.push(m); if (m.t === 'state') this.view = applyState(this.view, m); if (m.t === 'welcome') { this.key = m.key; this.seat = m.you; this.head = m.head } }, close: () => { this.closed = true } }, key, name ? { name, color: '#112233' } : null, watch)
  }
  do(m: ToServer) { this.room.receive(this.c!, m as unknown as Record<string, unknown>) }
  take() { const g = this.got; this.got = []; return g }
  pile(zone: string, seat = this.seat) { return this.view.zones[`${seat}/${zone}`] }
  hand() { return this.pile(HAND) as { id: string; front: { name: string } }[] }
  states() { return this.got.filter((m): m is StateMessage => m.t === 'state') }
}
export const deck = (who: string, n = 30) => [...Array.from({ length: n }, (_, i) => `1 ${who}card${i}end`), 'Side:', `1 ${who}side0end`, `1 ${who}side1end`].join('\n')
