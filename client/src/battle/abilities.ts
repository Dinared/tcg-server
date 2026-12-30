import { Vector3 } from 'three'
import type { BattleOutcome } from '../../../shared/battle.ts'
import type { CardPose } from '../actionCam.ts'
import { LOOKS, Scene, ahead, curve, heading, lifted, prop, put, targets, wobble, type Target } from './parts.ts'
import type { Cast, Definition, SoundName } from './types.ts'

type Flow = Extract<BattleOutcome, { what: 'cards' }>
/** Card backs that go from one place to another, one beat after another. Up to seven. Fronts are never drawn. Returns when the last one lands. */
function beats(s: Scene, cast: Cast, o: Flow, at: number, gap: number, span: number, color = '#5b2333', tap?: SoundName): number {
  const a = s.see(cast.at(o.from)), b = s.see(cast.at(o.to)), n = Math.min(7, o.n ?? 1)
  for (let i = 0; i < n; i++) {
    const start = at + i * gap
    if (tap) s.mark(start, tap)
    s.add(prop('cardback', color, start, start + span, (k, out) => { out.p.lerpVectors(a.p, b.p, k); out.p.y += 0.18 * Math.sin(Math.PI * k); out.q.copy(a.q); out.s = a.s; return 1 }))
  }
  return at + (n - 1) * gap + span
}
/** The places a card flow reaches, or the source when there are none. */
const flows = (cast: Cast): Flow[] => cast.action.outcomes.filter((o): o is Flow => o.what === 'cards')
/** Where a switch or a flow puts its two ends: the outcome's places, or the source and a point in front of it. */
const pair = (cast: Cast): [CardPose, CardPose] => {
  const sw = cast.action.outcomes.find(o => o.what === 'switch')
  return sw && sw.what === 'switch' ? [cast.at(sw.from), cast.at(sw.to)] : [cast.source, ahead(cast)]
}

