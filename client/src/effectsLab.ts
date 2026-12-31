import { DoubleSide, MathUtils, Mesh, MeshBasicMaterial, PCFShadowMap, PerspectiveCamera, PlaneGeometry, Quaternion, Texture, Vector3, WebGLRenderer } from 'three'
import { CARD_H, CARD_W, seats as makeSeats } from '../../shared/layout.ts'
import type { Ours } from '../../shared/ours.ts'
import { ATTACK_KEYS, EFFECT_KEYS, MOVE_KEYS, type RegistryKey, type BattleOutcome, type BattlePlace, type Condition } from '../../shared/battle.ts'
import type { ActionCue } from '../../shared/messages.ts'
import type { CardFront, CardView, SpritePair } from '../../shared/types.ts'
import { HAND, TABLE, type Zone } from '../../shared/zones.ts'
import { SeatCamera } from './camera.ts'
import { CardSprites } from './cardSprites.ts'
import { CardTable } from './cards.ts'
import { dayAt, hourNow } from './daytime.ts'
import type { CardPose } from './actionCam.ts'
import { animate } from './battle/animations.ts'
import { clone } from './battle/authoring.ts'
import { build, PRESETS } from './battle/catalog.ts'
import { Stage } from './battle/stage.ts'
import type { Cast, Timeline } from './battle/types.ts'
import { AURA, AURAS, type AuraTune, BURNS, BURST, type BurstTune, Effects } from './effects.ts'
import { loadModels } from './models.ts'
import { options } from './options.ts'
import { Room } from './room.ts'
import { loadSurroundings } from './surroundings.ts'
import { loadTexture, paint } from './textures.ts'
import { setGrain } from './wood.ts'

/** A page to try out effects before the game uses them, on its own table: /effects.html while `npx vite` runs. */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
type Kind = 'burn' | 'aura'
const KEYS: Record<Kind, string[]> = { burn: Object.keys(BURNS), aura: Object.keys(AURAS) }
/** Where a marker without a place of its own lies, and when it hits the card. */
const MARKER: [number, number] = [0.18, 0.36], LANDS = 0.275
const SLIDERS: Record<Kind, [key: string, label: string, least: number, most: number][]> = {
  burn: [['amount', 'Amount', 0.2, 3], ['size', 'Size', 0.4, 2.5], ['height', 'Height', 0, 3], ['spread', 'Spread', 0, 3], ['length', 'Length', 0.4, 2.5]],
  aura: [['border', 'Border', 0, 2.5], ['strength', 'Strength', 0.2, 1.6], ['width', 'Width', 0.4, 2.2], ['speed', 'Speed', 0.2, 3], ['settle', 'Seconds until still', 0, 15]],
}
const fresh = (k: Kind): Record<string, number> => ({ ...(k === 'burn' ? BURST : AURA) })
const tunes = Object.fromEntries((['burn', 'aura'] as const).map(k => [k, Object.fromEntries(KEYS[k].map(l => [l, fresh(k)]))])) as Record<Kind, Record<string, Record<string, number>>>
let kind: Kind = 'aura', chosen = KEYS.aura[0], only = false, pace = 1, burning = false, clock = 0, lit = false
// This page is for looking at motion, so it only leaves it out when asked here. Nothing of this is saved.
options.calm = false

