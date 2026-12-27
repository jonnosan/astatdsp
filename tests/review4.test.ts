/** The fourth R14 device-safety review (its probes back4, quiet Q1a-c, send S2, keep, jobs, trace and pa, made tests): the
 *  update-mode quiet before a send (steps 5 and 6, the unit at SE nd) left only by the owner's word, kept in a mark through a
 *  reload, a second tab, Disconnect, the demo unit and a new connection, and named truly by the switch question; the file
 *  made at step 6 without ending it; "I have the backup file" only for a backup the browser took; Ask the unit refused while
 *  a job runs; a Sounds action refused during a job leaving the job's own lines. Demo unit and a fake Web MIDI only. Real
 *  timers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MidiPorts, type MidiAccessLike, type MidiInputLike, type MidiOutputLike } from "jtx-panel-kit/core/midi";
import { ping } from "../src/device.js";
import { UNIT_KEY } from "../src/driver.js";
import { LEAVE_QUIET_WHY, Model, REAL_QUIET } from "../src/model.js";

const until = async (ok: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const hex = (x: Uint8Array) => Array.from(x, (b) => b.toString(16).padStart(2, "0")).join(" ");
const PING = "f0 00 20 29 01 40 7f 08 00 00 00 00 00 00 00 f7";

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
const outgoing = (m: Model) => {
  const out: Uint8Array[] = [];
  const add = m.log.add.bind(m.log);
  m.log.add = (d, x) => (d === "out" && out.push(x.slice()), add(d, x));
  return out;
};
const linkedDemo = async () => {
  const m = model();
  m.startDemo();
  await until(() => m.linked && !m.session!.busy.why && !!m.session!.status.ms);
  await m.session!.idle();
  return m;
};
/** A Web MIDI with one input and one output, both "A": what the page sends, and nothing answers (a unit at SE nd). */
function withMidi() {
  const sent: Uint8Array[] = [];
  const input: MidiInputLike = { id: "i", name: "A", state: "connected", open: async () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined };
  const output: MidiOutputLike = { id: "o", name: "A", state: "connected", open: async () => undefined, send: (d) => void sent.push(Uint8Array.from(d)) };
  const access: MidiAccessLike = { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]), addEventListener: () => undefined, removeEventListener: () => undefined };
  vi.stubGlobal("navigator", { userAgent: "Chrome/130", requestMIDIAccess: async () => access });
  store.set("midi-ports:", JSON.stringify({ input: "A", output: "A" }));
  void MidiPorts;
  return sent;
}
/** Your unit at step 6, before a send (as the owner leaves it at SE nd). Nothing was sent at all. */
async function atSendReal(m: Model, sent: Uint8Array[]) {
  await m.connect();
  await sleep(50);
  m.go("Firmware");
  expect(m.fwGo("mode")).toBe(true);
  expect(m.fwGo("send")).toBe(true);
  expect(m.isQuiet).toBe(true);
  expect(sent.length).toBe(0);
}

