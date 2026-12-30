import { Mesh, MeshBasicMaterial, PlaneGeometry, ShaderMaterial, Vector3, Vector4, type Scene, type Texture } from 'three'
import { CARD_H, CARD_T, CARD_W } from '../../shared/layout.ts'
import { TABLE } from '../../shared/zones.ts'
import type { Vitals } from '../../shared/ours.ts'
import type { CardFront, CardView } from '../../shared/types.ts'
import { towards } from './cardSprites.ts'
import type { Card } from './cards.ts'
import { detailed, options } from './options.ts'
import { AFAR, asideNote, discard, NOTE, type Paper, paper, sideOf, write as scribble } from './paper.ts'
import { type Front, loadTexture, paint } from './textures.ts'

/** How long cards show their art when they are played, unless their kind keeps it. */
export const SHOWN = 10_000
/** Pictures of art that nothing shows any more and that are still kept, for cards that come back. */
const SPARE = 12
/** The largest a hologram gets, and the light below it, before it is made `KEPT` or `BRIEF` times as big. */
const WIDE = 0.54, HIGH = 0.4, FOOT = 0.12
/** How much bigger they are: those that stay, and those that are shown only for a moment. */
const KEPT = 1.5, BRIEF = 2
/** How solid the art is, from 0 to 1. */
const SOLID = 0.94
/** It stands on the far half of the card, so that less of the card is behind it. */
const BACK = 0.18
/** How much is left of a hologram that is in front of the card you point at. */
const FAINT = 0.22

/** The cards that have a hologram: of a stack of equal cards only the top one, and none that is attached to another. `showing` are those that were played just now. */
export function standing(views: CardView[], stay: string[], showing: { has(id: string): boolean }): CardView[] {
  const could = views.filter(v => v.faceUp && !v.on && v.front?.art), over = (v: CardView, q: CardView) => q.zone === v.zone && q.holder === v.holder && q.index > v.index && (v.zone !== TABLE || (q.front!.name === v.front!.name && Math.abs(q.x - v.x) < CARD_W / 3 && Math.abs(q.z - v.z) < CARD_H / 5))
  return could.filter(v => (stay.includes(v.front!.kind ?? '') || showing.has(v.id)) && !could.some(q => over(v, q)))
}

/** Does an upright picture at `at`, turned to the eye, cover this point? */
export function covers(at: Vector3, wide: number, tall: number, eye: Vector3, p: Vector3): boolean {
  const x = eye.x - at.x, z = eye.z - at.z, far = Math.hypot(x, z) || 1, along = ((eye.x - p.x) * x + (eye.z - p.z) * z) / far, t = far / along; if (!(t > 0 && t < 1)) return false
  const h = new Vector3().lerpVectors(eye, p, t); return Math.abs((h.x - at.x) * z - (h.z - at.z) * x) / far < wide / 2 && h.y > at.y && h.y < at.y + tall
}

/** Art that is a picture of its own. Each is loaded once, however many cards show it. */
class Arts {
  private all = new Map<string, { users: number; picture: Texture | null; gone: boolean }>()
  private changed: () => void
  constructor(changed: () => void) { this.changed = changed }
  take(url: string) {
    let a = this.all.get(url)
    if (!a) {
      const made = a = { users: 0, picture: null as Texture | null, gone: false }
      loadTexture(url, () => !made.gone, detailed() ? 512 : 256).then(t => { if (made.gone) t.dispose(); else { made.picture = t; this.changed() } }, () => { /* No art, no hologram. */ })
    }
    this.all.delete(url); this.all.set(url, a); a.users++; return a
  }
  drop(url: string) {
    this.all.get(url)!.users--; let spare = 0
    for (const [k, a] of [...this.all].reverse()) if (!a.users && (++spare > SPARE || !a.picture)) { a.gone = true; a.picture?.dispose(); this.all.delete(k) }
  }
  get size() { return this.all.size }
}

