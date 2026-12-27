"""Build A-Station OS 3.0.01, 3.0.02, 3.0.03, 3.0.04 or 3.0.05 (Novation's 2.1.02 plus the SysEx monitor in mon.s). Reads and writes files only;
sends nothing to any device.

    python3 -I build.py STOCK.syx OUTDIR [--version 3.0.05]

3.0.01 (the default) is the monitor alone. **3.0.02** adds demo-song MIDI out: the demo player sends channel-10
events out of MIDI OUT instead of playing them (hook 0x4D1E, `demo_ev` in mon.s), named astat3002-mon.*.
**3.0.03** (its design is in our notes, not public) adds the song's settings meta (channels out, loop, clock out), notes-off at stop, MIDI
in while the demo plays, following incoming clock, FA/FB/FC, and monitor ops 04-08: seven more instruction hooks
(jsr: the stock call moves into the hook, which goes on to it) and six handler pointers in RAM tables (the song
metas at 0xA600, the system messages at 0x9CC4), each checked against its stock bytes as the others are. Its
monitor is at 0xE800, not 0xF000: it is too big for 0xF000-0xFA3F (the image may not grow), and the stock code uses
RAM only up to about 0xB3EE (the image's tail from 0xA800 is zeros, copied to RAM at boot as the rest is).

**3.0.04 (UNTESTED: emulated only, never flashed)** adds monitor ops 09-0B (load a DSP program of ours, DSP write,
DSP read) and the gate that holds the stock host-port senders off while our program runs (our patch notes, not
public, "Loading a DSP program of ours"). dspload.s is linked on its own at 0xE000 (astation_dsp.STUBS), so the bytes in
the image are the bytes the RAM-only trial on 3.0.03 pokes (our trial script, not public); mon.s gets its entry points by --defsym.
The four gate entries (0x19C4, 0x1A20, 0x190C, 0x1A60) become `jmp @stub`: each displaced instruction is longer
than the 4 bytes overwritten, so ALL its bytes (6 or 8) are checked against stock, the stub's own copy of it is
checked against the same bytes, the stub's jump back must land on the resume address, and no branch or jump in
the stock code may land inside the displaced bytes; any difference refuses the build. Its files are named
astat3004-mon-UNTESTED.*, and our own sender's allow-list does not know them. Also op 0C, back to the stock DSP program
(dspload.s dl_stock): its own section, linked at astation_dsp.STOCK_AT above the monitor and written to dspstock.bin,
so dspload.bin (the .text at 0xE000) stays the bytes the RAM-only trial poked (TRIAL_DSPLOAD_SHA256; build.txt says
whether it still is); the stock code it calls (STOCK_CALLS) is checked against the stock bytes.

**3.0.05** is 3.0.04 plus monitor ops 0D/0E (staging a DSP program in pieces): mon.s's .ops5 section, linked at
0xDE00 (OPS5), the top 512 bytes of the staging RAM. Its files are named astat3005-mon-UNTESTED.* (the build's name
for it; how far it has been tried on a unit is in TESTED.md). Without --version the build is 3.0.01.

STOCK.syx must be Novation's astat2102.syx (checked by SHA-256). OUTDIR gets astat300N-mon.syx (the update
file), astat300N-mon.bin (the image), mon.lst (the monitor's listing at its address) and build.txt (every check).
Everything is built in a temporary folder inside OUTDIR and moved into place only once every check has passed, so
a failed build leaves OUTDIR as it was (never a new dspload.bin beside an old dspload.syms).
Nothing of Novation's goes in git: put OUTDIR outside the repository.

Changes to the 2.1.02 image, every one checked against the stock bytes before it is made:
  0x0104  image length 0xA800 -> 0xFA40 (143 blocks of 448). The writer stores the image's 32-bit sum right
          after it and writes whole 256-byte pages from 0x210000, so length + 4 must stay below 0x21FC00, the OS
          identity page (0x1F3A/0x1F6C); 0xFC00 would put the sum there (review B1, 24 Dec 2026)
  0x0108  block count 96 -> 143
  0x0138  version 11 02 (2.1.02) -> 18 01 (3.0.01); also the version bytes of every SysEx the unit sends
  0x29A6  cmp.b #3,r0l / bhi 0x2972  ->  jmp @mon_hdr
  0x29E0  cmp.b #3,r0l / beq 0x2A56  ->  jmp @mon_data
  0xF000  the monitor (mon.s, assembled and linked here); 0xA800-0xEFFF and the rest of the tail are zeros
  (3.0.04: 0x19C4, 0x1A20, 0x190C, 0x1A60 -> jmp @dl_h1..4; 0xE000 dspload.s; 0xF840 its .stock, dl_stock)
"""
import hashlib
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)        # astatdsp's firmware/: os_file.py and astation_dsp.py beside this file
import os_file  # noqa: E402
import astation_dsp as dsp  # noqa: E402  (3.0.04: the spec dspload.s is built from)

