import { opposingMatsLayout } from '../../shared/layout.ts'
import type { Profile } from '../../shared/messages.ts'
import { RemoteGame, savedKey } from './game.ts'
import { remember } from './lobby.ts'
import { spoken } from './mentions.ts'
import { startCardTable } from './modes/card/surface.ts'
import { tableMusicOptions } from './musicRollout.ts'
import { MusicTrace } from './musicTrace.ts'
import { sound, soundsOf } from './options.ts'
import { createNativeRenderer, getNativeHost } from './nativeRenderer.ts'
import { readPicture, sharePicture } from './profile.ts'
import type { RendererLoader } from './tableRenderer.ts'
import { ask, banner, clearLog, el, log, picturesLeft, showPreview } from './ui.ts'
import { passing, shownWindow } from './windows.ts'

const $ = (id: string) => document.getElementById(id)!

/** Sends a picture of yours to the table. When that fails you are told, as nobody else sees it then. */
const share = (id: string, kind: 'portrait' | 'mat', key = savedKey(id)!) => void sharePicture(id, key, kind).catch((e: Error) => { log(`Your ${kind === 'mat' ? 'playmat' : 'portrait'} was not changed at this table: ${e.message}. Press "Save" under "You" to send it again`); sound('error') })

function defaultRendererLoader(): RendererLoader {
  const native = getNativeHost()
  if (native) {
    return {
      preload: () => Promise.resolve(),
      create: init => Promise.resolve(createNativeRenderer(init, native)),
    }
  }
  let mod: Promise<typeof import('./threeRenderer.ts')> | null = null
  const load = () => (mod ??= import('./threeRenderer.ts'))
  return {
    preload: () => load().then(m => m.preloadThree()),
    create: init => load().then(m => m.createThreeRenderer(init)),
  }
}

/** Opens a table and stays there. With `watch` you fly around it instead of sitting down. */
export function openTable(id: string, profile: Profile | null, watch = false, loader: RendererLoader = defaultRendererLoader()) {
  if (getNativeHost()) document.documentElement?.classList?.add('native-host')
  document.body.classList.add('playing')
  // Most of a table is made of these, so there is none without them.
  const models = loader.preload(); models.catch(e => { console.error(e); banner('The table could not be loaded. Reload the page to try again.') })
  let started: ReturnType<typeof startCardTable> | null = null, begun = false, seated = !!savedKey(id)
  const waiting: (() => void)[] = [], later = (f: () => void) => { if (started) f(); else waiting.push(f) }
  const query = new URLSearchParams(location.search)
  const wantsMusic = query.get('adaptive') !== '0'
  let adaptive = false, musicSocket = 0
  const onMusicSocket = (f: () => void) => {
    const socket = musicSocket
    later(() => { if (socket === musicSocket) f() })
  }
  const game: RemoteGame = new RemoteGame(id, profile, watch, {
    async welcome(room, you) {
      if (!seated && you !== null) { seated = true; for (const k of ['portrait', 'mat'] as const) if (readPicture(k)) share(id, k) }
      // Those who watch are forgotten as soon as they are gone, so it is sent each time.
      if (you === null && game.key && readPicture('portrait')) share(id, 'portrait', game.key)
      musicSocket++
      if (begun) return later(() => started!.again())
      const music = tableMusicOptions(room, query, import.meta.env.DEV)
      adaptive = music.adaptive
      begun = true; soundsOf(room.plugin); remember(id, room.plugin)
      if (query.has('sit')) {
        const url = new URL(location.href)
        url.searchParams.delete('sit')
        history.replaceState(null, '', url)
      }
      await models
      const renderer = await loader.create({
        canvas: $('table') as HTMLCanvasElement,
        info: room,
        seats: opposingMatsLayout.seats(10),
        me: game.me,
        head: game.head,
        showFps: query.has('fps'),
      })
      started = startCardTable(game, room, renderer, adaptive, share, music.capture ? new MusicTrace() : undefined)
      for (const f of waiting.splice(0)) f()
    },
    change: c => later(() => started!.change(c)),
    players: () => later(() => started!.players()),
    log: (lines, full) => { if (full) clearLog(); for (const l of lines) { log(l.text, { name: l.name, color: game.player(l.seat ?? -1)?.color }, l.chat, '', l.links); if (!full) { sound(l.sound); if (l.aloud) later(() => started!.speak(l.seat ?? -1, spoken(l.text, l.links), l.lang)) } } },
    gaze: (seat, g) => later(() => started!.gaze(seat, g)),
    reach: (seat, at) => later(() => started!.reach(seat, at)),
    bump: (seats, hard) => later(() => started!.bump(seats, hard)),
    music: wantsMusic ? (message, received) => { if (adaptive) onMusicSocket(() => started!.soundtrack(message, received)) } : undefined,
    voice: m => later(() => started!.voice(m)),
    signal: (from, data) => later(() => started!.signal(from, data)),
    roll: (seat, text, r) => later(() => started!.roll(seat, text, r)),
    table() {
      if (adaptive) {
        const seed = game.info.music?.seed
        onMusicSocket(() => started!.musicMatch(seed))
      }
      later(() => started!.table())
    },
    shown: m => { sound('revealingzone'); if (m.brief) passing(m.by, m.from, m.cards); else shownWindow(m.by, m.from, m.cards) },
    whisper: m => { const to = `${m.from} whispers to ${m.to}: `; log(to + m.text, undefined, true, 'whisper', m.links.map(l => ({ ...l, at: l.at + to.length }))); if (m.from !== game.player(game.me)?.name) sound('gamechat') },
    saves: l => later(() => started!.saves(l)),
    password: text => { const d = ask(text, '', p => { asked = true; game.enter(p) }, { type: 'password', required: true, autocomplete: 'off' }); let asked = false; d.addEventListener('close', () => { if (!asked) location.href = '/' }) },
    vote: m => later(() => started!.vote(m)),
    chooseFormat: m => later(() => started!.chooseFormat(m)),
    asked: m => later(() => started!.asked(m)),
    playable: () => later(() => started!.playable()),
    peek: f => showPreview(f),
    browse: (zone, cards, part) => later(() => started!.browse(zone, cards, part)),
    left: picturesLeft,
    notice: text => { log(text); sound('error') },
    offline(text, trying) {
      banner(text)
      musicSocket++
      if (trying) started?.disconnectMusic()
      else { later(() => started!.gone()); $('banner').append(' ', el('a', { href: '/' }, 'To the start page')) }
    },
    online: () => banner(null),
  })
}