const geometry = new PlaneGeometry(1, 1).translate(0, 0.5, 0)
const vertexShader = 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }'
/** The art over a cone of light that rises from the card. `plain` leaves out everything but the art. */
const fragmentShader = /* glsl */`
  uniform sampler2D map; uniform vec4 box; uniform float power, light, time, foot; uniform bool plain; varying vec2 at;
  const vec3 TINT = vec3(0.25, 0.75, 1.0);
  void main() {
    float y = (at.y - foot) / (1.0 - foot);
    if (plain) { if (y < 0.0) discard; gl_FragColor = vec4(texture2D(map, mix(box.xy, box.zw, vec2(at.x, y))).rgb, power * light * ${SOLID}); }
    else if (y < 0.0) {
      float up = at.y / foot, side = abs(at.x - 0.5) / mix(0.22, 0.48, up);
      gl_FragColor = vec4(TINT, power * mix(0.5, 0.16, up) * smoothstep(1.0, 0.55, side) * light);
    } else {
      // It builds up from below, with a bright line where it is just being drawn.
      float edge = power * 1.12 - y, slip = (1.0 - power) * 0.05 * sin(y * 40.0 + time * 9.0);
      vec3 art = texture2D(map, mix(box.xy, box.zw, vec2(clamp(at.x + slip, 0.0, 1.0), y))).rgb;
      float lines = y * 46.0, fine = clamp(1.0 - fwidth(lines) * 1.6, 0.0, 1.0), rim = min(at.x, 1.0 - at.x) * 1.4, ends = min(y, 1.0 - y);
      art = mix(art, TINT * dot(art, vec3(0.3, 0.6, 0.1)) * 1.5, 0.16) * (1.08 - 0.2 * fine * (0.5 + 0.5 * sin(lines * 6.2832 - time * 1.5)));
      art += TINT * (0.25 * smoothstep(0.06, 0.0, min(rim, ends)) + 0.9 * (1.0 - power) * smoothstep(0.08, 0.0, edge));
      gl_FragColor = vec4(art, ${SOLID} * light * smoothstep(0.0, 0.03, edge) * smoothstep(0.0, 0.07, rim) * smoothstep(0.0, 0.07, ends));
    }
    #include <colorspace_fragment>
  }`

/** The numbers of a card, on glass, at the right end of their picture. */
const LABEL = { w: 400, h: 112 }, labels = new Map<string, Texture>()
function label(v: Vitals, unit: string): Texture {
  const parts = [...(v.power === null ? [] : [[`${v.power}/`, '#ffffff']]), [v.health, v.hurt ? '#ff9a7a' : '#ffffff'], ...(unit ? [[` ${unit}`, '#8fdcff']] : [])], key = parts.join(); let t = labels.get(key)
  if (!t) labels.set(key, t = paint(LABEL.w, LABEL.h, g => {
    g.font = 'bold 84px system-ui'; g.textBaseline = 'middle'; const wide = parts.map(p => g.measureText(p[0]).width), all = wide.reduce((a, b) => a + b, 0), k = Math.min(1, (LABEL.w - 48) / all), left = LABEL.w - all * k - 44
    g.fillStyle = 'rgba(4, 30, 48, 0.82)'; g.strokeStyle = '#4cc4ff'; g.lineWidth = 5; g.beginPath(); g.roundRect(left, 4, all * k + 40, LABEL.h - 8, 20); g.fill(); g.stroke()
    g.shadowColor = '#4cc4ff'; g.shadowBlur = 10; let x = left + 20; parts.forEach(([text, ink], i) => { g.fillStyle = ink; g.fillText(text, x, LABEL.h / 2 + 5, wide[i] * k); x += wide[i] * k })
  }))
  return t
}

interface Hologram {
  id: string; mesh: Mesh<PlaneGeometry, ShaderMaterial>; /** The middle of its card. */ stand: Vector3
  /** Its picture, whichever way it comes: on its own, or as part of the front of the card. */
  /** The numbers below its art. */
  label: Mesh<PlaneGeometry, MeshBasicMaterial> | null
  url: string | null; own: { picture: Texture | null } | null; front: Front | null; at: number[]
  /** 0 to 1: how much of it is there. */
  k: number; /** Less when it is in the way. */ light: number; leaving: boolean
  /** When it goes away again. Counted anew once it can be seen. */
  until: number; seen: boolean
  /** Its sprite is ready, so the art is left out and only the label stays. */
  bare: boolean; /** 0 to 1: how much of the art is left, which fades when it goes. */ art: number
  /** How much larger its paper is. */
  far: number
  /** The numbers instead, once its sprite is ready. */
  paper: Paper | null; note: { text: string; hurt: boolean } | null
}