STOCK_SHA256 = '88619a106a9599fd43b3bfb8e2b17a4fd54f8d46bc9cdc40d8013bbfb9222d58'
# binutils for h8300-elf, found when used: first in H8300_PREFIX (one or more folders, separated as in PATH, each
# holding h8300-elf-as and the rest), then on PATH
AS, LD, OBJCOPY, OBJDUMP, NM = 'h8300-elf-as', 'h8300-elf-ld', 'h8300-elf-objcopy', 'h8300-elf-objdump', 'h8300-elf-nm'
TOOLS = (AS, LD, OBJCOPY, OBJDUMP, NM)


def tool(name):
    """The path of binutils tool `name`: from H8300_PREFIX's folders, then PATH; stops the build if it isn't there."""
    for d in filter(None, os.environ.get('H8300_PREFIX', '').split(os.pathsep)):
        for p in (os.path.join(d, name), os.path.join(d, 'bin', name)):
            if os.access(p, os.X_OK):
                return p
    p = shutil.which(name)
    if not p:
        sys.exit(f'{name} not found: put binutils for h8300-elf on PATH, or set H8300_PREFIX to the folder(s) that hold it')
    return p

BASE = 0xF000
BASES = {'3.0.03': 0xE800, '3.0.04': 0xE800, '3.0.05': 0xE800}   # 3.0.03 is too big for 0xF000-0xFA3F; stock uses RAM only up to about 0xB3EE
NEW_LEN = 0xFA40     # 143 blocks: length + 4 (the sum) must end below the identity page 0x21FC00 (review B1)
BUILDS = {
    # version: (version bytes, extra hooks {at: (stock hex, symbol, kind)}, assembler defines, file stem)
    # kind: jmp = 5A aa:24 over a 4-byte instruction; jsr = 5E aa:24 over a 4-byte call (the hook makes that call);
    # long = a 4-byte handler pointer in a table
    '3.0.01': (bytes([0x18, 0x01]), {}, [], 'astat3001-mon'),     # major 3 (bits 6-3), minor 0 (bits 2-0); 01
    '3.0.02': (bytes([0x18, 0x02]), {0x4D1E: ('sha256:b060f6a71d394303f746596ef379bf7e93aa09e8560cf9cd80cfdb5378694078:4', 'demo_ev', 'jmp')}, ['--defsym', 'DEMO_OUT=1'],
               'astat3002-mon'),
    '3.0.03': (bytes([0x18, 0x03]), {
        0x4D1E: ('sha256:b060f6a71d394303f746596ef379bf7e93aa09e8560cf9cd80cfdb5378694078:4', 'demo_ev', 'jmp'),
        0x4C10: ('sha256:7c4f7df2289bf176fbf57f838d84e1999dc996b8bec056a70f704c17e61d37fd:4', 'd_start', 'jsr'),     # bsr 0x49DC: the player starts
        0x4C74: ('sha256:fbf350e3c0f8b0b4a22219b8d34d958e6bec793d2c480c87cb8466ba4adff617:4', 'd_first', 'jsr'),     # bsr 0x4D3C: the first delta
        0x4C78: ('sha256:ffe6acff4717963b3712f683c185b0662e00a53da914c5cdeb601fcbf50b5aa2:4', 'd_tick', 'jsr'),      # bsr 0x4D5A: the loop's time check
        0x4CA2: ('sha256:36274aa9b096aed16228fce63b9381bce2736fb5a6f3aadc58354fc3137f357e:4', 'd_key', 'jsr'),       # jsr 0x420: the loop's key read
        0x4CCC: ('sha256:fc7b10e3c34917283af2ce704e102bb7068cfc579b0a4c5014d6a817cf5f276e:4', 'd_end', 'jsr'),       # bsr 0x6A00: the player ends
        0x33D4: ('sha256:1f4153d647c4bff8237c7a001df9e35d2108353c923aa5e371f9f96402453d7b:4', 'd_main', 'jsr'),      # bsr 0x3566: the main loop
        0x0E96: ('sha256:a5ac82b9c10979570b1ee171d5c349f203489ef5d9a83a529a3ec09ae809fbbf:4', 'd_f8', 'jsr'),        # bsr 0x1D5A: receive interrupt, an F8
        0xA602: ('sha256:105cadb2497128f1f8180e2bffbd11b89133fc625d95fe4063ac5ed090645249:4', 'd_eot', 'long'),      # song meta FF 2F
        0xA608: ('sha256:8442e9f6a9c53b26dae0e11c620152e74f07702c1f8f4a029da93e90d17d0354:4', 'd_tempo', 'long'),    # song meta FF 51
        0xA638: ('sha256:3515a6dad7e5fb4a2b4d7db6d25f187ebb7477a4dd43ec5ef39f96ae57e71ba3:4', 'd_meta', 'long'),     # song meta FF 7F
        0x9D00: ('sha256:6c9cafc507c3a986c6c8ea0a249288e7bb43c900c2f6520d922b4ba9f0a7a296:4', 'd_fa', 'long'),       # incoming FA
        0x9D06: ('sha256:b1980140c854e4c2bede0f69c1e82fdb09ce58a19961aa350980c62528bafdb9:4', 'd_fb', 'long'),       # incoming FB
        0x9D0C: ('sha256:b1980140c854e4c2bede0f69c1e82fdb09ce58a19961aa350980c62528bafdb9:4', 'd_fc', 'long'),       # incoming FC
    }, ['--defsym', 'DEMO_OUT=1', '--defsym', 'DEMO3=1'], 'astat3003-mon'),
}
BUILDS['3.0.04'] = (bytes([0x18, 0x04]), BUILDS['3.0.03'][1],
                    BUILDS['3.0.03'][2] + ['--defsym', 'DSPLOAD=1'], 'astat3004-mon-UNTESTED')
