import { Vector3 } from 'three'
import type { BattleOutcome } from '../../../shared/battle.ts'
import { CARD_W } from '../../../shared/layout.ts'
import type { CardPose } from '../actionCam.ts'
import { type DeepPartial, emitterLook, partClock, resolveShared, validatePreset, vary } from './authoring.ts'
import { cardOf, flat, hop, lunge, lungeTimes } from './moves.ts'
import { LOOKS, Scene, ahead, curve, heading, lifted, prop, put, ring, targets, wobble } from './parts.ts'
import type {
  AssassinPreset, BeatSetting, BlastingPreset, BugCatchingPreset, ChargePreset, CuttingPreset, DizzyingPreset, FlopPreset, GnawPreset, GustPreset,
  GustSitPreset, HoppingPreset, IncensePreset, JaninePreset, KogaPreset, LeafCurlPreset, MiraclePreset, MistPreset, NetBallPreset, PanicPreset,
  ProfessorPreset, RadarPreset, RodPreset, ShellSplitPreset, SwitchPreset, TricoloredPreset, TurffieldPreset, WithShared,
} from './presets.ts'
import type { BuiltDefinition, Cast, SharedDefaults, Timeline } from './types.ts'

export { FAIRY_MIST_EXAMPLE, MIST_POISON, varyMist } from './presets.ts'
type Flow = Extract<BattleOutcome, { what: 'cards' }>
const UP = new Vector3(0, 1, 0)
const aim = (cast: Cast, list: { pose: CardPose }[]): CardPose => list[0]?.pose ?? ahead(cast, Math.max(1.1, 2 * Math.abs(cast.source.p.z)))
const flows = (cast: Cast): Flow[] => cast.action.outcomes.filter((o): o is Flow => o.what === 'cards')
const pair = (cast: Cast): [CardPose, CardPose] => {
  const sw = cast.action.outcomes.find(o => o.what === 'switch')
  return sw && sw.what === 'switch' ? [cast.at(sw.from), cast.at(sw.to)] : [cast.source, ahead(cast)]
}
const opacityAt = (o: { from: number; to: number }, k: number) => o.from + (o.to - o.from) * k
const fadeOpacity = (ms: number, f: { startMs: number; durationMs: number }) => ms < f.startMs ? 1 : Math.max(0, 1 - (ms - f.startMs) / f.durationMs)
const sineOpacity = (k: number, peak: number, rate: number) => peak * Math.sin(Math.PI * Math.min(1, k * rate))
const glowOpacity = (k: number, g: { opacity: { from: number; to: number }; opacityPeak?: number; opacityRate?: number }) => g.opacityPeak !== undefined ? sineOpacity(k, g.opacityPeak, g.opacityRate ?? 1) : opacityAt(g.opacity, k)
const pick = <T extends object>(base: T, override: DeepPartial<T> | undefined, label: string): T => override ? vary(base, override, label) : base

/** A builder takes a preset and returns a definition. Validation happens when the preset is given. */
function make<P extends WithShared>(label: string, build: (cast: Cast, preset: P, shared: SharedDefaults) => Timeline, extra?: (preset: P) => void): (preset: P) => BuiltDefinition {
  return preset => {
    validatePreset(preset, label)
    extra?.(preset)
    const shared = resolveShared(preset.shared)
    const definition = ((cast: Cast) => build(cast, preset, shared)) as BuiltDefinition
    return Object.assign(definition, { shared })
  }
}

/** Poison Powder's fog: a puff, a drifting cloud that reaches contact at `travelMs`, and a fade on its own clock. */
export const mist = make<MistPreset>('mist', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), src = cast.source.p, c = pose.p
  s.see(pose)
  const launch = 0
  s.mark(launch, preset.sounds.launch, { look: emitterLook(LOOKS.puff[0], preset.puff, 'mist.puff'), pose: lifted(cast.source), rate: preset.puff.rate })
  const cloud = preset.cloud, rate = cloud.rate ?? 1
  const baseDuration = Math.max(cloud.travelMs, cloud.growMs, preset.fade.startMs + preset.fade.durationMs)
  const clock = partClock(launch, baseDuration, rate, 'mist.cloud')
  s.add(prop('cloud', cloud.color, clock.from, clock.to, (k, out) => {
    const t = clock.local(k)
    const travel = Math.min(1, t / cloud.travelMs), grow = Math.min(1, t / cloud.growMs)
    put(out, src.x + (c.x - src.x) * travel, src.y + 0.2 + 0.1 * Math.sin((t / 1000) * 5 * cloud.bobRate), src.z + (c.z - src.z) * travel, 0.6 + 0.5 * grow)
    return fadeOpacity(t, preset.fade)
  }))
  if (preset.glitter) {
    const g = preset.glitter, gc = partClock(g.fromMs, g.spanMs, g.rate, 'mist.glitter')
    for (let i = 0; i < g.count; i++) {
      const a = wobble(i) * Math.PI * 2, r = g.spread * (0.35 + 0.65 * wobble(i + 3)), lift = 0.08 * wobble(i + 7)
      s.add(prop('starburst', g.color, gc.from, gc.to, (k, out) => {
        const angle = a + k * g.spinRate * Math.PI
        put(out, c.x + Math.cos(angle) * r * k, c.y + g.height + lift * Math.sin(Math.PI * k), c.z + Math.sin(angle) * r * k, g.size0 + g.sizeGrow * k, angle * g.spinRate)
        return sineOpacity(k, g.opacityPeak, g.opacityRate)
      }))
    }
  }
  const contact = launch + cloud.travelMs / rate
  for (const t of list) s.contact(t, contact, { sound: preset.sounds.contact, conditionsAt: contact })
  return s.seal()
}, preset => {
  if (!(preset.cloud.travelMs > 0) || !(preset.cloud.growMs > 0)) throw new Error('mist: cloud travelMs and growMs must be above 0')
  if (preset.glitter && (!(preset.glitter.spanMs > 0) || !(preset.glitter.count > 0))) throw new Error('mist: glitter spanMs and count must be above 0')
})
/** Alias for the mist builder. */
export const buildMist = mist

