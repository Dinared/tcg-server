import { CARD_H, CARD_W, seats as makeSeats, toSeat, type Seat } from '../shared/layout.ts'
import { matches, type Button, type Ours } from '../shared/ours.ts'
import type { CardView } from '../shared/types.ts'
import { HAND, SHARED, TABLE } from '../shared/zones.ts'
import { HeadlessClient, HeadlessError } from './headless.ts'

export class PokemonError extends HeadlessError {}

export interface AttachedSummary {
  id: string
  name: string | null
  kind?: string
  under?: boolean
  faceUp: boolean
  turn?: number
  counters?: Record<string, number>
  note?: string
}

export interface CardSummary {
  id: string
  name: string | null
  kind?: string
  from?: string
  hp?: number
  damage?: number
  conditions: string[]
  turn: number
  note?: string
  faceUp: boolean
  zone: string
  text?: string
  attached?: AttachedSummary[]
}

export interface ZoneSummary { count: number; cards: CardSummary[] }

export interface PlayerBoard {
  seat: number
  name: string
  online: boolean
  /** Gets no more turns. */
  out: boolean
  stats: number[]
  active: CardSummary[]
  bench: CardSummary[]
  play: CardSummary[]
  other: CardSummary[]
  hand: number
  deck: ZoneSummary
  discard: ZoneSummary
  lost: ZoneSummary
  prizes: ZoneSummary
}

export interface Board {
  room: string
  me: number
  name: string
  turn: HeadlessClient['info']['turn']
  hand: CardSummary[]
  players: PlayerBoard[]
  stadium: ZoneSummary
  shared: Record<string, CardSummary[]>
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

const CONDITIONS: Record<string, { label: string; turn?: number; counter?: string }> = {
  poison: { label: 'Poisoned', counter: 'blue' },
  poisoned: { label: 'Poisoned', counter: 'blue' },
  burn: { label: 'Burned', counter: 'red' },
  burned: { label: 'Burned', counter: 'red' },
  sleep: { label: 'Asleep', turn: 3 },
  asleep: { label: 'Asleep', turn: 3 },
  confuse: { label: 'Confused', turn: 2 },
  confused: { label: 'Confused', turn: 2 },
  paralyze: { label: 'Paralyzed', turn: 1 },
  paralyzed: { label: 'Paralyzed', turn: 1 },
  paralysed: { label: 'Paralyzed', turn: 1 },
}

export class PokemonPlayer {
  readonly client: HeadlessClient
  constructor(client: HeadlessClient) { this.client = client }

  private get me() {
    if (this.client.me < 0) throw new PokemonError('You are watching, not sitting at the table')
    return this.client.me
  }

  private get room() { return this.client.room }
  private get ours(): Ours {
    const o = this.room.ours
    if (!o) throw new PokemonError('This table has no Pokémon game plugin')
    return o
  }

  private keyFor(name: string): string | undefined {
    const q = name.trim().toLowerCase()
    if (q === 'hand') return HAND
    return this.room.zones.find(z => z.key === name || z.key.toLowerCase() === q || z.label.toLowerCase() === q)?.key
  }

  private conditions(v: CardView): string[] {
    const out: string[] = []
    if (v.counters.blue) out.push('poisoned')
    if (v.counters.red) out.push('burned')
    if (v.turn === 1) out.push('paralyzed')
    if (v.turn === 2) out.push('confused')
    if (v.turn === 3) out.push('asleep')
    return out
  }

  private damageOf(v: CardView) { return (v.counters.white ?? 0) * (this.room.worth.white ?? 10) }

  private attachedSummary(v: CardView): AttachedSummary {
    return {
      id: v.id, name: v.front?.name ?? null, ...(v.front?.kind ? { kind: v.front.kind } : {}),
      ...(v.under ? { under: true } : {}), faceUp: v.faceUp,
      ...(v.turn ? { turn: v.turn } : {}), ...(Object.keys(v.counters).length ? { counters: { ...v.counters } } : {}),
      ...(v.note ? { note: v.note } : {}),
    }
  }

