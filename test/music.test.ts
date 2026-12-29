import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { AFTER, FAST, FULL, Medley, MESH, mood, Score, type Tone, type Track } from '../client/src/music.ts'
import { chordsOf, NEUTRAL, OWN, read, themeAgainst, themeFor, themeOf, THEMES, trackNamed, trackOf, tuneOf } from '../client/src/themes.ts'
import { Music } from '../server/music.ts'
import { ACTIVE, BENCH, table } from './course.ts'
import { readOurs } from '../server/ours.ts'
import { parseProfile } from '../server/rooms.ts'
import { typesOf } from '../server/themes.ts'
import { seats, toTable } from '../shared/layout.ts'
import type { CardView } from '../shared/types.ts'
import { TABLE } from '../shared/zones.ts'

const every = (part: string, len: number): Tone[] => Array.from({ length: len }, (_, i): Tone => [part, i, 1, 60, 1])
const track = (len = 8): Track => ({ len, bpm: 120, idle: every('lead2', len), combat: every('bass', len) })
/** Goes on for some beats, and gives each part that was heard with how loud it was at last, and the speed. */
function hear(s: Score | Medley, beats: number) {
  const loud: Record<string, number> = {}; let bpm = 0, n = 0
  for (let i = 0; i < beats * 8; i++) { const k = s.step(); bpm = 'bpm' in k ? k.bpm : 60 / k.second; n += k.sounds.length; for (const { tone } of k.sounds) loud[tone[0]] = tone[4] }
  return { loud, bpm, n }
}

