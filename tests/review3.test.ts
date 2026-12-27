/** The third R14 device-safety review (its probes P1 to P12, made tests): the wait after a firmware send kept in the mark until
 *  Ask the unit, through a reload, a second tab and the demo unit started meanwhile, and named by the switch question; a note
 *  let go while a job holds the unit owed, not sent; the ping first at Ask the unit, and a key's up forgotten once the unit
 *  restarted into update mode; while a reason holds polls only the holding job's own messages go out; the Firmware tab's
 *  backup holding the unit; a store waiting for the owner's word that the backup is theirs. Demo unit and a fake Web MIDI
 *  only. Real timers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { guardJobs } from "jtx-panel-kit/core/guards";
import { MidiPorts, type MidiAccessLike, type MidiInputLike, type MidiOutputLike } from "jtx-panel-kit/core/midi";
import type { Port } from "jtx-panel-kit/core/port";
import { Session } from "jtx-panel-kit/core/session";
import { UNIT_KEY } from "../src/driver.js";
import { FW_KEY } from "../src/marks.js";
import { Model } from "../src/model.js";
import { ownerKeepsBackups } from "./owner.js";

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
/** the SysEx op of one of the page's own messages ("08 07": the panel read), or its first two bytes */
const op = (x: Uint8Array) => (x[0] === 0xf0 ? hex(x.subarray(7, x[7] === 8 ? 9 : 8)) : hex(x.subarray(0, 1)));

let store: Map<string, string>;
let keeper: ReturnType<typeof ownerKeepsBackups>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.spyOn(Model.prototype, "download").mockReturnValue(true);
  keeper = ownerKeepsBackups();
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

/** A Web MIDI with one input and one output, both "A": what the page sends, and nothing answers. */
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
/** Your unit at step 7 after a whole send (as sendFile leaves it): the wait held. */
async function inTheWait(m: Model) {
  expect(await m.connect()).toBe(true);
  m.go("Firmware");
  m.fw = { ...m.fw, step: "send", afterSend: "send" };
  expect(m.fwGo("restart")).toBe(true);
  expect(m.isQuiet).toBe(true);
}

describe("1: the wait after a firmware send (P4, P8)", () => {
  it("a reload at step 7 comes back quiet at step 7, and Connect sends nothing", async () => {
    const sent = withMidi();
    const a = model();
    await inTheWait(a);
    await sleep(300);
    const n = sent.length;
    expect(JSON.parse(store.get(UNIT_KEY)!)).toMatchObject({ phase: "after-send", step: "restart" }); // D2: the unit's record
    a.leaving(); // pagehide
    const b = model(); // the reloaded page
    expect(b.fw.step).toBe("restart");
    expect(b.fw.afterSend).toBe("send");
    expect(b.tab).toBe("Firmware");
    expect(b.fwBrokeOff).toBe(false); // a whole send's wait, not a send that broke off
    expect(await b.connect()).toBe(true);
    expect(b.isQuiet).toBe(true);
    await sleep(1500);
    expect(sent.slice(n).map(hex)).toEqual([]);
    // It is back on, then Ask the unit: the one ping, and the record goes
    expect(b.backOn()).toBe(true);
    void b.check();
    await sleep(50);
    expect(sent.slice(n).map(hex)).toEqual([PING]);
    expect(store.has(UNIT_KEY)).toBe(false);
    expect(store.has(FW_KEY)).toBe(false);
    expect(model().fw.step).toBe("for-me");
  }, 20000);
  it("a second tab opened during it comes back at step 7 too, and opens no port while the first drives the unit (D1)", async () => {
    const sent = withMidi();
    const a = model();
    await inTheWait(a);
    const b = model();
    expect(b.fw.step).toBe("restart");
    expect(await b.connect()).toBe(false);
    expect([b.mode, b.ports, b.driver.blocked]).toEqual(["none", null, true]);
    const n = sent.length;
    await sleep(1500);
    expect(sent.length).toBe(n);
  }, 20000);
  it("a demo unit's wait is not taken by a new page: its demo unit is a fresh one", async () => {
    const a = model();
    a.go("Firmware");
    a.startDemo();
    await until(() => a.linked);
    a.fw = { ...a.fw, step: "send", afterSend: "send" };
    a.fwGo("restart");
    a.leaving();
    const b = model();
    expect(b.fw.step).toBe("for-me");
    expect(b.fw.afterSend).toBe("");
  });
  it("is named by the switch question; the demo started anyway keeps your unit's wait, and your unit again gets no ping", async () => {
    const sent = withMidi();
    const m = model();
    await inTheWait(m);
    await sleep(300);
    const n = sent.length;
    m.go("Start");
    expect(m.jobNow).toMatch(/wait after the firmware send/);
    expect(m.waiting).toBe(true);
    expect(m.startDemo("3.0.05")).toBe(false); // asks first
    expect(m.switchAsk?.job).toMatch(/wait after the firmware send/);
    m.switchAsk!.go(m.switchAsk!.job);
    expect(m.mode).toBe("demo");
    expect(m.fw.afterSend).toBe("send"); // never dropped for a real unit's wait
    expect(m.unitRecord).toMatchObject({ phase: "after-send" }); // D2: the record is your unit's
    expect(m.isQuiet).toBe(false); // the demo unit, fresh and started from Start, runs as usual
    await m.connect({ force: true });
    await sleep(1500);
    expect(sent.slice(n).map(hex)).toEqual([]);
  }, 20000);
  it("asks before the tab closes while it lasts (guardJobs), and not once Ask the unit has ended it", async () => {
    withMidi();
    const m = model();
    expect(await m.connect()).toBe(true);
    const ears: string[] = [];
    const win = { addEventListener: (t: string) => ears.push(`+${t}`), removeEventListener: (t: string) => ears.push(`-${t}`) };
    const off = guardJobs(m.session!, { win, awake: { start: async () => undefined, stop: () => undefined } as never });
    m.go("Firmware");
    m.fwGo("mode");
    expect(ears).toEqual([]); // update mode before a send: nothing to ask about yet
    m.fw = { ...m.fw, step: "send", afterSend: "send" };
    m.fwGo("restart");
    expect(ears).toEqual(["+beforeunload"]);
    expect(m.session!.busy.holds("job")).toMatch(/writing its flash/);
    expect(m.jobHolds).toBe(null); // not a job that locks Disconnect or the ports
    expect(m.portsLocked).toBe("");
    m.backOn();
    expect(ears).toEqual(["+beforeunload"]);
    await m.check();
    expect(ears.at(-1)).toBe("-beforeunload");
    off();
  }, 20000);
});