BUILDS['3.0.05'] = (bytes([0x18, 0x05]), BUILDS['3.0.03'][1],
                    BUILDS['3.0.04'][2] + ['--defsym', 'DSPLOAD2=1'], 'astat3005-mon-UNTESTED')
OPS5 = 0xDE00        # 3.0.05's ops 0D/0E (mon.s .ops5): the top 512 bytes of the staging RAM; op 0D stages below it
DL_BASE, DL_END = dsp.STUBS, dsp.STUBS_END   # dspload.s, below the monitor
DL_STACK, DL_STACK_SIZE = dsp.STUBS_END, 0x100  # dspload's own stack: its top, and the bytes below it kept free of code
STOCK_AT, STOCK_END = dsp.STOCK_AT, dsp.STOCK_END   # dspload.s's .stock section (dl_stock, op 0C), above the monitor
# dspload.s's .text as poked to 0xE000 by the RAM-only trial on 3.0.03 on 26 Dec 2026 (and still there until a power
# cycle), as our own capture of that run (not public) shows. dl_stock is in a section of its own so these stay
TRIAL_DSPLOAD_SHA256 = '2cbc94988918e56488c912e1208100c73c041dddb56d95a4f832de402c58eada'
# the stock code dl_stock calls once the stock program answers (our patch notes, not public, O4): name: (entry, the stock
# bytes there, what it is); each checked against the stock image, and the 3.0.03 image by our trial script
STOCK_CALLS = {
    'S_VOICES': (0x4EF6, 'sha256:b32c6f9ddee5ce14e38e5e6df1493a17234f8892a9727b371294a7b7212f7c40:6', '0x4EF4 after its 1/n table: the voice table as at boot, Y:0x2D'),
    'S_2C': (0x7750, 'sha256:ac29600afdd63f52c7192c054138857f4ec7bbc1d9f3a7335ad9369e179cd1c8:6', 'Y:0x2C = r6h (the edit of 0xA321, 0x37E6)'),
    'S_KNOB': (0x06EE, 'sha256:691094b9fed2d4b014759721217151d2a7b780aef700b66dba4b84d42aea0e78:6', 'r6l = the reading of knob slot r6l'),
    'S_VOLUME': (0x3572, 'sha256:42ba41e06958de733452c175a2b3c3cc85eaafbd4f4ef184a1975b1c1f7b213b:6', 'X:0x13 = the master volume for r6h'),
    'S_PROGRAM': (0x4228, 'sha256:4db42e35cf78f185dcc50afadf6df07576251ecbf7ec9b110edad4196542cd4b:6', '0x4214 after its copy from flash: the program from the edit buffer, Y:0x2B = 1'),
    'S_75D4': (0x75D4, 'sha256:e31b76272c5c875d69cf52536aacf2c220dba928196ce6d3b23640da4dbafc4f:6', 'as 0x41DC'),
    'S_PART': (0x69FA, 'sha256:877eeaec3ae777b4ef46eb79771101e71c2565198156e5fa41ec1f5927efe5ef:6', 'as 0x41E0-0x41E2, part r6l'),
    'S_COPY': (0x6C18, 'sha256:e0f4d8de273901393eedee42c4aed82afb1c9edc0f180791f9fd0d34c10b1281:6', 'the part to 0xA65E (0x5220 sends from there)'),
    'S_CTRL': (0x5220, 'sha256:15e8972842e3fbefefc2bddc4851bcdbb99ff6b39feafc9c8d971d6d63659dfb:6', 'X:0x14-0x16 from 0xA664, 0xA665, 0xA667'),
}
STOCK_DATA = {'A_2C': 0xA321, 'A_CTL1': 0xA664, 'A_CTL2': 0xA665, 'A_CTL3': 0xA667}
# the gate (3.0.04): entry: (all the displaced bytes, stub, resume address). Our patch notes (not public) H1-H4
GATES = {
    0x19C4: ('sha256:c6b99716cfbac0c8ac520d7444d2a1efb7b42dce9bce91d64d25e10b2d2ff5f8:6', 'dl_h1', 0x19CA),          # mov.l #0x800000,er5      (write, cached address)
    0x1A20: ('sha256:daaa06f8abcb2bf46c2ec3a6a9c8e51eec421f9e5d3322054159ac76059b1c20:8', 'dl_h2', 0x1A28),      # mov.b @(4:32,er5),r0l    (next data word)
    0x190C: ('sha256:daaa06f8abcb2bf46c2ec3a6a9c8e51eec421f9e5d3322054159ac76059b1c20:8', 'dl_h3', 0x1914),      # the same                 (address handshake)
    0x1A60: ('sha256:c6b99716cfbac0c8ac520d7444d2a1efb7b42dce9bce91d64d25e10b2d2ff5f8:6', 'dl_h4', 0x1A66),          # mov.l #0x800000,er5      (read-back)
}
CODE_END = 0x786E    # the H8 code ends here; the DSP program and the tables follow (see https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/a-station)

