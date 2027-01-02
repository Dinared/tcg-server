import type { Guidance } from '../../shared/platformMessages.ts'
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseScripts } from '../../shared/commands.ts'
import { decode, yes } from '../../shared/lackey/text.ts'
import { CARD_T, opposingMatsLayout, seats, tableTop, toTable } from '../../shared/layout.ts'
import type { Cry, Proposal, RoomInfo, TableInfo, TableView } from '../../shared/cardMessages.ts'
import type { FoundCard } from '../../shared/types.ts'
import { kindOf, layOut, type Ours } from '../../shared/ours.ts'
import { HAND, zonesOf } from '../../shared/zones.ts'
import { type Card, type CardDb, field } from '../cardDb.ts'
import { deckFiles, deckFolders, LARGEST_DECK, readDeck, readDeckFile } from '../decks.ts'
import { type Downloads, PRIORITY } from '../downloads.ts'
import { openable, openPack } from '../editor.ts'
import type { Fronts } from '../fronts.ts'
import { diff, emptyGame, Game, type GameCard, type GameData, type Outcome, parseCommand, parseSpots, type Print, type Rules, upgrade } from '../game.ts'
import { locate, type Mention, type Mentions } from '../mentions.ts'
import { type AsideSave, clean, type ModeClient, type ModeContext, type ModeFactory, type ModeMusicSource, type PreparedProposal, Refused, type SavedRoom, type TableMode, withNames } from '../mode.ts'
import type { Plugins } from '../plugins.ts'
import { diceFor, matRollSurface } from '../roll.ts'
import { MOST_SEATS, type PlatformServices, type Room, Rooms } from '../rooms.ts'
import { formatsOf } from '../rules/formats.ts'
import { codeOf } from '../rules/code.ts'
import type { Voices } from '../sources.ts'
import { scores } from './cardMusic.ts'

const SEATS = seats(MOST_SEATS)

export const CARD_PROPOSALS: Readonly<Record<Proposal, string>> = {
  'swap-clockwise': 'pass all hands clockwise',
  'swap-counterclockwise': 'pass all hands counterclockwise',
  'clear-table': 'clear the whole table',
  'shuffle-all': 'shuffle all decks',
  'new-game': 'start a new game',
  load: 'go back to a saved game',
}

export interface CardServices {
  plugins: Plugins
  db: CardDb
  fronts: Fronts
  mentions: Mentions
  downloads: Downloads
  /** By plugin. */
  voices?: Map<string, Pick<Voices, 'open' | 'of'>>
  /** Our plugins, by the plugin they add to. */
  ours: Map<string, Ours>
}

export interface CardSavedRoom extends SavedRoom {
  rules: Rules
  game: GameData
}

export type CardRoom = Room<CardTableMode, CardSavedRoom>

interface ClientDiffState {
  confirmation?: { token: string; name: string; valid(): boolean }
  seen: TableView | null
  asked: string
  playable: string | null
}

/** Card-table genre engine: wraps `Game`, Lackey plugins, image downloads, deck loading, cries and card music. */
export class CardTableMode implements TableMode {
  readonly kind = 'card'
  readonly layout = opposingMatsLayout
  readonly proposals = CARD_PROPOSALS
  readonly game: Game
  private readonly saved: CardSavedRoom
  private readonly s: CardServices
  private readonly ctx: ModeContext
  private readonly clients = new Map<ModeClient, ClientDiffState>()
  private readonly left = new Map<number, number>()
  private told = ''
  /** What lay face up when the players were last told. */
  private lying: Map<string, boolean>
  private sorting: NodeJS.Timeout | undefined
  private renewed = 0

  constructor(saved: CardSavedRoom, s: CardServices, ctx: ModeContext) {
    this.saved = saved
    this.s = s
    this.ctx = ctx
    this.game = new Game(saved.rules, saved.game)
    if (this.score) this.game.data.music ??= { seed: randomUUID() }
    this.game.before = name => {
      const o = saved.rules.ours
      return o ? [...new Set(this.s.db.printings(saved.plugin, name).flatMap(fields => kindOf(o, fields).from ?? []))] : []
    }
    // Read once for each edition of the cards; with no cards known, nothing is blocked.
    this.game.evolves = name => {
      const o = saved.rules.ours
      const from = o && this.s.db.evolvedFrom(saved.plugin, fields => (kindOf(o, fields).from ?? '').toLowerCase().split(' or ').map(n => n.trim()))
      return !from || !from.size || from.has(name)
    }
    this.lying = this.hosts()
    if (saved.rules.ours?.cries) void s.voices?.get(saved.plugin)?.open()
  }

