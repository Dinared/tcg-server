import type { ActionReference, CardActionAvailability, RoomInfo, ToServer } from '../../shared/messages.ts'
import { counterName, COLORS, parseScripts } from '../../shared/commands.ts'
import { damageCounter, type Button, type Play } from '../../shared/ours.ts'
import type { CardView } from '../../shared/types.ts'
import { HAND, TABLE } from '../../shared/zones.ts'

/** One control of the menu for a card: a button with `run`, a list with `items`, or a line with `minus` and `plus`. */
export interface CardMenuAction {
  /** Stays the same while the menu is open, so that focus and open lists survive an update. */ id: string
  label: string; /** The shortcut. */ key?: string; /** A switch, and whether it is on. */ on?: boolean
  /** For attacks: as `[R][C]`, and as printed. */ cost?: string; damage?: string; text?: string
  run?: () => void; /** The menu stays open after `run`. */ keep?: true
  items?: CardMenuAction[]
  minus?: () => void; plus?: () => void; /** The number between them. */ value?: string
}
export interface PrimaryAction { kind: 'play' | 'activate' | 'attack'; label: 'PLAY' | 'ACTIVATE' | 'ATTACK'; /** At least one. With several the player chooses. */ options: CardMenuAction[] }
export interface RadialCardMenu {
  /** The id of the card. */ card: string; title: string; primary: PrimaryAction | null
  information: CardMenuAction[]; status: CardMenuAction[]; movement: CardMenuAction[]; damage: CardMenuAction[]; more: CardMenuAction[]
}
/** What the menu is made from. Everything it does goes through `do`, so nothing here needs a browser. */
export interface CardMenuSource {
  view: CardView; me: number; room: RoomInfo; /** The other players. */ others: { seat: number; name: string }[]
  /** What `buttonsFor` gives for the card. */ buttons: Button[]
  /** What the rules allow now. Left out when nobody knows. */ available?: CardActionAvailability
  do: {
    press(b: Button): void; send(m: ToServer): void; /** A script line. */ run(line: string): void
    /** An action of Lackey's plugin, or one of the same kinds that it left out. */ act(kind: string, color?: string): void
    note(): void; /** Asks for the card to attach it to. */ attach(): void
    toPile(zone: string, at: 'top' | 'bottom'): void; /** Puts a hand card face down on a free place. */ faceDown(): void
    /** Puts a hand card face up on a free place, for games without buttons of ours. */ faceUp(): void
    /** Asks for the number of these counters. */ setCounter(color: string): void
  }
}
export type { ActionReference }

/** Lackey's kinds that have a place of their own in the menu, or are not for a card of this kind. */
const PLACED = new Set(['CHANGEOWNER', 'PEEKATFACEDOWNCARD', 'ADDCOUNTER', 'REMOVECOUNTER', 'EDITNOTE', 'TURNOVER', 'MAKERIGHT90DEGREES', 'CLEARCARD'])
/** Turns that are there whether or not Lackey's plugin lists them, with the words of the menu. */
const TURNS: [string, string][] = [['MAKERIGHT0DEGREES', 'Upright'], ['MAKERIGHT180DEGREES', 'Upside down'], ['MAKERIGHT270DEGREES', 'Turned to the left'], ['HOVER', 'Hover / lie down'], ['TOGGLETURNALLIMMUNITY', 'Stays as it is when all turn (on/off)'], ['CLONE', 'Make a copy']]
const MOVES = ['place', 'attach', 'evolve', 'devolve', 'to', 'replace', 'switch', 'turnup', 'flip'] as const
const cap = (c: string) => c.replace(/^./, q => q.toUpperCase())

/** The menu for one own card in the hand or on the table. `available` is what the rules allow now, or null when nobody knows; `buttons` are the plugin's for the card.
 *  Classified by what each button does and by Lackey's kind, never by its label. An entry whose id is already in the menu is left out, but it hands its shortcut on. */
