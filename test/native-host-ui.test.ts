import assert from 'node:assert/strict'
import { test } from 'node:test'

class FakeElement {
  tagName: string
  className = ''
  textContent = ''
  type = ''
  placeholder = ''
  checked = false
  value = ''
  hidden = false
  disabled = false
  open = false
  children: FakeElement[] = []
  listeners = new Map<string, ((e: unknown) => void)[]>()
  onclick: (() => void) | null = null

  constructor(tag: string) {
    this.tagName = tag.toUpperCase()
  }

  append(...nodes: (FakeElement | string)[]) {
    for (const n of nodes) {
      if (typeof n !== 'string') this.children.push(n)
    }
  }

  addEventListener(type: string, fn: (e: unknown) => void) {
    const list = this.listeners.get(type) ?? []
    list.push(fn)
    this.listeners.set(type, list)
  }

  showModal() {
    this.open = true
  }

  close() {
    this.open = false
    for (const fn of this.listeners.get('close') ?? []) fn({})
  }

  remove() {}

  querySelector(sel: string): FakeElement | null {
    const cls = sel.includes('.') ? sel.split('.').at(-1)! : ''
    for (const c of this.children) {
      if (cls && c.className.split(/\s+/).includes(cls)) return c
      const nested = c.querySelector(sel)
      if (nested) return nested
    }
    return null
  }
}

const body = new FakeElement('body')
Object.assign(globalThis, {
  document: {
    body,
    activeElement: null,
    documentElement: { classList: { add() {} } },
    createElement: (tag: string) => new FakeElement(tag),
  },
  location: { origin: 'http://127.0.0.1:3000', search: '' },
})
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  configurable: true,
  writable: true,
})

const { initNativeHostEvents, onNativeHostEvent, openNativeHostDialog } = await import('../client/src/nativeHostUi.ts')

