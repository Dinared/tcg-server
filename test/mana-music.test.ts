import assert from 'node:assert/strict'
import { readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { families, rosters } from '../client/src/manaInstruments.ts'
import { THEMES, COLORS, MANA, sharesOf, themeFor, trackNamed, tuneOf } from '../client/src/manaThemes.ts'
import { Medley, MESH, Score, type Tone, type Track } from '../client/src/music.ts'
import { castOf, KIT } from '../client/src/orchestra.ts'
import { chordsOf } from '../client/src/themes.ts'

const names = Object.keys(COLORS), modes = ['idle', 'combat'] as const
const pairs = names.flatMap(a => names.filter(b => b !== a).map(b => `${a}+${b}`)), more = ['white+blue+black', 'red+green+white+blue', 'white+blue+black+red+green', names.join('+')]
const folder = join(import.meta.dirname, '../client/public/orchestra'), index = JSON.parse(readFileSync(join(folder, 'index.json'), 'utf8')) as Record<string, { names?: string[] }>
const notes = (a: Tone[], ...parts: string[]) => a.filter(e => parts.includes(e[0])).map(e => [e[1], e[3]])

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
  const cast = new Set([...names, 'azula'].flatMap(n => castOf(MANA.find(n) as Track))); assert.deepEqual([...cast].sort(), Object.keys(index).sort()); for (const n of cast) assert.ok(statSync(join(folder, `${n}.mp3`)).size > 1000, n); assert.deepEqual([...index.drums.names!].sort(), [...KIT].sort())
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
        assert.deepEqual(notes(mixed[mode], 'drum'), notes(MANA.find(other)![mode], 'drum'))
        for (const [part, players] of Object.entries(mixed.band![mode])) {
          const before = solo.band![mode][part] ?? solo.band![mode].lead
          assert.deepEqual(players.map(p => family(p.of)), before.map(p => family(p.of)), id + '+' + other + ' ' + part)
        }
      }
    }
  }
  const versus = MANA.find('fire-nation+blue>fire-nation+black')!
  assert.deepEqual(versus.idle, MANA.find('fire-nation+blue')!.idle)
  assert.deepEqual(versus.combat, MANA.find('fire-nation+black')!.combat)
})
