"""Novation A-Station: what the H8 sends the DSP56362 through its host port, as data. No I/O to any device.

Read from OS 2.1.02's code (our notes, "The DSP and its host port" and "The DSP program, from its own code"; the
public part is https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/a-station; addresses are the H8 image's). At every boot `0x24E` calls `0x1854`, which

1. pulses **port B bit 7** low then high (`0xCBA`: the DSP's reset by every sign in the code, the wiring inferred;
   nothing else in the image moves that bit),
2. streams the **DSP56300 host bootstrap** from image `0x7952`: word count, load address P:0, 2,474 program words,
3. after a delay (`0x1874`), waits until the DSP drops **host flag 3** (the program raises it at P:0 and clears it at the end of its init),
4. addresses DSP **0x8200** and sends the **512-word exponential table** from image `0x9656`;

then `0x4EF4` -> `0x4F26` sends the **1/n table** to DSP 0x8400 (1,024 words; its last word, Y:0x7FF, is the flag
the DSP's main loop waits for).

A DSP address is the H8's 16-bit word: bits 0-14 the address, **bit 15 = Y memory** (else X). Writing to a new
address is a handshake (`0x190C`): wait for TRDY, raise HF0, wait for the DSP to raise HF3, drop HF0, send the address
as a data word (`00 hi lo`), wait for HF3 to drop; data words then stream to consecutive addresses (the DSP's DMA
channel 5 puts them there). A read-back (`0x1A60`) sends the address word with `0x80` in its top byte and reads one
word back (the DSP reads Y:address).

`HostScript` writes those steps as text for our host emulator (the dsp56300 emulator with this H8 side; not public),
and `h8_writes` expands them to the byte writes the H8 makes on its bus (`0x800000` + register).
"""

BOOT_IMAGE = 0x7952          # image offset of the bootstrap (count, load, words)
EXP_IMAGE = 0x9656           # image offset of the 512-word exponential table
EXP_WORDS = 0x200
EXP_ADDR = 0x8200            # Y:0x200
RECIP_ADDR = 0x8400          # Y:0x400 ... Y:0x7FF
RECIP_WORDS = 0x400
P_RAM_WORDS = 0xC00          # DSP56362 program RAM with the cache and switch mode off (3K; UM table 1-1)
Y_FLAG = 0x80                # top byte of an address word that asks for a read-back
HOST = 0x800000              # the DSP's host port on the H8 bus (area 4)
ICR, ISR, TXH, TXM, TXL = 0x0, 0x4, 0xA, 0xC, 0xE   # register offsets as the H8 addresses them
PBDR, PB_SHADOW = 0xFFFFD6, 0xFFFD36                 # port B (bit 7 = the DSP's reset, RP4) and the OS's copy of it
STOCK_DELAY = (10, 0xA67)    # 0xCBA and 0x1874: 10 passes of a 0xA67-count dec/bne loop
XY_LIMIT = 0x1600            # internal X and Y RAM, 0..0x15FF (G10): our loads stay inside unless told otherwise
MAX_RUN = 1000               # words after one address: DMA5's count DCO5 is 0x3E8 and never reloaded by the program


# refusal codes of ops 09-0B (mon.s, dspload.s; reply 08 7F <op> <code>). REFUSE_USED: the blob's magic was cleared
# by an earlier load, so that load ran (unlike 02/03/06, something changed); REFUSE_NOT_LOADED: 0A/0B with the gate off
REFUSE_LENGTH, REFUSE_ADDRESS, REFUSE_PLAYING, REFUSE_BLOB, REFUSE_NO_ANSWER = 0x02, 0x03, 0x05, 0x06, 0x07
REFUSE_USED, REFUSE_NOT_LOADED = 0x08, 0x09
OP_TIMEOUT_MS = 50           # each of the ops' own waits (dspload.s TIMEOUT), and at most 65,536 polls
OP_READY_MS, READY_ROUNDS = 500, 10   # the wait for the program's init (HF3 dropping): ms, and rounds of 65,536 polls
USED_MAGIC = b"\0L\x02"     # what op 09 leaves of BLOB_MAGIC once it has checked a blob


