import { blocks, lines, uncomment, value, yes } from './text.ts'

export interface Stat { label: string; initial: number }
export interface DeckZone { label: string; loadsTo: string | null; shuffle: boolean }
export interface GameZone { label: string; owner: boolean; others: boolean; shared: boolean }
export interface Action {
  label: string; kind: string; button: boolean
  color?: string; x?: number; y?: number
  /** For TRANSFERCARD and anything else a plugin adds. */
  options?: Record<string, string>
}
export interface PluginInfo {
  format: 'xml' | 'legacy'
  globalStats: Stat[]; playerStats: Stat[]; deckZones: DeckZone[]; zones: GameZone[]; phases: string[]
  actions: Action[]; cardActions: Action[]; definitions: Record<string, string>
  warnings: string[]
}

const COLORS = ['black', 'white', 'red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet', 'purple']
const TYPOS: Record<string, string> = { PEREVIOUSTURN: 'PREVIOUSTURN' }
export const KINDS = {
  actions: /^(DRAWCARD|DRAWCARDTOTABLE|FILLHAND|NEXTPHASE|PREVIOUSPHASE|NEXTTURN|PREVIOUSTURN|ROLLD\d+|FLIPCOIN|SPAWNCARD|SPAWNPLAYERICON|TRANSFERCARD|ALLYOURCARDSMAKERIGHT(0|90|180|270)DEGREES)$/,
  cardActions: /^(TURNOVER|PEEKATFACEDOWNCARD|MAKERIGHT(0|90|180|270)DEGREES|EDITNOTE|CLEARCARD|CHANGEOWNER|ADDCOUNTER|REMOVECOUNTER|SETCOUNTER|HOVER|CLONE|TOGGLETURNALLIMMUNITY)$/,
}
const number = (s: string | undefined) => { const n = parseFloat(s ?? ''); return Number.isFinite(n) ? n : undefined }

function action(list: 'actions' | 'cardActions', a: Action, warnings: string[]): Action {
  a.kind = a.kind.toUpperCase().trim()
  a.kind = TYPOS[a.kind] ?? a.kind
  if (/^TRANSFERCARD\d+$/.test(a.kind)) a.kind = 'TRANSFERCARD'
  // ADDCOUNTERGREEN and ADDCOUNTER with a colour are the same thing.
  const m = /^(ADD|REMOVE|SET)COUNTER([A-Z]+)$/.exec(a.kind)
  if (m && COLORS.includes(m[2].toLowerCase())) { a.kind = `${m[1]}COUNTER`; a.color = m[2].toLowerCase() }
  a.color = a.color?.toLowerCase()
  if (!KINDS[list].test(a.kind)) warnings.push(`"${a.label}" uses ${a.kind || 'no function'}, which is not known`)
  for (const k of ['color', 'x', 'y', 'options'] as const) if (a[k] === undefined) delete a[k]
  return a
}
/** A deck zone without a (valid) target goes to the game zone with the same name. */
function target(label: string, wanted: string | undefined, zones: GameZone[], warnings: string[]): string | null {
  const find = (n: string | undefined) => zones.find(z => z.label.toLowerCase() === n?.toLowerCase())?.label
  if (wanted && !find(wanted)) warnings.push(`deck zone "${label}" loads to "${wanted}", which does not exist`)
  return find(wanted) ?? find(label) ?? null
}

export function parsePluginInfo(text: string): PluginInfo {
  const s = uncomment(text)
  const info = /<(gamezone|deckzone|plugin)\b/i.test(s) ? xml(s) : legacy(s)
  // A part of the deck without a place in the game, such as "Starting Company", gets a pile that only its owner sees. Otherwise its cards would be lost.
  for (const d of info.deckZones) if (!d.loadsTo) { if (!info.zones.some(z => z.label === d.label)) info.zones.push({ label: d.label, owner: true, others: false, shared: false }); d.loadsTo = d.label }
  if (!info.zones.length) throw new Error('plugininfo.txt defines no game zones')
  return info
}

