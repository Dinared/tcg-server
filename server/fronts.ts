import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { kindOf, type Ours, windowOf } from '../shared/ours.ts'
import type { CardArt, CardFront, SpritePair } from '../shared/types.ts'
import { field } from './cardDb.ts'
import type { Print } from './game.ts'
import type { Keywords } from './keywords.ts'
import type { Plugin, Plugins } from './plugins.ts'
import type { Sprites, SpriteFile } from './sources.ts'

type Known = { path: string; plugin: string; priority: number } | { file: string } | { sprite: string; path: string; priority: number }

/** Gives pictures addresses that say nothing about the card, so an address alone cannot be used to look a card up. */
export class Fronts {
  private known = new Map<string, Known>()
  private tokens = new Map<string, string>()
  private plugins: Plugins
  private ours: Map<string, Ours>
  private words: Map<string, Keywords>
  private sprites: Map<string, Sprites>
  private keyed = new Map<string, Map<string, { text: string; front: CardFront }>>()
  /** A table asks for the same cards again with every move. */
  private explained = new WeakMap<Print['fields'], string[]>()
  constructor(plugins: Plugins, ours = new Map<string, Ours>(), keywords = new Map<string, Keywords>(), sprites = new Map<string, Sprites>()) { this.plugins = plugins; this.ours = ours; this.words = keywords; this.sprites = sprites }

  /** A better picture gets a new address, because browsers keep the old one. */
  private key(plugin: string, path: string) { return `${plugin} ${path} ${this.plugins.installed.get(plugin)?.pictures.version(path) ?? 0}` }
  private token(key: string, k: Known) {
    let t = this.tokens.get(key); if (!t) this.tokens.set(key, t = randomUUID())
    const old = this.known.get(t)
    if (!old || !('priority' in old) || !('priority' in k) || k.priority < old.priority) this.known.set(t, k)
    return `/img/${t}`
  }
  private explain(c: Print): string[] {
    let e = this.explained.get(c.fields); if (!e) this.explained.set(c.fields, e = this.words.get(c.plugin)?.explain(field(c, 'type'), field(c, 'text')) ?? [])
    return e
  }
  /** Every mechanic of a game by its tag in small letters, such as `firststrike`. */
  keywords(plugin: string): Map<string, { text: string; front: CardFront }> { return this.keyed.get(plugin) ?? this.keyed.set(plugin, new Map((this.words.get(plugin)?.list() ?? []).map(w => [w.tag.toLowerCase(), { text: w.tag, front: { url: '', name: w.name, text: w.means } }]))).get(plugin)! }
  private cut = new WeakMap<Print['fields'], CardArt | null>()
  /** Where the art of a card is kept, if it is a picture of its own. */
  artFile(c: Print): string | null { const h = this.ours.get(c.plugin)?.holograms, face = h && !h.windows && this.face(c); return face ? this.plugins.installed.get(c.plugin)!.pictures.art(face) : null }
  private art(c: Print, priority: number): CardArt | null {
    const h = this.ours.get(c.plugin)?.holograms, path = this.artFile(c); if (path) return { url: this.token(this.key(c.plugin, path), { path, plugin: c.plugin, priority }) }
    let a = this.cut.get(c.fields); if (a === undefined) { const at = h && windowOf(h, c.set, c.fields); this.cut.set(c.fields, a = at ? { at } : null) } return a
  }
  /** The two sides of a creature that stands over it, if the game has them. Each side gets a new address whenever its picture changes. */
  private sprite(c: Print, priority: number): SpritePair | null {
    const ours = this.ours.get(c.plugin), kind = ours && kindOf(ours, c.fields).kind
    if (!ours?.vitals?.kinds.includes(kind ?? '')) return null
    const s = this.sprites.get(c.plugin)?.of(c.name); if (!s) return null
    const side = (f: SpriteFile) => ({ url: this.token(`sprite ${c.plugin} ${f.path} ${f.changed}`, { sprite: c.plugin, path: f.path, priority }), x: f.x, y: f.y })
    return { species: s.species, height: s.height, front: side(s.front), back: side(s.back) }
  }
  /** `priority` is how urgent the picture is when somebody asks for it and it still has to be downloaded. The art and the sprite are only for cards that lie face up `inPlay`. */
  front(c: Print, priority: number, inPlay = false): CardFront {
    const art = inPlay && this.art(c, priority), sprite = inPlay && this.sprite(c, priority), ours = this.ours.get(c.plugin), script = field(c, 'script'), sound = field(c, 'sound'), explained = this.explain(c)
    const face = this.face(c), url = face ? this.token(this.key(c.plugin, face), { path: face, plugin: c.plugin, priority }) : '/img/none'
    return { url, ...(ours?.energyIcons ? { energyIcons: ours.energyIcons } : {}), name: c.name, text: [field(c, 'type'), field(c, 'text').replaceAll(' | ', '\n')].filter(Boolean).join('\n'), ...(explained.length ? { explained } : {}), ...(script ? { script } : {}), ...(sound ? { sound } : {}), ...(ours ? kindOf(ours, c.fields) : {}), ...(art ? { art } : {}), ...(sprite ? { sprite } : {}) }
  }
  /** The other side of a double-faced card. */
  other(c: Print, priority: number): string | null { const face = this.face(c, 1); return face && this.token(this.key(c.plugin, face), { path: face, plugin: c.plugin, priority }) }
  face(c: Print, side = 0): string | null { return (c.faces[side] && this.plugins.installed.get(c.plugin)?.pictures.face(c.set, c.faces[side])?.path) || null }
  file(path: string, version = 0) { return this.token(`file ${path} ${version}`, { file: path }) }
  back(p: Plugin): string {
    const files = this.plugins.folder(p.id, 'files'), images = this.plugins.folder(p.id, 'images')
    const at = ['jpg', 'png'].flatMap(e => [join(files, `cardback.${e}`), join(images, `general/cardback.${e}`)]).find(existsSync)
    return at ? this.file(at) : '/img/none'
  }
  /** The file to send, 'waiting' while it is being fetched, or null. Asking for a picture also queues it. */
  open(token: string, who: string): string | 'waiting' | null {
    const k = this.known.get(token); if (!k) return null
    if ('file' in k) return k.file
    if ('sprite' in k) {
      const s = this.sprites.get(k.sprite); if (!s) return null
      if (s.open) return s.open(k.path, `view ${who}`, k.priority)
      return existsSync(k.path) ? k.path : null
    }
    const p = this.plugins.installed.get(k.plugin)?.pictures; if (!p) return null
    const state = p.state(k.path)
    if (state === 'here') return p.file(k.path)
    if (state === 'missing') return null
    p.want(`view ${who}`, k.path, k.priority)
    return 'waiting'
  }
}
