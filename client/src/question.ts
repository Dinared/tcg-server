import { energyText } from './energy.ts'
import type { Asked, ToServer } from '../../shared/messages.ts'
import { fetchPicture } from './pictures.ts'
import { el, showPreview } from './ui.ts'

/** What stays chosen when the same question comes again, because something else happened at the table. */
let picked: { step: number; ids: Set<string> } = { step: -1, ids: new Set() }
/** The question of a card or of the setup, with its cards to choose from. */
export function questionBox(a: Asked, watching: boolean, energyIcons: boolean, send: (m: ToServer) => void): HTMLElement[] {
  const q = a.question, out: HTMLElement[] = []; showPreview(null)
  if (q) {
    out.push(el('p', {}, el('b', { textContent: q.title })), el('p', {}, ...energyText(q.text, energyIcons))); if (q.hint) out.push(el('p', {}, el('b', { textContent: q.hint })))
    if (q.cards) {
      const { least = 0, most = 0 } = q, open = new Set(q.cards.filter(c => c.ok).map(c => c.id)); picked = { step: q.step, ids: new Set(picked.step === q.step ? [...picked.ids].filter(id => open.has(id)) : []) }
      const { ids } = picked, done = el('button', { className: 'main' })
      const order = q.ordered && most > 1 ? el('p', { ariaLive: 'polite' }) : null
      const draw = () => {
        done.textContent = ids.size ? `Choose ${ids.size}` : 'Choose none'
        done.disabled = ids.size < least
        for (const b of buttons) b.ariaPressed = String(ids.has(b.dataset.id!))
        if (order) order.textContent = [...ids].map((id, i) => `${i + 1}. ${q.cards!.find(c => c.id === id)!.front.name}`).join(' · ')
      }
      const buttons = q.cards.map(c => {
        const b = el('button', { disabled: !c.ok, title: c.ok ? '' : 'Cannot be chosen', onclick: () => { if (!ids.delete(c.id)) { if (ids.size >= most) { if (most !== 1) return; ids.clear() } ids.add(c.id) } draw() }, onmouseenter: () => showPreview(c.front, '', b.getBoundingClientRect()), onmouseleave: () => showPreview(null) }, el('span', { textContent: c.front.name })), on = c.on ? [el('span', { textContent: `on ${c.on}` })] : []; b.append(...on); b.dataset.id = c.id
        if (c.front.url) void fetchPicture(c.front.url, () => b.isConnected).then(r => { if (r.ok) b.replaceChildren(el('img', { src: c.front.url, alt: c.front.name }), ...on) }, () => {}); return b
      })
      done.onclick = () => send({ do: 'answer', step: q.step, port: q.choices[0].port, ids: [...ids] }); draw(); out.push(el('div', { className: 'pick' }, ...buttons), ...(order ? [order] : []), el('div', { className: 'row' }, done))
    } else out.push(el('div', { className: 'row' }, ...q.choices.map((c, i) => el('button', { className: i ? '' : 'main', onclick: () => send({ do: 'answer', step: q.step, port: c.port, value: c.value }) }, ...energyText(c.label, energyIcons)))))
  }
  // While the game is set up, this button is in the corner instead.
  if (!watching && a.card) out.push(el('div', { className: 'row' }, el('button', { className: 'more', textContent: 'Do the rest by hand', title: 'Ends the questions for everybody. All cards stay where they are', onclick: () => send({ do: 'byhand' }) })))
  if (a.waiting.length) out.push(el('p', { textContent: `Waiting for ${a.waiting.join(', ')}${a.card ? `, because of ${a.card}` : ''}` }))
  document.getElementById('asked')!.classList.toggle('wide', !!q?.cards); return out
}
