"""Records the instruments for the music of Magic from a SoundFont, note by note, into client/public/orchestra:

    python3 tools/orchestra.py [/usr/share/soundfonts/FluidR3_GM.sf2] [shakuhachi folder] [drawbar folder] [--erhu=folder] [--vcsl=folder] [--only=name,name]

It needs fluidsynth, ffmpeg and numpy. Each instrument becomes one file with its notes one after the other, each in a place of the same length,
and index.json says which notes those are. The browser plays the notes between them by playing the nearest one faster or slower.
FluidR3 is by Frank Wen, under the MIT license, which is kept next to the files. --only leaves all other files as they are.
The erhu is github.com/sfzinstruments/aliexpress-erhu, and the gong and the zither (a dan tranh) are from github.com/sgossner/VCSL, both CC0.
"""
import json, os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'client', 'public', 'orchestra')
ARGS = [a for a in sys.argv[1:] if not a.startswith('--')]
FLAGS = dict(a[2:].split('=', 1) for a in sys.argv[1:] if a.startswith('--'))
FONT = ARGS[0] if ARGS else '/usr/share/soundfonts/FluidR3_GM.sf2'
RATE = 44100
# Bank, program, lowest and highest note, steps between notes, seconds of each.
HELD, STRUCK = 3.8, 2.2
TUNED = {
    'piano': (0, 0, 28, 88, 4, STRUCK), 'viola': (0, 41, 48, 76, 4, HELD),
    'piccolo': (0, 72, 72, 96, 4, HELD), 'xylophone': (0, 13, 60, 92, 4, 1.2),
    'violin': (0, 40, 55, 91, 4, HELD), 'cello': (0, 42, 36, 72, 4, HELD), 'strings': (0, 48, 36, 88, 4, HELD), 'slow': (0, 49, 48, 76, 4, HELD), 'tremolo': (0, 44, 48, 76, 4, HELD),
    'contrabass': (0, 43, 28, 48, 4, HELD), 'pizzicato': (0, 45, 36, 84, 4, 1.2), 'harp': (0, 46, 40, 92, 4, STRUCK), 'timpani': (0, 47, 38, 53, 3, 2.0), 'choir': (0, 52, 48, 80, 4, HELD), 'ooh': (0, 53, 48, 80, 4, HELD),
    'trumpet': (0, 56, 55, 87, 4, HELD), 'trombone': (0, 57, 34, 66, 4, HELD), 'horn': (0, 60, 40, 76, 4, HELD), 'brass': (0, 61, 40, 80, 4, HELD),
    'oboe': (0, 68, 60, 88, 4, HELD), 'bassoon': (0, 70, 34, 62, 4, HELD), 'clarinet': (0, 71, 50, 86, 4, HELD), 'flute': (0, 73, 60, 92, 4, HELD), 'panflute': (0, 75, 60, 90, 4, HELD), 'whistle': (0, 78, 64, 92, 4, HELD),
    'fiddle': (0, 110, 55, 91, 4, HELD), 'organ': (0, 19, 36, 76, 4, HELD), 'celesta': (0, 8, 60, 96, 4, STRUCK), 'glockenspiel': (0, 9, 72, 100, 4, 1.8), 'bells': (0, 14, 55, 79, 4, HELD),
    'vibraphone': (0, 11, 53, 89, 4, HELD), 'marimba': (0, 12, 45, 89, 4, 1.0), 'kalimba': (0, 108, 52, 92, 4, 1.2), 'dulcimer': (0, 15, 48, 88, 4, 1.8), 'guitar': (0, 24, 40, 84, 4, STRUCK), 'steel': (0, 25, 40, 84, 4, STRUCK),
    'overdrive': (0, 29, 40, 80, 4, HELD), 'palm': (0, 28, 36, 64, 4, 0.9), 'bass': (0, 32, 28, 52, 4, STRUCK), 'fingered': (0, 33, 28, 52, 4, STRUCK), 'glass': (0, 92, 48, 84, 4, HELD), 'halo': (0, 94, 48, 76, 4, HELD),
    'shamisen': (0, 106, 48, 84, 4, 1.2), 'tuba': (0, 58, 28, 52, 4, HELD), 'englishHorn': (0, 69, 54, 78, 4, HELD), 'sine': (8, 80, 28, 44, 4, HELD), 'saw': (0, 81, 40, 64, 4, HELD),
}
# Short notes of instruments that swell slowly: these begin where the bow already sounds.
SHORT = {'stringsShort': 'strings', 'celloShort': 'cello', 'contrabassShort': 'contrabass'}
# Drums: places of their own in one file. Bank, program, note.
DRUMS = {
    'boom': (8, 116, 48), 'taiko': (0, 116, 48), 'taikoHigh': (0, 116, 60), 'kick': (128, 48, 36), 'snare': (128, 48, 38), 'crash': (128, 48, 49), 'cymbal': (128, 48, 59), 'ride': (128, 48, 51),
    'tomLow': (128, 0, 43), 'tom': (128, 0, 47), 'rockKick': (128, 16, 36), 'rockSnare': (128, 16, 38), 'rim': (128, 0, 37),
    'tambourine': (128, 0, 54), 'shaker': (128, 0, 82), 'conga': (128, 0, 64), 'bongo': (128, 0, 60), 'bongoLow': (128, 0, 61),
    'block': (128, 0, 77), 'blockHigh': (128, 0, 76), 'claves': (128, 0, 75), 'triangle': (128, 0, 81), 'triangleShut': (128, 0, 80), 'cowbell': (128, 0, 56),
    'timbale': (128, 0, 65), 'timbaleLow': (128, 0, 66),
}

