import type { Action } from './lackey/plugininfo.ts'
import { blocks, unescape, value, yes } from './lackey/text.ts'
import type { Proposal, RoomInfo, ToServer } from './messages.ts'
import { TABLE } from './zones.ts'

export const COLORS = ['white', 'red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet', 'purple', 'black']
const SHORT: Record<string, string> = { w: 'white', r: 'red', o: 'orange', y: 'yellow', g: 'green', b: 'blue', i: 'indigo', v: 'violet', p: 'purple', k: 'black' }

/** Things only this player's own window does. */
export type Local = { local: 'clear' | 'home' | 'beep' | 'spawn' | 'packs' | 'fullscreen' | 'hide-log' }
export interface Context {
  room: Pick<RoomInfo, 'zones' | 'deck' | 'actions' | 'cardActions' | 'stats' | 'globals'>
  /** The cards a command is about: the card with the script, or the selected ones. */
  ids: string[]
  me: number
  /** Free places on the player's mat. */
  spots(n: number): { x: number; z: number }[]
}
type Step = ToServer | Local
const ELSEWHERE: Record<string, string> = {
  get: 'Files cannot be fetched from other players', getdeck: 'Files cannot be fetched from other players', getscreen: 'Screens of other players cannot be seen', send: 'Files cannot be sent', senddeck: 'Files cannot be sent',
  delete: 'Files cannot be deleted from here', mkdir: 'Files cannot be changed from here', download: 'Pictures are downloaded by themselves', dl: 'Pictures are downloaded by themselves', updateallimages: 'Use "Download all" in the Library',
  loadplaymat: 'Choose your playmat under "You"', loadzonemat: 'Choose your playmat under "You"', playmatsync: 'Everybody sees your playmat already', ps: 'Everybody sees your playmat already',
  save: 'The table is saved after every action', load: 'Tables are saved by themselves. Find yours on the start page', host: 'Open tables on the start page', join: 'Open the link of a table to join it',
  exit: 'Just close the page', quit: 'Just close the page', spectate: 'Leave the table under "You", then open its link again to watch',
  copyzonetodeckeditor: 'Use the deck editor in the Library', copyzonetocardpool: 'Use the deck editor in the Library',
}
const count = (s: string | undefined, or = 1) => (s ? Math.max(1, Math.min(200, Number(s))) : or)

