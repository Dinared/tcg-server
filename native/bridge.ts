import { cardMenu, type CardMenuAction } from '../client/src/cardActions.ts'
import { action, cardAction, parseLine, type Local } from '../shared/commands.ts'
import { CARD_H, CARD_W, seats, toSeat, toTable } from '../shared/layout.ts'
import { applyState, cardViews, type CardActionAvailability, type PlayerInfo, type RoomInfo, type TableView, type ToClient, type ToServer } from '../shared/messages.ts'
import { buttonsFor, homePlaces, perform, places, PLAIN, press, tokenPlaces, type Button, type Done, type Field } from '../shared/ours.ts'
import { HAND, SHARED, TABLE } from '../shared/zones.ts'

type Request =
  | { op: 'receive'; message: ToClient }
  | { op: 'view' | 'cards' }
  | { op: 'actions' }
  | { op: 'menu'; id: string }
  | { op: 'action'; id: string }
  | { op: 'press'; id: string; action: string; control?: 'run' | 'minus' | 'plus' }
  | { op: 'pick'; id?: string }
  | { op: 'input'; value?: string }
  | { op: 'slash'; line: string; ids?: string[] }

type Steps = (ToServer | Local)[]
type Result = { steps: Steps; notes: string[]; pick?: { hint: string }; input?: { hint: string; value: string } }
type Input = NonNullable<Result['input']> & { submit: (value: string) => Steps | string }

let room: RoomInfo | undefined
let me = -1
let view: TableView = { zones: {}, table: [] }
let players: PlayerInfo[] = []
let hidden: number[] = []
let available: Record<string, CardActionAvailability> = {}
let pending: Done['pick']
let input: Input | undefined
let given: { x: number; z: number; until: number }[] = []

function receive(message: ToClient) {
  switch (message.t) {
    case 'welcome':
      room = message.room
      me = message.you ?? -1
      view = { zones: {}, table: [] }
      players = []
      hidden = []
      available = {}
      pending = undefined
      input = undefined
      given = []
      break
    case 'state': view = applyState(view, message); break
    case 'players': players = message.players; break
    case 'table': hidden = message.info.hidden; break
    case 'playable': available = message.options; break
  }
}

function free(f: Field, count: number) {
  const now = Date.now()
  given = given.filter(p => p.until > now)
  const taken = [...f.views.filter(c => c.zone === TABLE), ...given].map(c => toSeat(f.seat, c.x, c.z))
  const reserved = f.ours.slots.flatMap(places)
  const local: { x: number; z: number }[] = []
  const open = (x: number, z: number) => ![...taken, ...reserved].some(p => Math.abs(p.x - x) < CARD_W && Math.abs(p.z - z) < CARD_H)
  if (reserved.length) {
    for (const x of [0.66, -0.66, -1.32]) if (local.length < count && open(x, -0.72)) local.push({ x, z: -0.72 })
  } else {
    for (const z of [-0.95, 0.05, 1.05]) for (let x = -1.35; x < 1.5; x += CARD_W + 0.07) {
      if (local.length < count && open(x, z)) local.push({ x, z })
    }
  }
  while (local.length < count) {
    const offset = local.length % 12
    local.push({ x: -1.3 + offset * 0.12, z: -0.4 + offset * 0.05 })
  }
  const spots = f.ours.tokens ? tokenPlaces(f, count, given) : local.map(p => toTable(f.seat, p.x, p.z))
  given.push(...spots.map(p => ({ ...p, until: now + 1200 })))
  return spots
}

function field(ids: string[] = []): Field {
  if (!room) throw new Error('The server has not welcomed you to a table yet')
  const f: Field = {
    ours: room.ours ?? PLAIN,
    views: cardViews(view, room.zones),
    me,
    seat: seats(Math.max(1, me + 1))[Math.max(0, me)],
    hidden: hidden.includes(me),
    lines: { room, ids, me, spots: n => free(f, n) },
  }
  return f
}

function effects() {
  const result: Result = { steps: [], notes: [] }
  const add = (steps: Steps | string) => {
    if (typeof steps === 'string') result.notes.push(steps)
    else result.steps.push(...steps)
  }
  const finish = (done: Done) => {
    add(done.steps)
    result.notes.push(...done.notes)
    if (done.pick) {
      pending = done.pick
      result.pick = { hint: done.pick.hint }
    }
  }
  const ask = (hint: string, value: string, submit: Input['submit']) => {
    input = { hint, value, submit }
    result.input = { hint, value }
  }
  return { result, add, finish, ask }
}

function slash(line: string, f: Field): Result {
  const { steps, errors } = parseLine(line, f.lines)
  return { steps, notes: errors }
}

// Keep IDs that contain embedded command JSON usable as one terminal argument.
function encodeActions(actions: CardMenuAction[]) {
  for (const action of actions) {
    action.id = encodeURIComponent(action.id).replaceAll('%3A', ':')
    if (action.items) encodeActions(action.items)
  }
}