test('every tone of a track is played once, and it begins again', () => {
  const s = new Score(track(8)), at: number[] = []; for (let i = 0; i < 8 * 8 * 2; i++) at.push(...s.step().sounds.map(q => q.tone[1]))
  assert.deepEqual(at, [0, 1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 3, 4, 5, 6, 7])
})
test('calm music flows into the fight at once and in the same place, with both heard meanwhile', () => {
  const s = new Score(track(400)); const calm = hear(s, 5); assert.deepEqual(calm.loud, { lead2: 1 }); s.fighting = true
  const soon = hear(s, 2); assert.equal(s.beat, 7); assert.ok(soon.loud.lead2 > 0.3 && soon.loud.lead2 < 1 && soon.loud.bass > 0.1 && soon.loud.bass < 1); assert.ok(soon.bpm > calm.bpm && soon.bpm < 120)
  hear(s, 3); assert.deepEqual(hear(s, 40), { loud: { bass: 1 }, bpm: 120, n: 40 }); s.fighting = false; const back = hear(s, 4); assert.ok(back.loud.lead2 > 0 && back.loud.bass > 0); hear(s, 5); assert.deepEqual(hear(s, 1).loud, { lead2: 1 })
})
test('an attack that ends the turn at once is still heard for a while', () => {
  const s = new Score(track(400)); s.attack(); assert.equal(s.over, false); hear(s, AFTER - 1); assert.deepEqual([s.mix, s.over], [1, false]); hear(s, 1); assert.equal(s.over, true); hear(s, 9); assert.equal(s.mix, 0)
})
test('calm music begins at about 99 beats a minute and gets faster with what is on the field, the first cards most', () => {
  for (const t of [...Object.values(THEMES), ...Object.values(OWN)]) { const { bpm } = hear(new Score({ ...track(), bpm: t.bpm }), 1); assert.ok(bpm >= 92 && bpm <= 107, `${t.name} ${bpm}`) }
  const at = (n: number) => { const s = new Score({ ...track(400), bpm: 164 }); s.heat = n / FULL; return hear(s, 1).bpm }; assert.equal(Math.round(at(0)), 99); assert.ok(at(2) - at(0) > 1.5 * (at(FULL) - at(FULL - 2))); assert.ok(Math.abs(at(FULL) - 164 * FAST) < 0.01)
  const s = new Score({ ...track(400), bpm: 164 }); hear(s, 1); s.heat = 1; const soon = hear(s, 4).bpm; assert.ok(soon > 100 && soon < 140, `not in one go: ${soon}`)
})
test('one more instrument while a Pokemon is close to being beaten, in both versions', () => {
  const s = new Score(track(400)); assert.equal(hear(s, 8).loud.alarm, undefined); s.low = true; hear(s, 4); const calm = hear(s, 4); assert.ok(calm.loud.alarm > 0); s.fighting = true; hear(s, 4); assert.ok(hear(s, 4).n > calm.n); s.low = false; hear(s, 4); assert.equal(hear(s, 8).loud.alarm, undefined)
})
test('one theme turns into another on the same beat: drums and chords first, the melody last', () => {
  const voices = (n: number): Track => { const all = ['lead2', 'harm2', 'bass2', 'k'].flatMap(p => every(p, 32).map((e): Tone => [e[0], e[1], e[2], n, 1])); return { len: 32, bpm: 120 + n, idle: all, combat: every('bass', 32) } }
  const a = voices(40), b = voices(80), m = new Medley(); m.cross(a); hear(m, 20); assert.equal(m.busy, false); const at = m.now!.beat % 4, before = hear(m, 1).bpm
  const seen = new Map<string, number>(); m.cross(b); assert.equal(m.busy, true); assert.equal(m.now!.beat % 4, (at + 1) % 4, 'in the same place of the bar')
  let last = before, n = 0; while (m.busy) { n++; const k = m.step(); assert.ok(Math.abs(60 / k.second - last) < 3, 'the speed never jumps'); last = 60 / k.second; for (const q of k.sounds) { const x = `${q.tone[0]} ${q.tone[3]}`; if (!seen.has(x)) seen.set(x, n) } }
  const first = (x: string) => seen.get(x) ?? -1; for (const p of ['lead2', 'harm2', 'bass2', 'k']) assert.ok(first(`${p} 40`) >= 0 && first(`${p} 80`) >= 0, p)
  assert.ok(first('k 80') < first('bass2 80') && first('harm2 80') < first('lead2 80') && first('bass2 80') <= first('lead2 80')); assert.equal(m.now!.beat, 0, 'its beginning comes right after')
  assert.ok(m.step().sounds.every(q => q.track === b)); m.cross(null); hear(m, MESH); assert.equal(hear(m, 8).n, 0)
})
test('the Active Pokemon gives the melody and the bench the rest, the most common type first', () => {
  const rules = readOurs(join(import.meta.dirname, '../plugins')).get('pokemon')!.themes!, card = (Type: string) => ({ plugin: 'pokemon', name: 'X', set: '', faces: [], fields: { Type } })
  const of = (front: string | null, ...bench: string[]) => { const l = typesOf(rules, front === null ? undefined : card(front), bench.map(card)); return l.length ? themeFor(l) : '' }
  assert.equal(of('Fire'), 'fire'); assert.equal(of('Fire', 'Fire', 'Fire'), 'fire'); assert.equal(of('Fire', 'Water'), 'fire+water'); assert.equal(of('Fire', 'Water', 'Water', 'Fire'), 'fire+water+fire', 'however few it is on the field'); assert.equal(of('Water', 'Fire', 'Fire'), 'water+fire')
  assert.equal(of('Fire', 'Metal', 'Grass', 'Water', 'Water', 'Psychic'), 'fire+water+grass+psychic', 'three of the bench at most'); assert.equal(of('Fire/Metal', 'Water/Grass', 'Grass'), 'fire+grass+water'); assert.equal(of('', 'Water'), 'water'); assert.equal(of(null, 'Water'), '')
})
test('some Pokemon have themes of their own, which go on when they evolve', () => {
  const rules = readOurs(join(import.meta.dirname, '../plugins')).get('pokemon')!.themes!, card = (name: string, Type = 'Grass') => ({ plugin: 'pokemon', name, set: '', faces: [], fields: { Type } }), of = (...names: string[]) => { const [front, ...bench] = names.map(n => card(n)); return typesOf(rules, front, bench).join() }
  assert.deepEqual(rules.names, Object.keys(OWN)); for (const [n, own] of [['Caterpie (RCL)', 'caterpie'], ['Butterfree VMAX (DAA)', 'butterfree'], ['Venomoth-GX (UNM)', 'venomoth'], ["Sabrina's Venonat (G1)", 'venonat'], ['Cascoon (RS)', 'grass'], ['Dustox (RS)', 'grass']]) assert.equal(of(n), own)
  assert.equal(of('Oddish', 'Metapod', 'Metapod', 'Oddish'), 'grass,metapod,grass', 'on the bench as well')
  for (const [id, t] of Object.entries(OWN)) { const first = OWN[t.line!]; assert.deepEqual([t.key, t.scale, t.a.chords, t.b.chords, t.c.chords], [first.key, first.scale, first.a.chords, first.b.chords, first.c.chords], id); assert.notEqual(t === first ? '' : t.a.tune, first.a.tune) }
  assert.equal(tuneOf('caterpie'), tuneOf('butterfree+fire')); assert.notEqual(tuneOf('caterpie'), tuneOf('venonat')); assert.notEqual(tuneOf('caterpie'), tuneOf('grass'))
})
test('with another bench the melody goes on where it was, also in a fight', () => {
  const made = (id: string): Track => ({ ...trackOf(themeOf(id)!), tune: tuneOf(id) }), a = made('fire'), b = made('fire+water'), m = new Medley(); m.cross(a); hear(m, 20); m.now!.fighting = true; hear(m, 5); const { beat } = m.now!
  m.cross(b); assert.deepEqual([m.now!.beat, m.now!.mix, m.now!.fighting], [beat, 1, true]); const loud = new Map<number, number>(); while (m.busy) for (const { tone } of m.step().sounds) if (tone[0] === 'lead') loud.set(tone[1], (loud.get(tone[1]) ?? 0) + tone[4])
  assert.ok(loud.size > 4); for (const v of loud.values()) assert.ok(Math.abs(v - 0.95) < 0.04, `as loud as before: ${v}`); assert.ok(m.step().sounds.every(s => s.track === b)); assert.equal(m.goesOn(made('water+fire')), false)
})
test('the melody of a mix is that of the first theme, and the others share out how it is played', () => {
  const { fire, water, metal, psychic } = THEMES, two = themeOf('fire+water')!, three = themeOf('fire+water+metal')!, four = themeOf('fire+water+metal+psychic')!
  for (const t of [two, three, four]) assert.deepEqual([t.a, t.b, t.c, t.key, t.scale, t.bpm, t.drums], [fire.a, fire.b, fire.c, fire.key, fire.scale, water.bpm, water.drums])
  assert.deepEqual([two.bass, two.harm, three.bass, three.harm, four.bass, four.harm], [water.bass, water.harm, metal.bass, metal.harm, metal.bass, psychic.harm]); assert.equal(themeOf('water+fire')!.a, water.a); assert.equal(themeOf('fire')!.bass, fire.bass); assert.equal(themeOf('fire+nothing'), null); assert.equal(tuneOf('fire+water'), 'fire')
  // That can be heard in the calm version too, not only in a fight.
  const has = (id: string, part: string) => trackOf(themeOf(id)!).idle.filter(e => part.split(' ').includes(e[0])).map(e => [e[0], e[1], e[3]]); for (const p of ['bass2', 'k r h']) assert.notDeepEqual(has('water+darkness', p), has('water', p), p); assert.deepEqual(has('water+darkness', 'lead2'), has('water', 'lead2'))
})
test('in a fight the opponents give all but the melody, and the calm version stays that of the player', () => {
  assert.equal(themeAgainst(['fire', 'water'], ['metal']), 'fire+water>fire+metal'); assert.equal(themeAgainst(['fire', 'water'], ['fire']), 'fire+water>fire'); assert.equal(themeAgainst(['fire', 'water'], []), 'fire+water'); assert.equal(themeAgainst(['fire', 'water'], ['water', 'water']), 'fire+water')
  assert.equal(themeAgainst(['fire'], ['metal', 'grass', 'metal', 'water', 'psychic']), 'fire>fire+metal+grass+water', 'three opponents at most')
  const k = trackNamed('fire+water>fire+metal')!, calm = trackOf(themeOf('fire+water')!), fight = trackOf(themeOf('fire+metal')!); assert.deepEqual([k.idle, k.combat, k.bpm, k.duty, k.warm], [calm.idle, fight.combat, fight.bpm, fight.duty, fight.warm]); assert.deepEqual(k.calm, { bpm: calm.bpm, duty: calm.duty, warm: calm.warm })
  assert.equal(k.tune, 'fire'); assert.equal(tuneOf('butterfree>butterfree+metal'), tuneOf('caterpie')); assert.equal(trackNamed('fire>nothing'), null); assert.deepEqual(trackNamed('fire'), { ...trackOf(THEMES.fire), tune: 'fire' })
  // A slow opponent never makes the fight slower than the calm version.
  const s = new Score({ ...track(400), bpm: 138, calm: { bpm: 180 } }); s.heat = 1; const before = hear(s, 1).bpm; s.fighting = true; assert.ok(before < 138 && hear(s, 8).bpm === 138)
})
test('Energy and evolutions of everybody count, and only the Active Pokemon of the turn can be close to being beaten', () => {
  const ours = readOurs(join(import.meta.dirname, '../plugins')).get('pokemon')!, all = seats(2), slot = (k: string) => ours.slots.find(q => q.key === k)!.at
  const card = (id: string, holder: number, kind: string, at: string, more: Partial<CardView> = {}): CardView => ({ id, owner: holder, holder, zone: TABLE, index: 0, faceUp: true, ...toTable(all[holder], slot(at)[0], slot(at)[1]), turn: 0, counters: {}, note: '', hover: false, still: false, on: null, front: { url: '', name: id, text: '', kind, ...(kind === 'energy' ? {} : { vitals: { health: '90' } }) }, back: null, ...more })
  const views = [card('a', 0, 'evolution', 'active', { counters: { white: 5 } }), card('b', 1, 'pokemon', 'active', { counters: { white: 6 } }), card('c', 0, 'pokemon', 'bench', { counters: { white: 8 } }), card('e', 1, 'energy', 'active', { on: 'b' }), card('loose', 1, 'energy', 'bench')]
  assert.deepEqual(mood(ours, views, 0, all[0]), { heat: 2 / FULL, low: false }); assert.equal(mood(ours, views, 1, all[1]).low, true); assert.equal(mood(ours, [], 0, all[0]).heat, 0)
  assert.equal(mood(ours, Array.from({ length: 40 }, (_, i) => card(`e${i}`, 0, 'energy', 'active', { on: 'a' })), 0, all[0]).heat, 1)
})
test('there is a theme for each type, and all bars are whole and in time', () => {
  assert.deepEqual(Object.keys(THEMES), ['grass', 'fire', 'water', 'lightning', 'psychic', 'fighting', 'darkness', 'metal', 'fairy', 'dragon', 'colorless'])
  for (const [id, t] of [...Object.entries(THEMES), ...Object.entries(OWN), [NEUTRAL, themeOf(NEUTRAL)!] as const]) {
    for (const p of [t.a, t.b, t.c]) assert.deepEqual([p.tune.split('|').length, chordsOf(t, p).length], [8, 8], id)
    const k = trackOf(t); assert.equal(k.len, 128); for (const e of [...k.idle, ...k.combat]) assert.ok(e[1] >= 0 && e[1] + e[2] <= k.len + 0.01 && e[2] > 0 && Number.isFinite(e[3]) && e[4] > 0 && e[4] <= 1, `${id} ${e}`)
    // It is the same tune, note for note.
    const tune = (a: Tone[], part: string) => a.filter(e => e[0] === part).map(e => [e[1], e[3]]); assert.deepEqual(tune(k.idle, 'lead2'), tune(k.combat, 'lead')); assert.ok(id === NEUTRAL || k.combat.length > k.idle.length * 1.3, `${id} is not much busier in a fight`)
  }
  assert.throws(() => read(THEMES.fire, { chords: '1', tune: '1 2 3' }), /has 3 eighths/)
})
test('the table is told the types of Pokemon in play once they are seen', t => {
  const CARDS = { Ember: { Stage: 'Basic', HP: '90', Type: 'Fire' }, Drop: { Stage: 'Basic', HP: '60', Type: 'Water' }, 'Fire Energy': { Stage: 'Energy' } }, g = table(t, 'pokemon', ['Draw', 'Play', 'Attack', 'Checkup'], undefined, undefined, CARDS), { all: [a], room, load, put } = g, types = () => room.game.info().types
  load(a, { Ember: 20, Drop: 20 }); a.do({ do: 'draw', n: 40 }); assert.deepEqual(types(), {}); put(a, 'Ember', ...ACTIVE); assert.deepEqual(types(), {}, 'it lies face down')
  put(a, 'Drop', ...BENCH, true); assert.deepEqual(types(), { 0: [] }, 'none is Active'); a.do({ do: 'flip', ids: [room.game.data.table[0].id] }); assert.deepEqual(types(), { 0: ['fire', 'water'] }); a.do({ do: 'hide' }); assert.deepEqual(types(), {})
})
test('a theme is part of who you are, if it looks like one', () => {
  const p = (theme: unknown) => parseProfile({ name: 'Ann', color: '#112233', theme })?.theme; assert.deepEqual([p('fire'), p('host-my_song'), p('../x'), p(5), p(undefined)], ['fire', 'host-my_song', undefined, undefined, undefined])
})
test('only tracks of the folder are given out', t => {
  const dir = mkdtempSync(join(tmpdir(), 'music-')); t.after(() => rmSync(dir, { recursive: true })); mkdirSync(join(dir, 'pokemon')); for (const f of ['b.json', 'a.json', 'notes.txt']) writeFileSync(join(dir, 'pokemon', f), '{}'); writeFileSync(join(dir, 'secret.json'), '{}')
  const m = new Music(dir); assert.deepEqual(m.names('pokemon'), ['a', 'b']); assert.equal(m.path('pokemon', 'a'), join(dir, 'pokemon', 'a.json'))
  assert.deepEqual([m.path('pokemon', '../secret'), m.path('..', 'secret'), m.path('pokemon', 'c'), m.names('magic').length], [null, null, null, 0])
})