def var(n):
    out = [n & 127]
    while n := n >> 7: out.insert(0, n & 127 | 128)
    return bytes(out)

def perform(notes, hold, slot):
    """What a SoundFont makes of notes, given as bank, program and note. One beat of the file is one second."""
    events, wait = b'\0\xff\x51\x03\x0f\x42\x40', 0
    for bank, program, note in notes:
        ch = 9 if bank == 128 else 0
        events += var(wait) + bytes([0xB0 | ch, 0, 0 if bank == 128 else bank]) + b'\0' + bytes([0xC0 | ch, program]) + var(50) + bytes([0x90 | ch, note, 104]) + var(int(hold * 1000)) + bytes([0x80 | ch, note, 0]); wait = int(slot * 1000) - 50 - int(hold * 1000)
    events += var(3000) + b'\xff\x2f\0'
    with tempfile.TemporaryDirectory() as d:
        mid, raw = os.path.join(d, 'a.mid'), os.path.join(d, 'a.raw')
        with open(mid, 'wb') as f: f.write(b'MThd\0\0\0\6\0\0\0\1\x03\xe8' + b'MTrk' + len(events).to_bytes(4, 'big') + events)
        subprocess.run(['fluidsynth', '-ni', '-q', '-R0', '-C0', '-g', '0.5', '-r', str(RATE), '-o', 'synth.midi-bank-select=gs', '-O', 'float', '-T', 'raw', '-F', raw, FONT, mid], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        a = np.fromfile(raw, dtype=np.float32).reshape(-1, 2).mean(axis=1)
    n = int(slot * RATE); return [a[i * n:(i + 1) * n] for i in range(len(notes))]

def cut(a, seconds, level, held, begins=0.02):
    """From where the sound begins, as loud as the others, and faded out at the end."""
    peak = np.abs(a).max(); assert peak > 1e-4, 'nothing sounds'
    a = a[max(0, int(np.argmax(np.abs(a) > peak * begins)) - 40):][:int(seconds * RATE)].copy()
    part = a[int(0.3 * RATE):int(1.8 * RATE)] if held else a[:int(0.4 * RATE)]
    a *= min(level / np.sqrt(np.mean(part ** 2)), 0.89 / np.abs(a).max())
    k = min(len(a), int(0.12 * RATE)); a[-k:] *= np.linspace(1, 0, k); return a

def write(name, notes, slot):
    n = int(slot * RATE); all = np.zeros(n * len(notes) + RATE // 4, dtype=np.float32)
    for i, a in enumerate(notes): all[i * n:i * n + len(a)] = a
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', '72k', os.path.join(OUT, name + '.mp3')], input=all.tobytes(), check=True)

# Sustained vowels with short consonant attacks. Each singer has slightly
# different formants and vibrato, and the score controls the vowel length.
VOWELS = {'seh': (550, 1850, 2550), 'fee': (300, 2250, 3000), 'roh': (500, 900, 2450)}

def syllable(name, note):
    rng = np.random.default_rng(note)
    t = np.arange(int(RATE * 1.9)) / RATE
    f = 440 * 2 ** ((note - 69) / 12)
    voices = np.zeros_like(t)
    for detune in [-0.006, -0.002, 0.002, 0.006]:
        phase = 2 * np.pi * f * ((1 + detune) * t + 0.00012 * np.sin(2 * np.pi * rng.uniform(4, 6) * t))
        centers = np.array(VOWELS[name]) * rng.uniform(0.97, 1.06)
        for k in range(1, int(4200 / f)):
            peaks = 1 / (1 + ((k * f - centers) / [90, 125, 155]) ** 2)
            voices += (peaks @ [1, 0.58, 0.32]) * np.sin(k * phase + rng.uniform(0, 6.28)) / k ** 0.55
    voices *= np.clip((t - 0.045) / 0.035, 0, 1) * 0.14 / np.std(voices)
    noise = rng.normal(size=len(t))
    if name == 'seh': noise = np.diff(noise, prepend=0)
    if name == 'roh': noise = 0.8 * np.sin(2 * np.pi * f * 0.93 * t) * np.sin(2 * np.pi * 17 * t)
    voices += noise * 0.065 * np.clip(np.minimum(t, 0.085 - t) / 0.025, 0, 1)
    return cut(voices, 1.9, 0.14, True)

def record(name):
    """One file, and what index.json says about it."""
    if name in VOWELS:
        notes = [syllable(name, n) for n in range(44, 77, 4)]
        write(name, notes, 2)
        return {'low': 44, 'by': 4, 'n': len(notes), 'slot': 2}
    if name == 'drums':
        write(name, [cut(a, 2.2, 0.2, False) for a in perform(list(DRUMS.values()), 1.5, 4)], 2.3); return {'names': list(DRUMS), 'slot': 2.3}
    bank, program, low, high, by, seconds = TUNED[SHORT.get(name, name)]; notes, begins = list(range(low, high + 1, by)), 0.02
    if name in SHORT: seconds, begins = 1.0, 0.45
    slot = seconds + 0.1
    write(name, [cut(a, seconds, 0.14, seconds == HELD, begins) for a in perform([(bank, program, n) for n in notes], seconds + 0.2, seconds + 1.4)], slot); return {'low': low, 'by': by, 'n': len(notes), 'slot': slot}

def sample_bank(name, folder, keys, low, skip=0):
    """Optional FluidR3_GM folders from gleitz/midi-js-soundfonts. Keep the checked-in banks if omitted."""
    if folder:
        notes = []
        for key in keys:
            raw = subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', os.path.join(folder, key + '.mp3'),
                                           '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'])
            notes.append(cut(np.frombuffer(raw, dtype=np.float32)[int(skip * RATE):], 2.5, 0.14, name == 'drawbar'))
        write(name, notes, 2.6)
    return {'low': low, 'by': 1, 'n': len(keys), 'slot': 2.6}

