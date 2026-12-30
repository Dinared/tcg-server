import type { Band, Mode, Tone } from './music.ts'
import { KIT, type Drum } from './orchestra.ts'

// When Azula visits another theme, bend sustained notes toward its harmony.
// Keep the direction of each step and move a quick turn with its main note.
export function fitCoil(line: Tone[], backing: Tone[]): Tone[] {
  const harmony = backing.filter(([part]) => ['lead', 'leadB', 'voices', 'pad', 'bass', 'organ'].includes(part))
  const fitted: Tone[] = []
  for (let i = 0; i < line.length; i++) {
    const [, at, beats, pitch] = line[i]
    if (beats < 0.75) { fitted.push(line[i]); continue }
    let end = i + 1
    while (line[end]?.[0] === 'bow' && line[end][2] === 0.25) end++
    const group = line.slice(i, end)
    const sounding = harmony.filter(([, start, length]) => start < at + beats && start + length > at)
    // Prefer a chord tone, especially under a long note. Avoid a semitone
    // against the melody or choir, and favour the original pitch on ties.
    const cost = (shift: number) => {
      let total = Math.abs(shift) * 0.55
      for (const [part, start, length, note] of sounding) {
        const overlap = Math.min(at + beats, start + length) - Math.max(at, start)
        const interval = Math.abs(pitch + shift - note) % 12
        const melody = part === 'lead' || part === 'leadB' || part === 'voices'
        if (interval === 1 || interval === 11) total += overlap / beats * (melody ? 3 : 1)
        if (!melody && interval === 0) total -= overlap / beats
      }
      return total
    }
    const before = fitted.at(-1), after = line[end], last = group.at(-1)![3]
    let best = 0
    for (const shift of [-1, 1, -2, 2]) {
      if (group.some(t => t[3] + shift < 62 || t[3] + shift > 79)) continue
      if (before && Math.sign(pitch + shift - before[3]) !== Math.sign(pitch - line[i - 1][3])) continue
      if (after && Math.sign(last + shift - after[3]) !== Math.sign(last - after[3])) continue
      if (cost(shift) < cost(best)) best = shift
    }
    for (const [part, start, length, note, loud] of group) fitted.push([part, start, length, note + best, loud])
    i = end - 1
  }
  return fitted
}

function band(fight: boolean, nation: boolean): Band {
  const flute = { of: 'shakuhachi', dull: 1350, pan: 0.12 }
  return {
    ...(fight ? {
      organ: [{ of: 'drawbar', loud: 0.35, rise: 0.115, fall: 0.28, hall: 0.27 }],
      pursuit: [{ of: 'celloShort', loud: 0.35, pan: -0.26, hall: 0.16, fall: 0.09 }],
      rally: [{ of: 'brass', loud: 0.32, pan: 0.22, rise: 0.012, fall: 0.14, hall: 0.25 }],
    } : {}),
    lead: [{ of: 'horn', loud: fight ? 0.56 : 0.36, pan: -0.18, rise: 0.035, dull: fight ? 6000 : 1600 },
      ...(fight ? [{ of: 'trombone', loud: 0.23, up: -12, pan: 0.24 }] : [])],
    ...(!nation ? {
      coil: [{ ...flute, loud: fight ? 0.44 : 0.36, hall: 0.28, rise: fight ? 0.135 : 0.18, fall: 0.65, hold: 0.82 }],
      shake: [{ ...flute, loud: fight ? 0.58 : 0.48, rise: fight ? 0.025 : 0.034, fall: fight ? 0.065 : 0.086, hall: 0.23 }],
    } : {}),
    bass: [{ of: 'contrabass', loud: 0.38, rise: 0.06 }],
    answer: [{ of: 'cello', loud: 0.28, pan: 0.27, rise: 0.08 }],
    pad: [{ of: 'strings', loud: 0.105, pan: -0.3, rise: 0.38, fall: 0.5 }],
    voices: [{ of: fight ? 'choir' : 'ooh', loud: fight ? 0.21 : 0.13, hall: 0.7, rise: 0.24, fall: 0.52 }],
    timpani: [{ of: 'timpani', loud: nation ? (fight ? 0.62 : 0.42) : (fight ? 0.52 : 0.34), rise: 0.003, fall: 0.55, hall: 0.28 }],
    drum: [{ of: 'drums', loud: nation ? (fight ? 0.45 : 0.3) : (fight ? 0.38 : 0.22), dull: fight ? 9000 : 1300 }],
  }
}