test('initNativeHostEvents dispatches spriteReady, hostState, diagnostics, and quitConfirm cleanly', () => {
  const sent: Record<string, unknown>[] = []
  const host = {
    send: (json: string) => { sent.push(JSON.parse(json) as Record<string, unknown>) },
  }
  const received: unknown[] = []
  const off = onNativeHostEvent(ev => received.push(ev))

  initNativeHostEvents(host)
  assert.equal(sent.at(-1)?.op, 'hostGetState')

  const dispatch = (globalThis as { __nativeHostDispatch?: (ev: unknown) => void }).__nativeHostDispatch!
  dispatch({ type: 'spriteReady', urls: ['/sp/a.png', '/sp/b.png'] })
  assert.deepEqual(received.at(-1), { type: 'spriteReady', urls: ['/sp/a.png', '/sp/b.png'] })

  // quitConfirm -> Stay sends cancelQuit
  dispatch({ type: 'quitConfirm', players: 3, tables: 1 })
  const quitDlg = body.children.find(c => c.className === 'native-quit-dialog')!
  assert.ok(quitDlg && quitDlg.open)
  const stayBtn = quitDlg.children.find(c => c.className === 'row')!.children[0]
  stayBtn.onclick!()
  assert.equal(sent.at(-1)?.op, 'cancelQuit')
  assert.equal(quitDlg.open, false)

  // quitConfirm -> Quit anyway sends confirmQuit
  dispatch({ type: 'quitConfirm', players: 2, tables: 1 })
  const quitDlg2 = body.children.filter(c => c.className === 'native-quit-dialog').at(-1)!
  const quitBtn = quitDlg2.children.find(c => c.className === 'row')!.children[1]
  quitBtn.onclick!()
  assert.equal(sent.at(-1)?.op, 'confirmQuit')

  // Host dialog updates from hostState + diagnostics and emits control IPC ops.
  openNativeHostDialog(host)
  const hostDlg = body.children.find(c => c.className === 'native-host-dialog')!
  assert.ok(hostDlg && hostDlg.open)
  dispatch({
    type: 'hostState',
    running: true,
    lan: true,
    url: 'http://127.0.0.1:41234',
    publicUrl: 'https://table.example.com',
    dataDir: '/tmp/data',
    lanIps: ['192.168.1.10'],
    connectedPlayers: 2,
    activeTables: 1,
    logs: ['Table ready: http://127.0.0.1:41234'],
    error: null,
    retryUrl: null,
  })
  const statusEl = hostDlg.querySelector('.native-host-status')!
  assert.ok(statusEl.textContent.includes('192.168.1.10'))
  assert.ok(statusEl.textContent.includes('Connected players: 2'))

  dispatch({ type: 'diagnostics', report: { app: 'tabletop-desktop', ok: true } })
  const diagEl = hostDlg.querySelector('.native-host-diag')!
  assert.equal(diagEl.hidden, false)
  assert.ok(diagEl.textContent.includes('tabletop-desktop'))

  const row = hostDlg.querySelector('.row')!
  row.children[1].onclick!() // Stop local
  assert.equal(sent.at(-1)?.op, 'hostStopLocal')
  row.children[4].onclick!() // Switch server / Launcher
  assert.equal(sent.at(-1)?.op, 'hostOpenLauncher')

  // Tunnel UI renders downloading progress, running URL, and emits start/stop ops.
  openNativeHostDialog(host)
  const hostDlg2 = body.children.filter(c => c.className === 'native-host-dialog').at(-1)!
  const tunnelStatusEl = hostDlg2.querySelector('.native-host-tunnel-status')!
  const tunnelStartBtn = hostDlg2.querySelector('.native-host-tunnel-start')!
  const tunnelCopyBtn = hostDlg2.querySelector('.native-host-tunnel-copy')!
  const tunnelStopBtn = hostDlg2.querySelector('.native-host-tunnel-stop')!

  dispatch({
    type: 'hostState',
    running: true,
    lan: false,
    url: 'http://127.0.0.1:41234',
    publicUrl: null,
    tunnel: {
      state: 'downloading',
      url: null,
      error: null,
      downloadedBytes: 12 * 1024 * 1024,
      totalBytes: 38 * 1024 * 1024,
      cached: false,
    },
    dataDir: '/tmp/data',
    lanIps: [],
    connectedPlayers: 0,
    activeTables: 0,
    logs: [],
    error: null,
    retryUrl: null,
  })
  assert.ok(tunnelStatusEl.textContent.includes('12.0 MB / 38.0 MB'))
  assert.equal(tunnelStopBtn.hidden, false)
  assert.equal(tunnelCopyBtn.hidden, true)
  assert.equal(tunnelStartBtn.hidden, true)

  dispatch({
    type: 'hostState',
    running: true,
    lan: false,
    url: 'http://127.0.0.1:41234',
    publicUrl: null,
    tunnel: {
      state: 'running',
      url: 'https://table-demo.trycloudflare.com',
      error: null,
      downloadedBytes: 0,
      totalBytes: null,
      cached: true,
    },
    dataDir: '/tmp/data',
    lanIps: [],
    connectedPlayers: 1,
    activeTables: 1,
    logs: [],
    error: null,
    retryUrl: null,
  })
  assert.ok(tunnelStatusEl.textContent.includes('https://table-demo.trycloudflare.com'))
  assert.equal(tunnelCopyBtn.hidden, false)
  assert.equal(tunnelStopBtn.hidden, false)
  tunnelStopBtn.onclick!()
  assert.equal(sent.at(-1)?.op, 'hostStopTunnel')

  dispatch({
    type: 'hostState',
    running: true,
    lan: false,
    url: 'http://127.0.0.1:41234',
    publicUrl: null,
    tunnel: {
      state: 'stopped',
      url: null,
      error: null,
      downloadedBytes: 0,
      totalBytes: null,
      cached: true,
    },
    dataDir: '/tmp/data',
    lanIps: [],
    connectedPlayers: 0,
    activeTables: 0,
    logs: [],
    error: null,
    retryUrl: null,
  })
  assert.equal(tunnelStartBtn.hidden, false)
  assert.equal(tunnelStartBtn.disabled, false)
  assert.equal(tunnelStartBtn.textContent, 'Share via Cloudflare')
  tunnelStartBtn.onclick!()
  assert.equal(sent.at(-1)?.op, 'hostStartTunnel')
  off()
})
