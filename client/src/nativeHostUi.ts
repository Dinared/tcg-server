import {
  emitNativeHostEvent,
  getNativeHost,
  onNativeHostEvent,
  type NativeHostBridge,
  type NativeHostEvent,
  type NativeTunnelState,
} from './nativeRenderer.ts'

export { onNativeHostEvent, type NativeHostEvent, type NativeTunnelState }

let installed = false
let lastState: Extract<NativeHostEvent, { type: 'hostState' }> | null = null
let lastDiagnostics: Record<string, unknown> | null = null
let activeHostDialog: HTMLDialogElement | null = null
let activeQuitDialog: HTMLDialogElement | null = null

function send(host: NativeHostBridge | null, payload: Record<string, unknown>) {
  host?.send(JSON.stringify(payload))
}

/** Installs the global `window.__nativeHostDispatch` hook and quit confirmation handler. */
export function initNativeHostEvents(host: NativeHostBridge | null = getNativeHost()) {
  if (!installed) {
    installed = true
    ;(globalThis as { __nativeHostDispatch?: (event: NativeHostEvent) => void }).__nativeHostDispatch = (event: NativeHostEvent) => {
      if (!event || typeof event !== 'object') return
      if (event.type === 'hostState') {
        lastState = event
        renderHostDialog(host)
      } else if (event.type === 'diagnostics') {
        lastDiagnostics = event.report
        renderHostDialog(host)
      } else if (event.type === 'quitConfirm') {
        showQuitConfirmation(event.players, event.tables, host)
      }
      emitNativeHostEvent(event)
    }
  }
  send(host, { op: 'hostGetState' })
}

