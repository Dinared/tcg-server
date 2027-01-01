import { deviceReport, roles } from './musicDeviceReport.ts'

if (import.meta.env.DEV) {
  const form = document.querySelector<HTMLFormElement>('#devices')!
  const output = document.querySelector<HTMLPreElement>('#report')!
  const save = document.querySelector<HTMLButtonElement>('#save')!
  const compare = document.querySelector<HTMLButtonElement>('#compare')!
  const notes = document.querySelector<HTMLTextAreaElement>('#notes')!
  const listeners = roles.map(role => {
    const group = document.createElement('fieldset')
    const label = document.createElement('legend')
    label.textContent = role
    const file = document.createElement('input')
    file.type = 'file'
    file.accept = '.json,application/json'
    file.required = true
    file.setAttribute('aria-label', role + ' trace')
    const device = document.createElement('input')
    device.placeholder = 'Browser and audio output'
    device.setAttribute('aria-label', role + ' browser and audio output')
    group.append(label, file, device)
    form.insertBefore(group, notes.parentElement)
    return { file, device }
  })
  form.hidden = false
  let revision = 0
  form.oninput = () => {
    revision++
    save.disabled = true
    output.textContent = ''
  }
  form.onsubmit = async event => {
    event.preventDefault()
    const current = ++revision
    save.disabled = compare.disabled = true
    try {
      const traces = await Promise.all(listeners.map(async ({ file }, i) => {
        const trace = file.files![0]
        if (trace.size > 4 * 1024 * 1024) throw new Error(roles[i] + ' trace exceeds 4 MiB. Choose a single exported trace.')
        try { return JSON.parse(await trace.text()) as unknown }
        catch { throw new Error('Could not read the ' + roles[i] + ' trace as JSON.') }
      }))
      if (revision !== current) return
      output.textContent = deviceReport(traces, listeners.map(({ device }) => device.value), notes.value)
      save.disabled = false
    } catch (error) {
      if (revision === current) output.textContent = error instanceof Error ? error.message : 'Could not compare these traces.'
    } finally {
      compare.disabled = false
    }
  }
  save.onclick = () => {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([output.textContent ?? ''], { type: 'text/plain;charset=utf-8' }))
    link.download = 'music-device-review.txt'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
}
