/** The second R14 device-safety review (27 Dec 2026), items 1 to 8, on the demo unit, a fake Port and a fake Web MIDI (no real
 *  port, no hardware): a panel key's up never queued without its down; ups held while busy holds polls; the firmware steps
 *  after a send keep the update-mode wait until Ask the unit; a send whose port goes part-way is said as cut off; a second
 *  tab asks nothing while another runs a job, nor before it has the lock; a mark's data kept when the storage refuses; no
 *  note-offs during a job; update mode refused during a job and the Send step kept in sight; the switch question's words
 *  live. Real timers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdUnit } from "../kit/src/core/guards.js";
import { Keys, keyRules } from "../kit/src/core/keys.js";
import { MidiPorts, type MidiAccessLike, type MidiInputLike, type MidiOutputLike } from "../kit/src/core/midi.js";
import type { Port } from "../kit/src/core/port.js";
import { Session, type Exchange } from "../kit/src/core/session.js";
import { demoFile, messagesOf } from "../src/fwbridge.js";
import { Marks, STORE_KEY } from "../src/marks.js";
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
let store: Map<string, string>;
beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.spyOn(Model.prototype, "download").mockReturnValue(true);
  ownerKeepsBackups();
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
const hex = (x: Uint8Array) => Array.from(x, (b) => b.toString(16).padStart(2, "0")).join(" ");
const status = (x: Uint8Array) => (x[0] ?? 0) & 0xf0;
const offs = (out: Uint8Array[]) => out.filter((x) => status(x) === 0x80 || (status(x) === 0x90 && x[2] === 0) || (status(x) === 0xb0 && x[1] === 123));

/** A demo unit (stock by default) in update mode, the made-up file chosen, at step 6. */
async function atSend(firmware: "stock" | "3.0.05" = "stock") {
  const m = model();
  m.go("Firmware");
  m.startDemo(firmware);
  m.chooseDemoFile(false);
  await until(() => !!m.fw.file);
  m.fwGo("mode");
  m.unit!.switchOnHoldingMode();
  m.unit!.pressAudition();
  m.fwGo("send");
  return m;
}
const linkedDemo = async () => {
  const m = model();
  m.startDemo();
  await until(() => m.linked && !m.session!.busy.why);
  return m;
};

/** A Port whose unit answers every message at once: ping 10 -> 11, a key's down 20 -> 21 and up 30 -> 31. */
function answering() {
  const sent: Uint8Array[] = [];
  const ears = new Set<(m: Uint8Array) => void>();
  const port: Port = {
    name: "fake",
    send: (m) => {
      sent.push(m);
      setTimeout(() => ears.forEach((e) => e(Uint8Array.from([(m[0] ?? 0) + 1, m[1] ?? 0]))), 0);
    },
    listen: (fn) => (ears.add(fn), () => void ears.delete(fn)),
    close: () => undefined,
  };
  return { port, sent };
}
const PING = { message: Uint8Array.from([0x10]), match: (m: Uint8Array) => (m[0] === 0x11 ? true : undefined) };
const sender = {
  down: (x: Exchange, c: number) => x(Uint8Array.from([0x20, c]), (m) => (m[0] === 0x21 ? true : undefined)),
  up: (x: Exchange, c: number) => x(Uint8Array.from([0x30, c]), (m) => (m[0] === 0x31 ? true : undefined)),
};

describe("1: a panel key while the page can't send", () => {
  it("sends nothing, not even a ping, for a click during the firmware send on a stock unit (the probe)", async () => {
    const m = await atSend();
    const file = new Set(messagesOf(m.fw.file!.syx).map(hex));
    const send = m.sendFile();
    await until(() => m.fw.done > 2);
    const out = outgoing(m);
    m.go("Play");
    m.keyDown(0x50);
    m.keyUp(0x50);
    await sleep(1500);
    expect(out.filter((x) => !file.has(hex(x))).map(hex)).toEqual([]); // nothing but the file
    expect(out.length).toBeGreaterThan(0);
    m.cancelSend();
    await send;
  }, 20000);
  it("kit: an up whose down never went out queues nothing, so a doubtful session sends no ping", async () => {
    const { port, sent } = answering();
    const s = new Session(port, PING, 100);
    const k = new Keys(s, sender, keyRules());
    k.up(5);
    k.releaseAll();
    await sleep(50);
    expect(sent).toEqual([]);
    k.dispose();
  });
  it("kit: a key's up waits while busy holds polls, and goes when it ends", async () => {
    const { port, sent } = answering();
    const s = new Session(port, PING, 100);
    const k = new Keys(s, sender, keyRules());
    k.down(5);
    await until(() => k.state().down.has(5), 1000);
    const end = s.busy.begin("a job of the unit's", { controls: false, polls: true });
    sent.length = 0;
    k.up(5);
    await sleep(50);
    expect(sent).toEqual([]);
    end();
    await until(() => sent.length > 0, 1000);
    expect(sent.map(hex)).toEqual(["30 05"]);
    k.dispose();
  });
  it("draws the keys out of reach while the page can't send, and says why", async () => {
    const m = await atSend("3.0.05");
    expect(m.cantSend).not.toBe("");
    m.keyDown(0x50);
    expect(m.message).toBe(m.cantSend);
    expect(m.keys?.state().down.size).toBe(0);
  });
});

