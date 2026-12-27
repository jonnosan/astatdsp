// The firmware modules (src/firmware). Without Novation's file the codec is tested on a made-up image; with it
// (STOCK_SYX=path/to/astat2102.syx, local only, never in the repo) the whole recipe is checked to give our file.
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { BLOCK, decode, encode, FirmwareFileError } from "../src/firmware/osfile";
import { makeFirmware } from "../src/firmware/make";
import { sendPaced, sha256 } from "../src/fwbridge";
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

describe("sending it", () => {
  const port = (send: (m: Uint8Array) => void) => ({ name: "t", send, listen: () => () => undefined, close: () => undefined });
  const go = async (send: (m: Uint8Array) => void, o: Partial<Parameters<typeof sendPaced>[2]> = {}) => {
    const syx = encode(fakeImage());
    return sendPaced(port(send), syx, { sha: await sha256(syx), gapMs: 0, signal: new AbortController().signal, onProgress: () => undefined, ...o });
  };
  it("sends every message, in order, one at a time, with progress", async () => {
    const sent: Uint8Array[] = [], prog: number[][] = [];
    expect(await go((m) => void sent.push(m), { gapMs: 2, onProgress: (...a) => prog.push(a) })).toBe(5);
    expect(Uint8Array.from(sent.flatMap((m) => [...m]))).toEqual(encode(fakeImage()));
    expect(prog).toEqual([[1, 5, 8], [2, 5, 6], [3, 5, 4], [4, 5, 2], [5, 5, 0]]);
  });
  it("stops when asked, before the next message", async () => {
    const ac = new AbortController();
    let n = 0;
    await expect(go(() => { if (++n === 2) ac.abort(); }, { signal: ac.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(n).toBe(2);
  });
  it("a file that isn't the one that was checked is not sent, and what the port throws is thrown on", async () => {
    let n = 0;
    await expect(go(() => void n++, { sha: "00" })).rejects.toThrow(/Nothing was sent/);
    expect(n).toBe(0);
    class Cut extends Error {}
    await expect(go(() => { throw new Cut("gone"); })).rejects.toBeInstanceOf(Cut);
  });
});
