"""Records the instruments for the music of Magic from a SoundFont, note by note, into client/public/orchestra:

    python3 tools/orchestra.py [/usr/share/soundfonts/FluidR3_GM.sf2]

It needs fluidsynth, ffmpeg and numpy. Each instrument becomes one file with its notes one after the other, each in a place of the same length,
and index.json says which notes those are. The browser plays the notes between them by playing the nearest one faster or slower.
FluidR3 is by Frank Wen, under the MIT license, which is kept next to the files.
"""
import json, os, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'client', 'public', 'orchestra')
FONT = sys.argv[1] if len(sys.argv) > 1 else '/usr/share/soundfonts/FluidR3_GM.sf2'
RATE = 44100
# Bank, program, lowest and highest note, steps between notes, seconds of each.
HELD, STRUCK = 3.8, 2.2
TUNED = {
    'violin': (0, 40, 55, 91, 4, HELD), 'cello': (0, 42, 36, 72, 4, HELD), 'strings': (0, 48, 36, 88, 4, HELD), 'slow': (0, 49, 48, 76, 4, HELD), 'tremolo': (0, 44, 48, 76, 4, HELD),
    'contrabass': (0, 43, 28, 48, 4, HELD), 'pizzicato': (0, 45, 36, 84, 4, 1.2), 'harp': (0, 46, 40, 92, 4, STRUCK), 'timpani': (0, 47, 38, 53, 3, 2.0), 'choir': (0, 52, 48, 80, 4, HELD), 'ooh': (0, 53, 48, 80, 4, HELD),
    'trumpet': (0, 56, 55, 87, 4, HELD), 'trombone': (0, 57, 34, 66, 4, HELD), 'horn': (0, 60, 40, 76, 4, HELD), 'brass': (0, 61, 40, 80, 4, HELD),
    'oboe': (0, 68, 60, 88, 4, HELD), 'bassoon': (0, 70, 34, 62, 4, HELD), 'clarinet': (0, 71, 50, 86, 4, HELD), 'flute': (0, 73, 60, 92, 4, HELD), 'panflute': (0, 75, 60, 90, 4, HELD), 'whistle': (0, 78, 64, 92, 4, HELD),
    'fiddle': (0, 110, 55, 91, 4, HELD), 'organ': (0, 19, 36, 76, 4, HELD), 'celesta': (0, 8, 60, 96, 4, STRUCK), 'glockenspiel': (0, 9, 72, 100, 4, 1.8), 'bells': (0, 14, 55, 79, 4, HELD),
    'vibraphone': (0, 11, 53, 89, 4, HELD), 'marimba': (0, 12, 45, 89, 4, 1.0), 'kalimba': (0, 108, 52, 92, 4, 1.2), 'dulcimer': (0, 15, 48, 88, 4, 1.8), 'guitar': (0, 24, 40, 84, 4, STRUCK), 'steel': (0, 25, 40, 84, 4, STRUCK),
    'overdrive': (0, 29, 40, 80, 4, HELD), 'palm': (0, 28, 36, 64, 4, 0.9), 'bass': (0, 32, 28, 52, 4, STRUCK), 'fingered': (0, 33, 28, 52, 4, STRUCK), 'glass': (0, 92, 48, 84, 4, HELD), 'halo': (0, 94, 48, 76, 4, HELD),
}
# Short notes of instruments that swell slowly: these begin where the bow already sounds.
SHORT = {'stringsShort': 'strings', 'celloShort': 'cello', 'contrabassShort': 'contrabass'}
# Drums: places of their own in one file. Bank, program, note.
DRUMS = {
    'boom': (8, 116, 48), 'taiko': (0, 116, 48), 'taikoHigh': (0, 116, 60), 'kick': (128, 48, 36), 'snare': (128, 48, 38), 'crash': (128, 48, 49), 'cymbal': (128, 48, 59), 'ride': (128, 48, 51),
    'tomLow': (128, 0, 43), 'tom': (128, 0, 47), 'rockKick': (128, 16, 36), 'rockSnare': (128, 16, 38), 'rim': (128, 0, 37),
    'tambourine': (128, 0, 54), 'shaker': (128, 0, 82), 'conga': (128, 0, 64), 'bongo': (128, 0, 60), 'bongoLow': (128, 0, 61),
    'block': (128, 0, 77), 'blockHigh': (128, 0, 76), 'claves': (128, 0, 75), 'triangle': (128, 0, 81), 'triangleShut': (128, 0, 80), 'cowbell': (128, 0, 56),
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

def record(name):
    """One file, and what index.json says about it."""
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

def main():
    os.makedirs(OUT, exist_ok=True); names = [*TUNED, *SHORT, 'drums']
    # Only a few at once: each one holds the whole SoundFont in memory.
    with ThreadPoolExecutor(min(3, os.cpu_count() or 1)) as pool: index = dict(zip(names, pool.map(record, names)))
    # Skip the sharp onset of the flute so the score can shape each breath.
    index['shakuhachi'] = sample_bank('shakuhachi', sys.argv[2] if len(sys.argv) > 2 else None,
                                      'E4 F4 Gb4 G4 Ab4 A4 Bb4'.split(), 64, 0.115)
    index['drawbar'] = sample_bank('drawbar', sys.argv[3] if len(sys.argv) > 3 else None,
                                   'Bb2 B2 C3 Db3 D3 Eb3 E3 F3 Gb3 G3 Ab3 A3 Bb3 B3'.split(), 46)
    with open(os.path.join(OUT, 'index.json'), 'w') as f: json.dump(index, f, separators=(',', ':')); f.write('\n')
    print(sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT)) // 1024, 'KB')

main()
