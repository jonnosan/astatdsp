/** The real unit's record (D2) is set as in 0.2.0, from the moment step 5 is opened whatever is connected (not with the demo
 *  unit: its quiet is its own), and it never hides the steps (public-readiness audit, 27 Dec 2026). Before: from then on steps 1
 *  to 4 and Going back were refused, after a reload too, until a real unit was connected. Now they are read while the record
 *  holds; only what would send waits, and nothing reaches the real unit until the owner's word.
 *
 *  The "real" unit is a DemoUnit behind a fake Web MIDI (fakes.ts). No real port. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEEN_KEY, UNIT_KEY } from "../src/driver.js";
import { FW_KEY } from "../src/marks.js";
import { FW_STEPS, LEAVE_QUIET_WHY } from "../src/model.js";
import { PING, atSEnd, fake, fakeLocks, hex, model, realUnit, setup, sleep, teardown, until } from "./fakes.js";

beforeEach(() => setup());
afterEach(teardown);

const STEPS = FW_STEPS.map(([s]) => s);
const READ = ["for-me", "risks", "backup", "file", "back", "trouble"] as const;
/** a real unit behind the fake Web MIDI, with no trace of it in storage yet (realUnit leaves the kit's remembered ports) */
const freshUnit = (o: Parameters<typeof realUnit>[0] = {}) => {
  const r = realUnit(o);
  fake.store.delete("midi-ports:");
  return r;
};

describe("opening step 5 sets the record whatever is connected, as 0.2.0 did", () => {
  it("with nothing connected: the record is set, every step but step 8 can still be read, after a reload too", () => {
    const a = model();
    a.go("Firmware");
    for (const s of ["for-me", "risks", "backup", "file", "mode", "send", "restart"] as const) expect([s, a.fwGo(s)]).toEqual([s, true]);
    expect(JSON.parse(fake.store.get(UNIT_KEY)!)).toMatchObject({ phase: "update-mode" });
    for (const s of READ) expect([s, a.fwGo(s), a.fw.step]).toEqual([s, true, s]);
    expect(a.stepsWhy).toBe(LEAVE_QUIET_WHY);
    a.fwGo("mode");
    a.leaving();
    const b = model(); // a reload
    expect([b.tab, b.fw.step]).toEqual(["Firmware", "mode"]);
    expect(b.unitRecord).toMatchObject({ phase: "update-mode" });
    for (const s of READ) expect([s, b.fwStepWhy(s), b.fwGo(s)]).toEqual([s, "", true]);
    expect(b.stepsWhy).toBe(LEAVE_QUIET_WHY);
  });
  it("on the demo unit: its quiet is its own, in memory; a reload has no record and the demo is not held", async () => {
    const a = model();
    a.go("Firmware");
    a.startDemo("stock");
    a.fwGo("mode");
    expect(a.isQuiet).toBe(true);
    expect(fake.store.has(UNIT_KEY)).toBe(false);
    a.leaving();
    const b = model();
    b.startDemo("3.0.05");
    await until(() => b.linked);
    expect([b.unitRecord, b.cantSend, b.stepsWhy]).toEqual([null, "", ""]);
  });
});