// ---- Cards, painted here so that no plugin is needed.
const CARDS: [name: string, hue: number][] = [['Helper', 45], ['Mossling', 105], ['Emberkit', 12], ['Puddlefin', 205], ['Zapling', 52], ['Dreamoth', 300], ['Knucklet', 25], ['Duskpup', 250], ['Boltcap', 200], ['Glimmer', 335], ['Wyrmlet', 35], ['Plumpet', 60]]
const url = async (draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = 630; c.height = 880; draw(c.getContext('2d')!); return URL.createObjectURL(await new Promise<Blob>(ok => c.toBlob(b => ok(b!)))) }
const fronts: CardFront[] = await Promise.all(CARDS.map(async ([name, hue]) => ({ name, text: '', url: await url(g => {
  g.fillStyle = `hsl(${hue} 30% 82%)`; g.fillRect(0, 0, 630, 880); g.fillStyle = `hsl(${hue} 38% 62%)`; g.fillRect(28, 28, 574, 824)
  const sky = g.createLinearGradient(0, 110, 0, 480); sky.addColorStop(0, `hsl(${hue} 55% 78%)`); sky.addColorStop(1, `hsl(${hue + 30} 45% 48%)`); g.fillStyle = sky; g.fillRect(56, 108, 518, 372)
  g.fillStyle = `hsl(${hue} 50% 32%)`; g.beginPath(); g.ellipse(315, 355, 118, 98, 0, 0, 7); g.fill(); for (const x of [232, 398]) { g.beginPath(); g.ellipse(x, 252, 30, 56, x < 315 ? -0.35 : 0.35, 0, 7); g.fill() }
  for (const x of [272, 358]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x, 335, 23, 0, 7); g.fill(); g.fillStyle = '#1c1c22'; g.beginPath(); g.arc(x + 3, 338, 12, 0, 7); g.fill() }
  g.fillStyle = '#20232a'; g.font = '600 46px Georgia'; g.fillText(name, 58, 86); g.fillStyle = `hsl(${hue} 30% 90%)`; g.fillRect(56, 510, 518, 300); g.fillStyle = '#4a4d55'; for (const [i, w] of [420, 460, 300, 440, 210].entries()) g.fillRect(84, 552 + i * 46, w, 13)
}) })))
const view = (o: Partial<CardView>): CardView => ({ id: '', owner: 0, holder: 0, zone: TABLE, index: 0, faceUp: true, x: 0, z: 0, turn: 0, counters: {}, note: '', hover: false, still: false, on: null, front: null, back: null, ...o })
const shown = () => KEYS[kind].filter(l => !only || l === chosen)
/** Where a card lies: in one row, or in two when there are many. */
const place = (i: number, n: number) => (only ? { x: 0, z: 1.5 } : n > 6 ? { x: (i % 6 - 2.5) * 0.92, z: 0.58 + Math.floor(i / 6) * 1.1 } : { x: (i - (n - 1) / 2) * 1.02, z: 1.5 })
/** What is in the hand: one card of each, or several of the chosen one. */
const held = () => (kind === 'burn' ? [] : only ? Array.from({ length: 4 }, () => chosen) : KEYS.aura)
const views = () => [
  ...shown().map(l => { const i = KEYS[kind].indexOf(l); return view({ id: l, index: i, ...place(i, KEYS[kind].length), front: fronts[i], counters: burning ? { red: 1 } : {} }) }),
  ...held().map((l, i) => view({ id: `hand ${i}`, zone: HAND, index: i, front: fronts[KEYS.aura.indexOf(l)] })),
]

// ---- The table, as the game draws it.
await loadModels()
const gl = new WebGLRenderer({ canvas: $<HTMLCanvasElement>('table'), antialias: true, powerPreference: 'high-performance' }); gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; gl.setPixelRatio(Math.min(devicePixelRatio, 2))
const zones: Zone[] = [{ key: HAND, label: 'Hand', owner: true, others: false, shared: false, x: 0, z: 0 }], seats = makeSeats(2), camera = new SeatCamera(seats[0]), room = new Room(zones); room.lay(seats, [{ color: '#3d6f8f', picture: null }, { color: '#8f4a3d', picture: null }])
const back = paint(315, 440, g => { g.fillStyle = '#5b2333'; g.fillRect(0, 0, 315, 440) }), nobody = { p: new Vector3(), q: new Quaternion() }
const cards = new CardTable(room.scene, seats, 0, camera.cam, back, 64, { zones, worth: {}, cardActions: [], ours: { counters: { red: { marker: 'burn' } } } as unknown as Ours }, () => nobody), effects = new Effects(room.scene, cards.cards)
cards.raise = 0.75
loadTexture(new URL('./wood.jpg', import.meta.url).href).then(t => setGrain(t), e => console.warn('wood', e)); loadSurroundings().then(m => room.surround(m), e => console.warn('surroundings', e))

