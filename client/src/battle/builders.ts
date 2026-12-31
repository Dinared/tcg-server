import { Vector3 } from 'three'
import type { BattleOutcome, BattlePlace } from '../../../shared/battle.ts'
import { CARD_W } from '../../../shared/layout.ts'
import type { CardPose } from '../actionCam.ts'
import { type DeepPartial, emitterLook, partClock, resolveShared, validatePreset, vary } from './authoring.ts'
import { cardOf, flat, hop, lunge, lungeTimes } from './moves.ts'
import { LOOKS, Scene, ahead, curve, heading, lifted, prop, put, ring, targets, wobble } from './parts.ts'
import type {
  AssassinPreset, AttachPreset, BeatSetting, BenchBouncePreset, BlastingPreset, BugCatchingPreset, CardFlowPreset, CardLiftPreset, ChargePreset, ChipSetting, CuttingPreset, DizzyingPreset,
  DustBumpPreset, EvolveBandsPreset, FanFlowPreset, FireBurstPreset, FlameJetPreset, FlopPreset, GatherPreset, GnawPreset, GustPreset, GustSitPreset, HammerPressPreset, HammerSwingPreset, HelixJabPreset, HoppingPreset,
  HydroTacklePreset, IncensePreset, JabPreset, JaninePreset, JawsPreset, JetSetting, JetSpiralSetting, KogaPreset, LeafCurlPreset, MiraclePreset, MistPreset, NetBallPreset, OrbPreset, PanicPreset,
  PressPreset, PrismGatherPreset, ProfessorPreset, RadarPreset, RayPreset, RaySetting, RayShardSetting, RecoveryPreset, RibbonFlowPreset, RodPreset, RollPreset, ScanSearchPreset, ShellSplitPreset,
  SpacingOutPreset, SpraySetting, SpinTurnPreset, SplitSparksPreset, StadiumBenchPreset, StarShotPreset, StatusPreset, StrandSetting, SwitchPreset, TricoloredPreset, TurffieldPreset, WavePreset,
  WaveSetting, WaterJetPreset, WithShared,
} from './presets.ts'
import type { BuiltDefinition, Cast, SharedDefaults, SoundName, Timeline } from './types.ts'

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
  if (preset.self) {
    const source = cast.action.source
    const selfHit = cast.action.outcomes.find(o => o.what === 'hit' && source.at === 'card' && o.target.at === 'card' && o.target.id === source.id)
    if (selfHit && selfHit.what === 'hit') {
      const cfg = preset.self, factor = Math.max(0, Math.min(cfg.scale.cap, cfg.scale.base + cfg.scale.perDamage * selfHit.damage)), c = cast.source.p, r = cfg.ring
      s.mark(cfg.atMs, cfg.sound)
      s.add(prop('ring', r.color, cfg.atMs, cfg.atMs + r.durationMs, (k, out) => { put(out, c.x, c.y + r.height, c.z, (r.r0 + (r.r1 - r.r0) * k) * factor); return 1 - k }))
    }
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
function beats(s: Scene, cast: Cast, o: Flow, base: BeatSetting, offsetMs = 0): number {
  const a = s.see(cast.at(o.from)), b = s.see(cast.at(o.to)), n = Math.min(7, o.n ?? 1)
  let end = offsetMs + base.fromMs
  for (let i = 0; i < n; i++) {
    const cfg = pick(base, base.per?.[i], 'beats'), gap = cfg.gapMs / cfg.rate, start = offsetMs + cfg.fromMs + i * gap, clock = partClock(start, cfg.spanMs, cfg.rate, 'beats')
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

/** Card lift and reel: card backs from a pile to the hand with an optional paper flick, glint, reel line or revealed sparkle. */
export const cardLift = make<CardLiftPreset>('cardLift', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = flows(cast)
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const anchor = list[0] ? s.see(cast.at(list[0].from)) : cast.source
  if (preset.flick) {
    const f = preset.flick, clock = partClock(f.fromMs, f.spanMs, f.rate, 'cardLift.flick')
    s.add(prop('sweep', f.color, clock.from, clock.to, (k, out) => {
      put(out, anchor.p.x, anchor.p.y + f.height, anchor.p.z, f.size0 + f.sizeGrow * k, k * f.spinRate * Math.PI)
      return sineOpacity(k, f.opacityPeak, f.opacityRate)
    }))
  }
  if (preset.glint) {
    const g = preset.glint, clock = partClock(g.fromMs, g.spanMs, g.rate, 'cardLift.glint')
    s.add(prop('starburst', g.color, clock.from, clock.to, (k, out) => {
      put(out, anchor.p.x, anchor.p.y + g.height, anchor.p.z, g.size0 + g.sizeGrow * k, k * g.spinRate * Math.PI)
      return sineOpacity(k, g.opacityPeak, g.opacityRate)
    }))
  }
  if (preset.reel) {
    const r = preset.reel, clock = partClock(r.fromMs, r.spanMs, r.rate, 'cardLift.reel')
    for (const o of list) {
      const a = s.see(cast.at(o.from)), b = s.see(cast.at(o.to))
      s.add(prop('trail', r.color, clock.from, clock.to, (k, out) => {
        const mid = a.p.clone().lerp(b.p, 0.5), len = a.p.distanceTo(b.p) * r.width
        put(out, mid.x, mid.y + r.height, mid.z, Math.max(0.02, len), heading(b.p.x - a.p.x, b.p.z - a.p.z))
        return sineOpacity(k, r.opacityPeak, r.opacityRate)
      }))
    }
  }
  list.forEach((o, gi) => beats(s, cast, o, preset.cards, gi * (preset.cards.groupGapMs ?? 0)))
  if (preset.sparkle) {
    const sp = preset.sparkle, clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'cardLift.sparkle')
    for (const o of list) if (o.fronts?.length) {
      const b = s.see(cast.at(o.to))
      s.add(prop('star', sp.color, clock.from, clock.to, (k, out) => {
        put(out, b.p.x, b.p.y + sp.height, b.p.z, sp.size0 + sp.sizeGrow * k, k * sp.spinRate)
        return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
      }))
    }
  }
  return s.seal()
}, preset => {
  if (!(preset.cards.spanMs > 0)) throw new Error('cardLift: cards spanMs must be above 0')
})

/** Scan and search: a scanning arc or ring over the source pile, then card backs hop to the hand. */
export const scanSearch = make<ScanSearchPreset>('scanSearch', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = flows(cast), pose = aim(cast, targets(cast))
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  if (preset.launch) s.mark(preset.launch.atMs, preset.launch.sound)
  const anchor = list[0] ? s.see(cast.at(list[0].from)) : cast.source
  if (preset.scan) {
    const sc = preset.scan, clock = partClock(sc.fromMs, sc.spanMs, sc.rate, 'scanSearch.scan'), dir = flat(anchor, pose)
    s.add(prop('sweep', sc.color, clock.from, clock.to, (k, out) => {
      const along = sc.arcW * (k - 0.5)
      put(out, anchor.p.x + dir.x * along, anchor.p.y + sc.height, anchor.p.z + dir.z * along, sc.size0 + sc.sizeGrow * k, k * sc.spinRate * Math.PI)
      return sineOpacity(k, sc.opacityPeak, sc.opacityRate)
    }))
  }
  if (preset.ring) {
    const r = preset.ring, clock = partClock(r.fromMs, r.spanMs, r.rate, 'scanSearch.ring')
    s.add(prop('ring', r.color, clock.from, clock.to, (k, out) => { put(out, anchor.p.x, anchor.p.y + r.height, anchor.p.z, r.r0 + (r.r1 - r.r0) * k); return sineOpacity(k, r.opacityPeak, r.opacityRate) }))
  }
  list.forEach((o, gi) => beats(s, cast, o, preset.cards, gi * (preset.cards.groupGapMs ?? 0)))
  if (preset.sparkle) {
    const sp = preset.sparkle, clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'scanSearch.sparkle')
    for (const o of list) if (o.fronts?.length) {
      const b = s.see(cast.at(o.to))
      s.add(prop('star', sp.color, clock.from, clock.to, (k, out) => {
        put(out, b.p.x, b.p.y + sp.height, b.p.z, sp.size0 + sp.sizeGrow * k, k * sp.spinRate)
        return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
      }))
    }
  }
  return s.seal()
}, preset => {
  if (!(preset.cards.spanMs > 0)) throw new Error('scanSearch: cards spanMs must be above 0')
})

/** Falling chips, drawn only for an explicit detach outcome. */
function chips(s: Scene, cast: Cast, setting: ChipSetting): void {
  for (const o of cast.action.outcomes) if (o.what === 'detach') {
    const host = s.see(cast.at(o.host)), c = host.p, n = Math.max(1, Math.min(setting.count, o.n || 1)), clock = partClock(setting.fromMs, setting.spanMs, setting.rate, 'chips')
    for (let i = 0; i < n; i++) {
      const a = wobble(i + 1) * Math.PI * 2, r = setting.spread * (0.4 + 0.6 * wobble(i + 4))
      s.add(prop('leaf', setting.color, clock.from, clock.to, (k, out) => {
        put(out, c.x + Math.cos(a) * r * k, c.y + setting.height + setting.sizeGrow * 0.1 - setting.fall * k, c.z + Math.sin(a) * r * k, setting.size0 + setting.sizeGrow * k, a + k * setting.spinRate)
        return sineOpacity(k, setting.opacityPeak, setting.opacityRate)
      }))
    }
  }
}