def decoded(path, tune=1.0):
    """A recording, played faster or slower by `tune`."""
    return np.frombuffer(subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', path, '-ac', '1', '-af', f'aresample={RATE},asetrate={round(RATE * tune)},aresample={RATE}', '-f', 'f32le', '-']), dtype=np.float32)

NOTES = 'c db d eb e f gb g ab a bb b'.split()
# The cleanest take of each note from D4 on: the bow scratches in many of them. "st" is played nearer the neck.
TAKES = 'sus2 sus1 sus2 sus1 sus1 sus1 sus2 sus2 sus2 sus1 sus2 st2 sus1 st2 st1 st1 st2 st2'.split()

def purity(a, note):
    """How much of the sound is the note, from 0 to 1, for each 1024 samples: how well it repeats after one period."""
    period, w = RATE / (440 * 2 ** ((note - 69) / 12)), 2048; out = []
    for s in range(0, len(a) - w - int(period * 1.05) - 2, 1024):
        x = a[s:s + w]; out.append(max(float(np.dot(x, y) / np.sqrt(np.dot(x, x) * np.dot(y, y) + 1e-12)) for y in (a[s + l:s + l + w] for l in range(int(period * 0.95), int(period * 1.05) + 2))))
    return np.array(out)

def tuned(a, note):
    """Played a little faster or slower, so that it is in tune. Eight periods at once tell the pitch closely."""
    period, w = RATE / (440 * 2 ** ((note - 69) / 12)), 8192; lags = range(int(period * 8 * 0.965), int(period * 8 * 1.035) + 2); found = []
    for s in range(int(0.1 * RATE), len(a) - w - lags[-1], 4096): found.append(lags[int(np.argmax([float(np.dot(a[s:s + w], a[s + l:s + l + w])) for l in lags]))])
    at = np.arange(0, len(a) - 1, np.median(found) / (period * 8)); return np.interp(at, np.arange(len(a)), a).astype(np.float32)

def bowed(a, note, seconds):
    """A held note from where the bow has caught the string, made longer from its own middle where it is too short."""
    a = a[int(np.argmax(np.abs(a) > np.abs(a).max() * 0.05)):]; clean = purity(a, note) > 0.95
    begin = next((i for i in range(int(0.6 * RATE / 1024)) if clean[i:i + 6].all()), int(0.35 * RATE / 1024)) * 1024
    a = a[begin:]; level = np.sqrt(np.convolve(a ** 2, np.ones(4096) / 4096, 'same')); end = np.nonzero(level > level.max() * 0.45)[0][-1]
    # The strokes swell and fade unevenly. The score has its own loudness for each note.
    a = tuned(a[:end] / np.maximum(level[:end], level.max() * 0.2) ** 0.8, note)
    n, k, one = int(seconds * RATE), int(0.15 * RATE), a
    x = np.linspace(0, 1, k)
    while len(a) < n:
        # Joined where both parts swing together, so that nothing is lost in between.
        tail, start = a[-k:], int(0.2 * RATE); at = max(range(start, start + 1500), key=lambda s: float(np.dot(tail, one[s:s + k])))
        a = np.concatenate([a[:-k], tail * (1 - x) + one[at:at + k] * x, one[at + k:]])
    return a[:n]

def erhu():
    """Held notes and short strokes. The files are named an octave above what they sound."""
    low, n = 62, len(TAKES); of = lambda kind, note, take: decoded(os.path.join(FLAGS['erhu'], 'Samples', kind, f'erhu_{NOTES[note % 12]}{note // 12}_{kind}_rr{take}.wav'))
    if 'erhu' in FLAGS:
        write('erhu', [cut(bowed(of(t[:-1], low + i, t[-1]), low + i, 2.5), 2.5, 0.14, True) for i, t in enumerate(TAKES)], 2.6)
        best = lambda note: max((of('stac', note, r) for r in (1, 2, 3, 4)), key=lambda a: float(np.mean(purity(a[:int(0.3 * RATE)], note)[1:])))
        write('erhuShort', [cut(best(low + i), 0.6, 0.14, False) for i in range(n)], 0.7)
    return {'low': low, 'by': 1, 'n': n, 'slot': 2.6}, {'low': low, 'by': 1, 'n': n, 'slot': 0.7}

def zither():
    """It is tuned to five notes. Those between come from the nearest one. The string of C#3 is a little sharp."""
    low, by, n, steps = 47, 3, 12, {'C#': 1, 'D#': 3, 'F#': 6, 'G#': 8, 'B': 11}
    if 'vcsl' in FLAGS:
        has = {12 * (o + 1) + k + 12: f'{s}{o}' for s, k in steps.items() for o in (1, 2, 3, 4)}; notes = []
        for want in range(low, low + by * n, by):
            near = min(has, key=lambda k: abs(k - want)); path = os.path.join(FLAGS['vcsl'], 'Chordophones/Zithers/Dan Tranh/Normal', has[near] + '_f_1.wav')
            notes.append(cut(decoded(path, 2 ** ((want - near - (0.4 if near == 61 else 0)) / 12)), 2.0, 0.14, False))
        write('zither', notes, 2.1)
    return {'low': low, 'by': by, 'n': n, 'slot': 2.1}

def gong():
    """One stroke, which has no clear pitch."""
    if 'vcsl' in FLAGS: write('gong', [cut(decoded(os.path.join(FLAGS['vcsl'], 'Idiophones/Struck Idiophones/Gong 1/gong_f.wav')), 7.0, 0.14, True)], 7.1)
    return {'low': 48, 'by': 1, 'n': 1, 'slot': 7.1}

def main():
    os.makedirs(OUT, exist_ok=True); names = [*TUNED, *SHORT, *VOWELS, 'drums']; old = {}
    if 'only' in FLAGS:
        names = [n for n in names if n in FLAGS['only'].split(',')]
        with open(os.path.join(OUT, 'index.json')) as f: old = json.load(f)
    # Only a few at once: each one holds the whole SoundFont in memory.
    with ThreadPoolExecutor(min(3, os.cpu_count() or 1)) as pool: index = old | dict(zip(names, pool.map(record, names)))
    # Skip the sharp onset of the flute so the score can shape each breath.
    index['shakuhachi'] = sample_bank('shakuhachi', ARGS[1] if len(ARGS) > 1 else None,
                                      'E4 F4 Gb4 G4 Ab4 A4 Bb4'.split(), 64, 0.115)
    index['drawbar'] = sample_bank('drawbar', ARGS[2] if len(ARGS) > 2 else None,
                                   'Bb2 B2 C3 Db3 D3 Eb3 E3 F3 Gb3 G3 Ab3 A3 Bb3 B3'.split(), 46)
    index['erhu'], index['erhuShort'] = erhu()
    index['zither'], index['gong'] = zither(), gong()
    with open(os.path.join(OUT, 'index.json'), 'w') as f: json.dump(index, f, separators=(',', ':')); f.write('\n')
    print(sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024, 'KB')

main()