describe("2: a note let go while a job holds the unit (P1)", () => {
  it("is owed during a store, sent once it has ended", async () => {
    const m = await linkedDemo();
    await m.sounds.readCurrent();
    m.playNote(60);
    m.sounds.askShown(312);
    const out = outgoing(m);
    const job = m.sounds.storeSlot();
    await until(() => !!m.sounds.busy);
    m.endNote(60);
    expect(out.filter((x) => (x[0]! & 0xf0) === 0x80)).toEqual([]);
    await job;
    await until(() => out.some((x) => x[0] === 0x80));
    expect(out.filter((x) => x[0] !== 0xf0).map(hex)).toEqual(["80 3c 40", "b0 7b 00"]);
  }, 20000);
  it("is owed during a bank read", async () => {
    const m = await linkedDemo();
    m.playNote(62);
    const out = outgoing(m);
    const job = m.sounds.saveBank(3);
    await until(() => m.sounds.done > 2);
    m.endNote(62);
    expect(out.filter((x) => x[0] !== 0xf0)).toEqual([]);
    m.sounds.cancel();
    await job;
  }, 20000);
  it("is owed while the Firmware tab's backup holds the unit, which lets go of nothing itself", async () => {
    const m = await linkedDemo();
    m.playNote(65);
    const out = outgoing(m);
    const b = m.backup("globals");
    m.endNote(65);
    expect(out.filter((x) => x[0] !== 0xf0)).toEqual([]);
    await b;
    await until(() => out.some((x) => x[0] === 0x80));
    expect(out.filter((x) => x[0] !== 0xf0).map(hex)).toEqual(["80 41 40", "b0 7b 00"]);
  }, 20000);
  it("isn't sent into the update-mode quiet: let go here as it begins", async () => {
    const m = await linkedDemo();
    m.go("Play");
    m.playNote(64);
    expect(m.fwGo("mode")).toBe(true);
    expect(m.notes.size).toBe(0);
    const out = outgoing(m);
    m.go("Firmware");
    m.endNote(64);
    m.blurOff();
    await sleep(300);
    expect(out).toEqual([]);
  }, 20000);
});