def stock_len(want):
    """A stock fragment as this public copy holds it: 'sha256:<hash>:<length>' (never the bytes)."""
    return int(want.rsplit(':', 1)[1])


def stock_ok(data, want):
    """Whether `data` are the stock bytes `want` names (by length and SHA-256)."""
    _, h, n = want.split(':')
    return len(data) == int(n) and hashlib.sha256(bytes(data)).hexdigest() == h

HOOKS = {0x29A6: ('sha256:59f43d2303aa627ccb31c0efe185287a4c57e46d7f6204669d71d77b7d99d50d:4', 'mon_hdr', 'jmp'), 0x29E0: ('sha256:c8fbd6704daaea9df88e86767ca7dac466c3cc52d62b3f537fe1b052070162a4:4', 'mon_data', 'jmp')}
OPCODE = {'jmp': b'\x5a', 'jsr': b'\x5e', 'long': b'\x00'}


def run(*cmd):
    if cmd[0] in TOOLS:
        cmd = (tool(cmd[0]), *cmd[1:])
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        sys.exit(f'{cmd[0]} failed:\n{r.stdout}{r.stderr}')
    return r.stdout


def check_branches(obj, elf, code, base, sections=None):
    """gas and ld do not range-check H8 pc-relative branches: an 8-bit displacement silently wraps (24 Dec 2026,
    the first emulated run: `beq op_poke` became `beq .-76`). So check every branch in the linked code lands on
    the symbol its relocation names. `sections`: {name: (base, code)} when there is more than .text (dspload.s's
    .stock). Returns the number checked; exits on a wrong one."""
    sections = sections or {'.text': (base, code)}
    syms_all = {}
    for line in run(NM, '-a', elf).splitlines():
        f = line.split(None, 2)
        if len(f) == 3:
            syms_all[f[2].replace('\x02', '^B')] = int(f[0], 16)     # objdump -r prints \x02 as ^B
    wrong, nrel, sec = [], 0, None
    for line in run(OBJDUMP, '-r', obj).splitlines():
        if line.startswith('RELOCATION RECORDS FOR ['):
            sec = line.split('[')[1].split(']')[0]
            continue
        f = line.split(None, 2)
        if len(f) != 3 or f[1] not in ('R_H8_PCREL8', 'R_H8_PCREL16'):
            continue
        if sec not in sections:
            sys.exit(f'a branch in section {sec}, which is not linked here')
        base, code = sections[sec]
        off, wide = int(f[0], 16), f[1] == 'R_H8_PCREL16'
        disp = int.from_bytes(code[off:off + (2 if wide else 1)], 'big', signed=True)
        target = base + off + (2 if wide else 1) + disp
        nrel += 1
        if syms_all.get(f[2]) != target:
            wrong.append(f'{base + off - 1:#x} -> {target:#x}, wanted {f[2]!r} at {syms_all.get(f[2], 0):#x}')
    if wrong:
        sys.exit('branches out of range (use the :16 form):\n  ' + '\n  '.join(wrong))
    return nrel