/** Tackle and Ram: one charge whose contact time comes from its separated approach, wind-up and strike. */
export const charge = make<ChargePreset>('charge', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), missed = !!cast.action.missed
  s.see(pose)
  const times = lungeTimes(preset.move.timing)
  s.move(lunge(cast, pose, { missed, lift: preset.move.lift, timing: preset.move.timing }))
  s.mark(times.windUpEnd, preset.launch.sound)
  if (missed) { s.mark(preset.miss.atMs, preset.miss.sound); return s.seal() }
  const t = list[0]
  if (t) {
    const u = flat(cast.source, pose), push = { x: u.x * preset.hit.push, z: u.z * preset.hit.push }
    s.contact(t, times.contact, { sound: preset.hit.sound, look: emitterLook(LOOKS.dust[0], preset.hit.look, 'charge.hit.look'), push, recoil: preset.hit.recoil })
  } else {
    const r = preset.hit.ring
    s.add(ring(r.color, { x: pose.p.x, y: pose.p.y + 0.03, z: pose.p.z }, times.contact, times.contact + r.durationMs, r.r0, r.r1))
  }
  return s.seal()
})

/** Gnaw: two tooth arcs close in on the target, index by index. */
export const gnaw = make<GnawPreset>('gnaw', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  preset.arcs.forEach((a, i) => {
    const side = i ? -1 : 1, clock = partClock(a.fromMs, a.spanMs, a.rate, 'gnaw.arc')
    s.add(prop('arc', a.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k), j = Math.min(1, t / a.closeMs)
      put(out, c.x + side * CARD_W * a.spread * (1 - j), c.y + a.height, c.z, a.size, i ? Math.PI : 0)
      return j < 1 ? 1 : fadeOpacity(t, a.fade)
    }))
  })
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs })
  return s.seal()
})

/** Gust: loose leaves sweep across the target around a spiral. */
export const gust = make<GustPreset>('gust', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  preset.leaves.forEach((leaf, i) => {
    const clock = partClock(leaf.fromMs, leaf.spanMs, leaf.rate, 'gust.leaf')
    s.add(prop('leaf', leaf.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k), spread = leaf.travelW * CARD_W
      put(out, c.x - spread / 2 + spread * k, c.y + leaf.height + leaf.bob * wobble(i), c.z + (i - (preset.leaves.length - 1) / 2) * leaf.spacing, leaf.size, k * 6 * leaf.spinRate + i)
      return fadeOpacity(t, leaf.fade)
    }))
  })
  const sp = preset.spiral, sc = partClock(sp.fromMs, sp.spanMs, sp.rate, 'gust.spiral')
  s.add(prop('spiral', sp.color, sc.from, sc.to, (k, out) => {
    put(out, c.x, c.y + sp.height, c.z, sp.size0 + sp.sizeGrow * k, k * 8 * sp.spinRate)
    return sp.fade ? fadeOpacity(sc.local(k), sp.fade) : sp.opacity ? opacityAt(sp.opacity, k) : 1
  }))
  for (const t of list) s.contact(t, preset.sounds.contact.atMs, { sound: preset.sounds.contact.sound })
  return s.seal()
})

