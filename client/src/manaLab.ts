import { CHOICES, dress, LAYERS, NOW, type Layer, type Sounds } from './azulaSounds.ts'
import { THEMES, MANA, sharesOf, themeFor } from './manaThemes.ts'
import { Music, type Style } from './music.ts'
import { options } from './options.ts'
import type { MusicPosition } from '../../shared/music.ts'
import type { MusicCue } from '../../shared/musicMemory.ts'

/** A page to listen to the music of Magic before the game uses it: /mana-music.html while `npx vite` runs. */
const LOOK: Record<string, [letter: string, color: string]> = { white: ['W', '#f3ecc8'], blue: ['U', '#6fb4e4'], black: ['B', '#a797b3'], red: ['R', '#ee7f5f'], green: ['G', '#6dbb80'], colorless: ['C', '#c3c5c5'], sephiroth: ['S', '#a8e7cf'], azula: ['A', '#77d9ff'], ozai: ['O', '#ffbb42'], 'fire-nation': ['F', '#e85438'] }
const PARTS = ['First part', 'Second part', 'First part again', 'Third part']
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const adaptive = import.meta.env.DEV && new URLSearchParams(location.search).get('adaptive') === '1'
const SAVE_KEY = 'mana-music.adaptive.v1'
type CommanderPlace = 'field' | 'command-zone' | null
let seed = 'mana-lab', sequence = 0, lastLead: string | null = null, commander: CommanderPlace = null, finished = false
let mine: string[] = [], foes: string[] = [], fighting = false, heat = 0.3
let sounds: Sounds = { snake: 'erhu', call: 'both', runs: 'zither', layers: Object.keys(LAYERS) as Layer[] }
interface LabSave {
  seed: string
  sequence: number
  lastLead: string | null
  commander: CommanderPlace
  finished: boolean
  mine: string[]
  foes: string[]
  fighting: boolean
  heat: number
  sounds: Sounds
  volume: number
  music: MusicPosition
}
/** The instruments to try are written behind the theme, so that a change of them is another theme with the same melody. */
const WITH = '~'
const lab: Style = {
  ...MANA, tuneOf: id => MANA.tuneOf(id.split(WITH)[0]),
  find(id) { const [theme, chosen] = id.split(WITH), t = MANA.find(theme); return t && chosen ? dress(t, JSON.parse(chosen) as Sounds) : t },
}
let music = new Music(lab, adaptive ? seed : undefined)
const named = (l: string[]) => l.map(c => THEMES[c].name)

