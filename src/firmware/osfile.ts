// The A-Station's OS update file: decode and encode. A port of our os_file.py, in this repo as firmware/os_file.py (the framing read
// from the OS's own receiver and sender), with the same checks. Every message, after F0, is
//   00 20 29 01 40 7F <type> 00 <ver hi> <ver lo> <14-bit 0> ... F7
// 7F start: block count (14-bit), image length (32-bit); 7E data: block number, 32 groups of 8 x 14-bit, block sum;
// 7D end: the sum of every image word. 14-bit values are two 7-bit bytes, low first; 32-bit values five (14+14+4).
// A sum is the 32-bit total of the image's big-endian 16-bit words.

export const BLOCK = 448; // 32 groups x 7 words x 2 bytes
const HEADER = [0x00, 0x20, 0x29, 0x01];
const PRODUCT = 0x40; // A-Station (0x41 would be the K-Station)

export class FirmwareFileError extends Error {}

const at = (b: Uint8Array, i: number): number => b[i] ?? 0;
const v14 = (b: Uint8Array, i: number) => at(b, i) | (at(b, i + 1) << 7);
const v32 = (b: Uint8Array, i: number) =>
  (v14(b, i) | (v14(b, i + 2) << 14) | ((at(b, i + 4) & 0xf) << 28)) >>> 0;

export function wordSum(data: Uint8Array, from = 0, to = data.length): number {
  let s = 0;
  for (let i = from; i < to; i += 2) s = (s + ((at(data, i) << 8) | at(data, i + 1))) >>> 0;
  return s;
}

/** The messages of a file, each without its F0 and F7. Refuses bytes outside F0..F7. */
export function messages(raw: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < raw.length) {
    if (raw[i] !== 0xf0) throw new FirmwareFileError(`byte ${i} is not the start of a message`);
    const j = raw.indexOf(0xf7, i);
    if (j < 0) throw new FirmwareFileError("the last message has no end");
    out.push(raw.subarray(i + 1, j));
    i = j + 1;
  }
  return out;
}

export interface Decoded {
  image: Uint8Array;
  version: [number, number];
  blocks: number;
  report: string[];
}

export function decode(raw: Uint8Array): Decoded {
  const msgs = messages(raw);
  if (msgs.length < 3) throw new FirmwareFileError("too few messages for an OS update file");
  for (const m of msgs) {
    if (m.length < 8 || HEADER.some((b, k) => at(m, k) !== b) || at(m, 4) !== PRODUCT || at(m, 5) !== 0x7f)
      throw new FirmwareFileError("not an A-Station OS update message");
  }
  const start = msgs[0]!, end = msgs[msgs.length - 1]!, blocks = msgs.slice(1, -1);
  if (at(start, 6) !== 0x7f || at(end, 6) !== 0x7d || blocks.some((m) => at(m, 6) !== 0x7e))
    throw new FirmwareFileError("the messages are not start, data..., end");
  const ver: [number, number] = [at(start, 8), at(start, 9)];
  const count = v14(start, 12), length = v32(start, 14);
  if (count !== blocks.length) throw new FirmwareFileError(`the start says ${count} blocks, the file has ${blocks.length}`);
  const image = new Uint8Array(count * BLOCK);
  blocks.forEach((m, k) => {
    if (m.length !== 538 || at(m, 8) !== ver[0] || at(m, 9) !== ver[1] || v14(m, 12) !== k || v14(m, 14) !== 32)
      throw new FirmwareFileError(`block ${k}: bad header`);
    const base = k * BLOCK;
    for (let g = 0; g < 32; g++) {
      const p: number[] = [];
      for (let i = 0; i < 16; i += 2) p.push(v14(m, 16 + g * 16 + i));
      for (let i = 0; i < 7; i++) {
        // ((p[i] >> 2i) | (p[i+1] << (14 - 2i))) & 0xFFFF
        const w = (((p[i] ?? 0) >>> (2 * i)) | ((p[i + 1] ?? 0) << (14 - 2 * i))) & 0xffff;
        image[base + g * 14 + 2 * i] = w >> 8;
        image[base + g * 14 + 2 * i + 1] = w & 0xff;
      }
    }
    if (wordSum(image, base, base + BLOCK) !== v32(m, 528) || m.subarray(533, 538).some((b) => b !== 0))
      throw new FirmwareFileError(`block ${k}: its sum does not match`);
  });
  if (image.length !== length) throw new FirmwareFileError(`length ${image.length}, the start says ${length}`);
  if (wordSum(image) !== v32(end, 12) || at(end, 8) !== ver[0] || at(end, 9) !== ver[1])
    throw new FirmwareFileError("the end message's total sum does not match");
  const hex = (n: number) => "0x" + n.toString(16);
  return {
    image, version: ver, blocks: count,
    report: [`version ${ver[0].toString(16)} ${ver[1].toString(16)}, ${count} blocks, ${hex(length)} bytes: every check passes`],
  };
}

const p14 = (v: number) => [v & 0x7f, (v >> 7) & 0x7f];
const p32 = (v: number) => [...p14(v & 0x3fff), ...p14((v >>> 14) & 0x3fff), (v >>> 28) & 0xf];

/** The inverse of decode: an update file for `image`, its version from the word at 0x138. */
export function encode(image: Uint8Array): Uint8Array {
  const desc = ((at(image, 0x104) << 24) | (at(image, 0x105) << 16) | (at(image, 0x106) << 8) | at(image, 0x107)) >>> 0;
  if (desc !== image.length) throw new FirmwareFileError("the descriptor length at 0x104 is not the image length");
  if (image.length + 4 > 0xfc00) throw new FirmwareFileError("the image would reach the OS identity page");
  if (image.length % BLOCK) throw new FirmwareFileError("the image is not a whole number of blocks");
  const ver = [at(image, 0x138), at(image, 0x139)];
  const head = [...HEADER, PRODUCT, 0x7f];
  const count = image.length / BLOCK;
  const out: number[] = [];
  out.push(0xf0, ...head, 0x7f, 0x00, ...ver, ...p14(0), ...p14(count), ...p32(image.length), ...new Array(10).fill(0), 0xf7);
  for (let k = 0; k < count; k++) {
    const base = k * BLOCK;
    const body: number[] = [];
    for (let g = 0; g < 32; g++) {
      let s = 0n;
      for (let i = 0; i < 7; i++) {
        const w = (at(image, base + g * 14 + 2 * i) << 8) | at(image, base + g * 14 + 2 * i + 1);
        s |= BigInt(w) << BigInt(16 * i);
      }
      for (let j = 0; j < 8; j++) body.push(...p14(Number((s >> BigInt(14 * j)) & 0x3fffn)));
    }
    out.push(0xf0, ...head, 0x7e, 0x00, ...ver, ...p14(0), ...p14(k), ...p14(32), ...body,
      ...p32(wordSum(image, base, base + BLOCK)), 0, 0, 0, 0, 0, 0xf7);
  }
  out.push(0xf0, ...head, 0x7d, 0x00, ...ver, ...p14(0), ...p32(wordSum(image)), ...new Array(10).fill(0), 0xf7);
  return Uint8Array.from(out);
}
