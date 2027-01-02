import { CARD_H, CARD_W, seats as makeSeats, toSeat, type Seat } from '../shared/layout.ts'
import type { Ours } from '../shared/ours.ts'
import type { CardView } from '../shared/types.ts'
import { HAND, SHARED, TABLE } from '../shared/zones.ts'
import { HeadlessClient, HeadlessError } from './headless.ts'

export class MagicError extends HeadlessError {}

export interface MagicAttached {
  id: string
  name: string | null
  kind?: string
  tapped: boolean
  counters: Record<string, number>
  note?: string
}

export interface MagicCardSummary {
  id: string
  name: string | null
  kind?: string
  tags?: string[]
  text?: string
  faceUp: boolean
  zone: string
  owner: number
  holder: number
  tapped: boolean
  turn: number
  counters: Record<string, number>
  note?: string
  /** Commander tax. */
  tax?: number
  attached?: MagicAttached[]
}

export interface MagicZoneSummary { count: number; cards: MagicCardSummary[] }

export interface MagicPlayerBoard {
  seat: number
  name: string
  online: boolean
  /** Gets no more turns. */
  out: boolean
  stats: { label: string; value: number }[]
  life: number | null
  damage: Record<number, number>
  handCount: number
  library: MagicZoneSummary
  graveyard: MagicZoneSummary
  exile: MagicZoneSummary
  command: MagicZoneSummary
  sideboard: MagicZoneSummary
  creatures: MagicCardSummary[]
  others: MagicCardSummary[]
  lands: MagicCardSummary[]
  spell: MagicCardSummary[]
  other: MagicCardSummary[]
}

export interface MagicBoard {
  room: string
  me: number
  name: string
  turn: HeadlessClient['info']['turn']
  phaseName: string | null
  hand: MagicCardSummary[]
  players: MagicPlayerBoard[]
  stack: MagicCardSummary[]
  guide?: HeadlessClient['info']['guide']
}

const SEATS = makeSeats(10)

function slotForSeat(o: Ours, seat: Seat, v: CardView): string | null {
  if (v.zone !== TABLE) return null
  const p = toSeat(seat, v.x, v.z)
  const band = o.slots.filter(s => s.row).map(s => ({ s, d: Math.abs(p.z - s.at[1]) })).sort((a, b) => a.d - b.d)[0]
  if (band) {
    const { s, d } = band
    if (d < CARD_H * 0.52 && p.x > s.at[0] - 0.45 && p.x < s.at[0] + (s.max - 1) * (s.step?.[0] ?? 0) + 0.75) return s.key
  }
  const near = o.slots.flatMap(s => Array.from({ length: s.max }, (_, i) => ({
    key: s.key, x: s.at[0] + i * (s.step?.[0] ?? 0), z: s.at[1] + i * (s.step?.[1] ?? 0),
  }))).map(q => ({
    key: q.key,
    d: Math.abs(p.x - q.x) < CARD_W * 0.8 && Math.abs(p.z - q.z) < CARD_H * 0.6 ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity,
  })).sort((a, b) => a.d - b.d)[0]
  return near && near.d < Infinity ? near.key : null
}

export class MagicPlayer {
  readonly client: HeadlessClient
  constructor(client: HeadlessClient) { this.client = client }

  private get me() {
    if (this.client.me < 0) throw new MagicError('You are watching, not sitting at the table')
    return this.client.me
  }

  private get room() { return this.client.room }
  private get ours(): Ours {
    const o = this.room.ours
    if (!o) throw new MagicError('This table has no Magic game plugin')
    return o
  }

  private keyFor(name: string): string | undefined {
    const q = name.trim().toLowerCase()
    if (q === 'hand') return HAND
    return this.room.zones.find(z => z.key === name || z.key.toLowerCase() === q || z.label.toLowerCase() === q)?.key
  }

  private summary(v: CardView, all: CardView[], nested = true): MagicCardSummary {
    const f = v.front
    const attached = nested ? all.filter(q => q.on === v.id).map((q): MagicAttached => ({
      id: q.id, name: q.front?.name ?? null, ...(q.front?.kind ? { kind: q.front.kind } : {}),
      tapped: q.turn === 1, counters: { ...q.counters }, ...(q.note ? { note: q.note } : {}),
    })) : undefined
    return {
      id: v.id, name: f?.name ?? null, ...(f?.kind ? { kind: f.kind } : {}), ...(f?.tags?.length ? { tags: f.tags } : {}),
      ...(f?.text ? { text: f.text } : {}), faceUp: v.faceUp, zone: v.zone, owner: v.owner, holder: v.holder,
      tapped: v.turn === 1, turn: v.turn, counters: { ...v.counters }, ...(v.note ? { note: v.note } : {}), ...(v.tax ? { tax: v.tax } : {}),
      ...(attached?.length ? { attached } : {}),
    }
  }