/** Hammer swing: a steel hammer head arcs into the target with a trail, optional sparks, ring and detach chip. */
export const hammerSwing = make<HammerSwingPreset>('hammerSwing', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), src = cast.source.p, c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const u = flat(cast.source, pose), n = { x: -u.z, z: u.x }, head = preset.head
  const path = (k: number) => {
    const along = -head.backW + (u.len + head.backW + head.overshootW) * k
    const side = head.sideStartW + (head.sideEndW - head.sideStartW) * k
    return { x: src.x + u.x * along + n.x * side, y: src.y + head.height + head.arcHeight * Math.sin(Math.PI * k), z: src.z + u.z * along + n.z * side }
  }
  const hc = partClock(head.fromMs, head.spanMs, head.rate, 'hammerSwing.head')
  s.add(prop('hammer', head.color, hc.from, hc.to, (k, out) => {
    const p = path(k)
    put(out, p.x, p.y, p.z, head.size0 + head.sizeGrow * k, heading(u.x, u.z) + Math.PI / 2 + k * head.spinRate * Math.PI)
    return sineOpacity(k, head.opacityPeak, head.opacityRate)
  }, head.rim))
  const tr = preset.trail, tc = partClock(tr.fromMs, tr.spanMs, tr.rate, 'hammerSwing.trail')
  s.add(prop('trail', tr.color, tc.from, tc.to, (k, out) => {
    const t = tc.local(k) / tc.durationMs, p0 = path(Math.max(0, t - tr.lead)), p1 = path(Math.min(1, t))
    const dx = p1.x - p0.x, dz = p1.z - p0.z
    put(out, (p0.x + p1.x) / 2, (p0.y + p1.y) / 2 + tr.height, (p0.z + p1.z) / 2, Math.max(0.04, Math.hypot(dx, dz) * tr.size), heading(dx, dz))
    return sineOpacity(t, tr.opacityPeak, tr.opacityRate)
  }))
  if (preset.sparks) {
    const sp = preset.sparks, clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'hammerSwing.sparks')
    for (let i = 0; i < sp.count; i++) {
      const a = wobble(i + 2) * Math.PI * 2
      s.add(prop('starburst', sp.color, clock.from, clock.to, (k, out) => {
        const p = path(k)
        put(out, p.x + Math.cos(a) * sp.spread * k, p.y + sp.height, p.z + Math.sin(a) * sp.spread * k, sp.size, k * sp.spinRate * Math.PI)
        return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
      }))
    }
  }
  if (preset.ring) {
    const r = preset.ring
    s.add(prop('ring', r.color, r.atMs, r.atMs + r.durationMs, (k, out) => { put(out, c.x, c.y + r.height, c.z, r.r0 + (r.r1 - r.r0) * k); return 1 - k }))
  }
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs, span: preset.contact.conditionsSpanMs })
  if (preset.chip) chips(s, cast, preset.chip)
  return s.seal()
}, preset => {
  if (!(preset.head.spanMs > 0)) throw new Error('hammerSwing: head spanMs must be above 0')
})

/** Hammer press: a hammer head drops vertically, with optional charge rim, damage-scaled shockwave rings and detach chip. */
export const hammerPress = make<HammerPressPreset>('hammerPress', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const damage = list.find(t => t.hit)?.damage ?? 0
  const factor = preset.scale ? Math.max(0, Math.min(preset.scale.cap, preset.scale.base + preset.scale.perDamage * damage)) : 1
  if (preset.charge) {
    const ch = preset.charge, clock = partClock(ch.fromMs, ch.spanMs, ch.rate, 'hammerPress.charge')
    s.add(prop('ring', ch.color, clock.from, clock.to, (k, out) => { put(out, c.x, c.y + ch.height, c.z, ch.r0 + (ch.r1 - ch.r0) * k); return sineOpacity(k, ch.opacityPeak, ch.opacityRate) }))
  }
  const h = preset.head, hc = partClock(h.fromMs, h.spanMs, h.rate, 'hammerPress.head')
  s.add(prop('hammer', h.color, hc.from, hc.to, (k, out) => {
    const drop = k * k
    put(out, c.x, c.y + h.height0 + (h.height1 - h.height0) * drop, c.z, h.size0 + h.sizeGrow * k, Math.PI / 2 + k * h.spinRate * Math.PI)
    return sineOpacity(k, h.opacityPeak, h.opacityRate)
  }, h.rim))
  for (const r of preset.rings) s.add(prop('ring', r.color, r.atMs, r.atMs + r.durationMs, (k, out) => {
    put(out, c.x, c.y + r.height, c.z, (r.r0 + (r.r1 - r.r0) * k) * factor)
    return 1 - k
  }))
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs, span: preset.contact.conditionsSpanMs })
  if (preset.chip) chips(s, cast, preset.chip)
  return s.seal()
}, preset => {
  if (!(preset.head.spanMs > 0) || !preset.rings.length) throw new Error('hammerPress: head spanMs and at least one ring are required')
  if (preset.scale && (!(preset.scale.cap > 0) || !(preset.scale.perDamage >= 0))) throw new Error('hammerPress: scale cap must be above 0 and perDamage non-negative')
})

/** Star shot: one or more stars travel to the target, with optional halos, showing impact or only applied conditions. */
export const starShot = make<StarShotPreset>('starShot', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), src = cast.source.p, c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const u = flat(cast.source, pose), n = { x: -u.z, z: u.x }
  for (const st of preset.stars) {
    const clock = partClock(st.fromMs, st.spanMs, st.rate, 'starShot.star')
    s.add(prop('star', st.color, clock.from, clock.to, (k, out) => {
      const side = st.sideW * CARD_W
      put(out, src.x + (c.x - src.x) * k + n.x * side, src.y + st.height + st.arcHeight * Math.sin(Math.PI * k) + (c.y - src.y) * k, src.z + (c.z - src.z) * k + n.z * side, st.size0 + st.sizeGrow * k, heading(u.x, u.z) + k * st.spinRate)
      return sineOpacity(k, st.opacityPeak, st.opacityRate)
    }))
  }
  if (preset.halos) for (const h of preset.halos) {
    const clock = partClock(h.fromMs, h.spanMs, h.rate, 'starShot.halo')
    s.add(prop('ring', h.color, clock.from, clock.to, (k, out) => {
      const atK = Math.max(0, Math.min(1, h.atK)), p = src.clone().lerp(c, atK)
      put(out, p.x, p.y + h.height, p.z, h.r0 + (h.r1 - h.r0) * k)
      return sineOpacity(k, h.opacityPeak, h.opacityRate)
    }))
  }
  const contact = preset.contact, at = contact.atMs
  if (contact.impact) {
    for (const t of list) {
      if (t.hit) s.contact(t, at, { sound: contact.sound, conditionsAt: contact.conditionsAtMs, span: contact.conditionsSpanMs })
      else if (t.conditions.length) {
        s.mark(at, contact.sound)
        s.conditions(t, contact.conditionsAtMs ?? at + shared.contact.conditionsDelayMs, contact.conditionsSpanMs ?? shared.contact.conditionsSpanMs)
      }
    }
  } else {
    s.mark(at, contact.sound)
    for (const t of list) if (t.conditions.length) s.conditions(t, contact.conditionsAtMs ?? at + shared.contact.conditionsDelayMs, contact.conditionsSpanMs ?? shared.contact.conditionsSpanMs)
  }
  return s.seal()
})

/** Jaws: two tooth arcs close on the target, with an optional detach chip. */
export const jaws = make<JawsPreset>('jaws', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  preset.jaws.forEach((j, i) => {
    const side = i ? -1 : 1, clock = partClock(j.fromMs, j.spanMs, j.rate, 'jaws.jaw')
    s.add(prop('arc', j.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k), close = Math.min(1, t / j.closeMs)
      put(out, c.x + side * CARD_W * j.spread * (1 - close), c.y + j.height, c.z, j.size, side > 0 ? 0 : Math.PI)
      return close < 1 ? 1 : fadeOpacity(t, j.fade)
    }))
  })
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs, span: preset.contact.conditionsSpanMs })
  if (preset.chip) chips(s, cast, preset.chip)
  return s.seal()
}, preset => {
  if (!preset.jaws.length) throw new Error('jaws: at least one jaw is required')
})

/** Dust bump: dust clouds shake around contact and grow with resolved damage above the base. */
export const dustBump = make<DustBumpPreset>('dustBump', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const damage = list.find(t => t.hit)?.damage ?? 0, span = preset.scale.fullDamage - preset.scale.baseDamage
  const extra = span > 0 ? Math.max(0, Math.min(1, (damage - preset.scale.baseDamage) / span)) : 0
  const sizeFactor = 1 + extra * preset.scale.sizeBonus, shakeFactor = 1 + extra * preset.scale.shakeBonus
  for (const cl of preset.clouds) {
    const clock = partClock(cl.fromMs, cl.spanMs, cl.rate, 'dustBump.cloud')
    s.add(prop('cloud', cl.color, clock.from, clock.to, (k, out) => {
      const a = cl.orbit + k * cl.orbitRate, r = cl.radius * (0.6 + 0.4 * k), lift = cl.height + cl.shake * shakeFactor * Math.sin(Math.PI * 2 * k * cl.shakeRate)
      put(out, c.x + Math.cos(a) * r, c.y + lift, c.z + Math.sin(a) * r, (cl.size0 + cl.sizeGrow * k) * sizeFactor, k * cl.spinRate * Math.PI)
      return sineOpacity(k, cl.opacityPeak, cl.opacityRate)
    }))
  }
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs, span: preset.contact.conditionsSpanMs })
  return s.seal()
}, preset => {
  if (!(preset.scale.fullDamage > preset.scale.baseDamage)) throw new Error('dustBump: fullDamage must be above baseDamage')
})

