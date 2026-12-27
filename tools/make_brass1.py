"""Assembles dsp/brass1.asm (ours) with dspasm and writes src/dsp/brass1.ts: the program words as hex, the load address and the
source's sha256. Off line: nothing here talks to a device.

    python3 -I tools/make_brass1.py DSPASM [dsp/brass1.asm] [src/dsp/brass1.ts]

DSPASM: a dspasm (DSP56300 assembler) you have built yourself, for instance kept beside your own copy of Novation's OS file.
`dspasm SRC OUT.p LST` writes OUT.p as 3-byte big-endian words from the lowest org on; its first stdout line is
"load ADDR words COUNT".
"""
import hashlib
import os
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
dspasm = sys.argv[1]
src = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, "dsp", "brass1.asm")
out = sys.argv[3] if len(sys.argv) > 3 else os.path.join(ROOT, "src", "dsp", "brass1.ts")
with tempfile.TemporaryDirectory() as tmp:
    prog, lst = os.path.join(tmp, "brass1.p"), os.path.join(tmp, "brass1.lst")
    r = subprocess.run([dspasm, src, prog, lst], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"dspasm failed: {r.stderr.strip()[:400]}")
    first = r.stdout.splitlines()[0].split()
    if first[0] != "load" or first[2] != "words":
        raise SystemExit(f"dspasm's first line is not 'load ADDR words N': {r.stdout.splitlines()[0]}")
    load, count = int(first[1], 16), int(first[3])
    data = open(prog, "rb").read()
words = [int.from_bytes(data[i:i + 3], "big") for i in range(0, len(data), 3)]
if len(data) % 3 or len(words) != count:
    raise SystemExit(f"{len(data)} bytes for {count} words")
sha = hashlib.sha256(open(src, "rb").read()).hexdigest()
lines = [" ".join(f"{w:06x}" for w in words[i:i + 16]) for i in range(0, len(words), 16)]
body = "\n".join(lines)
open(out, "w").write(f'''/** brass1, our 8-voice DSP voice (dsp/brass1.asm, MIT), as assembled by tools/make_brass1.py: do not edit by hand.
 *  Three saws a voice, a 24 dB low-pass on the mod envelope, LFO 1 vibrato, chorus and reverb from the stock effects words;
 *  played by the stock OS's keys, knobs and MIDI. */
export const BRASS1 = {{
  name: "brass1",
  /** P: address the bootstrap loads it at */
  load: 0x{load:x},
  /** sha256 of dsp/brass1.asm */
  sourceSha256: "{sha}",
  words: words(`
{body}
`),
}} as const;
function words(hex: string): readonly number[] {{
  return hex.trim().split(/\\s+/).map((w) => parseInt(w, 16));
}}
''')
print(f"brass1: {count} words at P:{load:#x}, source sha256 {sha[:16]}..., {out}")
