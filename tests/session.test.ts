/** The page's behaviour around sessions and long jobs, on the demo unit (QA review Q1, Q2, Q3, Q6, Q11, Q12, Q18, Q25, Q27):
 *  computer keys can't leave a note on, a new session during a job asks first, a job cut off is said at the next visit, a
 *  fresh demo unit isn't kept quiet by the firmware guide, and nothing moves that wasn't sent. Real timers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkFile } from "../src/files.js";
import { soundMessage } from "../src/device.js";
import { Model } from "../src/model.js";
import { KNOBS } from "../src/params.js";
import { ComputerKeys } from "../src/playkeys.js";
import { DemoUnit } from "../src/unit.js";

const until = async (ok: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};
/** The browser's local storage, as a page sees it: kept across Models (a reload) in this test. */
let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.spyOn(Model.prototype, "download").mockReturnValue(true);
});
let ms: Model[] = [];
afterEach(() => {
  for (const m of ms) m.stop();
  ms = [];
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const model = () => {
  const m = new Model();
  ms.push(m);
  return m;
};
const cutoff = KNOBS.find((k) => k.id === "cutoff")!;

describe("computer keys (Q1)", () => {
  const player = () => {
    const on: number[] = [], off: number[] = [];
    const p = { octave: 0, playNote: (n: number) => void on.push(n), endNote: (n: number) => void off.push(n), tell: () => undefined };
    return { p, on, off, keys: new ComputerKeys(p) };
  };
  it("ends the note a key started, even after the octave changed while it was held", () => {
    const { p, on, off, keys } = player();
    keys.down("z");
    keys.down("=");
    expect(p.octave).toBe(1);
    keys.up("z");
    expect(on).toEqual([48]);
    expect(off).toEqual([48]); // not C4: the note Z started
    keys.down("z");
    keys.up("Z");
    expect(on).toEqual([48, 60]);
    expect(off).toEqual([48, 60]);
  });
  it("lets go of every held note when the keys stop being heard, and ignores key repeats", () => {
    const { on, off, keys } = player();
    keys.down("x");
    keys.down("x", true);
    keys.down("q");
    expect(on).toEqual([50, 60]);
    expect(keys.holding).toBe(2);
    keys.releaseAll();
    expect(off.sort()).toEqual([50, 60]);
    keys.up("x"); // the key-up after the release ends nothing twice
    expect(off.length).toBe(2);
  });
  it("leaves other keys alone", () => {
    const { on, keys } = player();
    expect(keys.down("p")).toBe(false);
    expect(keys.down("Enter")).toBe(false);
    expect(on).toEqual([]);
  });
});

describe("a new session while a job runs (Q2, Q18)", () => {
  it("asks first, keeps the job running when the owner says so, and cuts it off only on Go on", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && m.log.entries.some((e) => e.text.startsWith("the current sound")));
    const unit = m.unit;
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    expect(m.jobNow).toMatch(/loading brass1/);
    expect(m.startDemo("stock")).toBe(false);
    expect(m.switchAsk?.what).toBe("Starting the demo unit");
    expect(m.switchAsk?.job).toMatch(/loading brass1/);
    expect(m.unit).toBe(unit); // nothing stopped
    m.cancelSwitch();
    expect(m.switchAsk).toBe(null);
    await load;
    expect(m.dsp.running).toBe("brass1");
    expect(store.size).toBe(0); // the load ended while connected: no record kept
    // again, and this time go on
    m.unit!.dspSilent = false;
    void m.backToStock();
    await until(() => !m.dsp.busy);
    const again = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    m.startDemo("stock");
    m.switchAsk!.go(m.switchAsk!.job);
    await again;
    expect(m.unit).not.toBe(unit);
    expect(m.unit?.firmware).toBe("stock");
    expect(m.dspBrokeOff).toBe(true); // said now
    expect(store.has("astatdsp:dsp-job")).toBe(true); // and at the next visit
    // the old session's DSP state doesn't carry over to the new unit
    expect(m.dsp.running).toBe("unknown");
    expect(m.dsp.error).toBe("");
    expect(m.dsp.busy).toBe("");
    expect(m.valueOf(cutoff)).toBe(null);
  }, 30000);
  it("doesn't ask when nothing runs", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked);
    expect(m.startDemo("stock")).toBe(true);
    expect(m.switchAsk).toBe(null);
  });
});