  private summary(v: CardView, all: CardView[], nested = true): CardSummary {
    const f = v.front
    const attached = nested ? all.filter(q => q.on === v.id).map(q => this.attachedSummary(q)) : undefined
    return {
      id: v.id, name: f?.name ?? null, ...(f?.kind ? { kind: f.kind } : {}), ...(f?.from ? { from: f.from } : {}),
      ...(f?.limit !== undefined ? { hp: f.limit } : {}), damage: this.damageOf(v), conditions: this.conditions(v), turn: v.turn,
      ...(v.note ? { note: v.note } : {}), faceUp: v.faceUp, zone: v.zone,
      ...(f?.text ? { text: f.text } : {}), ...(attached?.length ? { attached } : {}),
    }
  }

  private zoneSummary(seat: number, keyOrLabel: string, views: CardView[]): ZoneSummary {
    const key = this.keyFor(keyOrLabel)
    if (!key) return { count: 0, cards: [] }
    const raw = this.client.view.zones[`${seat}/${key}`]
    if (typeof raw === 'number') return { count: raw, cards: [] }
    if (!Array.isArray(raw)) return { count: 0, cards: [] }
    const cards = views.filter(v => v.holder === seat && v.zone === key && v.front).map(v => this.summary(v, views, false))
    return { count: raw.length, cards }
  }

  private zoneInfoFor(seat: number, pattern: RegExp, fallback: string, views: CardView[]): ZoneSummary {
    const z = this.room.zones.find(z => !z.shared && pattern.test(z.label))
    return this.zoneSummary(seat, z?.key ?? fallback, views)
  }

  board(): Board {
    const views = this.client.views(), me = this.client.me
    const activeSeat = me >= 0 ? me : this.client.players[0]?.seat ?? 0
    const prizKey = this.room.zones.find(z => !z.shared && /prizes/i.test(z.label))?.label ?? 'Prizes'
    const lostKey = this.room.zones.find(z => !z.shared && /lost/i.test(z.label))?.label ?? 'Lost Zone'
    const players: PlayerBoard[] = this.client.players.map(p => {
      const seat = p.seat, seatInfo = SEATS[seat]
      const hosts = views.filter(v => v.zone === TABLE && v.holder === seat && !v.on)
      const rows: Record<string, CardSummary[]> = {}
      for (const h of hosts) {
        const key = this.room.ours ? slotForSeat(this.room.ours, seatInfo, h) ?? 'other' : 'other'
        const list = rows[key] ?? (rows[key] = [])
        list.push(this.summary(h, views, true))
      }
      return {
        seat, name: p.name, online: p.online, out: this.client.info.out.includes(seat), stats: p.stats,
        active: rows.active ?? [], bench: rows.bench ?? [], play: rows.play ?? [],
        other: [...(rows.other ?? []), ...Object.entries(rows).filter(([k]) => !['active', 'bench', 'play', 'other'].includes(k)).flatMap(([, l]) => l)],
        hand: this.zoneSummary(seat, HAND, views).count,
        deck: this.zoneSummary(seat, this.room.deck, views),
        discard: this.zoneSummary(seat, this.room.discard ?? 'Discard', views),
        lost: this.zoneInfoFor(seat, /lost/i, lostKey, views),
        prizes: this.zoneSummary(seat, prizKey, views),
      }
    })
    const shared: Record<string, CardSummary[]> = {}
    let stadium: ZoneSummary = { count: 0, cards: [] }
    for (const z of this.room.zones.filter(z => z.shared)) {
      const s = this.zoneSummary(SHARED, z.key, views)
      shared[z.label] = s.cards
      if (/stadium/i.test(z.label)) stadium = s
    }
    const hand = views.filter(v => v.zone === HAND && v.holder === me && v.front).map(v => this.summary(v, views, false))
    return {
      room: this.room.id, me, name: this.client.players.find(p => p.seat === activeSeat)?.name ?? '',
      turn: this.client.info.turn, hand, players, stadium, shared,
    }
  }