/** Helix jab: a twisting helix curls into a tight jab. */
export const helixJab = make<HelixJabPreset>('helixJab', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), src = cast.source.p, c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  for (const h of preset.helixes) {
    const clock = partClock(h.fromMs, h.spanMs, h.rate, 'helixJab.helix')
    s.add(prop('spiral', h.color, clock.from, clock.to, (k, out) => {
      put(out, src.x + (c.x - src.x) * k, src.y + h.height + 0.05 * Math.sin(Math.PI * k), src.z + (c.z - src.z) * k, h.size0 + h.sizeGrow * k, k * h.spinRate * Math.PI + h.phase)
      return sineOpacity(k, h.opacityPeak, h.opacityRate)
    }))
  }
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs, span: preset.contact.conditionsSpanMs })
  return s.seal()
})

/** Spin Turn: a spin and whirling slap, then crossing trails only when the swap outcome is present. */
export const spinTurn = make<SpinTurnPreset>('spinTurn', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), src = cast.source.p, c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const spin = preset.spin, sc = partClock(spin.fromMs, spin.spanMs, spin.rate, 'spinTurn.spin')
  s.add(prop('spiral', spin.color, sc.from, sc.to, (k, out) => {
    put(out, src.x, src.y + spin.height + 0.05 * Math.sin(Math.PI * k), src.z, spin.size0 + spin.sizeGrow * k, k * spin.spinRate * Math.PI)
    return sineOpacity(k, spin.opacityPeak, spin.opacityRate)
  }))
  const slash = preset.slash, slc = partClock(slash.fromMs, slash.spanMs, slash.rate, 'spinTurn.slash'), u = flat(cast.source, pose), n = { x: -u.z, z: u.x }
  s.add(prop('sweep', slash.color, slc.from, slc.to, (k, out) => {
    const along = slash.arcW * (k - 0.5)
    put(out, c.x + u.x * along * CARD_W + n.x * 0.05, c.y + slash.height, c.z + u.z * along * CARD_W + n.z * 0.05, slash.size0 + slash.sizeGrow * k, k * slash.spinRate)
    return sineOpacity(k, slash.opacityPeak, slash.opacityRate)
  }))
  for (const t of list) s.contact(t, preset.contact.atMs, { sound: preset.contact.sound, conditionsAt: preset.contact.conditionsAtMs, span: preset.contact.conditionsSpanMs })
  const sw = cast.action.outcomes.find(o => o.what === 'switch')
  if (sw && sw.what === 'switch') {
    const [a, b] = pair(cast).map(p => s.see(p).p)
    s.mark(preset.switch.launch.atMs, preset.switch.launch.sound)
    preset.switch.trails.forEach((tr, i) => {
      const from = i === 0 ? a : b, to = i === 0 ? b : a, lift = i === 0 ? 1 : -1, clock = partClock(tr.fromMs, tr.spanMs, tr.rate, 'spinTurn.trail')
      const bend = new Vector3((from.x + to.x) / 2, tr.bendHeight, (from.z + to.z) / 2).add(new Vector3(-(to.z - from.z), 0, to.x - from.x).multiplyScalar(tr.sideOffset * lift))
      s.add(prop('trail', tr.color, clock.from, clock.to, (k, out) => {
        const p = curve(from, to, bend, k, new Vector3()), q = curve(from, to, bend, Math.min(1, k + tr.lead), new Vector3())
        put(out, p.x, p.y + tr.height, p.z, tr.size, heading(q.x - p.x, q.z - p.z))
        return fadeOpacity(clock.local(k), tr.fade)
      }))
    })
  }
  return s.seal()
})


/** Water jets that travel from the source to the target, one preset entry each. */
function jets(s: Scene, from: CardPose, to: CardPose, list: readonly JetSetting[], factor = 1): void {
  const u = flat(from, to), n = { x: -u.z, z: u.x }, src = from.p
  for (const j of list) {
    const clock = partClock(j.fromMs, j.spanMs, j.rate, 'jet')
    s.add(prop('trail', j.color, clock.from, clock.to, (k, out) => {
      const along = u.len * k, side = (j.sideStartW + (j.sideEndW - j.sideStartW) * k) * CARD_W
      put(out, src.x + u.x * along + n.x * side, src.y + j.height + j.arcHeight * Math.sin(Math.PI * k), src.z + u.z * along + n.z * side, (j.size0 + j.sizeGrow * k) * factor, heading(u.x, u.z))
      return sineOpacity(k, j.opacityPeak, j.opacityRate)
    }, j.rim))
  }
}
/** Spiralling columns that wind around the path of a jet. */
function jetSpirals(s: Scene, from: CardPose, to: CardPose, list: readonly JetSpiralSetting[]): void {
  const u = flat(from, to), n = { x: -u.z, z: u.x }, src = from.p
  for (const sp of list) {
    const clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'jetSpiral')
    s.add(prop('spiral', sp.color, clock.from, clock.to, (k, out) => {
      const along = u.len * k, side = (sp.sideStartW + (sp.sideEndW - sp.sideStartW) * k) * CARD_W
      put(out, src.x + u.x * along + n.x * side, src.y + sp.height, src.z + u.z * along + n.z * side, sp.size0 + sp.sizeGrow * k, k * sp.spinRate * Math.PI + sp.phase)
      return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
    }))
  }
}
/** Breaking-wave props rolling along the path from the source to the target. */
function waves(s: Scene, from: CardPose, to: CardPose, list: readonly WaveSetting[], factor = 1): void {
  const u = flat(from, to), n = { x: -u.z, z: u.x }, src = from.p
  for (const w of list) {
    const clock = partClock(w.fromMs, w.spanMs, w.rate, 'wave')
    s.add(prop('wave', w.color, clock.from, clock.to, (k, out) => {
      const along = u.len * (w.travelStart + (w.travelEnd - w.travelStart) * k), side = (w.sideStartW + (w.sideEndW - w.sideStartW) * k) * CARD_W
      put(out, src.x + u.x * along + n.x * side, src.y + w.height, src.z + u.z * along + n.z * side, (w.size0 + w.sizeGrow * k) * factor, heading(u.x, u.z) + k * w.spinRate * Math.PI)
      return sineOpacity(k, w.opacityPeak, w.opacityRate)
    }, w.rim))
  }
}
/** Droplet bubbles around a place, each scaled by `factor`. */
function sprays(s: Scene, center: CardPose, list: readonly SpraySetting[], factor = 1): void {
  for (const sp of list) {
    const clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'spray')
    s.add(prop('bubble', sp.color, clock.from, clock.to, (k, out) => {
      const a = sp.orbit + k * sp.orbitRate
      put(out, center.p.x + Math.cos(a) * sp.spread * k, center.p.y + sp.height + sp.rise * Math.sin(Math.PI * k), center.p.z + Math.sin(a) * sp.spread * k, (sp.size0 + sp.sizeGrow * k) * factor, k * sp.spinRate * Math.PI)
      return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
    }))
  }
}
/** Ray segments that grow from the source toward the target and fade. */
function rays(s: Scene, from: CardPose, to: CardPose, list: readonly RaySetting[]): void {
  const u = flat(from, to), src = from.p
  for (const r of list) {
    const clock = partClock(r.fromMs, r.spanMs, r.rate, 'ray')
    s.add(prop('trail', r.color, clock.from, clock.to, (k, out) => {
      const t = clock.local(k), head = Math.min(1, t / r.growMs), half = u.len * head * 0.5
      put(out, src.x + u.x * half, src.y + r.height, src.z + u.z * half, Math.max(r.minLength, u.len * head * r.width), heading(u.x, u.z))
      return fadeOpacity(t, r.fade)
    }))
  }
}
/** Twisting strands that wind along a ray. */
function strands(s: Scene, from: CardPose, to: CardPose, list: readonly StrandSetting[]): void {
  const u = flat(from, to), n = { x: -u.z, z: u.x }, src = from.p
  for (const st of list) {
    const clock = partClock(st.fromMs, st.spanMs, st.rate, 'strand')
    s.add(prop('spiral', st.color, clock.from, clock.to, (k, out) => {
      const along = u.len * k, side = Math.sin(k * st.spinRate * Math.PI + st.phase) * st.sideW * CARD_W
      put(out, src.x + u.x * along + n.x * side, src.y + st.height, src.z + u.z * along + n.z * side, st.size0 + st.sizeGrow * k, k * st.spinRate * Math.PI + st.phase)
      return sineOpacity(k, st.opacityPeak, st.opacityRate)
    }))
  }
}
/** Cold shards around a struck target. */
function shards(s: Scene, center: CardPose, list: readonly RayShardSetting[]): void {
  for (const sh of list) {
    const clock = partClock(sh.fromMs, sh.spanMs, sh.rate, 'shard')
    s.add(prop('starburst', sh.color, clock.from, clock.to, (k, out) => {
      const a = sh.orbit + k * sh.orbitRate
      put(out, center.p.x + Math.cos(a) * sh.spread * k, center.p.y + sh.height, center.p.z + Math.sin(a) * sh.spread * k, sh.size0 + sh.sizeGrow * k, k * sh.spinRate * Math.PI)
      return sineOpacity(k, sh.opacityPeak, sh.opacityRate)
    }))
  }
}
/** The half-outcome contact used by water jets, waves and rays: hit impact, or condition-only marks. */
function strike(s: Scene, list: ReturnType<typeof targets>, contact: { atMs: number; sound: SoundName; conditionsAtMs?: number; conditionsSpanMs?: number }, spawnShards?: (t: (typeof list)[number]) => void): void {
  for (const t of list) {
    if (t.hit) {
      s.contact(t, contact.atMs, { sound: contact.sound, conditionsAt: contact.conditionsAtMs, span: contact.conditionsSpanMs })
      if (!t.prevented) spawnShards?.(t)
    } else if (t.conditions.length) {
      s.mark(contact.atMs, contact.sound)
      s.conditions(t, contact.conditionsAtMs ?? contact.atMs + s.shared.contact.conditionsDelayMs, contact.conditionsSpanMs ?? s.shared.contact.conditionsSpanMs)
    }
  }
}