  private get score() {
    const ours = this.saved.rules.ours
    return ours?.themes ? scores.get(ours.extends) : undefined
  }
  private decks() { return deckFolders(this.s.plugins, this.saved.plugin) }
  deckNames() { return deckFiles(this.decks()) }
  recordOpen() {
    const { zones, stats, globals, phases } = this.saved.rules
    return { plugin: this.saved.plugin, zones: zones.map(z => z.key), stats: stats.map(q => q.label), globals: globals.map(q => q.label), phases }
  }
  recordState() {
    const d = this.game.data, now = new Map<string, unknown>(), name = (c: GameCard) => d.prints[c.print].name
    const pile = (key: string, l: GameCard[]) => now.set(`pile ${key}`, l.map(c => [c.id, name(c)]))
    for (const [s, q] of Object.entries(d.seats)) { for (const [z, l] of Object.entries(q.piles)) pile(`${s}/${z}`, l); now.set(`stats ${s}`, q.stats); now.set(`damage ${s}`, q.damage ?? {}); now.set(`out ${s}`, !!q.out) }
    for (const [z, l] of Object.entries(d.shared)) pile(`shared/${z}`, l)
    for (const { print, ...c } of d.table) now.set(`card ${c.id}`, { name: d.prints[print].name, set: d.prints[print].set, ...c })
    now.set('turn', d.turn); now.set('globals', d.globals); now.set('arrows', d.arrows)
    return now
  }
  /** For tests: clears the cached playable payload so the next action re-sends it. */
  resetPlayable() { for (const s of this.clients.values()) s.playable = '' }
  roomInfo(id: string, address: string | null): RoomInfo {
    const { zones, deck, discard, loads, stats, globals, phases, actions, cardActions, chat, worth, peek, ours } = this.saved.rules
    const p = this.s.plugins.installed.get(this.saved.plugin)
    return {
      id, mode: 'card', plugin: this.saved.plugin, zones, deck, discard, loads,
      stats: stats.map(q => q.label), globals: globals.map(q => q.label), phases, actions, cardActions, chat, worth, peek, ours,
      chooseFormat: !!formatsOf(ours?.extends), cardPools: !!formatsOf(ours?.extends)?.poolRemainder, back: p ? this.s.fronts.back(p) : '/img/none', address,
    }
  }
  playerExtras(seat: number) {
    const p = this.saved.players[seat], s = this.game.data.seats[seat]
    return { mat: p?.mat && `/up/${p.mat}`, stats: s?.stats ?? [], damage: s?.damage ?? {}, deck: p?.deck ?? null }
  }
  seats() { return this.game.seats }
  activeSeats() { const still = this.game.seats.filter(q => !this.game.data.seats[q].out); return still.length ? still : this.game.seats }
  reachAllowed(seat: number, x: number, z: number) {
    const p = toTable(SEATS[seat], x, z), t = tableTop(this.game.seats, this.saved.rules.zones)
    return p.x >= t.left && p.x <= t.right && Math.abs(p.z) <= t.depth / 2
  }
  rollSurface(seat: number) {
    const piles = this.game.seats.flatMap(s => this.saved.rules.zones.filter(z => z.key !== HAND && !z.shared).map(z => ({
      ...toTable(SEATS[s], z.x, z.z), h: z.grid ? 0 : this.game.data.seats[s].piles[z.key].length * (CARD_T + 0.0004),
    })))
    return { ...matRollSurface(seat, MOST_SEATS, piles), coin: this.saved.rules.ours?.coin }
  }
  onSeatJoin(seat: number) { this.game.sit(seat) }
  onSeatLeave(seat: number, ctx: ModeContext) {
    this.game.leave(seat)
    this.left.delete(seat)
    this.s.downloads.keepOnly(this.wanter(seat), new Set())
    this.tellState(null, false, undefined, ctx)
  }
  onClientJoin(client: ModeClient, ctx: ModeContext) {
    this.clients.set(client, { seen: null, asked: 'null', playable: null })
    this.tellState(null, false, client, ctx)
    ctx.send(client, { t: 'table', info: this.tableInfo(ctx) })
  }
  onClientLeave(client: ModeClient) { this.clients.delete(client) }

  findMentions(text: string): Mention[] { return this.s.mentions.find(this.saved.plugin, text) }
  resolveMentions(links: unknown[] | undefined) { return this.s.mentions.links(this.saved.plugin, links as Mention[] | undefined) }