export function cardMenu(s: CardMenuSource): RadialCardMenu {
  const { view: v, room, others, buttons, available: av, do: d } = s, ours = room.ours, table = v.zone === TABLE, id = v.id, dmg = damageCounter(ours), texts = ours?.texts
  const seen = new Map<string, CardMenuAction>()
  // Adds an entry unless its id is there already. A shortcut given here is the one that stays.
  const add = (list: CardMenuAction[], e: CardMenuAction, key?: string) => { const old = seen.get(e.id); if (old) { if (key) old.key = key; return } if (key) e.key = key; seen.set(e.id, e); list.push(e) }
  const lackey = (kind: string, fallback: string) => room.cardActions.find(a => a.kind === kind)?.label ?? fallback
  const worth = (c: string) => room.worth?.[c] ?? 1
  const turnStatus = (n: number) => !!texts && [texts.asleep, texts.confused, texts.paralyzed].includes(n)
  const keyOf = (label: string) => room.zones.find(z => z.label.toLowerCase() === label.toLowerCase())?.key
  const zoneName = (key: string) => room.zones.find(z => z.key === key)?.label ?? key
  const sendCounter = (color: string, by: number) => d.send({ do: 'counter', ids: [id], color, by })
  const line = (c: string): CardMenuAction => ({ id: `counter:${c}`, label: counterName(room.cardActions, c), value: String(v.counters[c] ?? 0), keep: true, minus: () => sendCounter(c, -1), plus: () => sendCounter(c, 1) })
  const parts = (b: Button): Play[] => [b.do ?? []].flat()
  // Rule options: ATTACK, PLAY or ACTIVATE, in that order. The others of them stay in More, with their own words.
  const refs = (kind: 'play' | 'activate' | 'attack', list: ActionReference[] = []): CardMenuAction[] => list.map((r): CardMenuAction => ({ id: `ref:${kind}:${JSON.stringify(r.command ?? r.button?.do ?? r.label)}`, label: r.label, cost: r.cost, damage: r.damage, text: r.text, run: () => { if (r.command) d.send(r.command); else if (r.button) d.press(r.button) } }))
  const plays = refs('play', av?.play), acts = refs('activate', av?.activate), attacks = refs('attack', av?.attack)
  const primary: PrimaryAction | null = attacks.length ? { kind: 'attack', label: 'ATTACK', options: attacks } : plays.length ? { kind: 'play', label: 'PLAY', options: plays } : acts.length ? { kind: 'activate', label: 'ACTIVATE', options: acts } : null
  const other = [...plays, ...acts, ...attacks].filter(e => !primary?.options.includes(e))
  // A plugin button that a rule option does the same as is left out: the option stands for it.
  const stood = new Set([...(av?.play ?? []), ...(av?.activate ?? []), ...(av?.attack ?? [])].flatMap(r => (r.button ? [JSON.stringify(r.button.do ?? null)] : [])))
  // What a part of a button does. Those that are not counted here go to More.
  const kindOf = (p: Play): 'damage' | 'status' | 'move' | 'attack' | 'ability' | 'more' => 'counter' in p ? (dmg && p.counter === dmg && !p.toggle ? 'damage' : 'status') : 'turn' in p ? (turnStatus(p.turn) ? 'status' : 'move') : 'run' in p ? (p.run === '/attack' ? 'attack' : p.run === '/retreat' ? 'move' : 'more') : 'use' in p ? 'ability' : MOVES.some(k => k in p) ? 'move' : 'more'
  const part = (b: Button) => parts(b).find(p => kindOf(p) !== 'more')
  // The id of a movement: the same for the same zone and end, flip, tap or attach pick, so that the plugin's and the generic one are one.
  const moveId = (b: Button, p: Play): string | null => {
    if ('flip' in p) return 'flip'
    if ('turn' in p) return 'tap'
    if ('place' in p) return v.on ? 'attach:null' : `place:${p.place}:${p.down ? 'down' : p.tapped ? 'tapped' : 'up'}`
    if ('attach' in p) return `attach:${p.attach}`
    if ('evolve' in p) return `evolve:${(b as { target?: string }).target ?? p.evolve}`
    if ('devolve' in p) return 'devolve'
    if ('to' in p) { const key = keyOf(p.to); return key ? `zone:${key}:${p.at ?? 'top'}` : null }
    if ('replace' in p) { const key = keyOf(p.replace); return key ? `replace:${key}` : null }
    if ('switch' in p) return `switch:${p.switch}`
    if ('turnup' in p) return `turnup:${p.turnup.join('+')}`
    return 'retreat'
  }
  const status: CardMenuAction[] = [], damage: CardMenuAction[] = [], movement: CardMenuAction[] = [], extra: CardMenuAction[] = [], information: CardMenuAction[] = []
  const toggled = new Set<string>(), lined = new Set<string>(), inStatus = new Set<string>(), steps = new Set<number>()
  for (const b of buttons) {
    if (stood.has(JSON.stringify(b.do ?? null))) continue
    const p = part(b), k = p ? kindOf(p) : 'more', go = () => d.press(b), fallback = { id: `do:${JSON.stringify(b.do ?? null)}`, label: b.label, run: go }
    if (p && 'counter' in p) {
      if (p.toggle) { toggled.add(p.counter); add(status, { id: `counter:${p.counter}:toggle`, label: b.label, on: !!v.counters[p.counter], keep: true, run: go }) }
      else if (p.counter === dmg) steps.add(Math.abs(p.by ?? 1))
      else lined.add(p.counter)
    } else if (p && 'turn' in p && turnStatus(p.turn)) add(status, { id: `turn:${p.turn}`, label: b.label, on: v.turn === p.turn, keep: true, run: go })
    else if (k === 'move' && p) { const mid = moveId(b, p); if (mid) add(movement, { id: mid, label: b.label, run: go }); else add(extra, fallback) }
    // Attacks and abilities are in the rule options already: their buttons stay in More only when no option is left.
    else if (k === 'attack' || k === 'ability') { if (!(k === 'attack' ? av?.attack : av?.activate)?.length) add(extra, fallback) }
    else add(extra, fallback)
  }
  // Damage: the plugin's +n and −n by step, as a line each, with the first one showing the damage. Minus never goes below 0.
  if (dmg && steps.size) {
    const w = worth(dmg), total = (v.counters[dmg] ?? 0) * w, limit = ours?.limit && v.front?.limit ? `/${v.front.limit}` : ''
    ;[...steps].sort((a, b) => a - b).forEach((n, i) => add(damage, { id: `counter:${dmg}:${n}`, label: i ? `± ${n * w}` : ours?.limit?.label ?? 'Damage', keep: true, ...(i ? {} : { value: `${total}${limit}` }), minus: () => { const c = v.counters[dmg] ?? 0; d.send(c >= n ? { do: 'counter', ids: [id], color: dmg, by: -n } : { do: 'counter', ids: [id], color: dmg, set: 0 }) }, plus: () => sendCounter(dmg, n) }))
  }
  if (table) {
    if (!ours) for (const a of room.cardActions) if (a.kind === 'ADDCOUNTER') lined.add(a.color ?? 'white')
    // Counters: the plugin's and those on the card, but not damage nor the switches above.
    for (const c of [...lined, ...Object.keys(v.counters).filter(c => v.counters[c] > 0)]) if (c !== dmg && !toggled.has(c) && !inStatus.has(c)) { inStatus.add(c); add(status, line(c)) }
    const conds = ours?.conditions ?? [], hit = conds.filter(c => (v.counters[c] ?? 0) > 0), asleep = !!texts && v.turn > 0
    if ((texts || conds.length) && (hit.length || asleep)) add(status, { id: 'clear:status', label: 'Clear Status', keep: true, run: () => { hit.forEach(c => d.send({ do: 'counter', ids: [id], color: c, set: 0 })); if (asleep) d.send({ do: 'turn', ids: [id], turn: 0 }) } })
    if (Object.values(v.counters).some(n => n > 0) || v.note || v.turn) add(status, { id: 'clear:all', label: 'Clear All', keep: true, run: () => d.act('CLEARCARD') })
    add(information, { id: 'note', label: v.note ? 'Edit note' : 'Add note', run: () => d.note() }, 'N')
  }
  // Movement: the plugin's own first, then the generic ones.
  const deck = room.deck, discard = room.discard, zone = (key: string, at: 'top' | 'bottom', label: string, shortcut?: string) => add(movement, { id: `zone:${key}:${at}`, label, run: () => d.toPile(key, at) }, shortcut)
  if (table) {
    add(movement, { id: 'flip', label: lackey('TURNOVER', 'Turn over'), run: () => d.act('TURNOVER') }, 'F')
    // Where turns are conditions, this one is seldom wanted.
    add(texts ? extra : movement, { id: 'tap', label: lackey('MAKERIGHT90DEGREES', 'Tap / untap'), run: () => d.act('MAKERIGHT90DEGREES') }, 'T')
    add(movement, { id: 'attach:pick', label: 'Attach to a card…', run: () => d.attach() }, 'A')
    if (v.on) add(movement, { id: 'attach:null', label: 'Take it off', run: () => d.send({ do: 'attach', ids: [id], to: null }) })
    zone(HAND, 'top', 'To hand', 'H')
  } else {
    add(movement, { id: 'place:free:down', label: 'Face down on a free place', run: () => d.faceDown() })
    if (!ours) add(movement, { id: 'place:free:up', label: 'Play', run: () => d.faceUp() })
  }
  if (discard) zone(discard, 'top', `To ${zoneName(discard)}`, table ? 'X' : undefined)
  if (deck) { zone(deck, 'top', `To the top of ${zoneName(deck)}`); zone(deck, 'bottom', `To the bottom of ${zoneName(deck)}`) }
  const another = room.zones.filter(z => z.key !== HAND && z.key !== discard && z.key !== deck && !seen.has(`zone:${z.key}:top`))
  if (another.length) add(movement, { id: 'zone:other', label: 'Another zone…', items: another.map((z): CardMenuAction => ({ id: `zone:${z.key}:top`, label: `To ${z.shared ? `the ${z.label.toLowerCase()}` : z.label}`, run: () => d.toPile(z.key, 'top') })) })
  // At most seven movements; the least important go to More.
  const overflow = movement.splice(7)
  if (table) {
    // Rotation, the other kinds Lackey has, and what the card shows.
    for (const [kind, fallback] of TURNS) add(extra, { id: `act:${kind}`, label: lackey(kind, fallback), run: () => d.act(kind) })
    for (const a of room.cardActions) if (!PLACED.has(a.kind)) add(extra, { id: `act:${a.kind}${a.color ? `:${a.color}` : ''}`, label: a.label, run: () => d.act(a.kind, a.color) })
    parseScripts(v.front?.script).forEach((sc, i) => add(extra, { id: `script:${i}`, label: sc.label, run: () => d.run(sc.line) }))
    if (!v.front && room.peek) add(extra, { id: 'peek', label: 'Look at it (others are told)', run: () => d.send({ do: 'peek', id }) })
    const showTo = (to: number | null) => d.send({ do: 'show', ids: [id], to })
    add(extra, { id: 'show', label: 'Show to…', items: [{ id: 'show:all', label: 'Everybody', run: () => showTo(null) }, ...others.map((p): CardMenuAction => ({ id: `show:${p.seat}`, label: p.name, run: () => showTo(p.seat) }))] })
    const shown = new Set([...inStatus, ...toggled, ...(dmg ? [dmg] : [])]), others_ = [...new Set([...COLORS, ...room.cardActions.flatMap(a => (a.color ? [a.color] : []))])].filter(c => !shown.has(c))
    if (others_.length) add(extra, { id: 'other', label: 'Counters in other colours…', items: others_.map((c): CardMenuAction => ({ id: `other:${c}`, label: cap(counterName(room.cardActions, c)), value: String(v.counters[c] ?? 0), keep: true, minus: () => sendCounter(c, -1), plus: () => sendCounter(c, 1) })) })
    add(extra, { id: 'set', label: 'Set counters to…', items: COLORS.map((c): CardMenuAction => ({ id: `set:${c}`, label: cap(c), run: () => d.setCounter(c) })) })
    add(extra, { id: 'arrow', label: 'Point at it', run: () => d.send({ do: 'arrow', from: { id }, to: { id } }) })
    const tax = ours?.tax; if (tax && v.tax !== undefined) add(extra, { id: 'tax', label: tax.label, value: String(v.tax), keep: true, minus: () => d.send({ do: 'tax', ids: [id], by: -tax.by }), plus: () => d.send({ do: 'tax', ids: [id], by: tax.by }) })
  } else add(extra, { id: 'show', label: 'Show this card to…', items: [{ id: 'show:all', label: 'Everybody', run: () => d.send({ do: 'show', ids: [id], to: null }) }, ...others.map((p): CardMenuAction => ({ id: `show:${p.seat}`, label: p.name, run: () => d.send({ do: 'show', ids: [id], to: p.seat }) }))] })
  return { card: id, title: v.front?.name ?? 'Face-down card', primary, information, status, movement, damage, more: [...other, ...overflow, ...extra] }
}
