import type { Link } from '../../shared/messages.ts'
import type { CardFront } from '../../shared/types.ts'
import { el, linkPreview } from './ui.ts'

interface Suggestion { text: string; front: CardFront }
/** An @ or # at the beginning of a word, and what stands between it and the cursor. Names of cards have spaces in them, mechanics do not. */
const WRITING = /(?<![\p{L}\p{N}_@#&/])(?:@([^@#\s][^@#]*)|#([\p{L}\p{N}]+))$/u

/** What is read aloud: "First strike" for #FirstStrike, and no signs. */
export function spoken(text: string, links: Link[] = []): string {
  return [...links].reverse().reduce((t, l) => (/[@#]/.test(t[l.at]) ? t.slice(0, l.at) + l.front.name + t.slice(l.at + l.n) : t), text)
}

/** Offers cards behind an @ and mechanics behind a # while somebody writes. Returns what to do with a key; true means that it was meant for the list. */
export function suggestions(field: HTMLInputElement, plugin: string): (e: KeyboardEvent) => boolean {
  const list = document.getElementById('suggest')!
  let all: Suggestion[] = [], at = 0, on = 0, wrote = '', timer = 0, round = 0
  /** Where the sign of a name stands that is finished, so that writing on does not ask for it again. */
  let chosen: { at: number; text: string } | null = null
  const writing = () => {
    const end = field.selectionStart ?? 0; if (end !== field.selectionEnd) return null
    const m = WRITING.exec(field.value.slice(0, end)); if (!m || chosen?.at === m.index && field.value.startsWith(chosen.text, m.index)) return null
    return { at: m.index, sign: m[0][0], q: m[1] ?? m[2] }
  }
  const close = () => { clearTimeout(timer); round++; all = []; wrote = ''; list.hidden = true; field.setAttribute('aria-expanded', 'false'); field.removeAttribute('aria-activedescendant'); linkPreview(null) }
  const mark = (n: number) => {
    on = n; [...list.children].forEach((c, i) => c.setAttribute('aria-selected', String(i === on))); field.setAttribute('aria-activedescendant', `suggest${on}`)
    const o = list.children[on]; o.scrollIntoView({ block: 'nearest' }); linkPreview(all[on].front, o)
  }
  const pick = (n: number) => {
    const s = all[n], start = at, end = field.selectionStart ?? field.value.length, text = field.value[start] + s.text, more = /^\s/.test(field.value.slice(end)) ? '' : ' '
    field.setRangeText(text + more, start, end, 'end'); chosen = { at: start, text }; close()
  }
  const ask = async () => {
    const w = writing(); if (!w) return close()
    const mine = ++round, r = await fetch(`/api/mentions?${new URLSearchParams({ plugin, sign: w.sign, q: w.q })}`).catch(() => null), got = r?.ok ? await r.json() as Suggestion[] : []
    if (mine !== round || document.activeElement !== field) return
    if (!got.length) return close()
    all = got; at = w.at; wrote = field.value
    list.replaceChildren(...all.map((s, i) => el('div', { id: `suggest${i}`, role: 'option', textContent: w.sign + s.text, onmousedown: (e: Event) => { e.preventDefault(); pick(i) }, onmouseenter: () => { if (i !== on) mark(i) } })))
    // Under the field, wherever that is just now.
    list.style.top = `${field.offsetTop + field.offsetHeight + 4}px`; list.hidden = false; field.setAttribute('aria-expanded', 'true'); mark(0)
  }
  field.addEventListener('input', () => { if (chosen && !field.value.startsWith(chosen.text, chosen.at)) chosen = null; clearTimeout(timer); if (writing()) timer = window.setTimeout(ask, 120); else close() })
  field.addEventListener('blur', close)
  // Moving away from the name ends it.
  field.addEventListener('keyup', e => { if (!list.hidden && /^(Arrow(Left|Right)|Home|End)$/.test(e.key) && writing()?.at !== at) close() })
  return e => {
    if (list.hidden || e.isComposing) return false
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') mark((on + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length)
    else if (e.key === 'Escape') close()
    // Enter sends the message when there is nothing left to complete, or the list is older than what is written.
    else if (e.key === 'Tab' || e.key === 'Enter' && field.value === wrote && writing()?.q.trim().toLowerCase() !== all[on].text.toLowerCase()) pick(on)
    else return false
    e.preventDefault(); return true
  }
}