def link(src, base, entry, out, defs=(), stock=None, ops5=None):
    """Assemble and link one source at base; returns (obj, elf, code, symbols). With `stock` (dspload.s), its
    .stock section is linked there and written to dspstock.bin; with `ops5` (mon.s, 3.0.05) its .ops5 section is
    linked there and written to ops5.bin; code is then .text alone."""
    name = os.path.splitext(os.path.basename(src))[0]
    obj, elf, binf = (os.path.join(out, name + x) for x in ('.o', '.elf', '.bin'))
    run(AS, *defs, '-o', obj, src)
    extra = [f'--section-start=.stock={stock:#x}'] if stock is not None else []
    extra += [f'--section-start=.ops5={ops5:#x}'] if ops5 is not None else []
    run(LD, '-m', 'h8300helf', f'-Ttext={base:#x}', *extra, '-e', entry, '-o', elf, obj)
    if stock is not None or ops5 is not None:
        run(OBJCOPY, '-O', 'binary', '-j', '.text', elf, binf)
        if stock is not None:
            run(OBJCOPY, '-O', 'binary', '-j', '.stock', elf, os.path.join(out, 'dspstock.bin'))
        if ops5 is not None:
            run(OBJCOPY, '-O', 'binary', '-j', '.ops5', elf, os.path.join(out, 'ops5.bin'))
    else:
        run(OBJCOPY, '-O', 'binary', elf, binf)
    syms = {}
    for line in run(NM, elf).splitlines():
        a, _, sym = line.split()
        syms[sym] = int(a, 16)
    return obj, elf, open(binf, 'rb').read(), syms


def stock_targets(stock_bin):
    """({target: {mnemonics that reach it}}, {address of every instruction}) from a linear disassembly of the stock
    code (0x100 up to CODE_END). Linear: data inside the code could put it out of step, so check_gates also asks
    for an instruction at each entry and an rts just before it."""
    import re
    dis = run(OBJDUMP, '-D', '-b', 'binary', '-m', 'h8300h', '--start-address=0x100',
              f'--stop-address={CODE_END:#x}', stock_bin)
    out, starts = {}, {}
    for line in dis.splitlines():
        f = line.split('\t')
        if len(f) < 3 or not f[0].strip().endswith(':'):
            continue
        ins = ' '.join(f[2:]).strip()           # mnemonic TAB operands
        starts[int(f[0].strip()[:-1], 16)] = ins
        m = re.match(r'(b(ra|rn|hi|ls|cc|cs|hs|lo|ne|eq|vc|vs|pl|mi|ge|lt|gt|le|sr)|jmp|jsr)\b', ins)
        if not m:
            continue
        t = re.search(r'\((0x[0-9a-f]+)\)', ins) or re.search(r'@(0x[0-9a-f]+)(:24)?$', ins)
        if t:
            out.setdefault(int(t.group(1), 16), set()).add(m.group(1))
    return out, starts


def check_stock_calls(img, what):
    """dl_stock's stock entry points: the bytes there as STOCK_CALLS has them, the OS's copy of the stock program
    ending at its table. Returns log lines; exits on any difference."""
    bad = [f'{name} {at:#x}: {img[at:at + stock_len(want)].hex()} not as stock'
           for name, (at, want, _) in STOCK_CALLS.items() if not stock_ok(img[at:at + stock_len(want)], want)]
    try:
        dsp.stock_program(img)
    except dsp.DspError as e:
        bad.append(str(e))
    if bad:
        sys.exit(f'dl_stock refused ({what}):\n  ' + '\n  '.join(bad))
    return [f'dl_stock ({what}): the {len(STOCK_CALLS)} stock entries it calls as stock: '
            + ', '.join(f'{at:#x}' for at, _, _ in STOCK_CALLS.values())
            + f'; stock program and table {dsp.STOCK_IMAGE[0]:#x}-{dsp.STOCK_IMAGE[1] - 1:#x}, CRC {dsp.stock_crc(img):#06x}']


