import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DspError, EXP_ADDR, OPS5, STAGE, crc16, expTable, parseBlob, stageBlob, type Table } from "../src/dsp/blob.js";
import { BRASS1 } from "../src/dsp/brass1.js";
import { decode } from "../src/firmware/osfile.js";

const vec = JSON.parse(readFileSync(new URL("./vectors/dsp.json", import.meta.url), "utf8")) as {
  blobs: { name: string; load: number; words: number[]; tables: [string, number, number[]][]; nonce: number; high: boolean; blob: string; crc: number }[];
  refusals: { name: string; blob: string; nonce: number; addr: number; n: number | null; code: number }[];
  exp: number[];
};
const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

describe("the staging blob, held to astation_dsp.py", () => {
  for (const v of vec.blobs)
    it(`makes "${v.name}" byte for byte as stage_blob does`, () => {
      const tables = v.tables.map(([s, a, w]) => [s, a, w] as unknown as Table);
      const b = stageBlob(v.load, v.words, tables, v.nonce, v.high);
      expect(toHex(b)).toBe(v.blob);
      expect(crc16(b, 0, b.length - 2)).toBe(v.crc);
      const p = parseBlob(b, v.nonce);
      expect(p.words).toEqual(v.words);
      expect(p.tables.reduce((n, [, w]) => n + w.length, 0)).toBe(v.tables.reduce((n, [, , w]) => n + w.length, 0));
    });
  for (const r of vec.refusals)
    it(`refuses "${r.name}" with parse_blob's code (${r.code})`, () => {
      const b = hex(r.blob);
      const run = () => parseBlob(b, r.nonce, r.addr, r.n ?? b.length);
      if (!r.code) return expect(run).not.toThrow();
      let code = 0;
      try {
        run();
      } catch (e) {
        code = e instanceof DspError ? e.code : -1;
      }
      expect(code).toBe(r.code);
    });
  it("refuses a program that doesn't load at P:0 or cover the vectors, and a table past internal RAM", () => {
    expect(() => stageBlob(1, Array(0x40).fill(0))).toThrow(DspError);
    expect(() => stageBlob(0, Array(0x3f).fill(0))).toThrow(DspError);
    expect(() => stageBlob(0, Array(0x40).fill(0), [["x", 0x15ff, [1, 2]]])).toThrow(DspError);
    expect(() => stageBlob(0, Array(0x40).fill(0), [], 0x10000)).toThrow(DspError);
  });
});

describe("brass1 and its table", () => {
  it("computes the exponential table as Python does", () => {
    expect(expTable()).toEqual(vec.exp);
    expect(expTable()[0]).toBe(0x400000);
  });
  it("makes a blob that fits below 0xDE00 and loads at P:0", () => {
    const b = stageBlob(BRASS1.load, BRASS1.words, [["y", EXP_ADDR, expTable()]], 0x1234);
    expect(BRASS1.load).toBe(0);
    expect(BRASS1.words.length).toBe(1103);
    expect(STAGE + b.length).toBeLessThanOrEqual(OPS5);
    expect(b.length).toBe(4868);
    expect(parseBlob(b, 0x1234).tables[0]?.[0]).toBe(0x8200);
  });
  const syx = process.env.STOCK_SYX;
  it.skipIf(!syx || !existsSync(syx))("is within 160 LSB of the stock OS's table (STOCK_SYX, local only)", () => {
    const image = decode(new Uint8Array(readFileSync(syx as string))).image;
    const at = 0x9656;
    const stock = Array.from({ length: 512 }, (_, i) => ((image[at + 3 * i] ?? 0) << 16) | ((image[at + 3 * i + 1] ?? 0) << 8) | (image[at + 3 * i + 2] ?? 0));
    expect(stock[0]).toBe(0x400000);
    const worst = Math.max(...expTable().map((w, i) => Math.abs(w - (stock[i] ?? 0))));
    expect(worst).toBeLessThanOrEqual(160);
  });
});