describe("2: the firmware steps after a send", () => {
  it("keep the update-mode wait from the end of a whole send to Ask the unit", async () => {
    const m = await atSend();
    await m.sendFile();
    expect(m.fw.step).toBe("restart");
    const out = outgoing(m);
    for (const s of ["for-me", "risks", "backup", "file", "back", "check"] as const) expect([s, m.fwGo(s)]).toEqual([s, false]);
    expect(m.fw.step).toBe("restart");
    // Nothing happens? is read without ending the wait
    expect(m.fwGo("trouble")).toBe(true);
    expect(m.isQuiet).toBe(true);
    expect(m.fwGo("for-me")).toBe(false);
    // update mode again: no "It isn't in update mode" once a send has finished
    expect(m.fwGo("mode")).toBe(true);
    expect(m.canLeaveUpdateMode).toBe(false);
    expect(m.notInUpdateMode()).toBe(false);
    expect(m.fwGo("restart")).toBe(true);
    await sleep(1500);
    expect(out).toEqual([]);
    // It is back on: step 8, still quiet
    expect(m.backOn()).toBe(true);
    expect(m.fw.step).toBe("check");
    expect(m.isQuiet).toBe(true);
    expect(m.fwGo("for-me")).toBe(false);
    await sleep(1500);
    expect(out).toEqual([]);
    m.unit!.switchOn();
    await m.check();
    expect(m.isQuiet).toBe(false);
    expect(out.length).toBeGreaterThan(0); // the one question, now
    expect(m.fwGo("for-me")).toBe(true);
  }, 30000);
  it("keep it after a send that was stopped, at step 6", async () => {
    const m = await atSend();
    const send = m.sendFile();
    await until(() => m.fw.done > 2);
    m.cancelSend();
    await send;
    expect(m.fw.result).toBe("stopped");
    expect(m.isQuiet).toBe(true);
    expect(m.fwGo("for-me")).toBe(false);
    expect(m.fwGo("file")).toBe(false);
    expect(m.fwGo("mode")).toBe(true);
    expect(m.canLeaveUpdateMode).toBe(false);
    expect(m.isQuiet).toBe(true);
  }, 20000);
});

/** A Web MIDI with one input and one output, both "A"; `unplug` takes the output away. No real port. */
function fakeMidi() {
  const sent: Uint8Array[] = [];
  const ears = new Set<(e: unknown) => void>();
  const input: MidiInputLike = { id: "i", name: "A", state: "connected", open: async () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined };
  const output: MidiOutputLike & { state: string } = { id: "o", name: "A", state: "connected", open: async () => undefined, send: (d) => void sent.push(Uint8Array.from(d)) };
  const inputs = new Map([["i", input]]), outputs = new Map([["o", output]]);
  const access: MidiAccessLike = { inputs, outputs, addEventListener: (_t, f) => void ears.add(f), removeEventListener: (_t, f) => void ears.delete(f) };
  return { access, sent, unplug: () => (outputs.delete("o"), ears.forEach((f) => f({}))) };
}
async function unitAtSend() {
  const m = model();
  const midi = fakeMidi();
  const ports = new MidiPorts(midi.access, null);
  await ports.choose("input", "i");
  await ports.choose("output", "o");
  expect(ports.link).toBe("open");
  m.fw = { ...m.fw, step: "send", file: { name: "x.syx", syx: demoFile(), sha: "", chosenSha: "", messages: 145, stock: false, demo: false, version: [0x18, 0x05] } };
  m.ports = ports;
  m.mode = "unit";
  (m as unknown as { link(p: Port): void }).link(ports.port);
  return { m, midi, ports };
}

