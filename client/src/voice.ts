import { loadRnnoise, RnnoiseWorkletNode } from '@sapphi-red/web-noise-suppressor'
import plainWasm from '@sapphi-red/web-noise-suppressor/rnnoise.wasm?url'
import fastWasm from '@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url'
import worklet from '@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url'
import type { ToClient, ToServer, VoiceServer } from '../../shared/messages.ts'
import { options } from './options.ts'

export type Vec3 = readonly [x: number, y: number, z: number]
export type ListenerPose = { position: Vec3; forward: Vec3; up: Vec3 }

/** Full volume up to NEAR (1 unit = 10 cm); beyond that half as loud at twice the distance. Somebody opposite is about 10 away while both sit back. */
export const NEAR = 3
/** Addresses are found one by one. Sent in groups, they stay below the server's limit on messages. */
const GROUP_MS = 250
/** Most people let go of the key a moment before their last word ends. */
const TAIL_MS = 200
type Voices = Extract<ToClient, { t: 'voice' }>
interface Note { sdp?: RTCSessionDescriptionInit; ice?: RTCIceCandidateInit[] }
interface Mic { track: MediaStreamTrack; mute(on: boolean): void; stop(): void }

/** Opens the microphone. Noise is removed here, before anything is sent; if that cannot run, the browser's own removal is used. */
async function openMic(): Promise<Mic> {
  const clean = options.clean, stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, autoGainControl: true, noiseSuppression: false, channelCount: 1 } }), raw = stream.getAudioTracks()[0]
  let ctx: AudioContext | null = null, node: RnnoiseWorkletNode | null = null, track = raw
  if (clean) try {
    // RNNoise only knows 48 kHz.
    ctx = new AudioContext({ sampleRate: 48_000 })
    const [wasmBinary] = await Promise.all([loadRnnoise({ url: plainWasm, simdUrl: fastWasm }), ctx.audioWorklet.addModule(worklet)])
    const out = ctx.createMediaStreamDestination(); out.channelCount = 1
    node = new RnnoiseWorkletNode(ctx, { wasmBinary, maxChannels: 1 }); node.channelCount = 1; node.channelCountMode = 'explicit'
    ctx.createMediaStreamSource(stream).connect(node).connect(out); await ctx.resume(); track = out.stream.getAudioTracks()[0]
  } catch (e) {
    console.warn('Noise removal cannot run here, so the browser does it', e)
    void ctx?.close(); ctx = node = null; track = raw; await raw.applyConstraints({ echoCancellation: true, autoGainControl: true, noiseSuppression: true, channelCount: 1 }).catch(() => {})
  }
  return { track, mute: on => { raw.enabled = !on }, stop: () => { raw.stop(); track.stop(); node?.destroy(); void ctx?.close() } }
}

/** The direct line to one other person. */
class Peer {
  readonly seat: number; readonly pc: RTCPeerConnection
  readonly place: PannerNode; level = 0; private out: AudioNode; private heard = true
  private meter: AnalyserNode; private wave = new Float32Array(512)
  /** Chrome only passes on sound from others while an element plays it, too. This one is mute. */
  private keep = new Audio()
  private jobs: Promise<unknown> = Promise.resolve(); private ice: RTCIceCandidateInit[] = []; private timer = 0; private failed = 0; private calls: boolean
  private track: MediaStreamTrack | null; private sender: RTCRtpSender | null = null
  private send: (n: Note) => void