/** Shows the art of cards in play standing over them. It only looks: nothing here can be clicked. */
export class Holograms {
  private all: Hologram[] = []
  private arts: Arts
  /** Bodies of holograms that are gone, to be used again. */
  private spare: Hologram['mesh'][] = []
  /** Cards that show theirs only for a moment, and until when. */
  private showing = new Map<string, number>()
  private sides: { home: number | null; of(holder: number): number | undefined }
  /** Whether the papers of a card stand beside it (see `asideOf`), given whether it is on the reader's side. */
  private beside: (v: CardView, own: boolean) => boolean
  /** The yaw of the seat that papers are turned to: yours, or that of the players on whose side you watch. */
  reader: number
  private time = 0; private on = options.holograms; private off = false
  private scene: Scene; private cards: Map<string, Card>; private stay: string[]; private redraw: () => void; private now: () => number; private vitals: (v: CardView) => Vitals | null; private unit: string; private ready: (front: CardFront | null) => boolean
  /** `ready` says that a card has a sprite of its own, which takes the place of the art. Without it, every hologram has its art. `sides` tells the yaw of your own seat, null when you only watch, and of the seat of others. */
  constructor(scene: Scene, cards: Map<string, Card>, stay: string[], redraw: () => void, now = () => performance.now(), vitals: (v: CardView) => Vitals | null = () => null, unit = '', ready: (front: CardFront | null) => boolean = () => false, sides: { home: number | null; of(holder: number): number | undefined } = { home: 0, of: () => 0 }, beside: (v: CardView, own: boolean) => boolean = () => false) { this.sides = sides; this.beside = beside; this.reader = sides.home ?? 0; this.vitals = vitals; this.unit = unit; this.scene = scene; this.cards = cards; this.stay = stay; this.redraw = redraw; this.now = now; this.ready = ready; this.arts = new Arts(redraw) }

