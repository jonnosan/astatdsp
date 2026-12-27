/** The fifth R14 review (its probes r14e A1-A5, B1-B4, C, D1-D2, and the still-valid ones of r14c and r14k, made tests), and
 *  the model that replaced five rounds of patches:
 *
 *  - D1 one tab drives: only the tab holding the Web Lock `astatdsp:driver` (or, without Web Locks, whose heartbeat mark is
 *    fresh) opens MIDI ports; another tab opens none, sends nothing, and offers "Use this tab instead", which the driving tab
 *    refuses while a job, an update-mode quiet or an after-send wait runs there.
 *  - D2 the quiet belongs to the real unit: the record `astatdsp:unit-state`, set as the owner reaches update mode whatever is
 *    connected (not with the demo unit connected), cleared only by the owner's word with the real unit connected in the
 *    driving tab; every step can be read meanwhile, only what would send waits; while it is set nothing reaches a real unit but the firmware send at step 6 and the ping Ask the unit leads
 *    with.
 *  - D3 a save from the Sounds list is not "I have the backup file".
 *  - D4 a port recheck during a brass1 load or back to stock leaves the result line.
 *
 *  The "real" unit is a DemoUnit behind a fake Web MIDI (fakes.ts); the Web Locks are fakes too. No real port. Real timers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UNIT_KEY } from "../src/driver.js";
import { LEAVE_AFTER_WHY, LEAVE_QUIET_WHY, type Model, REAL_AFTER, REAL_QUIET, TABS } from "../src/model.js";
import { KNOBS } from "../src/params.js";
import { ComputerKeys } from "../src/playkeys.js";
import { programsFile } from "../src/files.js";
import { PING, atSEnd, fake, fakeLocks, hex, isFw, kind, model, outgoing, realUnit, setup, sleep, teardown, until } from "./fakes.js";
import { ownerKeepsBackups } from "./owner.js";

beforeEach(() => setup());
afterEach(teardown);

const linked = async (m: Model) => {
  expect(await m.connect()).toBe(true);
  await until(() => m.linked);
  await m.session!.idle();
};
const linkedDemo = async () => {
  const m = model();
  m.startDemo();
  await until(() => m.linked && !m.session!.busy.why && !!m.session!.status.ms);
  await m.session!.idle();
  return m;
};
/** Every control of the page pressed, and (`jobs`) every job the owner can start. */
async function sweep(m: Model, jobs = true) {
  const ck = new ComputerKeys(m);
  for (const t of TABS) m.go(t);
  m.go("Play");
  ck.down("z");
  ck.octave(1);
  ck.up("z");
  m.playNote(70);
  m.endNote(70);
  m.keyDown(0x50);
  m.keyUp(0x50);
  m.turn(KNOBS[0]!, 90);
  m.knobsBy = "cc";
  m.turn(KNOBS[1]!, 40);
  m.knobsBy = "knob";
  m.blurOff();
  m.notesOff();
  m.setChannel(5);
  m.setChannel(1);
  m.go("Sounds");
  if (jobs) await sweepJobs(m);
  m.session?.recheck();
  m.go("Firmware");
  await sleep(1300);
}
async function sweepJobs(m: Model) {
  await m.sounds.readCurrent();
  await m.sounds.readGlobals();
  await m.sounds.saveBank(3);
  await m.sounds.choose(345);
  await m.backup("globals");
  await m.backup("sound");
  await m.loadBrass1();
  await m.backToStock();
}

