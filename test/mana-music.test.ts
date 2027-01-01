import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { CHOICES, dress, LAYERS, NOW, PHRASES, type Layer, type Sounds } from '../client/src/azulaSounds.ts'
import { families, rosters } from '../client/src/manaInstruments.ts'
import { THEMES, COLORS, MANA, sharesOf, themeFor, trackNamed, tuneOf } from '../client/src/manaThemes.ts'
import { Medley, MESH, Score, type Tone, type Track } from '../client/src/music.ts'
import { castOf, KIT } from '../client/src/orchestra.ts'
import { chordsOf } from '../client/src/themes.ts'

const names = Object.keys(COLORS), modes = ['idle', 'combat'] as const
const pairs = names.flatMap(a => names.filter(b => b !== a).map(b => `${a}+${b}`)), more = ['white+blue+black', 'red+green+white+blue', 'white+blue+black+red+green', names.join('+')]
const folder = join(import.meta.dirname, '../client/public/orchestra'), index = JSON.parse(readFileSync(join(folder, 'index.json'), 'utf8')) as Record<string, { names?: string[] }>
const notes = (a: Tone[], ...parts: string[]) => a.filter(e => parts.includes(e[0])).map(e => [e[1], e[3]])

const fullAzula: Sounds = { snake: 'erhu', call: 'both', runs: 'zither', layers: Object.keys(LAYERS) as Layer[] }

/** Each instrument to try in the theme of Azula alone, and all layers at once. */
const tries: Sounds[] = [...Object.entries(CHOICES).flatMap(([k, { of }]) => Object.keys(of).map(v => ({ ...NOW, [k]: v }) as Sounds)), { ...NOW, layers: Object.keys(LAYERS) as Layer[] }, fullAzula]

