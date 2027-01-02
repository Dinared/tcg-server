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

export interface ShellOptions<R extends TableRoom = TableRoom, S extends TableSurface = TableSurface> {
  canvas: HTMLCanvasElement
  fpsElement?: HTMLElement | null
  layout: TableLayout
  seatCount?: number
  me: number
  head: number | null
  /** Optional custom `TableRoom` subclass (e.g. card room with playmat surface helpers). */
  room?: R
  send(m: { do: string; [key: string]: unknown }): void
  quietly(m: { do: string; [key: string]: unknown }): void
  notice(text: string): void
  name(seat: number): string
  quiet(seat: number): boolean
  onRollLog(seat: number, text: string): void
  onVoiceChanged(): void
  mount(host: SurfaceHost<R>): S
}

/**
 * Genre-agnostic 3D tabletop runtime shell: WebGL renderer, room lighting, seated/flying camera,
 * avatars, gaze/bump physics, spatial WebRTC voice, push-to-talk key handling, TTS speech,
 * physics dice and adaptive music. Mode-specific visuals and interactions mount through `TableSurface`.
 */
export function createTableShell<R extends TableRoom = TableRoom, S extends TableSurface = TableSurface>(opts: ShellOptions<R, S>) {
  const { canvas, layout, me, head } = opts, watching = me < 0
  const gl = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap
  const seats = layout.seats(opts.seatCount ?? 10)
  const fly = watching ? new FlyCamera(Math.max(0, (head ?? 0) - WATCHERS)) : null
  const camera = fly ?? new SeatCamera(seats[me])
  const room = (opts.room ?? new TableRoom()) as R
  const figures = new Figures(room.scene, seats, me)
  const resolution = new Resolution()
  const gazes = new Map<number, Gaze>()
  let awake = true, active = true
  const redraw = () => { awake = true }

  const dice = new Dice(room.scene, (_, seat, text) => opts.onRollLog(seat, text))
  const voice = new Voice({ send: m => opts.quietly(m as { do: string; [key: string]: unknown }), notice: opts.notice, name: opts.name, quiet: opts.quiet, changed: opts.onVoiceChanged })
  const speech = new Speech({ distance: s => (s === me || s < 0 ? 0 : figures.mouth(s, new Vector3()).distanceTo(camera.cam.position)), notice: opts.notice })
  const music = new Music()

  let surface!: S
  const look = () => {
    resolution.configure(options.quality, devicePixelRatio)
    gl.setPixelRatio(resolution.ratio)
    room.shadows = options.quality !== 'low'
    document.body.classList.toggle('calm', options.calm)
    surface?.onOptionsChanged?.()
    redraw()
  }

  const host: SurfaceHost<R> = { gl, scene: room.scene, canvas, layout, seats, camera, fly, me, head, watching, room, figures, dice, voice, speech, music, gazes, redraw, look }
  surface = opts.mount(host)
  look()

  loadTexture(new URL('../wood.jpg', import.meta.url).href, undefined, detailed() ? 0 : 512).then(t => { setGrain(t); redraw() }, e => console.warn('wood', e))
  loadSurroundings().then(m => { room.surround(m); redraw() }, e => console.warn('surroundings', e))
  const daylight = () => { room.time = dayAt(hourNow()); redraw() }; daylight()
  const dayTimer = setInterval(daylight, 60_000)

  const resize = () => { gl.setSize(innerWidth, innerHeight, false); camera.cam.aspect = innerWidth / innerHeight; camera.cam.updateProjectionMatrix(); redraw(); surface.onResize?.() }
  addEventListener('resize', resize); resize()

  // Push-to-talk key release and spectator flying keys belong to the shared shell.
  let heldV = false
  const releaseV = () => { if (heldV) { heldV = false; voice.key(false) } }
  const onKeyDown = (e: KeyboardEvent) => {
    if (fly) {
      fly.fast = e.shiftKey
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]') && !(e.target as HTMLElement).matches('select, input, textarea') && fly.key(e.code, true)) { e.preventDefault(); redraw() }
    }
    if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]') || (e.target as HTMLElement).matches('select, input, textarea')) return
    if (e.key.toLowerCase() === 'v' && !e.repeat) { heldV = true; voice.key(true) }
  }
  const onKeyUp = (e: KeyboardEvent) => {
    if (fly) { fly.fast = e.shiftKey; fly.key(e.code, false) }
    if (e.key.toLowerCase() === 'v') releaseV()
  }
  const onBlur = () => { releaseV(); fly?.stop() }
  addEventListener('keydown', onKeyDown)
  addEventListener('keyup', onKeyUp)
  addEventListener('blur', onBlur)

  let told = '', toldAt = 0
  function tellGaze(t: number) {
    const g = camera.gaze(), round3 = (n: number) => Math.round(n * 1000) / 1000
    const now: Gaze = { eye: g.eye.map(round3), yaw: round3(g.yaw), pitch: round3(g.pitch) }, text = JSON.stringify(now)
    if (text !== told) { told = text; toldAt = t; opts.quietly({ do: 'gaze', gaze: now }) }
  }
  const bumps = new Bumps((seat, hard) => { tellGaze(performance.now()); opts.quietly({ do: 'bump', seat, hard }) })
  const faced = !watching || head !== null
  void readyKiss()

  let last = performance.now(), rendered = false
  const speed = new URLSearchParams(location.search).has('fps') ? { frames: 0, work: 0, since: last, renderer: rendererName(gl.getContext()) } : null

  function frame(t: number) {
    if (!active) return
    if (options.adaptive && rendered) resolution.sample(t - last)
    rendered = false
    const dt = Math.min(0.05, (t - last) / 1000); last = t
    surface.beforeFrame?.(dt, t)
    if (figures.talk(s => Math.max(voice.level(s), speech.level(s)))) awake = true
    music.duck(voice.talking || speech.reading)
    const viewCam = surface.renderCamera?.() ?? camera.cam
    const elsewhere = surface.idleDraw?.(t, viewCam) ?? false
    if (awake || surface.wantsRender?.() || speed) {
      rendered = true
      if (gl.getPixelRatio() !== resolution.ratio) gl.setPixelRatio(resolution.ratio)
      const before = performance.now()
      const flying = camera.update(dt), face = faced ? figures.myFace(camera.gaze()) : null; figures.mineAt = face
      if (face) bumps.update(t, face, figures.faces(), camera)
      surface.onCameraMoved?.(flying)
      const posing = figures.update(dt, s => surface.handSize?.(s) ?? 0, camera.cam.position, camera.gaze())
      const rolling = dice.update(dt)
      const surfaceBusy = surface.update(dt, t)
      surface.beforeDraw?.()
      room.draw(gl, surface.renderCamera?.() ?? camera.cam)
      surface.afterDraw?.()
      awake = flying || posing || rolling || surfaceBusy
      if (speed) { speed.frames++; speed.work += performance.now() - before }
    } else if (elsewhere) {
      surface.beforeDraw?.()
      room.draw(gl, surface.renderCamera?.() ?? camera.cam)
    }
    const camPos = camera.cam.position, e = camera.cam.matrixWorld.elements, mouth = new Vector3()
    voice.update({ position: [camPos.x, camPos.y, camPos.z], forward: [-e[8], -e[9], -e[10]], up: [e[4], e[5], e[6]] }, s => { const h = figures.mouth(s, mouth); return [h.x, h.y, h.z] })
    if (t - toldAt > GAZE_MS && faced) tellGaze(t)
    if (speed && opts.fpsElement && t - speed.since > 1000) {
      const extra = surface.fpsExtra?.()
      opts.fpsElement.textContent = `${Math.round(speed.frames * 1000 / (t - speed.since))} fps · ${(speed.work / speed.frames).toFixed(1)} ms per frame · ${gl.info.render.calls} draws${extra ? ` · ${extra}` : ''} · ${canvas.width}×${canvas.height} · ${speed.renderer}`
      Object.assign(speed, { frames: 0, work: 0, since: t })
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  if (watching && head !== null) voice.listen()

  return {
    host,
    surface,
    look,
    redraw,
    gaze(seat: number, g: Gaze) { if (seat >= WATCHERS) gazes.set(seat, g); figures.look(seat, g); redraw() },
    reach(seat: number, at: [x: number, z: number] | null) { figures.reach(seat, at); redraw() },
    bump(pair: [number, number], hard: boolean) {
      const own = watching ? head : me
      // Heads you do not want to see are not there for you.
      if (options.hideHeads && pair.some(s => s !== own && s >= WATCHERS)) return
      void bumpSound(hard); if (hard && own !== null && pair.includes(own)) { camera.bounce(); redraw() }
    },
    voiceList(m: Parameters<Voice['list']>[0]) { voice.list(m) },
    signal(from: string, data: string) { voice.signal(from, data) },
    speak(seat: number, text: string, lang?: string) { if (!opts.quiet(seat)) speech.say(seat, text, lang) },
    roll(seat: number, text: string, r: Parameters<Dice['play']>[0]) { dice.play(r, seat, text); sound(r.dice[0].kind === 'coin' ? 'flipcoin' : 'rolldie'); redraw() },
    again() { told = ''; figures.letGo(); voice.again() },
    gone() { redraw(); voice.gone(); music.close() },
    dispose() { active = false; clearInterval(dayTimer); removeEventListener('resize', resize); removeEventListener('keydown', onKeyDown); removeEventListener('keyup', onKeyUp); removeEventListener('blur', onBlur); surface.dispose(); voice.gone(); music.close(); gl.dispose() },
  }
}
