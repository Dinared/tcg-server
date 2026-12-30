import assert from 'node:assert/strict'
import test from 'node:test'
import type { CardFront } from '../shared/types.ts'

// Just the parts of the page that the preview touches. Each one counts what it is told, so that work can be seen.
let writes = 0
const fake = (over: Record<string, unknown> = {}): any => ({ hidden: true, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, textContent: '', offsetWidth: 330, offsetHeight: 80, scrollHeight: 0, clientHeight: 1, replaceChildren() {}, getBoundingClientRect: () => ({ left: 700, top: 100, right: 1000, bottom: 600 }), ...over,
  style: { fontSize: "", setProperty() { writes++ }, removeProperty() {} } })
const parts: Record<string, any> = { preview: fake({ querySelector: (s: string) => parts[s] }), img: fake(), b: fake(), p: fake(), '.explained': fake(), div: fake(), chat: fake() }
Object.assign(globalThis, { document: { createElement: () => fake(), getElementById: (id: string) => (id === 'preview' ? parts.preview : id === 'chat' ? parts.chat : fake()), body: fake() }, addEventListener: () => {}, ResizeObserver: class { observe() {} }, innerWidth: 1600, innerHeight: 900 })
const { pinPreview, showPreview } = await import('../client/src/ui.ts')

const front = (name: string) => ({ name, text: '' }) as CardFront
const disc = { left: 400, top: 200, right: 880, bottom: 680 }
const shown = () => !parts.preview.hidden

test('a pinned card stays up while other callers point elsewhere', () => {
  const a = front('Alpha'), b = front('Beta')
  pinPreview(a, disc)
  assert.equal(shown(), true); assert.equal(parts.b.textContent, 'Alpha')
  showPreview(null); showPreview(b, '', disc)
  assert.equal(shown(), true); assert.equal(parts.b.textContent, 'Alpha', 'another card changes nothing')
  pinPreview(null)
  assert.equal(shown(), false, 'unpinning hides it')
  showPreview(b); assert.equal(parts.b.textContent, 'Beta', 'hover works again once unpinned')
  showPreview(null); assert.equal(shown(), false)
})

test('repeating the same pin does no work, and a moved disc moves the picture', () => {
  const a = front('Gamma')
  pinPreview(a, { ...disc }); const before = writes
  pinPreview(a, { ...disc }); pinPreview(a, { ...disc })
  assert.equal(writes, before, 'same front and same place: nothing is measured or set')
  pinPreview(a, { ...disc, left: 500, right: 980 }); assert.ok(writes > before, 'a new place is placed again')
  pinPreview(null)
})

test('a pinned card that changes keeps its picture', () => {
  const a = { ...front('Delta'), url: '/delta.webp' }
  pinPreview(a, disc); parts.img.hidden = false // Its picture has arrived.
  pinPreview({ ...a, text: 'Changed' }, disc)
  assert.equal(parts.img.hidden, false, 'the same picture is not taken away')
  pinPreview({ ...a, url: '/other.webp' }, disc); assert.equal(parts.img.hidden, true, 'another picture has to load first')
  pinPreview(null)
})