test('there is a theme for each color of mana, and all bars are whole and in time', () => {
  assert.deepEqual(names, ['white', 'blue', 'black', 'red', 'green', 'colorless'])
  for (const [id, t] of Object.entries(COLORS)) {
    for (const p of [t.a, t.b, t.c]) assert.deepEqual([p.tune.split('|').length, chordsOf(t, p).length], [8, 8], id); assert.equal(t.motif.split('|').length, 4)
    for (const m of modes) for (const p of [t.figure[m], t.bass[m], t.timpani, ...Object.values(t.drums[m])]) assert.match(p, /^[.xo0-5]{16}$/, id)
  }
  for (const id of [...names, ...pairs, ...more]) { const k = trackNamed(id)!; for (const m of modes) for (const e of k[m]) assert.ok(e[1] >= 0 && e[1] + e[2] <= k.len + 0.01 && e[2] > 0 && Number.isFinite(e[3]) && e[4] > 0 && e[4] <= 1 && k.band![m][e[0]], `${id} ${m} ${e}`) }
})
test('the calm version and the fight have the same melody, and the fight has much more around it', () => {
  for (const id of names) { const k = trackNamed(id)!; assert.deepEqual(notes(k.idle, 'lead', 'leadB'), notes(k.combat, 'lead', 'leadB')); assert.ok(k.combat.length > k.idle.length * 1.5, id); assert.ok(k.pace![0] < k.pace![1] && k.pace![1] < k.bpm) }
})
test('in a mix the first color keeps its melody, and the second is heard in the drums, the calls and the second part', () => {
  const one = trackNamed('white')!, two = trackNamed('white+red')!, red = trackNamed('red')!
  for (const m of modes) {
    assert.deepEqual(notes(two[m], 'lead', 'leadB'), notes(one[m], 'lead', 'leadB')); assert.deepEqual(notes(two[m], 'drum'), notes(red[m], 'drum')); assert.deepEqual(two.band![m].leadB.map(p => p.of), m === 'idle' ? ['whistle', 'fiddle'] : ['brass', 'fiddle'])
    assert.ok(two[m].some(e => e[0] === 'motif' && e[1] < 32), 'from the first bars on')
  }
  assert.ok(two.bpm > one.bpm && two.bpm < red.bpm); assert.notDeepEqual(notes(trackNamed('red+white')!.idle, 'lead'), notes(two.idle, 'lead'))
  assert.deepEqual(sharesOf(['a', 'b', 'c']).map(s => s.brings.join()), ['melody and chords,held chords', 'second melody,drums', 'accompaniment,bass'])
})
test('no call of a color rubs against the melody of another', () => {
  for (const id of [...names, ...pairs]) for (const m of modes) {
    const all = trackNamed(id)![m], tune = all.filter(e => e[0] === 'lead' || e[0] === 'leadB')
    for (const c of all) if (c[0] === 'motif') for (const e of tune) assert.ok(c[1] >= e[1] + e[2] - 0.01 || e[1] >= c[1] + c[2] - 0.01 || ![1, 11].includes(Math.abs(c[3] - e[3]) % 12), `${id} ${m} at ${c[1]}`)
  }
})
test('opponents take the place of the other colors in a fight', () => {
  assert.equal(themeFor(['white', 'blue'], ['red']), 'white+blue>white+red'); assert.equal(themeFor(['white', 'blue'], ['blue']), 'white+blue'); assert.equal(themeFor(['white', 'blue']), 'white+blue'); assert.equal(themeFor(['red'], ['red']), 'red'); assert.equal(tuneOf('white+blue>white+red'), 'white')
  const k = trackNamed('white+blue>white+red')!; assert.deepEqual(k.idle, trackNamed('white+blue')!.idle); assert.deepEqual(k.combat, trackNamed('white+red')!.combat)
  for (const bad of ['', 'pink', 'white+white', 'white>red', 'toString']) assert.equal(trackNamed(bad), null, bad)
})
test('another color joins without the melody beginning again, and another melody takes its place on the beat', () => {
  const m = new Medley(), beats = (n: number) => { for (let i = 0; i < n * 8; i++) m.step() }; m.cross(MANA.find('green')); beats(20); const { beat } = m.now!
  m.cross(MANA.find('green+black')); assert.equal(m.now!.beat, beat); beats(MESH); assert.equal(m.busy, false); m.cross(MANA.find('black+green')); while (m.busy) m.step(); assert.equal(m.now!.beat, 0)
  const s = new Score(MANA.find('white')!), first = s.step().bpm; assert.equal(first, COLORS.white.pace[0]); s.fighting = true; for (let i = 0; i < 40; i++) s.step(); assert.equal(s.step().bpm, COLORS.white.pace[2])
})
test('every instrument and drum that plays has been recorded, and nothing else has', () => {
  const cast = new Set([...Object.keys(THEMES).map(n => MANA.find(n)!), ...tries.map(s => dress(MANA.find('azula')!, s))].flatMap(castOf)); assert.deepEqual([...cast].sort(), Object.keys(index).sort()); for (const n of cast) assert.ok(statSync(join(folder, `${n}.mp3`)).size > 1000, n); assert.deepEqual([...index.drums.names!].sort(), [...KIT].sort())
})

test('Azula has a drumless third section and the same horn cues across modes', () => {
  const track = MANA.find('azula')!
  assert.equal(notes(track.idle, 'pursuit', 'rally', 'organ').length, 0)
  assert.deepEqual(notes(track.combat, 'organ').slice(0, 2), [[0, 52], [0, 58]])
  assert.ok(notes(track.combat, 'pursuit').some(([at]) => at >= 80 && at < 96))
  assert.deepEqual(notes(track.idle, 'lead'), notes(track.combat, 'lead'))
  for (const name of castOf(track)) assert.ok(index[name], name)
  for (const mode of modes) {
    const tones = track[mode]
    for (const [part, at, length] of tones) {
      assert.ok(track.band![mode][part]?.length)
      assert.ok(Number.isInteger(at * 8) && at >= 0 && length > 0 && at + length <= track.len)
    }
    const fluteBars = new Set(notes(tones, 'coil', 'shake').map(([at]) => Math.floor(at / 4)))
    assert.deepEqual([...fluteBars], [2, 3, 17, 18, 21, 29])
    const middle = tones.filter(t => t[1] >= 64 && t[1] < 96)
    assert.equal(notes(middle, 'drum', 'timpani', 'organ').length, 0)
    assert.ok(tones.some(([part, at, , pitch]) => part === 'timpani' && at === 96 && pitch < 38))
    assert.ok(middle.some(([part, , length]) => part === 'coil' && length > 2))
    assert.deepEqual(notes(middle, 'shake').slice(0, 3), [[70.75, 65], [71, 65], [71.25, 65]])
    assert.ok(tones.some(([part, at]) => part === 'drum' && at === 96))
  }
})