  musicSeed() { return this.game.data.music?.seed }
  musicSource(ctx: ModeContext): ModeMusicSource | null {
    const info = this.game.info(), game = info.music?.seed, { ours, phases } = this.saved.rules, score = this.score
    if (!game || !ours || !score) return null
    return {
      game,
      style: score.style,
      observe: saved => {
        const input = score.observe(saved)
        return {
          save: () => input.save(),
          sample: () => {
            const currentInfo = this.game.info()
            const cards = this.game.publicMusicCards(p => ({ url: '', name: p.name, text: '', ...kindOf(ours, p.fields) }))
            return input.update(currentInfo, ctx.playerIds(), ours, phases, cards, SEATS)
          },
        }
      },
    }
  }

  private front(print: number) { return this.s.fronts.front(this.game.data.prints[print], PRIORITY.table) }
  /** Writes down which rules did what. Only for the recording, as it can name hidden cards. */
  private why(ctx: ModeContext) { const runs = this.game.trace.take(); if (runs.length) ctx.record?.write('rules', { runs }) }
  /** What lies face up, and whether it lies there by itself instead of being attached. */
  private hosts() { return new Map([...this.game.faceUp()].map(([id, c]) => [id, !c.on])) }
  /** Which cards a viewer hears: those that fall, which everybody sees in the discard pile, and then those of `played` that they see. */
  private cries(played: GameCard[]): (viewer: number | null) => Cry[] {
    const voices = this.s.voices?.get(this.saved.plugin), { rules, data } = this.game, { ours } = rules
    if (!ours?.cries || !voices) return () => []
    const of = (c: GameCard) => { const p = data.prints[c.print]; return ours.vitals?.kinds.includes(kindOf(ours, p.fields).kind ?? '') ? voices.of(p.name) : [] }
    const fallen = Object.values(data.seats).flatMap(s => s.piles[rules.discard ?? ''] ?? []).filter(c => this.lying.get(c.id)).flatMap(of).map((n): Cry => ({ n, low: true }))
    return viewer => [...fallen, ...played.filter(c => this.game.sees(viewer, c)).flatMap(of).map((n): Cry => ({ n }))]
  }

  private tableInfo(ctx: ModeContext): TableInfo {
    const info = this.game.info()
    return info.guide?.details ? { ...info, guide: { ...info.guide, details: info.guide.details.map(d => withNames(d, ctx.name)) } } : info
  }
  private tellState(o: Outcome | null, playing = false, joining?: ModeClient, ctx = this.ctx) {
    if (ctx.record) ctx.record.entries(this.recordState())
    this.why(ctx)
    // Cards that came with a saved game or were hidden for a while are not played now.
    const lying = this.game.faceUp(), played = playing ? [...lying.values()].filter(q => !this.lying.has(q.id) && !q.on) : []
    const cries = playing ? this.cries(played) : () => []; this.lying = this.hosts()
    const front = (p: Print, inPlay: boolean) => this.s.fronts.front(p, PRIORITY.table, inPlay)
    const back = (p: Print) => this.s.fronts.other(p, PRIORITY.table)
    const views = new Map<number | null, TableView>()
    for (const c of ctx.clients()) {
      let state = this.clients.get(c); if (!state) this.clients.set(c, state = { seen: null, asked: 'null', playable: null })
      let now = views.get(c.seat); if (!now) views.set(c.seat, now = this.game.view(c.seat, front, back))
      const d = diff(state.seen, now)
      const seen = played.filter(q => this.game.sees(c.seat, q)).map(q => q.id)
      const heard = cries(c.seat)
      const cue = playing && o && !d.full ? this.game.cueFor(c.seat, o, p => this.s.fronts.front(p, PRIORITY.table).text) : undefined
      const actions = playing && o && !d.full ? this.game.actionsFor(c.seat, o, (p, inPlay) => this.s.fronts.front(p, PRIORITY.table, inPlay)) : []
      if (!d.full && !Object.keys(d.zones).length && !d.table.set.length && !d.table.order && !o?.shuffled && !cue && !actions.length) continue
      ctx.send(c, { t: 'state', ...d, moves: o && !d.full ? this.game.moves(c.seat, o) : [], ...(o?.shuffled ? { shuffled: o.shuffled } : {}), ...(seen.length ? { played: seen } : {}), ...(heard.length ? { cries: heard } : {}), ...(cue ? { cue } : {}), ...(actions.length ? { actions } : {}) })
      state.seen = now
    }
    const info: TableInfo = this.tableInfo(ctx), text = JSON.stringify(info)
    if (text !== this.told) { this.told = text; ctx.broadcast({ t: 'table', info }) }
    ctx.refreshMusic(joining)
    for (const c of ctx.clients()) {
      const state = this.clients.get(c)!
      const now = this.game.asked(c.seat), words = (s: string) => withNames(s, ctx.name)
      const asked = now && {
        question: now.question && {
          ...now.question,
          text: words(now.question.text),
          choices: now.question.choices.map(q => ({ ...q, label: words(q.label) })),
          cards: now.question.cards?.map(({ card, ok, on }) => ({ id: card.id, ok, front: card.zone === 'table' && !card.up ? { url: '', name: '', text: '' } : this.front(card.print), ...(on ? { on } : {}) })),
        },
        card: now.card,
        waiting: now.waiting.map(words),
      }
      const askedText = JSON.stringify(asked); if (askedText !== state.asked) { state.asked = askedText; ctx.send(c, { t: 'asked', asked }) }
      // Only a player at the table is told, and again whenever what they can do changes, even if the same cards glow.
      if (c.seat !== null) {
        const { cards, options } = this.game.availability(c.seat), glow = JSON.stringify({ cards, options })
        if (glow !== state.playable) { state.playable = glow; ctx.send(c, { t: 'playable', cards, options }) }
      }
    }
  }