// ---- Battle: the timelines that the game plays, for one action, outcome and seat chosen here. Cards are plain, drawn with their painted fronts.
const FLOWS: RegistryKey[] = ['UNB_009/Radar Eyes', 'SSH_178', 'SSH_165', 'LOT_187', 'SSH_171', 'TWM_143', 'SSH_163', 'RCL_170', 'UNB_176']
const OUTCOMES: [id: string, title: string][] = [['hit', 'Hit'], ['miss', 'Miss'], ['prevented', 'Prevented'], ['zero', 'Zero damage'], ['none', 'No outcome'], ['ko', 'Knocked out'], ['poisoned', 'Poisoned'], ['burned', 'Burned'], ['confused', 'Confused'], ['asleep', 'Asleep'], ['paralyzed', 'Paralyzed'], ['rotated', 'Rotated defender'], ['bench', 'Bench target'], ['cards', 'Cards: deck to hand'], ['cards-revealed', 'Cards: deck to hand (revealed)'], ['cards-discard', 'Cards: discard to hand (revealed)'], ['gather', 'Cards: discard cost then draw'], ['split', 'Cards to hand + attach to host'], ['switch', 'Hit + switch'], ['detach', 'Hit + detach'], ['bench-put', 'Cards: put on Bench'], ['attach', 'Attach cards'], ['evolve', 'Evolve card'], ['recovery', 'Heal and cure'], ['recovery-none', 'Cure without healing'], ['double-hit', 'Hit + self-damage'], ['asleep-only', 'Asleep only (no hit)'], ['bonus', 'Bonus damage (60)'], ['huge', 'Huge damage (300)']]
const DEFAULT_OUTCOME: Partial<Record<RegistryKey, string>> = {
  'PAL_100/Collect': 'cards', 'PAL_101/Scrap Pickup': 'cards-discard', 'SSH_129/Find a Friend': 'cards-revealed', 'PAF_036/Minor Errand-Running': 'cards-revealed',
  'RCL_074/Shining Fingers': 'asleep-only', 'PAR_085/Crushing Blow': 'detach', 'SSH_129/Crunch': 'detach', 'PAF_036/Spin Turn': 'switch',
  'TEU_025/Hydro Tackle': 'double-hit', 'ASR_028/Spacing Out': 'recovery', 'EVS_025/Psybeam': 'confused', 'PGO_023/Ice Beam': 'paralyzed',
  'PAL_105/Gather Materials': 'gather', 'VIV_064/Lunar Blessing': 'recovery', 'TEU_025/Powerful Squall': 'attach', 'PGO_017/Vitality Spring': 'attach',
  'CRZ_141': 'evolve', 'RCL_159': 'recovery-none', 'SVI_175': 'cards-revealed', 'SCR_133': 'split', 'TEF_144': 'bench-put', 'CRE_140': 'cards',
  'PAL_171': 'bench-put', 'PAL_193': 'recovery-none', 'ASR_147': 'cards-revealed', 'CRZ_136': 'cards-discard', 'BST_129': 'cards', 'RCL_156': 'cards', 'GRI_120': 'bench-put',
}
const CONDITION_OF: Record<string, Condition> = { poisoned: 'poisoned', burned: 'burned', confused: 'confused', asleep: 'asleep', paralyzed: 'paralyzed' }
const ALL_BATTLE: RegistryKey[] = [...ATTACK_KEYS, ...EFFECT_KEYS, ...MOVE_KEYS]
const UP = new Vector3(0, 1, 0)
let battle = false, bkey: RegistryKey = ALL_BATTLE[0], boutcome = 'hit', bfar = false, tl: Timeline | null = null, btime = 0, bdone = -1, muteUntil = 0
/** Temporary per-key presets, cloned from the defaults so that no default is ever changed. */
const battleModels = new Map<RegistryKey, Record<string, unknown>>()
const battleModel = (key: RegistryKey): Record<string, unknown> => {
  let model = battleModels.get(key)
  if (!model) { model = clone(PRESETS[key]) as unknown as Record<string, unknown>; battleModels.set(key, model) }
  return model
}
type LeafPath = readonly (string | number)[]
interface Leaf { path: LeafPath; label: string; kind: 'color' | 'number'; value: string | number }
const TIMING_KEY = /(?:Ms|ms)$|rate|Rate|duration|stagger|delay|travel|grow|settle|hold/
function leavesOf(value: unknown, path: LeafPath = [], out: Leaf[] = []): Leaf[] {
  if (Array.isArray(value)) { value.forEach((item, i) => leavesOf(item, [...path, i], out)); return out }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      if (key === 'shared' || key === 'per') continue
      leavesOf(child, [...path, key], out)
    }
    return out
  }
  if (typeof value === 'string' && value.startsWith('#')) out.push({ path, label: path.map((p, i) => i && typeof p === 'number' ? `[${p}]` : String(p)).join('.').replace(/\.\[/g, '['), kind: 'color', value })
  else if (typeof value === 'number' && TIMING_KEY.test(String(path.at(-1)))) out.push({ path, label: path.map((p, i) => i && typeof p === 'number' ? `[${p}]` : String(p)).join('.').replace(/\.\[/g, '['), kind: 'number', value })
  return out
}
function setPath(obj: Record<string, unknown>, path: LeafPath, value: unknown) {
  let cur: Record<string, unknown> | unknown[] = obj
  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i], next = path[i + 1]
    if (cur[key as keyof typeof cur] === undefined || typeof cur[key as keyof typeof cur] !== 'object') (cur as Record<string, unknown>)[key] = typeof next === 'number' ? [] : {}
    cur = cur[key as keyof typeof cur] as Record<string, unknown> | unknown[]
  }
  ;(cur as Record<string, unknown>)[path[path.length - 1]] = value
}
/** Per-part colour and timing overrides for the chosen action, grouped by part. */
function renderBattleOverrides() {
  const host = $('battleOverrides'); host.replaceChildren()
  const leaves = leavesOf(battleModel(bkey)), groups = new Map<string, HTMLElement>()
  for (const leaf of leaves) {
    const top = String(leaf.path[0] ?? 'preset')
    let section = groups.get(top)
    if (!section) {
      const details = document.createElement('details'); details.className = 'part'
      const summary = document.createElement('summary'); summary.textContent = top
      const body = document.createElement('div'); body.className = 'sliders'
      details.append(summary, body); host.append(details); section = body; groups.set(top, section)
    }
    const label = document.createElement('label'), input = document.createElement('input'), output = document.createElement('output')
    label.title = leaf.label; label.append(document.createTextNode(leaf.label.replace(/^[^.]+\.?/, '') || leaf.label))
    const numeric = leaf.kind === 'number'
    if (numeric) {
      input.type = 'number'; input.step = 'any'; input.value = String(leaf.value); output.textContent = ''
      input.onchange = () => {
        const n = input.value.trim() === '' ? Number.NaN : Number(input.value)
        setPath(battleModel(bkey), leaf.path, n); output.textContent = Number.isFinite(n) ? '' : '!'; startBattle()
      }
    } else {
      input.type = 'text'; input.value = String(leaf.value); input.className = 'hex'; output.textContent = ''
      input.onchange = () => {
        const value = input.value.trim()
        setPath(battleModel(bkey), leaf.path, value); output.textContent = /^#[0-9a-fA-F]{6}$/.test(value) ? '' : '!'; startBattle()
      }
    }
    label.append(input, output); section!.append(label)
  }
}
function resetBattleOverrides() { battleModels.delete(bkey); $('battleError').textContent = ''; renderBattleOverrides() }
const tex: Texture[] = await Promise.all(fronts.map(f => loadTexture(f.url)))
const plate = new PlaneGeometry(CARD_W, CARD_H).rotateX(-Math.PI / 2)
const card3 = (t: Texture) => { const m = new Mesh(plate, new MeshBasicMaterial({ map: t, side: DoubleSide })); m.visible = false; room.scene.add(m); return m }
const statics: Record<'src' | 'tgt' | 'bench', Mesh> = { src: card3(tex[0]), tgt: card3(tex[1]), bench: card3(tex[2]) }
const moving: Mesh[] = []
const stage = new Stage(room.scene, effects)