/** Panic Poison: a pulsing cloud bursts and splits into drifting pieces. */
export const panic = make<PanicPreset>('panic', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = cast.source.p, to = pose.p
  s.see(pose)
  const cl = preset.cloud, cc = partClock(0, cl.spanMs, cl.rate, 'panic.cloud')
  s.add(prop('cloud', cl.color, cc.from, cc.to, (k, out) => {
    put(out, c.x, c.y + cl.height, c.z, cl.size0 + cl.pulseAmount * Math.sin(k * 9 * cl.pulseRate))
    return opacityAt(cl.opacity, k)
  }))
  s.mark(preset.burst.atMs, preset.burst.sound, { look: emitterLook(LOOKS.puff[0], preset.puff, 'panic.puff'), pose: lifted(cast.source, preset.burst.lift), rate: preset.puff.rate })
  preset.pieces.forEach((pc, i) => {
    const clock = partClock(pc.fromMs, pc.spanMs, pc.rate, 'panic.piece'), a = i * 2.1
    s.add(prop('cloud', pc.color, clock.from, clock.to, (k, out) => {
      put(out, c.x + (to.x - c.x) * k + Math.cos(a) * pc.swirl * k, c.y + pc.height + pc.bob * Math.sin(Math.PI * k), c.z + (to.z - c.z) * k + Math.sin(a) * pc.swirl * k, pc.size0 * (1 - pc.sizeShrink * k))
      return opacityAt(pc.opacity, k)
    }))
  })
  for (const t of list) { s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs }); if (!t.hit) s.conditions(t, preset.contact.conditionsAtMs) }
  return s.seal()
})

/** Cutting Wind: two thin crossing air blades whistle past the defender. */
export const cutting = make<CuttingPreset>('cutting', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  preset.blades.forEach((a, i) => {
    const clock = partClock(a.fromMs, a.spanMs, a.rate, 'cutting.blade'), d = i ? -1 : 1
    s.add(prop('blade', a.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k)
      put(out, c.x - d * a.acrossW * CARD_W * (1 - 2 * k), c.y + a.height, c.z + d * a.depthW * CARD_W * (2 * k - 1), a.size, heading(d * a.yawForward, -d * a.yawSide * (1 - 2 * k)))
      return t < a.fadeInMs ? t / a.fadeInMs : Math.max(0, 1 - (t - a.fadeInMs) / a.fadeOutMs)
    }))
  })
  for (const t of list) s.contact(t, preset.sounds.contact.atMs, { sound: preset.sounds.contact.sound })
  return s.seal()
})

/** Dizzying Poison: twin spirals coil around the target; only what it applied is shown. */
export const dizzying = make<DizzyingPreset>('dizzying', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  for (const sound of preset.sounds) s.mark(sound.atMs, sound.sound)
  preset.spirals.forEach(sp => {
    const clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'dizzying.spiral')
    s.add(prop('spiral', sp.color, clock.from, clock.to, (k, out) => {
      put(out, c.x, c.y + sp.height, c.z, sp.size0 + sp.sizeGrow * k, k * 9 * sp.spinRate + sp.phase)
      return fadeOpacity(clock.local(k), sp.fade!)
    }))
  })
  for (const t of list) {
    if (t.prevented) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound })
    else s.conditions(t, preset.contact.atMs, preset.contact.conditionsSpanMs)
  }
  return s.seal()
})

/** Blasting Wind: a widening pressure ring scatters leaves with a bass rush. */
export const blasting = make<BlastingPreset>('blasting', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p, src = cast.source.p
  s.see(pose)
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const r = preset.ring, rc = partClock(r.fromMs, r.spanMs, r.rate, 'blasting.ring')
  s.add(prop('ring', r.color, rc.from, rc.to, (k, out) => {
    put(out, src.x, src.y + r.height, src.z, r.r0 + (r.r1 - r.r0) * k)
    return fadeOpacity(rc.local(k), r.fade)
  }))
  preset.leaves.forEach((leaf, i) => {
    const clock = partClock(leaf.fromMs, leaf.spanMs, leaf.rate, 'blasting.leaf'), a = i * 0.8 + 0.3
    s.add(prop('leaf', leaf.color, clock.from, clock.to, (k, out) => {
      put(out, src.x + (c.x - src.x) * k + Math.cos(a) * leaf.swirl * k, c.y + leaf.height, src.z + (c.z - src.z) * k + Math.sin(a) * leaf.swirl * k, leaf.size, k * 5 * leaf.spinRate + i)
      const t = clock.local(k), f = leaf.fade
      return t < f.startMs ? 1 : Math.max(0, f.gain !== undefined ? (1 - t / clock.durationMs) * f.gain : 1 - (t - f.startMs) / f.durationMs)
    }))
  })
  for (const t of list) s.contact(t, preset.sounds.contact.atMs, { sound: preset.sounds.contact.sound })
  return s.seal()
})