  private after(seat: number, o: Outcome, ctx: ModeContext) {
    // Whoever shows a card knows it already.
    for (const { by, from, cards } of o.passing ?? []) for (const c of ctx.clients()) if (c.seat !== by) ctx.send(c, { t: 'shown', by: ctx.name(by), from, cards: cards.map(q => this.front(q.print)), brief: true })
    for (const { seat: s, text, values } of o.coins ?? []) ctx.throwDice(s, withNames(text, ctx.name), diceFor(2, values), 'flipcoin')
    this.tellState(o, true, undefined, ctx)
    for (const l of o.log) ctx.log(l.seat ?? seat, l.text, l.sound ? { sound: l.sound } : {}, l.cards ? locate(withNames(l.text, ctx.name), l.cards) : undefined)
    this.schedulePictures(); ctx.changed()
  }

  receive(client: ModeClient, m: Record<string, unknown>, ctx: ModeContext): boolean {
    const seat = client.seat; if (seat === null) return false
    try {
      if (this.game.guidanceActive && (m.do === 'spawn' || m.do === 'deck' || m.do === 'pack')) throw new Refused('Finish the guided game or continue by hand first')
      switch (m.do) {
        case 'spawn': this.spawn(seat, m, ctx); return true
        case 'tokens': ctx.send(client, { t: 'tokens', cards: this.tokens(seat) }); return true
        case 'deck': this.loadDeck(client, seat, m, ctx); return true
        case 'pack': {
          const zone = this.saved.rules.zones.find(z => z.key === m.to)
          const pack = this.s.plugins.installed.get(this.saved.plugin)?.data.packs.find(k => k.title === m.title && openable(k))
          if (!zone || !pack) return true
          const { cards } = openPack(this.s.db, this.saved.plugin, pack); if (!cards.length) throw new Refused('No cards were found for this pack')
          this.after(seat, this.game.add(seat, cards.map(q => ({ plugin: q.plugin, name: q.name, set: q.set, faces: q.faces, fields: q.fields })), zone.key, `opens a pack of ${pack.title}`), ctx)
          return true
        }
      }
      const command = parseCommand(m); if (!command) return false
      if (command.do === 'out' && (command.seat ?? seat) !== seat && !ctx.isHost(seat)) throw new Refused('Only the host of the table can do that for another player')
      const o = this.game.act(seat, command)
      if (o.reply && 'peek' in o.reply) ctx.send(client, { t: 'peek', front: this.front(o.reply.peek.print) })
      if (o.reply && 'browse' in o.reply) ctx.send(client, { t: 'browse', zone: o.reply.browse, cards: o.reply.cards.map(q => ({ id: q.id, front: this.front(q.print) })), part: o.reply.part })
      if (o.shown) {
        const { to, from, brief } = o.shown, cards = o.shown.cards.map(q => this.front(q.print))
        for (const q of ctx.clients()) if ((brief || q.seat !== seat) && (to === null || q.seat === to)) ctx.send(q, { t: 'shown', by: ctx.name(seat), from, cards, ...(brief ? { brief } : {}) })
      }
      if (o.notes?.length) ctx.send(client, { t: 'log', lines: o.notes.map(text => ({ seat: null, name: '', text })) })
      this.after(seat, o, ctx)
      if (o.statsChanged || command.do === 'stat' || command.do === 'damage' || command.do === 'restart') ctx.tellPlayers()
      return true
    } catch (e) {
      if (!(e instanceof Refused)) this.why(ctx)
      throw e
    }
  }

