import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KEY, OP, dumpRequest, gateRequest, keyEvent, knobReading, loadRequest, parse, pieceSum, request, stagePiece, stockRequest } from "../src/device.js";
import { BRASS1 } from "../src/dsp/brass1.js";
import { EXP_ADDR, expTable, stageBlob } from "../src/dsp/blob.js";
import { demoFile, isDemoFile, messagesOf } from "../src/fwbridge.js";
import { KNOBS, SWITCHES, factoryName } from "../src/params.js";
import { DemoUnit, SHOW_VERSION_MS } from "../src/unit.js";

/** Send to the demo unit and run its loop until it has answered. */
function ask(u: DemoUnit, m: Uint8Array) {
  const got: Uint8Array[] = [];
  const off = u.listen((x) => got.push(x));
  u.send(m);
  u.step(2);
  off();
  return got[0] ?? null;
}

describe("the demo unit", () => {
  it("answers ping as 3.0.05, and as stock ignores the monitor", () => {
    const u = new DemoUnit();
    expect(parse(ask(u, request(OP.ping)) as Uint8Array)).toMatchObject({ op: 0, version: [0x18, 0x05] });
    const s = new DemoUnit("stock");
    expect(ask(s, request(OP.ping))).toBeNull();
    expect(ask(s, dumpRequest(0x43, [0x11, 0x02]))?.length).toBe(270);
  });
  it("shows its OS number for about half a second at switch-on, then the program: 30 on ours, 21 on Novation's", () => {
    for (const [fw, shows] of [["3.0.05", "30"], ["stock", "21"]] as const) {
      const u = new DemoUnit(fw);
      u.switchOff();
      u.switchOn();
      expect(u.shown()).toBe(shows);
      u.step(SHOW_VERSION_MS / 5 - 2);
      expect(u.shown()).toBe(shows);
      u.step(2);
      expect(u.shown()).toBe("67"); // program 167
    }
  });
  it("shows its program, and SELECT (mode) steps the lights as the unit does", () => {
    const u = new DemoUnit();
    const p = parse(ask(u, request(OP.panel)) as Uint8Array);
    expect(p?.op === 7 && p.panel.pbdr & 1).toBe(0); // PROGRAM lit (active low)
    ask(u, keyEvent(KEY.mode, true));
    ask(u, keyEvent(KEY.mode, false));
    expect(u.mode).toBe(4); // Program -> Save
    ask(u, keyEvent(KEY["+"], true));
    expect(u.saveTo).toBe(168);
  });
  it("turns a knob from op 08 and sends its CC on the Tx channel", async () => {
    const u = new DemoUnit();
    const heard: Uint8Array[] = [];
    u.listen((m) => heard.push(m));
    expect(parse(ask(u, knobReading(0x0b, 99)) as Uint8Array)?.op).toBe(8);
    expect(u.get("cc105")).toBe(99);
    await new Promise((r) => setTimeout(r, 20));
    expect(heard.some((m) => m[0] === 0xb0 && m[1] === 105 && m[2] === 99)).toBe(true);
  });
  it("refuses what it can't do as the unit would: poke, and a load with no program of ours", () => {
    const u = new DemoUnit();
    const poke = Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 8, 2, 0, 0, 0, 0, 1, 0, 0, 1, 0xf7]);
    expect(parse(ask(u, poke) as Uint8Array)).toMatchObject({ op: "refused", of: 2, code: 3 });
    expect(parse(ask(u, request(OP.stockDsp)) as Uint8Array)).toMatchObject({ op: "refused", code: 9 });
    expect(parse(ask(u, request(OP.stage, 0xb400, [1, 2, 3])) as Uint8Array)).toMatchObject({ op: 0x0d, sum: 6 });
    expect(parse(ask(u, request(OP.stage, 0xde00, [1])) as Uint8Array)).toMatchObject({ op: "refused", code: 3 });
  });
  it("updates only after AUDITION, ends in PA ER on a lost block, and runs the new build after power", () => {
    const u = new DemoUnit("stock");
    const file = messagesOf(demoFile());
    u.switchOnHoldingMode();
    for (const m of file.slice(0, 3)) (u.send(m), u.step(1));
    expect(u.boot).toBe("nu"); // nothing taken before AUDITION
    u.pressAudition();
    u.loseBlock = true;
    for (const m of file) (u.send(m), u.step(1));
    expect(u.boot).toBe("pa");
    u.switchOn();
    expect(u.firmware).toBe("stock"); // nothing written
    u.switchOnHoldingMode();
    u.pressAudition();
    for (const m of file) (u.send(m), u.step(1));
    expect(u.boot).toBe("done");
    u.switchOn();
    expect(u.firmware).toBe("3.0.05");
  });
  it("marks its own update file, which the page never sends to a real unit", () => {
    expect(isDemoFile(demoFile())).toBe(true);
    expect(messagesOf(demoFile()).length).toBe(145);
  });
});