/** Water Gun and Hydro Pump: narrow, wide, spiralling or twin jets, with wake, spray and damage scaling. */
export const waterJet = make<WaterJetPreset>('waterJet', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), srcPose = cast.source
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const damage = list.find(t => t.hit)?.damage ?? 0
  const factor = preset.scale ? Math.max(0, Math.min(preset.scale.cap, preset.scale.base + preset.scale.perDamage * damage)) : 1
  jets(s, srcPose, pose, preset.jets, factor)
  if (preset.spirals) jetSpirals(s, srcPose, pose, preset.spirals)
  if (preset.wakes) waves(s, srcPose, pose, preset.wakes, factor)
  if (preset.spray) sprays(s, pose, preset.spray, factor)
  if (preset.contact.splash) s.mark(preset.contact.splash.atMs, preset.contact.splash.sound)
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!preset.jets.length && !preset.spirals?.length && !preset.wakes?.length) throw new Error('waterJet: at least one jet, spiral or wake is required')
  if (preset.scale && (!(preset.scale.cap > 0) || !(preset.scale.perDamage >= 0) || !(preset.scale.base >= 0))) throw new Error('waterJet: scale cap must be above 0 and base and perDamage non-negative')
})

/** Surf: one or more breaking waves sweeping from the source across the target, with foam spray. */
export const surfWave = make<WavePreset>('surfWave', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), srcPose = cast.source
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const damage = list.find(t => t.hit)?.damage ?? 0
  const factor = preset.scale ? Math.max(0, Math.min(preset.scale.cap, preset.scale.base + preset.scale.perDamage * damage)) : 1
  waves(s, srcPose, pose, preset.waves, factor)
  if (preset.spray) sprays(s, pose, preset.spray, factor)
  if (preset.contact.splash) s.mark(preset.contact.splash.atMs, preset.contact.splash.sound)
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!preset.waves.length) throw new Error('surfWave: at least one wave is required')
  if (preset.scale && (!(preset.scale.cap > 0) || !(preset.scale.perDamage >= 0) || !(preset.scale.base >= 0))) throw new Error('surfWave: scale cap must be above 0 and base and perDamage non-negative')
})

/** Hydro Tackle: the charge under a bow wave, the wet thud on the opponent, and a separate self-damage mark on the return. */
export const hydroTackle = make<HydroTacklePreset>('hydroTackle', (cast, preset, shared) => {
  const s = new Scene(cast, shared), source = cast.action.source, missed = !!cast.action.missed
  const sameSource = (place: typeof source) => source.at === 'card' && place.at === 'card' && source.id === place.id
  const list = targets(cast).filter(t => !sameSource(t.place)), pose = aim(cast, list)
  s.see(pose)
  const times = lungeTimes(preset.move.timing)
  s.move(lunge(cast, pose, { missed, lift: preset.move.lift, timing: preset.move.timing }))
  s.mark(preset.launch.atMs, preset.launch.sound)
  if (missed) { s.mark(preset.miss.atMs, preset.miss.sound); return s.seal() }
  waves(s, cast.source, pose, [preset.wave])
  if (preset.spray) sprays(s, pose, preset.spray)
  const t = list[0]
  if (t) {
    if (t.hit) {
      const u = flat(cast.source, pose), push = { x: u.x * preset.hit.push, z: u.z * preset.hit.push }
      s.contact(t, times.contact, { sound: preset.hit.sound, look: emitterLook(LOOKS.dust[0], preset.hit.look, 'hydroTackle.hit.look'), push, recoil: preset.hit.recoil })
    } else if (t.conditions.length) {
      s.mark(times.contact, preset.hit.sound)
      s.conditions(t, times.contact + shared.contact.conditionsDelayMs, shared.contact.conditionsSpanMs)
    }
  } else {
    const r = preset.hit.ring
    s.add(ring(r.color, { x: pose.p.x, y: pose.p.y + 0.03, z: pose.p.z }, times.contact, times.contact + r.durationMs, r.r0, r.r1))
  }
  const selfHit = cast.action.outcomes.find(o => o.what === 'hit' && sameSource(o.target))
  if (selfHit && selfHit.what === 'hit') {
    const factor = Math.max(0, Math.min(preset.self.scale.cap, preset.self.scale.base + preset.self.scale.perDamage * selfHit.damage))
    const r = preset.self.ring, c = cast.source.p
    s.mark(preset.self.atMs, preset.self.sound)
    s.add(prop('ring', r.color, preset.self.atMs, preset.self.atMs + r.durationMs, (k, out) => {
      put(out, c.x, c.y + r.height, c.z, (r.r0 + (r.r1 - r.r0) * k) * factor)
      return 1 - k
    }))
  }
  return s.seal()
}, preset => {
  if (!(preset.self.scale.cap > 0) || !(preset.self.scale.perDamage >= 0) || !(preset.self.scale.base >= 0)) throw new Error('hydroTackle: self scale cap must be above 0 and base and perDamage non-negative')
})

/** Spacing Out: a bubble floats above the user, with a healing ring only for restored HP and condition marks only when applied. */
export const spacingOut = make<SpacingOutPreset>('spacingOut', (cast, preset, shared) => {
  const s = new Scene(cast, shared), c = cast.source.p
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const b = preset.bubble, bc = partClock(b.fromMs, b.spanMs, b.rate, 'spacingOut.bubble')
  s.add(prop('bubble', b.color, bc.from, bc.to, (k, out) => {
    const a = k * b.spinRate * Math.PI
    put(out, c.x + Math.sin(a) * b.sway, c.y + b.height + b.rise * k, c.z + Math.cos(a) * b.sway, b.size0 + b.sizeGrow * k, a)
    return sineOpacity(k, b.opacityPeak, b.opacityRate)
  }))
  for (const o of cast.action.outcomes) if (o.what === 'recovery' && o.healed > 0) {
    const target = s.see(cast.at(o.target)), hr = preset.heal, clock = partClock(hr.fromMs, hr.spanMs, hr.rate, 'spacingOut.heal')
    s.add(prop('ring', hr.color, clock.from, clock.to, (k, out) => {
      put(out, target.p.x, target.p.y + hr.height, target.p.z, hr.r0 + (hr.r1 - hr.r0) * k)
      return sineOpacity(k, hr.opacityPeak, hr.opacityRate)
    }))
  }
  for (const t of targets(cast)) if (t.conditions.length) s.conditions(t, preset.conditions.atMs, preset.conditions.spanMs)
  return s.seal()
}, preset => {
  if (!(preset.bubble.spanMs > 0) || !(preset.heal.spanMs > 0)) throw new Error('spacingOut: bubble and heal spanMs must be above 0')
})