describe("3: Ask the unit (P3)", () => {
  it("sends the ping before a key's up that waited through the quiet", async () => {
    const m = await linkedDemo();
    m.go("Play");
    m.keyDown(0x50);
    await until(() => m.keys!.state().down.has(0x50));
    m.fwGo("mode");
    const out = outgoing(m);
    m.keyUp(0x50);
    await sleep(300);
    expect(out).toEqual([]);
    m.fwGo("restart");
    m.backOn();
    void m.check();
    await until(() => out.length >= 2);
    expect(hex(out[0]!)).toBe(PING);
  }, 20000);
  it("sends no key's up after a send: the unit restarted, and holds nothing", async () => {
    const m = model();
    m.go("Firmware");
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    m.keyDown(0x50);
    await until(() => m.keys!.state().down.has(0x50));
    m.chooseDemoFile(false);
    await until(() => !!m.fw.file);
    m.fwGo("mode");
    m.unit!.switchOnHoldingMode();
    m.unit!.pressAudition();
    m.fwGo("send");
    const out = outgoing(m);
    await m.sendFile();
    expect(m.fw.result).toBe("sent");
    m.keyUp(0x50);
    m.unit!.switchOn();
    m.backOn();
    await m.check();
    await sleep(300);
    expect(out.filter((x) => op(x) === "08 06")).toEqual([]);
    expect(m.keys!.state().down.size).toBe(0);
  }, 30000);
});

describe("4: while a reason holds polls, only the holding job's own (P7, P11, P12)", () => {
  it("the ping answered after update mode began: no panel read, no dumps in the quiet", async () => {
    const m = model();
    m.go("Firmware");
    m.fw = { ...m.fw, step: "file" };
    const out = outgoing(m);
    m.startDemo("3.0.05");
    await sleep(0);
    expect(out.map(hex)).toEqual([PING]); // in flight
    expect(m.fwGo("mode")).toBe(true);
    await sleep(1500);
    expect(out.map(hex)).toEqual([PING]);
    expect(m.session!.status.phase).toBe("ready");
  }, 10000);
  for (const job of ["load", "store"] as const) {
    it(`a ${job} begun right after the unit answers again: the readings it queued wait until it has ended`, async () => {
      const m = await linkedDemo();
      if (job === "store") (await m.sounds.readCurrent(), m.sounds.askShown(312));
      const own = job === "load" ? ["08 0d", "08 09", "08 0e", "08 00"] : ["43", "41", "01", "08 00"];
      const inside: string[] = [];
      const add = m.log.add.bind(m.log);
      // while the job's reason holds the unit
      m.log.add = (d, x) => (d === "out" && !!m.session?.busy.why && inside.push(op(x)), add(d, x));
      m.session!.recheck(); // a port chosen again: the next job pings first, and the answer reads the globals and the sound
      await until(() => m.session!.status.phase === "ready");
      const p = job === "load" ? m.loadBrass1() : m.sounds.storeSlot();
      await p;
      expect(inside.filter((o) => !own.includes(o))).toEqual([]);
      if (job === "store") expect(inside.filter((o) => o === "43").length).toBe(1); // the store's own protect check only
    }, 30000);
  }
  it("a Sounds read begun while a panel read is out waits for its reply before its own first message", async () => {
    const m = await linkedDemo();
    const seq: string[] = [];
    let started = false;
    const add = m.log.add.bind(m.log);
    m.log.add = (d, x) => {
      seq.push(`${d} ${op(x)}`);
      add(d, x);
      if (d === "out" && op(x) === "08 07" && !started) (started = true), void m.sounds.readCurrent();
    };
    await until(() => !!m.sounds.shown);
    const at07 = seq.indexOf("out 08 07"), at40 = seq.indexOf("out 40");
    expect(at07).toBeGreaterThanOrEqual(0);
    expect(seq.slice(at07 + 1, at40).some((e) => e.startsWith("in "))).toBe(true); // the panel's reply came first
  }, 20000);
  it("kit: a job taken from the queue before the reason began stops after its ping; idle waits for what runs", async () => {
    const sent: string[] = [];
    let answer = true;
    const ears = new Set<(m: Uint8Array) => void>();
    const port: Port = {
      name: "t",
      send: (m) => {
        sent.push(hex(m));
        if (answer) setTimeout(() => ears.forEach((e) => e(Uint8Array.from([9, m[0]!]))), 20);
      },
      listen: (fn) => (ears.add(fn), () => void ears.delete(fn)),
      close: () => undefined,
    };
    const s = new Session(port, { message: Uint8Array.from([1]), match: (m) => (m[1] === 1 ? true : undefined) }, 200, undefined, { ownOnly: true });
    const x = (b: number) => (ex: Parameters<Parameters<Session["run"]>[0]>[0]) => ex(Uint8Array.from([b]), (m) => (m[1] === b ? b : undefined));
    const read = s.run(x(7), { low: true }); // the poll: taken at once, pings first (the session is doubtful)
    const plain = s.run(x(0x43)); // a reading queued at ready
    await sleep(5);
    const end = s.busy.begin("a Sounds job", { controls: true, polls: true });
    let idle = false;
    void s.idle().then(() => (idle = true));
    await sleep(300);
    expect(sent).toEqual(["01"]); // the ping only: the poll and the reading wait
    expect(idle).toBe(true);
    // a long job's own runs meanwhile; nothing else does
    end();
    await read;
    await plain;
    const jobEnd = s.busy.begin("held by another", { controls: true, polls: true });
    const other = s.run(x(0x40));
    jobEnd();
    await other;
    expect(sent).toEqual(["01", "43", "07", "40"]); // the poll at the front again, low: after the reading
    const own = s.job("a DSP load", x(0x0d));
    const queued = s.run(x(0x40));
    await own;
    await queued;
    expect(sent.slice(4)).toEqual(["0d", "40"]);
    answer = false;
  }, 10000);
});

