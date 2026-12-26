// The firmware modules (src/firmware). Without Novation's file the codec is tested on a made-up image; with it
// (STOCK_SYX=path/to/astat2102.syx, local only, never in the repo) the whole recipe is checked to give our file.
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { BLOCK, decode, encode, FirmwareFileError } from "../src/firmware/osfile";
import { makeFirmware } from "../src/firmware/make";
import { sendFirmware } from "../src/firmware/send";
import { RESULT_SHA256 } from "../src/firmware/recipe";

function fakeImage(blocks = 3): Uint8Array {
  const img = new Uint8Array(blocks * BLOCK);
  for (let i = 0; i < img.length; i++) img[i] = (i * 37 + 11) & 0xff;
  const n = img.length;
  img.set([n >>> 24, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff], 0x104);
  img.set([0x18, 0x05], 0x138);
  return img;
}

describe("osfile", () => {
  it("encodes and decodes a made-up image back to itself", () => {
    const img = fakeImage();
    const d = decode(encode(img));
    expect(d.image).toEqual(img);
    expect(d.version).toEqual([0x18, 0x05]);
    expect(d.blocks).toBe(3);
  });
  it("refuses a file with a changed byte", () => {
    const syx = encode(fakeImage());
    syx[100] = (syx[100] ?? 0) ^ 1;
    expect(() => decode(syx)).toThrow(FirmwareFileError);
  });
  it("refuses something that is not an update file", () => {
    expect(() => decode(Uint8Array.from([0xf0, 1, 2, 0xf7]))).toThrow(FirmwareFileError);
  });
});

describe("makeFirmware", () => {
  it("refuses a file that is not Novation's 2.1.02, in words", async () => {
    await expect(makeFirmware(encode(fakeImage()))).rejects.toThrow(/not Novation's OS 2.1.02/);
  });
  const stock = process.env.STOCK_SYX;
  it.skipIf(!stock || !existsSync(stock))("makes our 3.0.05 from Novation's file, byte for byte", async () => {
    const m = await makeFirmware(new Uint8Array(readFileSync(stock!)));
    expect(m.resultSha).toBe(RESULT_SHA256);
    expect(m.messages).toBe(145);
  });
});

describe("sendFirmware", () => {
  it("sends every message, in order, one at a time, with progress", async () => {
    const syx = encode(fakeImage());
    const sent: Uint8Array[] = [];
    const prog: number[] = [];
    const n = await sendFirmware((m) => { sent.push(m); }, syx, { gapMs: 0, onProgress: (k) => prog.push(k), sleep: async () => {} });
    expect(n).toBe(5);
    expect(sent.map((m) => m[0])).toEqual([0xf0, 0xf0, 0xf0, 0xf0, 0xf0]);
    expect(Uint8Array.from(sent.flatMap((m) => [...m]))).toEqual(syx);
    expect(prog).toEqual([1, 2, 3, 4, 5]);
  });
  it("stops when asked, before the next message", async () => {
    const ac = new AbortController();
    const sent: Uint8Array[] = [];
    await expect(sendFirmware((m) => { sent.push(m); if (sent.length === 2) ac.abort(); }, encode(fakeImage()),
      { signal: ac.signal, sleep: async () => {} })).rejects.toThrow(/stopped/);
    expect(sent.length).toBe(2);
  });
});
