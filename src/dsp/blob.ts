/** The staging blob OS 3.0.05's op 09 loads a DSP program of ours from, as bytes. Pure: no port, no timers.
 *
 *  A port of our `astation_dsp.py` (in this repo as `firmware/astation_dsp.py`): `crc16`, `bootstrap`, `check_program`, `dsp_address`,
 *  `stage_blob` and `parse_blob`, check for check and in the same order, so the demo unit refuses what the unit's `dl_load`
 *  refuses. `tests/vectors/dsp.json` holds blobs made by that file; `tests/dsp.test.ts` holds this one to them byte for byte.
 *
 *      "DL" 02, flags, total length, table count, nonce             10 bytes (16-bit fields big-endian, at even offsets)
 *      the bootstrap stream: count, load, program, 3 bytes a word     padded to an even length with a zero
 *      each table: H8 DSP address (bit 15 = Y), n 1..1000, n words    each padded to an even length
 *      CRC-16/CCITT-FALSE of everything before it
 *
 *  Also the exponential table brass1 needs at Y:0x200, computed here (the stock OS has its own copy, which is Novation's
 *  and is never shipped): round(0x400000 * 2^(i/512)), i = 0..511. */

export const STAGE = 0xb400; // the blob's place in H8 RAM
export const STAGE_END = 0xe000; // what parse_blob allows; op 0D on 3.0.05 stages only below OPS5
export const OPS5 = 0xde00; // 3.0.05's ops 0D and 0E live here: op 0D refuses anything at or past it
export const HEAD_LEN = 10;
export const MAX_RUN = 1000;
export const P_RAM_WORDS = 0xc00;
export const XY_LIMIT = 0x1600;
export const VECTORS = 0x40;
export const FLAG_HIGH = 0x01;
export const MAGIC = [0x44, 0x4c, 0x02] as const; // "DL" 02
export const USED_MAGIC = [0x00, 0x4c, 0x02] as const; // what op 09 leaves of the magic once it has checked a blob

/** The refusal codes of ops 09, 0C, 0D and 0E (mon.s, dspload.s; reply 08 7F <op> <code>). */
export const REFUSE = { length: 0x02, address: 0x03, playing: 0x05, blob: 0x06, noAnswer: 0x07, used: 0x08, notNow: 0x09 } as const;

export class DspError extends Error {
  /** the refusal op 09 gives for it */
  constructor(msg: string, readonly code: number = REFUSE.blob) {
    super(msg);
    this.name = "DspError";
  }
}

export type Space = "x" | "y";
export type Table = readonly [Space, number, readonly number[]];

const hx = (n: number) => `0x${n.toString(16)}`;