  /** Of each two people exactly one `calls`, so they never talk at cross purposes. */
  constructor(o: { seat: number; calls: boolean; servers: VoiceServer[]; ctx: AudioContext; out: AudioNode; /** None while you only listen. */ track: MediaStreamTrack | null; send: (n: Note) => void; lost: () => void }) {
    this.seat = o.seat; this.track = o.track; this.calls = o.calls; this.send = o.send; this.out = o.out
    this.place = new PannerNode(o.ctx, { panningModel: 'HRTF', distanceModel: 'inverse', refDistance: NEAR, rolloffFactor: 1 }); this.meter = new AnalyserNode(o.ctx, { fftSize: 512 })
    this.meter.connect(this.place).connect(o.out); this.keep.muted = true
    const pc = this.pc = new RTCPeerConnection({ iceServers: o.servers })
    // Open both ways from the start, so a microphone can come later without connecting again.
    if (o.calls) this.sender = pc.addTransceiver(o.track ?? 'audio', { direction: 'sendrecv' }).sender
    pc.ontrack = e => { const s = new MediaStream([e.track]); this.keep.srcObject = s; this.keep.play().catch(() => {}); o.ctx.createMediaStreamSource(s).connect(this.meter) }
    pc.onicecandidate = e => { if (!e.candidate) return; this.ice.push(e.candidate.toJSON()); this.timer ||= window.setTimeout(() => { this.timer = 0; this.send({ ice: this.ice.splice(0) }) }, GROUP_MS) }
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') this.failed = 0
      if (pc.connectionState === 'failed') { if (++this.failed === 1) { if (this.calls) this.call(true) } else if (this.failed === 2) o.lost() }
    }
    if (this.calls) this.call(false)
  }
  /** One thing after the other, in the order it arrived. */
  private then(job: () => Promise<void>) { this.jobs = this.jobs.then(job).catch(e => { if (this.pc.signalingState !== 'closed') console.warn('Voice:', e) }) }
  private async tell() { this.send({ sdp: this.pc.localDescription!.toJSON() }) }
  private call(iceRestart: boolean) { this.then(async () => { await this.pc.setLocalDescription(await this.pc.createOffer({ iceRestart })); await this.tell() }) }
  take(text: string) {
    this.then(async () => {
      const n = JSON.parse(text) as Note
      if (n.sdp) { await this.pc.setRemoteDescription(n.sdp); if (n.sdp.type === 'offer') { await this.answer(); await this.pc.setLocalDescription(); await this.tell() } }
      for (const c of n.ice ?? []) await this.pc.addIceCandidate(c)
    })
  }
  /** The line the other side opened is used for this side's voice, too. */
  private async answer() {
    if (this.sender) return
    const [line] = this.pc.getTransceivers(); line.direction = 'sendrecv'; this.sender = line.sender; await this.sender.replaceTrack(this.track)
  }
  hear(on: boolean) { if (on === this.heard) return; this.heard = on; if (on) this.place.connect(this.out); else this.place.disconnect() }
  async use(track: MediaStreamTrack | null) { this.track = track; await this.sender?.replaceTrack(track) }
  /** How loud they speak at the source, 0 to 1, falling off softly. */
  listen() {
    this.meter.getFloatTimeDomainData(this.wave); let sum = 0; for (const v of this.wave) sum += v * v
    const now = Math.min(1, Math.max(0, Math.sqrt(sum / this.wave.length) - 0.01) * 7); this.level = now > this.level ? now : this.level * 0.85 < 0.02 ? 0 : this.level * 0.85
  }
  close() { clearTimeout(this.timer); this.pc.close(); this.keep.srcObject = null; this.meter.disconnect(); this.place.disconnect() }
}

/**
 * Talking at the table. Everyone's voice comes from where their head is, and you hear with your own:
 * whoever stretches their neck across the table is heard there. The sound goes straight from browser to browser.
 */
export class Voice {
  /** Your microphone is open, even if it is mute. */
  on = false; muted = false
  /** You are in the voice chat, perhaps only to listen. */
  private inside = false; private listens = false
  /** Everyone in the voice chat, also while you are not. */
  all: Voices['voices'] = []
  private tail = 0; private starting = false; private waiting = false; private id: string | null = null
  private mic: Mic | null = null; private ctx: AudioContext | null = null; private out: GainNode | null = null; private peers = new Map<string, Peer>()
  private o: { send: (m: ToServer) => void; changed: () => void; notice: (text: string) => void; name: (seat: number) => string; /** You do not want to hear them. */ quiet: (seat: number) => boolean }
  constructor(o: Voice['o']) { this.o = o }

