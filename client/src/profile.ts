import type { Profile } from '../../shared/messages.ts'
import { HOST, Music } from './music.ts'
import { THEMES } from './themes.ts'
import { el } from './ui.ts'

export const COLORS = ['#2c8f8b', '#b25a78', '#5269c4', '#bb7f3d', '#5f9a49', '#8259b8', '#c04a44', '#5b6475']
type Kind = 'portrait' | 'mat'
/** The largest size they are kept in. The mat has the shape of the one on the table, and is as wide as the server allows. */
const SIZE: Record<Kind, [number, number]> = { portrait: [512, 512], mat: [2048, 1195] }
/** In base64, which is how this browser keeps them: it has about 5 million characters for everything, and the server takes 1.5 MB. */
const LONGEST = 1_800_000
/** What to draw a picture on so that it fills all of it: no larger than `most`, nor than the picture itself. */
export function fit(w: number, h: number, [W, H]: [number, number], most = 1) { const k = Math.max(W / w, H / h), by = Math.min(1, 1 / k, most); return { w: Math.max(1, Math.round(W * by)), h: Math.max(1, Math.round(H * by)) } }

export function readProfile(): Profile | null {
  try { const p = JSON.parse(localStorage.getItem('profile') ?? '') as Profile; return p.name && p.color ? p : null } catch { return null }
}
export const readPicture = (k: Kind) => localStorage.getItem(k)
/** Pictures chosen or taken away here that the table has not been sent, or that did not arrive. */
export const unsent = new Set<Kind>()
const last: Partial<Record<Kind, Promise<void>>> = {}

/** Made smaller here, before it leaves this computer. Drawing it again also removes hidden data such as where a photo was taken. `most` is the part of the largest size it may have. */
async function shrink(file: Blob, kind: Kind, most: number): Promise<string> {
  const pic = await createImageBitmap(file), c = document.createElement('canvas'), { w, h } = fit(pic.width, pic.height, SIZE[kind], most); c.width = w; c.height = h
  const k = Math.max(w / pic.width, h / pic.height), g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'
  g.drawImage(pic, (w - pic.width * k) / 2, (h - pic.height * k) / 2, pic.width * k, pic.height * k); pic.close()
  let url = ''; for (const q of [0.88, 0.8, 0.7, 0.5]) { url = c.toDataURL('image/jpeg', q); if (url.length <= LONGEST) break }
  return url
}
/** Sends your saved portrait or mat to a table, or takes it away there. Throws with a reason to show the player. One after the other, so that an older picture never arrives after a newer one. */
export function sharePicture(room: string, key: string, kind: Kind): Promise<void> {
  unsent.add(kind)
  return last[kind] = (last[kind] ?? Promise.resolve()).catch(() => {}).then(async () => {
    if (!unsent.delete(kind)) return // The one before took this picture along.
    try { await send(room, key, kind) } catch (e) { unsent.add(kind); throw e }
  })
}
async function send(room: string, key: string, kind: Kind) {
  // Not fetch(url): our content security policy refuses data: addresses there.
  const url = readPicture(kind), body = url ? new Blob([Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), c => c.charCodeAt(0))], { type: 'image/jpeg' }) : undefined
  const r = await fetch(`/api/rooms/${room}/${kind}`, { method: body ? 'PUT' : 'DELETE', headers: { 'x-key': key }, body, signal: AbortSignal.timeout(60_000) }).catch(() => { throw new Error('The server does not answer') })
  if (!r.ok) throw new Error((await r.json().catch(() => null) as { error?: string } | null)?.error ?? 'The server refused it')
}