/** Psypeam and Ice Beam: a traced ray with optional strands, contact shards and a tint glow from applied conditions. */
export const ray = make<RayPreset>('ray', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), srcPose = cast.source
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  rays(s, srcPose, pose, preset.rays)
  if (preset.strands) strands(s, srcPose, pose, preset.strands)
  strike(s, list, preset.contact, t => { if (preset.shards) shards(s, t.pose, preset.shards) })
  if (preset.tint) for (const t of list) if (t.conditions.length) {
    for (const color of new Set(t.conditions.map(k => shared.conditions[k]))) {
      const cfg = preset.tint, clock = partClock(preset.contact.atMs + cfg.delayMs, cfg.spanMs, cfg.rate, 'ray.tint')
      s.add(prop('glow', color, clock.from, clock.to, (k, out) => {
        put(out, t.pose.p.x, t.pose.p.y + cfg.height, t.pose.p.z, cfg.size0 + cfg.sizeGrow * k)
        return sineOpacity(k, cfg.opacityPeak, cfg.opacityRate)
      }))
    }
  }
  if (preset.heal) for (const o of cast.action.outcomes) if (o.what === 'recovery' && o.healed > 0) {
    const target = s.see(cast.at(o.target)), h = preset.heal, clock = partClock(h.fromMs, h.spanMs, h.rate, 'ray.heal')
    s.add(prop('glow', h.color, clock.from, clock.to, (k, out) => {
      put(out, target.p.x, target.p.y + h.height, target.p.z, h.size0 + h.sizeGrow * k)
      return sineOpacity(k, h.opacityPeak, h.opacityRate)
    }))
  }
  return s.seal()
}, preset => {
  if (!preset.rays.length) throw new Error('ray: at least one ray is required')
  if (preset.rays.some(r => !(r.growMs > 0) || !(r.width > 0))) throw new Error('ray: growMs and width must be above 0')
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

type AttachOutcome = Extract<BattleOutcome, { what: 'attach' }>
type BenchOutcome = Extract<BattleOutcome, { what: 'bench' }>
type EvolveOutcome = Extract<BattleOutcome, { what: 'evolve' }>
type RecoveryOutcome = Extract<BattleOutcome, { what: 'recovery' }>
const attaches = (cast: Cast): AttachOutcome[] => cast.action.outcomes.filter((o): o is AttachOutcome => o.what === 'attach')
const benchPuts = (cast: Cast): BenchOutcome[] => cast.action.outcomes.filter((o): o is BenchOutcome => o.what === 'bench')
const evolves = (cast: Cast): EvolveOutcome[] => cast.action.outcomes.filter((o): o is EvolveOutcome => o.what === 'evolve')
const recoveries = (cast: Cast): RecoveryOutcome[] => cast.action.outcomes.filter((o): o is RecoveryOutcome => o.what === 'recovery')
const zoneMatches = (p: BattlePlace | undefined, name: string) => p?.at === 'zone' && p.zone.toLowerCase().includes(name)
const bendFor = (a: CardPose, b: CardPose, height: number): Vector3 => {
  const u = flat(a, b), n = { x: -u.z, z: u.x }, mid = a.p.clone().lerp(b.p, 0.5)
  return new Vector3(mid.x + n.x * height * 0.25, Math.max(a.p.y, b.p.y) + height, mid.z + n.z * height * 0.25)
}
/** Condition marks for a sample that carries a condition outcome; used where added conditions must be shown. */
function showConditions(s: Scene, cast: Cast, atMs: number, spanMs: number): void {
  for (const t of targets(cast)) if (t.conditions.length) s.conditions(t, atMs, spanMs)
}

/** Recovery: optional crescent, sweep or unwind; healing light only when HP was restored, cure wisps only for cleared conditions. */
export const recovery = make<RecoveryPreset>('recovery', (cast, preset, shared) => {
  const s = new Scene(cast, shared), src = cast.source
  s.see(src)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const recs = recoveries(cast)
  if (preset.crescent) {
    const c = preset.crescent, clock = partClock(c.fromMs, c.spanMs, c.rate, 'recovery.crescent'), p = src.p
    s.add(prop('crescent', c.color, clock.from, clock.to, (k, out) => {
      put(out, p.x, p.y + c.height + c.fall * (1 - Math.min(1, k * 1.4)), p.z, c.size0 + c.sizeGrow * Math.sin(Math.PI * Math.min(1, k * 1.5)), k * c.spinRate * Math.PI * 2)
      return sineOpacity(k, c.opacityPeak, c.opacityRate)
    }, c.rim))
  }
  let hasCured = false
  for (const r of recs) {
    const target = s.see(cast.at(r.target)), c = target.p
    if (r.healed > 0) {
      const h = preset.heal, clock = partClock(h.fromMs, h.spanMs, h.rate, 'recovery.heal')
      s.add(prop('glow', h.color, clock.from, clock.to, (k, out) => {
        put(out, c.x, c.y + h.height, c.z, h.size0 + h.sizeGrow * k)
        return sineOpacity(k, h.opacityPeak, h.opacityRate)
      }))
    }
    if (r.cured.length) {
      hasCured = true
      const cu = preset.cure
      r.cured.forEach((_, ci) => {
        for (let i = 0; i < cu.count; i++) {
          const clock = partClock(cu.fromMs + ci * 40, cu.spanMs, cu.rate, 'recovery.cure'), a = wobble(i + ci * 3) * Math.PI * 2
          s.add(prop('cloud', cu.color, clock.from, clock.to, (k, out) => {
            put(out, c.x + Math.cos(a) * cu.spread * k, c.y + cu.height + cu.rise * k, c.z + Math.sin(a) * cu.spread * k, cu.size0 + cu.sizeGrow * k, k * cu.spinRate * Math.PI)
            return sineOpacity(k, cu.opacityPeak, cu.opacityRate)
          }))
        }
      })
    }
  }
  if (preset.sweep && hasCured) {
    const sw = preset.sweep
    for (const r of recs) if (r.cured.length) {
      const target = s.see(cast.at(r.target)), c = target.p, clock = partClock(sw.fromMs, sw.spanMs, sw.rate, 'recovery.sweep')
      s.add(prop('sweep', sw.color, clock.from, clock.to, (k, out) => {
        put(out, c.x + Math.cos(k * Math.PI * 2) * 0.05, c.y + sw.height + sw.lift * Math.sin(Math.PI * k), c.z, sw.size0 + sw.sizeGrow * k, k * sw.turn * Math.PI)
        return sineOpacity(k, sw.opacityPeak, sw.opacityRate)
      }))
    }
  }
  if (preset.unwind && hasCured) {
    const uw = preset.unwind
    for (const r of recs) if (r.cured.length) {
      const target = s.see(cast.at(r.target)), c = target.p
      for (let i = 0; i < uw.count; i++) {
        const clock = partClock(uw.fromMs + i * 120, uw.spanMs, uw.rate, 'recovery.unwind')
        s.add(prop('ring', uw.color, clock.from, clock.to, (k, out) => {
          put(out, c.x, c.y + uw.height, c.z, uw.r0 + (uw.r1 - uw.r0) * k, k * uw.spinRate * Math.PI * 2)
          return sineOpacity(k, uw.opacityPeak, uw.opacityRate)
        }))
      }
    }
  }
  showConditions(s, cast, preset.conditions.atMs, preset.conditions.spanMs)
  return s.seal()
}, preset => {
  if (!(preset.heal.spanMs > 0) || !(preset.cure.spanMs > 0) || !(preset.conditions.spanMs > 0)) throw new Error('recovery: heal, cure and conditions spanMs must be above 0')
})

/** Attach: rain above the deck or fountain arcs from the source, drops, pops and landing rings to ordered attach recipients. */
export const attachFlow = make<AttachPreset>('attachFlow', (cast, preset, shared) => {
  const s = new Scene(cast, shared), src = cast.source, list = attaches(cast)
  s.see(src)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const withFrom = list.find(o => o.from)
  const rainAnchor = withFrom?.from ? s.see(cast.at(withFrom.from)) : src
  if (preset.rain) {
    const r = preset.rain, clock = partClock(r.fromMs, r.spanMs, r.rate, 'attachFlow.rain')
    for (let i = 0; i < r.count; i++) {
      const a = wobble(i) * Math.PI * 2, look = i % 2 === 0 ? 'spiral' : 'cloud'
      s.add(prop(look, r.color, clock.from, clock.to, (k, out) => {
        const angle = a + k * r.spinRate * Math.PI * 2, radius = r.radius * (1 - 0.3 * k)
        put(out, rainAnchor.p.x + Math.cos(angle) * radius, rainAnchor.p.y + r.height + r.lift * Math.sin(Math.PI * k) + i * 0.03, rainAnchor.p.z + Math.sin(angle) * radius, 0.2 + 0.1 * Math.sin(Math.PI * k) * (i % 2 ? 1.1 : 0.9), angle)
        return sineOpacity(k, r.opacityPeak, r.opacityRate)
      }))
    }
  }
  const apply = (host: CardPose, cards: CardPose[], n: number, origin: CardPose) => {
    const dests = cards.length ? cards : [host], count = Math.max(1, Math.min(12, n || dests.length))
    for (let i = 0; i < count; i++) {
      const dest = dests[i % dests.length]!
      if (preset.arcs) {
        const arc = preset.arcs, clock = partClock(arc.fromMs + i * 30, arc.spanMs, arc.rate, 'attachFlow.arc'), bend = bendFor(origin, dest, arc.bendHeight)
        const a = origin.p.clone(), b = dest.p.clone()
        s.add(prop('trail', arc.color, clock.from, clock.to, (k, out) => {
          const p = curve(a, b, bend, k, new Vector3()), q = curve(a, b, bend, Math.min(1, k + 0.14), new Vector3())
          put(out, p.x, p.y + arc.height, p.z, arc.size, heading(q.x - p.x, q.z - p.z))
          return sineOpacity(k, arc.opacityPeak, arc.opacityRate)
        }))
      }
      if (preset.drops) {
        const drop = preset.drops, clock = partClock(drop.fromMs + i * 30, drop.spanMs, drop.rate, 'attachFlow.drop'), a = origin.p.clone(), b = dest.p.clone()
        s.add(prop('bubble', drop.color, clock.from, clock.to, (k, out) => {
          out.p.lerpVectors(a, b, k); out.p.y += drop.height + drop.arcHeight * Math.sin(Math.PI * k)
          out.q.setFromAxisAngle(UP, k * drop.spinRate * Math.PI * 2); out.s = drop.size0 + drop.sizeGrow * k
          return sineOpacity(k, drop.opacityPeak, drop.opacityRate)
        }))
      }
      if (preset.pops) {
        const pop = preset.pops, clock = partClock(pop.fromMs + i * 40, pop.spanMs, pop.rate, 'attachFlow.pop'), a = wobble(i + 5) * Math.PI * 2
        s.add(prop('bubble', pop.color, clock.from, clock.to, (k, out) => {
          put(out, dest.p.x + Math.cos(a) * pop.spread * (0.4 + 0.6 * k), dest.p.y + pop.height + pop.rise * k, dest.p.z + Math.sin(a) * pop.spread * (0.4 + 0.6 * k), pop.size0 + pop.sizeGrow * k, k * pop.spinRate * Math.PI)
          return sineOpacity(k, pop.opacityPeak, pop.opacityRate)
        }))
      }
    }
    const land = preset.land, clock = partClock(land.fromMs, land.spanMs, land.rate, 'attachFlow.land')
    s.add(prop('ring', land.color, clock.from, clock.to, (k, out) => {
      put(out, host.p.x, host.p.y + land.height, host.p.z, land.r0 + (land.r1 - land.r0) * k)
      return sineOpacity(k, land.opacityPeak, land.opacityRate)
    }))
  }
  if (!list.length) return s.seal()
  list.forEach(o => {
    const host = s.see(cast.at(o.host)), cards = o.cards.map(p => s.see(cast.at(p))), from = o.from ? s.see(cast.at(o.from)) : undefined
    apply(host, cards, o.n, preset.rain ? (from ?? rainAnchor) : src)
  })
  return s.seal()
}, preset => {
  if (!preset.arcs && !preset.drops && !preset.pops && !preset.rain) throw new Error('attachFlow: at least one rain, arc, drop or pop part is required')
  if (!(preset.land.spanMs > 0)) throw new Error('attachFlow: land spanMs must be above 0')
})

/** Card flow: optional wash, contracting ring or droplets along the ordered flows, then card backs and optional front sparkles. */
export const cardFlow = make<CardFlowPreset>('cardFlow', (cast, preset, shared) => {
  const s = new Scene(cast, shared)
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const list = flows(cast)
  const drawParts = (from: CardPose, to: CardPose) => {
    if (preset.wash) {
      const w = preset.wash, clock = partClock(w.fromMs, w.spanMs, w.rate, 'cardFlow.wash'), bend = bendFor(from, to, w.bendHeight)
      s.add(prop('wave', w.color, clock.from, clock.to, (k, out) => {
        const p = curve(from.p, to.p, bend, k, new Vector3())
        put(out, p.x, p.y + w.height, p.z, w.size, heading(to.p.x - from.p.x, to.p.z - from.p.z) + k * w.spinRate * Math.PI)
        return sineOpacity(k, w.opacityPeak, w.opacityRate)
      }, w.rim))
    }
    if (preset.ring) {
      const r = preset.ring, clock = partClock(r.fromMs, r.spanMs, r.rate, 'cardFlow.ring')
      s.add(prop('ring', r.color, clock.from, clock.to, (k, out) => {
        put(out, from.p.x, from.p.y + r.height, from.p.z, r.r0 + (r.r1 - r.r0) * k)
        return sineOpacity(k, r.opacityPeak, r.opacityRate)
      }))
    }
    if (preset.droplets) {
      const d = preset.droplets
      for (let i = 0; i < d.count; i++) {
        const clock = partClock(d.fromMs + i * 50, d.spanMs, d.rate, 'cardFlow.droplets'), a = wobble(i) * Math.PI * 2
        s.add(prop('bubble', d.color, clock.from, clock.to, (k, out) => {
          out.p.lerpVectors(from.p, to.p, k)
          out.p.x += Math.cos(a) * d.spread * Math.sin(Math.PI * k); out.p.z += Math.sin(a) * d.spread * Math.sin(Math.PI * k)
          out.p.y += d.height + d.arcHeight * Math.sin(Math.PI * k)
          out.q.setFromAxisAngle(UP, k * d.spinRate * Math.PI * 2); out.s = d.size0 + d.sizeGrow * k
          return sineOpacity(k, d.opacityPeak, d.opacityRate)
        }))
      }
    }
  }
  if (!list.length) { drawParts(cast.source, cast.source); return s.seal() }
  list.forEach((o, gi) => {
    const from = s.see(cast.at(o.from)), to = s.see(cast.at(o.to))
    drawParts(from, to)
    beats(s, cast, o, preset.cards, gi * (preset.cards.groupGapMs ?? 0))
    if (preset.sparkle && o.fronts?.length) {
      const sp = preset.sparkle, clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'cardFlow.sparkle')
      s.add(prop('star', sp.color, clock.from, clock.to, (k, out) => {
        put(out, to.p.x, to.p.y + sp.height, to.p.z, sp.size0 + sp.sizeGrow * k, k * sp.spinRate)
        return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
      }))
    }
  })
  return s.seal()
}, preset => {
  if (!(preset.cards.spanMs > 0)) throw new Error('cardFlow: cards spanMs must be above 0')
})