  private ownHand(): CardView[] { return this.client.hand().filter(v => v.front) }

  private ownHosts(): CardView[] {
    return this.client.views().filter(v => v.zone === TABLE && v.holder === this.me && !v.on)
  }

  private isBasic(v: CardView) { return v.front?.kind === 'pokemon' }

  private hostOf(views: CardView[], v: CardView): CardView {
    let q = v, guard = 0
    while (q.on && guard++ < 20) {
      const h = views.find(x => x.id === q.on && x.zone === TABLE)
      if (!h) break
      q = h
    }
    return q
  }

  private resolveHand(selector: string): CardView {
    const v = this.client.resolveCard(selector, 'hand')
    if (v.holder !== this.me || v.zone !== HAND) throw new PokemonError(`"${selector}" is not in your hand`)
    return v
  }

  private resolveOwnTable(selector: string, root = false): CardView {
    const views = this.client.views()
    const v = this.client.resolveCard(selector, 'table')
    if (v.zone !== TABLE) throw new PokemonError(`"${selector}" is not on the table`)
    let host = root ? this.hostOf(views, v) : v
    if (host.holder !== this.me) throw new PokemonError('Only your own cards can be changed by you; your opponent updates their own Pokémon')
    return host
  }

  private defaultHost(): CardView {
    const hosts = this.ownHosts()
    const active = hosts.find(h => slotForSeat(this.ours, SEATS[this.me], h) === 'active')
    const pick = active ?? hosts.find(h => slotForSeat(this.ours, SEATS[this.me], h) === 'bench') ?? hosts[0]
    if (!pick) throw new PokemonError('You have no Pokémon on the table')
    return pick
  }

  private async pressNotes(id: string | null, label: string, target?: string): Promise<string[]> {
    const r = await this.client.press(id, label, target)
    return r.notes
  }

  async draw(n = 1): Promise<void> {
    if (!Number.isInteger(n) || n < 1) throw new PokemonError('Draw at least one card')
    await this.client.send({ do: 'draw', n })
  }

  async shuffle(zone?: string): Promise<void> {
    const key = zone ? this.keyFor(zone) ?? zone : this.room.deck
    await this.client.send({ do: 'shuffle', zone: key })
  }

  async flipCoin(): Promise<string[]> {
    if (this.client.findBar('Flip a coin')) return this.pressNotes(null, 'Flip a coin')
    await this.client.send({ do: 'roll', sides: 2, n: 1 })
    return []
  }

  async nextTurn(): Promise<void> { await this.client.send({ do: 'turnto', by: 1 }) }
  async nextPhase(): Promise<void> { await this.client.send({ do: 'phase', by: 1 }) }
  async say(text: string): Promise<void> { await this.client.send({ do: 'say', text }) }

  async playActive(selector: string, faceDown = false): Promise<string[]> {
    const v = this.resolveHand(selector)
    return this.pressNotes(v.id, faceDown ? 'Active, face down' : 'Active')
  }

  async playBench(selector: string, faceDown = false): Promise<string[]> {
    const v = this.resolveHand(selector)
    return this.pressNotes(v.id, faceDown ? 'Bench, face down' : 'Bench')
  }

  async play(selector: string, mode?: string): Promise<string[]> {
    const v = this.resolveHand(selector), kind = v.front?.kind ?? 'other'
    if (mode) {
      const m = mode.toLowerCase()
      if (m === 'active') return this.playActive(v.id)
      if (m === 'bench') return this.playBench(v.id)
      if (m === 'active-down' || m === 'active, face down') return this.playActive(v.id, true)
      if (m === 'bench-down' || m === 'bench, face down') return this.playBench(v.id, true)
      if (m === 'discard') return this.discard(v.id)
      if (m === 'play') return this.pressNotes(v.id, 'Play')
      throw new PokemonError(`Unknown play mode "${mode}"`)
    }
    if (kind === 'pokemon') {
      const active = this.ownHosts().some(h => slotForSeat(this.ours, SEATS[this.me], h) === 'active')
      return active ? this.playBench(v.id) : this.playActive(v.id)
    }
    if (kind === 'evolution') return this.evolve(v.id)
    if (kind === 'energy' || kind === 'tool') return this.attach(v.id)
    return this.pressNotes(v.id, 'Play')
  }