/** Radar Eyes: a scanning ring pings over the deck, and card backs travel to the hand. */
export const radar = make<RadarPreset>('radar', (cast, preset, shared) => {
  const s = new Scene(cast, shared), src = cast.source.p
  s.mark(preset.launch.atMs, preset.launch.sound)
  const r = preset.ring, rc = partClock(r.fromMs, r.spanMs, r.rate, 'radar.ring')
  s.add(prop('ring', r.color, rc.from, rc.to, (k, out) => { put(out, src.x, src.y + r.height, src.z, r.r0 + (r.r1 - r.r0) * k); return 1 - k }))
  let n = 0
  for (const o of cast.action.outcomes) if (o.what === 'cards') {
    const card = pick(preset.cards, preset.cards.per?.[n], 'radar.cards'), clock = partClock(card.fromMs, card.spanMs, card.rate, 'radar.card')
    const a = s.see(cast.at(o.from)), b = s.see(cast.at(o.to))
    s.add(prop('cardback', card.color, clock.from, clock.to, (k, out) => { out.p.lerpVectors(a.p, b.p, k); out.p.y += card.arcHeight * Math.sin(Math.PI * k); out.q.copy(a.q); out.s = a.s; return 1 }, card.rim ?? shared.cardbackRim))
    n++
  }
  return s.seal()
})

/** Flop: a tumbling hop, a soft slap on landing and a small rebound. */
export const flop = make<FlopPreset>('flop', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), src = cast.source, id = cardOf(cast.action.source)
  const hopClock = partClock(0, preset.hop.spanMs, preset.hop.rate, 'flop.hop'), contact = hopClock.to
  s.move(hop(id, src, src, hopClock.from, hopClock.to - hopClock.from, preset.hop.height, preset.hop.turns))
  const rec = partClock(contact, preset.rebound.durationMs, preset.rebound.rate, 'flop.rebound')
  s.move({ id, from: rec.from, to: rec.to, sample: (ms, out) => { const k = (ms - rec.from) / (rec.to - rec.from); out.p.copy(src.p); if (k > 0 && k < 1) out.p.y += preset.rebound.height * Math.sin(Math.PI * k); out.q.copy(src.q); out.s = src.s } })
  if (list[0]) s.contact(list[0], contact, { sound: preset.contact.sound, look: emitterLook(LOOKS.impact[0], preset.contact.look, 'flop.contact.look') })
  else s.impact(contact, preset.contact.sound)
  return s.seal()
})

/** Assassin Flight: a narrow streak curves past the Active to the chosen Bench card. */
export const assassin = make<AssassinPreset>('assassin', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), a = cast.source.p.clone(), b = pose.p.clone()
  const tcfg = preset.trail
  const { x, z, len } = flat(cast.source, pose), bend = new Vector3(-z * (tcfg.sideFactor * len + tcfg.sideBase), tcfg.arcHeight, x * (tcfg.sideFactor * len + tcfg.sideBase)).add(a.clone().lerp(b, 0.5))
  s.see(pose)
  s.mark(preset.launch.atMs, preset.launch.sound)
  const clock = partClock(tcfg.fromMs, tcfg.spanMs, tcfg.rate, 'assassin.trail'), contact = clock.to
  s.add(prop('blade', tcfg.color, clock.from, clock.to, (k, out) => {
    const p = curve(a, b, bend, k, new Vector3()), q = curve(a, b, bend, Math.min(1, k + tcfg.lead), new Vector3())
    put(out, p.x, p.y + tcfg.height, p.z, tcfg.size, heading(q.x - p.x, q.z - p.z))
    return fadeOpacity(clock.local(k), tcfg.fade)
  }))
  for (const t of list) s.contact(t, contact, { sound: preset.contact.sound })
  return s.seal()
})

/** Miracle Powder: prismatic dust strikes with a chime; an applied condition tints the finish. */
export const miracle = make<MiraclePreset>('miracle', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  preset.bursts.forEach((burst, i) => {
    const clock = partClock(burst.fromMs, burst.spanMs, burst.rate, 'miracle.burst'), a = i * 1.26
    s.add(prop('starburst', burst.color, clock.from, clock.to, (k, out) => {
      put(out, c.x + Math.cos(a) * burst.spread * k, c.y + burst.height, c.z + Math.sin(a) * burst.spread * k, burst.size0 + burst.sizeGrow * k, k * 3 * burst.spinRate)
      return opacityAt(burst.opacity, k)
    }))
  })
  for (const t of list) {
    s.contact(t, preset.contact.atMs, { sound: preset.contact.sound })
    const k = t.conditions[0]
    if (k) {
      const clock = partClock(preset.contact.atMs, preset.glow.spanMs, preset.glow.rate, 'miracle.glow')
      s.add(prop('glow', shared.conditions[k], clock.from, clock.to, (f, out) => {
        put(out, t.pose.p.x, t.pose.p.y + preset.glow.height, t.pose.p.z, preset.glow.size0 + preset.glow.sizeGrow * f)
        return opacityAt(preset.glow.opacity, f)
      }))
    }
  }
  return s.seal()
})