describe("1: the update-mode quiet before a send ends only by the owner's word (F1)", () => {
  it("keeps steps 1 to 4 and Going back readable at step 6, says why the page is quiet, and sends nothing (probe back4)", async () => {
    const sent = withMidi();
    const m = model();
    await atSendReal(m, sent);
    for (const s of ["for-me", "risks", "backup", "file", "back"] as const) {
      expect([s, m.fwStepWhy(s)]).toEqual([s, ""]);
      expect([s, m.fwGo(s), m.fw.step, m.isQuiet]).toEqual([s, true, s, true]);
    }
    expect(m.stepsWhy).toBe(LEAVE_QUIET_WHY);
    await expect(m.backup("globals")).resolves.toBe(null); // step 3's buttons send nothing
    expect(m.fwGo("send")).toBe(true);
    // Nothing happens? and step 8 keep it; step 5 offers the way out
    expect(m.fwGo("trouble")).toBe(true);
    expect(m.fwGo("check")).toBe(true);
    expect(m.isQuiet).toBe(true);
    expect(m.fwGo("restart")).toBe(true);
    expect(m.backOn()).toBe(true); // It is back on, before a send: step 8, still quiet until Ask the unit
    expect(m.isQuiet).toBe(true);
    await sleep(1300);
    expect(sent.map(hex)).toEqual([]);
    expect(m.fwGo("mode")).toBe(true);
    expect(m.canLeaveUpdateMode).toBe(true);
    expect(m.notInUpdateMode()).toBe(true);
    expect(m.isQuiet).toBe(false);
    expect(m.fw.step).toBe("for-me");
    expect(store.has(UNIT_KEY)).toBe(false);
    await until(() => sent.length > 0, 3000);
    expect(sent.map(hex)[0]).toBe(PING); // the owner's word: then the ping
  }, 20000);
  it("the demo started from the Start tab, then your unit again: nothing to the unit at SE nd (probe Q1a)", async () => {
    const sent = withMidi();
    const m = model();
    await atSendReal(m, sent);
    m.go("Start");
    expect(m.startDemo("3.0.05")).toBe(false); // asked first
    expect(m.waiting).toBe(true);
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" }); // so the question's "the wait itself goes on" is true
    m.switchAsk!.go(m.switchAsk!.job);
    expect(m.mode).toBe("demo");
    expect(m.fw.step).toBe("send"); // your unit's record keeps the steps
    expect(m.isQuiet).toBe(false); // a fresh demo unit started from Start is not in update mode
    expect(m.unitRecord).not.toBe(null);
    expect(await m.connect()).toBe(true); // "Connect it instead"
    await until(() => m.mode === "unit");
    expect(m.isQuiet).toBe(true);
    await sleep(1500);
    expect(sent.map(hex)).toEqual([]);
  }, 20000);
  it("a demo unit's own quiet, the demo started again from Start: the steps go back to the start, as the question says", async () => {
    const m = model();
    m.go("Firmware");
    m.startDemo("stock");
    m.fwGo("mode");
    expect(m.isQuiet).toBe(true);
    m.go("Start");
    expect(m.startDemo("3.0.05")).toBe(false);
    expect(m.unitRecord).toBe(null); // the demo unit's own: it ends with it
    m.switchAsk!.go(m.switchAsk!.job);
    expect(m.fw.step).toBe("for-me");
    expect(m.isQuiet).toBe(false);
  });
  it("a reload at step 6 comes back quiet at step 6, and Connect sends nothing (probe Q1b)", async () => {
    const sent = withMidi();
    const a = model();
    await atSendReal(a, sent);
    a.leaving();
    const b = model(); // the reloaded page
    expect(b.fw.step).toBe("send");
    expect(b.tab).toBe("Firmware");
    expect(b.stepsWhy).toBe(LEAVE_QUIET_WHY);
    expect(b.fwGo("file")).toBe(true); // readable; Connect takes the steps back to where the record says
    await b.connect();
    expect(b.fw.step).toBe("send");
    expect(b.isQuiet).toBe(true);
    await sleep(1500);
    expect(sent.map(hex)).toEqual([]);
  }, 20000);
  it("a second tab opened while the first is at step 5 is quiet too (probe S2)", async () => {
    const sent = withMidi();
    const a = model();
    await a.connect();
    await sleep(50);
    a.go("Firmware");
    a.fwGo("mode");
    const n = sent.length;
    const b = model();
    expect(b.fw.step).toBe("mode");
    expect(await b.connect()).toBe(false); // D1: the first tab drives the unit
    await sleep(1200);
    expect(sent.slice(n).map(hex)).toEqual([]);
  }, 20000);
  it("a tab already open and reading stops reading when another tab enters update mode", async () => {
    const sent = withMidi();
    const b = model();
    await b.connect(); // pings: nothing answers
    await sleep(300);
    const a = model();
    expect(await a.connect()).toBe(false); // D1: b drives the unit
    a.go("Firmware");
    a.fwGo("mode");
    await sleep(1200); // a read under way when it began ends
    const n = sent.length;
    await sleep(2500);
    expect(b.realWait).toBe(REAL_QUIET);
    expect(sent.slice(n).map(hex)).toEqual([]);
  }, 20000);
  it("Disconnect, the demo unit from the header, then Your unit: nothing to the unit at SE nd", async () => {
    const sent = withMidi();
    const m = model();
    await atSendReal(m, sent);
    await m.disconnect();
    m.go("Start");
    expect(m.fwGo("for-me")).toBe(true); // Start's "Show me how": readable, the record stays
    m.startDemo("3.0.05"); // the header's Demo unit (nothing connected, so nothing asked)
    expect(m.fw.step).toBe("for-me"); // the step being read: the demo unit is not held by your unit's record
    expect(m.unitRecord).not.toBe(null); // your unit's record stays (a fresh demo unit, outside the Firmware tab, is not quiet)
    await m.connect();
    await sleep(1500);
    expect(sent.map(hex)).toEqual([]);
  }, 20000);
  it("a ping into the demo's boot loader at SE nd is ignored, as on the real unit, and the file is still taken; a stray block isn't", async () => {
    const m = model();
    m.startDemo("stock");
    m.go("Firmware");
    m.fwGo("mode");
    m.unit!.switchOnHoldingMode();
    m.unit!.pressAudition();
    m.session!.port.send(ping.message);
    await sleep(50);
    expect(m.unit!.shown()).toMatch(/SE|nd/);
    m.session!.port.send(Uint8Array.from([...ping.message.slice(0, 6), 0x7f, 0x7e, 0, 0, 0, 0, 0, 0, 0, 0xf7]));
    await sleep(50);
    expect(m.unit!.shown()).toMatch(/PA|ER/);
  });
});