describe("the two review scenarios (27 Dec 2026): your unit gets nothing, as under 0.2.0", () => {
  it("a second tab that connects later, while tab A (nothing connected) is at step 5: nothing to the unit at SE nd", async () => {
    const r = realUnit({ locks: fakeLocks() });
    const a = model();
    const b = model(); // open already, on another tab of the page
    a.go("Firmware");
    a.fwGo("mode");
    expect(a.unitRecord).toMatchObject({ phase: "update-mode" });
    atSEnd(r.u);
    b.go("Play");
    await b.connect();
    expect(b.isQuiet).toBe(true);
    expect([b.tab, b.fw.step]).toEqual(["Firmware", "mode"]);
    await sleep(1500);
    expect(r.kinds()).toEqual([]);
    expect(r.u.boot).toBe("send");
  }, 20000);
  it("the same with tab A reading step 2 again before tab B connects: still nothing", async () => {
    const r = realUnit({ locks: fakeLocks() });
    const a = model();
    const b = model();
    a.go("Firmware");
    a.fwGo("mode");
    a.fwGo("risks"); // readable; the record stays
    atSEnd(r.u);
    await b.connect();
    await sleep(1500);
    expect(r.kinds()).toEqual([]);
  }, 20000);
  it("a reload after step 5 was read, then Connect: nothing to the unit", async () => {
    const r = realUnit();
    const a = model();
    a.go("Firmware");
    a.fwGo("mode");
    a.fwGo("for-me");
    atSEnd(r.u);
    a.leaving();
    a.stop();
    const b = model(); // the reload
    b.go("Start");
    await b.connect();
    expect(b.isQuiet).toBe(true);
    await sleep(1500);
    expect(r.kinds()).toEqual([]);
  }, 20000);
  it("another tab, opened after step 5 was read in a tab with nothing connected, connects: nothing to the unit", async () => {
    const r = realUnit({ locks: fakeLocks() });
    const a = model();
    a.go("Firmware");
    a.fwGo("mode");
    atSEnd(r.u);
    const b = model();
    await b.connect();
    await sleep(1500);
    expect(r.kinds()).toEqual([]);
  }, 20000);
});

describe("with the record set, the steps can be read", () => {
  it("Going back and steps 1 to 4 open, with their text, and the page still sends your unit nothing", async () => {
    const r = realUnit();
    const m = model();
    m.go("Firmware");
    m.fwGo("mode");
    await m.connect();
    expect(m.unitRecord).toMatchObject({ phase: "update-mode", step: "mode" });
    atSEnd(r.u);
    for (const s of READ) expect([s, m.fwStepWhy(s), m.fwGo(s), m.fw.step]).toEqual([s, "", true, s]);
    expect(m.fwGo("back")).toBe(true);
    expect(m.stepsWhy).toMatch(/Going back can be read/);
    expect(m.isQuiet).toBe(true);
    await expect(m.backup("globals")).resolves.toBe(null); // step 3's button sends nothing
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" });
    await sleep(1200);
    expect(r.kinds()).toEqual([]);
  }, 20000);
  it("your unit connected at step 5 with no record yet (after the demo's quiet): its record comes before any message", async () => {
    const r = realUnit();
    const m = model();
    m.go("Firmware");
    m.startDemo("stock");
    m.fwGo("mode"); // the demo's quiet: no record
    expect(m.unitRecord).toBe(null);
    await m.disconnect();
    m.fwGo("mode"); // nothing connected now: the record is set
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" });
    atSEnd(r.u);
    await m.connect();
    await sleep(1200);
    expect(r.kinds()).toEqual([]);
  }, 20000);
  it("a reload with a record and no unit: every step readable, and the demo unit runs at once, not held", async () => {
    fake.store.set(UNIT_KEY, JSON.stringify({ phase: "update-mode", step: "mode", since: 1 }));
    fake.store.set(SEEN_KEY, "1");
    const m = model();
    expect([m.tab, m.fw.step]).toEqual(["Firmware", "mode"]);
    m.startDemo("3.0.05"); // straight from the step the record put the page on
    await until(() => m.linked);
    expect([m.fw.step, m.isQuiet, m.cantSend]).toEqual(["for-me", false, ""]);
    for (const s of STEPS.filter((s) => s !== "check")) expect([s, m.fwStepWhy(s)]).toEqual([s, ""]);
    expect(m.fwGo("back")).toBe(true);
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" });
    expect(m.canForgetRecord).toBe(false); // a real unit was connected here once: only its own word ends it
  });
  it("the demo started after the owner chose step 5 themselves keeps its own quiet there", async () => {
    const m = model();
    m.go("Firmware");
    m.fwGo("mode"); // the record, with nothing connected
    m.startDemo("stock");
    expect([m.fw.step, m.isQuiet]).toEqual(["mode", true]);
    expect(m.canLeaveUpdateMode).toBe(true); // the demo's own way out
  });
});