/** Gather Materials: sweep the discard cost from hand to discard, then drum out the draws from deck to hand. */
export const gather = make<GatherPreset>('gather', (cast, preset, shared) => {
  const s = new Scene(cast, shared)
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const list = flows(cast), discard = list.find(o => zoneMatches(o.from, 'hand') && zoneMatches(o.to, 'discard')), draws = list.filter(o => o !== discard)
  if (discard) {
    const from = s.see(cast.at(discard.from)), to = s.see(cast.at(discard.to)), sw = preset.sweep, clock = partClock(sw.fromMs, sw.spanMs, sw.rate, 'gather.sweep')
    s.add(prop('sweep', sw.color, clock.from, clock.to, (k, out) => {
      const p = from.p.clone().lerp(to.p, k), angle = k * sw.turn * Math.PI
      put(out, p.x + Math.cos(angle) * 0.08, p.y + sw.height + sw.lift * Math.sin(Math.PI * k), p.z + Math.sin(angle) * 0.08, sw.size0 + sw.sizeGrow * k, angle)
      return sineOpacity(k, sw.opacityPeak, sw.opacityRate)
    }))
  } else if (!list.length) {
    const sw = preset.sweep, clock = partClock(sw.fromMs, sw.spanMs, sw.rate, 'gather.sweep'), c = cast.source.p
    s.add(prop('sweep', sw.color, clock.from, clock.to, (k, out) => {
      put(out, c.x, c.y + sw.height + sw.lift * Math.sin(Math.PI * k), c.z, sw.size0 + sw.sizeGrow * k, k * sw.turn * Math.PI)
      return sineOpacity(k, sw.opacityPeak, sw.opacityRate)
    }))
  }
  draws.forEach((o, gi) => beats(s, cast, o, preset.cards, gi * (preset.cards.groupGapMs ?? 0)))
  return s.seal()
}, preset => {
  if (!(preset.sweep.spanMs > 0) || !(preset.cards.spanMs > 0)) throw new Error('gather: sweep and cards spanMs must be above 0')
})

/** Fan flow: card silhouettes fan over the pile, card backs travel and only revealed fronts sparkle. */
export const fanFlow = make<FanFlowPreset>('fanFlow', (cast, preset, shared) => {
  const s = new Scene(cast, shared)
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const list = flows(cast), anchor = list[0] ? s.see(cast.at(list[0].from)) : cast.source
  const f = preset.fan, fc = partClock(f.fromMs, f.spanMs, f.rate, 'fanFlow.fan')
  for (let i = 0; i < f.count; i++) {
    const spread = (i - (f.count - 1) / 2) / Math.max(1, f.count - 1) * Math.PI * 0.9
    s.add(prop('cardback', f.color, fc.from, fc.to, (k, out) => {
      const t = fc.local(k), grow = Math.min(1, t / Math.max(1, f.spanMs * 0.6)), angle = spread * grow, r = f.radius * grow
      put(out, anchor.p.x + Math.sin(angle) * r, anchor.p.y + f.height + f.arcHeight * Math.sin(Math.PI * grow), anchor.p.z + Math.cos(angle) * r, f.size0 + f.sizeGrow * grow, angle + grow * f.spinRate)
      return sineOpacity(k, f.opacityPeak, f.opacityRate)
    }, f.rim))
  }
  list.forEach((o, gi) => {
    beats(s, cast, o, preset.cards, gi * (preset.cards.groupGapMs ?? 0))
    if (preset.sparkle && o.fronts?.length) {
      const sp = preset.sparkle, to = s.see(cast.at(o.to)), clock = partClock(sp.fromMs, sp.spanMs, sp.rate, 'fanFlow.sparkle')
      s.add(prop('star', sp.color, clock.from, clock.to, (k, out) => {
        put(out, to.p.x, to.p.y + sp.height, to.p.z, sp.size0 + sp.sizeGrow * k, k * sp.spinRate)
        return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
      }))
    }
  })
  return s.seal()
}, preset => {
  if (!(preset.fan.spanMs > 0) || !(preset.cards.spanMs > 0)) throw new Error('fanFlow: fan and cards spanMs must be above 0')
})

/** Fog Crystal: violet mist converges into a faceted prism, then card backs travel to the hand. */
export const prismGather = make<PrismGatherPreset>('prismGather', (cast, preset, shared) => {
  const s = new Scene(cast, shared)
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const list = flows(cast), anchor = list[0] ? s.see(cast.at(list[0].from)) : cast.source
  preset.clouds.forEach((cl, ci) => {
    const clock = partClock(cl.fromMs, cl.spanMs, cl.rate, 'prismGather.cloud'), a = wobble(ci) * Math.PI * 2
    s.add(prop('cloud', cl.color, clock.from, clock.to, (k, out) => {
      const angle = a + k * cl.spinRate * Math.PI, r = cl.startRadius + (cl.endRadius - cl.startRadius) * k
      put(out, anchor.p.x + Math.cos(angle) * r, anchor.p.y + cl.height + cl.rise * k, anchor.p.z + Math.sin(angle) * r, cl.size0 + cl.sizeGrow * k, angle)
      return sineOpacity(k, cl.opacityPeak, cl.opacityRate)
    }))
  })
  const p = preset.prism, pc = partClock(p.fromMs, p.spanMs, p.rate, 'prismGather.prism')
  s.add(prop('prism', p.color, pc.from, pc.to, (k, out) => {
    put(out, anchor.p.x, anchor.p.y + p.height, anchor.p.z, p.size0 + p.sizeGrow * k, k * p.spinRate * Math.PI * 2)
    return sineOpacity(k, p.opacityPeak, p.opacityRate)
  }, p.rim))
  list.forEach((o, gi) => beats(s, cast, o, preset.cards, gi * (preset.cards.groupGapMs ?? 0)))
  return s.seal()
}, preset => {
  if (!(preset.prism.spanMs > 0) || !(preset.cards.spanMs > 0)) throw new Error('prismGather: prism and cards spanMs must be above 0')
})

/** Irida: a blue ribbon sweeps around public finds; card backs travel and only revealed fronts sparkle. */
export const ribbonFlow = make<RibbonFlowPreset>('ribbonFlow', (cast, preset, shared) => {
  const s = new Scene(cast, shared)
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const list = flows(cast)
  list.forEach((o, gi) => {
    beats(s, cast, o, preset.cards, gi * (preset.cards.groupGapMs ?? 0))
    if (o.fronts?.length) {
      const to = s.see(cast.at(o.to)), r = preset.ribbon, clock = partClock(r.fromMs, r.spanMs, r.rate, 'ribbonFlow.ribbon')
      s.add(prop('sweep', r.color, clock.from, clock.to, (k, out) => {
        const angle = k * r.spinRate * Math.PI * 2
        put(out, to.p.x + Math.cos(angle) * r.radius * 0.4, to.p.y + r.height + Math.sin(k * Math.PI) * 0.08, to.p.z + Math.sin(angle) * r.radius * 0.4, r.size0 + r.sizeGrow * k, angle)
        return sineOpacity(k, r.opacityPeak, r.opacityRate)
      }))
      if (preset.sparkle) {
        const sp = preset.sparkle, sc = partClock(sp.fromMs, sp.spanMs, sp.rate, 'ribbonFlow.sparkle')
        s.add(prop('star', sp.color, sc.from, sc.to, (k, out) => {
          put(out, to.p.x, to.p.y + sp.height, to.p.z, sp.size0 + sp.sizeGrow * k, k * sp.spinRate)
          return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
        }))
      }
    }
  })
  return s.seal()
}, preset => {
  if (!(preset.ribbon.spanMs > 0) || !(preset.cards.spanMs > 0)) throw new Error('ribbonFlow: ribbon and cards spanMs must be above 0')
})