/** Gust: two tight wing-shaped vortices converge with a double air beat. */
export const gustSit = make<GustSitPreset>('gustSit', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  preset.spirals.forEach((sp, i) => {
    const clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'gustSit.spiral'), d = i ? -1 : 1
    s.add(prop('spiral', sp.color, clock.from, clock.to, (k, out) => {
      put(out, c.x + d * sp.offsetW * CARD_W * (1 - k), c.y + sp.height, c.z, sp.size0 + sp.sizeGrow * k, k * 10 * d * sp.spinRate)
      return fadeOpacity(clock.local(k), sp.fade!)
    }))
  })
  for (const at of preset.beats.atMs) s.mark(at, preset.beats.sound)
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound })
  return s.seal()
})

/** Card backs that go from one place to another, one beat after another, with indexed per-beat overrides. */
function beats(s: Scene, cast: Cast, o: Flow, base: BeatSetting): number {
  const a = s.see(cast.at(o.from)), b = s.see(cast.at(o.to)), n = Math.min(7, o.n ?? 1)
  let end = base.fromMs
  for (let i = 0; i < n; i++) {
    const cfg = pick(base, base.per?.[i], 'beats'), gap = cfg.gapMs / cfg.rate, start = cfg.fromMs + i * gap, clock = partClock(start, cfg.spanMs, cfg.rate, 'beats')
    if (cfg.tap) s.mark(start, cfg.tap)
    s.add(prop('cardback', cfg.color, clock.from, clock.to, (k, out) => { out.p.lerpVectors(a.p, b.p, k); out.p.y += cfg.arcHeight * Math.sin(Math.PI * k); out.q.copy(a.q); out.s = a.s; return 1 }, cfg.rim ?? s.shared.cardbackRim))
    end = Math.max(end, clock.to)
  }
  return end
}

/** Adaptive Evolution of the Caterpie: the card curls up in leaves that rise around it. */
export const leafCurl = make<LeafCurlPreset>('leafCurl', (cast, preset, shared) => {
  const s = new Scene(cast, shared), c = cast.source.p
  s.see(cast.source)
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const g = preset.glow, gc = partClock(g.fromMs, g.spanMs, g.rate, 'leafCurl.glow')
  s.add(prop('glow', g.color, gc.from, gc.to, (k, out) => { put(out, c.x, c.y + g.height, c.z, g.size0 + g.sizeGrow * k); return glowOpacity(k, g) }))
  preset.leaves.forEach((leaf, i) => {
    const clock = partClock(leaf.fromMs, leaf.spanMs, leaf.rate, 'leafCurl.leaf'), a = i * 1.047
    s.add(prop('leaf', leaf.color, clock.from, clock.to, (k, out) => {
      const r = leaf.radius0 * (1 - k * leaf.radiusShrink), angle = a + k * leaf.orbitSpin
      put(out, c.x + Math.cos(angle) * r, c.y + leaf.height + leaf.rise * k, c.z + Math.sin(angle) * r, leaf.size0 * (1 - leaf.sizeShrink * k), a + k * leaf.spinRate)
      return sineOpacity(k, leaf.opacityPeak, leaf.opacityRate)
    }))
  })
  return s.seal()
})

/** Adaptive Evolution of the Metapod: the shell splits in two and the light comes out. */
export const shellSplit = make<ShellSplitPreset>('shellSplit', (cast, preset, shared) => {
  const s = new Scene(cast, shared), c = cast.source.p
  s.see(cast.source)
  s.mark(preset.sounds.burst.atMs, preset.sounds.burst.sound)
  const g = preset.glow, gc = partClock(g.fromMs, g.spanMs, g.rate, 'shellSplit.glow')
  s.add(prop('glow', g.color, gc.from, gc.to, (k, out) => { put(out, c.x, c.y + g.height, c.z, g.size0 + g.sizeGrow * k); return glowOpacity(k, g) }))
  preset.arcs.forEach((a, i) => {
    const clock = partClock(a.fromMs, a.spanMs, a.rate, 'shellSplit.arc'), d = i ? 1 : -1
    s.add(prop('arc', a.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k), j = Math.max(0, Math.min(1, (t - a.openFromMs) / a.openDurationMs))
      put(out, c.x, c.y + a.height + a.rise * j, c.z + d * a.depth * j, a.size, (i ? Math.PI : 0) + j * a.turn)
      return opacityAt(a.opacity, k)
    }))
  })
  return s.seal()
})