/** The bytes mon_client.raw_request builds, with no checks (for the unit's own refusals). */
const raw = (op: number, addr: number, payload: number[], n = payload.length) =>
  Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 8, op, ...[0, 1, 2, 3].map((i) => (addr >> (7 * i)) & 0x7f), n & 0x7f, n >> 7, ...payload.flatMap((b) => [b >> 4, b & 15]), 0xf7]);

describe("the demo unit's DSP ops, as ops5_test.py expects of 3.0.05", () => {
  const tone = Array.from({ length: 0x50 }, (_, i) => (i * 0x30303) & 0xffffff);
  const blobOf = (nonce: number, words = tone) => stageBlob(0, words, [["x", 0x1400, [0x123456]]], nonce);
  const stage = (u: DemoUnit, blob: Uint8Array) => {
    for (let i = 0; i < blob.length; i += 128) {
      const piece = blob.subarray(i, i + 128);
      expect(parse(ask(u, stagePiece(0xb400 + i, piece)) as Uint8Array)).toEqual({ op: 0x0d, sum: pieceSum(piece) });
    }
  };
  const r = (u: DemoUnit, m: Uint8Array) => parse(ask(u, m) as Uint8Array);
  it("refuses as the firmware does with the stock program running", () => {
    const u = new DemoUnit();
    expect(r(u, raw(0x0d, 0xb3ff, [0, 0]))).toMatchObject({ op: "refused", of: 0x0d, code: 3 });
    expect(r(u, raw(0x0d, 0xddff, [0, 0]))).toMatchObject({ op: "refused", code: 3 });
    expect(r(u, raw(0x0d, 0xb400, [], 0))).toMatchObject({ op: "refused", code: 2 });
    expect(r(u, raw(0x0d, 0xb400, [], 129))).toMatchObject({ op: "refused", code: 2 });
    expect(r(u, gateRequest(true))).toMatchObject({ op: "refused", of: 0x0e, code: 9 });
    expect(r(u, gateRequest(false))).toMatchObject({ op: "refused", code: 9 });
    expect(r(u, raw(0x0e, 2, []))).toMatchObject({ op: "refused", code: 3 });
    expect(r(u, raw(0x0e, 1, [1]))).toMatchObject({ op: "refused", code: 2 });
    expect(r(u, stockRequest())).toMatchObject({ op: "refused", of: 0x0c, code: 9 });
  });
  it("loads a staged blob, opens and closes the gate, and goes back to stock", () => {
    const u = new DemoUnit();
    const b = blobOf(0x5b03);
    stage(u, b);
    expect(Array.from(u.staging.subarray(0, b.length))).toEqual(Array.from(b));
    expect(r(u, loadRequest(0xb400, b.length, 0x5b03))).toEqual({ op: 9, loaded: 0 });
    expect(u.dsp).toBe("ours");
    expect(u.staging[0]).toBe(0); // the magic cleared
    expect(r(u, gateRequest(true))).toEqual({ op: 0x0e });
    expect(u.dsp).toBe("open");
    expect(r(u, stagePiece(0xb400, [0]))).toEqual({ op: 0x0d, sum: 0 }); // staging stays allowed
    expect(r(u, gateRequest(true))).toMatchObject({ op: "refused", code: 9 }); // open twice
    expect(r(u, gateRequest(false))).toEqual({ op: 0x0e });
    expect(u.dsp).toBe("ours");
    // open, a new load (it closes the gate first), open, back to stock while open, then a close is refused
    expect(r(u, gateRequest(true))).toEqual({ op: 0x0e });
    const b2 = blobOf(0x5b04);
    stage(u, b2);
    expect(r(u, loadRequest(0xb400, b2.length, 0x5b04))).toEqual({ op: 9, loaded: 0 });
    expect(u.dsp).toBe("ours");
    expect(r(u, gateRequest(true))).toEqual({ op: 0x0e });
    expect(r(u, stockRequest())).toEqual({ op: 0x0c });
    expect(u.dsp).toBe("stock");
    expect(r(u, gateRequest(false))).toMatchObject({ op: "refused", code: 9 });
    u.playing = true;
    expect(r(u, gateRequest(true))).toMatchObject({ op: "refused", code: 5 });
    expect(r(u, loadRequest(0xb400, b2.length, 0x5b04))).toMatchObject({ op: "refused", code: 5 });
  });
  it("refuses a blob as dl_load does: used (08), wrong nonce or CRC (06); and 07 when the DSP doesn't answer", () => {
    const u = new DemoUnit();
    const b = blobOf(7);
    stage(u, b);
    expect(r(u, loadRequest(0xb400, b.length, 8))).toMatchObject({ op: "refused", of: 9, code: 6 });
    expect(u.dsp).toBe("stock"); // nothing changed
    expect(r(u, loadRequest(0xb400, b.length, 7))).toEqual({ op: 9, loaded: 0 });
    expect(r(u, loadRequest(0xb400, b.length, 7))).toMatchObject({ op: "refused", code: 8 });
    const b9 = blobOf(9);
    stage(u, b9);
    expect(r(u, stagePiece(0xb400 + 20, [(b9[20] ?? 0) ^ 1]))).toMatchObject({ op: 0x0d });
    expect(r(u, loadRequest(0xb400, b9.length, 9))).toMatchObject({ op: "refused", code: 6 }); // CRC wrong
    stage(u, b9);
    u.dspSilent = true;
    expect(r(u, loadRequest(0xb400, b.length, 9))).toMatchObject({ op: "refused", code: 7 });
    expect(u.dsp).toBe("dead");
    expect(r(u, gateRequest(true))).toMatchObject({ op: "refused", code: 7 });
    expect(r(u, stockRequest())).toEqual({ op: 0x0c });
    expect(u.dsp).toBe("stock");
  });
  it("knows brass1 when it is loaded, and forgets all of it at a power cycle", () => {
    const u = new DemoUnit();
    const b = stageBlob(BRASS1.load, BRASS1.words, [["y", EXP_ADDR, expTable()]], 0xabcd);
    stage(u, b);
    expect(r(u, loadRequest(0xb400, b.length, 0xabcd))).toEqual({ op: 9, loaded: 0 });
    expect(r(u, gateRequest(true))).toEqual({ op: 0x0e });
    expect(u.dspProgram).toBe("brass1");
    expect(u.patch.sw("oscWave0")).toBe(0);
    u.switchOff();
    u.switchOn();
    expect(u.dsp).toBe("stock");
    expect(u.staging.every((x) => x === 0)).toBe(true);
  });
  it("has no staging or gate on 3.0.04, and no DSP ops on 3.0.03", () => {
    expect(parse(ask(new DemoUnit("3.0.04"), stagePiece(0xb400, [1])) as Uint8Array)).toMatchObject({ op: "refused", code: 1 });
    expect(parse(ask(new DemoUnit("3.0.03"), stockRequest()) as Uint8Array)).toMatchObject({ op: "refused", code: 1 });
  });
});

