import { Vector3 } from 'three'
import type { CardPose } from '../actionCam.ts'
import { CARD_W } from '../../../shared/layout.ts'
import { CONDITION_COLOR, LOOKS, Scene, ahead, curve, heading, lifted, prop, put, ring, targets, wobble, type Target } from './parts.ts'
import { cardOf, CONTACT, flat, hop, lunge } from './moves.ts'
import type { Cast, Definition } from './types.ts'

/** The place that a move aims at: the first target, or a point in front of the source. */
const aim = (cast: Cast, list: Target[]): CardPose => list[0]?.pose ?? ahead(cast, Math.max(1.1, 2 * Math.abs(cast.source.p.z)))
/** Charges at the first target and makes the contact, or the miss. Shared by Tackle and Ram. */
function charge(s: Scene, list: Target[], o: { lift?: number; sound: 'thump' | 'knock' }) {
  const cast = s.cast, t = list[0], pose = aim(cast, list), missed = !!cast.action.missed
  s.see(pose)
  s.move(lunge(cast, pose, { missed, lift: o.lift }))
  s.mark(500, 'whoosh')
  if (missed) return s.mark(600, 'swish')
  if (t) s.contact(t, CONTACT, { sound: o.sound, look: LOOKS.dust, push: flat(cast.source, pose) })
  else s.add(ring('#d8c39a', { x: pose.p.x, y: pose.p.y + 0.03, z: pose.p.z }, CONTACT, CONTACT + 500, 0.2, 0.9))
}

