import { Music, type Style } from './music.ts'
import { prepareReview, scenarios, type ReviewVersion } from './musicReviewScenarios.ts'
import { options } from './options.ts'

if (import.meta.env.DEV) {
  const review = document.querySelector<HTMLFormElement>('#review')!
  const select = document.querySelector<HTMLSelectElement>('#scenario')!
  const baseline = document.querySelector<HTMLButtonElement>('#baseline')!
  const adaptive = document.querySelector<HTMLButtonElement>('#adaptive')!
  const stop = document.querySelector<HTMLButtonElement>('#stop')!
  const volume = document.querySelector<HTMLInputElement>('#volume')!
  const status = document.querySelector<HTMLParagraphElement>('#status')!
  const detail = document.querySelector<HTMLParagraphElement>('#detail')!
  let player: Music | undefined

  for (const [style, name] of [['mana', 'Magic'], ['pokemon', 'Pokémon']] as const) {
    const group = document.createElement('optgroup')
    group.label = name
    for (const scenario of scenarios.filter(item => item.style === style)) {
      group.append(new Option(`${scenario.label} · Beat ${scenario.beat} · ${scenario.mode}`, scenario.id))
    }
    select.append(group)
  }
  const chosen = () => scenarios.find(scenario => scenario.id === select.value)!

  function stopPlayback() {
    player?.close()
    player = undefined
    stop.disabled = true
    baseline.setAttribute('aria-pressed', 'false')
    adaptive.setAttribute('aria-pressed', 'false')
  }

  function describeScenario() {
    const scenario = chosen()
    const { route } = prepareReview(scenario, 'adaptive')
    detail.textContent = `Adaptive route: ${route}. The change is scheduled at elapsed beat ${scenario.beat} of the loop.`
  }

  function play(version: ReviewVersion) {
    stopPlayback()
    const { style, from, to, position, event } = prepareReview(chosen(), version)
    const label = version === 'baseline' ? 'Baseline' : 'Adaptive'
    const playing = () => { status.textContent = `Playing ${label.toLowerCase()}.` }
    // Load both sets of instruments before starting the clock, so a late
    // destination sample cannot move the handoff to another beat.
    const ready = style.ready
    let loaded = false
    const warm: Style = ready ? {
      ...style,
      ready(context) {
        if (loaded) return true
        const fromReady = ready(context, from)
        const toReady = ready(context, to)
        if (fromReady && toReady) {
          loaded = true
          playing()
        }
        return loaded
      },
    } : style
    if (ready) status.textContent = 'Preparing instruments…'
    else playing()
    player = new Music(warm)
    player.restore(position, [event])
    stop.disabled = false
    const activeButton = version === 'baseline' ? baseline : adaptive
    activeButton.setAttribute('aria-pressed', 'true')
  }

  options.music = volume.valueAsNumber
  volume.oninput = () => { options.music = volume.valueAsNumber; player?.volume() }
  baseline.onclick = () => play('baseline')
  adaptive.onclick = () => play('adaptive')
  stop.onclick = () => { stopPlayback(); status.textContent = 'Stopped.' }
  select.onchange = () => { stopPlayback(); describeScenario(); status.textContent = 'Ready to play.' }
  review.onsubmit = event => event.preventDefault()
  addEventListener('pagehide', stopPlayback)
  describeScenario()
  review.hidden = false
}
