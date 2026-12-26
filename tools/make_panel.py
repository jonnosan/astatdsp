"""Writes src/panel.json: the A-Station's front panel as data, with the geometry of the mock-up Jonno agreed (26 Dec 2026,
jtx-studio lab/astation/webpanel/mockup.py, drawn from his photos). Labels, CCs and values come from src/params.ts at run time;
this holds only where things are and what is printed on the face.

    python3 tools/make_panel.py
"""
import json
from pathlib import Path

BLUE = '#3d7bd9'
shapes, texts, knobs, switches, keys, leds = [], [], [], [], [], []


def text(x, y, t, size=26, fill='#2b2e33', weight=600, anchor='middle', **kw):
    texts.append({'x': x, 'y': y, 'text': t, 'size': size, 'fill': fill, 'weight': weight, 'anchor': anchor, **kw})


shapes += [{'x': 0, 'y': 0, 'w': 1100, 'h': 480, 'fill': '#3a3f49'}, {'x': 1100, 'y': 0, 'w': 3300, 'h': 480, 'fill': '#c9ccd0'},
           {'x': 330, 'y': 10, 'w': 770, 'h': 56, 'fill': BLUE}]
text(520, 52, 'novation', 46, '#fff', 800, 'start')
text(900, 50, 'polyphonic synthesizer', 26, '#e8eefc', 500)
text(2050, 300, 'STATION', 150, '#b9bdc2', 800, spacing=18, opacity=0.55)
for x, sec in [(1320, "Lfo's"), (2020, 'Oscillators'), (2730, 'Mixer'), (3200, 'Filter'), (3850, 'Envelopes')]:
    text(x, 50, sec, 34, BLUE, 800)
text(3540, 130, 'Amp', 26, BLUE, 800)
text(3540, 330, 'Mod', 26, BLUE, 800)

knobs += [{'id': 'volume', 'x': 90, 'y': 130, 'r': 46, 'ring': 'solid', 'dark': True},
          {'id': 'porta', 'x': 240, 'y': 130, 'r': 46, 'ring': 'solid', 'dark': True},
          {'id': 'lfoSpeed', 'x': 1215, 'y': 140, 'r': 46}, {'id': 'lfoDelay', 'x': 1425, 'y': 140, 'r': 46}]
for i, k in enumerate(['semitone', 'detune', 'pw', 'oscModEnv', 'oscLfo1']):
    knobs.append({'id': k, 'x': 1640 + 195 * i, 'y': 140, 'r': 46})
knobs += [{'id': 'mix12', 'x': 2630, 'y': 140, 'r': 46}, {'id': 'osc3', 'x': 2830, 'y': 140, 'r': 46}, {'id': 'level', 'x': 2630, 'y': 335, 'r': 38},
          {'id': 'cutoff', 'x': 3030, 'y': 140, 'r': 46}, {'id': 'resonance', 'x': 3200, 'y': 140, 'r': 46}, {'id': 'filterLfo2', 'x': 3370, 'y': 140, 'r': 46},
          {'id': 'keyTrack', 'x': 3200, 'y': 335, 'r': 38}, {'id': 'filterModEnv', 'x': 3370, 'y': 335, 'r': 38}]
for i, k in enumerate(['ampA', 'ampD', 'ampS', 'ampR']):
    knobs.append({'id': k, 'x': 3640 + 175 * i, 'y': 140, 'r': 40})
for i, k in enumerate(['modA', 'modD', 'modS', 'modR']):
    knobs.append({'id': k, 'x': 3640 + 175 * i, 'y': 335, 'r': 40})

switches += [{'id': 'function', 'x': 245, 'y': 302, 'w': 110, 'dark': True}, {'id': 'lfoSelect', 'x': 1215, 'y': 320, 'w': 90}, {'id': 'lfoWave', 'x': 1425, 'y': 320, 'w': 150}]
for i, (s, w) in enumerate([('octave', 150), ('oscWave', 110), ('pwmSource', 120), ('sync', 100), ('oscSelect', 120)]):
    switches.append({'id': s, 'x': 1640 + 195 * i, 'y': 320, 'w': w})
switches += [{'id': 'source', 'x': 2830, 'y': 320, 'w': 140}, {'id': 'slope', 'x': 3030, 'y': 320, 'w': 110}]

kx = [345, 455, 565]
for i, (t, b) in enumerate([('1', 'delay'), ('2', 'reverb'), ('3', 'chorus'), ('4', 'distort.pan..'), ('5', 'vocoder'), ('6', 'arpeggiator'),
                            ('7', 'oscillators'), ('8', 'wheels'), ('9', 'atouch.breath')]):
    keys.append({'code': 0x30 + int(t), 'x': kx[i % 3], 'y': 80 + 80 * (i // 3), 'w': 92, 'h': 44, 'label': t, 'sub': b})
for i, (t, code, top, bot, blue) in enumerate([('−', 0x4E, 'compare', 'protect', True), ('0', 0x30, 'vel.trig.sync', 'global', False), ('+', 0x50, 'write', 'unprotect', True)]):
    keys.append({'code': code, 'x': kx[i], 'y': 330, 'w': 92, 'h': 44, 'label': t, 'sub': top, 'sub2': bot, 'blue': blue})
keys += [{'code': 0x44, 'x': 745, 'y': 300, 'w': 92, 'h': 56, 'label': '♪', 'sub': 'demo', 'sub2': 'audition', 'big': True},
         {'code': 0x53, 'x': 905, 'y': 300, 'w': 92, 'h': 56, 'label': 'SELECT', 'sub': 'mode', 'big': True}]
for i, l in enumerate(['PROGRAM', 'MIDI RX CH', 'MIDI TX CH', 'UTILITY', 'SAVE']):
    leds.append({'bit': i, 'label': l, 'x': 1080, 'y': 104 + 30 * i})
panel = {'device': 'Novation A-Station', 'view': [0, 0, 4400, 480], 'shapes': shapes, 'texts': texts, 'knobs': knobs, 'switches': switches,
         'keys': keys, 'display': {'x': 690, 'y': 88, 'w': 250, 'h': 160}, 'leds': leds, 'fnLed': {'x': 290, 'y': 258, 'bit': 6},
         'lfoLed': {'x': 1150, 'y': 220}, 'phones': {'x': 90, 'y': 300}}
out = Path(__file__).resolve().parents[1] / 'src' / 'panel.json'
out.write_text(json.dumps(panel, indent=1) + '\n')
print('wrote', out)