describe("D1: one tab drives the unit", () => {
  it("a second tab opens no port and asks the browser for no MIDI while another tab drives (Web Locks)", async () => {
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const a = model();
    await linked(a);
    expect(a.driver.held).toBe(true);
    const asked = r.midi.asked, n = r.sent.length;
    const b = model();
    await until(() => b.driver.blocked, 2000); // a fresh tab sees it at once
    expect(await b.connect()).toBe(false);
    expect([b.mode, b.ports, b.session, b.driver.blocked]).toEqual(["none", null, null, true]);
    expect(r.midi.asked).toBe(asked);
    await sleep(800);
    expect(r.sent.length - n).toBeGreaterThan(0); // a polls; b sends nothing (it has no port)
    // the demo unit runs in any tab
    b.startDemo();
    await until(() => b.linked);
    expect(b.driver.held).toBe(false);
  }, 20000);
  it("without Web Locks a fresh heartbeat mark of another tab keeps a second tab off the unit", async () => {
    const r = realUnit();
    const a = model();
    await linked(a);
    const b = model();
    const asked = r.midi.asked;
    expect(await b.connect()).toBe(false);
    expect(b.driver.blocked).toBe(true);
    expect(r.midi.asked).toBe(asked);
    // a lets go (Disconnect): the mark goes, and b may connect
    await a.disconnect();
    expect(await b.connect()).toBe(true);
  }, 20000);
  it("Use this tab instead: the driving tab, idle, lets go; this one connects, and the other says so", async () => {
    const locks = fakeLocks();
    realUnit({ locks });
    const a = model();
    await linked(a);
    const b = model();
    expect(await b.connect()).toBe(false);
    expect(await b.useThisTab()).toBe(true);
    expect([a.mode, a.driver.held, b.mode, b.driver.held, b.driver.blocked]).toEqual(["none", false, "unit", true, false]);
    expect(a.message).toMatch(/Another tab of this page took your unit over/);
    await until(() => b.linked);
  }, 20000);
  it("Use this tab instead without Web Locks: the channel asks, the mark goes", async () => {
    realUnit();
    const a = model();
    await linked(a);
    const b = model();
    expect(await b.useThisTab()).toBe(true);
    expect([a.mode, b.mode]).toEqual(["none", "unit"]);
  }, 20000);
  it("is refused while the driving tab runs a job, an update-mode quiet or an after-send wait, and this tab says why", async () => {
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const a = model();
    await linked(a);
    const b = model();
    // a brass1 load on your unit
    const load = a.loadBrass1();
    await until(() => a.dsp.done > 0);
    expect(await b.useThisTab()).toBe(false);
    expect(b.driver.refused).toMatch(/running a job on the unit \(loading brass1/);
    expect([b.mode, b.ports]).toEqual(["none", null]);
    await load;
    expect(a.dsp.result).toMatch(/brass1 runs/);
    // update mode
    a.go("Firmware");
    a.fwGo("mode");
    expect(await b.useThisTab()).toBe(false);
    expect(b.driver.refused).toMatch(/may be in update mode/);
    // the after-send wait
    a.fw = { ...a.fw, step: "send", afterSend: "send" };
    a.fwGo("restart");
    expect(await b.useThisTab()).toBe(false);
    expect(b.driver.refused).toMatch(/writing its flash/);
    expect([a.mode, a.driver.held, b.ports]).toEqual(["unit", true, null]);
    void r;
  }, 30000);
  it("B1: a tab without the unit reaches update mode: the driving tab sends your unit nothing at all (probe B1)", async () => {
    const locks = fakeLocks();
    const r = realUnit({ locks });
    ownerKeepsBackups();
    const b = model();
    await linked(b);
    const a = model();
    expect(await a.connect()).toBe(false);
    a.go("Firmware");
    expect(a.fwGo("mode")).toBe(true); // nothing connected here: your unit's record all the same (D2)
    await sleep(300); // a read under way ends (the fake unit takes a message a moment after it is sent)
    const n0 = r.sent.length;
    atSEnd(r.u);
    expect(b.cantSend).toBe(REAL_QUIET);
    expect(b.sounds.why).toBe(REAL_QUIET);
    expect(b.dspWhy).toBe(REAL_QUIET);
    await sweep(b);
    expect(r.kinds(n0)).toEqual([]);
    expect(r.u.boot).toBe("send"); // still at SE nd
    // its steps went where your unit may be
    expect(b.fw.step).toBe("mode");
  }, 40000);
  it("the gate: a job of the driving tab already under way when another tab reaches update mode sends your unit nothing more", async () => {
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const b = model();
    await linked(b);
    await b.sounds.readCurrent();
    b.sounds.askShown(312);
    const store = b.sounds.storeSlot();
    await until(() => !!b.sounds.keepAsk); // the store waits for the owner's word on its backup
    // another tab may not begin update mode while this one runs a job on your unit
    const a = model();
    a.go("Firmware");
    expect(a.fwGo("mode")).toBe(false);
    expect(a.message).toMatch(/another tab of this page is running a store into the unit's memory on your unit/);
    expect(a.unitRecord).toBe(null);
    // the record there all the same (the site's storage written by another tab as the job ran): the gate holds everything back
    fake.store.set(UNIT_KEY, JSON.stringify({ phase: "update-mode", step: "mode", since: Date.now() }));
    await sleep(300);
    const n0 = r.sent.length;
    b.session!.port.send(Uint8Array.from([0x90, 60, 100])); // whatever sends through the session's port
    b.sounds.haveBackup(); // the store goes on: what it sends is held back
    await store;
    expect(r.kinds(n0)).toEqual([]);
    expect(r.u.memory.has(312)).toBe(false);
    expect(b.sounds.error).not.toBe("");
  }, 30000);
  it("B2: the record has no heartbeat: an hour old, it holds as it did", async () => {
    const locks = fakeLocks();
    const r = realUnit({ locks });
    const b = model();
    await linked(b);
    const a = model();
    a.go("Firmware");
    a.fwGo("mode");
    const rec = JSON.parse(fake.store.get(UNIT_KEY)!);
    fake.store.set(UNIT_KEY, JSON.stringify({ ...rec, since: rec.since - 3_600_000 }));
    await sleep(300);
    const n0 = r.sent.length;
    a.leaving(); // the tab that set it went
    b.playNote(60);
    b.turn(KNOBS[0]!, 3);
    await sleep(1200);
    expect(r.kinds(n0)).toEqual([]);
    expect(b.realWait).toBe(REAL_QUIET);
  }, 20000);
  for (const how of ["disconnect", "close"] as const) {
    it(`B3: the driving tab at step 6 lets go (${how}); the tab open before it sends nothing, and comes back quiet when connected`, async () => {
      const locks = fakeLocks();
      const r = realUnit({ locks });
      const a = model();
      await linked(a);
      const b = model();
      expect(await b.connect()).toBe(false);
      a.go("Firmware");
      a.fwGo("mode");
      a.fwGo("send");
      await sleep(300); // a read under way ends
      const n0 = r.sent.length;
      atSEnd(r.u);
      if (how === "disconnect") await a.disconnect();
      else a.leaving();
      await sleep(1500);
      expect(r.kinds(n0)).toEqual([]);
      // b connects: the record first, then the ports; nothing goes to the unit at SE nd
      expect(await b.connect()).toBe(true);
      expect([b.fw.step, b.tab, b.isQuiet]).toEqual(["send", "Firmware", true]);
      await sleep(1500);
      expect(r.kinds(n0)).toEqual([]);
      expect(r.u.boot).toBe("send"); // still at SE nd
    }, 20000);
    it(`B4: the driving tab in the after-send wait lets go (${how}); nothing to the unit from the other tab`, async () => {
      const locks = fakeLocks();
      const r = realUnit({ locks });
      const a = model();
      await linked(a);
      const b = model();
      expect(await b.connect()).toBe(false);
      a.go("Firmware");
      a.fw = { ...a.fw, step: "send", afterSend: "send" };
      a.fwGo("restart");
      await sleep(300);
      const n0 = r.sent.length;
      if (how === "disconnect") await a.disconnect();
      else a.leaving();
      await sleep(1000);
      expect(await b.connect()).toBe(true);
      expect([b.fw.step, b.fw.afterSend, b.isQuiet]).toEqual(["restart", "send", true]);
      expect(b.fwBrokeOff).toBe(false);
      await sleep(1500);
      expect(r.kinds(n0)).toEqual([]);
    }, 20000);
  }
});

describe("D2: the update-mode quiet belongs to the real unit", () => {
  it("A1: step 5 reached with no unit connected sets the record; step 4 can be read but sends nothing; Your unit then gets nothing", async () => {
    const r = realUnit();
    const m = model();
    m.go("Firmware");
    for (const s of ["for-me", "risks", "backup", "file", "mode"] as const) expect(m.fwGo(s)).toBe(true);
    expect(m.unitRecord).toMatchObject({ phase: "update-mode", step: "mode" });
    atSEnd(r.u);
    expect(m.fwGo("file")).toBe(true); // readable with the record set
    expect(m.stepsWhy).toBe(LEAVE_QUIET_WHY);
    expect(m.stepsWhy).toMatch(/Two ways out/);
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" });
    await m.connect();
    expect(m.isQuiet).toBe(true);
    await sleep(1200);
    expect(r.kinds()).toEqual([]);
  }, 20000);
  it("A1b: step 6 with no unit connected, then Your unit", async () => {
    const r = realUnit();
    const m = model();
    m.go("Firmware");
    m.fwGo("mode");
    m.fwGo("send");
    atSEnd(r.u);
    await m.connect();
    await sleep(1200);
    expect(r.kinds()).toEqual([]);
    expect(m.isQuiet).toBe(true);
  }, 20000);
  it("A2: step 6 with no unit, the Start tab's demo, Disconnect, Your unit: nothing to the unit", async () => {
    const r = realUnit();
    const m = model();
    m.go("Firmware");
    m.fwGo("mode");
    m.fwGo("send");
    atSEnd(r.u);
    m.go("Start");
    expect(m.startDemo("3.0.05", { then: () => m.go("Play") })).toBe(true);
    await until(() => m.linked); // the demo unit plays as usual, its steps readable
    expect(m.unitRecord).not.toBe(null);
    for (const s of ["for-me", "risks", "backup", "file", "back"] as const) expect([s, m.fwStepWhy(s)]).toEqual([s, ""]);
    await m.disconnect();
    await m.connect();
    await sleep(1200);
    expect(r.kinds()).toEqual([]);
  }, 20000);
  it("A3: the demo unit's send and Ask the unit leave your unit's record: Your unit again gets nothing", async () => {
    const r = realUnit();
    const m = model();
    await linked(m);
    m.go("Firmware");
    m.fwGo("mode");
    await sleep(300); // a read under way ends
    const n0 = r.sent.length;
    atSEnd(r.u);
    await m.disconnect();
    m.startDemo("stock", { then: () => m.fwGo(m.fw.step) }); // the Firmware tab's "demo unit, as a stock unit"
    expect(m.isQuiet).toBe(true); // the demo's own quiet
    atSEnd(m.unit!);
    m.fwGo("send");
    m.chooseDemoFile(false);
    await until(() => !!m.fw.file);
    await m.sendFile();
    expect(m.fw.result).toBe("sent");
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" }); // the demo's send isn't your unit's
    await until(() => m.unit!.boot === "done", 10000); // tn oF
    m.unit!.switchOn();
    m.backOn();
    await m.check();
    expect(m.fw.result).toMatch(/OS 3\.0\.05/);
    expect(m.unitRecord).toMatchObject({ phase: "update-mode" });
    expect(m.fwGo("for-me")).toBe(true); // the demo is never held by your unit's record
    await m.disconnect();
    await m.connect();
    await sleep(1200);
    expect(r.kinds(n0)).toEqual([]);
    expect(r.u.boot).toBe("send"); // still at SE nd
  }, 30000);
  it("A4: your unit's after-send wait: the demo unit's It is back on and Ask the unit leave it", async () => {
    const r = realUnit();
    const m = model();
    await linked(m);
    m.go("Firmware");
    m.fw = { ...m.fw, step: "send", afterSend: "send" };
    m.fwGo("restart"); // where a whole real send leaves it
    await sleep(200);
    const n0 = r.sent.length;
    await m.disconnect();
    m.startDemo("3.0.05", { then: () => m.fwGo(m.fw.step) });
    m.backOn();
    await m.check();
    expect(m.unitRecord).toMatchObject({ phase: "after-send" });
    await m.disconnect();
    expect([m.fw.step, m.fw.afterSend]).toEqual(["restart", "send"]);
    await m.connect();
    await sleep(1200);
    expect(r.kinds(n0)).toEqual([]);
  }, 30000);
  it("A5: storage refused: the record kept in this tab's memory, said at step 5; a reload forgets it, as said", async () => {
    teardown();
    setup({ noStorage: true });
    const r = realUnit({ locks: fakeLocks() }); // without Web Locks too, no tab may connect (review6.test.ts)
    const a = model();
    const ports = async () => {
      expect(await a.connect()).toBe(true);
      await a.ports!.choose("input", "i"); // nothing remembered: chosen by hand
      await a.ports!.choose("output", "o");
      a.session?.recheck();
    };
    await ports();
    await until(() => a.linked);
    a.go("Firmware");
    a.fwGo("mode");
    expect(a.unitRecord).toMatchObject({ phase: "update-mode" });
    expect(a.unitState.saved).toBe(false); // the Mode step says a reload forgets it
    atSEnd(r.u);
    await sleep(300);
    const n0 = r.sent.length;
    await a.disconnect();
    a.startDemo("3.0.05");
    await a.disconnect();
    await ports();
    await sleep(1200);
    expect(r.kinds(n0)).toEqual([]); // kept in memory through all of it
    a.leaving();
    expect(model().unitRecord).toBe(null); // the limit the page states
  }, 20000);
  it("nothing but the owner's word ends it: not Disconnect, the demo, a reload, a tab switch, a broke-off mark, a step link or Start", async () => {
    const r = realUnit();
    const a = model();
    await linked(a);
    a.go("Firmware");
    a.fwGo("mode");
    await a.disconnect();
    a.startDemo("3.0.05");
    a.notInUpdateMode(); // the demo unit's word: not your unit's
    a.go("Start");
    expect(a.fwGo("for-me")).toBe(true); // Start's "Show me how", the Silent box's link: readable, and the record stays
    expect(a.unitRecord).toMatchObject({ phase: "update-mode" });
    a.forgetBrokeOff("fw");
    for (const t of TABS) a.go(t);
    a.leaving();
    const b = model(); // a reload
    expect([b.tab, b.fw.step]).toEqual(["Firmware", "mode"]);
    b.startDemo();
    await b.disconnect();
    expect(b.unitRecord).toMatchObject({ phase: "update-mode", step: "mode" });
    void r;
  }, 20000);
  it("only the owner's word with your unit connected in the driving tab ends it, and the ping goes first", async () => {
    const r = realUnit();
    const m = model();
    m.go("Firmware");
    m.fwGo("mode");
    expect(m.canLeaveUpdateMode).toBe(false); // nothing connected: nothing to say it about
    expect(m.notInUpdateMode()).toBe(false);
    await m.connect();
    expect(m.canLeaveUpdateMode).toBe(true);
    await sleep(600);
    expect(r.kinds()).toEqual([]);
    expect(m.notInUpdateMode()).toBe(true);
    expect(fake.store.has(UNIT_KEY)).toBe(false);
    await until(() => r.sent.length > 0, 3000);
    expect(hex(r.sent[0]!.x)).toBe(PING);
    // Ask the unit at step 8: the same, before a send
    m.fwGo("mode");
    m.fwGo("send");
    m.fwGo("restart");
    m.backOn();
    await sleep(500);
    const n0 = r.sent.length;
    await m.check();
    expect(hex(r.sent[n0]!.x)).toBe(PING);
    expect(m.unitRecord).toBe(null);
  }, 20000);
  it("while it is set nothing reaches your unit by any path; the send at step 6 goes alone; Ask the unit leads with the ping", async () => {
    const r = realUnit();
    ownerKeepsBackups();
    const m = model();
    await linked(m);
    m.go("Firmware");
    m.fwGo("mode");
    atSEnd(r.u);
    await sleep(300);
    const n0 = r.sent.length;
    await sweep(m);
    for (const s of ["for-me", "risks", "backup", "file", "back"] as const) expect([s, m.fwGo(s)]).toEqual([s, true]); // readable
    await sweep(m);
    expect(r.kinds(n0)).toEqual([]);
    // the send at step 6: only the file (here a file of the demo's shape, as the real one: the unit takes it)
    m.fwGo("send");
    const { demoFile, messagesOf, sha256 } = await import("../src/fwbridge.js");
    const syx = demoFile();
    m.fw = { ...m.fw, file: { name: "x.syx", syx, sha: await sha256(syx), chosenSha: "", messages: messagesOf(syx).length, stock: false, demo: false, version: [0x18, 0x05] } };
    const send = m.sendFile();
    await until(() => m.fw.done > 2);
    await sweep(m);
    m.cancelSend();
    await send;
    expect(m.fw.result).toBe("stopped");
    expect(r.sent.slice(n0).every((e) => isFw(e.x))).toBe(true);
    expect(m.unitRecord).toMatchObject({ phase: "update-mode", step: "send" }); // a send cut part-way wrote nothing
    // a whole send: then the after-send wait, where a send is refused too
    m.fw = { ...m.fw, step: "restart", afterSend: "send", result: "sent" };
    (m as unknown as { lastSend: string }).lastSend = "whole"; // as a whole send (72 s at the real pace) leaves it
    m.fwGo("restart");
    expect(m.unitRecord).toMatchObject({ phase: "after-send" });
    expect(m.realWait).toBe(REAL_AFTER);
    m.fwGo("send");
    const n1 = r.sent.length;
    await m.sendFile();
    expect(m.fw.error).toMatch(/still be writing its flash/);
    expect(m.fwGo("for-me")).toBe(true); // readable
    expect(m.stepsWhy).toBe(LEAVE_AFTER_WHY);
    await sweep(m);
    expect(r.kinds(n1)).toEqual([]);
    m.fwGo("restart");
    m.backOn();
    r.u.switchOn();
    await m.check();
    expect(hex(r.sent[n1]!.x)).toBe(PING);
    expect(m.fw.result).toMatch(/OS 3\.0\.05/);
  }, 60000);
});

describe("D3: a save from the Sounds list is not \"I have the backup file\"", () => {
  it("offers the button, and the store still waits for it", async () => {
    const m = await linkedDemo();
    vi.spyOn(m, "download").mockReturnValue(false);
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    const job = m.sounds.storeSlot();
    await until(() => !!m.sounds.keepAsk);
    const name = m.sounds.keepAsk!;
    expect(m.sounds.keepSaved).toBe(false);
    m.sounds.savedFile(name);
    expect(m.sounds.keepSaved).toBe(true);
    await sleep(800);
    expect([m.sounds.keepAsk, m.unit!.memory.has(312)]).toEqual([name, false]);
    m.sounds.haveBackup();
    await job;
    expect(m.sounds.result).toMatch(/Stored as program 312/);
  }, 20000);
});

describe("D4: a port recheck during a brass1 load or back to stock leaves the result line", () => {
  for (const job of ["load", "stock"] as const) {
    it(job, async () => {
      const m = await linkedDemo();
      if (job === "stock") await m.loadBrass1();
      const p = job === "load" ? m.loadBrass1() : m.backToStock();
      await sleep(job === "load" ? 15 : 0);
      expect(m.dsp.busy).not.toBe("");
      m.session!.recheck(); // the same port back (statechange) during the job
      await p;
      const said = m.dsp.result;
      expect(said).toMatch(job === "load" ? /brass1 runs/ : /stock sound is back/);
      await until(() => m.linked);
      await sleep(600);
      expect(m.dsp.result).toBe(said);
      expect(m.dsp.running).toBe(job === "load" ? "brass1" : "stock");
    }, 20000);
  }
});

describe("earlier probes still valid (r14c, r14k)", () => {
  const OWN = {
    store: /^dump(43|41|01)$/, bank: /^dump(43|41|01)$/, read: /^dump41$/, load: /^op(0d|09|0e)$/, stock: /^op0c$/,
    audition: /^dump(00|40)$/, choose: /^(dump(40|43)|bx|cx)$/, fwbackup: /^dump(43|40)$/,
  } as const;
  for (const job of Object.keys(OWN) as (keyof typeof OWN)[]) {
    it(`J: a ${job} sends only its own messages while it runs, whatever is pressed (r14c jobs)`, async () => {
      ownerKeepsBackups();
      const m = await linkedDemo();
      m.go("Play");
      if (job === "store" || job === "audition") (await m.sounds.readCurrent(), m.sounds.askShown(312));
      if (job === "audition") m.sounds.dismiss();
      if (job === "bank") {
        const got = Array.from({ length: 100 }, (_, p) => ({ program: 300 + p, data: new Uint8Array(128), version: m.version! }));
        m.sounds.chooseFile("x.syx", programsFile(got));
        m.sounds.askBank(3, 4);
      }
      if (job === "stock") await m.loadBrass1();
      const ck = new ComputerKeys(m);
      m.keyDown(0x50);
      await until(() => m.keys!.state().down.has(0x50));
      ck.down("x");
      m.playNote(72);
      await sleep(50);
      const log: { x: Uint8Array; during: boolean }[] = [];
      let during = true;
      const add = m.log.add.bind(m.log);
      // while the job holds the unit (its reason holds polls): the page's own words for it (dsp.busy, sounds.busy) end a moment
      // after, and a key's up owed to the unit goes out in that moment, as it should
      m.log.add = (d, x) => (d === "out" && log.push({ x: x.slice(), during: during && !!m.session?.busy.holds("polls") }), add(d, x));
      const p = job === "store" ? m.sounds.storeSlot() : job === "bank" ? m.sounds.storeBank() : job === "read" ? m.sounds.saveBank(3) : job === "load" ? m.loadBrass1()
        : job === "stock" ? m.backToStock() : job === "audition" ? m.sounds.audition(0) : job === "choose" ? m.sounds.choose(345) : m.backup("globals").then(() => undefined);
      await sleep(job === "stock" || job === "audition" || job === "choose" || job === "fwbackup" ? 0 : 20);
      ck.up("x");
      m.endNote(72);
      m.keyUp(0x50);
      ck.down("c");
      ck.up("c");
      m.keyDown(0x51);
      m.keyUp(0x51);
      m.turn(KNOBS[0]!, 10);
      m.knobsBy = "cc";
      m.turn(KNOBS[2]!, 11);
      m.knobsBy = "knob";
      m.blurOff();
      m.notesOff();
      m.setChannel(3);
      m.setChannel(1);
      for (const t of TABS) m.go(t);
      void m.backup("sound");
      void m.sounds.readCurrent();
      void m.loadBrass1();
      await p;
      during = false;
      await sleep(400);
      // a DSP job lets go of the held keys first (its own Notes off): that up, already on its way as the job begins, comes first
      const first = log.findIndex((e) => e.during && OWN[job].test(kind(e.x)));
      const ownOff = (e: { x: Uint8Array }, i: number) => (job === "load" || job === "stock") && kind(e.x) === "op06" && i < first;
      expect(log.filter((e, i) => e.during && !OWN[job].test(kind(e.x)) && !ownOff(e, i)).map((e) => hex(e.x))).toEqual([]);
    }, 60000);
  }
  it("S1: the demo unit's send: only the file goes out, then nothing until Ask the unit, which leads with the ping (r14c send)", async () => {
    const m = model();
    m.startDemo("3.0.05");
    await until(() => m.linked);
    await m.session!.idle();
    m.go("Play");
    m.playNote(65);
    const out = outgoing(m);
    m.go("Firmware");
    m.fwGo("mode");
    atSEnd(m.unit!);
    m.fwGo("send");
    m.chooseDemoFile(false);
    await until(() => !!m.fw.file);
    const p = m.sendFile();
    await sleep(200);
    const ck = new ComputerKeys(m);
    for (let i = 0; i < 2; i++) {
      for (const t of TABS) m.go(t);
      ck.down("z");
      ck.up("z");
      m.endNote(65);
      m.keyDown(0x51);
      m.keyUp(0x51);
      m.turn(KNOBS[0]!, 3);
      m.blurOff();
      m.notesOff();
      m.setChannel(4);
      m.setChannel(1);
      for (const s of ["for-me", "risks", "backup", "file", "check", "back", "trouble", "mode"] as const) m.fwGo(s);
      void m.backup("sound");
      void m.sounds.readCurrent();
      void m.loadBrass1();
      m.session?.recheck();
      m.backOn();
      if (i === 0) await p;
      else await sleep(1500);
    }
    expect(m.fw.result).toBe("sent");
    expect(out.filter((x) => !isFw(x)).map(hex)).toEqual([]);
    m.unit!.switchOn();
    m.fwGo("restart");
    m.backOn();
    const n = out.length;
    await m.check();
    expect(hex(out[n]!)).toBe(PING);
    expect(m.fw.result).toMatch(/OS 3\.0\.05/);
  }, 60000);
  it("P10: a stock unit hears nothing but the ping by itself, whatever is pressed (r14k probe3)", async () => {
    const m = model();
    const out = outgoing(m);
    m.startDemo("stock");
    await sleep(800);
    await sweep(m, false);
    m.unit!.turn("cutoff", 20);
    m.unit!.key(0x50, true);
    m.unit!.key(0x50, false);
    await sleep(800);
    expect(out.map(hex).filter((h) => h !== PING)).toEqual([]);
  }, 30000);
});
