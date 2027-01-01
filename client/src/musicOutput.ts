import { isBass, isPercussion } from '../../shared/music.ts'

type Group = 'full' | 'pitch' | 'bass' | 'percussion'
export type Release = 'pitch' | 'bass'
interface Channel<T> { gate: GainNode; sounds: T }

/** Each group has its own effects so a release can fade sound already in the room. */
export class MusicOutput<T> {
  private groups = new Map<Group, Channel<T>>()
  private fading = new Set<Channel<T>>()

  private c: BaseAudioContext
  private out: AudioNode
  private create: (gate: GainNode) => T
  private routed: boolean
  private dispose?: (sounds: T) => void

  constructor(c: BaseAudioContext, out: AudioNode, create: (gate: GainNode) => T, routed = false, dispose?: (sounds: T) => void) {
    this.c = c
    this.out = out
    this.create = create
    this.routed = routed
    this.dispose = dispose
  }

  forPart(part: string): T {
    const group = !this.routed ? 'full' : isBass(part) ? 'bass' : isPercussion(part) ? 'percussion' : 'pitch'
    let current = this.groups.get(group)
    if (!current) {
      const gate = new GainNode(this.c)
      gate.connect(this.out)
      this.groups.set(group, current = { gate, sounds: this.create(gate) })
    }
    return current.sounds
  }

  release(group: Release, end: number, start = end - 0.025) {
    this.fade('bass', end, start)
    if (group === 'pitch') this.fade('pitch', end, start)
  }

  private fade(group: Group, end: number, start: number) {
    const current = this.groups.get(group)
    if (!current) return
    this.groups.delete(group)

    const { gate } = current
    const to = Math.max(this.c.currentTime, end)
    const from = Math.max(this.c.currentTime, start)
    gate.gain.setValueAtTime(1, from)
    gate.gain.linearRampToValueAtTime(0, to)
    this.fading.add(current)

    const cleanup = new ConstantSourceNode(this.c, { offset: 0 })
    cleanup.connect(gate)
    cleanup.onended = () => {
      if (this.fading.delete(current)) this.disconnect(current)
    }
    cleanup.start()
    cleanup.stop(to)
  }

  private disconnect({ gate, sounds }: Channel<T>) {
    gate.disconnect()
    this.dispose?.(sounds)
  }

  clear() {
    for (const current of this.groups.values()) this.disconnect(current)
    for (const current of this.fading) this.disconnect(current)
    this.groups.clear()
    this.fading.clear()
  }
}
