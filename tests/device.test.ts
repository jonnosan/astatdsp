import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MonError, OP, allNotesOff, buildOf, cc, dumpData, dumpRequest, gateRequest, keyEvent, knobReading, loadRequest, nrpn, parse, request, stagePiece, stockRequest } from "../src/device.js";
import { describer } from "../src/meaning.js";

const vec = JSON.parse(readFileSync(new URL("./vectors/monitor.json", import.meta.url), "utf8")) as {
  requests: { name: string; op: number; addr: number; payload: string; n: number | null; bytes: string }[];
  replies: { name: string; bytes: string; parsed?: Record<string, unknown>; error?: string }[];
};
const hex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (b) => parseInt(b, 16));
const toHex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");

describe("the monitor's framing, held to mon_client.py", () => {
  for (const r of vec.requests)
    it(`builds ${r.name} as mon_client does`, () => {
      expect(toHex(request(r.op, r.addr, hex(r.payload), r.n ?? undefined))).toBe(r.bytes);
    });
  for (const r of vec.replies)
    it(`reads ${r.name}`, () => {
      const got = parse(hex(r.bytes));
      if (r.error) return expect(got?.op).toBe("refused");
      const p = r.parsed ?? {};
      expect(got?.op).toBe(p.op);
      if (p.op === 0) expect((got as { version: number[] }).version).toEqual(p.version);
      if (p.op === 7) expect(toHex((got as { panel: { ram: Uint8Array } }).panel.ram)).toBe(p.display);
      if (p.op === 1) expect(toHex((got as { data: Uint8Array }).data)).toBe(p.data);
    });
  it("never builds poke, call, DSP write or DSP read", () => {
    for (const op of [OP.poke, OP.call, OP.dspWrite, OP.dspRead]) expect(() => request(op, 0xb800, [1, 2, 3])).toThrow(MonError);
  });
  it("refuses a key that isn't the panel's, and a knob out of range", () => {
    expect(() => keyEvent(0x41, true)).toThrow();
    expect(() => knobReading(0x19, 0)).toThrow();
    expect(() => knobReading(0, 128)).toThrow();
    expect(toHex(keyEvent(0x53, true))).toBe(vec.requests.find((r) => r.name === "keys MODE down")?.bytes);
  });
  it("names the builds it knows and no other", () => {
    expect(buildOf([0x18, 0x05])?.staging).toBe(true);
    expect(buildOf([0x18, 0x03])?.panel).toBe(true);
    expect(buildOf([0x18, 0x02])?.panel).toBe(false);
    expect(buildOf([0x18, 0x06])).toBeNull();
  });
});