/** CRC-16/CCITT-FALSE (polynomial 0x1021, start 0xFFFF): what op 09 computes over the blob. */
export function crc16(data: ArrayLike<number>, from = 0, to = data.length): number {
  let crc = 0xffff;
  for (let i = from; i < to; i++) {
    crc ^= (data[i] ?? 0) << 8;
    for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

/** The H8's 16-bit DSP address: x or y and 0..0x7FFF, bit 15 = Y. */
export function dspAddress(space: Space, addr: number): number {
  if ((space !== "x" && space !== "y") || !(Number.isInteger(addr) && addr >= 0 && addr < 0x8000)) throw new DspError(`no host-port address for ${space}:${hx(addr)} (x or y, 0..0x7FFF)`);
  return addr | (space === "y" ? 0x8000 : 0);
}

/** The words of a DSP56300 host bootstrap: count, load address, program. Refuses what P RAM can't hold. */
export function bootstrap(load: number, words: readonly number[]): number[] {
  if (!words.length || load < 0 || load + words.length > P_RAM_WORDS) throw new DspError(`${words.length} words at P:${hx(load)} do not fit in P RAM (0..${hx(P_RAM_WORDS - 1)})`);
  if (words.some((w) => !(Number.isInteger(w) && w >= 0 && w <= 0xffffff))) throw new DspError("a program word is not 24 bits");
  return [words.length, load, ...words];
}

/** Our program: loaded at P:0 and covering the vectors P:0-0x3F, inside P RAM. */
export function checkProgram(load: number, words: readonly number[]): number[] {
  if (load !== 0 || words.length < VECTORS) throw new DspError(`program of ${words.length} words at P:${hx(load)}: must load at P:0 and cover P:0-${hx(VECTORS - 1)}`);
  return bootstrap(load, words);
}

const put24 = (b: number[], w: number) => b.push((w >> 16) & 0xff, (w >> 8) & 0xff, w & 0xff);
const put16 = (b: number[], v: number) => b.push((v >> 8) & 0xff, v & 0xff);
const even = (b: number[]) => void (b.length % 2 && b.push(0));
const get16 = (b: ArrayLike<number>, at: number) => (((b[at] ?? 0) << 8) | (b[at + 1] ?? 0)) >>> 0;
const get24 = (b: ArrayLike<number>, at: number) => (((b[at] ?? 0) << 16) | ((b[at + 1] ?? 0) << 8) | (b[at + 2] ?? 0)) >>> 0;

/** The bytes the H8 holds before op 09: stage_blob. `nonce`: the 16-bit number op 09 must carry. */
export function stageBlob(load: number, words: readonly number[], tables: readonly Table[] = [], nonce = 0, high = false): Uint8Array {
  if (!(Number.isInteger(nonce) && nonce >= 0 && nonce <= 0xffff)) throw new DspError("nonce is 16 bits");
  const limit = high ? 0x8000 : XY_LIMIT;
  const body: number[] = [];
  for (const w of checkProgram(load, words)) put24(body, w);
  even(body);
  let ntab = 0;
  for (const [space, addr, ws] of tables) {
    const a = dspAddress(space, addr);
    if (!ws.length || addr + ws.length > limit) throw new DspError(`table of ${ws.length} words at ${space}:${hx(addr)} does not fit below ${hx(limit)}`);
    for (let i = 0; i < ws.length; i += MAX_RUN) {
      const run = ws.slice(i, i + MAX_RUN);
      put16(body, a + i);
      put16(body, run.length);
      for (const w of run) {
        if (!(Number.isInteger(w) && w >= 0 && w <= 0xffffff)) throw new DspError(`word ${hx(w)} is not 24 bits`);
        put24(body, w);
      }
      even(body);
      ntab++;
    }
  }
  const total = HEAD_LEN + body.length + 2;
  if (total > STAGE_END - STAGE) throw new DspError(`blob of ${total} bytes does not fit in H8 RAM ${hx(STAGE)}-${hx(STAGE_END - 1)}`);
  const head: number[] = [...MAGIC, high ? FLAG_HIGH : 0];
  put16(head, total);
  put16(head, ntab);
  put16(head, nonce);
  const blob = [...head, ...body];
  put16(blob, crc16(blob));
  return Uint8Array.from(blob);
}

export interface Parsed {
  load: number;
  words: number[];
  /** [H8 DSP address, words] */
  tables: [number, number[]][];
}

/** A staging blob checked as op 09 checks it before it resets the DSP: parse_blob. `addr` and `n` are op 09's address and
 *  length, `nonce` its payload. DspError, with op 09's refusal code, if anything is off. */
export function parseBlob(blob: Uint8Array, nonce: number, addr = STAGE, n = blob.length): Parsed {
  if (addr % 2 || addr < STAGE || addr + n > STAGE_END) throw new DspError(`blob at ${hx(addr)} + ${n} is not inside ${hx(STAGE)}-${hx(STAGE_END - 1)} at an even address`, REFUSE.address);
  if (n % 2 || n < HEAD_LEN + 2) throw new DspError(`length ${n} is odd or shorter than a header and a CRC`, REFUSE.length);
  if (USED_MAGIC.every((b, i) => blob[i] === b)) throw new DspError("this blob was used by an earlier load (its magic is cleared): that load ran", REFUSE.used);
  if (blob.length < HEAD_LEN + 2 || !MAGIC.every((b, i) => blob[i] === b) || (blob[3] ?? 0) & ~FLAG_HIGH) throw new DspError("not a DSP staging blob");
  const total = get16(blob, 4), ntab = get16(blob, 6);
  if (total !== n || total !== blob.length || total % 2) throw new DspError(`length ${total} does not match the request (${n}) or is odd`);
  if (get16(blob, 8) !== nonce) throw new DspError("nonce does not match the request");
  if (crc16(blob, 0, blob.length - 2) !== get16(blob, blob.length - 2)) throw new DspError("CRC wrong");
  const limit = (blob[3] ?? 0) & FLAG_HIGH ? 0x8000 : XY_LIMIT;
  const end = total - 2;
  let pos = HEAD_LEN;
  const take = (k: number) => {
    if (pos + 3 * k > end) throw new DspError("blob ends early");
    const out = Array.from({ length: k }, (_, i) => get24(blob, pos + 3 * i));
    pos += 3 * k;
    return out;
  };
  const pad = () => {
    if (pos % 2) {
      if (pos >= end || blob[pos]) throw new DspError(`pad byte at ${pos} missing or not zero`);
      pos++;
    }
  };
  const [count = 0, load = 0] = take(2);
  const words = take(count);
  checkProgram(load, words);
  pad();
  if (ntab * 6 > end - pos) throw new DspError(`${ntab} tables cannot fit in the ${end - pos} bytes left`);
  const tables: [number, number[]][] = [];
  for (let t = 0; t < ntab; t++) {
    if (pos + 4 > end) throw new DspError("blob ends early");
    const a = get16(blob, pos), k = get16(blob, pos + 2);
    pos += 4;
    if (!(k >= 1 && k <= MAX_RUN) || (a & 0x7fff) + k > limit) throw new DspError(`table of ${k} words at ${hx(a)} refused (1..${MAX_RUN} words, below ${hx(limit)})`);
    tables.push([a, take(k)]);
    pad();
  }
  if (pos !== end) throw new DspError("bytes left over after the last table");
  return { load, words, tables };
}

export const EXP_ADDR = 0x200; // Y:0x200
export const EXP_WORDS = 0x200;
/** The exponential table at Y:0x200: round(0x400000 * 2^(i/512)), clamped to 0x7FFFFF. Ours, computed: not the stock copy. */
export function expTable(): number[] {
  return Array.from({ length: EXP_WORDS }, (_, i) => Math.min(0x7fffff, Math.round(0x400000 * 2 ** (i / EXP_WORDS))));
}