test('other instruments for Azula keep her melody, and the first version is as it was', () => {
  const track = MANA.find('azula')!
  assert.deepEqual(dress(track, NOW), track)
  for (const s of tries) {
    const t = dress(track, s)
    assert.equal(t.tune, track.tune)
    for (const m of modes) {
      assert.deepEqual(notes(t[m], 'lead'), notes(track[m], 'lead'))
      if (s.snake !== 'erhu') assert.deepEqual(notes(t[m], 'coil', 'shake'), notes(track[m], 'coil', 'shake'))
      for (const [part, at, length, , loud] of t[m]) assert.ok(t.band![m][part]?.length && Number.isInteger(at * 8) && length > 0 && at + length <= t.len && loud > 0 && loud <= 1, `${JSON.stringify(s)} ${m} ${part} ${at}`)
    }
  }
})

test('Azula brings one coiling line in any slot, only in the modes she joins', () => {
  const azula = MANA.find('azula')!, erhu = dress(azula, fullAzula)
  const bows = ['bow', 'climb', 'sink', 'flick']
  for (const id of ['azula+ozai', 'ozai+azula', 'fire-nation+ozai+azula', 'blue+white+red+azula', 'ozai>ozai+azula', 'red+azula>red+blue']) {
    const base = MANA.find(id)!, mixed = dress(base, fullAzula)
    const [idle, combat = idle] = id.split('>')
    for (const mode of modes) {
      const present = (mode === 'idle' ? idle : combat).split('+').includes('azula')
      const rhythm = (tones: Tone[], ...parts: string[]) => tones.filter(t => parts.includes(t[0])).map(([part, at, beats]) => [part, at, beats])
      assert.deepEqual(rhythm(base[mode], 'coil', 'shake'), present ? rhythm(azula[mode], 'coil', 'shake') : [], id)
      assert.deepEqual(rhythm(mixed[mode], ...bows), present ? rhythm(erhu[mode], ...bows) : [], id)
      assert.deepEqual(notes(mixed[mode], 'coil', 'shake'), [])
      assert.deepEqual(notes(mixed[mode], 'lead', 'leadB'), notes(base[mode], 'lead', 'leadB'))
      if (!present) assert.deepEqual(mixed[mode], base[mode])
      if (base.tune !== 'azula') {
        assert.deepEqual(mixed.band![mode].lead, base.band![mode].lead)
        assert.equal(notes(mixed[mode], 'run', 'chug', 'kit', 'spiccato').length, 0)
      }
    }
  }
})