function xml(s: string): PluginInfo {
  const warnings: string[] = []
  const all = (tag: string) => blocks(s, tag).map(b => b.body), label = (b: string) => value(b, 'label') ?? ''
  const stats = (tag: string) => all(tag).map(b => ({ label: label(b), initial: number(value(b, 'initialvalue')) ?? 0 }))
  const zones = all('gamezone').map((b): GameZone => {
    const shared = yes(value(b, 'isshared'))
    return { label: label(b), owner: yes(value(b, 'visibletoowner')), others: yes(value(b, 'visibletoothers')), shared }
  })
  // Several plugins leave an empty template behind.
  const actions = (tag: string, list: 'actions' | 'cardActions') => all(tag).filter(b => value(b, 'kind') || label(b)).map(b => {
    const options: Record<string, string> = {}
    for (const t of ['sourceowner', 'sourcegamezone', 'sourceposition', 'destinationowner', 'destinationgamezone', 'destinationposition', 'handsize', 'cantfillmsg', 'textoverimagecolor']) {
      const v = value(b, t); if (v !== undefined) options[t] = v.split('<')[0].trim() // Some close it with the wrong tag.
    }
    // A misnamed tag that Magic itself uses.
    options.sourcegamezone ??= value(b, 'sourcezone')!
    if (options.sourcegamezone === undefined) delete options.sourcegamezone
    return action(list, {
      label: label(b), kind: value(b, 'kind') ?? '', button: yes(value(b, 'includeasbutton')), color: value(b, 'color'),
      x: number(value(b, 'PositionX')), y: number(value(b, 'PositionY')), options: Object.keys(options).length ? options : undefined,
    }, warnings)
  })
  return {
    format: 'xml', globalStats: stats('globalstat'), playerStats: stats('playerstat'), zones,
    deckZones: all('deckzone').map(b => ({ label: label(b), loadsTo: target(label(b), value(b, 'gamezonetoloadto'), zones, warnings), shuffle: yes(value(b, 'shuffle')) })),
    phases: all('phase').map(label), actions: actions('generalfunction', 'actions'), cardActions: actions('cardfunction', 'cardActions'),
    // A definition without a value means yes.
    definitions: Object.fromEntries(all('definition').map(b => [(value(b, 'kind') ?? '').toUpperCase(), value(b, 'value') ?? 'yes'])), warnings,
  }
}

/** The old format: `KEY3:"Label"<tab>value…` */
function legacy(s: string): PluginInfo {
  const warnings: string[] = [], got = new Map<string, string[][]>(), definitions: Record<string, string> = {}
  const LISTS = ['GLOBALSTAT', 'PLAYERSTAT', 'SUPERZONE', 'ZONE', 'PHASE', 'GENERALFUNCTION', 'CARDFUNCTION', 'COLUMN', 'CARDBACK']
  for (const l of lines(s)) {
    const m = /^\s*([A-Z]+?)(\d*)\s*:\s*(.*)$/i.exec(l); if (!m) continue
    const parts = [...m[3].matchAll(/"([^"]*)"|(\S+)/g)].map(p => p[1] ?? p[2]), key = m[1].toUpperCase()
    if (m[2] && LISTS.includes(key)) got.set(key, [...got.get(key) ?? [], parts]); else definitions[key + m[2]] = parts[0] ?? 'yes'
  }
  const of = (k: string) => got.get(k) ?? [], stats = (k: string) => of(k).map(p => ({ label: p[0], initial: number(p[1]) ?? 0 }))
  const zones = of('ZONE').map((p): GameZone => ({ label: p[0], owner: yes(p[1]), others: yes(p[2]), shared: false }))
  const actions = (k: string, list: 'actions' | 'cardActions') => of(k).map(p => action(list, {
    kind: p[0], label: p[1] ?? p[0], button: yes(p[2]), ...(list === 'cardActions' ? { x: number(p[3]), y: number(p[4]) } : {}),
    options: p[0].startsWith('TRANSFERCARD') ? { legacy: p.slice(3).join(' ') } : undefined,
  }, warnings))
  return {
    format: 'legacy', globalStats: stats('GLOBALSTAT'), playerStats: stats('PLAYERSTAT'), zones,
    deckZones: of('SUPERZONE').map(p => ({ label: p[0], loadsTo: target(p[0], undefined, zones, warnings), shuffle: /^(deck|library)$/i.test(p[0]) })),
    phases: of('PHASE').map(p => p[0]), actions: actions('GENERALFUNCTION', 'actions'), cardActions: actions('CARDFUNCTION', 'cardActions'), definitions, warnings,
  }
}