describe("a job cut off by the tab going (Q11, Q12)", () => {
  it("keeps the DSP load's record through a reload, and the next visit says so until Understood", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked);
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    m.leaving(); // pagehide
    await load;
    expect(store.has("astatdsp:dsp-job")).toBe(true);
    const next = model(); // the reloaded page
    expect(next.dspBrokeOff).toBe(true);
    next.forgetBrokeOff("dsp");
    expect(next.dspBrokeOff).toBe(false);
    expect(store.has("astatdsp:dsp-job")).toBe(false);
    expect(model().dspBrokeOff).toBe(false);
  }, 20000);
  it("keeps a firmware send's record the same way, and clears it at Ask the unit after a send ends on its own", async () => {
    const m = model();
    m.go("Firmware");
    m.startDemo("stock");
    m.chooseDemoFile(false);
    await until(() => !!m.fw.file);
    m.fwGo("mode");
    m.unit!.switchOnHoldingMode();
    m.unit!.pressAudition();
    m.fwGo("send");
    const send = m.sendFile();
    await until(() => m.fw.done > 2);
    expect(store.has("astatdsp:fw-send")).toBe(true);
    m.leaving();
    await send;
    expect(store.has("astatdsp:fw-send")).toBe(true);
    expect(model().fwBrokeOff).toBe(true);
    // a send stopped by its own Stop, while connected, leaves no record
    store.clear();
    const n = model();
    n.go("Firmware");
    n.startDemo("stock");
    n.chooseDemoFile(false);
    await until(() => !!n.fw.file);
    n.fwGo("mode");
    n.unit!.switchOnHoldingMode();
    n.unit!.pressAudition();
    const s2 = n.sendFile();
    await until(() => n.fw.done > 2);
    n.cancelSend();
    await s2;
    expect(n.fw.result).toBe("stopped");
    // the send's mark goes with the send (not one that broke off); the demo unit's wait is its own, in this tab (D2)
    expect(store.has("astatdsp:fw-send")).toBe(false);
    expect(store.has("astatdsp:unit-state")).toBe(false);
    expect(n.fwBrokeOff).toBe(false);
    expect(n.isQuiet).toBe(true);
    n.fwGo("restart");
    n.backOn();
    await n.check();
    expect(store.has("astatdsp:fw-send")).toBe(false);
    expect(n.fwBrokeOff).toBe(false);
  }, 20000);
});

describe("the firmware guide's update-mode wait (Q3)", () => {
  it("doesn't keep a fresh demo unit quiet when it is started outside the Firmware tab; your unit's record stays (D2)", async () => {
    const m = model();
    m.go("Firmware");
    m.fwGo("mode"); // reading the guide, no unit: your unit may be in update mode now
    expect(m.unitRecord).toMatchObject({ phase: "update-mode", step: "mode" });
    m.go("Start");
    m.startDemo();
    expect(m.isQuiet).toBe(false);
    expect(m.fw.step).toBe("mode"); // the steps stay where your unit may be
    await until(() => m.linked);
    expect(m.cantSend).toBe("");
    expect(m.unitRecord).not.toBe(null);
    // the record never hides the steps: each can be read, and the demo unit is not held by it
    for (const s of ["for-me", "risks", "backup", "file", "back"] as const) expect([s, m.fwStepWhy(s)]).toEqual([s, ""]);
    expect(m.fwGo("back")).toBe(true);
    expect([m.isQuiet, m.cantSend]).toEqual([false, ""]);
  });
  it("stays quiet when the demo is started from the firmware steps, until the owner says it isn't in update mode: the demo's quiet only", async () => {
    const m = model();
    m.go("Firmware");
    m.fwGo("mode");
    m.startDemo("stock");
    expect(m.isQuiet).toBe(true);
    expect(m.cantSend).toMatch(/update mode/);
    expect(m.notInUpdateMode()).toBe(true);
    expect(m.isQuiet).toBe(false);
    expect(m.fw.step).toBe("mode"); // your unit's record keeps steps 5 to 8
    expect(m.unitRecord).not.toBe(null);
    // the demo alone, no record: the steps go back to the start
    m.stop();
    store.clear();
    const n = model();
    n.go("Firmware");
    n.startDemo("stock");
    n.fwGo("mode");
    expect(n.isQuiet).toBe(true);
    expect(n.unitRecord).toBe(null);
    expect(n.notInUpdateMode()).toBe(true);
    expect([n.isQuiet, n.fw.step]).toEqual([false, "for-me"]);
  });
});

describe("nothing moves that isn't sent (Q6), and the backup waits for a job (Q25)", () => {
  it("leaves a knob as it was on a unit that doesn't answer, and says why", async () => {
    const m = model();
    m.startDemo("stock");
    await until(() => m.session?.status.phase === "silent", 5000);
    m.turn(cutoff, 100);
    expect(m.valueOf(cutoff)).toBe(null);
    expect(m.message).toMatch(/needs? OS 3\.0\.05/);
  }, 10000);
  it("refuses the firmware step's backup while the Sounds tab reads all 400 programs", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked);
    const all = m.sounds.saveBank("all");
    await until(() => m.sounds.done > 0);
    expect(await m.backup("globals")).toBe(null);
    expect(m.fw.error).toMatch(/Not now: reading all 400 programs/);
    m.sounds.cancel();
    await all;
    m.fw.error = "";
    expect(await m.backup("globals")).not.toBe(null);
  }, 20000);
});

describe("small things (Q27, Q30)", () => {
  it("shows nothing on a switched-off demo unit, whatever its update was doing", () => {
    const u = new DemoUnit("stock");
    u.switchOnHoldingMode();
    u.pressAudition();
    u.boot = 37;
    expect(u.shown()).toBe("37");
    u.switchOff();
    expect(u.shown()).toBe("  ");
    u.close();
  });
  it("says a file of two current sounds is that, not a mix", () => {
    const one = soundMessage(new Uint8Array(128), [0x11, 0x02]);
    const two = new Uint8Array([...one, ...one]);
    const c = checkFile("two.syx", two);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.why).toMatch(/holds 2 current sounds/);
  });
});
