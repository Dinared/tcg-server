export interface Options { /** 0 to 1. */ volume: number; /** How loud the music is, 0 to 1. */ music: number; /** How loud the other players are, 0 to 1. */ voices: number; /** How loud messages are read aloud, 0 to 1. At 0 they are not. */ aloud: number; /** Takes noise out of your microphone. */ clean: boolean; /** The microphone stays open, or only while V is held. */ mic: 'open' | 'push'; /** Cards snap to a grid when they are put down. */ snap: boolean; /** Card scripts meant for it run when a card is played. */ auto: boolean; /** Dropping energy, tools or evolutions onto a card attaches them, in games we have a plugin for. */ drop: boolean; /** The table is drawn less sharply by itself while it is slow. */ adaptive: boolean; /** How finely the table is drawn. */ quality: 'rtx' | 'veryhigh' | 'high' | 'medium' | 'low'; /** Cards, dice and people go straight to where they end up. */ calm: boolean; /** Those who watch are heard, but not drawn. */ hideHeads: boolean; /** The art of cards stands over them. */ auras: boolean; holograms: boolean; /** A picture of each creature stands on its card, in place of its art. */ sprites: boolean; /** Other tables in the background, where matches are played again. */ others: boolean; /** Width and height the chat was dragged to, in pixels. */ chat: [number, number] | null }
export const isNativeClient = () => typeof (globalThis as { __nativeHost?: { send?: unknown } }).__nativeHost?.send === 'function'
export const options: Options = { volume: 0.5, music: 0.3, voices: 0.5, aloud: 0.5, clean: true, mic: 'open', snap: false, auto: true, drop: true, adaptive: false, quality: 'high', calm: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false, hideHeads: false, holograms: true, sprites: true, auras: true, others: true, chat: null, ...read() }
function read(): Partial<Options> {
  // Until reading aloud had a volume of its own, it used the one of the voices.
  try {
    const o = JSON.parse(localStorage.getItem('options') ?? '{}') as Partial<Options>
    if (!isNativeClient() && o.quality === 'rtx') o.quality = 'veryhigh'
    return o.voices === undefined ? o : { aloud: o.voices, ...o }
  } catch { return {} }
}
export function setOption<K extends keyof Options>(k: K, v: Options[K]) { options[k] = v; localStorage.setItem('options', JSON.stringify(options)) }
/** Pictures are shown as large as they come. */
export const detailed = () => options.quality === 'high' || options.quality === 'veryhigh' || options.quality === 'rtx'

let folder = ''
const known = new Map<string, HTMLAudioElement | null>()
export const soundsOf = (plugin: string) => { folder = `/sound/${plugin}` }
/** Plays a sound of the plugin or of Lackey. Without such a file it stays quiet. */
export function sound(name: string | undefined) {
  if (!name || !options.volume || document.hidden) return
  let a = known.get(name)
  if (a === null) return
  if (!a) { a = new Audio(`${folder}/${encodeURIComponent(name)}`); a.onerror = () => known.set(name, null); known.set(name, a) }
  const one = a.paused ? a : a.cloneNode() as HTMLAudioElement
  one.volume = options.volume; one.currentTime = 0
  // Browsers stay silent until the first click on a page.
  one.play().catch(() => {})
}