test('a visiting coiling line follows the host harmony without losing its shape', () => {
  for (const snake of ['shakuhachi', 'englishHorn', 'erhu'] as const) {
    const line = (id: string, mode: typeof modes[number]) => dress(MANA.find(id)!, { ...NOW, snake })[mode]
      .filter(([part]) => ['coil', 'shake', 'bow', 'climb', 'sink', 'flick'].includes(part))
    for (const mode of modes) {
      const original = line('azula', mode)
      assert.deepEqual(line('azula+ozai', mode), original)
      for (const host of Object.keys(THEMES).filter(id => id !== 'azula')) {
        const guest = line(host + '+azula', mode)
        const harmony = MANA.find(host)![mode].filter(([part]) => ['lead', 'leadB', 'voices', 'pad', 'bass', 'organ'].includes(part))
        // Count the beats spent a semitone away from a sounding pitch class.
        const clashes = (phrase: Tone[]) => {
          let total = 0
          for (const [, at, beats, pitch] of phrase) for (const [, start, length, note] of harmony) {
            if ([1, 11].includes(Math.abs(note - pitch) % 12)) total += Math.max(0, Math.min(at + beats, start + length) - Math.max(at, start))
          }
          return total
        }
        assert.ok(clashes(guest) < clashes(original), [host, mode, snake].join(' '))
        assert.equal(guest.length, original.length)
        guest.forEach(([part, at, beats, note, loud], i) => {
          const [p, start, length, pitch, v] = original[i]
          assert.deepEqual([part, at, beats, loud], [p, start, length, v])
          assert.ok(note >= 62 && note <= 79 && Math.abs(note - pitch) <= 2)
          if (i && at - guest[i - 1][1] < 4) {
            const step = note - guest[i - 1][3], written = pitch - original[i - 1][3]
            assert.equal(Math.sign(step), Math.sign(written))
            if (part === 'bow' && beats === 0.25) assert.equal(step, written)
          }
        })
      }
    }
  }
})

test('Azula’s bass and kick share the pulse and leave the middle section open', () => {
  const { combat } = dress(MANA.find('azula')!, fullAzula)
  const kicks = notes(combat, 'kit').filter(([, n]) => KIT[n] === 'rockKick').map(([at]) => at)
  assert.deepEqual(notes(combat, 'pick').map(([at]) => at), kicks)
  assert.deepEqual(kicks.filter(at => at < 4), [0, 1.5, 3])
  assert.ok(kicks.every(at => at < 64 || at >= 96))
  assert.ok(kicks.includes(96))
})

test('the erhu has a line of its own, bowed without a break, and nothing fast plays over it', () => {
  const t = dress(MANA.find('azula')!, fullAzula), bows = ['bow', 'climb', 'sink', 'flick']
  for (const m of modes) {
    assert.equal(notes(t[m], 'coil', 'shake').length, 0)
    for (const [bar, { bars }] of Object.entries(PHRASES)) {
      const from = Number(bar) * 4, to = from + bars * 4, line = t[m].filter(e => bows.includes(e[0]) && e[1] >= from && e[1] < to)
      assert.equal(line[0][1], from)
      // Notes the recordings reach, and at most a short breath between them.
      line.forEach((e, i) => { const next = line[i + 1]?.[1] ?? to; assert.ok(e[3] >= 62 && e[3] <= 79 && e[1] + e[2] <= next && next - e[1] - e[2] <= 0.25, `${m} at ${e[1]}`) })
      assert.equal(t[m].filter(e => ['run', 'rally', 'lead'].includes(e[0]) && e[1] < to && e[1] + e[2] > from).length, 0, `${m} from ${from}`)
    }
  }
})

test('Fire Nation keeps the horn calls and replaces the snake with a drum feature', () => {
  const fire = MANA.find('fire-nation')!, azula = MANA.find('azula')!
  assert.equal(fire.bpm, azula.bpm)
  assert.deepEqual(fire.pace, azula.pace)
  assert.ok(!castOf(fire).includes('shakuhachi'))
  for (const mode of modes) {
    assert.deepEqual(notes(fire[mode], 'lead', 'bass', 'organ'), notes(azula[mode], 'lead', 'bass', 'organ'))
    assert.equal(notes(fire[mode], 'coil', 'shake').length, 0)
    assert.ok(notes(fire[mode], 'drum').length > notes(azula[mode], 'drum').length)
    assert.ok(notes(fire[mode], 'drum').some(([at]) => at >= 64 && at < 96))
  }
})