/** The same cast the game builds: the source in front of its seat, the defender across the mat, and the Bench card to one side. */
function battleCast(key: RegistryKey, outcome: string, far: boolean) {
  const yaw = far ? Math.PI : 0, turn = outcome === 'rotated' ? 1 : 0
  const seat = (x: number, z: number) => new Vector3(x * Math.cos(yaw) + z * Math.sin(yaw), 0.01, -x * Math.sin(yaw) + z * Math.cos(yaw))
  const pose = (x: number, z: number, t: number): CardPose => ({ p: seat(x, z), q: new Quaternion().setFromAxisAngle(UP, yaw + t * Math.PI / 2), s: 1 })
  const poses = { src: pose(0, 1.5, 0), tgt: pose(0, -1.5, turn), bench: pose(2, -1.5, 0) }
  const place = (id: 'src' | 'tgt' | 'bench', n: number): BattlePlace => ({ at: 'card', id, seat: 0, x: poses[id].p.x, z: poses[id].p.z, turn: 0, front: fronts[n] })
  const at = (p: BattlePlace): CardPose => {
    if (p.at === 'card') return poses[p.id as 'src' | 'tgt' | 'bench'] ?? poses.src
    const [x, z] = p.zone === 'deck' ? [-3, 0] : p.zone === 'discard' ? [3, -1] : p.zone === 'hand' ? [3, 0.8] : [3, 1.8]
    return pose(x, z, 0)
  }
  const src = place('src', 0), tgt = place('tgt', 1), bench = place('bench', 2)
  const zone = (name: string, seat = 0): BattlePlace => ({ at: 'zone', seat, zone: name })
  const hit = (target: BattlePlace, damage: number, prevented?: true): BattleOutcome => ({ what: 'hit', target, damage, prevented })
  const plain: Record<string, BattleOutcome[]> = { hit: [hit(tgt, 30)], miss: [hit(tgt, 30)], prevented: [hit(tgt, 0, true)], zero: [hit(tgt, 0)], none: [], ko: [hit(tgt, 120)], rotated: [hit(tgt, 30)], bench: [hit(bench, 30)], bonus: [hit(tgt, 60)], huge: [hit(tgt, 300)] }
  const special: Record<string, BattleOutcome[]> = {
    cards: [{ what: 'cards', from: zone('deck'), to: zone('hand'), n: 1 }],
    'cards-revealed': [{ what: 'cards', from: zone('deck'), to: zone('hand'), n: 2, fronts: [fronts[0], fronts[1]] }],
    'cards-discard': [{ what: 'cards', from: zone('discard'), to: zone('hand'), n: 1, fronts: [fronts[0]] }],
    gather: [{ what: 'cards', from: zone('hand'), to: zone('discard'), n: 1, fronts: [fronts[0]] }, { what: 'cards', from: zone('deck'), to: zone('hand'), n: 2 }],
    split: [{ what: 'cards', from: zone('deck'), to: zone('hand'), n: 2, fronts: [fronts[0], fronts[1]] }, { what: 'attach', host: tgt, cards: [bench], n: 1, from: zone('hand') }],
    switch: [hit(tgt, 50), { what: 'switch', from: src, to: bench }],
    detach: [hit(tgt, 30), { what: 'detach', host: tgt, cards: [zone('discard', 1)], n: 1, to: zone('discard', 1) }],
    'bench-put': [{ what: 'bench', card: bench, from: zone('deck') }],
    attach: [{ what: 'attach', host: tgt, cards: [bench], n: 1, from: zone('deck') }],
    evolve: [{ what: 'evolve', from: tgt, to: tgt, pile: zone('deck') }],
    recovery: [{ what: 'recovery', target: src, healed: 30, cured: ['poisoned'] }],
    'recovery-none': [{ what: 'recovery', target: src, healed: 0, cured: ['poisoned'] }],
    'double-hit': [hit(tgt, 150), hit(src, 30)],
    'asleep-only': [{ what: 'condition', target: tgt, which: 'asleep' }],
  }
  const outcomes: BattleOutcome[] = [...(special[outcome] ?? plain[outcome] ?? (CONDITION_OF[outcome] ? [hit(tgt, 20), { what: 'condition', target: tgt, which: CONDITION_OF[outcome] }] : []))]
  if ((key === 'SSH_183' || outcome === 'switch') && !outcomes.some(o => o.what === 'switch')) outcomes.push({ what: 'switch', from: src, to: bench })
  else if (FLOWS.includes(key) && !outcomes.some(o => o.what === 'cards')) outcomes.push({ what: 'cards', from: zone('deck'), to: zone('hand'), n: 3 })
  const cast: Cast = { action: { id: 'lab', key, seat: 0, cue: {} as ActionCue, source: src, missed: outcome === 'miss' ? true : undefined, outcomes }, source: at(src), at, calm: options.calm }
  return { cast, poses }
}
function openBattle() { closeSprites(); battle = true; cards.sync([], { instant: true }); effects.clear(); for (const b of tags.values()) b.hidden = true; draw(); home(); renderBattleOverrides(); startBattle() }
function leaveBattle() { battle = false; tl = null; stage.clear(); for (const m of [...Object.values(statics), ...moving]) m.visible = false }
/** A battle is seen from above the middle, as a seat is too low to show what lands on the far card. Dragging goes around it, the wheel nearer. */
const above = new PerspectiveCamera(50, 1, 0.1, 130); let turned = 0, high = 0.9, away = 5
function orbit(yaw: number, pitch: number, distance: number) {
  turned = yaw; high = MathUtils.clamp(pitch, 0.15, 1.5); away = MathUtils.clamp(distance, 1.5, 10)
  above.position.set(Math.sin(turned) * Math.cos(high) * away, Math.sin(high) * away, Math.cos(turned) * Math.cos(high) * away); above.lookAt(0, 0, 0)
}
/** Starts the action again from its first moment. Invalid overrides are rejected and shown, leaving the old timeline alone. */
function startBattle() {
  const { cast, poses } = battleCast(bkey, boutcome, bfar)
  let def
  try { def = build(bkey, battleModel(bkey)); $('battleError').textContent = '' }
  catch (e) { $('battleError').textContent = e instanceof Error ? e.message : String(e); return }
  tl = animate(cast, def); btime = 0; bdone = -1; stage.clear()
  for (const k of ['src', 'tgt', 'bench'] as const) { statics[k].position.copy(poses[k].p); statics[k].quaternion.copy(poses[k].q) }
  drawBattle(0, true)
}
/** Draws the moment `ms`: the still cards, the moving ones and the props. Sounds are left out while scrubbing. */
function drawBattle(ms: number, mute: boolean) {
  if (!tl) return
  stage.show(tl, bdone, ms, mute || performance.now() < muteUntil); bdone = ms
  const now = new Set<'src' | 'tgt' | 'bench'>(), out = { p: new Vector3(), q: new Quaternion(), s: 1 }
  tl.motions.forEach((m, i) => {
    const who = m.id === 'src' ? 'src' : 'tgt', on = ms >= m.from && ms <= m.to
    const mesh = moving[i] ??= card3(tex[0]); (mesh.material as MeshBasicMaterial).map = tex[who === 'tgt' ? 1 : 0]
    mesh.visible = on
    if (on) { now.add(who); m.sample(ms, out); mesh.position.copy(out.p); mesh.quaternion.copy(out.q); mesh.scale.setScalar(out.s) }
  })
  for (const k of ['src', 'tgt', 'bench'] as const) statics[k].visible = !now.has(k) && (k !== 'bench' || boutcome === 'bench')
  const scrub = $<HTMLInputElement>('scrub')
  scrub.max = String(tl.length); scrub.value = String(Math.round(ms)); $('scrubOut').textContent = `${Math.round(ms)} ms`
}
/** Moves on with the clock of the lab, and starts again when the loop is on. */
function battleStep(dt: number) {
  if (!tl) return
  btime += dt * 1000
  if (btime > tl.length + 800 && $<HTMLInputElement>('loop').checked) return startBattle()
  drawBattle(Math.min(btime, tl.length), false)
}
$<HTMLSelectElement>('bkey').replaceChildren(...ALL_BATTLE.map(k => new Option(k, k)))
$<HTMLSelectElement>('boutcome').replaceChildren(...OUTCOMES.map(([id, title]) => new Option(title, id)))
$<HTMLSelectElement>('bkey').onchange = e => { bkey = (e.target as HTMLSelectElement).value as RegistryKey; boutcome = DEFAULT_OUTCOME[bkey] ?? 'hit'; $<HTMLSelectElement>('boutcome').value = boutcome; $('battleError').textContent = ''; renderBattleOverrides(); startBattle() }
$<HTMLSelectElement>('boutcome').onchange = e => { boutcome = (e.target as HTMLSelectElement).value; startBattle() }
$<HTMLSelectElement>('bseat').onchange = e => { bfar = (e.target as HTMLSelectElement).value === 'far'; startBattle() }
$<HTMLInputElement>('scrub').oninput = e => { btime = Number((e.target as HTMLInputElement).value); muteUntil = performance.now() + 200; drawBattle(btime, true) }
$('bagain').onclick = startBattle; $('bback').onclick = () => { btime = 0; drawBattle(0, true) }
$('breset').onclick = () => { resetBattleOverrides(); startBattle() }
$('bresetall').onclick = () => { battleModels.clear(); $('battleError').textContent = ''; renderBattleOverrides(); startBattle() }

