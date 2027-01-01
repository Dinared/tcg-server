import { Music, type Style } from './music.ts'
import { prepareReview, scenarios, type ReviewVersion } from './musicReviewScenarios.ts'
import { passages, prepareCycles, preparePassage } from './musicPassages.ts'
import { options } from './options.ts'

if (import.meta.env.DEV) {
  const review = document.querySelector<HTMLFormElement>('#review')!
  const select = document.querySelector<HTMLSelectElement>('#scenario')!
  const type = document.querySelector<HTMLSelectElement>('#reviewType')!
  const mode = document.querySelector<HTMLSelectElement>('#mode')!
  const short = document.querySelector<HTMLInputElement>('#short')!
  const modeField = document.querySelector<HTMLLabelElement>('#modeField')!
  const shortField = document.querySelector<HTMLLabelElement>('#shortField')!
  const baseline = document.querySelector<HTMLButtonElement>('#baseline')!
  const adaptive = document.querySelector<HTMLButtonElement>('#adaptive')!
  const stop = document.querySelector<HTMLButtonElement>('#stop')!
  const volume = document.querySelector<HTMLInputElement>('#volume')!
  const status = document.querySelector<HTMLParagraphElement>('#status')!
  const detail = document.querySelector<HTMLParagraphElement>('#detail')!
  let player: Music | undefined

  function populate() {
    select.replaceChildren()
    if (type.value === 'handoff') {
      for (const [style, name] of [['mana', 'Magic'], ['pokemon', 'Pokémon']] as const) {
        const group = document.createElement('optgroup')
        group.label = name
        for (const scenario of scenarios.filter(item => item.style === style)) {
          const context = scenario.passage?.label ?? `Beat ${scenario.beat}`
          group.append(new Option(`${scenario.label} · ${context} · ${scenario.mode}`, scenario.id))
        }
        select.append(group)
      }
    } else {
      for (const item of passages.filter(item => item.theme === type.value && item.mode === mode.value)) {
        select.append(new Option(item.label, item.arrangement))
      }
      select.append(new Option('Second cycle · opening and bridge', 'second'), new Option('Third cycle · opening and bridge', 'third'))
      select.append(new Option('Three cycles · mid-phrase combat', 'cycles'))
    }
    describeScenario()
  }

  const chosen = () => scenarios.find(item => item.id === select.value)!
  const skipCycles = () => select.value === 'second' ? 1 : select.value === 'third' ? 2 : 0
  const passage = () => passages.find(item =>
    item.theme === type.value && item.mode === mode.value && (skipCycles() || select.value === 'cycles' || item.arrangement === select.value))!

  function stopPlayback() {
    player?.close()
    player = undefined
    stop.disabled = true
    baseline.setAttribute('aria-pressed', 'false')
    adaptive.setAttribute('aria-pressed', 'false')
  }

  function describeScenario() {
    stopPlayback()
    status.textContent = 'Ready to play.'
    const ending = select.value.startsWith('ending-')
    shortField.hidden = !ending
    modeField.hidden = type.value === 'handoff' || select.value === 'cycles'
    if (type.value === 'handoff') {
      const scenario = chosen()
      const { route } = prepareReview(scenario, 'adaptive')
      const when = scenario.passage ? `After one bar, at beat ${scenario.beat} of the loop,` : `At beat ${scenario.beat}`
      detail.textContent = `${when} the adaptive player uses “${route}”. Listen for abrupt cuts, lingering notes or a lost pulse.`
    } else if (select.value === 'cycles') {
      detail.textContent = 'Combat begins at beat 16. Listen through at least three cycles, then press Stop. Note when repetition becomes noticeable and whether the bass or register obscures the melody.'
    } else if (skipCycles()) {
      detail.textContent = 'After one bar, the opening returns. Compare the bass, drums and chords under the same melody. The bridge follows 32 beats later.'
    } else if (ending) {
      detail.textContent = short.checked
        ? 'The ending changes in the last two bars. Listen for how it leads back to the opening.'
        : 'After one bar, the full eight-bar ending begins. Listen for how it leads back to the opening.'
    } else {
      detail.textContent = 'After one bar, the opening melody returns for eight bars. Listen for which parts drop out and whether the melody stays clear.'
    }
  }

  function excerpt(version: ReviewVersion) {
    if (type.value === 'handoff') {
      const { style, from, to, position, event } = prepareReview(chosen(), version)
      return { style, tracks: [from, to], position, events: [event] }
    }
    if (select.value === 'cycles' || skipCycles()) {
      const { style, track, position, events } = prepareCycles(passage(), version, skipCycles())
      return { style, tracks: [track], position, events }
    }
    const { style, track, position } = preparePassage(passage(), version, !shortField.hidden && short.checked)
    return { style, tracks: [track], position, events: [] }
  }

  function play(version: ReviewVersion) {
    stopPlayback()
    const { style, tracks, position, events } = excerpt(version)
    const label = version === 'baseline' ? 'Baseline' : 'Adaptive'
    const playing = () => { status.textContent = `Playing ${label.toLowerCase()}.` }
    // Load every track before playback so a late sample cannot shift the comparison.
    const ready = style.ready
    let loaded = false
    const warm: Style = ready ? {
      ...style,
      ready(context) {
        if (loaded) return true
        // Start all sample loads together, even when the first track is pending.
        if (tracks.map(track => ready(context, track)).every(Boolean)) {
          loaded = true
          playing()
        }
        return loaded
      },
    } : style
    if (ready) status.textContent = 'Preparing instruments…'
    else playing()
    player = new Music(warm)
    player.restore(position, events)
    stop.disabled = false
    const activeButton = version === 'baseline' ? baseline : adaptive
    activeButton.setAttribute('aria-pressed', 'true')
  }

  options.music = volume.valueAsNumber
  volume.oninput = () => { options.music = volume.valueAsNumber; player?.volume() }
  baseline.onclick = () => play('baseline')
  adaptive.onclick = () => play('adaptive')
  stop.onclick = () => { stopPlayback(); status.textContent = 'Stopped.' }
  type.onchange = populate
  select.onchange = mode.onchange = short.onchange = describeScenario
  review.onsubmit = event => event.preventDefault()
  addEventListener('pagehide', stopPlayback)
  populate()
  review.hidden = false
}