/** Chooses the music for your turns, and lets you hear it. */
function themePicker(chosen: string | undefined) {
  const list = el('select', {}, new Option('From the types in my deck', ''), ...Object.entries(THEMES).map(([id, t]) => new Option(t.name, id))); list.value = chosen ?? ''
  // The host may have more. One that is gone is no longer chosen.
  void fetch('/music/pokemon').then(r => (r.ok ? r.json() as Promise<string[]> : [])).then(names => { if (!names.length) return; const g = el('optgroup', { label: 'From the host' }, ...names.map(n => new Option(n.replaceAll('-', ' '), HOST + n))), now = list.value; list.append(g); list.value = now || (chosen ?? ''); if (list.selectedIndex < 0) list.value = '' }).catch(() => {})
  let music: Music | null = null, fighting = false
  const row = el('div', { className: 'row' }); row.style.alignItems = 'end'
  const stop = () => { music?.close(); music = null; mark() }
  const play = () => { music?.follow({ theme: list.value, fighting, attacks: 0, heat: 0.4, low: false }) }
  const hear = (label: string, fight: boolean) => el('button', { type: 'button', textContent: label, onclick: () => { if (music && fighting === fight) return stop(); fighting = fight; music ??= new Music('pokemon', () => row.isConnected && row.checkVisibility()); play(); mark() } })
  const calm = hear('Hear it calm', false), fight = hear('Hear it in a fight', true), mark = () => { calm.disabled = fight.disabled = !list.value; calm.ariaPressed = String(!!music && !fighting); fight.ariaPressed = String(!!music && fighting) }
  list.onchange = () => { if (list.value) play(); else music?.close(); if (!list.value) music = null; mark() }; row.append(el('label', {}, 'Theme in Pokémon', list), calm, fight); mark(); return { row, stop, get value() { return list.value } }
}

/** Name, colour, portrait, mat and theme. Kept in this browser and reused at the next table. */
export function profileForm(done: (p: Profile, unsent: Kind[]) => void, label: string, extra: HTMLElement[] = [], taken: string[] = []): HTMLFormElement {
  const old = readProfile(); const free = COLORS.filter(c => !taken.includes(c)), any = free.length ? free : COLORS
  // Your usual colour, unless someone at this table has it already.
  let color = old && (any.includes(old.color) || !COLORS.includes(old.color)) ? old.color : any[Math.floor(Math.random() * any.length)]
  const name = el('input', { value: old?.name ?? '', required: true, maxLength: 24, placeholder: 'Your name', autocomplete: 'nickname', ariaLabel: 'Your name' })
  const swatches = COLORS.map(c => { const b = el('button', { type: 'button', className: 'swatch', ariaLabel: `Colour ${COLORS.indexOf(c) + 1}`, onclick: () => { color = c; mark() } }); b.style.background = c; return b })
  const mark = () => swatches.forEach((b, i) => { b.ariaPressed = String(COLORS[i] === color) })
  const note = el('p', { className: 'bad', role: 'alert' })
  const picture = (kind: Kind, title: string, standard: string | null) => {
    const img = el('img', { alt: title, className: kind }), input = el('input', { type: 'file', accept: 'image/*', hidden: true }), clear = el('button', { type: 'button', textContent: 'Use the standard one' })
    const show = () => { const p = readPicture(kind); img.hidden = !(p ?? standard); img.src = p ?? standard ?? ''; clear.hidden = !p }
    const set = (v: string | null) => { try { if (v) localStorage.setItem(kind, v); else localStorage.removeItem(kind) } catch { return false } unsent.add(kind); note.textContent = ''; show(); return true }
    input.onchange = async () => {
      const f = input.files?.[0]; input.value = ''; if (!f) return
      // Smaller where the browser has little room left.
      try { for (const most of [1, 0.6, 0.3]) if (set(await shrink(f, kind, most))) return; note.textContent = 'This browser has no room to keep that picture' } catch { note.textContent = 'That file is not a picture this browser can open' }
    }
    clear.onclick = () => { set(null) }; show()
    return el('div', { className: 'pick' }, img, el('div', {}, el('b', { textContent: title }), el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Choose a picture', onclick: () => input.click() }), clear, input)))
  }
  const theme = themePicker(old?.theme)
  const form = el('form', { className: 'profile' }, el('label', {}, 'Name', name), el('div', { className: 'row' }, ...swatches), picture('portrait', 'Portrait', '/demo/portrait.png'), picture('mat', 'Playmat', null), theme.row, ...extra, note, el('button', { className: 'main', textContent: label }))
  mark()
  form.onsubmit = e => {
    e.preventDefault(); const p: Profile = { name: name.value.trim(), color, ...(theme.value ? { theme: theme.value } : {}) }; if (!p.name) return; theme.stop()
    localStorage.setItem('profile', JSON.stringify(p)); done(p, [...unsent])
  }
  return form
}
