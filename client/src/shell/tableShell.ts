import { PCFShadowMap, Vector3, WebGLRenderer } from 'three'
import type { TableLayout } from '../../../shared/layout.ts'
import { WATCHERS } from '../../../shared/platformMessages.ts'
import type { Gaze } from '../../../shared/types.ts'
import { Bumps, bumpSound, readyKiss } from '../bumps.ts'
import { FlyCamera, SeatCamera } from '../camera.ts'
import { dayAt, hourNow } from '../daytime.ts'
import { Dice } from '../dice.ts'
import { Figures } from '../figures.ts'
import { Music } from '../music.ts'
import { detailed, options, sound } from '../options.ts'
import { rendererName, Resolution } from '../resolution.ts'
import { Speech } from '../speech.ts'
import type { SurfaceHost, TableSurface } from '../surface.ts'
import { loadSurroundings } from '../surroundings.ts'
import { loadTexture } from '../textures.ts'
import { Voice } from '../voice.ts'
import { setGrain } from '../wood.ts'
import { TableRoom } from './room.ts'

const GAZE_MS = 100

export interface ShellOptions {
  canvas: HTMLCanvasElement
  layout: TableLayout
  seatCount?: number
  me: number
  head: number | null
  send(m: { do: string; [key: string]: unknown }): void
  quietly(m: { do: string; [key: string]: unknown }): void
  notice(text: string): void
  name(seat: number): string
  quiet(seat: number): boolean
  onRollLog(seat: number, text: string): void
  onVoiceChanged(): void
  mount(host: SurfaceHost): TableSurface
}

/**
 * Genre-agnostic 3D tabletop runtime shell: WebGL renderer, room lighting, seated/flying camera,
 * avatars, gaze/bump physics, spatial WebRTC voice, TTS speech, physics dice and adaptive music.
 * Mode-specific tabletop visuals and interactions mount through `TableSurface`.
 */
export function createTableShell(opts: ShellOptions) {
  const { canvas, layout, me, head } = opts, watching = me < 0
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap
  const seats = layout.seats(opts.seatCount ?? 10)
  const fly = watching ? new FlyCamera(Math.max(0, (head ?? 0) - WATCHERS)) : null
  const camera = fly ?? new SeatCamera(seats[me])
  const room = new TableRoom()
  const figures = new Figures(room.scene, seats, me)
  const resolution = new Resolution()
  let awake = true, active = true
  const redraw = () => { awake = true }

  const dice = new Dice(room.scene, (_, seat, text) => opts.onRollLog(seat, text))
  const voice = new Voice({ send: m => opts.quietly(m as { do: string; [key: string]: unknown }), notice: opts.notice, name: opts.name, quiet: opts.quiet, changed: opts.onVoiceChanged })
  const speech = new Speech({ distance: s => (s === me || s < 0 ? 0 : figures.mouth(s, new Vector3()).distanceTo(camera.cam.position)), notice: opts.notice })
  const music = new Music()

  const host: SurfaceHost = { scene: room.scene, canvas, layout, seats, camera, me, watching, room, figures, dice, voice, speech, music, redraw }
  const surface = opts.mount(host)

  const look = () => {
    resolution.configure(options.quality, devicePixelRatio)
    gl.setPixelRatio(resolution.ratio)
    room.shadows = options.quality !== 'low'
    document.body.classList.toggle('calm', options.calm)
    surface.onOptionsChanged?.()
    redraw()
  }
  look()

  loadTexture(new URL('../wood.jpg', import.meta.url).href, undefined, detailed() ? 0 : 512).then(t => { setGrain(t); redraw() }, e => console.warn('wood', e))
  loadSurroundings().then(m => { room.surround(m); redraw() }, e => console.warn('surroundings', e))
  const daylight = () => { room.time = dayAt(hourNow()); redraw() }; daylight()
  const dayTimer = setInterval(daylight, 60_000)

  const resize = () => { gl.setSize(innerWidth, innerHeight, false); camera.cam.aspect = innerWidth / innerHeight; camera.cam.updateProjectionMatrix(); surface.onResize?.(); redraw() }
  addEventListener('resize', resize); resize()

  let told = '', toldAt = 0
  function tellGaze(t: number) {
    const g = camera.gaze(), round3 = (n: number) => Math.round(n * 1000) / 1000
    const now: Gaze = { eye: g.eye.map(round3), yaw: round3(g.yaw), pitch: round3(g.pitch) }, text = JSON.stringify(now)
    if (text !== told) { told = text; toldAt = t; opts.quietly({ do: 'gaze', gaze: now }) }
  }
  const bumps = new Bumps((seat, hard) => { tellGaze(performance.now()); opts.send({ do: 'bump', seat, hard }) })
  const faced = !watching || head !== null
  void readyKiss()

  let last = performance.now(), rendered = false
  const speed = new URLSearchParams(location.search).has('fps') ? { frames: 0, work: 0, since: last, renderer: rendererName(gl.getContext()) } : null

  function frame(t: number) {
    if (!active) return
    if (options.adaptive && rendered) resolution.sample(t - last)
    rendered = false
    const dt = Math.min(0.05, (t - last) / 1000); last = t
    if (figures.talk(s => Math.max(voice.level(s), speech.level(s)))) awake = true
    music.duck(voice.talking || speech.reading)
    const surfaceBusy = surface.update(dt, t)
    if (awake || surfaceBusy || speed) {
      rendered = true
      if (gl.getPixelRatio() !== resolution.ratio) gl.setPixelRatio(resolution.ratio)
      const before = performance.now()
      const flying = camera.update(dt), face = faced ? figures.myFace(camera.gaze()) : null; figures.mineAt = face
      if (face) bumps.update(t, face, figures.faces(), camera)
      const posing = figures.update(dt, s => surface.handSize?.(s) ?? 0, camera.cam.position, camera.gaze())
      const rolling = dice.update(dt)
      room.draw(gl, surface.renderCamera?.() ?? camera.cam)
      awake = flying || posing || rolling || surfaceBusy
      if (speed) { speed.frames++; speed.work += performance.now() - before }
    }
    voice.update(camera.cam, (s, to) => figures.mouth(s, to))
    if (t - toldAt > GAZE_MS && faced) tellGaze(t)
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  if (watching && head !== null) voice.listen()

  return {
    host,
    surface,
    look,
    redraw,
    gaze(seat: number, g: Gaze) { figures.look(seat, g); redraw() },
    reach(seat: number, at: [x: number, z: number] | null) { figures.reach(seat, at); redraw() },
    bump(pair: [number, number], hard: boolean) {
      const own = watching ? head : me
      if (options.hideHeads && pair.some(s => s !== own && s >= WATCHERS)) return
      void bumpSound(hard); if (hard && own !== null && pair.includes(own)) { camera.bounce(); redraw() }
    },
    voiceList(m: Parameters<Voice['list']>[0]) { voice.list(m) },
    signal(from: string, data: string) { voice.signal(from, data) },
    speak(seat: number, text: string, lang?: string) { if (!opts.quiet(seat)) speech.say(seat, text, lang) },
    roll(seat: number, text: string, r: Parameters<Dice['play']>[0]) { dice.play(r, seat, text); sound(r.dice[0].kind === 'coin' ? 'flipcoin' : 'rolldie'); redraw() },
    again() { told = ''; figures.letGo(); voice.again() },
    dispose() { active = false; clearInterval(dayTimer); removeEventListener('resize', resize); surface.dispose(); voice.gone(); music.close(); gl.dispose() },
  }
}