describe("5: the switch question names every job (P8)", () => {
  it("a sound tried, a program chosen, a read, and the update-mode quiet", async () => {
    const m = await linkedDemo();
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    m.sounds.dismiss();
    const tried = m.sounds.audition(0);
    await until(() => !!m.sounds.busy);
    expect(m.jobNow).toMatch(/trying a sound/);
    expect(m.startDemo("3.0.05")).toBe(false);
    expect(m.switchAsk?.job).toMatch(/trying a sound/);
    m.cancelSwitch();
    await tried;
    const chose = m.sounds.choose(345);
    expect(m.jobNow).toMatch(/choosing program 345/);
    await chose;
    const read = m.sounds.readProgram(410);
    expect(m.jobNow).toMatch(/reading program 410/);
    await read;
    expect(m.jobNow).toBe("");
    m.fwGo("mode");
    expect(m.jobNow).toMatch(/update-mode wait/);
    expect(m.startDemo("3.0.05")).toBe(false);
    m.cancelSwitch();
  }, 20000);
});

describe("6: the Firmware tab's backup holds the unit (P9)", () => {
  it("no store or load starts while it waits for its reply", async () => {
    const m = await linkedDemo();
    await m.sounds.readCurrent();
    m.go("Firmware");
    const b = m.backup("globals");
    expect(m.session!.busy.why).toMatch(/global settings for a backup/);
    expect(m.sounds.why).not.toBe("");
    expect(m.dspWhy).not.toBe("");
    m.sounds.askShown(312);
    const out = outgoing(m);
    await m.sounds.storeSlot();
    expect(m.sounds.error).toMatch(/for a backup/);
    expect(out.map(op)).not.toContain("01");
    expect(await b).not.toBe(null);
    expect(m.session!.busy.why).toBe(null);
  }, 20000);
});

describe("7: a store waits for the owner's word that the backup is theirs", () => {
  it("though the browser took the download: nothing stored until \"I have the backup file\"; Save it again offers it again", async () => {
    keeper.mockRestore();
    const m = await linkedDemo();
    const dl = vi.spyOn(Model.prototype, "download").mockReturnValue(true);
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const out = outgoing(m);
    const job = m.sounds.storeSlot();
    await until(() => !!m.sounds.keepAsk);
    await sleep(400);
    expect(out.map(op)).not.toContain("01"); // no store message
    expect(m.unit!.memory.has(312)).toBe(false);
    expect(m.sounds.result).toMatch(/I have the backup file/);
    const n = dl.mock.calls.length;
    m.sounds.saveAgain();
    expect(dl.mock.calls.length).toBe(n + 1);
    expect(dl.mock.calls.at(-1)![0]).toBe(m.sounds.keepAsk);
    m.sounds.haveBackup();
    await job;
    expect(m.sounds.result).toMatch(/Stored as program 312/);
    expect(m.unit!.memory.has(312)).toBe(true);
  }, 20000);
  it("waits for \"I have the backup file\" after a save from the list too (D3), and Stop leaves the unit as it was", async () => {
    keeper.mockRestore();
    const m = await linkedDemo();
    vi.spyOn(Model.prototype, "download").mockReturnValue(false); // the browser didn't take it as it was made
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    let job = m.sounds.storeSlot();
    await until(() => !!m.sounds.keepAsk);
    expect(m.sounds.keepSaved).toBe(false);
    m.sounds.savedFile(m.sounds.keepAsk!); // saved from the list: the browser took it
    expect(m.sounds.keepSaved).toBe(true); // the button is offered now
    await sleep(600);
    expect(m.unit!.memory.has(312)).toBe(false); // but nothing is stored until it is pressed
    expect(m.sounds.result).toMatch(/I have the backup file/);
    m.sounds.haveBackup();
    await job;
    expect(m.sounds.result).toMatch(/Stored as program 312/);
    m.sounds.askShown(313);
    job = m.sounds.storeSlot();
    await until(() => !!m.sounds.keepAsk);
    m.sounds.cancel();
    await job;
    expect(m.sounds.error).toMatch(/Stopped before storing: nothing was written/);
    expect(m.unit!.memory.has(313)).toBe(false);
    expect(m.sounds.keepAsk).toBe(null);
  }, 20000);
});