// ---- Sprites: two cards that face each other, with an original pair drawn here: a round creature with a flag on its front, and stripes and a tail on its back.
const pictureOf = async (draw: (g: CanvasRenderingContext2D) => void) => { const c = document.createElement('canvas'); c.width = 200; c.height = 260; draw(c.getContext('2d')!); return URL.createObjectURL(await new Promise<Blob>(ok => c.toBlob(b => ok(b!)))) }
const body = (g: CanvasRenderingContext2D, colour: string) => { g.fillStyle = colour; g.beginPath(); g.ellipse(100, 150, 66, 84, 0, 0, 7); g.fill(); g.fillRect(64, 218, 24, 32); g.fillRect(112, 218, 24, 32) }
const SPRITE: SpritePair = {
  species: 0, height: 0.9,
  front: { url: await pictureOf(g => { body(g, '#4f8fd6'); for (const x of [80, 120]) { g.fillStyle = '#fff'; g.beginPath(); g.arc(x, 130, 14, 0, 7); g.fill(); g.fillStyle = '#14161c'; g.beginPath(); g.arc(x + 3, 133, 7, 0, 7); g.fill() } g.fillStyle = '#6b4a2b'; g.fillRect(156, 40, 5, 150); g.fillStyle = '#e4453a'; g.beginPath(); g.moveTo(161, 40); g.lineTo(196, 56); g.lineTo(161, 72); g.closePath(); g.fill() }) },
  back: { url: await pictureOf(g => { body(g, '#8a4fd6'); g.save(); g.beginPath(); g.ellipse(100, 150, 66, 84, 0, 0, 7); g.clip(); g.fillStyle = '#5b2fa0'; for (const y of [112, 144, 176]) g.fillRect(30, y, 140, 12); g.restore(); g.strokeStyle = '#8a4fd6'; g.lineWidth = 12; g.beginPath(); g.arc(34, 196, 18, 0.2, 4.6); g.stroke() }) },
}
/** Whether the sprites tab is open, and where its camera is: height in degrees, from level to straight down. */
let sprite = false, spriteYaw = 0, spritePitch = 35, spriteTurn = 0
const sprites = new CardSprites(room.scene, () => { /* The frame draws every time. */ })
const looker = new PerspectiveCamera(40, 1, 0.05, 40)
/** Card a faces the camera's side of the mat, card b the other way; the turn moves both. */
const spriteCards = (turn: number): CardView[] => [
  view({ id: 'a', index: 0, x: 0, z: -0.7, turn, front: { ...fronts[0], sprite: SPRITE } }),
  view({ id: 'b', index: 1, x: 0, z: 0.7, turn: (turn + 2) % 4, front: { ...fronts[1], sprite: SPRITE } }),
]
/** Looks at the mat from where the sliders say, and gives the sprites the cards as they are now. Returns the side of each. */
function spritesFrame() {
  const e = MathUtils.degToRad(spritePitch), y = MathUtils.degToRad(spriteYaw), far = 3.4
  looker.position.set(Math.sin(y) * Math.cos(e) * far, Math.sin(e) * far, Math.cos(y) * Math.cos(e) * far); looker.lookAt(0, 0, 0)
  sprites.update({ cards: [...cards.cards.values()].map(c => ({ id: c.view.id, view: c.view, front: c.view.front, faceUp: c.view.faceUp, pose: c.now })), eye: looker.position, only: null, hidden: !sprite, pointed: null })
  const sides = sprites.sides(), name: Record<string, string> = { a: 'Card A', b: 'Card B' }
  $('sideOut').textContent = Object.entries(name).map(([id, n]) => `${n}: ${sides.get(id) ?? 'none'}`).join(' · ')
  return sides
}
function setSprites(yaw: number, pitch: number, turn: number) {
  spriteYaw = yaw; spritePitch = pitch; spriteTurn = turn
  $<HTMLInputElement>('spYaw').value = String(yaw); $('spYawOut').textContent = `${Math.round(yaw)}°`
  $<HTMLInputElement>('spPitch').value = String(pitch); $('spPitchOut').textContent = `${Math.round(pitch)}°`
  $<HTMLInputElement>('spTurn').value = String(turn); $('spTurnOut').textContent = String(turn)
  if (sprite) cards.sync(spriteCards(turn), { instant: true })
}
function openSprites() {
  if (battle) leaveBattle()
  sprite = true; effects.clear(); for (const b of tags.values()) b.hidden = true
  cards.sync(spriteCards(spriteTurn), { instant: true }); draw()
}
/** Takes the sprites away when another tab opens. */
function closeSprites() { if (!sprite) return; sprite = false; sprites.update({ cards: [], eye: looker.position, only: null, hidden: true, pointed: null }) }