/** One command, without the leading slash. Returns a text when it cannot be done. */
function one(c: string, x: Context): Step[] | string {
  let m: RegExpExecArray | null
  const is = (r: RegExp) => (m = r.exec(c)), own = x.room.zones.filter(z => !z.shared), propose = (what: Proposal): Step[] => [{ do: 'propose', what }]
  const cards = (f: (ids: string[]) => Step): Step[] | string => (x.ids.length ? [f(x.ids)] : 'Select a card first')
  /** Lackey counts zones from 0 in some commands and from 1 in others; names always work. */
  const zone = (s: string, from: 0 | 1) => (/^\d+$/.test(s) ? own[Number(s) - from] : own.find(z => z.label.toLowerCase() === s.toLowerCase()) ?? x.room.zones.find(z => z.label.toLowerCase() === s.toLowerCase()))?.key

  if (is(/^(?:say|s) +(.+)$/i)) return [{ do: 'say', text: m![1] }]
  if (is(/^tts +(.+)$/i)) return [{ do: 'say', text: m![1], aloud: true }]
  if (/^tts$/i.test(c)) return 'Write what to read aloud, such as /tts Hello'
  if (is(/^(?:whisper|w|tell|t) +(\d+) +(.+)$/i)) return [{ do: 'whisper', to: Number(m![1]) - 1, text: m![2] }]
  if (is(/^secret +(.+)$/i)) return [{ do: 'secret', text: m![1] }]
  if (/^reveal$/i.test(c)) return [{ do: 'reveal' }]
  if (is(/^d(?:raw)? *(\d*)$/i)) return [{ do: 'draw', n: count(m![1]) }]
  if (is(/^(?:roll|r) *d *(\d+)(?: +(\d+))?$/i)) return Number(m![1]) < 2 || Number(m![1]) > 1e6 ? 'There is no such die' : [{ do: 'roll', sides: Number(m![1]), n: count(m![2]) }]
  if (is(/^(?:roll|r) *(\d*)$/i)) return [{ do: 'roll', sides: 6, n: count(m![1]) }]
  if (is(/^flip *(\d*)$/i)) return [{ do: 'roll', sides: 2, n: count(m![1]) }]
  if (is(/^rand(?:om)? *(-?\d+) *, *(-?\d+)(?: +(\d+))?$/i)) return [{ do: 'random', low: Number(m![1]), high: Number(m![2]), n: count(m![3]) }]
  if (/^(playerchoose|pc)$/i.test(c)) return [{ do: 'pick' }]
  if (/^(nextturn|nt)$/i.test(c)) return [{ do: 'turnto', by: 1 }]
  if (/^(previousturn|prevturn|pt)$/i.test(c)) return [{ do: 'turnto', by: -1 }]
  if (is(/^(?:setturn|turnset) *(\d+)$/i)) return [{ do: 'turnto', n: Number(m![1]) }]
  if (is(/^(out|in)(?: +(\d+))?$/i)) return [{ do: 'out', on: m![1].toLowerCase() === 'out', ...(m![2] ? { seat: Number(m![2]) - 1 } : {}) }]
  if (/^allow$/i.test(c)) return [{ do: 'allow' }]
  if (/^attack$/i.test(c)) return [{ do: 'attack' }]
  if (/^retreat$/i.test(c)) return [{ do: 'retreat' }]
  if (/^ability$/i.test(c)) return [{ do: 'ability' }]
  if (/^(nextphase|np)$/i.test(c)) return [{ do: 'phase', by: 1 }]
  if (/^(previousphase|prevphase|pp)$/i.test(c)) return [{ do: 'phase', by: -1 }]
  if (is(/^(?:setphase|phaseset) *(\d+)$/i)) return [{ do: 'phase', n: Number(m![1]) }]
  if (is(/^(?:p(?:layer)? *(\d+)?) *(?:s(?:tat)? *(\d+))? *([=+*-]) *(-?\d+)$/i)) return [{ do: 'stat', ...(m![1] ? { seat: Number(m![1]) - 1 } : {}), index: count(m![2]) - 1, op: m![3] as '=', n: Number(m![4]) }]
  if (is(/^g(?:lobal)? *(\d+)? *([=+*-]) *(-?\d+)$/i)) return [{ do: 'global', index: count(m![1]) - 1, op: m![2] as '=', n: Number(m![3]) }]
  if (is(/^([=+*-]) *(-?\d+)$/)) return [{ do: x.room.globals.length ? 'global' : 'stat', index: 0, op: m![1] as '=', n: Number(m![2]) }]
  if (/^(shufflealldecks|sod)$/i.test(c)) return propose('shuffle-all')
  if (is(/^shuffle(?: *(\d+)| +(.+))?$/i)) { const z = m![1] || m![2] ? zone(m![1] ?? m![2], 1) : x.room.deck; return z ? [{ do: 'shuffle', zone: z }] : 'There is no such zone' }
  if (is(/^shuffleseat +(\d+)(?: +(.+))?$/i)) { if (Number(m![1]) - 1 !== x.me) return 'You can only shuffle your own zones'; const z = m![2] ? zone(m![2], 1) : x.room.deck; return z ? [{ do: 'shuffle', zone: z }] : 'There is no such zone' }
  if (is(/^vp(\d+)([pa])t?(\d+)$/i)) { const z = zone(m![1], 0), n = count(m![3]); return !z ? 'There is no such zone' : m![2].toLowerCase() === 'p' ? [{ do: 'browse', zone: z, n }] : [{ do: 'show', zone: z, n, to: null }] }
  if (/^(addpack|ap)$/i.test(c)) return [{ local: 'packs' }]
  if (/^spawn$/i.test(c)) return [{ local: 'spawn' }]
  if (is(/^spawn(?:x(\d+|x))? +(.+)$/i)) { const n = Math.min(50, count(/^\d+$/.test(m![1] ?? '') ? m![1] : undefined)); return [{ do: 'spawn', name: unescape(m![2]).trim(), at: x.spots(n) }] }
  if (is(/^c(?:ard)?f(?:unction)? *(\d+)$/i) || is(/^c *(\d+)$/i)) { const a = x.room.cardActions[Number(m![1]) - 1]; return a ? cardAction(a, x) : 'There is no such card function' }
  if (is(/^f(?:unction)? *(\d+)$/i)) { const a = x.room.actions[Number(m![1]) - 1]; return a ? action(a, x) : 'There is no such function' }
  if (/^(exchangeclockwise|ecw)$/i.test(c)) return propose('swap-clockwise')
  if (/^(exchangecounterclockwise|eccw)$/i.test(c)) return propose('swap-counterclockwise')
  if (/^(cleartable|ct)$/i.test(c)) return propose('clear-table')
  if (/^(newgame|new)$/i.test(c)) return propose('new-game')
  if (/^(erase|clear)(drawing|marks|marking|arrows)$/i.test(c)) return [{ do: 'erase' }]
  if (/^(hiddenmode|hm)$/i.test(c)) return [{ do: 'hide' }]
  if (/^ch$/i.test(c)) return cards(ids => ({ do: 'mark', ids, what: 'hover', on: true }))
  if (/^ci$/i.test(c)) return cards(ids => ({ do: 'mark', ids, what: 'still', on: true }))
  if (is(/^cr(0|90|180|270)$/i)) return cards(ids => ({ do: 'turn', ids, turn: Number(m![1]) / 90 }))
  if (is(/^cc([a-z]+) *([=+-]) *(\d+)$/i)) {
    const w = m![1].toLowerCase(), color = COLORS.includes(w) ? w : SHORT[w], n = Math.min(9999, Number(m![3])); if (!color) return 'There is no counter of that colour'
    return cards(ids => (m![2] === '=' ? { do: 'counter', ids, color, set: n } : { do: 'counter', ids, color, by: m![2] === '-' ? -n : n }))
  }
  if (/^clear$/i.test(c)) return [{ local: 'clear' }]
  if (/^(pancenter|zoom *\d*%?|z *\d*%?)$/i.test(c)) return [{ local: 'home' }]
  if (/^beep$/i.test(c)) return [{ local: 'beep' }]
  if (/^(fullscreen|fs)$/i.test(c)) return [{ local: 'fullscreen' }]
  const word = c.split(/\s/)[0].toLowerCase()
  return Object.hasOwn(ELSEWHERE, word) ? ELSEWHERE[word] : `There is no command /${word}`
}