  prepareProposal(client: ModeClient, what: string, message: Record<string, unknown>): PreparedProposal | false | undefined {
    if (this.game.guidanceActive && what !== 'new-game' && what !== 'load') throw new Refused('Finish the guided game or continue by hand first')
    const options = formatsOf(this.saved.rules.ours?.extends)
    if (what !== 'new-game' || !options) return
    const { formats, hints, deckWarnings } = options
    if (client.seat === null || !this.ctx.isHost(client.seat)) throw new Refused('Only the host can start a new game')
    const offerTurns = !!options.turns && this.game.seats.length >= 2 && !!this.saved.rules.discard
    if (message.guided === 'turns' && !offerTurns) throw new Refused('Guided turns require at least two players and a discard pile')
    const guided = message.guided === 'turns' ? 'turns' : options.opening ? message.guided === true : undefined
    const state = this.clients.get(client)!
    const pending = state.confirmation
    delete state.confirmation
    const format = formats.find(f => f === message.format)
    if (!format) {
      if (message.format !== undefined) throw new Refused('Unknown game format')
      client.link.send({ t: 'chooseFormat', formats, hints, guided, offerTurns, selected: formats[0], warnings: [] })
      return false as const
    }
    if (pending && pending.name === format && pending.token === message.confirmation && pending.valid()) {
      return { name: format, guided, valid: pending.valid }
    }
    const { plugin, rules } = this.saved, { db, plugins } = this.s
    const source = plugins.installed.get(plugin)?.data.formats?.find(f => f.label.toLowerCase() === format.toLowerCase())
    const legality = source?.legal ? { db, plugin } : source?.sets.length ? { db, plugin, sets: source.sets } : undefined
    const { seats, prints } = this.game.data, players = this.game.seats
    const lists = players.map(s => seats[s].list), edition = db.stamp?.(plugin)
    // Loading a deck replaces its list. Ordinary plays only change the piles.
    const valid = () => this.game.seats.length === players.length && players.every((s, i) => this.game.data.seats[s]?.list === lists[i]) && db.stamp?.(plugin) === edition
    const tableIssues = options.tableWarnings?.(format, players) ?? []
    const playerWarnings = players.flatMap((s, i) => {
      const cards = lists[i].map(c => ({ print: prints[c.print], zone: c.zone }))
      const reasons = deckWarnings(format, cards, rules.deck, legality, seats[s].pool, { seat: s, seats: players })
      return reasons.length ? [`${this.ctx.name(s)} — ${reasons.join('. ')}.`] : []
    })
    const warnings = [...tableIssues, ...playerWarnings]
    if (warnings.length) {
      const token = randomUUID()
      state.confirmation = { token, name: format, valid }
      client.link.send({ t: 'chooseFormat', formats, hints, guided, offerTurns, selected: format, warnings, confirmation: token })
      return false as const
    }
    return { name: format, guided, valid }
  }

  onProposal(what: string, aside: AsideSave | null, ctx: ModeContext, name?: string, guided?: Guidance) {
    let o: Outcome
    if (what === 'load') {
      if (!aside) o = { log: [{ text: 'The saved game is gone' }], moved: [] }
      else {
        this.restore(aside, Object.keys(this.saved.players).map(Number))
        o = { log: [{ text: `The game goes on from "${aside.name}"`, sound: 'shuffle' }], moved: [] }
      }
    } else {
      const options = what === 'new-game' ? formatsOf(this.saved.rules.ours?.extends) : undefined
      const config = options && name ? options.configuration(name, this.game.seats, this.s.db.stamp?.(this.saved.plugin)) : undefined
      o = this.game.carryOut(what as Exclude<Proposal, 'load'>, config, guided)
    }
    this.tellState(o, false, undefined, ctx)
    for (const l of o.log) ctx.log(l.seat ?? null, l.text, l.sound ? { sound: l.sound } : {}, l.cards ? locate(withNames(l.text, ctx.name), l.cards) : undefined)
    ctx.tellPlayers(); this.schedulePictures(); ctx.changed()
  }