describe("2: \"I have the backup file\" only for a backup the browser took (F2, probe keep)", () => {
  it("a download the browser refused: the button does nothing, the store waits, and the words never say downloads", async () => {
    const m = await linkedDemo();
    vi.spyOn(Model.prototype, "download").mockReturnValue(false);
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const job = m.sounds.storeSlot();
    await until(() => !!m.sounds.keepAsk);
    const name = m.sounds.keepAsk!;
    expect(m.sounds.keepSaved).toBe(false); // the button isn't offered
    m.sounds.haveBackup();
    await sleep(600);
    expect(m.sounds.keepAsk).toBe(name);
    expect(m.unit!.memory.has(312)).toBe(false);
    expect(m.sounds.result).toMatch(/did not save the backup/);
    m.sounds.cancel();
    await job;
    expect(`${m.sounds.error} ${m.sounds.result}`).not.toMatch(/in your downloads/);
  }, 20000);
  it("Save it again that the browser takes: offered then, and the words say so", async () => {
    const m = await linkedDemo();
    const dl = vi.spyOn(Model.prototype, "download").mockReturnValue(false);
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const job = m.sounds.storeSlot();
    await until(() => !!m.sounds.keepAsk);
    dl.mockReturnValue(true);
    m.sounds.saveAgain();
    expect(m.sounds.keepSaved).toBe(true);
    expect(m.sounds.result).toMatch(/I have the backup file/);
    m.sounds.haveBackup();
    await job;
    expect(m.sounds.result).toMatch(/Stored as program 312.*in your downloads/);
  }, 20000);
});

describe("3: Ask the unit while a job runs (F3, probes jobs and trace)", () => {
  it("is refused during a store, with the reason; the build stays and no ping goes out in the job", async () => {
    const m = await linkedDemo();
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const out = outgoing(m);
    const job = m.sounds.storeSlot();
    await until(() => !!m.sounds.busy);
    expect(m.running).not.toBe("");
    m.fw = { ...m.fw, step: "check" };
    await m.check();
    expect(m.fw.error).toMatch(/^Not now: storing into program 312/);
    expect(m.build?.name).toBe("OS 3.0.05");
    await until(() => !!m.sounds.keepAsk);
    m.sounds.haveBackup();
    await job;
    expect(m.sounds.result).toMatch(/Stored as program 312/);
    expect(out.map(hex)).not.toContain(PING);
  }, 20000);
  it("is refused during a brass1 load", async () => {
    const m = await linkedDemo();
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    m.fw = { ...m.fw, step: "check" };
    await m.check();
    expect(m.fw.error).toMatch(/^Not now: loading brass1/);
    expect(m.build?.name).toBe("OS 3.0.05");
    await load;
    expect(m.dsp.result).toMatch(/brass1 runs/);
  }, 20000);
});

describe("4: a Sounds action refused during a job leaves the job's own lines (F4)", () => {
  it("a read pressed while a store waits for its backup: said as the page's message; the store's question, then its result, stay", async () => {
    const m = await linkedDemo();
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const job = m.sounds.storeSlot();
    await until(() => !!m.sounds.keepAsk);
    const asked = m.sounds.result;
    await m.sounds.readCurrent();
    m.sounds.askSlot(0, 250);
    m.sounds.chooseFile("x.syx", new Uint8Array([0xf0, 0xf7]));
    expect(m.sounds.error).toBe("");
    expect(m.sounds.result).toBe(asked);
    expect(m.message).not.toBe("");
    m.sounds.haveBackup();
    await job;
    expect(m.sounds.error).toBe("");
    expect(m.sounds.result).toMatch(/Stored as program 312/);
  }, 20000);
});