  private zoneSummary(seat: number, keyOrLabel: string, views: CardView[]): MagicZoneSummary {
    const key = this.keyFor(keyOrLabel)
    if (!key) return { count: 0, cards: [] }
    const raw = this.client.view.zones[`${seat}/${key}`]
    if (typeof raw === 'number') return { count: raw, cards: [] }
    if (!Array.isArray(raw)) return { count: 0, cards: [] }
    const cards = views.filter(v => v.holder === seat && v.zone === key && v.front).map(v => this.summary(v, views, false))
    return { count: raw.length, cards }
  }

  private zoneInfoFor(seat: number, pattern: RegExp, fallback: string, views: CardView[]): MagicZoneSummary {
    const z = this.room.zones.find(z => !z.shared && pattern.test(z.label))
    return this.zoneSummary(seat, z?.key ?? fallback, views)
  }

  private statOf(p: { stats: number[] }, label: string): number | null {
    const i = this.room.stats.findIndex(q => q.toLowerCase() === label.toLowerCase())
    return i >= 0 ? p.stats[i] ?? null : null
  }

  board(): MagicBoard {
    const views = this.client.views(), me = this.client.me
    const activeSeat = me >= 0 ? me : this.client.players[0]?.seat ?? 0
    const players: MagicPlayerBoard[] = this.client.players.map(p => {
      const seat = p.seat, seatInfo = SEATS[seat]
      const hosts = views.filter(v => v.zone === TABLE && v.holder === seat && !v.on)
      const rows: Record<string, MagicCardSummary[]> = {}
      for (const h of hosts) {
        const key = this.room.ours ? slotForSeat(this.room.ours, seatInfo, h) ?? 'other' : 'other'
        const list = rows[key] ?? (rows[key] = [])
        list.push(this.summary(h, views, true))
      }
      return {
        seat, name: p.name, online: p.online, out: this.client.info.out.includes(seat),
        stats: this.room.stats.map((label, i) => ({ label, value: p.stats[i] ?? 0 })),
        life: this.statOf(p, 'life'),
        damage: p.damage,
        handCount: this.zoneSummary(seat, HAND, views).count,
        library: this.zoneSummary(seat, this.room.deck, views),
        graveyard: this.zoneSummary(seat, this.room.discard ?? 'Graveyard', views),
        exile: this.zoneInfoFor(seat, /exil/i, 'Exiled', views),
        command: this.zoneInfoFor(seat, /command/i, 'Command', views),
        sideboard: this.zoneInfoFor(seat, /sideboard/i, 'Sideboard', views),
        creatures: rows.creatures ?? [], others: rows.others ?? [], lands: rows.lands ?? [], spell: rows.spell ?? [],
        other: [...(rows.other ?? []), ...Object.entries(rows).filter(([k]) => !['creatures', 'others', 'lands', 'spell', 'other'].includes(k)).flatMap(([, l]) => l)],
      }
    })
    const hand = views.filter(v => v.zone === HAND && v.holder === me && v.front).map(v => this.summary(v, views, false))
    const guide = this.client.info.guide
    const stack: MagicCardSummary[] = guide ? guide.stack.map(item => ({
      id: item.id, name: item.name, ...(item.ability ? { kind: 'ability' } : {}), owner: item.owner, holder: item.controller, zone: 'stack',
      faceUp: true, tapped: false, turn: 0, counters: {},
    })) : views.filter(v => v.zone === TABLE && !v.on && this.room.ours && slotForSeat(this.room.ours, SEATS[v.holder] ?? SEATS[0], v) === 'spell')
      .map(v => this.summary(v, views, false))
    return {
      room: this.room.id, me, name: this.client.players.find(p => p.seat === activeSeat)?.name ?? '',
      turn: this.client.info.turn, phaseName: guide?.label ?? this.room.phases[this.client.info.turn.phase] ?? null,
      hand, players, stack, ...(guide && { guide }),
    }
  }

  private ownHand(): CardView[] { return this.client.hand().filter(v => v.front) }

  private resolveHand(selector: string): CardView {
    const v = this.client.resolveCard(selector, 'hand')
    if (v.holder !== this.me || v.zone !== HAND) throw new MagicError(`"${selector}" is not in your hand`)
    return v
  }

  private resolveOwnAny(selector: string): CardView {
    const v = this.client.resolveCard(selector, 'hand')
    if (v.holder !== this.me) throw new MagicError('That card is not yours')
    return v
  }

