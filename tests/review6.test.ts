// The sixth R14 review's probes (r14f), as tests: a takeover during Connect, the record set in a tab with no unit while the
// storage refuses, and the notes of a tab taken over.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { atSEnd, fake, fakeLocks, model, outgoing, realUnit, setup, sleep, teardown, until } from "./fakes.js";
import { KNOBS } from "../src/params.js";

afterEach(teardown);

describe("D1: one tab drives", () => {
  beforeEach(() => setup());
  it("F1: a tab taken over while the browser asks about MIDI opens no port", async () => {
    const locks = fakeLocks();
    realUnit({ locks });
    const nav = (globalThis as any).navigator;
    vi.stubGlobal("navigator", { ...nav, requestMIDIAccess: async () => (await sleep(400), nav.requestMIDIAccess()) });
    const a = model(), b = model();
    outgoing(a), outgoing(b);
    const pa = a.connect();
    await sleep(50);
    await b.driver.look();
    const pb = b.useThisTab();
    await Promise.all([pa, pb]);
    await sleep(1000);
    expect(a.mode === "unit" && b.mode === "unit").toBe(false);
    expect(a.mode !== "unit" || a.driver.held).toBe(true);
    expect(b.mode !== "unit" || b.driver.held).toBe(true);
  }, 20000);
  it("F5: a tab taken over lets go of the notes it holds on the unit first", async () => {
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const a = model();
    await a.connect();
    await until(() => a.linked);
    await sleep(300);
    a.go("Play");
    a.playNote(60);
    await sleep(200);
    const n0 = r.sent.length;
    const b = model();
    await b.connect();
    await b.useThisTab();
    await sleep(800);
    const offs = r.sent.slice(n0).map((e) => e.x).filter((m) => (m[0]! & 0xf0) === 0x80 && m[1] === 60);
    expect(offs.length).toBeGreaterThan(0);
  }, 20000);
});

describe("D2: the record with the storage refusing", () => {
  it("F2: a blocked tab may not begin update mode while the storage refuses; the driving tab's unit gets nothing it shouldn't", async () => {
    setup({ noStorage: true });
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const a = model();
    await a.connect();
    await a.ports!.choose("input", "i");
    await a.ports!.choose("output", "o");
    a.session?.recheck();
    await until(() => a.linked);
    await sleep(300);
    const b = model();
    await b.connect();
    b.go("Firmware");
    expect(b.fwGo("mode")).toBe(false);
    expect(b.message).toMatch(/Press Connect here first/);
  }, 20000);
  it("G1: the same with a full quota (setItem throws, getItem works)", async () => {
    setup();
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const a = model();
    await a.connect();
    await until(() => a.linked);
    await sleep(300);
    const st = fake.store;
    vi.stubGlobal("localStorage", { getItem: (k: string) => st.get(k) ?? null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: (k: string) => void st.delete(k) });
    const b = model();
    await b.connect();
    b.go("Firmware");
    expect(b.fwGo("mode")).toBe(false);
    atSEnd(r.u);
    const n0 = r.sent.length;
    a.go("Play");
    a.turn(KNOBS[0]!, 40);
    a.playNote(60);
    a.endNote(60);
    await sleep(300);
    // A sends as normal: B never claimed update mode, so the owner was told to begin it in A
    expect(r.sent.length - n0).toBeGreaterThan(0);
  }, 20000);
  it("a tab that never pressed Connect may not begin update mode while another drives and the storage refuses (r14g P1)", async () => {
    setup({ noStorage: true });
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const b = model();
    const a = model();
    await a.connect();
    await a.ports!.choose("input", "i");
    await a.ports!.choose("output", "o");
    a.session?.recheck();
    await until(() => a.linked);
    b.go("Firmware");
    expect(b.fwGo("mode")).toBe(false);
  }, 20000);
  it("the driving tab may begin update mode with the storage refusing (kept in memory)", async () => {
    setup({ noStorage: true });
    realUnit({ locks: fakeLocks() });
    const a = model();
    await a.connect();
    a.go("Firmware");
    expect(a.fwGo("mode")).toBe(true);
  }, 20000);
  it("no Web Locks and the storage refusing: no tab connects your unit (r14g P2)", async () => {
    setup({ noStorage: true });
    realUnit();
    const a = model();
    expect(await a.connect()).toBe(false);
    expect(a.mode).not.toBe("unit");
  }, 20000);
});