  snapshot(): Pick<AsideSave, 'game'> { return { game: this.game.data } }
  private restore(aside: AsideSave, activeSeats: number[]) {
    this.game.replace(aside.game as GameData, activeSeats)
    // A loaded board starts a new music event stream. Keep its public winner if it had one.
    if (this.score) this.game.data.music = { ...this.game.data.music, seed: randomUUID() }
    for (const [s, p] of Object.entries(this.saved.players)) p.deck = aside.players[Number(s)]?.deck ?? null
  }
  persist(saved: SavedRoom) { saved.game = this.game.data }

  /** The card a script means: "[set] Name" is the whole name in some plugins, a set and a name in others. Ours write `#` and the code of its picture. */
  private named(name: string): Card | undefined {
    const { db } = this.s, { plugin } = this.saved, code = /^#(\S+)$/.exec(name)?.[1], m = /^\[([^\]]+)\]\s*(.+)$/.exec(name)
    if (code) return db.coded(plugin, code)
    return db.find(plugin, { name }) ?? (m ? db.find(plugin, { name: m[2], set: m[1] }) : undefined)
  }
  private spawn(seat: number, m: Record<string, unknown>, ctx: ModeContext) {
    const at = parseSpots(m.at, 50), name = typeof m.name === 'string' ? clean(m.name, 200) : ''; if (!at) return
    const got = Number.isInteger(m.card) ? this.s.db.get(m.card as number) : name ? this.named(name) : undefined
    if (!got && !name || got && got.plugin !== this.saved.plugin) return
    if (!got && name.startsWith('#')) throw new Refused('There is no such card')
    const print: Print = got ? { plugin: got.plugin, name: got.name, set: got.set, faces: got.faces, fields: got.fields } : { plugin: this.saved.plugin, name, set: '', faces: [], fields: {} }
    this.after(seat, this.game.spawn(seat, print, at), ctx)
  }
  /** Everything the cards of a player's own deck can make. */
  private tokens(seat: number): FoundCard[] {
    const { prints, seats } = this.game.data
    const names = new Set([...new Set(seats[seat].list.map(l => l.print))].flatMap(p => parseScripts(field(prints[p], 'script')).flatMap(s => [...s.line.matchAll(/\/spawn(?:x\w+)? +([^;]+)/gi)].map(q => q[1].trim()))))
    return [...names].flatMap(n => { const c = this.named(n); return c ? [{ id: c.id, set: c.set, front: this.s.fronts.front(c, PRIORITY.browsing) }] : [] }).sort((a, b) => a.front.name.localeCompare(b.front.name))
  }
  private loadDeck(client: ModeClient, seat: number, m: Record<string, unknown>, ctx: ModeContext) {
    const text = typeof m.text === 'string' ? m.text : typeof m.file === 'string' ? readDeckFile(this.decks(), m.file) : null
    const name = typeof m.name === 'string' ? m.name.replace(/\p{C}/gu, '').slice(0, 80) : ''
    if (!text) throw new Refused('That deck could not be read')
    let d: ReturnType<typeof readDeck>
    const code = codeOf(this.saved.rules.ours?.extends)
    const zoneAliases = formatsOf(this.saved.rules.ours?.extends)?.zoneAliases
    try { d = readDeck(text, this.saved.plugin, this.s.db, this.saved.rules, { ...(code ? { deckProblems: code.deckProblems, canonicalText: code.canonicalText } : {}), ...(zoneAliases ? { zoneAliases } : {}) }) } catch (e) { throw new Refused(`That deck could not be read: ${(e as Error).message}`) }
    if (!d.cards.length) throw new Refused(d.game && d.game !== this.saved.plugin ? `That is a deck for ${d.game}, and this table plays ${this.saved.plugin}` : 'None of the cards in that deck were found')
    if (m.strict === true && d.problems.length) throw new Refused(`That deck does not follow the deck-building rules: ${d.problems.slice(0, 8).join('; ')}${d.problems.length > 8 ? ` and ${d.problems.length - 8} more` : ''}`)
    let pool: string[] | undefined
    const remainder = formatsOf(this.saved.rules.ours?.extends)?.poolRemainder
    if (remainder && typeof m.pool === 'string' && m.pool.trim()) {
      let submitted: ReturnType<typeof readDeck>
      try { submitted = readDeck(m.pool, this.saved.plugin, this.s.db, this.saved.rules) }
      catch (e) { throw new Refused(`That pool could not be read: ${(e as Error).message}`) }
      const side = this.saved.rules.zones.find(z => !z.shared && /^side(board)?$/i.test(z.key))
      if (!side || submitted.missing.length || !submitted.cards.length) {
        ctx.send(client, { t: 'notice', text: 'The pool could not be loaded in full. Loading the deck without a pool.' })
      } else {
        const prints = submitted.cards.map(c => c.print)
        const unused = remainder(d.cards.map(c => c.print), prints)
        if (d.cards.length + unused.length > LARGEST_DECK) throw new Refused('The deck and unused pool together are too large')
        pool = prints.map(p => p.name)
        for (const print of unused) d.cards.push({ print, zone: side.key })
      }
    }
    const o = this.game.load(seat, d.cards, pool); o.log.unshift({ text: `loads a deck of ${d.cards.length} cards`, sound: 'shuffle' })
    if (this.game.autoNewGame) ctx.clearVote()
    this.saved.players[seat].deck = name || 'Deck'
    this.after(seat, o, ctx); ctx.tellPlayers()
    if (d.missing.length) ctx.send(client, { t: 'notice', text: `Not found: ${d.missing.slice(0, 8).join(', ')}${d.missing.length > 8 ? ` and ${d.missing.length - 8} more` : ''}` })
  }