/** Adaptive Evolution of the Caterpie: the card curls up in leaves that rise around it. */
const leafCurl: Definition = cast => {
  const s = new Scene(cast), c = cast.source.p
  s.see(cast.source); s.mark(0, 'shimmer')
  s.add(prop('glow', '#9be37a', 0, 1000, (k, out) => { put(out, c.x, c.y + 0.03, c.z, 0.5 + 0.5 * k); return Math.sin(Math.PI * k) }))
  for (let i = 0; i < 6; i++) {
    const a = i * 1.047
    s.add(prop('leaf', '#8fe36a', i * 60, 1100, (k, out) => { const r = 0.5 * (1 - k * 0.5); put(out, c.x + Math.cos(a + k * 3) * r, c.y + 0.1 + 0.9 * k, c.z + Math.sin(a + k * 3) * r, 0.12 * (1 - 0.3 * k), a + k * 4); return Math.sin(Math.PI * Math.min(1, k * 1.2)) }))
  }
  return s.seal()
}
/** Adaptive Evolution of the Metapod: the shell splits in two and the light comes out. */
const shellSplit: Definition = cast => {
  const s = new Scene(cast), c = cast.source.p
  s.see(cast.source); s.mark(300, 'pop')
  s.add(prop('glow', '#cfe9ff', 250, 1000, (k, out) => { put(out, c.x, c.y + 0.04, c.z, 0.4 + 0.8 * k); return Math.sin(Math.PI * k) }))
  for (let i = 0; i < 2; i++) {
    const d = i ? 1 : -1
    s.add(prop('arc', '#f4fbff', 0, 900, (k, out) => { const j = Math.max(0, Math.min(1, (k * 900 - 300) / 400)); put(out, c.x, c.y + 0.1 + 0.2 * j, c.z + d * 0.06 * j * 10, 0.55, (i ? Math.PI : 0) + j * 0.4); return 1 - k * 0.7 }))
  }
  return s.seal()
}
/** Tricolored Scales: three colored streams fan out from the card. Only the conditions that land are shown. */
const tricolored: Definition = cast => {
  const s = new Scene(cast), c = cast.source.p, list = targets(cast)
  s.see(cast.source); s.mark(0, 'rattle')
  const colors = ['#ff5f6d', '#ffd166', '#6bd8ff']
  for (let i = 0; i < 3; i++) {
    const a = (i - 1) * 0.6
    s.add(prop('trail', colors[i], 80, 900, (k, out) => { const len = 0.6 * Math.min(1, k * 2), dx = Math.sin(a), dz = -Math.cos(a); put(out, c.x + dx * (0.2 + len / 2), c.y + 0.12, c.z + dz * (0.2 + len / 2), len, heading(dx, dz)); return 1 - Math.max(0, k - 0.5) * 2 }))
  }
  for (const t of list) if (t.conditions.length) s.conditions(t, 380, 700)
  return s.seal()
}
/** Koga's Trap, as the table: a purple point gathers, a thin dart flies with a tapering trail, it strikes with a tick and a puff, and bubbles or rings remain where applied. */
const koga: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), t: Target | undefined = list[0], top = new Vector3(cast.source.p.x, cast.source.p.y + 0.22, cast.source.p.z)
  const to = (t ? t.pose : ahead(cast)).p.clone().add(new Vector3(0, 0.1, 0))
  s.see(cast.source)
  s.add(prop('glow', '#a45cff', 0, 250, (k, out) => { put(out, top.x, top.y, top.z, 0.04 + 0.08 * k); return k }))
  s.add(prop('dart', '#b77bff', 250, 500, (k, out) => { const p = top.clone().lerp(to, k); put(out, p.x, p.y, p.z, 0.28, heading(to.x - top.x, to.z - top.z)) }))
  s.add(prop('trail', '#8a4bd6', 250, 650, (k, out) => {
    const ms = 250 + 400 * k, head = Math.min(1, (ms - 250) / 250), tail = Math.max(0, head - 0.4), a = top.clone().lerp(to, tail), b = top.clone().lerp(to, head), mid = a.clone().lerp(b, 0.5), len = Math.max(0.01, a.distanceTo(b))
    put(out, mid.x, mid.y, mid.z, len, heading(b.x - a.x, b.z - a.z)); return ms < 500 ? 1 : 1 - (ms - 500) / 150
  }))
  s.mark(250, 'dart')
  if (t?.hit) s.contact(t, 500, { sound: 'tick', look: LOOKS.puff, conditionsAt: 650, span: 550 })
  else { s.impact(500, 'tick', LOOKS.puff, lifted({ p: to, q: cast.source.q, s: cast.source.s })); if (t) s.conditions(t, 650, 550) }
  return s.seal()
}
/** Professor's Research: a paper sweep toward the discard, then the draw beats. */
const professor: Definition = cast => {
  const s = new Scene(cast), fl = flows(cast), thrown = fl.find(o => o.fronts), drawn = fl.find(o => !o.fronts), [from, to] = thrown ? [cast.at(thrown.from), cast.at(thrown.to)] : pair(cast)
  s.see(to); s.mark(0, 'paper')
  s.add(prop('sweep', '#f7f2e4', 0, 520, (k, out) => { out.p.lerpVectors(from.p, to.p, k); out.p.y += 0.25; out.q.setFromAxisAngle(new Vector3(0, 1, 0), k * Math.PI * 0.5); out.s = 0.7; return 1 - k * 0.5 }))
  if (drawn) beats(s, cast, drawn, 560, 130, 260, undefined, 'tap')
  return s.seal()
}
/** Hop: three card backs hop one after another, each with a light tap on landing. */
const hopping: Definition = cast => {
  const s = new Scene(cast), [from, to] = pair(cast), fl = flows(cast)
  for (let i = 0; i < 3; i++) {
    const a = fl[0] ? s.see(cast.at(fl[0].from)) : from, b = fl[0] ? s.see(cast.at(fl[0].to)) : to, start = 60 + i * 150
    s.mark(start + 350, 'tap')
    s.add(prop('cardback', '#5b2333', start, start + 350, (k, out) => { out.p.lerpVectors(a.p, b.p, k); out.p.y += 0.35 * Math.sin(Math.PI * k); out.q.copy(a.q); out.s = a.s; return 1 }))
  }
  return s.seal()
}
/** Janine: four shadowed card backs fan out, and two of them slip away with a whisper. */
const janine: Definition = cast => {
  const s = new Scene(cast), c = cast.source.p
  s.see(cast.source)
  for (let i = 0; i < 4; i++) {
    const a = -0.9 + i * 0.6, away = i % 2 === 1
    s.add(prop('cardback', '#1f1420', 0, 1000, (k, out) => { const r = 0.9 * Math.min(1, k * 2) + (away ? 1.1 * Math.max(0, k - 0.6) / 0.4 : 0), o = a + (away ? k * 0.4 : 0); put(out, c.x + Math.sin(o) * r * 0.9, c.y + 0.02 * i, c.z + Math.cos(o) * r * 0.9, 1, o); return away ? 1 - Math.max(0, (k - 0.6) / 0.4) : 0.8 }))
  }
  s.mark(0, 'whisper'); s.mark(550, 'whisper')
  return s.seal()
}
/** Net Ball: a green mesh closes over the deck with a click. */
const netBall: Definition = cast => {
  const s = new Scene(cast), fl = flows(cast), pose = fl[0] ? s.see(cast.at(fl[0].from)) : cast.source
  s.mark(400, 'click')
  s.add(prop('net', '#5fe07a', 0, 600, (k, out) => { put(out, pose.p.x, pose.p.y + 0.3 * (1 - k) + 0.02, pose.p.z, 0.6 + 0.5 * (1 - Math.min(1, k * 1.6)), heading(0, 1) + k); return Math.min(1, k * 6) * (1 - Math.max(0, k - 0.8) * 5) }))
  return s.seal()
}
/** Evolution Incense: a curling plume rises from the deck with an airy swell. */
const incense: Definition = cast => {
  const s = new Scene(cast), fl = flows(cast), pose = fl[0] ? s.see(cast.at(fl[0].from)) : cast.source
  s.mark(0, 'plume')
  for (let i = 0; i < 5; i++) s.add(prop('cloud', '#d6f2e0', i * 90, 1150, (k, out) => { put(out, pose.p.x + Math.sin(k * 6 + i) * 0.18, pose.p.y + 0.15 + 1.2 * k, pose.p.z + Math.cos(k * 6 + i) * 0.12, 0.25 + 0.3 * k); return Math.sin(Math.PI * k) * 0.7 }))
  return s.seal()
}
/** Bug Catching Set: a net sweeps through a cloud of leaves with a rustle. Sparkle only where cards were shown face up. */
const bugCatching: Definition = cast => {
  const s = new Scene(cast), c = cast.source.p
  s.see(cast.source); s.mark(200, 'rustle')
  s.add(prop('net', '#c9b46a', 0, 650, (k, out) => { put(out, c.x - 0.7 + 1.4 * k, c.y + 0.14, c.z, 0.6, heading(0, 1)); return Math.min(1, (1 - k) * 4) }))
  for (let i = 0; i < 8; i++) s.add(prop('leaf', '#9fd46a', 200 + i * 60, 1000, (k, out) => { put(out, c.x + Math.cos(i * 2.4 + k * 4) * 0.5, c.y + 0.3 + 0.2 * Math.sin(k * 5 + i), c.z + Math.sin(i * 2.4 + k * 4) * 0.5, 0.1, k * 6 + i); return Math.sin(Math.PI * k) }))
  for (const o of cast.action.outcomes) if (o.what === 'cards' && o.fronts?.length) {
    const b = s.see(cast.at(o.to))
    s.add(prop('starburst', '#fffbe0', 950, 1300, (k, out) => { put(out, b.p.x, b.p.y + 0.08, b.p.z, 0.3 + 0.2 * k, k * 2); return Math.sin(Math.PI * k) }))
  }
  return s.seal()
}
/** Switch: two crossing trails join the two places with the sliding sound. */
const sw: Definition = cast => {
  const s = new Scene(cast), [a, b] = pair(cast).map(p => p.p)
  s.mark(0, 'slide')
  for (const [from, to, lift] of [[a, b, 1], [b, a, -1]] as const) {
    const bend = new Vector3((from.x + to.x) / 2, 0.6, (from.z + to.z) / 2).add(new Vector3(-(to.z - from.z), 0, to.x - from.x).multiplyScalar(0.25 * lift)), out = new Vector3(), nxt = new Vector3()
    s.add(prop('trail', '#9fd8ff', 0, 700, (k, o) => { const p = curve(from, to, bend, k, out), q = curve(from, to, bend, Math.min(1, k + 0.04), nxt); put(o, p.x, p.y + 0.14, p.z, 0.5, heading(q.x - p.x, q.z - p.z)); return k < 0.9 ? 1 : (1 - k) * 10 }))
  }
  return s.seal()
}
/** Ordinary Rod: a line reels the public selections from the discard toward the deck, with a ratchet. */
const rod: Definition = cast => {
  const s = new Scene(cast), fl = flows(cast)
  if (!fl.length) { s.mark(0, 'ratchet'); return s.seal() }
  const a = s.see(cast.at(fl[0].from)), b = s.see(cast.at(fl[0].to))
  s.add(prop('trail', '#e8e0c8', 0, 1000, (k, out) => { const m = a.p.clone().lerp(b.p, 0.5), len = a.p.distanceTo(b.p); put(out, m.x, m.y + 0.1, m.z, Math.max(0.01, len * (0.4 + 0.6 * (1 - Math.abs(0.5 - k) * 2))), heading(b.p.x - a.p.x, b.p.z - a.p.z)); return Math.sin(Math.PI * k) }))
  beats(s, cast, fl[0], 0, 130, 320, '#5b2333', 'ratchet')
  return s.seal()
}
/** Turffield Stadium: a field of grass ripples from the Stadium toward the activating player's deck, with a breeze. */
const turffield: Definition = cast => {
  const s = new Scene(cast), src = cast.source.p, to = (cast.action.outcomes.find(o => o.what === 'cards') ? cast.at((cast.action.outcomes.find(o => o.what === 'cards') as Flow).to) : ahead(cast)).p
  s.mark(0, 'breeze')
  for (let i = 0; i < 3; i++) s.add(prop('ring', '#8ee06a', i * 180, 1000 + i * 180, (k, out) => { put(out, src.x, src.y + 0.05, src.z, 0.3 + 2.6 * k); return Math.sin(Math.PI * k) * 0.8 }))
  for (let i = 0; i < 6; i++) s.add(prop('leaf', '#7ccd5c', 200 + i * 70, 1300, (k, out) => { const p = src.clone().lerp(to, k); put(out, p.x + Math.sin(k * 8 + i) * 0.2, p.y + 0.12, p.z + wobble(i) * 0.2 - 0.1, 0.12, k * 7 + i); return Math.sin(Math.PI * k) }))
  return s.seal()
}

/** Abilities, Trainers and Stadiums, by key. */
export const ABILITIES = {
  'RCL_001/Adaptive Evolution': leafCurl, 'RCL_002/Adaptive Evolution': shellSplit, 'FST_003/Tricolored Scales': tricolored, 'UNB_177': koga, 'SSH_178': professor, 'SSH_165': hopping,
  'UNB_176': janine, 'LOT_187': netBall, 'SSH_163': incense, 'TWM_143': bugCatching, 'SSH_183': sw, 'SSH_171': rod, 'RCL_170': turffield,
}