describe("a DSP program's messages (3.0.05), held to mon_client.py", () => {
  const bytes = (name: string) => vec.requests.find((r) => r.name === name)?.bytes;
  it("builds 0D, 09, 0E and 0C as mon_client.request does", () => {
    expect(toHex(stagePiece(0xb480, Array.from({ length: 128 }, (_, i) => (7 * i + 3) & 0xff)))).toBe(bytes("stage 128 bytes"));
    expect(toHex(stagePiece(0xdd80, Array.from({ length: 128 }, (_, i) => i)))).toBe(bytes("stage the last piece"));
    expect(toHex(stagePiece(0xb400, [1, 2, 0xff]))).toBe(bytes("stage 3 bytes"));
    expect(toHex(loadRequest(0xb400, 4868, 0xbeef))).toBe(bytes("load 4868 nonce BEEF"));
    expect(toHex(loadRequest(0xb400, 218, 1))).toBe(bytes("load 218 nonce 0001"));
    expect(toHex(gateRequest(true))).toBe(bytes("gate open"));
    expect(toHex(gateRequest(false))).toBe(bytes("gate close"));
    expect(toHex(stockRequest())).toBe(bytes("stock dsp"));
  });
  it("never stages outside B400..DDFF, nor more than 128 bytes, nor loads from anywhere else", () => {
    expect(() => stagePiece(0xb3ff, [0])).toThrow(MonError);
    expect(() => stagePiece(0xdd81, new Array(128).fill(0))).toThrow(MonError);
    expect(() => stagePiece(0xde00, [0])).toThrow(MonError);
    expect(() => stagePiece(0xb400, new Array(129).fill(0))).toThrow(MonError);
    expect(() => stagePiece(0xb400, [])).toThrow(MonError);
    expect(() => loadRequest(0xb402, 100, 0)).toThrow(MonError);
    expect(() => loadRequest(0xb400, 0x2a02, 0)).toThrow(MonError);
    expect(() => loadRequest(0xb400, 101, 0)).toThrow(MonError);
    expect(() => loadRequest(0xb400, 100, 0x10000)).toThrow(MonError);
  });
  it("reads the replies mon.s gives them", () => {
    const H = "f000202901407f08";
    expect(parse(hex(H + "4900f7"))).toEqual({ op: 9, loaded: 0 });
    expect(parse(hex(H + "4cf7"))).toEqual({ op: 0x0c });
    expect(parse(hex(H + "4d5af7"))).toEqual({ op: 0x0d, sum: 0x5a });
    expect(parse(hex(H + "4ef7"))).toEqual({ op: 0x0e });
    expect(parse(hex(H + "7f0907f7"))).toMatchObject({ op: "refused", of: 9, code: 7 });
  });
  it("logs the staging as one counting line with its progress, and the other ops in words", () => {
    const d = describer();
    const w = d("out", stagePiece(0xb480, new Array(128).fill(1)));
    expect(w.group).toBe("DSP program blocks into the staging RAM");
    expect(w.text).toBe("128 bytes at B480, 256 bytes staged so far");
    expect(w.hidden).toBe(15);
    expect(d("in", hex("f000202901407f084d00f7")).group).toBe("DSP program blocks into the staging RAM");
    expect(d("out", loadRequest(0xb400, 4868, 0xbeef)).text).toMatch(/load the DSP program staged at B400, 4,868 bytes, nonce BEEF/);
    expect(d("out", gateRequest(true)).text).toMatch(/open the gate/);
    expect(d("out", stockRequest()).text).toMatch(/back to the stock DSP program/);
    expect(d("in", hex("f000202901407f087f0907f7")).text).toBe("refused op 09: the DSP did not answer");
  });
});

describe("dumps and channel messages", () => {
  it("asks for the globals with the bank and program bytes", () => {
    expect(toHex(dumpRequest(0x43, [0x11, 0x02]))).toBe("f000202901407f43001102" + "0000f7");
  });
  it("takes a dump only of the right size", () => {
    const g = Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 3, 0, 0x18, 5, 0, 0, ...new Uint8Array(256), 0xf7]);
    expect(dumpData(g, 3)?.length).toBe(256);
    expect(dumpData(g.subarray(0, 200), 3)).toBeUndefined();
  });
  it("sends whole messages on the channel, NRPNs as CC 98 then CC 6", () => {
    expect(toHex(cc(13, 105, 56))).toBe("bc6938");
    expect(nrpn(1, 11, 64).map(toHex)).toEqual(["b0620b", "b00640"]);
    expect(toHex(allNotesOff(1))).toBe("b07b00");
    expect(() => cc(0, 1, 1)).toThrow();
  });
});

describe("the log's words (L1)", () => {
  const d = describer();
  it("says every monitor op in words, polling marked", () => {
    expect(d("out", request(OP.panel)).poll).toBe(true);
    expect(d("out", request(OP.ping)).text).toMatch(/ping/);
    expect(d("in", hex(vec.replies.find((r) => r.name === "ping 3.0.05")!.bytes)).text).toMatch(/OS 3\.0\.05/);
    expect(d("in", hex(vec.replies.find((r) => r.name === "refused busy")!.bytes)).text).toMatch(/refused op 04: busy/);
    expect(d("out", knobReading(0x0b, 56)).text).toBe("turn knob frequency to 56");
  });
  it("names controllers and NRPNs, and says unknown otherwise", () => {
    expect(d("in", cc(1, 105, 56)).text).toMatch(/CC 105 filter frequency = 56, channel 1 \(from the unit's panel\)/);
    d("out", cc(1, 98, 11));
    expect(d("out", cc(1, 6, 64)).text).toMatch(/NRPN 11 \(filter key track\) = 64/);
    expect(d("out", Uint8Array.from([0xf4])).text).toMatch(/unknown/);
    expect(d("in", Uint8Array.from([0xf0, 0x41, 0x10, 0xf7])).text).toMatch(/unknown/);
  });
  it("keeps firmware blocks as one group, by size", () => {
    const m = Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 0x7e, 0, 0x18, 5, 0, 0, 3, 0, 1, 2, 0xf7]);
    const w = d("out", m);
    expect(w.group).toBe("firmware to the boot loader");
    expect(w.hidden).toBe(13);
  });
});