test('Ozai frames the Fire Nation calls with a fanfare and a choral interlude', () => {
  const ozai = MANA.find('ozai')!, nation = MANA.find('fire-nation')!
  assert.ok(ozai.bpm < nation.bpm)
  assert.deepEqual(notes(ozai.idle, 'lead'), notes(ozai.combat, 'lead'))
  for (const name of castOf(ozai)) assert.ok(index[name], name)
  for (const mode of modes) {
    const tones = ozai[mode]
    assert.deepEqual(notes(tones, 'bass'), notes(nation[mode], 'bass'))
    const calls = notes(nation[mode], 'lead'), lead = notes(tones, 'lead')
    assert.ok(lead.length > calls.length)
    for (const [at, note] of calls) assert.ok(lead.some(([t, n]) => t === at && n === note))
    let end = 0
    for (const [part, at, beats, , loud] of tones) {
      assert.ok(ozai.band![mode][part]?.length && Number.isInteger(at * 8) && at >= 0 && beats > 0 && at + beats <= ozai.len && loud > 0 && loud <= 1)
      if (part === 'lead') { assert.ok(at >= end); end = at + beats }
    }
    const oath = tones.filter(([, at]) => at >= 64 && at < 80)
    assert.ok(notes(oath, 'voices').length)
    assert.equal(notes(oath, 'drum', 'timpani', 'lead').length, 0)
  }
})

test('every theme has a recorded player in every family and swaps only within families', () => {
  const ids = Object.keys(THEMES)
  const family = (name: string) => Object.keys(families).find(k => (families[k as keyof typeof families] as readonly string[]).includes(name))
  for (const id of ids) {
    for (const k of Object.keys(families) as (keyof typeof families)[]) {
      const name = rosters[id][k]
      assert.equal(family(name), k)
      assert.ok(index[name], name)
    }
    const solo = MANA.find(id)!
    for (const other of ids.filter(n => n !== id)) {
      const mixed = MANA.find(id + '+' + other)!
      for (const mode of modes) {
        assert.deepEqual(notes(mixed[mode], 'lead', 'leadB'), notes(solo[mode], 'lead', 'leadB'))
        const donor = MANA.find(other)![mode]
        const drums = donor.filter(([p]) => p === 'drum')
        if (other === 'sephiroth') {
          drums.push(...solo[mode].filter(([p, at]) => p === 'drum' && (at >= 48 && at < 56 || at >= 112 && at < 120)))
          drums.sort((a, b) => a[1] - b[1])
        }
        assert.deepEqual(mixed[mode].filter(([p]) => p === 'drum'), drums)
        for (const [part, players] of Object.entries(mixed.band![mode])) {
          const source = ['chant', 'descant', 'invocation'].includes(part) ? MANA.find('sephiroth')! : part === 'coil' || part === 'shake' ? MANA.find('azula')! : solo
          const before = source.band![mode][part] ?? source.band![mode].lead
          assert.deepEqual(players.map(p => family(p.of)), before.map(p => family(p.of)), id + '+' + other + ' ' + part)
        }
      }
    }
  }
  const versus = MANA.find('fire-nation+blue>fire-nation+black')!
  assert.deepEqual(versus.idle, MANA.find('fire-nation+blue')!.idle)
  assert.deepEqual(versus.combat, MANA.find('fire-nation+black')!.combat)
})

test('Sephiroth calls twice over a live pedal, with an orchestral return after each pair', () => {
  const track = MANA.find('sephiroth')!
  assert.deepEqual(track.pace, [76, 94])
  assert.equal(track.bpm, 172)
  for (const mode of modes) {
    assert.deepEqual(track.band![mode].invocation.map(p => p.of), ['choir', 'ooh'])
    const tones = track[mode]
    for (const [part, at, beats, note, loud] of tones) {
      assert.ok(track.band![mode][part]?.length && Number.isInteger(at * 8) && at >= 0 && beats > 0 && at + beats <= track.len && Number.isFinite(note) && loud > 0 && loud <= 1)
    }
    const calls = tones.filter(([part]) => part === 'invocation')
    assert.deepEqual([...new Set(calls.map(([, at]) => at))], [48, 52, 112, 116].flatMap(at => [at + 0.25, at + 1.25, at + 2]))
    for (const start of [48, 112]) {
      const bar = (at: number) => tones.filter(([, t]) => t >= at && t < at + 4)
      assert.deepEqual(bar(start).map(([p, t, , n]) => [p, t + 4, n]), bar(start + 4).map(([p, t, , n]) => [p, t, n]))
      assert.deepEqual([...new Set(bar(start).map(([p]) => p))], ['bass', 'pad', 'toll', 'invocation', 'timpani'])
      for (const at of [start - 4, start + 8]) assert.ok(bar(at).some(([p]) => p === 'lead'))
    }
  }
})