export interface Result { steps: Step[]; errors: string[] }
/** What a player typed: a message, or commands joined by `;`. */
export function parseLine(line: string, x: Context): Result {
  const out: Result = { steps: [], errors: [] }, text = line.trim()
  if (!text) return out
  if (!text.startsWith('/')) { out.steps.push({ do: 'say', text }); return out }
  for (const part of text.split(/;\s*(?=\/)/)) { const r = one(part.trim().replace(/^\//, '').replace(/;$/, ''), x); if (typeof r === 'string') out.errors.push(r); else out.steps.push(...r) }
  return out
}

export interface Script { label: string; line: string; /** Runs by itself when the card is played. */ auto: boolean }
/** The scripts of a card: labelled ones, or only a command, which belongs to playing the card. */
const slash = (line: string) => (line.startsWith('/') ? line : `/${line}`)
export function parseScripts(text: string | undefined): Script[] {
  if (!text?.trim()) return []
  if (!/<s>/i.test(text)) return [{ label: 'Card script', line: slash(unescape(text.trim())), auto: true }]
  return blocks(text, 's').flatMap(b => { const line = value(b.body, 'f'); return line ? [{ label: value(b.body, 'l') || line, line: slash(line), auto: yes(value(b.body, 'a')) }] : [] })
}

/** A button of the plugin that is not about a card. */
export function action(a: Action, x: Context): Step[] | string {
  const k = a.kind, o = a.options ?? {}, all = /^ALLYOURCARDSMAKERIGHT(\d+)DEGREES$/.exec(k), die = /^ROLLD(\d+)$/.exec(k)
  if (all) return [{ do: 'all', turn: Number(all[1]) / 90 }]
  if (die) return [{ do: 'roll', sides: Number(die[1]), n: 1 }]
  switch (k) {
    case 'DRAWCARD': return [{ do: 'draw', n: 1 }]
    case 'DRAWCARDTOTABLE': return [{ do: 'transfer', from: x.room.deck, pick: 'top', to: TABLE, at: 'top', up: true, spots: x.spots(1) }]
    case 'FILLHAND': return [{ do: 'fill', n: count(o.handsize, 7) }]
    case 'NEXTPHASE': return [{ do: 'phase', by: 1 }]
    case 'PREVIOUSPHASE': return [{ do: 'phase', by: -1 }]
    case 'NEXTTURN': return [{ do: 'turnto', by: 1 }]
    case 'PREVIOUSTURN': return [{ do: 'turnto', by: -1 }]
    case 'FLIPCOIN': return [{ do: 'roll', sides: 2, n: 1 }]
    case 'SPAWNCARD': return [{ local: 'spawn' }]
    case 'TRANSFERCARD': {
      const find = (label: string | undefined, shared: boolean) => { const l = label?.toLowerCase(), z = x.room.zones; return (z.find(q => q.shared === shared && q.label.toLowerCase() === l) ?? z.find(q => q.label.toLowerCase() === l))?.key }
      let from = find(o.sourcegamezone, /shared/i.test(o.sourceowner ?? '')), to: string | undefined, end = (o.destinationposition ?? 'top').toLowerCase(), pick = (o.sourceposition ?? 'top').toLowerCase()
      // Some plugins write the zone where the owner belongs.
      to = /table/i.test(o.destinationowner ?? '') ? TABLE : find(o.destinationgamezone ?? o.destinationowner, /shared/i.test(o.destinationowner ?? ''))
      if (o.legacy) { // player, zone, T/B/R, player, zone, T/B/U/D; a zone below 0 is the table.
        const [, z1, p1, , z2, p2] = o.legacy.split(/\s+/), own = x.room.zones.filter(z => !z.shared); from = own[Number(z1)]?.key; to = Number(z2) < 0 ? TABLE : own[Number(z2)]?.key
        pick = ({ B: 'bottom', R: 'random' } as Record<string, string>)[p1] ?? 'top'; end = p2 === 'B' ? 'bottom' : p2 === 'D' ? 'facedown' : 'top'
      }
      if (!from || !to) return `"${a.label}" names a zone that this game does not have`
      return [{ do: 'transfer', from, pick: pick === 'bottom' || pick === 'random' ? pick : 'top', to, at: end === 'bottom' ? 'bottom' : 'top', up: end !== 'facedown', ...(to === TABLE ? { spots: x.spots(1) } : {}) }]
    }
    default: return `"${a.label}" is not supported`
  }
}
/** What the plugin calls a counter: "Poison" for "Add Poison", "Green" for "Green +1". */
export function counterName(actions: Action[], color: string) {
  const a = actions.find(q => q.kind === 'ADDCOUNTER' && (q.color ?? 'white') === color)
  return a?.label.replace(/^add\s+(?=\S)/i, '').replace(/\s*\+\d+$/, '').trim() || color.replace(/^./, c => c.toUpperCase())
}
/** A button of the plugin that works on cards. */
export function cardAction(a: Action, x: Context): Step[] | string {
  const { ids } = x, turn = /^MAKERIGHT(\d+)DEGREES$/.exec(a.kind); if (!ids.length) return 'Select a card first'
  if (turn) return [{ do: 'turn', ids, turn: Number(turn[1]) / 90 }]
  const color = a.color && COLORS.includes(a.color) ? a.color : 'white'
  switch (a.kind) {
    case 'TURNOVER': return [{ do: 'flip', ids }]
    case 'PEEKATFACEDOWNCARD': return [{ do: 'peek', id: ids[0] }]
    case 'CLEARCARD': return [{ do: 'clear', ids }]
    case 'CHANGEOWNER': return [{ do: 'control', ids }]
    case 'ADDCOUNTER': return [{ do: 'counter', ids, color, by: 1 }]
    case 'REMOVECOUNTER': return [{ do: 'counter', ids, color, by: -1 }]
    case 'HOVER': return [{ do: 'mark', ids, what: 'hover' }]
    case 'TOGGLETURNALLIMMUNITY': return [{ do: 'mark', ids, what: 'still' }]
    case 'CLONE': return [{ do: 'clone', ids, at: x.spots(ids.length) }]
    default: return `"${a.label}" is not supported`
  }
}