/** Two arcs close in on the target, with a crunch. */
const gnaw: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  for (let i = 0; i < 2; i++) {
    const side = i ? -1 : 1
    s.add(prop('arc', '#f4f1e6', 0, 620, (k, out) => { const j = Math.min(1, k * 1.6); put(out, c.x + side * CARD_W * 0.45 * (1 - j), c.y + 0.1, c.z, 0.22, i ? Math.PI : 0); return j < 1 ? 1 : 1 - (k - 0.6) * 2.5 }))
  }
  for (const t of list) s.contact(t, 380, { sound: 'crunch', conditionsAt: 480 })
  return s.seal()
}
/** A heavy wind-up, a straight shove, a dust ring and a hollow knock. */
const ram: Definition = cast => { const s = new Scene(cast); charge(s, targets(cast), { lift: 0.4, sound: 'knock' }); return s.seal() }
/** Leaves on a loose spiral sweep across the target. */
const gust: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose); s.mark(0, 'flutter')
  for (let i = 0; i < 6; i++) s.add(prop('leaf', '#f2e6b8', i * 40, 720, (k, out) => { put(out, c.x - 1.2 * CARD_W + 2.4 * CARD_W * k, c.y + 0.12 + 0.04 * wobble(i), c.z + (i - 2.5) * 0.14, 0.11, k * 6 + i); return k < 0.8 ? 1 : (1 - k) * 5 }))
  s.add(prop('spiral', '#fbeec6', 0, 700, (k, out) => { put(out, c.x, c.y + 0.1, c.z, 0.45 + 0.1 * k, k * 8); return 1 - k }))
  for (const t of list) s.contact(t, 600, { sound: 'tick' })
  return s.seal()
}
/** A pulsing cloud pops and splits into pieces that drift to the target, which carry the marks of what it applied. */
const panic: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = cast.source.p, to = pose.p
  s.see(pose)
  s.add(prop('cloud', '#8e5cc7', 0, 420, (k, out) => { put(out, c.x, c.y + 0.1, c.z, 0.5 + 0.2 * Math.sin(k * 9)); return k }))
  s.mark(420, 'pop', { look: LOOKS.puff, pose: lifted(cast.source, 0.1) })
  for (let i = 0; i < 3; i++) {
    const a = i * 2.1
    s.add(prop('cloud', '#8e5cc7', 420, 920, (k, out) => { put(out, c.x + (to.x - c.x) * k + Math.cos(a) * 0.1 * k, c.y + 0.12 + 0.1 * Math.sin(Math.PI * k), c.z + (to.z - c.z) * k + Math.sin(a) * 0.1 * k, 0.28 * (1 - 0.4 * k)); return 1 - k * 0.6 }))
  }
  for (const t of list) { s.contact(t, 800, { sound: 'tick', conditionsAt: 650 }); if (!t.hit) s.conditions(t, 650) }
  return s.seal()
}
/** Two thin blades cross over the defender with a whistle. */
const cutting: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose); s.mark(0, 'whistle')
  for (let i = 0; i < 2; i++) {
    const d = i ? -1 : 1
    s.add(prop('blade', '#e8f4ff', i * 60, 520, (k, out) => { put(out, c.x - d * 1.1 * CARD_W * (1 - 2 * k), c.y + 0.12, c.z + d * 0.7 * CARD_W * (2 * k - 1), 0.7, heading(d * 2.2, -d * 1.4 * (1 - 2 * k))); return k < 0.1 ? k * 10 : 1 - (k - 0.1) / 0.9 }))
  }
  for (const t of list) s.contact(t, 300, { sound: 'tick' })
  return s.seal()
}
/** Twin violet spirals coil round the target with bubbling. No damage flash: only what it applied. */
const dizzying: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose); s.mark(100, 'bubble')
  for (let i = 0; i < 2; i++) s.add(prop('spiral', '#a463ff', i * 60, 920, (k, out) => { put(out, c.x, c.y + 0.1, c.z, 0.42 - 0.08 * k, k * 9 + i * Math.PI); return k < 0.8 ? 1 : (1 - k) * 5 }))
  s.mark(420, 'bubble')
  for (const t of list) { if (t.prevented) s.contact(t, 300); else s.conditions(t, 300, 800) }
  return s.seal()
}
/** A widening pressure wave scatters leaves, with a bass rush. */
const blasting: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = pose.p, src = cast.source.p
  s.see(pose); s.mark(0, 'gale')
  s.add(prop('ring', '#dff5ff', 0, 700, (k, out) => { put(out, src.x, src.y + 0.05, src.z, 0.2 + 2.2 * k); return 1 - k }))
  for (let i = 0; i < 8; i++) {
    const a = i * 0.8 + 0.3
    s.add(prop('leaf', '#b8e88a', 120 + i * 30, 1100, (k, out) => { put(out, src.x + (c.x - src.x) * k + Math.cos(a) * 0.4 * k, c.y + 0.12, src.z + (c.z - src.z) * k + Math.sin(a) * 0.4 * k, 0.12, k * 5 + i); return k < 0.7 ? 1 : (1 - k) * 3.3 }))
  }
  for (const t of list) s.contact(t, 500, { sound: 'tick' })
  return s.seal()
}
/** A scanning ring pings over the deck, and a card back travels to the hand. */
const radar: Definition = cast => {
  const s = new Scene(cast), src = cast.source.p
  s.mark(0, 'ping')
  s.add(prop('ring', '#9fdcff', 0, 800, (k, out) => { put(out, src.x, src.y + 0.05, src.z, 0.3 + 1.4 * k); return 1 - k }))
  for (const o of cast.action.outcomes) if (o.what === 'cards') {
    const a = s.see(cast.at(o.from)), b = s.see(cast.at(o.to))
    s.add(prop('cardback', '#5b2333', 600, 1200, (k, out) => { out.p.lerpVectors(a.p, b.p, k); out.p.y += 0.3 * Math.sin(Math.PI * k); out.q.copy(a.q); out.s = a.s; return 1 }))
  }
  return s.seal()
}
/** A tumbling hop of the card, a soft slap on landing and a small rebound. */
const flop: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), src = cast.source
  const id = cardOf(cast.action.source); s.move(hop(id, src, src, 0, 500, 0.6))
  s.move({ id, from: 500, to: 800, sample: (ms, out) => { const k = (ms - 500) / 300; out.p.copy(src.p); if (k > 0 && k < 1) out.p.y += 0.12 * Math.sin(Math.PI * k); out.q.copy(src.q); out.s = src.s } })
  if (list[0]) s.contact(list[0], 500, { sound: 'slap' })
  else s.impact(500, 'slap')
  return s.seal()
}
/** A narrow streak that curves past the Active to the chosen Bench card, with a zip. */
const assassin: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), a = cast.source.p.clone(), b = pose.p.clone()
  const { x, z, len } = flat(cast.source, pose), bend = new Vector3(-z * (0.5 * len + 0.8), 0.6, x * (0.5 * len + 0.8)).add(a.clone().lerp(b, 0.5))
  s.see(pose); s.mark(0, 'zip')
  s.add(prop('blade', '#c7f7ff', 0, 600, (k, out) => { const p = curve(a, b, bend, k, new Vector3()), q = curve(a, b, bend, Math.min(1, k + 0.04), new Vector3()); put(out, p.x, p.y + 0.12, p.z, 0.45, heading(q.x - p.x, q.z - p.z)); return k < 0.9 ? 1 : (1 - k) * 10 }))
  for (const t of list) s.contact(t, 600, { sound: 'tick' })
  return s.seal()
}
/** A drifting purple veil settles on the defenders with a dry hiss. */
const poisonPowder: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), src = cast.source.p, c = pose.p
  s.see(pose); s.mark(0, 'hiss', { look: LOOKS.puff, pose: lifted(cast.source) })
  s.add(prop('cloud', '#9d6ad8', 0, 1000, (k, out) => { const m = Math.min(1, k * 1.25); put(out, src.x + (c.x - src.x) * m, src.y + 0.2 + 0.1 * Math.sin(k * 5), src.z + (c.z - src.z) * m, 0.6 + 0.5 * Math.min(1, k * 2)); return Math.min(1, (1 - k) * 2.5) }))
  for (const t of list) s.contact(t, 800, { sound: 'tick', conditionsAt: 800 })
  return s.seal()
}
/** Prismatic dust strikes with a chime. A condition tints the finish; a bare hit keeps the damage impact. */
const miracle: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  const colors = ['#ff8fd8', '#ffe27a', '#8ff0ff', '#b89cff', '#9dff9d']
  for (let i = 0; i < 5; i++) { const a = i * 1.26; s.add(prop('starburst', colors[i], 120 + i * 30, 700, (k, out) => { put(out, c.x + Math.cos(a) * 0.35 * k, c.y + 0.12, c.z + Math.sin(a) * 0.35 * k, 0.14 + 0.1 * k, k * 3); return 1 - k })) }
  for (const t of list) {
    s.contact(t, 300, { sound: 'chime' })
    const k = t.conditions[0]
    if (k) s.add(prop('glow', CONDITION_COLOR[k], 300, 1200, (f, out) => { put(out, t.pose.p.x, t.pose.p.y + 0.03, t.pose.p.z, 0.55 + 0.1 * f); return 0.6 * (1 - f) }))
  }
  return s.seal()
}
/** Two wing-shaped vortices come together over the target, with a double air beat. */
const gustSit: Definition = cast => {
  const s = new Scene(cast), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  for (let i = 0; i < 2; i++) {
    const d = i ? -1 : 1
    s.add(prop('spiral', '#e2f4ff', 0, 520, (k, out) => { put(out, c.x + d * 0.9 * CARD_W * (1 - k), c.y + 0.12, c.z, 0.26 + 0.1 * k, k * 10 * d); return k < 0.9 ? 1 : (1 - k) * 10 }))
  }
  s.mark(240, 'airbeat'); s.mark(400, 'airbeat')
  for (const t of list) s.contact(t, 500, { sound: 'tick' })
  return s.seal()
}
/** Lift, settle, pull back, charge, one thump at contact, then bounce back to the slot. Any card. */
export const tackle: Definition = cast => { const s = new Scene(cast); charge(s, targets(cast), { sound: 'thump' }); return s.seal() }

/** The attacks of the deck, by key. */
export const ATTACKS = {
  'RCL_001/Gnaw': gnaw, 'RCL_002/Ram': ram, 'FST_003/Gust': gust, 'RCL_003/Panic Poison': panic, 'RCL_003/Cutting Wind': cutting, 'DAA_001/Dizzying Poison': dizzying, 'DAA_001/Blasting Wind': blasting,
  'UNB_009/Radar Eyes': radar, 'UNB_009/Flop': flop, 'UNB_011/Assassin Flight': assassin, 'UNB_011/Poison Powder': poisonPowder, 'SIT_002/Miracle Powder': miracle, 'SIT_002/Gust': gustSit,
}