describe("3: a send whose port goes part-way", () => {
  it("is said as cut off, not as whole, when the port goes", async () => {
    const { m, midi } = await unitAtSend();
    const send = m.sendFile();
    await until(() => m.fw.done >= 2);
    midi.unplug();
    const ended = await Promise.race([send.then(() => true), sleep(4000).then(() => false)]);
    expect(ended).toBe(true);
    expect(m.fw.result).toBe("failed");
    expect(m.fw.error).toMatch(/^The send was cut off after \d+ of 145 messages: the MIDI port went/);
    expect(midi.sent.filter((x) => x[7] === 0x7e).length).toBeLessThan(10);
  }, 20000);
  it("is said as cut off when a message is dropped with the link still open", async () => {
    const { m, ports } = await unitAtSend();
    const send = m.sendFile();
    await until(() => m.fw.done >= 2);
    (ports as unknown as { output: null }).output = null; // the port drops what it is given (unsent counts it)
    const ended = await Promise.race([send.then(() => true), sleep(4000).then(() => false)]);
    expect(ended).toBe(true);
    expect(m.fw.error).toMatch(/cut off/);
  }, 20000);
  it("locks the port picker while the firmware is sent, a brass1 load or a store runs", async () => {
    const m = await atSend();
    expect(m.portsLocked).toBe("");
    const send = m.sendFile();
    await until(() => m.fw.done > 0);
    expect(m.portsLocked).toMatch(/firmware is sent/);
    m.cancelSend();
    await send;
    m.stop(); // the unit's lock goes with it
    const n = await linkedDemo();
    const load = n.loadBrass1();
    await until(() => n.dsp.done > 0);
    expect(n.portsLocked).toMatch(/loading brass1/);
    await load;
    await n.sounds.readCurrent();
    n.sounds.askShown(312);
    const st = n.sounds.storeSlot();
    await until(() => !!n.sounds.busy);
    expect(n.portsLocked).not.toBe("");
    await st;
    expect(n.portsLocked).toBe("");
  }, 30000);
});

describe("4: a second tab while another runs a job", () => {
  it("asks the unit nothing until the other tab's job has ended", async () => {
    vi.stubGlobal("navigator", { userAgent: "test" }); // no Web Locks: only the job's mark tells the second tab
    const a = await linkedDemo();
    const load = a.loadBrass1();
    await until(() => a.dsp.done > 0);
    const b = model();
    const out = outgoing(b);
    b.startDemo();
    expect(b.waitsForTab).toBe(true);
    let during = 0;
    void load.then(() => (during = out.length));
    await load;
    expect(during).toBe(0); // nothing while the load ran in tab a
    await until(() => out.length > 0, 4000);
    expect(b.waitsForTab).toBe(false);
  }, 30000);
  it("polls only once it has the unit's lock", async () => {
    let grant: (() => void) | null = null;
    const locks = {
      request: (_n: string, o: { ifAvailable?: boolean }, fn: (l: unknown) => Promise<unknown>) => {
        if (o.ifAvailable) return fn(null); // another tab has it
        grant = () => void fn({});
        return new Promise(() => undefined);
      },
    };
    vi.stubGlobal("navigator", { userAgent: "test", locks });
    const b = model();
    const out = outgoing(b);
    b.startDemo();
    await sleep(1200);
    expect(out).toEqual([]);
    expect(grant).not.toBe(null);
    grant!();
    await until(() => out.length > 0, 3000);
  }, 10000);
  it("kit: holdUnit says when the lock is this tab's, and at once without locks", () => {
    const told: string[] = [];
    const busy = new Session(answering().port, PING).busy;
    holdUnit("x", busy, { locks: null, onHeld: () => told.push("none") });
    let fn: ((l: unknown) => Promise<unknown>) | null = null;
    holdUnit("y", busy, { locks: { request: (_n, o, f) => (o.ifAvailable ? f(null) : ((fn = f), new Promise(() => undefined))) }, onHeld: () => told.push("got") });
    expect(told).toEqual(["none"]);
    void fn!({});
    expect(told).toEqual(["none", "got"]);
  });
});