def dl_defsyms(img):
    """dspload.s's constants, from the spec (astation_dsp) and GATES, so the H8 code can't drift from parse_blob
    and h8_writes; dl_stock's from the stock image (img) and STOCK_CALLS."""
    _, words = dsp.stock_program(img)
    v = {'HOST': dsp.HOST, 'ICR': dsp.ICR, 'ISR': dsp.ISR, 'TXH': dsp.TXH, 'TXM': dsp.TXM, 'TXL': dsp.TXL,
         'PBDR': dsp.PBDR, 'SHADOW': dsp.PB_SHADOW, 'STAGE': dsp.STAGE, 'STAGE_END': dsp.STAGE_END,
         'HEAD': dsp.HEAD_LEN, 'XY_LIM': dsp.XY_LIMIT, 'MAX_RUN': dsp.MAX_RUN, 'TIMEOUT': dsp.OP_TIMEOUT_MS,
         'READY_TIMEOUT': dsp.OP_READY_MS, 'READY_ROUNDS': dsp.READY_ROUNDS, 'DLY_PASSES': dsp.STOCK_DELAY[0],
         'DLY_COUNT': dsp.STOCK_DELAY[1]}
    v['DL_STACK'] = DL_STACK
    v.update({'BOOT_AT': dsp.BOOT_IMAGE, 'BOOT_WORDS': len(words) + 2, 'EXP_AT': dsp.EXP_IMAGE,
              'STOCK_LEN': dsp.STOCK_IMAGE[1] - dsp.STOCK_IMAGE[0], 'STOCK_CRC': dsp.stock_crc(img),
              'EXP_ADDR': dsp.EXP_ADDR, 'EXP_WORDS': dsp.EXP_WORDS, 'RECIP_ADDR': dsp.RECIP_ADDR,
              'RECIP_WORDS': dsp.RECIP_WORDS, **STOCK_DATA})
    assert dsp.BOOT_IMAGE + 3 * (len(words) + 2) == dsp.EXP_IMAGE     # dl_stock's er4 runs on into the table
    for name, (at, _, _) in STOCK_CALLS.items():
        v[name] = at
    for at, (_, stub, resume) in GATES.items():
        v[f'H{stub[-1]}_AT'] = at
        v[f'H{stub[-1]}_RES'] = resume
    return [x for k, n in v.items() for x in ('--defsym', f'{k}={n:#x}')]


def check_gates(stock_img, dl_code, dl_syms, stock_bin):
    """3.0.04's gate entries: every displaced byte as stock, the stub's copy the same bytes followed by
    jmp @resume:24, no stock branch landing inside the displaced bytes, and (since a gated stub ends in rts) every
    arrival at the entry a call: only bsr/jsr name it, and the instruction before it is an rts, so nothing falls
    into it. Returns log lines; exits on any difference."""
    log, bad = [], []
    targets, starts = stock_targets(stock_bin)
    for at, (want, stub, resume) in GATES.items():
        n = resume - at
        if stock_len(want) != n:
            bad.append(f'{at:#x}: table length {stock_len(want)} is not resume - entry {n}')
        if not stock_ok(stock_img[at:resume], want):
            bad.append(f'{at:#x}: the stock bytes are not as expected')
        d = dl_syms[stub + '_disp'] - DL_BASE
        if dl_code[d:d + n] != stock_img[at:resume]:
            bad.append(f'{stub}: the displaced copy is not the stock bytes')
        back = dl_code[d + n:d + n + 4]
        if back != b'\x5a' + resume.to_bytes(3, 'big'):
            bad.append(f'{stub}: after the copy {back.hex()}, want jmp @{resume:#x}:24')
        inside = sorted(t for t in targets if at < t < resume)
        if inside:
            bad.append(f'{at:#x}: stock code branches into the displaced bytes at {[hex(t) for t in inside]}')
        how = targets.get(at, set())
        if not how or how - {'bsr', 'jsr'}:
            bad.append(f'{at:#x}: reached by {sorted(how) or "nothing named"}, not only by calls (a gated stub rts)')
        if at not in starts or starts.get(at - 2) != 'rts' or stock_img[at - 2:at] != b'\x54\x70':
            bad.append(f'{at:#x}: no instruction there in the disassembly, or no rts just before it')
        log.append(f'gate {at:#x}: {n} displaced bytes {want} as stock; {stub} {dl_syms[stub]:#x} runs the same '
                   f'bytes and resumes at {resume:#x}; no stock branch lands in {at + 1:#x}-{resume - 1:#x}; '
                   f'reached only by {"/".join(sorted(how))}, after an rts')
    if bad:
        sys.exit('gate refused:\n  ' + '\n  '.join(bad))
    log.append(f'gate: {len(targets)} branch/jump/call targets in the stock code 0x100-{CODE_END:#x} checked '
               '(linear disassembly; computed jumps through tables not covered)')
    return log