  async attach(selector: string, targetSelector?: string): Promise<string[]> {
    const views = this.client.views()
    const v = this.client.resolveCard(selector, 'hand')
    if (v.holder !== this.me || (v.zone !== HAND && v.zone !== TABLE) || v.on) throw new PokemonError('Choose one of your cards that is not attached already')
    const target = targetSelector ? this.resolveOwnTable(targetSelector, true) : this.defaultHost()
    const list = this.client.buttons(v.id)
    const hasActive = list.some(b => b.label.toLowerCase().startsWith('attach to the active'))
    const isActive = slotForSeat(this.ours, SEATS[this.me], views.find(q => q.id === target.id) ?? target) === 'active'
    if (isActive && hasActive) return this.pressNotes(v.id, 'Attach to the Active')
    return this.pressNotes(v.id, 'Attach to…', target.id)
  }

  async evolve(selector: string, targetSelector?: string): Promise<string[]> {
    const v = this.resolveHand(selector)
    if (v.front?.kind !== 'evolution') throw new PokemonError(`"${v.front?.name ?? selector}" is not an evolution card`)
    const f = this.client.field()
    if (!f) throw new PokemonError('This game has no game plugin')
    const options = matches(f, v)
    let target: CardView
    if (targetSelector) {
      target = this.resolveOwnTable(targetSelector, true)
      if (!options.some(o => o.id === target.id)) {
        throw new PokemonError(`"${v.front?.name}" cannot evolve from "${target.front?.name ?? target.id}"`)
      }
    } else {
      const active = options.find(o => slotForSeat(this.ours, SEATS[this.me], o) === 'active')
      target = active ?? options[0]
      if (!target) throw new PokemonError(`There is no Pokémon in play that "${v.front?.name}" can evolve from`)
    }
    const list = this.client.buttons(v.id)
    const direct = list.find(b => (b as Button & { target?: string }).target === target.id)
    if (direct) return this.pressNotes(v.id, direct.label, target.id)
    const pick = list.find(b => b.label.toLowerCase().startsWith('put on another card'))
    if (pick) return this.pressNotes(v.id, pick.label, target.id)
    throw new PokemonError(`No evolve button is available for "${v.front?.name}"`)
  }

  async devolve(selector: string): Promise<string[]> {
    const host = this.resolveOwnTable(selector, true)
    return this.pressNotes(host.id, 'Devolve')
  }

  async damage(selector: string, amount: number): Promise<void> {
    const v = this.resolveOwnTable(selector)
    if (!Number.isInteger(amount) || amount % 10 !== 0) throw new PokemonError('Pokémon damage is in steps of 10')
    await this.client.send({ do: 'counter', ids: [v.id], color: 'white', by: amount / 10 })
  }

  async heal(selector: string, amount: number): Promise<void> {
    const v = this.resolveOwnTable(selector)
    if (!Number.isInteger(amount) || amount % 10 !== 0) throw new PokemonError('Pokémon damage is in steps of 10')
    await this.client.send({ do: 'counter', ids: [v.id], color: 'white', by: -(amount / 10) })
  }

  async condition(selector: string, name: string, on = true): Promise<string[]> {
    const host = this.resolveOwnTable(selector, true)
    const spec = CONDITIONS[name.toLowerCase()]
    if (!spec) throw new PokemonError(`Unknown condition "${name}". Use poison, burn, sleep, confuse or paralyze`)
    const v = this.client.views().find(q => q.id === host.id) ?? host
    const current = spec.counter ? !!v.counters[spec.counter] : v.turn === spec.turn
    if (current === on) return []
    if (!on && spec.counter && !v.counters[spec.counter]) return []
    if (!on && spec.turn && v.turn !== spec.turn) return []
    return this.pressNotes(host.id, spec.label)
  }