// ---- Playing
const tags = new Map([...KEYS.burn, ...KEYS.aura].map(l => { const b = document.createElement('button'); b.className = 'tag'; b.onclick = () => choose(l); $('stage').append(b); return [l, b] }))
/** Begins from the start: the marker is taken away and dropped again, or the auras come anew. */
function play() {
  if (battle) return startBattle()
  clock = 0; lit = false; effects.clear(); burning = false; cards.sync(views(), { instant: true })
  if (kind === 'burn') { burning = true; cards.sync(views()) }
}
function light() {
  lit = true
  if (kind === 'burn') for (const l of shown()) effects.burst(l, BURNS[l].look, MARKER, tunes.burn[l] as unknown as BurstTune)
  else {
    const put = (id: string, l: string) => effects.aura(id, AURAS[l].look, tunes.aura[l] as unknown as AuraTune)
    for (const l of shown()) put(l, l); held().forEach((l, i) => put(`hand ${i}`, l))
  }
}
/** How long one round is, with a pause at its end. */
const round = () => (kind === 'burn' ? 1.2 + 2.2 * Math.max(...shown().map(l => tunes.burn[l].length)) : 3 + Math.max(...shown().map(l => tunes.aura[l].settle)))

// ---- The panel
function slider(into: HTMLElement, label: string, least: number, most: number, value: number, set: (n: number) => void, say = (n: number) => String(n), step = 0.05) {
  const l = document.createElement('label'), i = document.createElement('input'), o = document.createElement('output'); i.type = 'range'; i.min = String(least); i.max = String(most); i.step = String(step); i.value = String(value); o.textContent = say(value)
  i.oninput = () => { const n = Number(i.value); o.textContent = say(n); set(n) }; l.append(label, i, o); into.append(l)
}
const press = (id: string, on: boolean) => $(id).setAttribute('aria-pressed', String(on))
function draw() {
  press('battle', battle); press('sprites', sprite); $('choices').hidden = battle || sprite; $('tuning').hidden = battle || sprite; $('battlePanel').hidden = !battle; $('spritePanel').hidden = !sprite; if (battle || sprite) return
  const all = kind === 'burn' ? BURNS : AURAS; press('burn', kind === 'burn'); press('aura', kind === 'aura'); press('all', !only); press('one', only); $('said').textContent = ''
  $('variants').classList.toggle('few', kind === 'burn'); $('variants').replaceChildren(...KEYS[kind].map(l => { const b = document.createElement('button'), n = document.createElement('b'), t = document.createElement('span'), s = document.createElement('small'); n.textContent = kind === 'burn' ? l : ''; t.textContent = all[l].title; s.textContent = all[l].text; b.append(...(kind === 'burn' ? [n] : []), t, s); b.setAttribute('aria-pressed', String(l === chosen)); b.onclick = () => choose(l); return b }))
  for (const [l, b] of tags) if (all[l]) { b.textContent = all[l].title; b.setAttribute('aria-pressed', String(l === chosen)) }
  $('tuned').textContent = `Tune ${all[chosen].title}`; $('sliders').replaceChildren()
  const tune = tunes[kind][chosen]; for (const [k, label, least, most] of SLIDERS[kind]) slider($('sliders'), label, least, most, tune[k], n => { tune[k] = n; $('said').textContent = ''; later() })
}
/** Shows a change soon, but not at each step of a slider. */
let timer = 0; const later = () => { clearTimeout(timer); timer = window.setTimeout(play, 180) }
function choose(l: string) { chosen = l; draw(); if (only) play() }
/** From the seat, for a burst a good deal nearer and for a battle from above both cards. */
function home() { if (battle) return orbit(0, 0.9, 5); camera.reset(); if (kind === 'burn') camera.zoom(only ? -480 : -200) }
function show(k: Kind) { closeSprites(); if (battle) leaveBattle(); kind = k; if (!KEYS[k].includes(chosen)) chosen = KEYS[k][0]; draw(); home(); play() }
$('sprites').onclick = openSprites; $('burn').onclick = () => show('burn'); $('aura').onclick = () => show('aura'); $('battle').onclick = openBattle; $('all').onclick = () => { only = false; show(kind) }; $('one').onclick = () => { only = true; show(kind) }
$('reset').onclick = () => { tunes[kind][chosen] = fresh(kind); draw(); play() }; $('again').onclick = play
$('copy').onclick = async () => {
  const title = (kind === 'burn' ? BURNS : AURAS)[chosen].title, usual = fresh(kind), changed = Object.entries(tunes[kind][chosen]).filter(([k, n]) => n !== usual[k]).map(([k, n]) => `${k} ${n}`)
  const text = `${kind === 'burn' ? 'Burn' : 'Aura'} ${title}: ${changed.join(', ') || 'as it is'}`; await navigator.clipboard.writeText(text).then(() => { $('said').textContent = `Copied: ${text}` }, () => { $('said').textContent = text })
}
$<HTMLInputElement>('calm').onchange = e => { options.calm = (e.target as HTMLInputElement).checked; play() }
$<HTMLInputElement>('spYaw').oninput = e => setSprites(Number((e.target as HTMLInputElement).value), spritePitch, spriteTurn)
$<HTMLInputElement>('spPitch').oninput = e => setSprites(spriteYaw, Number((e.target as HTMLInputElement).value), spriteTurn)
$<HTMLInputElement>('spTurn').oninput = e => setSprites(spriteYaw, spritePitch, Number((e.target as HTMLInputElement).value))
let hour = hourNow(); room.time = dayAt(hour)
slider($('playback'), 'Time runs', 0.1, 1, 1, n => { pace = n }, n => `${Math.round(n * 100)}%`)
slider($('playback'), 'Hour of day', 0, 24, Math.round(hour * 2) / 2, n => { hour = n; room.time = dayAt(hour) }, n => `${Math.floor(n)}:${n % 1 ? '30' : '00'}`, 0.5)