test('Sephiroth brings one softer chorus in any guest slot and only on his side of combat', () => {
  const solo = MANA.find('sephiroth')!
  for (const id of ['white+sephiroth', 'azula+blue+sephiroth', 'ozai>ozai+sephiroth', 'red+sephiroth>red+blue', 'sephiroth+azula']) {
    const track = MANA.find(id)!
    const [idle, combat = idle] = id.split('>')
    for (const mode of modes) {
      const present = (mode === 'idle' ? idle : combat).split('+').includes('sephiroth')
      const rhythm = (tones: Tone[]) => tones.filter(([p]) => ['chant', 'descant', 'invocation'].includes(p)).map(t => t.slice(0, 2))
      assert.deepEqual(rhythm(track[mode]), present ? rhythm(solo[mode]) : [], id)
      if (present && track.tune !== 'sephiroth') assert.ok(track.band![mode].chant[0].loud < solo.band![mode].chant[0].loud)
    }
  }
})

test('each guest call keeps its intervals and lands on the host chord', () => {
  for (const id of Object.keys(THEMES).filter(id => id !== 'sephiroth')) {
    const mixed = MANA.find(id + '+sephiroth')!
    for (const mode of modes) for (const start of [48, 52, 112, 116]) {
      const bar = mixed[mode].filter(([, t]) => t >= start && t < start + 4)
      const pitches = bar.filter(([p]) => p === 'invocation').map(t => t[3])
      const landing = pitches[2]
      assert.deepEqual(pitches, [landing + 2, landing + 5, landing])
      assert.ok(mixed[mode].some(([p, t, d, n]) => ['bass', 'pad', 'organ'].includes(p) && t <= start && t + d > start && n % 12 === landing % 12), id)
    }
  }
})

test('combat and mixed choir notes glide into the next pitch, leaving solo calm articulated', () => {
  const solo = MANA.find('sephiroth')!
  assert.equal(solo.band!.idle.invocation[0].glides, undefined)
  assert.equal(solo.idle.find(([p]) => p === 'invocation')![2], 0.625)
  for (const id of ['sephiroth', 'white+sephiroth', 'sephiroth+blue', 'azula+red+sephiroth']) {
    const track = MANA.find(id)!
    for (const mode of modes) {
      if (id === 'sephiroth' && mode === 'idle') continue
      for (const parts of [['chant', 'invocation'], ['descant']]) {
        const line = track[mode].filter(([p]) => parts.includes(p))
        for (const [part, at, beats, pitch] of line) {
          const next = line.find(([, t]) => t > at)
          if (!next || next[1] - at > 3) continue
          assert.equal(at + beats, next[1])
          for (const player of track.band![mode][part]) {
            assert.equal((pitch + player.glides!.get(at)!) % 12, next[3] % 12)
          }
        }
      }
    }
  }
})

test('a visiting choir leaves the host at full volume through both calls', () => {
  for (const mode of modes) {
    const host = MANA.find('white')![mode]
    const mix = MANA.find('white+sephiroth')![mode]
    const backing = (tones: Tone[]) => tones.filter(([p, at]) =>
      !['chant', 'descant', 'invocation'].includes(p) && (at >= 48 && at < 56 || at >= 112 && at < 120))
    assert.deepEqual(backing(mix), backing(host))
  }
})