describe("a stranger who read ahead and comes back", () => {
  const readAhead = () => {
    const a = model();
    a.go("Firmware");
    for (const s of ["for-me", "risks", "backup", "file", "mode"] as const) a.fwGo(s);
    expect(a.canForgetRecord).toBe(false); // not asked in the tab that has just made it: the owner may be following live
    a.leaving();
    a.stop();
  };
  it("sees the note and the question, reads everything, uses the demo, and can answer that they only read the steps", async () => {
    readAhead();
    const m = model();
    expect([m.tab, m.fw.step, m.stepsWhy]).toEqual(["Firmware", "mode", LEAVE_QUIET_WHY]);
    expect(m.canForgetRecord).toBe(false); // the page is back at step 5: never asked there
    for (const s of READ) expect([s, m.fwGo(s)]).toEqual([s, true]);
    m.fwGo("for-me");
    expect(m.canForgetRecord).toBe(true);
    m.startDemo("3.0.05");
    await until(() => m.linked);
    expect([m.isQuiet, m.cantSend]).toEqual([false, ""]);
    expect(m.canForgetRecord).toBe(true); // the demo is no unit of yours
    await m.disconnect();
    // the demo's steps end with it: back on the step the record keeps (the last of 5 to 8 read), where it isn't asked
    expect([m.fw.step, m.canForgetRecord, m.forgetRecord()]).toEqual(["trouble", false, false]);
    m.fwGo("back");
    expect(m.forgetRecord()).toBe(true);
    expect(fake.store.has(UNIT_KEY)).toBe(false);
    expect([m.fw.step, m.stepsWhy]).toEqual(["for-me", ""]);
  });
  it("or connects the unit (not in update mode): nothing goes out until It isn't in update mode, then the ping first", async () => {
    readAhead();
    const r = freshUnit();
    const m = model();
    expect(m.canForgetRecord).toBe(false); // at step 5
    m.fwGo("for-me");
    expect(m.canForgetRecord).toBe(true);
    m.fwGo("mode");
    await m.connect();
    await m.ports!.choose("input", "i"); // a first visit: the ports are chosen by hand
    await m.ports!.choose("output", "o");
    m.session?.recheck();
    expect([m.canForgetRecord, m.forgetRecord()]).toEqual([false, false]); // a unit is connected: only its own word
    expect([m.fw.step, m.isQuiet]).toEqual(["mode", true]);
    await sleep(1200);
    expect(r.kinds()).toEqual([]);
    expect(m.canLeaveUpdateMode).toBe(true);
    expect(m.notInUpdateMode()).toBe(true);
    expect(m.unitRecord).toBe(null);
    await until(() => r.sent.length > 0);
    expect(hex(r.sent[0]!.x)).toBe(PING);
    // a real unit has been connected here: a later record is never offered to forget
    expect(fake.store.get(SEEN_KEY)).toBe("1");
  }, 20000);
  it("is not asked while another tab of the page has a unit", async () => {
    readAhead();
    freshUnit({ locks: fakeLocks() });
    const other = model();
    await other.connect();
    await until(() => other.isQuiet);
    fake.store.delete(SEEN_KEY);
    const m = model();
    await m.driver.look();
    expect(m.driver.blocked).toBe(true);
    expect([m.canForgetRecord, m.forgetRecord()]).toEqual([false, false]);
  }, 20000);
});

describe("a record with a real unit connected once is never offered to forget", () => {
  it("not once a real unit was connected, and the real unit's protection holds", async () => {
    const r = realUnit();
    const m = model();
    await m.connect();
    await until(() => r.sent.length > 0);
    expect(hex(r.sent[0]!.x)).toBe(PING);
    m.go("Firmware");
    m.fwGo("mode");
    expect(fake.store.get(SEEN_KEY)).toBe("1");
    await m.disconnect();
    m.leaving();
    m.stop();
    const b = model();
    expect(b.unitRecord).toMatchObject({ phase: "update-mode" });
    expect([b.canForgetRecord, b.forgetRecord()]).toEqual([false, false]);
    atSEnd(r.u);
    const n0 = r.sent.length;
    await b.connect();
    await sleep(1200);
    expect(r.kinds(n0)).toEqual([]);
  }, 20000);
});