  /** Hides all of them at once, and shows them again, without changing which there are. */
  set hidden(off: boolean) { this.off = off; for (const h of this.all) { h.mesh.visible = !off; if (h.label) h.label.visible = !off && !h.bare; if (h.paper) h.paper.visible = !off && h.bare }; this.redraw() }
  /** Call it after the cards have changed. `played` are those that everybody at the table has just seen come. */
  sync(played: string[] = []) {
    for (const id of played) this.showing.set(id, this.now() + SHOWN)
    // Those whose art has not come by then are given up.
    if (played.length) setTimeout(this.redraw, SHOWN + 20)
    for (const [id, end] of this.showing) if (end <= this.now() || !this.cards.has(id)) this.showing.delete(id)
    const want = new Map((options.holograms ? standing([...this.cards.values()].map(c => c.view).filter(v => !this.vitals(v)?.beaten), this.stay, this.showing) : []).map(v => [v.id, v]))
    for (const h of this.all) {
      const v = want.get(h.id), art = v?.front!.art, same = !!art && ('url' in art ? art.url === h.url : art.at.join() === h.at.join())
      if (same) { this.write(h, v!); want.delete(h.id); h.leaving = false; h.until = this.end(v!); if (played.includes(h.id)) h.seen = false } else h.leaving = true
    }
    for (const v of want.values()) {
      const art = v.front!.art!, url = 'url' in art ? art.url : null
      const h: Hologram = { id: v.id, label: null, mesh: this.body(), stand: new Vector3(), url, own: url === null ? null : this.arts.take(url), front: null, at: 'at' in art ? art.at : [0, 0, 1, 1], k: 0, light: 1, leaving: false, until: this.end(v), seen: false, bare: false, art: 1, far: 1, paper: null, note: null }; this.write(h, v); this.all.push(h)
    }
    this.redraw()
  }
  private end(v: CardView) { return this.stay.includes(v.front!.kind ?? '') ? Infinity : this.showing.get(v.id)! }
  private body(): Hologram['mesh'] {
    const old = this.spare.pop(); if (old) return old
    const m = new Mesh(geometry, new ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, uniforms: { map: { value: null }, box: { value: new Vector4() }, power: { value: 0 }, light: { value: 1 }, time: { value: 0 }, foot: { value: 0 }, plain: { value: false } } }))
    m.raycast = () => {}; return m
  }
  /** Keeps the numbers below the art up to date. */
  private write(h: Hologram, v: CardView) {
    const now = this.vitals(v); if (!now) { this.erase(h); return }
    if (!h.label) { h.label = new Mesh(geometry, new MeshBasicMaterial({ transparent: true, depthWrite: false })); h.label.raycast = () => {} }
    h.label.material.map = label(now, this.unit)
    h.note = { text: `${now.power === null ? '' : `${now.power}/`}${now.health}${this.unit ? ` ${this.unit}` : ''}`, hurt: now.hurt }; if (h.paper) scribble(h.paper, h.note.text, h.note.hurt)
  }
  private erase(h: Hologram) { h.label?.removeFromParent(); h.label?.material.dispose(); h.label = null; if (h.paper) discard(h.paper); h.paper = h.note = null }
  private hold(h: Hologram, f: Front | null) { if (f) f.users++; if (h.front) h.front.users--; h.front = f }
  private free(h: Hologram) {
    h.mesh.removeFromParent(); this.erase(h); h.mesh.material.uniforms.map.value = null; this.spare.push(h.mesh)
    this.hold(h, null); if (h.url !== null) this.arts.drop(h.url)
  }

  /** Call it before each picture that is drawn, once the cards are in their places. Holograms in front of the card that is `pointed` at, or dragged, become faint. Returns true while one of them comes or goes; the rest stands still. */
  update(dt: number, eye: Vector3, pointed: string | null = null): boolean {
    if (this.on !== options.holograms) { this.on = options.holograms; this.sync() }
    const now = this.now(), simple = options.quality === 'low', at = pointed ? this.cards.get(pointed) : undefined
    const look = at ? [-0.4, 0, 0.4].map(z => new Vector3(0, 0, z * CARD_H).applyQuaternion(at.now.q).add(at.now.p)) : []; let moving = false
    if (!options.calm) this.time += dt
    // Whoever watches flies around; over the middle of the table nothing changes.
    if (this.sides.home === null && Math.abs(eye.z) > 0.4) this.reader = eye.z > 0 ? 0 : Math.PI
    this.all = this.all.filter(h => {
      const c = this.cards.get(h.id); if (now >= h.until) h.leaving = true
      if (!h.leaving && c) {
        // Once its sprite is here, the art goes; when the sprite is switched off, it comes back.
        h.bare = this.ready(c.view.front)
        // A better picture of the card may have come.
        if (!h.own && c.front !== h.front) this.hold(h, c.front)
        const picture = h.own ? h.own.picture : h.front?.picture, u = h.mesh.material.uniforms
        // It waits for its picture, and for the card to lie on the table. Without art it needs neither.
        if (!h.bare && (!picture || (!h.k && c.t < 1))) return true
        if (!h.seen) {
          h.seen = true
          if (h.until < Infinity) { h.until = now + SHOWN; this.showing.set(h.id, h.until); setTimeout(this.redraw, SHOWN + 20) }
        }
        const { width, height } = picture ? picture.image as { width: number; height: number } : { width: 3, height: 4 }, [l, t, r, b] = h.at, shape = (r - l) * width / ((b - t) * height), big = h.until < Infinity ? BRIEF : KEPT, w = big * Math.min(WIDE, HIGH * shape), foot = big * FOOT, tall = w / shape
        if (picture) { u.map.value = picture; (u.box.value as Vector4).set(l, 1 - b, r, 1 - t); u.foot.value = foot / (foot + tall) }
        h.mesh.scale.set(w, foot + tall, 1); h.stand.copy(c.now.p); h.stand.y += CARD_T; if (!h.mesh.parent) this.scene.add(h.mesh)
      }
      const goal = h.leaving ? 0 : 1; h.k = options.calm ? goal : h.leaving ? Math.max(0, h.k - dt / 0.4) : Math.min(1, h.k + dt / 0.7)
      if (h.leaving && !h.k) { this.free(h); return false }
      // The art fades out over less than half a second when its sprite is ready, and back in when it is not.
      const artGoal = h.bare ? 0 : 1; h.art = options.calm ? artGoal : h.art + Math.sign(artGoal - h.art) * Math.min(Math.abs(artGoal - h.art), dt / 0.4)
      const { material: { uniforms: u }, position: p } = h.mesh, x = eye.x - h.stand.x, z = eye.z - h.stand.z, back = BACK / Math.max(1, Math.hypot(x, z))
      p.set(h.stand.x - x * back, h.stand.y, h.stand.z - z * back); h.mesh.rotation.y = Math.atan2(x, z); h.mesh.visible = !this.off
      const clear = look.some(q => covers(p, h.mesh.scale.x, h.mesh.scale.y, eye, q)) ? FAINT : 1, step = dt * 5
      h.light = options.calm ? clear : clear < h.light ? Math.max(clear, h.light - step) : Math.min(clear, h.light + step)
      if (h.k !== goal || h.light !== clear || h.art !== artGoal) moving = true
      // Close to your eyes it would fill the screen.
      u.power.value = h.k * h.art; u.light.value = h.light * Math.max(0.1, Math.min(1, (eye.distanceTo(p) - 0.5) / 0.9)); u.time.value = this.time; u.plain.value = simple
      if (h.label && h.mesh.parent) {
        // As high as the light below the art, right under its edge, and a little nearer to you.
        const tall = h.mesh.scale.y * (u.foot.value as number) * 0.94, wide = tall * LABEL.w / LABEL.h, side = (h.mesh.scale.x - wide) / 2, far = Math.hypot(x, z) || 1
        h.label.scale.set(wide, tall, 1); h.label.rotation.y = h.mesh.rotation.y; h.label.position.set(p.x + (z * side + x * 0.01) / far, p.y, p.z + (z * 0.01 - x * side) / far)
        h.label.material.opacity = h.k * (u.light.value as number); h.label.visible = !this.off && !h.bare; if (!h.label.parent) this.scene.add(h.label)
      }
      if (h.bare && h.note && !h.paper) { h.paper = paper(h.id); scribble(h.paper, h.note.text, h.note.hurt) }
      if (h.paper && h.mesh.parent) {
        // At the edge that is nearest to the reader, whoever has the card and however it lies. It does not turn to the eye.
        if (c) {
          const yaw = this.sides.of(c.view.holder) ?? 0, across = Math.cos(yaw - this.reader) < 0
          // The papers of your own Active stand beside it, the sheet on the reader's left, out of the way of the figures of your Bench.
          const beside = this.beside(c.view, !across); if (beside) { const r = this.reader, at = asideNote(sideOf(c.view.turn)), right = [Math.cos(r), -Math.sin(r)], fwd = [Math.sin(r), Math.cos(r)]; h.paper.position.set(c.now.p.x + right[0] * at.aside - fwd[0] * at.away, 0, c.now.p.z + right[1] * at.aside - fwd[1] * at.away) }
          else h.paper.position.copy(towards(c.now, this.reader + Math.PI, across ? NOTE.theirs : NOTE.own))
          h.far = across || beside ? AFAR : 1
        }
        // Put down by hand, so a little askew, and always the same for a card.
        h.paper.rotation.y = this.reader + ((h.id.charCodeAt(0) + h.id.charCodeAt(h.id.length - 1)) % 7 - 3) * 0.02
        h.paper.scale.setScalar(Math.max(0.001, h.k * h.far)); h.paper.visible = !this.off && h.bare; if (!h.paper.parent) this.scene.add(h.paper)
      }
      return true
    })
    return moving
  }
  /** Whether the numbers of a card are on a paper, as it has a figure. */
  noted(id: string) { return this.all.some(h => h.id === id && h.bare && !!h.paper && !h.leaving) }
  /** The cards whose art can be seen now. */
  get seen() { return this.all.filter(h => h.mesh.parent && !h.leaving).map(h => h.id) }
  get pictures() { return this.arts.size }
}