// The flute takes three pitches from the horn call.
const call = [52, 59, 53, 58]
export const roots = [
  40, 40, 34, 35, 40, 41, 38, 34,
  40, 35, 40, 34, 38, 39, 35, 42,
  28, 28, 34, 29, 28, 31, 35, 39,
  40, 41, 34, 35, 40, 38, 34, 42,
]
function score(mode: Mode, nation: boolean) {
  const fight = mode === 'combat', tones: Tone[] = []
  roots.forEach((root, bar) => {
    const play = (part: string, at: number, beats: number, note: number, loud: number) =>
      tones.push([part, bar * 4 + at, beats, note, loud])
    const hit = (at: number, drum: Drum, loud: number) => play('drum', at, 0.25, KIT.indexOf(drum), loud)
    const hollow = bar >= 16 && bar < 24, last = bar === 31
    play('bass', 0, last ? 2 : 3.6, root, hollow ? 0.32 : 0.8)
    play('pad', 0, last ? 2 : 3.8, hollow ? 40 : 64, hollow ? 0.3 : 0.72)
    play('pad', 0, last ? 2 : 3.8, hollow ? 46 : bar % 2 ? 75 : 70, hollow ? 0.2 : 0.5)
    if (bar % 2 && (!hollow || bar >= 20)) {
      play('answer', 0.5, 1.25, root + 12, 0.7)
      play('answer', 1.75, 0.5, root + 11, 0.55)
      play('answer', 2.25, 1.5, roots[(bar + 1) % roots.length] + 12, 0.8)
    }

    // Let the first battle pass without the flute. After the break only the tail returns.
    if (!nation && [2, 3, 17, 18, 21].includes(bar)) {
      const turn = bar % 4
      // Ease back only while the drums are out, then rise with the returning strings.
      const pressure = (0.73 + turn * 0.08) * (hollow ? (bar < 20 ? 0.47 : 0.7) : 1)
      const middle = [1.75, 1.5, 2.25, 1.625][turn]
      play('coil', 0, middle - 0.125, call[0] + 12, pressure)
      play('coil', middle, turn === 2 ? 0.625 : 1, call[3] + 12, pressure * 0.68)
      if (turn % 2 === 0) {
        play('coil', turn === 2 ? 3 : 2.875, 1, call[2] + 12, pressure * 0.86)
      } else {
        const pulses = turn === 1 ? [0.5, 0.8, 0.56] : [0.44, 0.66, 0.9, 0.74, 0.4]
        pulses.forEach((v, i) => play('shake', 2.75 + i * 0.25, 0.125, call[2] + 12, pressure * v))
      }
    }
    if (!nation && bar === 29) {
      for (const [i, v] of [0.64, 0.96, 0.72, 0.46].entries()) play('shake', 1 + i * 0.25, 0.125, call[2] + 12, v)
    }
    // Two ranks trade low and high calls. Close the gaps as the strings return,
    // then leave the last beat empty for the full ensemble's downbeat.
    if (nation && hollow) {
      const reply = bar % 2 === 1, force = 0.65 + (bar - 16) * 0.05
      hit(0, 'boom', force)
      play('timpani', 0, 1.6, 28, force)
      const strokes = reply ? [0.75, 1, 1.5, 2.5] : [0, 1.5, 2]
      for (const at of strokes) hit(at, reply ? 'taikoHigh' : 'taiko', force * (at % 1 ? 0.72 : 1))
      if (bar >= 20) {
        hit(2, 'boom', force)
        if (bar !== 23) hit(3, 'taiko', force)
      }
      if (fight) {
        if (bar < 23) hit(3.5, reply ? 'taiko' : 'taikoHigh', force * 0.75)
        if (bar >= 20) for (const at of [0.5, 1.25, 1.75, 2.25, 2.75]) hit(at, 'tomLow', force * 0.68)
      }
    } else if (nation && !last) {
      hit(3, 'tomLow', 0.85)
      if (fight) {
        hit(1, 'taiko', 0.64)
        hit(bar % 2 ? 1.75 : 2.5, 'tom', 0.58)
        if (bar % 4 === 0) hit(0, 'crash', bar === 24 ? 0.76 : 0.38)
      } else hit(2, 'boom', 0.8)
    }
    // Bow across the drum accents in groups of 3+3+2. Rebuild the pulse under
    // the exposed flute, doubling the last strokes before the drums return.
    if (fight && !last && (!hollow || bar >= 20)) {
      const force = hollow ? (bar - 19) / 5 : 1
      const steps = [0, 0, 7, 0, 0, 6, 0, 7]
      steps.forEach((up, i) => {
        if (hollow && bar < 22 && i % 2) return
        const accent = i === 0 || i === 3 || i === 6
        play('pursuit', i / 2, accent ? 0.36 : 0.22, root + 12 + up, force * (accent ? 0.94 : 0.55))
      })
      if (bar === 23 || nation && bar >= 24 && bar % 2) {
        for (const at of [2.75, 3.25, 3.75]) play('pursuit', at, 0.18, root + 12, 0.7)
      }
      // Brass answers in the gaps between the longer horn calls.
      if (!hollow && bar % 4 === 0) {
        play('rally', 0, 0.68, root + 24, 0.95)
        play('rally', 1.5, 0.36, root + 31, 0.78)
        play('rally', 2, 0.78, root + 30, 0.94)
      }
    }
    if (hollow) {
      if (bar >= 20) play('pad', 1, 2.8, 75 - (bar - 20), (bar - 19) / 5)
    } else {
      // Hold E against the moving bass and alternate a tritone and a fifth above it.
      if (fight) {
        const length = last ? 2 : 3.7
        play('organ', 0, length, root + 12, 0.95)
        if (root !== 40) play('organ', 0, length, 52, 0.56)
        play('organ', 0, length, bar % 2 ? 59 : 58, 0.55)
      }
      // The taiko supplies the attack. Let the low E ring underneath, with a second
      // player just behind the beat in the Fire Nation march.
      hit(0, 'boom', 1)
      play('timpani', 0, 1.5, 28, bar % 4 === 0 || last ? 1 : 0.78)
      if (nation && fight && bar % 4 === 0) hit(0.125, 'taiko', 0.72)
      if (!nation && !last) {
        // The low drums mark 3+3+2. Answer more lightly in the second bar,
        // then leave the end of each phrase open for the next downbeat.
        const turn = bar % 4
        hit(1.5, 'taiko', turn % 2 ? 0.58 : 0.82)
        if (turn !== 3) hit(3, 'taikoHigh', turn === 1 ? 0.45 : 0.67)
        if (fight) {
          hit(0, 'taiko', turn % 2 ? 0.72 : 0.94)
          if (turn % 2 === 0) play('timpani', 2, 1, 28, 0.7)
          if (turn === 1) hit(3.5, 'taiko', 0.48)
          if (turn === 3 && bar !== 15) {
            hit(2.5, 'taikoHigh', 0.42)
            hit(3, 'taiko', 0.8)
          }
        }
      } else if (nation && !last) {
        hit(1.5, 'taiko', 0.78)
        if (fight) {
          hit(0, 'taiko', 0.94)
          hit(0.75, 'taikoHigh', 0.48)
          hit(2, 'boom', 0.87)
          if (bar % 2 === 0 || bar >= 24) play('timpani', 2, 1, 28, 0.76)
          hit(2.75, 'taiko', 0.7)
          hit(3.5, 'taikoHigh', 0.64)
          if (bar % 4 === 3) for (const at of [3, 3.25, 3.75]) hit(at, 'taiko', 0.5 + (at - 3) / 2)
        }
      }
    }

    if ([5, 10, 14, 23, 26, 30].includes(bar)) {
      const line = bar === 14 || bar === 30 ? [59, 58, 64, 54] : call
      const strength = bar === 5 ? 0.48 : bar === 23 ? 0.75 : 1
      line.forEach((n, i) => { if (bar !== 5 || i >= 2) play('lead', [0, 1.5, 2.25, 3.5][i], [1.35, 0.65, 1, 3.25][i], n, strength * [1, 0.8, 0.9, 1][i]) })
    }
    if ([8, 12, 15, 22, 24, 26, 28, 30].includes(bar)) {
      const high = bar >= 24 ? 71 : 64
      for (const interval of [0, bar % 4 ? 1 : 6]) play('voices', 0.5, 3.25, high + interval, bar === 22 ? 0.4 : 0.82)
    }
  })
  return tones.sort((a, b) => a[1] - b[1])
}

export function fireTheme(id: 'azula' | 'fire-nation', mode: Mode) {
  const nation = id === 'fire-nation'
  return { tones: score(mode, nation), band: band(mode === 'combat', nation) }
}