  // ---- Pictures.
  private wanter = (seat: number) => `game ${this.ctx.id} ${seat}`
  private schedulePictures() { this.sorting ??= setTimeout(() => { this.sorting = undefined; this.sortPictures() }, 120) }
  tick(ctx: ModeContext) { this.countPictures(ctx); this.renewPictures(ctx) }
  /** Shows better pictures that have arrived, a second's worth at a time. */
  private renewPictures(ctx: ModeContext) { const n = this.s.plugins.installed.get(this.saved.plugin)?.pictures.renewed ?? 0; if (n !== this.renewed) { this.renewed = n; this.tellState(null, false, undefined, ctx) } }
  /** Queues every missing picture of a player's cards, and better versions of small ones: what is on the table first, then hands, then the tops of piles. */
  private sortPictures() {
    const p = this.s.plugins.installed.get(this.saved.plugin); if (!p) return
    for (const seat of this.game.seats) {
      const want: { path: string; priority: number }[] = []
      const add = (print: number, priority: number) => { const path = this.s.fronts.face(this.game.data.prints[print]); if (path) want.push({ path, priority }) }
      // After the cards themselves: the art of those that keep their hologram, and of those that may be played next.
      const stay = this.saved.rules.ours?.holograms?.stay ?? []
      const art = (print: number, after: number, all = false) => {
        const pr = this.game.data.prints[print], path = this.s.fronts.artFile(pr)
        if (path && (all || stay.includes(kindOf(this.saved.rules.ours!, pr.fields).kind ?? ''))) want.push({ path, priority: after + 0.5 })
      }
      for (const c of this.game.data.table) if (c.owner === seat) { add(c.print, PRIORITY.table); if (!c.on) art(c.print, PRIORITY.table) }
      for (const c of this.game.data.seats[seat].piles[HAND]) art(c.print, PRIORITY.hand, true)
      for (const [zone, pile] of Object.entries(this.game.data.seats[seat].piles)) [...pile].reverse().forEach((c, i) => add(c.print, zone === HAND ? PRIORITY.hand : i < 10 ? PRIORITY.top : PRIORITY.deck))
      for (const pile of Object.values(this.game.data.shared)) for (const c of pile) if (c.owner === seat) add(c.print, PRIORITY.top)
      p.pictures.wantOnly(this.wanter(seat), want)
    }
    this.countPictures(this.ctx)
  }
  /** Tells players how many pictures of their own cards are still missing. Never which: that would give away the deck. */
  private countPictures(ctx: ModeContext) {
    const p = this.s.plugins.installed.get(this.saved.plugin); if (!p) return
    for (const c of ctx.clients()) if (c.seat !== null && this.game.data.seats[c.seat]) {
      const s = this.game.data.seats[c.seat], prints = new Set(s.list.map(l => l.print)); let n = 0
      for (const q of prints) { const path = this.s.fronts.face(this.game.data.prints[q]); if (path && p.pictures.state(path) === 'waiting') n++ }
      if (n !== (this.left.get(c.seat) ?? 0)) { this.left.set(c.seat, n); for (const d of ctx.clients()) if (d.seat === c.seat) ctx.send(d, { t: 'left', n }) }
    }
  }
  close() { clearTimeout(this.sorting); this.sorting = undefined; for (const s of this.game.seats) this.s.downloads.keepOnly(this.wanter(s), new Set()) }
}

