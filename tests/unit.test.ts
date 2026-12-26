import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { KEY, OP, dumpRequest, keyEvent, knobReading, parse, request } from "../src/device.js";
import { demoFile, isDemoFile, messagesOf } from "../src/fwbridge.js";
import { KNOBS, SWITCHES, factoryName } from "../src/params.js";
import { DemoUnit } from "../src/unit.js";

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
  it("shows its program, and MODE steps the lights as the unit does", () => {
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