/** Tricolored Scales: three coloured streams fan out; only the conditions that land are shown. */
export const tricolored = make<TricoloredPreset>('tricolored', (cast, preset, shared) => {
  const s = new Scene(cast, shared), c = cast.source.p, list = targets(cast)
  s.see(cast.source)
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  preset.trails.forEach((trail, i) => {
    const clock = partClock(trail.fromMs, trail.spanMs, trail.rate, 'tricolored.trail'), a = (i - 1) * 0.6, dx = Math.sin(a), dz = -Math.cos(a)
    s.add(prop('trail', trail.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k), len = trail.length * Math.min(1, t / trail.growMs)
      put(out, c.x + dx * (trail.startOffset + len / 2), c.y + trail.height, c.z + dz * (trail.startOffset + len / 2), len, heading(dx, dz))
      return fadeOpacity(t, trail.fade)
    }))
  })
  for (const t of list) if (t.conditions.length) s.conditions(t, preset.conditions.atMs, preset.conditions.spanMs)
  return s.seal()
})

/** Koga's Trap: a point gathers, a dart flies with a tapering trail, it strikes and leaves condition marks. */
export const koga = make<KogaPreset>('koga', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), t = list[0], top = new Vector3(cast.source.p.x, cast.source.p.y + preset.gather.height, cast.source.p.z)
  const to = (t ? t.pose : ahead(cast)).p.clone().add(new Vector3(0, 0.1, 0))
  s.see(cast.source)
  const g = preset.gather, gc = partClock(g.fromMs, g.spanMs, g.rate, 'koga.gather')
  s.add(prop('glow', g.color, gc.from, gc.to, (k, out) => { put(out, top.x, top.y, top.z, g.size0 + g.sizeGrow * k); return opacityAt(g.opacity, k) }))
  const d = preset.dart, dc = partClock(d.fromMs, d.spanMs, d.rate, 'koga.dart')
  s.add(prop('dart', d.color, dc.from, dc.to, (k, out) => { const p = top.clone().lerp(to, k); put(out, p.x, p.y + d.height, p.z, d.size, heading(to.x - top.x, to.z - top.z)) }))
  const tr = preset.trail, tc = partClock(tr.fromMs, tr.spanMs, tr.rate, 'koga.trail')
  s.add(prop('trail', tr.color, tc.from, tc.to, (k, out) => {
    const tLocal = tc.local(k), head = Math.min(1, tLocal / tr.headSpanMs), tail = Math.max(0, head - tr.maxTrail), a = top.clone().lerp(to, tail), b = top.clone().lerp(to, head), mid = a.clone().lerp(b, 0.5), len = Math.max(tr.minLength, a.distanceTo(b))
    put(out, mid.x, mid.y + tr.height, mid.z, len, heading(b.x - a.x, b.z - a.z)); return fadeOpacity(tLocal, tr.fade)
  }))
  s.mark(preset.launch.atMs, preset.launch.sound)
  const puff = emitterLook(LOOKS.puff[0], preset.puff, 'koga.puff')
  if (t?.hit) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, look: puff, conditionsAt: preset.contact.conditionsAtMs, span: preset.contact.conditionsSpanMs })
  else { s.impact(preset.contact.atMs, preset.contact.sound, puff, lifted({ p: to, q: cast.source.q, s: cast.source.s })); if (t) s.conditions(t, preset.contact.conditionsAtMs, preset.contact.conditionsSpanMs) }
  return s.seal()
})

/** Professor's Research: a paper sweep toward the discard, then the draw beats. */
export const professor = make<ProfessorPreset>('professor', (cast, preset, shared) => {
  const s = new Scene(cast, shared), fl = flows(cast), thrown = fl.find(o => o.fronts), drawn = fl.find(o => !o.fronts)
  const [from, to] = thrown ? [cast.at(thrown.from), cast.at(thrown.to)] : pair(cast)
  s.see(to)
  s.mark(preset.launch.atMs, preset.launch.sound)
  const sw = preset.sweep, clock = partClock(sw.fromMs, sw.spanMs, sw.rate, 'professor.sweep')
  s.add(prop('sweep', sw.color, clock.from, clock.to, (k, out) => {
    out.p.lerpVectors(from.p, to.p, k); out.p.y += sw.lift; out.q.setFromAxisAngle(UP, k * sw.turn); out.s = sw.size
    return opacityAt(sw.opacity, k)
  }))
  if (drawn) beats(s, cast, drawn, preset.beats)
  return s.seal()
})

/** Hop: three card backs hop one after another, each with a light tap. */
export const hopping = make<HoppingPreset>('hopping', (cast, preset, shared) => {
  const s = new Scene(cast, shared), [from, to] = pair(cast), fl = flows(cast)
  preset.hops.forEach(h => {
    const a = fl[0] ? s.see(cast.at(fl[0].from)) : from, b = fl[0] ? s.see(cast.at(fl[0].to)) : to, clock = partClock(h.fromMs, h.spanMs, h.rate, 'hopping.hop')
    s.mark(clock.to, preset.tap)
    s.add(prop('cardback', h.color, clock.from, clock.to, (k, out) => { out.p.lerpVectors(a.p, b.p, k); out.p.y += h.height * Math.sin(Math.PI * k); out.q.copy(a.q); out.s = a.s; return 1 }, h.rim ?? shared.cardbackRim))
  })
  return s.seal()
})