/** Crispin: split sparks branch toward the ordered hand destination and the attachment host. */
export const splitSparks = make<SplitSparksPreset>('splitSparks', (cast, preset, shared) => {
  const s = new Scene(cast, shared), src = cast.source
  s.see(src)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const targetsList: CardPose[] = []
  for (const o of cast.action.outcomes) {
    if (o.what === 'cards') targetsList.push(s.see(cast.at(o.to)))
    else if (o.what === 'attach') targetsList.push(s.see(cast.at(o.host)))
  }
  if (!targetsList.length) return s.seal()
  targetsList.forEach((dest, di) => {
    const br = preset.branch, bc = partClock(br.fromMs + di * 60, br.spanMs, br.rate, 'splitSparks.branch'), bend = bendFor(src, dest, br.bendHeight)
    s.add(prop('trail', br.color, bc.from, bc.to, (k, out) => {
      const p = curve(src.p, dest.p, bend, k, new Vector3()), q = curve(src.p, dest.p, bend, Math.min(1, k + 0.12), new Vector3())
      put(out, p.x, p.y + br.height, p.z, br.size, heading(q.x - p.x, q.z - p.z))
      return sineOpacity(k, br.opacityPeak, br.opacityRate)
    }))
    const sp = preset.sparks, sc = partClock(sp.fromMs + di * 50, sp.spanMs, sp.rate, 'splitSparks.sparks')
    for (let i = 0; i < sp.count; i++) {
      const a = wobble(i) * Math.PI * 2
      s.add(prop('starburst', sp.color, sc.from, sc.to, (k, out) => {
        put(out, dest.p.x + Math.cos(a) * sp.spread * k, dest.p.y + sp.height + sp.spread * 0.2 * Math.sin(Math.PI * k), dest.p.z + Math.sin(a) * sp.spread * k, sp.size * (1 - k * 0.4), k * sp.spinRate * Math.PI)
        return sineOpacity(k, sp.opacityPeak, sp.opacityRate)
      }))
    }
  })
  return s.seal()
}, preset => {
  if (!(preset.branch.spanMs > 0) || !(preset.sparks.spanMs > 0)) throw new Error('splitSparks: branch and sparks spanMs must be above 0')
})

/** Buddy-Buddy Poffin: crumbs bounce to the ordered Bench cards, with landing rings only at those destinations. */
export const benchBounce = make<BenchBouncePreset>('benchBounce', (cast, preset, shared) => {
  const s = new Scene(cast, shared), src = cast.source, list = benchPuts(cast)
  s.see(src)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  if (!list.length) return s.seal()
  list.forEach((o, bi) => {
    const card = s.see(cast.at(o.card)), from = o.from ? s.see(cast.at(o.from)) : src
    const cr = preset.crumbs, cc = partClock(cr.fromMs + bi * 80, cr.spanMs, cr.rate, 'benchBounce.crumb')
    for (let i = 0; i < cr.count; i++) {
      const a = wobble(i + bi) * Math.PI * 2, ox = Math.cos(a) * cr.bounce, oz = Math.sin(a) * cr.bounce
      s.add(prop('bubble', cr.color, cc.from, cc.to, (k, out) => {
        out.p.lerpVectors(from.p, card.p, k)
        out.p.x += ox * Math.sin(Math.PI * k); out.p.z += oz * Math.sin(Math.PI * k)
        out.p.y += cr.height + cr.arcHeight * Math.abs(Math.sin(Math.PI * k * 2)) * (1 - 0.35 * k)
        out.q.setFromAxisAngle(UP, k * cr.spinRate * Math.PI); out.s = cr.size0 + cr.sizeGrow * k
        return sineOpacity(k, cr.opacityPeak, cr.opacityRate)
      }))
    }
    const ld = preset.land, lc = partClock(ld.fromMs + bi * 80, ld.spanMs, ld.rate, 'benchBounce.land')
    s.add(prop('ring', ld.color, lc.from, lc.to, (k, out) => { put(out, card.p.x, card.p.y + ld.height, card.p.z, ld.r0 + (ld.r1 - ld.r0) * k); return sineOpacity(k, ld.opacityPeak, ld.opacityRate) }))
  })
  return s.seal()
}, preset => {
  if (!(preset.crumbs.spanMs > 0) || !(preset.land.spanMs > 0)) throw new Error('benchBounce: crumbs and land spanMs must be above 0')
})

/** Rare Candy: two bright bands spiral up the evolving stack, plus a pile trail when the evolution has one. */
export const evolveBands = make<EvolveBandsPreset>('evolveBands', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = evolves(cast)
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  if (!list.length) return s.seal()
  list.forEach((o, gi) => {
    s.see(cast.at(o.from)); const to = s.see(cast.at(o.to)), center = to.p
    preset.bands.forEach((b, i) => {
      const clock = partClock(b.fromMs + gi * 60 + i * 40, b.spanMs, b.rate, 'evolveBands.band')
      s.add(prop('spiral', b.color, clock.from, clock.to, (k, out) => {
        put(out, center.x, center.y + b.height + b.rise * k, center.z, b.size0 + b.sizeGrow * k, k * b.spinRate * Math.PI * 2 + b.phase)
        return sineOpacity(k, b.opacityPeak, b.opacityRate)
      }))
    })
    if (preset.pile && o.pile) {
      const pile = s.see(cast.at(o.pile)), pl = preset.pile, clock = partClock(pl.fromMs, pl.spanMs, pl.rate, 'evolveBands.pile')
      s.add(prop('trail', pl.color, clock.from, clock.to, (k, out) => {
        const p = pile.p.clone().lerp(to.p, k)
        put(out, p.x, p.y + pl.height, p.z, pl.size, heading(to.p.x - pile.p.x, to.p.z - pile.p.z))
        return sineOpacity(k, pl.opacityPeak, pl.opacityRate)
      }))
    }
  })
  return s.seal()
}, preset => {
  if (!preset.bands.length || preset.bands.some(b => !(b.spanMs > 0))) throw new Error('evolveBands: at least one band and positive spanMs are required')
})

/** Stadium to Bench: a trail or stream runs from the Stadium zone anchor to each ordered Bench card. */
export const stadiumBench = make<StadiumBenchPreset>('stadiumBench', (cast, preset, shared) => {
  const s = new Scene(cast, shared), src = cast.source, list = benchPuts(cast)
  s.see(src)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  if (!list.length) return s.seal()
  list.forEach((o, bi) => {
    const card = s.see(cast.at(o.card))
    if (o.from) s.see(cast.at(o.from))
    const tr = preset.trail, tc = partClock(tr.fromMs + bi * 80, tr.spanMs, tr.rate, 'stadiumBench.trail')
    const bend = new Vector3((src.p.x + card.p.x) / 2, src.p.y + tr.bendHeight, (src.p.z + card.p.z) / 2)
    s.add(prop('trail', tr.color, tc.from, tc.to, (k, out) => {
      const p = curve(src.p, card.p, bend, k, new Vector3()), q = curve(src.p, card.p, bend, Math.min(1, k + 0.12), new Vector3())
      put(out, p.x, p.y + tr.height, p.z, tr.size, heading(q.x - p.x, q.z - p.z))
      return sineOpacity(k, tr.opacityPeak, tr.opacityRate)
    }, tr.rim))
    if (preset.motes) {
      const m = preset.motes
      for (let i = 0; i < m.count; i++) {
        const clock = partClock(m.fromMs + i * 50, m.spanMs, m.rate, 'stadiumBench.mote'), a = wobble(i) * Math.PI * 2
        s.add(prop('bubble', m.color, clock.from, clock.to, (k, out) => {
          const p = curve(src.p, card.p, bend, k, new Vector3()), off = m.spread * (0.4 + 0.6 * k)
          put(out, p.x + Math.cos(a) * off, p.y + m.height + m.rise * k, p.z + Math.sin(a) * off, m.size0 + m.sizeGrow * k, k * m.spinRate * Math.PI)
          return sineOpacity(k, m.opacityPeak, m.opacityRate)
        }))
      }
    }
    const ld = preset.land, lc = partClock(ld.fromMs + bi * 80, ld.spanMs, ld.rate, 'stadiumBench.land')
    s.add(prop('ring', ld.color, lc.from, lc.to, (k, out) => { put(out, card.p.x, card.p.y + ld.height, card.p.z, ld.r0 + (ld.r1 - ld.r0) * k); return sineOpacity(k, ld.opacityPeak, ld.opacityRate) }))
  })
  return s.seal()
}, preset => {
  if (!(preset.trail.spanMs > 0) || !(preset.land.spanMs > 0)) throw new Error('stadiumBench: trail and land spanMs must be above 0')
})

/** Shared-attack builders: one generic shape per family, with every colour, time and rate in its preset. */