describe("the panel's data", () => {
  const panel = JSON.parse(readFileSync(new URL("../src/panel.json", import.meta.url), "utf8")) as { knobs: { id: string }[]; switches: { id: string }[]; keys: { code: number }[] };
  it("draws every knob and switch once, with a slot each from 0 to 0x18", () => {
    expect(panel.knobs.map((k) => k.id).sort()).toEqual(KNOBS.map((k) => k.id).sort());
    expect(panel.switches.map((s) => s.id).sort()).toEqual(SWITCHES.map((s) => s.id).sort());
    expect(KNOBS.map((k) => k.slot).sort((a, b) => a - b)).toEqual(Array.from({ length: 25 }, (_, i) => i));
  });
  it("has the 14 keys of the panel, 0 once", () => {
    expect(new Set(panel.keys.map((k) => k.code)).size).toBe(14);
  });
  it("prints a CC for every knob, which follows osc select", () => {
    const k = KNOBS.find((x) => x.id === "semitone")!;
    expect(k.print({ osc: 2, lfo: 0, pwm: 0, src: 0 })).toBe("CC 56");
    expect(KNOBS.every((x) => /^(CC|NRPN) /.test(x.print({ osc: 0, lfo: 0, pwm: 0, src: 0 })))).toBe(true);
  });
  it("names factory programs from the user guide's table", () => {
    expect(factoryName(167)).toBe("Brass7");
    expect(factoryName(200)).toBe("Bass11");
    expect(factoryName(259)).toBe("Vocoder1");
    expect(factoryName(299)).toBe("Ex Aud to FX");
    expect(factoryName(345)).toBeNull();
  });
});