  private resolveOwnTable(selector: string, root = false): CardView {
    const views = this.client.views()
    const v = this.client.resolveCard(selector, 'table')
    if (v.zone !== TABLE) throw new MagicError(`"${selector}" is not on the table`)
    let card = v
    if (root && v.on) {
      let q = v, guard = 0
      while (q.on && guard++ < 20) {
        const h = views.find(x => x.id === q.on && x.zone === TABLE)
        if (!h) break
        q = h
      }
      card = q
    }
    if (card.holder !== this.me) throw new MagicError('Only your own cards can be changed by you')
    return card
  }

  private async pressNotes(id: string | null, label: string, target?: string): Promise<string[]> {
    const r = await this.client.press(id, label, target)
    return r.notes
  }

  async draw(n = 1): Promise<void> {
    if (!Number.isInteger(n) || n < 1) throw new MagicError('Draw at least one card')
    await this.client.send({ do: 'draw', n })
  }

  async shuffle(zone?: string): Promise<void> {
    const key = zone ? this.keyFor(zone) ?? zone : this.room.deck
    await this.client.send({ do: 'shuffle', zone: key })
  }

  async flipCoin(): Promise<string[]> {
    await this.client.send({ do: 'roll', sides: 2, n: 1 })
    return []
  }

  async nextTurn(): Promise<void> { await this.client.send({ do: 'turnto', by: 1 }) }
  async nextPhase(): Promise<void> { await this.client.send({ do: 'phase', by: 1 }) }
  async setTurn(n: number): Promise<void> { await this.client.send({ do: 'turnto', n }) }
  async setPhase(n: number): Promise<void> { await this.client.send({ do: 'phase', n }) }
  async say(text: string): Promise<void> { await this.client.send({ do: 'say', text }) }

  async mulligan(): Promise<string[]> {
    return this.pressNotes(null, 'Mulligan')
  }

  async untapAll(): Promise<string[]> {
    if (this.client.findBar('Untap all')) return this.pressNotes(null, 'Untap all')
    await this.client.send({ do: 'all', turn: 0 })
    return []
  }

  async tidy(): Promise<string[]> {
    return this.pressNotes(null, 'Tidy up')
  }

  async playLand(selector: string, tapped = false): Promise<string[]> {
    const v = this.resolveHand(selector)
    if (v.front?.kind !== 'land') throw new MagicError(`"${v.front?.name ?? selector}" is not a land`)
    return this.pressNotes(v.id, tapped ? 'Play tapped' : 'Play')
  }

  async cast(selector: string, targetSelector?: string, faceDown = false): Promise<string[]> {
    const v = this.resolveOwnAny(selector)
    if (v.zone === HAND) {
      if (targetSelector) {
        const target = this.client.resolveCard(targetSelector, 'table')
        const list = this.client.buttons(v.id)
        const on = list.find(b => b.label.toLowerCase().startsWith('cast on'))
        if (on) return this.pressNotes(v.id, on.label, target.id)
      }
      if (faceDown) return this.pressNotes(v.id, 'Face down')
      const kind = v.front?.kind ?? 'other'
      if (kind === 'aura' && targetSelector) return this.pressNotes(v.id, 'Cast on…', this.client.resolveCard(targetSelector, 'table').id)
      return this.pressNotes(v.id, 'Cast')
    }
    if (this.keyFor('Command') === v.zone) return this.castCommander(v.id)
    throw new MagicError(`"${v.front?.name ?? selector}" is not in your hand`)
  }

  /** The server raises the tax, except when the card is only put there, `free`. */
  async castCommander(selector: string, free = false): Promise<string[]> {
    const v = this.resolveOwnAny(selector)
    if (this.keyFor('Command') !== v.zone) throw new MagicError(`"${v.front?.name ?? selector}" is not in your command zone`)
    return this.pressNotes(v.id, free ? 'Onto the battlefield, no tax' : 'Cast')
  }

  async play(selector: string, mode?: string): Promise<string[]> {
    const v = this.resolveHand(selector), kind = v.front?.kind ?? 'other', m = mode?.toLowerCase()
    if (m === 'tapped') return this.pressNotes(v.id, kind === 'land' ? 'Play tapped' : 'Tapped')
    if (m === 'down' || m === 'face-down' || m === 'face down') return this.pressNotes(v.id, 'Face down')
    if (m === 'discard') return this.discard(v.id)
    if (m === 'exile') return this.exile(v.id)
    if (m === 'cast') return this.cast(v.id)
    if (m === 'play') return this.pressNotes(v.id, 'Play')
    if (mode) throw new MagicError(`Unknown play mode "${mode}"`)
    if (kind === 'land') return this.playLand(v.id)
    if (kind === 'aura') {
      const list = this.client.buttons(v.id)
      if (list.some(b => b.label.toLowerCase().startsWith('cast on'))) throw new MagicError('Auras need a target: use cast <aura> <target>')
      return this.pressNotes(v.id, 'Cast')
    }
    return this.pressNotes(v.id, 'Cast')
  }

