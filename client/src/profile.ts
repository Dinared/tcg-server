import type { Profile } from '../../shared/messages.ts'
import { el } from './ui.ts'

export const COLORS = ['#2c8f8b', '#b25a78', '#5269c4', '#bb7f3d', '#5f9a49', '#8259b8', '#c04a44', '#5b6475']
type Kind = 'portrait' | 'mat'
const SIZE: Record<Kind, [number, number]> = { portrait: [512, 512], mat: [1220, 712] }

export function readProfile(): Profile | null {
  try { const p = JSON.parse(localStorage.getItem('profile') ?? '') as Profile; return p.name && p.color ? p : null } catch { return null }
}
export const readPicture = (k: Kind) => localStorage.getItem(k)
/** Pictures chosen or taken away here that the table has not been sent, or that did not arrive. */
export const unsent = new Set<Kind>()
const last: Partial<Record<Kind, Promise<void>>> = {}

/** Made smaller here, before it leaves this computer. Drawing it again also removes hidden data such as where a photo was taken. */
async function shrink(file: Blob, kind: Kind): Promise<string> {
  const pic = await createImageBitmap(file), [w, h] = SIZE[kind], c = document.createElement('canvas'); c.width = w; c.height = h
  const k = Math.max(w / pic.width, h / pic.height), g = c.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'
  g.drawImage(pic, (w - pic.width * k) / 2, (h - pic.height * k) / 2, pic.width * k, pic.height * k)
  return c.toDataURL('image/jpeg', 0.86)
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

/** Name, colour, portrait and mat. Kept in this browser and reused at the next table. */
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
    const set = (v: string | null) => { try { if (v) localStorage.setItem(kind, v); else localStorage.removeItem(kind); unsent.add(kind); note.textContent = '' } catch { note.textContent = 'This browser has no room to keep that picture' } show() }
    input.onchange = async () => { const f = input.files?.[0]; input.value = ''; if (f) try { set(await shrink(f, kind)) } catch { note.textContent = 'That file is not a picture this browser can open' } }
    clear.onclick = () => set(null); show()
    return el('div', { className: 'pick' }, img, el('div', {}, el('b', { textContent: title }), el('div', { className: 'row' }, el('button', { type: 'button', textContent: 'Choose a picture', onclick: () => input.click() }), clear, input)))
  }
  const form = el('form', { className: 'profile' }, el('label', {}, 'Name', name), el('div', { className: 'row' }, ...swatches), picture('portrait', 'Portrait', '/demo/portrait.png'), picture('mat', 'Playmat', null), ...extra, note, el('button', { className: 'main', textContent: label }))
  mark()
  form.onsubmit = e => {
    e.preventDefault(); const p = { name: name.value.trim(), color }; if (!p.name) return
    localStorage.setItem('profile', JSON.stringify(p)); done(p, [...unsent])
  }
  return form
}