/** Janine: four shadowed card backs fan out, and two slip away with a whisper. */
export const janine = make<JaninePreset>('janine', (cast, preset, shared) => {
  const s = new Scene(cast, shared), c = cast.source.p
  s.see(cast.source)
  preset.cards.forEach((card, i) => {
    const clock = partClock(card.fromMs, card.spanMs, card.rate, 'janine.card'), base = preset.angleStart + i * preset.angleStep
    s.add(prop('cardback', card.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k), angle = base + (card.away ? k * card.turn : 0)
      const awayT = Math.max(0, (t - card.awayFade.startMs) / card.awayFade.durationMs)
      const r = card.radius * Math.min(1, t / card.growMs) + (card.away ? card.awayRadius * awayT : 0)
      put(out, c.x + Math.sin(angle) * r * card.spread, c.y + card.liftStep * i, c.z + Math.cos(angle) * r * card.spread, card.size, angle)
      return card.away ? 1 - Math.min(1, awayT) : card.opacity
    }, card.rim ?? shared.cardbackRim))
  })
  for (const sound of preset.sounds) s.mark(sound.atMs, sound.sound)
  return s.seal()
})

/** Net Ball: a green mesh closes over the deck with a click. */
export const netBall = make<NetBallPreset>('netBall', (cast, preset, shared) => {
  const s = new Scene(cast, shared), fl = flows(cast), pose = fl[0] ? s.see(cast.at(fl[0].from)) : cast.source
  s.mark(preset.sound.atMs, preset.sound.sound)
  const n = preset.net, clock = partClock(n.fromMs, n.spanMs, n.rate, 'netBall.net')
  s.add(prop('net', n.color, clock.from, clock.to, (k, out) => {
    const t = clock.local(k)
    put(out, pose.p.x, pose.p.y + n.height * (1 - k) + n.lift, pose.p.z, n.sizeEnd + n.sizeOpen * (1 - Math.min(1, k * n.closeRate)), heading(0, 1) + k * n.spinRate)
    return Math.min(1, t / n.fadeInMs) * (t < n.fadeOut.startMs ? 1 : Math.max(0, 1 - (t - n.fadeOut.startMs) / n.fadeOut.durationMs))
  }))
  return s.seal()
})

/** Evolution Incense: a curling plume rises from the deck with an airy swell. */
export const incense = make<IncensePreset>('incense', (cast, preset, shared) => {
  const s = new Scene(cast, shared), fl = flows(cast), pose = fl[0] ? s.see(cast.at(fl[0].from)) : cast.source
  s.mark(preset.launch.atMs, preset.launch.sound)
  preset.clouds.forEach((cl, i) => {
    const clock = partClock(cl.fromMs, cl.spanMs, cl.rate, 'incense.cloud')
    s.add(prop('cloud', cl.color, clock.from, clock.to, (k, out) => {
      put(out, pose.p.x + Math.sin(k * cl.swirlRate + i) * cl.swirlX, pose.p.y + cl.height + cl.rise * k, pose.p.z + Math.cos(k * cl.swirlRate + i) * cl.swirlZ, cl.size0 + cl.sizeGrow * k)
      return sineOpacity(k, cl.opacityPeak, cl.opacityRate)
    }))
  })
  return s.seal()
})

/** Bug Catching Set: a net sweeps through a cloud of leaves; sparkle only where cards were shown face up. */
export const bugCatching = make<BugCatchingPreset>('bugCatching', (cast, preset, shared) => {
  const s = new Scene(cast, shared), c = cast.source.p
  s.see(cast.source)
  s.mark(preset.sound.atMs, preset.sound.sound)
  const n = preset.net, nc = partClock(n.fromMs, n.spanMs, n.rate, 'bugCatching.net')
  s.add(prop('net', n.color, nc.from, nc.to, (k, out) => {
    put(out, c.x - n.offsetW + n.travelW * k, c.y + n.height, c.z, n.size, heading(0, 1))
    return fadeOpacity(nc.local(k), n.fade)
  }))
  preset.leaves.forEach((leaf, i) => {
    const clock = partClock(leaf.fromMs, leaf.spanMs, leaf.rate, 'bugCatching.leaf')
    s.add(prop('leaf', leaf.color, clock.from, clock.to, (k, out) => {
      const a = leaf.orbit + k * leaf.orbitRate
      put(out, c.x + Math.cos(a) * leaf.radius, c.y + leaf.height + leaf.bob * Math.sin(k * leaf.bobRate + i), c.z + Math.sin(a) * leaf.radius, leaf.size, k * leaf.spinRate + i)
      return sineOpacity(k, leaf.opacityPeak, leaf.opacityRate)
    }))
  })
  let nSpark = 0
  for (const o of cast.action.outcomes) if (o.what === 'cards' && o.fronts?.length) {
    const cfg = pick(preset.sparkle, preset.sparkle.per?.[nSpark], 'bugCatching.sparkle'), b = s.see(cast.at(o.to)), clock = partClock(cfg.fromMs, cfg.spanMs, cfg.rate, 'bugCatching.sparkle')
    s.add(prop('starburst', cfg.color, clock.from, clock.to, (k, out) => {
      put(out, b.p.x, b.p.y + cfg.height, b.p.z, cfg.size0 + cfg.sizeGrow * k, k * cfg.spinRate)
      return sineOpacity(k, cfg.opacityPeak, cfg.opacityRate)
    }))
    nSpark++
  }
  return s.seal()
})