export function showQuitConfirmation(players: number, tables: number, host: NativeHostBridge | null = getNativeHost()) {
  if (typeof document === 'undefined' || !document.createElement) return
  if (activeQuitDialog?.open) return
  const dlg = document.createElement('dialog')
  dlg.className = 'native-quit-dialog'
  const title = document.createElement('h2')
  title.textContent = 'Players are still connected'
  const msg = document.createElement('p')
  msg.textContent = `${players} player${players === 1 ? '' : 's'} ${players === 1 ? 'is' : 'are'} connected across ${tables} hosted table${tables === 1 ? '' : 's'}. Quit and disconnect them?`
  const row = document.createElement('div')
  row.className = 'row'
  const stay = document.createElement('button')
  stay.textContent = 'Stay'
  stay.onclick = () => {
    send(host, { op: 'cancelQuit' })
    dlg.close()
    dlg.remove()
    activeQuitDialog = null
  }
  const quit = document.createElement('button')
  quit.className = 'main'
  quit.textContent = 'Quit anyway'
  quit.onclick = () => {
    send(host, { op: 'confirmQuit' })
    dlg.close()
    dlg.remove()
    activeQuitDialog = null
  }
  row.append(stay, quit)
  dlg.append(title, msg, row)
  dlg.addEventListener('cancel', e => {
    e.preventDefault()
    stay.click()
  })
  document.body.append(dlg)
  activeQuitDialog = dlg
  dlg.showModal()
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatTunnelStatus(tunnel: NativeTunnelState | undefined): string {
  const state = tunnel?.state ?? 'stopped'
  if (state === 'downloading') {
    const progress = tunnel?.totalBytes
      ? `${formatMb(tunnel.downloadedBytes)} / ${formatMb(tunnel.totalBytes)}`
      : formatMb(tunnel?.downloadedBytes ?? 0)
    return `Downloading cloudflared (${progress})…`
  }
  if (state === 'starting') return 'Starting Cloudflare tunnel…'
  if (state === 'running' && tunnel?.url) return `Public link: ${tunnel.url}`
  if (state === 'error' && tunnel?.error) return `Tunnel error: ${tunnel.error}`
  return 'Tunnel: stopped'
}

function renderHostDialog(host: NativeHostBridge | null) {
  const dlg = activeHostDialog
  if (!dlg || !dlg.open) return
  const st = lastState
  const body = dlg.querySelector('.native-host-body')
  if (!body) return
  const lines: string[] = []
  if (st) {
    lines.push(st.running ? `Local server running at ${st.url ?? '127.0.0.1'}` : 'Local server stopped')
    lines.push(`Data directory: ${st.dataDir}`)
    if (st.lan && st.lanIps.length) {
      lines.push(`LAN addresses: ${st.lanIps.join(', ')}`)
    }
    if (st.running) {
      lines.push(`Connected players: ${st.connectedPlayers} (${st.activeTables} active table${st.activeTables === 1 ? '' : 's'})`)
    }
  } else {
    lines.push('Loading desktop host state…')
  }
  const statusEl = body.querySelector('.native-host-status') as HTMLElement | null
  if (statusEl) statusEl.textContent = lines.join('\n')
  const tunnelStatusEl = body.querySelector('.native-host-tunnel-status') as HTMLElement | null
  if (tunnelStatusEl) tunnelStatusEl.textContent = formatTunnelStatus(st?.tunnel)
  const tunnel = st?.tunnel
  const tState = tunnel?.state ?? 'stopped'
  const tunnelBusy = tState === 'downloading' || tState === 'starting' || tState === 'running'
  const tunnelStartBtn = body.querySelector('.native-host-tunnel-start') as HTMLButtonElement | null
  if (tunnelStartBtn) {
    tunnelStartBtn.disabled = !st?.running || tunnelBusy
    tunnelStartBtn.hidden = tunnelBusy
    tunnelStartBtn.textContent = tunnel?.cached
      ? 'Share via Cloudflare'
      : 'Share via Cloudflare (~38 MB download)'
  }
  const tunnelCopyBtn = body.querySelector('.native-host-tunnel-copy') as HTMLButtonElement | null
  if (tunnelCopyBtn) tunnelCopyBtn.hidden = tState !== 'running' || !tunnel?.url
  const tunnelStopBtn = body.querySelector('.native-host-tunnel-stop') as HTMLButtonElement | null
  if (tunnelStopBtn) tunnelStopBtn.hidden = !tunnelBusy
  const logEl = body.querySelector('pre.native-host-logs') as HTMLElement | null
  if (logEl) logEl.textContent = st?.logs?.length ? st.logs.slice(-60).join('\n') : '(no server logs yet)'
  const diagEl = body.querySelector('pre.native-host-diag') as HTMLElement | null
  if (diagEl) {
    diagEl.hidden = !lastDiagnostics
    diagEl.textContent = lastDiagnostics ? JSON.stringify(lastDiagnostics, null, 2) : ''
  }
  const lanBox = body.querySelector('input.native-host-lan') as HTMLInputElement | null
  if (lanBox && st) lanBox.checked = st.lan
  const pubInput = body.querySelector('input.native-host-public-url') as HTMLInputElement | null
  if (pubInput && st && document.activeElement !== pubInput) pubInput.value = st.publicUrl ?? ''
}

/** Opens the Desktop Host & Server management modal (only shown inside CEF native host). */
export function openNativeHostDialog(host: NativeHostBridge | null = getNativeHost()) {
  if (!host || typeof document === 'undefined' || !document.createElement) return
  initNativeHostEvents(host)
  if (activeHostDialog?.open) {
    send(host, { op: 'hostGetState' })
    return
  }

  const dlg = document.createElement('dialog')
  dlg.className = 'native-host-dialog'
  const heading = document.createElement('h2')
  heading.textContent = 'Desktop host & server'
  const body = document.createElement('div')
  body.className = 'native-host-body'

  const status = document.createElement('pre')
  status.className = 'native-host-status'

  const lanLabel = document.createElement('label')
  const lanCheck = document.createElement('input')
  lanCheck.type = 'checkbox'
  lanCheck.className = 'native-host-lan'
  lanCheck.checked = Boolean(lastState?.lan)
  lanLabel.append(lanCheck, ' Allow LAN / external connections (0.0.0.0)')

  const pubLabel = document.createElement('label')
  const pubInput = document.createElement('input')
  pubInput.type = 'url'
  pubInput.className = 'native-host-public-url'
  pubInput.placeholder = 'Optional PUBLIC_URL (e.g. https://table.example.com)'
  pubLabel.append('Public URL ', pubInput)

  const row = document.createElement('div')
  row.className = 'row'
  const mkBtn = (label: string, onClick: () => void, primary = false) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = label
    if (primary) b.className = 'main'
    b.onclick = onClick
    return b
  }

  const startBtn = mkBtn('Start / Restart local', () => {
    send(host, { op: 'hostStartLocal', lan: lanCheck.checked, publicUrl: pubInput.value.trim() || null })
  }, true)
  const stopBtn = mkBtn('Stop local', () => send(host, { op: 'hostStopLocal' }))
  const launcherBtn = mkBtn('Switch server / Launcher', () => {
    send(host, { op: 'hostOpenLauncher' })
    dlg.close()
  })
  const refreshBtn = mkBtn('Refresh', () => send(host, { op: 'hostGetState' }))
  const copyInviteBtn = mkBtn('Copy local URL', () => {
    const url = lastState?.tunnel?.url || lastState?.publicUrl || lastState?.url
    if (url && navigator.clipboard?.writeText) void navigator.clipboard.writeText(url).catch(() => {})
  })
  const diagBtn = mkBtn('Copy redacted diagnostics', () => {
    send(host, { op: 'hostExportDiagnostics' })
  })
  const closeBtn = mkBtn('Close', () => dlg.close())

  row.append(startBtn, stopBtn, copyInviteBtn, refreshBtn, launcherBtn, diagBtn, closeBtn)

  const tunnelBox = document.createElement('div')
  tunnelBox.className = 'native-host-tunnel'
  const tunnelStatus = document.createElement('div')
  tunnelStatus.className = 'native-host-tunnel-status'
  const tunnelRow = document.createElement('div')
  tunnelRow.className = 'row'
  const tunnelStartBtn = mkBtn('Share via Cloudflare (~38 MB download)', () => {
    send(host, { op: 'hostStartTunnel' })
  })
  tunnelStartBtn.className = 'native-host-tunnel-start'
  const tunnelCopyBtn = mkBtn('Copy public URL', () => {
    const url = lastState?.tunnel?.url
    if (url && navigator.clipboard?.writeText) void navigator.clipboard.writeText(url).catch(() => {})
  })
  tunnelCopyBtn.className = 'native-host-tunnel-copy'
  tunnelCopyBtn.hidden = true
  const tunnelStopBtn = mkBtn('Stop tunnel', () => {
    send(host, { op: 'hostStopTunnel' })
  })
  tunnelStopBtn.className = 'native-host-tunnel-stop'
  tunnelStopBtn.hidden = true
  tunnelRow.append(tunnelStartBtn, tunnelCopyBtn, tunnelStopBtn)
  tunnelBox.append(tunnelStatus, tunnelRow)

  const logs = document.createElement('pre')
  logs.className = 'native-host-logs'
  const diag = document.createElement('pre')
  diag.className = 'native-host-diag'
  diag.hidden = true

  body.append(status, lanLabel, pubLabel, row, tunnelBox, logs, diag)
  dlg.append(heading, body)
  dlg.addEventListener('close', () => {
    dlg.remove()
    if (activeHostDialog === dlg) activeHostDialog = null
  })
  document.body.append(dlg)
  activeHostDialog = dlg
  dlg.showModal()
  renderHostDialog(host)
  send(host, { op: 'hostGetState' })
}
