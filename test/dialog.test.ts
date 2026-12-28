import assert from 'node:assert/strict'
import test from 'node:test'

// As much of a page as the windows need. Any other element of it only has to be there.
const any: unknown = new Proxy(() => {}, { get: () => any, apply: () => any, set: () => true })
class Box extends EventTarget {
  open = false
  append() {}
  remove() {}
  showModal() { this.open = true }
  close() { this.open = false; this.dispatchEvent(new Event('close')) }
  getBoundingClientRect() { return { left: 100, top: 100, right: 300, bottom: 200 } }
}
Object.assign(globalThis, { document: { createElement: () => new Box(), getElementById: () => any, body: any }, addEventListener: () => {}, ResizeObserver: class { observe() {} } })
const { dialog } = await import('../client/src/ui.ts')

const OUTSIDE = [50, 150], PADDING = [105, 195]
const send = (d: EventTarget, type: string, [clientX, clientY]: number[]) => d.dispatchEvent(Object.assign(new Event(type), { clientX, clientY }))
/** Whether a window is still open after a press here that ends there. Only the left button makes a click of it. */
const stays = (from: number[], to: number[], button = 0) => { const d = dialog('Test'); send(d, 'pointerdown', from); send(d, 'pointerup', to); if (!button) send(d, 'click', to); return d.open }

test('a window closes with a click on the space around it, and only there', () => {
  assert.equal(stays(OUTSIDE, OUTSIDE), false)
  assert.equal(stays(PADDING, PADDING), true, 'its padding belongs to it')
  assert.equal(stays(PADDING, OUTSIDE), true, 'selecting text ended outside'); assert.equal(stays(OUTSIDE, PADDING), true)
  assert.equal(stays(OUTSIDE, OUTSIDE, 2), true, 'another button')
})