describe("the offer to forget is never made where a real unit may have been (review, 27 Dec 2026)", () => {
  const rec = (phase: string) => fake.store.set(UNIT_KEY, JSON.stringify({ phase, step: phase === "after-send" ? "send" : "mode", since: 1 }));
  it("an after-send record (written only for a real unit's send) is never offered, even with no trace of a unit", () => {
    rec("after-send");
    const m = model();
    expect([m.canForgetRecord, m.forgetRecord()]).toEqual([false, false]);
    expect(m.unitRecord).toMatchObject({ phase: "after-send" });
  });
  it("an older page's remembered ports (the kit's midi-ports key) block the offer", () => {
    rec("update-mode");
    fake.store.set("midi-ports:", JSON.stringify({ input: "A", output: "A" }));
    const m = model();
    expect([m.canForgetRecord, m.forgetRecord()]).toEqual([false, false]);
    expect(fake.store.has(UNIT_KEY)).toBe(true);
  });
  it("an older page's firmware-send mark for a real unit blocks the offer", () => {
    rec("update-mode");
    fake.store.set(FW_KEY, JSON.stringify({ t1: { at: 1, broke: true, demo: false, real: true } }));
    const m = model();
    expect([m.canForgetRecord, m.forgetRecord()]).toEqual([false, false]);
    expect(fake.store.has(UNIT_KEY)).toBe(true);
  });
  it("storage that can't be read counts as seen", () => {
    rec("update-mode");
    const st = fake.store;
    vi.stubGlobal("localStorage", { getItem: (k: string) => { if (k === UNIT_KEY) return st.get(k) ?? null; throw new Error("refused"); }, setItem: (k: string, v: string) => void st.set(k, v), removeItem: (k: string) => void st.delete(k) });
    const m = model();
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" });
    expect([m.canForgetRecord, m.forgetRecord()]).toEqual([false, false]);
  });
  it("a demo send's mark is no trace: a record from reading step 5 only is still offered", () => {
    rec("update-mode");
    fake.store.set(FW_KEY, JSON.stringify({ t1: { at: 1, broke: true, demo: true, real: false } }));
    const m = model();
    m.fwGo("for-me");
    expect(m.canForgetRecord).toBe(true);
    expect(m.forgetRecord()).toBe(true);
    expect(fake.store.has(UNIT_KEY)).toBe(false);
  });
});

describe("the offer to forget is made only on the steps that read (1 to 4, Going back), never at 5 to 8 (review, 27 Dec 2026)", () => {
  const rec = (step: string) => fake.store.set(UNIT_KEY, JSON.stringify({ phase: "update-mode", step, since: 1 }));
  for (const step of ["mode", "send", "restart"] as const) {
    it(`not offered at ${step} after a reload, nor by forgetRecord`, () => {
      rec(step);
      const m = model();
      expect([m.tab, m.fw.step]).toEqual(["Firmware", step]);
      expect([m.canForgetRecord, m.forgetRecord()]).toEqual([false, false]);
      expect(fake.store.has(UNIT_KEY)).toBe(true);
    });
  }
  it("not offered at step 8 or Nothing happens? either", () => {
    rec("mode");
    const m = model();
    for (const s of ["check", "trouble"] as const) {
      m.fwGo(s);
      expect([s, m.canForgetRecord]).toEqual([s, false]);
    }
  });
  for (const step of ["for-me", "risks", "backup", "file", "back"] as const) {
    it(`offered at ${step} when otherwise eligible, and the record goes`, () => {
      rec("mode");
      const m = model();
      expect(m.fwGo(step)).toBe(true);
      expect([m.fw.step, m.canForgetRecord]).toEqual([step, true]);
      expect(m.forgetRecord()).toBe(true);
      expect(fake.store.has(UNIT_KEY)).toBe(false);
      expect(m.fw.step).toBe("for-me");
    });
  }
});