function pips(id: string, get: () => string[], set: (l: string[]) => void) {
  for (const [c, [letter, color]] of Object.entries(LOOK)) {
    const b = document.createElement('button'), i = document.createElement('i'), s = document.createElement('span'); b.className = 'color'; b.dataset.color = c; b.style.setProperty('--c', color); i.textContent = letter; s.textContent = THEMES[c].name; b.append(i, s)
    b.onclick = () => { const l = get(); set(l.includes(c) ? l.filter(x => x !== c) : [...l, c]); show() }; $(id).append(b)
  }
}
const mark = (id: string, l: string[]) => { for (const b of $(id).children as HTMLCollectionOf<HTMLElement>) b.setAttribute('aria-pressed', String(l.includes(b.dataset.color!))) }
function show(kind: 'lead' | 'commander' = 'lead') {
  render()
  if (finished) return
  const azula = mine.includes('azula') || foes.includes('azula')
  const theme = mine.length ? themeFor(mine, foes) + (azula ? WITH + JSON.stringify(sounds) : '') : null
  music.follow({ theme, fighting, attacks: 0, heat, low: false })
  const tune = theme === null ? null : lab.tuneOf(theme)
  if (adaptive && (tune !== lastLead || kind === 'commander')) {
    cue(kind, theme, tune)
    lastLead = tune
    showScenario()
  }
}
function render() {
  mark('mine', mine); mark('foes', foes); $('idle').setAttribute('aria-pressed', String(!fighting)); $('combat').setAttribute('aria-pressed', String(fighting))
  const heard = fighting && foes.length && mine.length ? [mine[0], ...foes.filter(f => f !== mine[0])] : mine
  $('name').textContent = finished ? 'Match complete' : heard.length ? named(heard).join(' + ') : 'Nothing is playing'
  const shares = sharesOf(named(heard))
  if (heard.includes('sephiroth')) shares[heard.indexOf('sephiroth')].brings.push('chorus')
  if (heard.includes('azula')) shares[heard.indexOf('azula')].brings.push('coiling line')
  $('shares').replaceChildren(...(heard.length === 1 ? [THEMES[heard[0]].mood] : []).map(m => { const d = document.createElement('dd'); d.style.gridColumn = '1 / -1'; d.textContent = m; return d }), ...(heard.length > 1 ? shares : []).flatMap(({ name, brings }) => { const t = document.createElement('dt'), d = document.createElement('dd'); t.textContent = name; d.textContent = brings.join(', ') || 'only the speed'; return [t, d] }))
  const lead = mine[0] === 'azula'
  $('sounds').hidden = !heard.includes('azula')
  $('layers').hidden = $('before').hidden = $('backing').hidden = !lead
  for (const s of $('choices').querySelectorAll('select')) {
    s.parentElement!.hidden = !lead && s.name !== 'snake'
    s.value = sounds[s.name as keyof typeof CHOICES]
  }
  for (const b of $('layers').children as HTMLCollectionOf<HTMLElement>) b.setAttribute('aria-pressed', String(sounds.layers.includes(b.dataset.layer as Layer)))
  if (adaptive) showScenario()
}
function cue(kind: MusicCue['kind'], theme: string | null, tune: string | null) {
  music.cue({ game: 'mana-lab', seq: ++sequence, seat: 0, kind, theme, tune })
}
function showScenario() {
  const move = $<HTMLButtonElement>('move-commander')
  move.disabled = !commander || finished
  move.textContent = commander === 'command-zone' ? 'Return blue commander' : 'Send to command zone'
  $<HTMLButtonElement>('win-match').disabled = !sequence || finished
  $<HTMLInputElement>('heat').value = String(heat)
  $<HTMLInputElement>('volume').value = String(options.music)
  for (const control of document.querySelectorAll<HTMLButtonElement | HTMLSelectElement | HTMLInputElement>('#mine button, #foes button, #idle, #combat, #stop, #choices select, #layers button, #before, #heat, #bars button')) control.disabled = finished
}
function resetMatch(scenario: boolean) {
  const input = $<HTMLInputElement>('seed')
  seed = input.value.trim() || 'mana-lab'
  input.value = seed
  music.close()
  music = new Music(lab, seed)
  sequence = 0; lastLead = null; commander = scenario ? 'field' : null; finished = false
  mine = scenario ? ['blue'] : []; foes = []; fighting = false
  show()
  $('adaptive-status').textContent = scenario ? 'The blue commander has entered.' : 'Match reset.'
}
function saveMatch() {
  try {
    const save: LabSave = { seed, sequence, lastLead, commander, finished, mine, foes, fighting, heat, sounds, volume: options.music, music: music.save() }
    localStorage.setItem(SAVE_KEY, JSON.stringify(save))
    $('adaptive-status').textContent = `Saved match with seed ${seed}.`
  } catch {
    $('adaptive-status').textContent = 'Could not save the match in this browser.'
  }
}
function restoreMatch() {
  let restored: Music | undefined
  try {
    const data = localStorage.getItem(SAVE_KEY)
    if (!data) { $('adaptive-status').textContent = 'No saved match in this browser.'; return }
    const saved: LabSave = JSON.parse(data)
    if (typeof saved.seed !== 'string' || !Number.isSafeInteger(saved.sequence) || !Array.isArray(saved.sounds?.layers)
      || ![saved.mine, saved.foes].every(themes => Array.isArray(themes) && themes.every(theme => Object.hasOwn(THEMES, theme)))) throw new Error('Invalid lab save')
    restored = new Music(lab, saved.seed)
    restored.restore(saved.music)
    music.close()
    music = restored
    seed = saved.seed; sequence = saved.sequence; lastLead = saved.lastLead; commander = saved.commander; finished = saved.finished
    mine = saved.mine; foes = saved.foes; fighting = saved.fighting; heat = saved.heat; sounds = saved.sounds
    $<HTMLInputElement>('seed').value = seed
    options.music = saved.volume
    music.volume()
    render()
    $('adaptive-status').textContent = `Restored match with seed ${seed}.`
  } catch {
    restored?.close()
    $('adaptive-status').textContent = 'Could not restore the saved match.'
  }
}
pips('mine', () => mine, l => { mine = l }); pips('foes', () => foes, l => { foes = l })
for (const [k, { name, of }] of Object.entries(CHOICES)) {
  const l = document.createElement('label'), s = document.createElement('select'); s.name = k; for (const [v, text] of Object.entries(of)) s.add(new Option(text, v))
  s.onchange = () => { sounds = { ...sounds, [k]: s.value }; show() }; l.append(name, s); $('choices').append(l)
}
for (const [l, name] of Object.entries(LAYERS) as [Layer, string][]) {
  const b = document.createElement('button'); b.dataset.layer = l; b.textContent = name; $('layers').append(b)
  b.onclick = () => { sounds = { ...sounds, layers: sounds.layers.includes(l) ? sounds.layers.filter(x => x !== l) : [...sounds.layers, l] }; show() }
}
$('before').onclick = () => { sounds = NOW; show() }
$('idle').onclick = () => { fighting = false; show() }; $('combat').onclick = () => { fighting = true; show() }
$('stop').onclick = () => { mine = []; show() }
$<HTMLInputElement>('heat').oninput = e => { heat = Number((e.target as HTMLInputElement).value); show() }
options.music = 0.6; $<HTMLInputElement>('volume').value = String(options.music); $<HTMLInputElement>('volume').oninput = e => { options.music = Number((e.target as HTMLInputElement).value); music.volume() }
if (adaptive) {
  $('adaptive').hidden = false
  $('reset-match').onclick = () => resetMatch(false)
  $('start-commander').onclick = () => resetMatch(true)
  $('move-commander').onclick = () => {
    if (commander === 'field') {
      commander = 'command-zone'
      mine = ['red', ...mine.filter(theme => theme !== 'red' && theme !== 'blue')]
      show()
      $('adaptive-status').textContent = 'The blue commander is in the command zone. Red leads.'
    } else {
      commander = 'field'
      mine = ['blue', ...mine.slice(1).filter(theme => theme !== 'blue')]
      show('commander')
      $('adaptive-status').textContent = 'The blue commander has returned.'
    }
  }
  $('win-match').onclick = () => {
    cue('winner', null, null)
    finished = true
    render()
    $('adaptive-status').textContent = 'Winner confirmed. Reset the match to play again.'
  }
  $('save-match').onclick = saveMatch
  $('restore-match').onclick = restoreMatch
}
for (const [i, p] of PARTS.entries()) { const d = document.createElement('button'); d.setAttribute('aria-label', `Go to: ${p}`); d.append(document.createElement('b')); d.onclick = () => music.seek(i * 32); $('bars').append(d) }
function tick() {
  const parts = mine[0] === 'sephiroth' ? ['Low chant', 'First invocation', 'Harp and winds', 'Final invocation'] : mine[0] === 'azula' ? ['Pursuit', 'Horn call', 'Coiling line', 'Return'] : mine[0] === 'ozai' ? ['Procession', 'Fanfare', 'Oath', 'Coronation'] : mine[0] === 'fire-nation' ? ['March', 'Horn call', 'War drums', 'Return'] : PARTS
  const p = music.place; $('time').textContent = p ? `${parts[Math.floor(p.beat / 32)]}, bar ${Math.floor(p.beat / 4) % 8 + 1} of 8` : ''
  if (adaptive) {
    const arrangement = [p?.variation?.arrangement.replaceAll('-', ' '), p?.cue && `${p.cue} cue`, p?.route && `${p.route} handoff`].filter(Boolean).join(' · ')
    if ($('arrangement').textContent !== arrangement) $('arrangement').textContent = arrangement
  }
  for (const [i, d] of [...$('bars').children].entries()) (d.firstElementChild as HTMLElement).style.width = `${p ? Math.max(0, Math.min(1, p.beat / 32 - i)) * 100 : 0}%`
  requestAnimationFrame(tick)
}
show(); tick()