describe("5: a mark's data with the storage refused or its record gone", () => {
  it("a cut-off store says what it did when the storage refuses every write", () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("refused"); }, removeItem: () => undefined });
    const k = new Marks(() => 1000, "a");
    k.begin(STORE_KEY, { slot: 312 });
    k.update(STORE_KEY, { backup: "a-station-312-before.syx" });
    k.update(STORE_KEY, { storing: true });
    k.cutOff(STORE_KEY);
    const b = k.seen(STORE_KEY).broke;
    expect([b?.slot, b?.backup, b?.storing, b?.broke]).toEqual([312, "a-station-312-before.syx", true, true]);
  });
  it("the heartbeat keeps the job's current data when its record has gone", async () => {
    const k = new Marks(() => Date.now(), "a");
    k.begin(STORE_KEY, { slot: 312 });
    k.update(STORE_KEY, { backup: "b.syx", storing: true });
    store.delete(STORE_KEY); // another tab's Understood, or the browser clearing it
    await sleep(2300);
    const m = JSON.parse(store.get(STORE_KEY)!).a;
    expect([m.slot, m.backup, m.storing]).toEqual([312, "b.syx", true]);
    k.end(STORE_KEY);
  }, 5000);
});

describe("6: note-offs during a job", () => {
  it("Notes off during a brass1 load lets go here, and the unit's go when it has ended", async () => {
    const m = await linkedDemo();
    m.playNote(60);
    const load = m.loadBrass1(); // its own Notes off first
    await until(() => m.dsp.done > 0);
    const out = outgoing(m);
    m.notes.add(62); // as if held
    m.notesOff();
    m.setChannel(5);
    expect(m.channel).toBe(5);
    expect(m.notes.size).toBe(0);
    expect(m.message).toMatch(/released when the brass1 load has ended/);
    expect(offs(out)).toEqual([]);
    await load;
    await until(() => offs(out).length > 0, 2000);
    expect(offs(out).map(hex)).toEqual(["80 3e 40", "b0 7b 00"]); // channel 1's: the note and CC 123
  }, 20000);
  it("a store that reads the globals mid-way changes the channel without sending", async () => {
    const m = await linkedDemo();
    await m.sounds.readCurrent();
    m.channel = 7; // the unit's Rx is 1: the store's globals read changes it
    m.notes.add(60);
    const out = outgoing(m);
    m.sounds.askShown(312);
    const st = m.sounds.storeSlot();
    await until(() => m.channel === 1);
    expect(offs(out)).toEqual([]);
    expect(m.sounds.busy).not.toBe("");
    await st;
    await until(() => offs(out).length > 0, 2000);
    expect(offs(out).map(hex)).toEqual(["86 3c 40", "b6 7b 00"]); // after it, on the old channel
  }, 20000);
  it("the tab closing during a store sends no note-off", async () => {
    const m = await linkedDemo();
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const st = m.sounds.storeSlot();
    await until(() => (store.get(STORE_KEY) ?? "").includes('"storing":true'));
    const out = outgoing(m);
    m.notes.add(60);
    m.leaving();
    await st;
    expect(offs(out)).toEqual([]);
  }, 20000);
});

describe("7: update mode while a job runs, and the Send step while sending", () => {
  it("refuses step 5 during a brass1 load and a store, with the reason", async () => {
    const m = await linkedDemo();
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    expect(m.fwGo("mode")).toBe(false);
    expect(m.message).toMatch(/^Not now: loading brass1/);
    expect(m.fwStepRefused("send")).toBe(true);
    expect(m.isQuiet).toBe(false);
    expect(m.fw.step).toBe("for-me");
    await load;
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const st = m.sounds.storeSlot();
    await until(() => !!m.sounds.busy);
    expect(m.fwGo("mode")).toBe(false);
    await st;
    expect(m.fwGo("mode")).toBe(true);
  }, 30000);
  it("keeps the Send step while sending", async () => {
    const m = await atSend();
    const send = m.sendFile();
    await until(() => m.fw.done > 0);
    expect(m.fwGo("mode")).toBe(false);
    expect(m.fwGo("restart")).toBe(false);
    expect(m.fw.step).toBe("send");
    m.cancelSend();
    await send;
  }, 20000);
});

describe("8: the switch question follows the jobs", () => {
  it("names the job running now, and says when nothing runs", async () => {
    const m = await linkedDemo();
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    m.startDemo("stock");
    expect(m.switchAsk?.job).toMatch(/loading brass1/);
    await load;
    expect(m.switchAsk?.job).toBe("");
    const all = m.sounds.saveBank("all");
    await until(() => m.sounds.done > 0);
    expect(m.switchAsk?.job).toMatch(/reading all 400/);
    m.sounds.cancel();
    await all;
  }, 30000);
});