// ---- Looking around, as in the game
const canvas = $<HTMLCanvasElement>('table')
canvas.onpointerdown = e => canvas.setPointerCapture(e.pointerId); canvas.onpointermove = e => { if (!e.buttons) return; if (battle) orbit(turned - e.movementX * 0.006, high + e.movementY * 0.006, away); else camera.look(e.movementX, e.movementY) }
canvas.addEventListener('wheel', e => { e.preventDefault(); if (battle) orbit(turned, high, away + e.deltaY * 0.004); else camera.zoom(e.deltaY) }, { passive: false }); $('home').onclick = home
const resize = () => { const { clientWidth: w, clientHeight: h } = $('stage'); gl.setSize(w, h, false); for (const c of [camera.cam, above, looker]) { c.aspect = w / h; c.updateProjectionMatrix() } cards.dirty = true }
new ResizeObserver(resize).observe($('stage')); resize(); show(kind)

let last = performance.now()
function frame(t: number) {
  const dt = Math.min(0.05, (t - last) / 1000), slow = dt * pace; last = t; clock += slow
  if (sprite) { cards.update(slow); spritesFrame(); room.draw(gl, looker); requestAnimationFrame(frame); return }
  if (battle) { battleStep(slow); effects.update(slow); room.draw(gl, above); requestAnimationFrame(frame); return }
  camera.update(dt); cards.update(slow)
  if (!lit && clock >= (kind === 'burn' ? LANDS : 0.15)) light()
  effects.update(slow); if ($<HTMLInputElement>('loop').checked && clock > round()) play()
  room.draw(gl, camera.cam)
  const { clientWidth: w, clientHeight: h } = $('stage')
  for (const [l, b] of tags) { const c = cards.cards.get(l); b.hidden = !c; if (c) { const behind = c.view.z < 1, p = new Vector3(c.now.p.x, 0, c.now.p.z + CARD_H * (behind ? -0.72 : 0.62)).project(camera.cam); b.style.translate = behind ? '0 -100%' : ''; b.style.left = `${(p.x + 1) / 2 * w}px`; b.style.top = `${(1 - p.y) / 2 * h}px` } }
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
/** For looking at one moment: `__lab.at('aura', 1.2)` stops there. */
if (import.meta.env?.DEV) Object.assign(window, { __lab: { show, choose, sprites(yaw: number, pitch: number, turn: number) { if (!sprite) openSprites(); setSprites(yaw, pitch, turn); cards.update(0); return Object.fromEntries(spritesFrame()) }, battle(k: RegistryKey, outcome: string, ms: number, far = false) { openBattle(); bkey = k; boutcome = outcome; bfar = far; startBattle(); pace = 0; btime = ms; drawBattle(ms, true) }, at(k: Kind, seconds: number, one = false) { only = one; pace = 0; show(k); for (let t = 0; t < seconds; t += 1 / 60) { clock += 1 / 60; cards.update(1 / 60); if (!lit && clock >= (k === 'burn' ? LANDS : 0.15)) light(); effects.update(1 / 60) } } } })
