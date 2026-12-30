import type { Box } from '../../shared/layout.ts'
import type { ActionCue, ActionKind } from '../../shared/messages.ts'
import { energyText } from './energy.ts'

/** What each action is called in the panel. */
export const KIND_WORDS: Record<ActionKind, string> = { play: 'Played', attack: 'Attack', ability: 'Ability', tap: 'Tapped', untap: 'Untapped', turn: 'Turned', flip: 'Turned face up', move: 'Moved', switch: 'Switched', attach: 'Attached', detach: 'Taken off', control: 'New controller', leave: 'Leaves play' }

/** The part of a narrow window, from below, that the Action Cam leaves to the panel. See `NARROW` in `actionCam.ts`. */
const BAND = 0.275
/** Where the panel goes, in pixels: left of the card, centred on it and inside the window. `top` is its upper edge; `height` is what it takes now. `compact` puts it along the bottom, across the window, for a shot that fills the upper part of a narrow one. */
export function panelPlace(o: { window: { width: number; height: number }; card: Box | null; height?: number; gap?: number; margin?: number; compact?: boolean }) {
  const { window: w, card, height = 0, gap = 24, margin = 16, compact = false } = o
  const maxHeight = Math.max(0, w.height - 2 * margin), high = Math.min(maxHeight, height || maxHeight), small = w.width < 720
  if (compact) {
    // It stays below what the camera frames. Longer text is scrolled, with the title at its top.
    const band = Math.max(0, w.height * BAND - margin - 8)
    return { left: margin, top: w.height - margin - Math.min(band, high), width: Math.max(120, Math.min(620, w.width - 2 * margin)), maxHeight: band, small: true }
  }
  const right = card ? card.left - gap : w.width * 0.3, width = Math.max(120, Math.min(620, right - margin)), middle = card ? (card.top + card.bottom) / 2 : w.height / 2
  return { left: Math.max(margin, right - width), top: Math.max(margin, Math.min(w.height - margin - high, middle - high / 2)), width, maxHeight, small }
}

/** The words of a cue, as the panel shows them. `paragraphs` are the printed lines; the cost and damage are only for attacks. */
export function cueLines(cue: ActionCue) {
  const title = cue.title ?? cue.name, named = cue.name !== title, source = cue.source ? ` because of ${cue.source.name}` : ''
  const paragraphs = cue.text.split(/\n| \| /).map(s => s.trim()).filter(Boolean), attack = cue.kind === 'attack'
  return {
    head: `${KIND_WORDS[cue.kind]}${named ? ` · ${cue.name}` : ''}${source}`, title,
    cost: attack ? cue.cost ?? '' : '', damage: attack ? cue.damage ?? '' : '',
    label: !cue.title && cue.kind !== 'play' && paragraphs.length ? 'On the card' : '', paragraphs,
  }
}

const node = (tag: string, cls: string, ...kids: (string | Node)[]) => { const n = document.createElement(tag); n.className = cls; n.append(...kids); return n }

/** The Action Cam's panel: what the card did, in words, and what is printed on it. Card text is only ever shown as text. */
export class ActionPanel {
  private box: HTMLElement; private energy: () => boolean; private cue: ActionCue | null = null
  constructor(box: HTMLElement, energy: () => boolean) { this.box = box; this.energy = energy }
  /** Shows the cue beside the card, or hides the panel with a null cue. `compact` keeps it along the bottom. */
  show(cue: ActionCue | null, card: Box | null, compact = false) {
    this.box.hidden = !cue
    if (!cue) { this.cue = null; return }
    if (cue !== this.cue) { this.cue = cue; this.fill(cue) }
    const at = panelPlace({ window: { width: innerWidth, height: innerHeight }, card, height: this.box.offsetHeight, compact })
    Object.assign(this.box.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, maxHeight: `${at.maxHeight}px` })
    this.box.classList.toggle('small', at.small)
    // Only text that has to be scrolled takes the mouse. Otherwise the wheel and clicks go through to the table, which ends the shot.
    this.box.classList.toggle('long', this.box.scrollHeight > this.box.clientHeight)
  }
  private fill(cue: ActionCue) {
    const lines = cueLines(cue), on = this.energy()
    this.box.replaceChildren(
      node('div', 'head', lines.head),
      node('h2', '', lines.title, ...(lines.cost || lines.damage ? [node('span', 'stats', ...(lines.cost ? energyText(lines.cost, on) : []), lines.cost && lines.damage ? ' ' : '', lines.damage)] : [])),
      ...(lines.label ? [node('div', 'label', lines.label)] : []),
      ...lines.paragraphs.map(p => node('p', '', ...energyText(p, on))),
    )
  }
}
