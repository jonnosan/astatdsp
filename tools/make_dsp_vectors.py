"""Staging blobs made by our astation_dsp.py, for astatdsp's tests/dsp.test.ts, which holds src/dsp/blob.ts to them byte
for byte. Also some blobs parse_blob refuses, with the refusal code, and the exponential table computed the same way as
src/dsp/blob.ts expTable (Python's own arithmetic, as a second opinion).

As written it imports `studiotools.devices.astation_dsp` from our own studio tools, which are not public: the second
argument is the folder that holds `studiotools`. Outside it, the same module is in this repo as `firmware/astation_dsp.py`
(change the import to `import astation_dsp as d` and pass `firmware` as the second argument).

    python3 -I tools/make_dsp_vectors.py tests/vectors/dsp.json PATH/TO/studiotools/parent
"""
import json
import sys

sys.path.insert(0, sys.argv[2])
from studiotools.devices import astation_dsp as d  # noqa: E402


def prog(n, seed):
    return [(seed * 0x9E3779 + i * 0x10101) & 0xFFFFFF for i in range(n)]


cases = []


def add(name, load, words, tables=(), nonce=0, high=False):
    blob = d.stage_blob(load, words, tables, nonce=nonce, high=high)
    cases.append({"name": name, "load": load, "words": words, "tables": [[s, a, list(w)] for s, a, w in tables],
                  "nonce": nonce, "high": high, "blob": blob.hex(), "crc": d.crc16(blob[:-2]),
                  "offsets": d.field_offsets(blob)})
    return blob


EXP = [min(0x7FFFFF, round(0x400000 * 2 ** (i / 512))) for i in range(512)]
add("the vectors only, nonce 0", 0, prog(0x40, 1))
add("odd count, one x table", 0, prog(0x41, 2), [("x", 0x1400, [0x123456])], nonce=0x5B03)
add("even count, a y table of 3", 0, prog(0x42, 3), [("y", 0x2B, [1, 2, 3])], nonce=0xFFFF)
add("a 1500-word table split at 1000", 0, prog(0x50, 4), [("x", 0x100, prog(1500, 5))], nonce=0x1234)
add("two tables, high", 0, prog(0x45, 6), [("y", 0x7000, [7] * 5), ("x", 0x10, [9])], nonce=0x0102, high=True)
blob = add("brass1-like: 1103 words and the exp table", 0, prog(1103, 7), [("y", 0x200, EXP)], nonce=0xBEEF)
# and brass1 itself, as the page sends it: its words from src/dsp/brass1.ts and the computed table (R14 review)
import os
import re
_src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "dsp", "brass1.ts")).read()
BRASS1 = [int(w, 16) for w in re.findall(r"\b[0-9a-f]{6}\b", _src.split("words(`", 1)[1].split("`", 1)[0])]
add("brass1 itself and the computed exp table", 0, BRASS1, [("y", 0x200, EXP)], nonce=0x5B03)

refusals = []


def refuse(name, raw, nonce, addr=d.STAGE, n=None):
    try:
        d.parse_blob(raw, nonce, addr, n)
        refusals.append({"name": name, "blob": raw.hex(), "nonce": nonce, "addr": addr, "n": n, "code": 0})
    except d.DspError as e:
        refusals.append({"name": name, "blob": raw.hex(), "nonce": nonce, "addr": addr, "n": n, "code": e.code, "why": str(e)})


small = d.stage_blob(0, prog(0x40, 1), [("x", 0x1400, [5])], nonce=0x0A0B)
refuse("good", small, 0x0A0B)
refuse("wrong nonce", small, 0x0A0C)
refuse("CRC wrong", small[:20] + bytes([small[20] ^ 1]) + small[21:], 0x0A0B)
refuse("magic cleared", b"\0" + small[1:], 0x0A0B)
refuse("not a blob", b"XL" + small[2:], 0x0A0B)
refuse("odd address", small, 0x0A0B, addr=d.STAGE + 1)
refuse("below the staging RAM", small, 0x0A0B, addr=d.STAGE - 2)
refuse("past the staging RAM", small, 0x0A0B, addr=d.STAGE_END - 10, n=len(small))
refuse("odd length", small, 0x0A0B, n=len(small) - 1)
refuse("n not the blob's length", small, 0x0A0B, n=len(small) - 2)
refuse("too short", small[:10], 0x0A0B)
json.dump({"from": "astation_dsp.py in our studio tools (not public; the same module as firmware/astation_dsp.py), stage_blob, crc16, parse_blob, 26 Dec 2026",
           "blobs": cases, "refusals": refusals, "exp": EXP}, open(sys.argv[1], "w"), indent=0)
print(len(cases), "blobs,", len(refusals), "refusals; brass1-like blob", len(blob), "bytes")
