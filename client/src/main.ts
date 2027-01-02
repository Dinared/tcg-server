import { savedKey } from './game.ts'
import { askToJoin, lobby } from './lobby.ts'
import { initNativeHostEvents } from './nativeHostUi.ts'
import { getNativeHost } from './nativeRenderer.ts'
import { readProfile } from './profile.ts'
import { openTable } from './table.ts'

if (getNativeHost()) {
  document.documentElement.classList.add('native-host')
  initNativeHostEvents()
}

const id = /^\/t\/([\w-]+)$/.exec(location.pathname)?.[1]
if (!id) void lobby()
// Someone who sits here already, or who just opened this table, goes straight in.
else if (savedKey(id) || (new URLSearchParams(location.search).has('sit') && readProfile())) openTable(id, readProfile())
else void askToJoin(id).then(p => { if (p !== 'none') openTable(id, p.profile, p.watch) })