export function cardModeFactory(s: CardServices): ModeFactory<CardTableMode, CardSavedRoom> {
  const withOurs = (plugin: string, rules: Rules): Rules => {
    const ours = s.ours.get(plugin); if (!ours) return { ...rules, ours: rules.ours ?? null }
    const { set, missing } = layOut(rules, ours); if (missing.length) console.error(`Our ${plugin} plugin names zones that Lackey's no longer has: ${missing.join(', ')}`)
    const lost = Object.keys(ours.phases ?? {}).filter(p => !rules.phases.includes(p)); if (lost.length) console.error(`Our ${plugin} plugin names phases that Lackey's does not have: ${lost.join(', ')}`)
    const more = (ours.stats ?? []).filter(q => !rules.stats.some(r => r.label === q.label))
    const cardActions = rules.cardActions.map(a => { const name = a.kind === 'ADDCOUNTER' && ours.counters[a.color ?? 'white']?.name; return name ? { ...a, label: name } : a })
    // Counters that only our plugin names can be used from the menu like the others.
    for (const [color, { name }] of Object.entries(ours.counters)) if (name && !cardActions.some(a => a.kind === 'ADDCOUNTER' && (a.color ?? 'white') === color)) cardActions.push({ kind: 'ADDCOUNTER', label: name, color, button: false })
    return { ...set, cardActions, stats: [...rules.stats, ...more], ours, worth: Object.fromEntries(Object.entries(ours.counters).flatMap(([c, v]) => (v.worth ? [[c, v.worth]] : []))) }
  }
  const buildRules = (plugin: string): Rules => {
    const { info } = s.plugins.installed.get(plugin)!.data, d = info.definitions, chat = join(s.plugins.folder(plugin, 'files'), 'defaultchat.txt')
    return withOurs(plugin, {
      ...zonesOf(info), version: 2, stats: info.playerStats, globals: info.globalStats, phases: info.phases, actions: info.actions, cardActions: info.cardActions,
      chat: existsSync(chat) ? decode(readFileSync(chat)).split(/\r?\n/).map(l => l.trim()).filter(Boolean).slice(0, 40) : [],
      worth: {}, ours: null, peek: yes(d.ISYOURFACEDOWNVISIBLE), backs: yes(d.ISALLOWINGMULTIPLECARDBACKS),
    })
  }
  return {
    kind: 'card',
    games: () => s.plugins.status().filter(p => p.cards).map(p => ({ id: p.id, mode: 'card', cards: p.cards })),
    handles: gameId => s.plugins.installed.has(gameId),
    create(id, plugin) {
      if (!s.plugins.installed.has(plugin)) throw new Refused('That game is not installed')
      const saved: CardSavedRoom = { id, mode: 'card', plugin, rules: buildRules(plugin), players: {}, host: null, game: emptyGame(), log: [] }
      return { saved, createMode: ctx => new CardTableMode(saved, s, ctx) }
    },
    open(raw) {
      const legacy = raw as CardSavedRoom
      let saved: CardSavedRoom
      if (legacy.rules.version === 2) saved = { ...legacy, mode: 'card', rules: withOurs(legacy.plugin, legacy.rules) }
      else {
        const { zones, deck, discard, loads } = legacy.rules
        // The zones stay as they were, because the cards lie in them.
        const now = buildRules(legacy.plugin)
        saved = { ...legacy, mode: 'card', game: upgrade(legacy.game), rules: withOurs(legacy.plugin, { ...now, zones: zones.map(z => ({ ...z, shared: z.shared ?? false })), deck, discard, loads }) }
      }
      return { saved, createMode: ctx => new CardTableMode(saved, s, ctx) }
    },
  }
}

export type LegacyCardServices = Omit<PlatformServices, 'modes'> & CardServices
/** Convenience constructor for card-only callers and existing tests: returns typed `Rooms<CardTableMode, CardSavedRoom>`. */
export function cardRooms(s: LegacyCardServices): Rooms<CardTableMode, CardSavedRoom> {
  return new Rooms<CardTableMode, CardSavedRoom>({ dir: s.dir, address: s.address, voice: s.voice, records: s.records, modes: [cardModeFactory(s)] })
}