class DspError(ValueError):
    """`code`: the refusal op 09 gives for it (REFUSE_*); REFUSE_BLOB unless the address or the length is wrong."""

    def __init__(self, msg, code=REFUSE_BLOB):
        super().__init__(msg)
        self.code = code


def word24(img, off):
    return int.from_bytes(img[off:off + 3], "big")


def stock_program(image):
    """(load address, program words) of the bootstrap in an OS image (2.1.02 layout); checks it ends at the table."""
    count, load = word24(image, BOOT_IMAGE), word24(image, BOOT_IMAGE + 3)
    end = BOOT_IMAGE + 3 * (count + 2)
    if end != EXP_IMAGE:
        raise DspError(f"bootstrap of {count} words ends at {end:#x}, not at the table {EXP_IMAGE:#x}")
    return load, [word24(image, BOOT_IMAGE + 6 + 3 * i) for i in range(count)]


def stock_exp_table(image):
    return [word24(image, EXP_IMAGE + 3 * i) for i in range(EXP_WORDS)]


def recip_table():
    """The 1,024 words `0x4F26` sends to DSP 0x8400, computed as its H8 code does: 0x7FFFFF, then for n = 2..1024 the
    word (0x8000 // n) << 8: its second `divxu` divides the bare remainder, so the low byte is always 0."""
    return [0x7FFFFF] + [(0x8000 // n) << 8 for n in range(2, RECIP_WORDS + 1)]


def dsp_address(space, addr):
    """The H8's 16-bit DSP address: 'x' or 'y' and 0..0x7FFF."""
    if space not in ("x", "y") or not 0 <= addr < 0x8000:
        raise DspError(f"no host-port address for {space}:{addr:#x} (x or y, 0..0x7FFF)")
    return addr | (0x8000 if space == "y" else 0)


def bootstrap(load, words):
    """The words of a DSP56300 host bootstrap: count, load address, program. Refuses what P RAM can't hold."""
    if not words or load < 0 or load + len(words) > P_RAM_WORDS:
        raise DspError(f"{len(words)} words at P:{load:#x} do not fit in P RAM (0..{P_RAM_WORDS - 1:#x})")
    if any(not 0 <= w <= 0xFFFFFF for w in words):
        raise DspError("a program word is not 24 bits")
    return [len(words), load] + list(words)


class HostScript:
    """The H8 side of a DSP load, step by step (the ops hostemu runs)."""

    def __init__(self):
        self.ops = []
        self._next = None            # the H8's cached next address (0xAC52), None after 0x19A6

    def reset(self):
        self.ops.append(("reset",))
        self._next = None
        return self

    def boot(self, load, words):
        for w in bootstrap(load, words):
            self.ops.append(("bw", w))
        self.ops.append(("ready",))
        return self

    def write(self, space, addr, words, limit=0x8000, max_run=None):
        """Words to consecutive addresses, re-addressing only when the cache says so (0x19C4/0x1A20), and also every
        `max_run` words when it is given. `limit`: the first address past what may be written (default: the whole
        host-port range, as the stock code may)."""
        a = dsp_address(space, addr)
        if not 0 < limit <= 0x8000 or addr + len(words) > limit:
            raise DspError(f"{len(words)} words at {space}:{addr:#x} run past {space}:{limit - 1:#x}")
        for i, w in enumerate(words):
            if not 0 <= w <= 0xFFFFFF:
                raise DspError(f"word {w:#x} is not 24 bits")
            if (i == 0 and self._next != a) or (max_run and i % max_run == 0):
                self.ops.append(("addr", a + i))
            self.ops.append(("w", w))
        self._next = a + len(words)
        return self

    def forget(self):
        """0x19A6: the next write re-addresses."""
        self._next = None
        return self

    def read(self, addr):
        self.ops.append(("read", dsp_address("y", addr)))
        self._next = None
        return self

    def run(self, frames):
        self.ops.append(("run", frames))
        return self

    def peek(self, space, addr):
        self.ops.append(("peek", space, addr))
        return self

    def pc(self, frames):
        self.ops.append(("pc", frames))
        return self

    def text(self):
        lines = []
        for op in self.ops:
            if op[0] in ("bw", "w"):
                lines.append(f"{op[0]} {op[1]:06x}")
            elif op[0] in ("addr", "read"):
                lines.append(f"{op[0]} {op[1]:04x}")
            elif op[0] in ("run", "pc"):
                lines.append(f"{op[0]} {op[1]}")
            elif op[0] == "peek":
                lines.append(f"peek {op[1]} {op[2]:04x}")
            else:
                lines.append(op[0])
        return "\n".join(lines) + "\n"


def stock_boot(image):
    """What OS 2.1.02 sends at boot up to the point the DSP leaves its wait: 0x1854, then 0x4F26's table."""
    load, words = stock_program(image)
    s = HostScript().reset().boot(load, words)
    s.write("y", EXP_ADDR & 0x7FFF, stock_exp_table(image)).forget()
    return s.write("y", RECIP_ADDR & 0x7FFF, recip_table())


def load(program_load, program_words, tables=(), limit=XY_LIMIT):
    """A load of our own: reset, bootstrap, then each (space, addr, words) table, as the stock boot sends its own,
    re-addressed every MAX_RUN words and kept below `limit` (internal RAM unless told otherwise)."""
    check_program(program_load, program_words)
    s = HostScript().reset().boot(program_load, program_words)
    for space, addr, words in tables:
        s.write(space, addr, words, limit=limit, max_run=MAX_RUN)
    return s


def h8_writes(script):
    """The H8 bus accesses for a script, as (op, register offset, byte) with op 'w' (write), 'poll' (read the status
    until the bit named is set or clear) or 'r' (read); plus ('pb7', address, level), which sets or clears bit 7 at
    PB_SHADOW or PBDR with one bset/bclr, and ('delay', passes, count), a stock-style busy loop. This is what
    3.0.04's "load DSP" would do.

    The reset clears bit 7 in the shadow first and then in PBDR: the 1 kHz interrupt (0x9AA -> 0xA08 -> 0xD62, every
    8 ms) at times copies the shadow into PBDR (0xD7C, 0xDB8), so with the shadow still high it could end the low
    phase early. 0xCBA itself moves PBDR only, and writes the shadow once bit 7 is high again; at boot that race
    cannot matter, in a running unit it can."""
    out = []

    def word(w):
        out.extend([("w", TXH, (w >> 16) & 0xFF), ("w", TXM, (w >> 8) & 0xFF), ("w", TXL, w & 0xFF)])

    for op in script.ops:
        if op[0] == "reset":
            out.extend([("pb7", PB_SHADOW, 0), ("pb7", PBDR, 0), ("delay", *STOCK_DELAY),
                        ("pb7", PB_SHADOW, 1), ("pb7", PBDR, 1), ("delay", *STOCK_DELAY)])
        elif op[0] in ("bw", "w"):
            out.append(("poll", ISR, "TXDE=1"))
            word(op[1])
        elif op[0] == "ready":
            out.extend([("delay", *STOCK_DELAY), ("poll", ISR, "HF3=0")])   # 0x1874, then 0x188A
        elif op[0] in ("addr", "read"):
            out.extend([("poll", ISR, "TRDY=1"), ("w", ICR, 0x08), ("poll", ISR, "HF3=1"), ("w", ICR, 0x00)])
            word(op[1] | (Y_FLAG << 16 if op[0] == "read" else 0))
            if op[0] == "read":         # 0x1A60 waits for the word, not for HF3
                out.extend([("poll", ISR, "RXDF=1"), ("r", TXH, None), ("r", TXM, None), ("r", TXL, None)])
            else:
                out.append(("poll", ISR, "HF3=0"))
    return out


def signed24(w):
    return w - (1 << 24) if w & 0x800000 else w


def saw_check(samples, step, span):
    """Check output words against a sawtooth that moves by `step` every sample and wraps by `span` (2**24 times its
    gain): each difference must be `step` or `step - span`, exactly. Returns (wraps, bad), `bad` being the indexes
    whose difference is neither. Used on the emulator's output of our test tone program (not public)."""
    vals = [signed24(w) for w in samples]
    wraps, bad = 0, []
    for i in range(1, len(vals)):
        d = vals[i] - vals[i - 1]
        if d == step - span:
            wraps += 1
        elif d != step:
            bad.append(i)
    return wraps, bad


# The staging blob for the proposed 3.0.04 monitor op "load DSP" (design: our patch notes, not public, "Loading a DSP
# program of ours"). Not in any OS that exists; nothing sends it. H8 RAM 0xB3F0-0xE7FF is free (the stock code's highest
# RAM address is 0xB3EE, static map; peeks on 3.0.01 and 3.0.03 agree; 3.0.03's monitor starts at 0xE800). Two regions in it:
STAGE = 0xB400               # the blob: 0xB400-0xDFFF
STAGE_END = 0xE000
STUBS = 0xE000               # the RAM-only gate stubs and loader routine: 0xE000-0xE7FF
STUBS_END = 0xE800           # where 3.0.03's monitor starts
STOCK_AT = 0xF840            # dl_stock (op 0C, dspload.s's .stock section): above 3.0.04's monitor (build.py checks)
STOCK_END = 0xFA40           # the image's end (build.py NEW_LEN); on 3.0.03 RAM from 0xF688 (its monitor's end) is free
BLOB_MAGIC = b"DL\x02"       # then a flags byte
FLAG_HIGH = 0x01             # flags bit 0: tables may reach X/Y 0x7FFF, not only internal RAM (XY_LIMIT)
HEAD_LEN = 10                # magic 3, flags 1, total 2, table count 2, nonce 2
VECTORS = 0x40               # P:0-0x3F, the interrupt vectors: our program must cover them


def crc16(data):
    """CRC-16/CCITT-FALSE (polynomial 0x1021, start 0xFFFF): what the op computes over the blob."""
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if crc & 0x8000 else (crc << 1) & 0xFFFF
    return crc


def check_program(load, words):
    """Our program: loaded at P:0 and covering the vectors P:0-0x3F (the bootstrap jumps to the load address, and
    the reset and ESAI vectors are in that range), inside P RAM."""
    if load != 0 or len(words) < VECTORS:
        raise DspError(f"program of {len(words)} words at P:{load:#x}: must load at P:0 and cover P:0-{VECTORS - 1:#x}")
    return bootstrap(load, words)


def _even(buf):
    if len(buf) % 2:
        buf.append(0)


def stage_blob(program_load, program_words, tables=(), nonce=0, high=False):
    """The bytes the H8 holds before "load DSP". Every 16-bit field is at an even offset (the H8's word reads ignore
    address bit 0), so each section is padded to an even length with a zero byte:

        "DL" 02, flags, total length, table count, nonce            10 bytes
        the bootstrap stream: count, load, program, 3-byte words    (streamed straight from RAM, byte by byte)
        each table: H8 DSP address, word count n, n 3-byte words    (n 1..MAX_RUN; a longer table is split)
        CRC-16 of everything before it

    `nonce` is the 16-bit number the op 09 request must carry, so a stale or half-staged blob is never loaded."""
    if not 0 <= nonce <= 0xFFFF:
        raise DspError("nonce is 16 bits")
    limit = 0x8000 if high else XY_LIMIT
    body = bytearray()
    for w in check_program(program_load, program_words):
        body += w.to_bytes(3, "big")
    _even(body)
    ntab = 0
    for space, addr, words in tables:
        a = dsp_address(space, addr)
        if not words or addr + len(words) > limit:
            raise DspError(f"table of {len(words)} words at {space}:{addr:#x} does not fit below {limit:#x}")
        for i in range(0, len(words), MAX_RUN):
            run = words[i:i + MAX_RUN]
            body += (a + i).to_bytes(2, "big") + len(run).to_bytes(2, "big")
            for w in run:
                if not 0 <= w <= 0xFFFFFF:
                    raise DspError(f"word {w:#x} is not 24 bits")
                body += w.to_bytes(3, "big")
            _even(body)
            ntab += 1
    total = HEAD_LEN + len(body) + 2
    if total > STAGE_END - STAGE:
        raise DspError(f"blob of {total} bytes does not fit in H8 RAM {STAGE:#x}-{STAGE_END - 1:#x}")
    head = BLOB_MAGIC + bytes([FLAG_HIGH if high else 0]) + total.to_bytes(2, "big") + ntab.to_bytes(2, "big") \
        + nonce.to_bytes(2, "big")
    blob = head + bytes(body)
    return blob + crc16(blob).to_bytes(2, "big")


def field_offsets(blob):
    """The offset of every 16-bit field in a well-formed blob (header, table headers, CRC): for the alignment test."""
    out = [4, 6, 8]
    pos = HEAD_LEN + 3 * (int.from_bytes(blob[HEAD_LEN:HEAD_LEN + 3], "big") + 2)
    pos += pos % 2
    for _ in range(int.from_bytes(blob[6:8], "big")):
        out += [pos, pos + 2]
        pos += 4 + 3 * int.from_bytes(blob[pos + 2:pos + 4], "big")
        pos += pos % 2
    return out + [pos]


def parse_blob(blob, nonce, addr=STAGE, n=None):
    """(load, program words, [(H8 DSP address, words)]) from a staging blob, checked as op 09 must check it before
    it resets the DSP: `addr` and `n` are op 09's address and length, `nonce` its payload. DspError if anything is
    off. After these checks pass, the op clears the magic in RAM, so the same blob is never loaded twice."""
    n = len(blob) if n is None else n
    if addr % 2 or addr < STAGE or addr + n > STAGE_END:
        raise DspError(f"blob at {addr:#x} + {n} is not inside {STAGE:#x}-{STAGE_END - 1:#x} at an even address",
                       REFUSE_ADDRESS)
    if n % 2 or n < HEAD_LEN + 2:
        raise DspError(f"length {n} is odd or shorter than a header and a CRC", REFUSE_LENGTH)
    if blob[:3] == USED_MAGIC:
        raise DspError("this blob was used by an earlier load (its magic is cleared): that load ran", REFUSE_USED)
    if len(blob) < HEAD_LEN + 2 or blob[:3] != BLOB_MAGIC or blob[3] & ~FLAG_HIGH:
        raise DspError("not a DSP staging blob")
    total, ntab = int.from_bytes(blob[4:6], "big"), int.from_bytes(blob[6:8], "big")
    if total != n or total != len(blob) or total % 2:
        raise DspError(f"length {total} does not match the request ({n}) or is odd")
    if int.from_bytes(blob[8:10], "big") != nonce:
        raise DspError("nonce does not match the request")
    if crc16(blob[:-2]) != int.from_bytes(blob[-2:], "big"):
        raise DspError("CRC wrong")
    limit = 0x8000 if blob[3] & FLAG_HIGH else XY_LIMIT
    end = total - 2
    pos = HEAD_LEN

    def take(k):
        nonlocal pos
        if pos + 3 * k > end:
            raise DspError("blob ends early")
        out = [int.from_bytes(blob[pos + 3 * i:pos + 3 * i + 3], "big") for i in range(k)]
        pos += 3 * k
        return out

    def pad():
        nonlocal pos
        if pos % 2:
            if pos >= end or blob[pos]:
                raise DspError(f"pad byte at {pos} missing or not zero")
            pos += 1

    count, load = take(2)
    words = take(count)
    check_program(load, words)
    pad()
    if ntab * 6 > end - pos:
        raise DspError(f"{ntab} tables cannot fit in the {end - pos} bytes left")
    tables = []
    for _ in range(ntab):
        if pos + 4 > end:
            raise DspError("blob ends early")
        a, k = int.from_bytes(blob[pos:pos + 2], "big"), int.from_bytes(blob[pos + 2:pos + 4], "big")
        pos += 4
        if not 1 <= k <= MAX_RUN or (a & 0x7FFF) + k > limit:
            raise DspError(f"table of {k} words at {a:#06x} refused (1..{MAX_RUN} words, below {limit:#x})")
        tables.append((a, take(k)))
        pad()
    if pos != end:
        raise DspError("bytes left over after the last table")
    return load, words, tables


def blob_script(blob, nonce, addr=STAGE, n=None):
    """What op 09 sends for a staging blob, after parse_blob's checks: the reset, the bootstrap stream, the delay and
    the wait for HF3, then every table, each re-addressed by the handshake (dspload.s does not keep the stock
    address cache, so two tables that touch are still two addresses). `h8_writes(blob_script(...))` is the bus
    access list the H8 code must make; DspError (with its refusal code) when op 09 would refuse the blob."""
    load_at, words, tables = parse_blob(blob, nonce, addr, n)
    s = HostScript().reset().boot(load_at, words)
    for a, run in tables:
        s.forget().write("y" if a & 0x8000 else "x", a & 0x7FFF, run)
    return s.forget()


# Op 0C "back to stock" (dspload.s dl_stock; our patch notes, not public, O4). The OS's own copy of the stock program and
# its exponential table (image 0x7952-0x9C55, D5 and D6) is what dl_stock streams, after checking its CRC.
STOCK_IMAGE = (BOOT_IMAGE, EXP_IMAGE + 3 * EXP_WORDS)


def stock_crc(image):
    """The CRC-16 (crc16) of the OS's copy of the stock program and table: dl_stock refuses 06 unless RAM has it."""
    return crc16(image[STOCK_IMAGE[0]:STOCK_IMAGE[1]])


def volume_word(v):
    """The master-volume word 0x3572 sends to X:0x13 for r6h = v (0..127; at boot the volume knob's reading halved,
    0x336E): e1 = 2 v^2 (16 bits), r1h = 0."""
    return ((2 * v * v) & 0xFFFF) << 8


def controller_word(v):
    """0x5220's word to X:0x14-0x16 for a controller byte v: e1 = v:(2v & 0xFF), r1h = 0."""
    return (v << 16) | ((2 * v) & 0xFF) << 8


def stock_back(image, volume=0, y2c=0, controls=(0, 0, 0)):
    """What op 0C sends: the stock boot's DSP part (stock_boot), a read-back of Y:0x200 (it must answer the table's
    first word before the stock code may talk to it), then what the stock code after 0x1854 sends, called by
    dl_stock with the gate off: Y:0x2D = 0 (0x4EF6 -> 0x7738), Y:0x2C = y2c (0x7750; only when not 0), X:0x13 the
    master volume (0x3572, `volume` the halved knob reading), Y:0x2B = 1 (0x4228 -> 0x76F6: a new program; no voice
    is active, so 0x69FA sends nothing), and X:0x14-0x16 the part's controllers (0x5220; only when one is not 0).
    The effects follow from the main loop (0x7706) once the DSP answers Y:0x2B = 3: not part of the op."""
    s = stock_boot(image).read(EXP_ADDR & 0x7FFF)
    s.write("y", 0x2D, [0])
    if y2c:
        s.write("y", 0x2C, [y2c])
    s.write("x", 0x13, [volume_word(volume)])
    s.write("y", 0x2B, [1])
    if any(controls):
        s.write("x", 0x14, [controller_word(v) for v in controls])
    return s