  /** Must come from a click: browsers neither play nor ask otherwise. */
  async start() {
    if (this.on || this.starting) return
    if (!navigator.mediaDevices || !globalThis.RTCPeerConnection) return this.o.notice('Browsers only allow the microphone on https:// addresses, or on the computer that runs the server')
    this.starting = true; const ctx = this.open()
    try { const mic = await openMic(); if (this.ctx !== ctx) { mic.stop(); this.starting = false; return } this.mic = mic; await ctx.resume() } catch (e) {
      this.mic?.stop(); this.mic = null; if (!this.inside) this.shut(); this.starting = false; const name = (e as Error).name
      return this.o.notice(name === 'NotAllowedError' ? 'The browser may not use the microphone. Allow it next to the address, then try again' : name === 'NotFoundError' ? 'No microphone was found' : `The microphone could not be opened: ${(e as Error).message}`)
    }
    this.starting = false; this.inside = this.on = true; this.muted = options.mic === 'push'; this.mic.mute(this.muted); this.give(); this.again()
  }
  /** Hears the others without a microphone. That needs no permission, but there is no sound before the first click or key. */
  listen() {
    if (this.inside || !globalThis.RTCPeerConnection) return
    this.listens = this.inside = true; const ctx = this.open(), wake = () => { void this.ctx?.resume() }
    if (ctx.state !== 'running') for (const e of ['pointerup', 'keydown']) addEventListener(e, wake, { once: true, capture: true })
    this.again()
  }
  private open() {
    if (this.ctx) return this.ctx
    const ctx = this.ctx = new AudioContext()
    // Somebody right at your ear must not hurt.
    this.out = new GainNode(ctx); this.out.connect(new DynamicsCompressorNode(ctx, { threshold: -8, knee: 6, ratio: 12, attack: 0.003, release: 0.2 })).connect(ctx.destination); this.volume(); return ctx
  }
  private shut() { void this.ctx?.close(); this.ctx = this.out = null }
  /** Everybody gets the sound of the microphone that is open now, or none. */
  private give() { return Promise.all([...this.peers.values()].map(p => p.use(this.mic?.track ?? null))) }
  /** Closes the microphone. Who came to listen goes on listening. */
  stop() {
    if (!this.on) return
    if (!this.listens) { this.o.send({ do: 'voice', on: false }); return this.end() }
    clearTimeout(this.tail); this.on = false; this.mic?.stop(); this.mic = null; void this.give(); this.again()
  }
  private end() {
    clearTimeout(this.tail); this.on = this.inside = this.listens = this.waiting = false; this.hangUp(); this.id = null
    this.mic?.stop(); this.mic = null; this.shut(); this.o.changed()
  }
  private hangUp() { for (const p of this.peers.values()) p.close(); this.peers.clear() }
  /** The table is gone, or you are. */
  gone() { if (this.inside) this.end() }
  /** Tells the server that you are in the voice chat; also after the connection to it was lost. */
  again() { if (!this.inside) return; this.waiting = true; this.tell() }
  private tell() { this.o.send({ do: 'voice', on: true, muted: this.on && this.muted, listens: !this.on }); this.o.changed() }
  mute(on = !this.muted) { clearTimeout(this.tail); if (!this.on || on === this.muted) return; this.muted = on; this.mic!.mute(on); this.tell() }
  /** The key went down or up. With an open microphone each press mutes or unmutes; otherwise you are heard while it is down. */
  key(down: boolean) {
    if (options.mic === 'open') { if (down) this.mute() } else if (down) this.mute(false)
    else { clearTimeout(this.tail); this.tail = window.setTimeout(() => this.mute(true), TAIL_MS) }
  }
  /** After changing between open microphone and push to talk. */
  mode() { this.mute(options.mic === 'push'); this.o.changed() }
  volume() { if (this.out) this.out.gain.value = options.voices * 3 }
  /** Opens the microphone again, with or without noise removal. */
  async renew() {
    if (!this.on || this.starting) return
    this.starting = true
    try {
      const old = this.mic, mic = await openMic(); if (!this.on) return mic.stop()
      this.mic = mic; mic.mute(this.muted); await this.give(); old?.stop()
    } catch (e) { this.o.notice(`The microphone could not be opened again: ${(e as Error).message}`) } finally { this.starting = false }
  }

  /** How many have a microphone open. */
  get talkers() { return this.all.filter(v => !v.listens).length }

  list(m: Voices) {
    this.all = m.voices
    if (this.inside) {
      if (m.you !== this.id) { this.hangUp(); this.id = m.you }
      if (m.you) this.waiting = false; else if (!this.waiting) { this.o.notice('Your voice now comes from another window'); return this.end() }
      for (const [id, p] of this.peers) if (!m.voices.some(v => v.id === id)) { p.close(); this.peers.delete(id) }
      // Two who only listen have nothing to tell each other. Both sides see the same list, so they agree on that.
      const quiet = m.voices.find(v => v.id === m.you)?.listens
      if (m.you) for (const v of m.voices) if (v.id !== m.you && !this.peers.has(v.id) && !(quiet && v.listens)) this.peers.set(v.id, new Peer({
        seat: v.seat, calls: m.you > v.id, servers: m.servers, ctx: this.ctx!, out: this.out!, track: this.mic?.track ?? null, send: n => this.o.send({ do: 'signal', to: v.id, data: JSON.stringify(n) }),
        lost: () => this.o.notice(`No voice connection with ${this.o.name(v.seat)}: one of your networks does not allow it. docs/hosting.md tells what helps`),
      }))
      this.hush()
    }
    this.o.changed()
  }
  /** After changing whom you want to hear. */
  hush() { for (const p of this.peers.values()) p.hear(!this.o.quiet(p.seat)) }
  signal(from: string, data: string) { this.peers.get(from)?.take(data) }
  level(seat: number) { for (const p of this.peers.values()) if (p.seat === seat) return p.level; return 0 }

  /** Whether somebody you hear is speaking. */
  get talking() { for (const p of this.peers.values()) if (p.level > 0.05 && !this.o.quiet(p.seat)) return true; return false }

  /** Puts your ears where your camera is, and each voice where that player's head is. */
  update(listener: ListenerPose, head: (seat: number) => Vec3) {
    if (!this.ctx || !this.peers.size) return
    const l = this.ctx.listener, [px, py, pz] = listener.position, [fx, fy, fz] = listener.forward, [ux, uy, uz] = listener.up
    if (l.positionX && l.forwardX) {
      l.positionX.value = px; l.positionY.value = py; l.positionZ.value = pz
      l.forwardX.value = fx; l.forwardY.value = fy; l.forwardZ.value = fz; l.upX.value = ux; l.upY.value = uy; l.upZ.value = uz
    } else { l.setPosition(px, py, pz); l.setOrientation(fx, fy, fz, ux, uy, uz) } // Older Firefox.
    for (const q of this.peers.values()) { const [hx, hy, hz] = head(q.seat); q.place.positionX.value = hx; q.place.positionY.value = hy; q.place.positionZ.value = hz; q.listen() }
  }
}