  async attach(selector: string, targetSelector: string): Promise<string[]> {
    const v = this.client.resolveCard(selector, 'table')
    if (v.holder !== this.me || v.zone !== TABLE) throw new MagicError('Choose one of your permanents on the table')
    const target = this.client.resolveCard(targetSelector, 'table')
    if (target.zone !== TABLE) throw new MagicError('Choose a permanent on the table as the target')
    return this.pressNotes(v.id, 'Attach to…', target.id)
  }

  async tap(selector: string, tapped = true): Promise<void> {
    const v = this.resolveOwnTable(selector)
    if ((v.turn === 1) === tapped) return
    await this.client.send({ do: 'turn', ids: [v.id], turn: tapped ? 1 : 0 })
  }

  async untap(selector: string): Promise<void> { await this.tap(selector, false) }

  async addCounter(selector: string, color: string, by = 1): Promise<void> {
    const v = this.resolveOwnTable(selector)
    await this.client.send({ do: 'counter', ids: [v.id], color, by })
  }

  async plusOneCounter(selector: string, by = 1): Promise<void> { await this.addCounter(selector, 'green', by) }
  async loyalty(selector: string, by: number): Promise<void> { await this.addCounter(selector, 'blue', by) }

  private statIndex(labelOrIndex: string | number): number {
    if (typeof labelOrIndex === 'number') {
      if (!Number.isInteger(labelOrIndex) || labelOrIndex < 0 || labelOrIndex >= this.room.stats.length) throw new MagicError('There is no such player counter')
      return labelOrIndex
    }
    const i = this.room.stats.findIndex(q => q.toLowerCase() === labelOrIndex.toLowerCase() || q.toLowerCase().includes(labelOrIndex.toLowerCase()))
    if (i < 0) throw new MagicError(`No player counter named "${labelOrIndex}". Available: ${this.room.stats.join(', ')}`)
    return i
  }

  async setStat(labelOrIndex: string | number, op: '=' | '+' | '-' | '*', n: number): Promise<void> {
    await this.client.send({ do: 'stat', index: this.statIndex(labelOrIndex), op, n })
  }

  async setLife(n: number): Promise<void> { await this.setStat('Life', '=', n) }
  async addLife(n: number): Promise<void> { await this.setStat('Life', '+', n) }

  async addCommanderDamage(fromSeat: number, by: number): Promise<void> {
    await this.client.send({ do: 'damage', from: fromSeat, by })
  }

  async discard(selector: string): Promise<string[]> {
    const v = this.resolveOwnAny(selector)
    if (v.zone === HAND) return this.pressNotes(v.id, 'Discard')
    return this.toGraveyard(v.id)
  }

  async toGraveyard(selector: string): Promise<string[]> {
    const v = this.resolveOwnAny(selector)
    return this.pressNotes(v.id, v.zone === HAND ? 'Discard' : 'Graveyard')
  }

  async exile(selector: string): Promise<string[]> {
    const v = this.resolveOwnAny(selector)
    return this.pressNotes(v.id, 'Exile')
  }

  async toHand(selector: string): Promise<string[]> {
    const v = this.resolveOwnAny(selector)
    return this.pressNotes(v.id, 'To hand')
  }

  async commandZone(selector: string): Promise<string[]> {
    const v = this.resolveOwnAny(selector)
    return this.pressNotes(v.id, 'Command zone')
  }

  async resolveSpell(selector: string): Promise<string[]> {
    const v = this.resolveOwnTable(selector)
    const list = this.client.buttons(v.id)
    const onto = list.find(b => b.label.toLowerCase().startsWith('onto the battlefield'))
    return onto ? this.pressNotes(v.id, onto.label) : this.pressNotes(v.id, 'Graveyard')
  }

  async lookTop(n = 1): Promise<{ cards: { name: string; id: string }[] } | null> {
    if (!Number.isInteger(n) || n < 1) throw new MagicError('Look at one or more cards')
    const label = n === 1 ? 'Look at the top card' : `Look at the top ${n} cards`
    if (this.client.findBar(label)) await this.pressNotes(null, label)
    else await this.client.send({ do: 'browse', zone: this.room.deck, n })
    const b = this.client.browses.at(-1)
    return b ? { cards: b.cards.map(c => ({ name: c.front.name, id: c.id })) } : null
  }
}