def main():
    stock_path, final = sys.argv[1], sys.argv[2]
    ver = sys.argv[sys.argv.index('--version') + 1] if '--version' in sys.argv else '3.0.01'
    os.makedirs(final, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix='.build-', dir=final)
    try:
        build(stock_path, tmp, ver, final)
        for name in sorted(os.listdir(tmp)):                 # every check passed: only now replace the old files
            os.replace(os.path.join(tmp, name), os.path.join(final, name))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def build(stock_path, out, ver, final):
    global HOOKS, BASE
    BASE = BASES.get(ver, BASE)
    VERSION, extra, defs, stem = BUILDS[ver]
    HOOKS = {**HOOKS, **extra}
    log = []
    raw = open(stock_path, 'rb').read()
    sha = hashlib.sha256(raw).hexdigest()
    if sha != STOCK_SHA256:
        sys.exit(f'{stock_path} is not Novation 2.1.02 (sha256 {sha})')
    img, rep = os_file.decode(raw)
    log += ['stock: ' + line for line in rep]
    img = bytearray(img)
    assert len(img) == 0xA800 and img[0x104:0x108] == (0xA800).to_bytes(4, 'big')
    assert img[0x108:0x10A] == (96).to_bytes(2, 'big') and img[0x138:0x13A] == b'\x11\x02'
    for at, (want, _, _) in HOOKS.items():
        assert stock_ok(img[at:at + 4], want), f'the stock bytes at {at:#x} are not as expected'

    dl = ver in ('3.0.04', '3.0.05')
    o5 = ver == '3.0.05'
    if dl:
        log.append('UNTESTED: OS 3.0.05 (ops 0D/0E) is emulated only and has never been flashed' if o5 else
                   'UNTESTED: OS 3.0.04 is emulated only and has never been flashed; our own sender knows it (flash prep, in our notes, not public)')
        log += check_stock_calls(img, 'the stock image')
        dobj, delf, dl_code, dl_syms = link(os.path.join(HERE, 'dspload.s'), DL_BASE, 'dl_load', out,
                                            dl_defsyms(img), stock=STOCK_AT)
        st_code = open(os.path.join(out, 'dspstock.bin'), 'rb').read()
        if DL_BASE + len(dl_code) > DL_STACK - DL_STACK_SIZE:
            sys.exit(f'dspload too big: {len(dl_code)} bytes (its stack needs {DL_STACK_SIZE} below {DL_STACK:#x})')
        if dl_syms.get('dl_stock') != STOCK_AT or STOCK_AT + len(st_code) > STOCK_END:
            sys.exit(f'dl_stock: {len(st_code)} bytes at {dl_syms.get("dl_stock", 0):#x}, must start at {STOCK_AT:#x} '
                     f'and end by {STOCK_END:#x}')
        nb = check_branches(dobj, delf, dl_code, DL_BASE, {'.text': (DL_BASE, dl_code), '.stock': (STOCK_AT, st_code)})
        sha = hashlib.sha256(dl_code).hexdigest()
        log.append(f'dspload: {len(dl_code)} bytes at {DL_BASE:#x}-{DL_BASE + len(dl_code) - 1:#x} (sha256 {sha}: '
                   + ('the bytes the RAM-only trial poked on 26 Dec' if sha == TRIAL_DSPLOAD_SHA256 else
                      'NOT the bytes the RAM-only trial poked on 26 Dec') + f'), its stack '
                   f'{DL_STACK - DL_STACK_SIZE:#x}-{DL_STACK - 1:#x}; dl_stock {len(st_code)} bytes at '
                   f'{STOCK_AT:#x}-{STOCK_AT + len(st_code) - 1:#x}; all {nb} pc-relative branches land on their '
                   'symbols; ' + ', '.join(f'{n} {dl_syms[n]:#x}' for n in sorted(dl_syms) if n.startswith('dl_')))
        stock_bin = os.path.join(out, 'stock-2102.bin')
        try:
            open(stock_bin, 'wb').write(img)
            log += check_gates(img, dl_code, dl_syms, stock_bin)
        finally:
            if os.path.exists(stock_bin):
                os.remove(stock_bin)          # Novation's bytes: not kept beside the build, on any path
        defs = defs + [x for k in ('load', 'write', 'read', 'gate', 'stock')
                       for x in ('--defsym', f'DL_{k.upper()}={dl_syms["dl_" + k]:#x}')]

    # assemble and link the monitor at BASE (3.0.05: and its .ops5 at OPS5)
    if o5:
        defs = defs + ['--defsym', f'OPS5={OPS5:#x}']
    obj, elf, code, syms = link(os.path.join(HERE, 'mon.s'), BASE, 'mon_hdr', out, defs, ops5=OPS5 if o5 else None)
    o5_code = open(os.path.join(out, 'ops5.bin'), 'rb').read() if o5 else b''
    if o5 and (syms.get('x_load') != OPS5 or OPS5 + len(o5_code) > DL_BASE):
        sys.exit(f'.ops5: {len(o5_code)} bytes at {syms.get("x_load", 0):#x}, must start at {OPS5:#x} and end by {DL_BASE:#x}')
    nrel = check_branches(obj, elf, code, BASE, {'.text': (BASE, code), '.ops5': (OPS5, o5_code)} if o5 else None)
    if o5:
        log.append(f'.ops5 (ops 0D, 0E): {len(o5_code)} bytes at {OPS5:#x}-{OPS5 + len(o5_code) - 1:#x}; op 0D stages '
                   f'only below {OPS5:#x}')
    log.append(f'branches: all {nrel} pc-relative branches land on their symbols')
    if BASE + len(code) > (STOCK_AT if dl else NEW_LEN):
        sys.exit(f'monitor too big: {len(code)} bytes' + (f' (dl_stock starts at {STOCK_AT:#x})' if dl else ''))
    log.append(f'OS {ver}: monitor: {len(code)} bytes at {BASE:#x}-{BASE + len(code) - 1:#x}; '
               + ', '.join(f'{n} {syms[n]:#x}' for n in sorted({s for _, s, _ in HOOKS.values()})))

    img += bytes(NEW_LEN - len(img))
    img[BASE:BASE + len(code)] = code
    for at, (_, sym, kind) in HOOKS.items():
        img[at:at + 4] = OPCODE[kind] + syms[sym].to_bytes(3, 'big')     # jmp/jsr @aa:24, or a long
    if o5:
        img[OPS5:OPS5 + len(o5_code)] = o5_code
    if dl:
        img[DL_BASE:DL_BASE + len(dl_code)] = dl_code
        img[STOCK_AT:STOCK_AT + len(st_code)] = st_code
        for at, (_, stub, _) in GATES.items():
            img[at:at + 4] = b'\x5a' + dl_syms[stub].to_bytes(3, 'big')       # jmp @stub:24
    img[0x104:0x108] = NEW_LEN.to_bytes(4, 'big')
    img[0x108:0x10A] = (NEW_LEN // os_file.BLOCK).to_bytes(2, 'big')
    img[0x138:0x13A] = VERSION

    syx = os_file.encode(bytes(img))
    back, rep = os_file.decode(syx)
    assert back == bytes(img)
    log += ['built: ' + line for line in rep]
    # every byte that differs from stock lies in a change listed above
    stock = os_file.decode(raw)[0] + bytes(NEW_LEN - 0xA800)
    allowed = [(0x104, 0x10A), (0x138, 0x13A), (BASE, BASE + len(code))] + [(at, at + 4) for at in HOOKS]
    if dl:
        allowed += [(DL_BASE, DL_BASE + len(dl_code)), (STOCK_AT, STOCK_AT + len(st_code))] \
            + [(at, at + 4) for at in GATES]
    if o5:
        allowed += [(OPS5, OPS5 + len(o5_code))]
    stray = [i for i in range(NEW_LEN) if img[i] != stock[i] and not any(a <= i < b for a, b in allowed)]
    assert not stray, f'unexpected changes at {stray[:8]}'
    log.append('diff against stock: only the listed changes')

    binp = os.path.join(out, stem + '.bin')
    open(binp, 'wb').write(img)
    for at, (_, sym, kind) in HOOKS.items():
        if kind == 'long':
            log.append(f'pointer {at:#x}: {img[at:at + 4].hex()} ({sym})')
            continue
        dis = run(OBJDUMP, '-D', '-b', 'binary', '-m', 'h8300h', f'--start-address={at:#x}',
                  f'--stop-address={at + 4:#x}', binp)
        log.append('hook ' + dis.strip().splitlines()[-1].strip())
    if dl:
        for at in GATES:
            dis = run(OBJDUMP, '-D', '-b', 'binary', '-m', 'h8300h', f'--start-address={at:#x}',
                      f'--stop-address={at + 4:#x}', binp)
            log.append('gate ' + dis.strip().splitlines()[-1].strip())
        open(os.path.join(out, 'dspload.lst'), 'w').write(run(OBJDUMP, '-d', delf).replace(out, final))
        open(os.path.join(out, 'dspload.syms'), 'w').write(''.join(f'{v:06x} {k}\n' for k, v in sorted(dl_syms.items())))
    open(os.path.join(out, 'mon.lst'), 'w').write(run(OBJDUMP, '-d', elf).replace(out, final))
    open(os.path.join(out, stem + '.syx'), 'wb').write(syx)
    log.append(stem + '.syx sha256 ' + hashlib.sha256(syx).hexdigest())
    log.append(stem + '.bin sha256 ' + hashlib.sha256(img).hexdigest())
    open(os.path.join(out, 'build.txt'), 'w').write('\n'.join(log) + '\n')
    print('\n'.join(log))


if __name__ == '__main__':
    main()