  async knockout(selector: string): Promise<string[]> {
    const host = this.resolveOwnTable(selector, true)
    return this.pressNotes(host.id, 'Knocked out')
  }

  async switchActive(selector: string): Promise<string[]> {
    const host = this.resolveOwnTable(selector, true)
    if (slotForSeat(this.ours, SEATS[this.me], host) === 'active') return []
    return this.pressNotes(host.id, 'Make Active')
  }

  async discard(selector: string): Promise<string[]> {
    const v = this.client.resolveCard(selector, 'hand')
    if (v.holder !== this.me) throw new PokemonError('You can only discard your own cards')
    return this.pressNotes(v.id, 'Discard')
  }

  private prizeCards(): CardView[] {
    const key = this.room.zones.find(z => !z.shared && /prizes/i.test(z.label))?.key
    if (!key) return []
    return this.client.views().filter(v => v.holder === this.me && v.zone === key)
  }

  async takePrize(selector?: string): Promise<string[]> {
    if (!selector) {
      if (this.client.findBar('Take a prize')) return this.pressNotes(null, 'Take a prize')
      const first = this.prizeCards()[0]
      if (!first) throw new PokemonError('There are no prizes left to take')
      return this.pressNotes(first.id, 'Take this prize')
    }
    const list = this.prizeCards(), id = list.find(v => v.id === selector)
    const named = id ?? list.find(v => v.front && v.front.name.toLowerCase() === selector.toLowerCase()) ?? list.find(v => v.front && v.front.name.toLowerCase().includes(selector.toLowerCase()))
    if (!named) throw new PokemonError(`No prize matches "${selector}"`)
    return this.pressNotes(named.id, 'Take this prize')
  }

  async turnUp(): Promise<string[]> {
    if (this.client.findBar('Turn my Pokémon face up')) return this.pressNotes(null, 'Turn my Pokémon face up')
    const down = this.client.views().find(v => v.zone === TABLE && v.holder === this.me && !v.faceUp)
    if (!down) return []
    return this.pressNotes(down.id, 'Turn over')
  }

  async takeMulligan(): Promise<string[]> {
    return this.pressNotes(null, 'No Basic Pokémon')
  }

  async setup(): Promise<string[]> {
    const done: string[] = []
    const hand = () => this.ownHand()
    const pz = () => this.zoneInfoFor(this.me, /prizes/i, 'Prizes', this.client.views())
    if (hand().length === 0 && this.ownHosts().length === 0 && pz().count === 0) {
      await this.draw(7); done.push('draw 7')
    }
    for (let i = 0; i < 12 && hand().length && !hand().some(v => this.isBasic(v)); i++) {
      await this.takeMulligan(); done.push('mulligan')
    }
    if (hand().length && !hand().some(v => this.isBasic(v))) throw new PokemonError('No Basic Pokémon in hand after 12 mulligans')
    if (pz().count === 0) {
      if (this.client.findBar('Lay out 6 prizes')) { await this.pressNotes(null, 'Lay out 6 prizes'); done.push('lay out 6 prizes') }
    }
    const basics = hand().filter(v => this.isBasic(v))
    const placeDown = this.ownHosts().every(h => !h.faceUp)
    const active = this.ownHosts().find(h => slotForSeat(this.ours, SEATS[this.me], h) === 'active')
    if (!active) {
      const first = basics.shift()
      if (!first) throw new PokemonError('No Basic Pokémon in hand to make Active')
      await this.playActive(first.id, placeDown)
      done.push(`active ${first.front?.name}`)
    }
    for (const b of basics) {
      const bench = this.ownHosts().filter(h => slotForSeat(this.ours, SEATS[this.me], h) === 'bench')
      if (bench.length >= 5) break
      await this.playBench(b.id, placeDown)
      done.push(`bench ${b.front?.name}`)
    }
    if (this.client.views().some(v => v.zone === TABLE && v.holder === this.me && !v.faceUp)) {
      await this.turnUp(); done.push('turn face up')
    }
    return done
  }
}