/** Switch: two crossing trails follow the confirmed swap with the sliding sound. */
export const switchTrails = make<SwitchPreset>('switch', (cast, preset, shared) => {
  const s = new Scene(cast, shared), [a, b] = pair(cast).map(p => p.p)
  s.mark(preset.launch.atMs, preset.launch.sound)
  preset.trails.forEach((tr, i) => {
    const from = i === 0 ? a : b, to = i === 0 ? b : a, lift = i === 0 ? 1 : -1, clock = partClock(tr.fromMs, tr.spanMs, tr.rate, 'switch.trail')
    const bend = new Vector3((from.x + to.x) / 2, tr.bendHeight, (from.z + to.z) / 2).add(new Vector3(-(to.z - from.z), 0, to.x - from.x).multiplyScalar(tr.sideOffset * lift))
    s.add(prop('trail', tr.color, clock.from, clock.to, (k, out) => {
      const p = curve(from, to, bend, k, new Vector3()), q = curve(from, to, bend, Math.min(1, k + tr.lead), new Vector3())
      put(out, p.x, p.y + tr.height, p.z, tr.size, heading(q.x - p.x, q.z - p.z))
      return fadeOpacity(clock.local(k), tr.fade)
    }))
  })
  return s.seal()
})

/** Ordinary Rod: a line reels public selections from discard toward the deck with a ratchet. */
export const rod = make<RodPreset>('rod', (cast, preset, shared) => {
  const s = new Scene(cast, shared), fl = flows(cast)
  if (!fl.length) { s.mark(preset.empty.atMs, preset.empty.sound); return s.seal() }
  const a = s.see(cast.at(fl[0].from)), b = s.see(cast.at(fl[0].to)), tr = preset.trail, clock = partClock(tr.fromMs, tr.spanMs, tr.rate, 'rod.trail')
  s.add(prop('trail', tr.color, clock.from, clock.to, (k, out) => {
    const m = a.p.clone().lerp(b.p, 0.5), len = a.p.distanceTo(b.p)
    put(out, m.x, m.y + tr.height, m.z, Math.max(tr.minSize, len * (tr.widthBase + tr.widthGrow * (1 - Math.abs(0.5 - k) * 2))), heading(b.p.x - a.p.x, b.p.z - a.p.z))
    return sineOpacity(k, tr.opacityPeak, tr.opacityRate)
  }))
  beats(s, cast, fl[0], preset.beats)
  return s.seal()
})

/** Turffield Stadium: grass ripples from the Stadium toward the deck with a breeze. */
export const turffield = make<TurffieldPreset>('turffield', (cast, preset, shared) => {
  const s = new Scene(cast, shared), src = cast.source.p
  const flow = cast.action.outcomes.find(o => o.what === 'cards')
  const to = (flow ? cast.at((flow as Flow).to) : ahead(cast)).p
  s.mark(preset.launch.atMs, preset.launch.sound)
  preset.rings.forEach(r => {
    const clock = partClock(r.fromMs, r.spanMs, r.rate, 'turffield.ring')
    s.add(prop('ring', r.color, clock.from, clock.to, (k, out) => { put(out, src.x, src.y + r.height, src.z, r.r0 + r.rGrow * k); return sineOpacity(k, r.opacityPeak, r.opacityRate) }))
  })
  preset.leaves.forEach((leaf, i) => {
    const clock = partClock(leaf.fromMs, leaf.spanMs, leaf.rate, 'turffield.leaf')
    s.add(prop('leaf', leaf.color, clock.from, clock.to, (k, out) => {
      const p = src.clone().lerp(to, k)
      put(out, p.x + Math.sin(k * leaf.swirlRate + i) * leaf.swayX, p.y + leaf.height, p.z + wobble(i) * leaf.driftZ - leaf.driftZ / 2, leaf.size, k * leaf.spinRate + i)
      return sineOpacity(k, leaf.opacityPeak, leaf.opacityRate)
    }))
  })
  return s.seal()
})