function find(actions: CardMenuAction[], id: string): CardMenuAction | undefined {
  for (const item of actions) {
    if (item.id === id) return item
    const child = item.items && find(item.items, id)
    if (child) return child
  }
}

function cardRequest(request: Extract<Request, { op: 'press' }> | { op: 'menu'; id: string }) {
  const { id } = request
  const e = effects()
  const f = field([id])
  const card = f.views.find(c => c.id === id)
  if (!card || me < 0 || (card.holder !== me && card.holder !== SHARED) || (card.zone !== TABLE && card.zone !== HAND)) {
    return { ...e.result, notes: ['Choose one of your cards in hand or on the table'] }
  }
  const place = (up: boolean) => {
    const home = up && !f.hidden && homePlaces(f, [card])[0]
    const spot = home ? { x: home.card.x, z: home.card.z } : f.lines.spots(1)[0]
    if (home && home.full) e.result.notes.push(home.full)
    e.add([{ do: 'place', moves: [{ id, ...spot }], up }])
  }
  const menu = cardMenu({
    view: card, me, room: room!,
    others: players.filter(p => p.seat !== me),
    buttons: buttonsFor(f, id),
    available: available[id],
    do: {
      press: b => e.finish(press(b, f, id)),
      send: step => e.add([step]),
      run: line => {
        const result = slash(line, f)
        e.add(result.steps)
        e.result.notes.push(...result.notes)
      },
      act: (kind, color) => e.add(cardAction({ kind, label: kind, button: false, color }, f.lines)),
      note: () => e.ask('Card note', card.note, text => [{ do: 'note', ids: [id], text }]),
      attach: () => e.finish(perform({ attach: 'pick' }, f, id)),
      toPile: (zone, at) => e.add([{ do: 'pile', ids: [id], zone, at, all: true }]),
      faceDown: () => place(false),
      faceUp: () => place(true),
      setCounter: color => e.ask(`Number of ${color} counters`, String(card.counters[color] ?? 0), value =>
        /^\d+$/.test(value) ? [{ do: 'counter', ids: [id], color, set: Math.min(9999, Number(value)) }] : 'Enter a non-negative whole number'),
    },
  })
  const actions = [...menu.primary?.options ?? [], ...menu.information, ...menu.status, ...menu.movement, ...menu.damage, ...menu.more]
  encodeActions(actions)
  if (request.op === 'menu') return { ...e.result, menu }
  const entry = find(actions, request.action)
  const control = request.control ?? 'run'
  const run = entry?.[control]
  if (!run) return { ...e.result, notes: ['That menu action is unavailable'] }
  pending = undefined
  input = undefined
  run()
  return e.result
}

function roomRequest(request: { op: 'actions' } | { op: 'action'; id: string }) {
  const e = effects()
  const f = field()
  if (me < 0) return { ...e.result, notes: ['Take a seat to use table actions'] }
  const plugin = (button: Button, id: string): CardMenuAction =>
    button.menu
      ? { id, label: button.label, items: button.menu.map((item, index) => plugin(item, `${id}.${index}`)) }
      : { id, label: button.label, run: () => e.finish(press(button, f, null)) }
  const actions = room!.ours
    ? room!.ours.bar.map((button, index) => plugin(button, `plugin:${index}`))
    : room!.actions.flatMap((item, index): CardMenuAction[] => item.button
      ? [{ id: `room:${index}`, label: item.label, run: () => e.add(action(item, f.lines)) }]
      : [])
  if (request.op === 'actions') return { ...e.result, actions }
  const run = find(actions, request.id)?.run
  if (!run) return { ...e.result, notes: ['That table action is unavailable'] }
  pending = undefined
  input = undefined
  run()
  return e.result
}

function dispatch(request: Request): unknown {
  switch (request.op) {
    case 'receive': receive(request.message); return {}
    case 'view': return view
    case 'cards': return cardViews(view, room?.zones)
    case 'menu':
    case 'press': return cardRequest(request)
    case 'actions':
    case 'action': return roomRequest(request)
    case 'slash': return slash(request.line, field(request.ids))
    case 'pick': {
      const e = effects()
      const pick = pending
      if (request.id === undefined) { pending = undefined; return e.result }
      if (!pick) return { ...e.result, notes: ['There is no card to pick right now'] }
      const now = field()
      if (!now.views.some(card => card.zone === TABLE && card.id === request.id)) {
        return { ...e.result, notes: ['Choose a card on the table'], pick: { hint: pick.hint } }
      }
      pending = undefined
      e.finish(pick.then(request.id, now))
      return e.result
    }
    case 'input': {
      const e = effects()
      const prompt = input
      input = undefined
      if (!prompt) return { ...e.result, notes: ['There is no input requested right now'] }
      if (request.value !== undefined) e.add(prompt.submit(request.value))
      return e.result
    }
  }
}

Object.assign(globalThis, {
  nativeDispatch: (json: string) => JSON.stringify(dispatch(JSON.parse(json) as Request), (_, value) =>
    typeof value === 'function' ? true : value),
})