/** A fire burst: ember petals, a pressure ring and optional smoke open around the struck target. */
export const fireBurst = make<FireBurstPreset>('fireBurst', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const b = preset.burst, bc = partClock(b.fromMs, b.spanMs, b.rate, 'fireBurst.burst')
  for (let i = 0; i < b.count; i++) {
    const a = wobble(i) * Math.PI * 2, r = b.spread * (0.35 + 0.65 * wobble(i + 3))
    s.add(prop('starburst', b.color, bc.from, bc.to, (k, out) => {
      put(out, c.x + Math.cos(a) * r * k, c.y + b.height + 0.1 * Math.sin(Math.PI * k), c.z + Math.sin(a) * r * k, b.size0 + b.sizeGrow * k, k * b.spinRate * Math.PI)
      return sineOpacity(k, b.opacityPeak, b.opacityRate)
    }))
  }
  const r = preset.ring, rc = partClock(r.fromMs, r.spanMs, r.rate, 'fireBurst.ring')
  s.add(prop('ring', r.color, rc.from, rc.to, (k, out) => { put(out, c.x, c.y + r.height, c.z, r.r0 + (r.r1 - r.r0) * k); return sineOpacity(k, r.opacityPeak, r.opacityRate) }))
  if (preset.smoke) {
    const sm = preset.smoke, sc = partClock(sm.fromMs, sm.spanMs, sm.rate, 'fireBurst.smoke')
    for (let i = 0; i < sm.count; i++) {
      const a = wobble(i + 5) * Math.PI * 2, r2 = sm.spread * (0.4 + 0.6 * wobble(i + 4))
      s.add(prop('cloud', sm.color, sc.from, sc.to, (k, out) => {
        put(out, c.x + Math.cos(a) * r2 * k, c.y + sm.height + sm.rise * k, c.z + Math.sin(a) * r2 * k, sm.size0 + sm.sizeGrow * k)
        return sineOpacity(k, sm.opacityPeak, sm.opacityRate)
      }))
    }
  }
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!(preset.burst.spanMs > 0) || !(preset.ring.spanMs > 0)) throw new Error('fireBurst: burst and ring spanMs must be above 0')
})

/** A sustained flame column from the source to the target, with spray and an optional detach chip. */
export const flameJet = make<FlameJetPreset>('flameJet', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), srcPose = cast.source, u = flat(srcPose, pose)
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const j = preset.jet, jc = partClock(j.fromMs, j.spanMs, j.rate, 'flameJet.jet')
  s.add(prop('cloud', preset.color, jc.from, jc.to, (k, out) => {
    const t = jc.local(k) / jc.durationMs, along = u.len * Math.min(1, t)
    put(out, srcPose.p.x + u.x * along, srcPose.p.y + j.height + j.arcHeight * Math.sin(Math.PI * k), srcPose.p.z + u.z * along, j.size0 + j.sizeGrow * k, heading(u.x, u.z))
    return sineOpacity(k, j.opacityPeak, j.opacityRate)
  }, preset.rim))
  if (preset.spray) sprays(s, pose, preset.spray)
  if (preset.chip) chips(s, cast, preset.chip)
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!(preset.jet.spanMs > 0)) throw new Error('flameJet: jet spanMs must be above 0')
})

/** A weighty downward press of the card onto the target, with a ring at contact. */
export const press = make<PressPreset>('press', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = pose.p
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const p = preset.press, pc = partClock(p.fromMs, p.spanMs, p.rate, 'press.press')
  s.add(prop('star', preset.color, pc.from, pc.to, (k, out) => {
    put(out, c.x, c.y + p.height + p.lift * (1 - k), c.z, p.size0 + p.sizeGrow * k, k * p.spinRate * Math.PI)
    return sineOpacity(k, p.opacityPeak, p.opacityRate)
  }, preset.rim))
  const r = preset.ring, rc = partClock(r.fromMs, r.spanMs, r.rate, 'press.ring')
  s.add(prop('ring', r.color, rc.from, rc.to, (k, out) => { put(out, c.x, c.y + r.height, c.z, r.r0 + (r.r1 - r.r0) * k); return sineOpacity(k, r.opacityPeak, r.opacityRate) }))
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!(preset.press.spanMs > 0) || !(preset.ring.spanMs > 0)) throw new Error('press: press and ring spanMs must be above 0')
})

/** A short pointed jab from the source to the target with a tip trail. */
export const jab = make<JabPreset>('jab', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), src = cast.source, u = flat(src, pose)
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.launch.atMs, preset.launch.sound)
  const st = preset.stab, clock = partClock(st.fromMs, st.spanMs, st.rate, 'jab.stab'), reach = u.len * st.travelW
  s.add(prop('dart', preset.color, clock.from, clock.to, (k, out) => {
    const along = reach * k
    put(out, src.p.x + u.x * along, src.p.y + st.height, src.p.z + u.z * along, st.size0 + st.sizeGrow * k, heading(u.x, u.z))
    return sineOpacity(k, st.opacityPeak, st.opacityRate)
  }, preset.rim))
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!(preset.stab.spanMs > 0)) throw new Error('jab: stab spanMs must be above 0')
})

/** A rolling charge with a spinning ring at contact. */
export const roll = make<RollPreset>('roll', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), missed = !!cast.action.missed, times = lungeTimes(preset.move.timing)
  s.see(pose)
  s.move(lunge(cast, pose, { missed, lift: preset.move.lift, timing: preset.move.timing }))
  s.mark(times.windUpEnd, preset.launch.sound)
  if (missed) { s.mark(preset.miss.atMs, preset.miss.sound); return s.seal() }
  const sp = preset.spin, sc = partClock(sp.fromMs, sp.spanMs, sp.rate, 'roll.spin')
  s.add(prop('ring', sp.color, sc.from, sc.to, (k, out) => { put(out, pose.p.x, pose.p.y + sp.height, pose.p.z, sp.size0 + sp.sizeGrow * k, k * sp.spinRate * Math.PI); return sineOpacity(k, sp.opacityPeak, sp.opacityRate) }))
  const t = list[0]
  if (t) {
    const u = flat(cast.source, pose), push = { x: u.x * preset.hit.push, z: u.z * preset.hit.push }
    s.contact(t, times.contact, { sound: preset.hit.sound, look: emitterLook(LOOKS.dust[0], preset.hit.look, 'roll.hit.look'), push, recoil: preset.hit.recoil })
  } else {
    const r = preset.hit.ring
    s.add(ring(r.color, { x: pose.p.x, y: pose.p.y + 0.03, z: pose.p.z }, times.contact, times.contact + r.durationMs, r.r0, r.r1))
  }
  return s.seal()
})

/** A gathering orb that travels to the target inside a halo, scaling with resolved damage. */
export const orb = make<OrbPreset>('orb', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), src = cast.source
  s.see(pose)
  if (cast.action.missed) return s.seal()
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const damage = list.find(t => t.hit)?.damage ?? 0
  const factor = preset.scale ? Math.max(0, Math.min(preset.scale.cap, preset.scale.base + preset.scale.perDamage * damage)) : 1
  const o = preset.orb, clock = partClock(o.fromMs, o.spanMs, o.rate, 'orb.orb')
  s.add(prop('bubble', preset.color, clock.from, clock.to, (k, out) => {
    const x = src.p.x + (pose.p.x - src.p.x) * k, z = src.p.z + (pose.p.z - src.p.z) * k
    put(out, x, src.p.y + o.height + o.arcHeight * Math.sin(Math.PI * k) + (pose.p.y - src.p.y) * k, z, (o.size0 + o.sizeGrow * k) * factor, k * o.spinRate * Math.PI)
    return sineOpacity(k, o.opacityPeak, o.opacityRate)
  }, preset.rim))
  const h = preset.halo, hc = partClock(h.fromMs, h.spanMs, h.rate, 'orb.halo')
  s.add(prop('ring', h.color, hc.from, hc.to, (k, out) => { put(out, pose.p.x, pose.p.y + h.height, pose.p.z, h.r0 + (h.r1 - h.r0) * k); return sineOpacity(k, h.opacityPeak, h.opacityRate) }))
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!(preset.orb.spanMs > 0) || !(preset.halo.spanMs > 0)) throw new Error('orb: orb and halo spanMs must be above 0')
})

/** A status move: a swirl and ring on the defender, or a glow on the source when it only shapes the user. */
export const status = make<StatusPreset>('status', (cast, preset, shared) => {
  const s = new Scene(cast, shared), list = targets(cast), pose = aim(cast, list), c = cast.source.p
  s.see(cast.source)
  if (cast.action.missed) return s.seal()
  if (!preset.targeted) {
    s.mark(preset.contact.atMs, preset.contact.sound)
    const g = preset.glow, gc = partClock(g.fromMs, g.spanMs, g.rate, 'status.glow')
    s.add(prop('glow', g.color, gc.from, gc.to, (k, out) => { put(out, c.x, c.y + g.height, c.z, g.size0 + g.sizeGrow * k); return sineOpacity(k, g.opacityPeak, g.opacityRate) }))
    return s.seal()
  }
  s.see(pose)
  s.mark(preset.sounds.launch.atMs, preset.sounds.launch.sound)
  const sw = preset.swirl, sc = partClock(sw.fromMs, sw.spanMs, sw.rate, 'status.swirl')
  s.add(prop('spiral', sw.color, sc.from, sc.to, (k, out) => { put(out, pose.p.x, pose.p.y + sw.height, pose.p.z, sw.size0 + sw.sizeGrow * k, k * sw.spinRate * Math.PI); return sineOpacity(k, sw.opacityPeak, sw.opacityRate) }))
  const r = preset.ring, rc = partClock(r.fromMs, r.spanMs, r.rate, 'status.ring')
  s.add(prop('ring', r.color, rc.from, rc.to, (k, out) => { put(out, pose.p.x, pose.p.y + r.height, pose.p.z, r.r0 + (r.r1 - r.r0) * k); return sineOpacity(k, r.opacityPeak, r.opacityRate) }))
  strike(s, list, preset.contact)
  return s.seal()
}, preset => {
  if (!(preset.swirl.spanMs > 0) || !(preset.ring.spanMs > 0) || !(preset.glow.spanMs > 0)) throw new Error('status: swirl, ring and glow spanMs must be above 0')
})
