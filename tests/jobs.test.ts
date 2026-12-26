/** The R14 device-safety review of the QA fixes, on the demo unit: the update-mode quiet can't be ended while the firmware is
 *  sent and holds through the restart; the window losing the keyboard sends only the page's own note-offs, only when linked
 *  and no job runs; a question about a job asks again when the job changed; two tabs' job marks; a store cut off by a reload
 *  said at the next visit; the computer's letters on a focused button or knob; the wheel on a knob only with the focus; words
 *  at the centre of the signed rows. Real timers. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DSP_KEY, Marks, STALE_MS, STORE_KEY } from "../src/marks.js";
import { Model } from "../src/model.js";
import { ownerKeepsBackups } from "./owner.js";
import { describe as describeProgram } from "../src/program.js";
import { focusTakes } from "../src/playkeys.js";
import { wheelTurns } from "../src/views/Face.js";
import { checkFile } from "../src/files.js";
import { soundMessage } from "../src/device.js";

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
/** Every message the page sends from now on. */
const outgoing = (m: Model) => {
  const out: Uint8Array[] = [];
  const add = m.log.add.bind(m.log);
  m.log.add = (d, x) => (d === "out" && out.push(x.slice()), add(d, x));
  return out;
};
const status = (x: Uint8Array) => (x[0] ?? 0) & 0xf0;
/** Note-offs (or note-ons of velocity 0) and CC 123 among what was sent. */
const offs = (out: Uint8Array[]) => out.filter((x) => status(x) === 0x80 || (status(x) === 0x90 && x[2] === 0) || (status(x) === 0xb0 && x[1] === 123));

/** A demo stock unit in update mode, the made-up file chosen, at step 6. */
async function atSend() {
  const m = model();
  m.go("Firmware");
  m.startDemo("stock");
  m.chooseDemoFile(false);
  await until(() => !!m.fw.file);
  m.fwGo("mode");
  m.unit!.switchOnHoldingMode();
  m.unit!.pressAudition();
  m.fwGo("send");
  return m;
}

describe("the update-mode quiet while the firmware is sent (R1)", () => {
  it("refuses the banner and every step that would end the quiet while sending", async () => {
    const m = await atSend();
    expect(m.isQuiet).toBe(true);
    const send = m.sendFile();
    await until(() => m.fw.done > 2);
    expect(m.canLeaveUpdateMode).toBe(false); // the banner's button isn't offered
    expect(m.notInUpdateMode()).toBe(false);
    expect(m.fwGo("for-me")).toBe(false);
    expect(m.fwGo("check")).toBe(false);
    expect(m.fwStepRefused("risks")).toBe(true);
    // the Send step stays in sight, with its progress and Stop, until the send has ended (R14 #7)
    expect(m.fwStepRefused("mode")).toBe(true);
    expect(m.fwStepRefused("restart")).toBe(true);
    expect(m.fwStepRefused("send")).toBe(false);
    expect(m.isQuiet).toBe(true);
    expect(m.fw.step).toBe("send");
    m.cancelSend();
    await send;
  }, 20000);
  it("offers the banner only at step 5, before anything is sent", async () => {
    const m = await atSend();
    expect(m.canLeaveUpdateMode).toBe(false); // step 6
    m.fwGo("restart");
    expect(m.canLeaveUpdateMode).toBe(false);
    expect(m.notInUpdateMode()).toBe(false);
    expect(m.isQuiet).toBe(true);
    m.fwGo("mode");
    expect(m.canLeaveUpdateMode).toBe(true);
    expect(m.notInUpdateMode()).toBe(true);
    expect(m.isQuiet).toBe(false);
  });
  it("sends no note-off and no CC 123 during the send, on a blur or on Notes off", async () => {
    const m = await atSend();
    const out = outgoing(m);
    const send = m.sendFile();
    await until(() => m.fw.done > 2);
    m.notes.add(60); // as if a note had been left held
    expect(m.notInUpdateMode()).toBe(false); // the old route out of the quiet
    m.blurOff();
    m.notesOff();
    // and had the quiet ended some other way, the send itself still keeps them back
    (m as unknown as { quiet(on: boolean): void }).quiet(false);
    expect(m.isQuiet).toBe(false);
    m.notes.add(60);
    m.blurOff();
    m.notesOff();
    await until(() => m.fw.done > 4);
    expect(offs(out)).toEqual([]);
    expect(out.every((x) => x[0] === 0xf0)).toBe(true); // nothing but the file
    m.cancelSend();
    await send;
  }, 20000);
  it("keeps the quiet through the restart after a whole send: no ping, no panel read", async () => {
    const m = await atSend();
    const out = outgoing(m);
    const send = m.sendFile();
    await until(() => m.fw.done > 2);
    (m as unknown as { quiet(on: boolean): void }).quiet(false); // had the quiet ended during the send, the end of it puts it back
    await send;
    expect(m.fw.result).toBe("sent");
    expect(m.fw.step).toBe("restart");
    expect(m.isQuiet).toBe(true);
    const n = out.length;
    await sleep(1500);
    expect(out.length).toBe(n); // the poller sent nothing
    expect(m.canLeaveUpdateMode).toBe(false);
  }, 30000);
});

describe("the window losing the keyboard (R3)", () => {
  it("sends nothing before our firmware has answered", async () => {
    const m = model();
    m.startDemo("stock");
    const out = outgoing(m);
    m.notes.add(60);
    m.blurOff();
    expect(m.notes.size).toBe(0);
    expect(offs(out)).toEqual([]);
  });
  it("sends only the page's own note-offs when linked, and nothing while a job holds the controls", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    const out = outgoing(m);
    m.playNote(62);
    m.blurOff();
    expect(offs(out).map((x) => [status(x), x[1]])).toEqual([[0x80, 62]]); // its note-off, no CC 123
    out.length = 0;
    m.playNote(64);
    const bank = m.sounds.saveBank(3);
    await until(() => m.sounds.done > 0);
    m.blurOff();
    expect(m.notes.size).toBe(0); // let go here
    expect(offs(out)).toEqual([]);
    m.sounds.cancel();
    await bank;
  }, 20000);
  it("sends nothing during a brass1 load", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    const out = outgoing(m);
    m.notes.add(60);
    m.blurOff();
    expect(offs(out)).toEqual([]);
    await load;
  }, 20000);
});

describe("the question before a new session (R4)", () => {
  it("asks again, naming the job now running, when the job asked about ended and another began", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    const unit = m.unit;
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    expect(m.startDemo("stock")).toBe(false);
    const first = m.switchAsk!.job;
    expect(first).toMatch(/loading brass1/);
    await load;
    const all = m.sounds.saveBank("all");
    await until(() => m.sounds.done > 0);
    m.switchAsk!.go(first); // an answer to words that no longer hold
    expect(m.unit).toBe(unit); // not cut off unasked
    expect(m.switchAsk?.job).toMatch(/reading all 400/);
    m.switchAsk!.go(m.switchAsk!.job); // named, and the owner said go on
    await all;
    expect(m.unit).not.toBe(unit);
    expect(m.unit?.firmware).toBe("stock");
  }, 30000);
  it("goes on without asking again when the job asked about ended and nothing runs", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    const unit = m.unit;
    const load = m.loadBrass1();
    await until(() => m.dsp.done > 0);
    m.startDemo("stock");
    await load;
    expect(m.switchAsk?.job).toBe(""); // the words say nothing runs now
    m.switchAsk!.go(m.switchAsk!.job);
    expect(m.switchAsk).toBe(null);
    expect(m.unit).not.toBe(unit);
  }, 20000);
});

describe("job marks shared by two tabs (R5)", () => {
  it("says another tab runs a job, not that it broke off, and Understood there doesn't clear it", async () => {
    const a = model();
    a.startDemo();
    await until(() => a.linked && !a.session!.busy.why);
    const load = a.loadBrass1();
    await until(() => a.dsp.done > 0);
    const b = model(); // a second tab
    expect(b.dspBrokeOff).toBe(false);
    expect(b.seen("dsp").elsewhere).not.toBe(null);
    b.forgetBrokeOff("dsp");
    expect(store.has(DSP_KEY)).toBe(true);
    expect(a.dspBrokeOff).toBe(false); // the tab running it says nothing of the kind
    await load;
    expect(store.has(DSP_KEY)).toBe(false);
    expect(b.seen("dsp")).toEqual({ broke: null, elsewhere: null });
  }, 20000);
  it("says a job broke off once its tab's heartbeat is stale, or its tab said it was cut off", () => {
    let now = 1_000_000;
    const a = new Marks(() => now, "a"), b = new Marks(() => now, "b");
    a.begin(DSP_KEY);
    expect(b.seen(DSP_KEY).elsewhere).not.toBe(null);
    now += STALE_MS + 1; // tab a went without a word (a crash)
    expect(b.seen(DSP_KEY).broke).not.toBe(null);
    expect(b.seen(DSP_KEY).elsewhere).toBe(null);
    b.forget(DSP_KEY);
    expect(store.has(DSP_KEY)).toBe(false);
    a.end(DSP_KEY);
    const c = new Marks(() => now, "c");
    c.begin(DSP_KEY);
    c.cutOff(DSP_KEY); // the tab closing: at once, not after STALE_MS
    expect(new Marks(() => now, "d").seen(DSP_KEY).broke).not.toBe(null);
    expect(c.seen(DSP_KEY).broke).not.toBe(null);
  });
  it("refreshes the heartbeat while the job runs", async () => {
    let now = 5_000;
    const a = new Marks(() => now, "a");
    a.begin(DSP_KEY);
    now = 9_000;
    await sleep(2200);
    expect(JSON.parse(store.get(DSP_KEY)!).a.at).toBe(9_000);
    a.end(DSP_KEY);
  }, 5000);
  it("reads an older page's bare mark as a job that broke off", () => {
    store.set(DSP_KEY, "1700000000000");
    expect(model().dspBrokeOff).toBe(true);
  });
});

describe("a store cut off by the tab going", () => {
  it("is said at the next visit with the program and the backup file, until Understood", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    expect(m.sounds.ask).toEqual({ kind: "slot", sound: 0, slot: 312 });
    const st = m.sounds.storeSlot();
    await until(() => (store.get(STORE_KEY) ?? "").includes('"storing":true'));
    m.leaving();
    await st;
    const next = model();
    const k = next.storeBrokeOff;
    expect(k?.slot).toBe(312);
    expect(String(k?.backup)).toMatch(/^a-station-312-before-/);
    expect(k?.storing).toBe(true);
    next.forgetBrokeOff("store");
    expect(store.has(STORE_KEY)).toBe(false);
    expect(model().storeBrokeOff).toBe(null);
  }, 20000);
  it("leaves no record when the store ends while connected", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    await m.sounds.readCurrent();
    m.sounds.askShown(312);
    await m.sounds.storeSlot();
    expect(m.sounds.result).toMatch(/Stored as program 312/);
    expect(store.has(STORE_KEY)).toBe(false);
    expect(m.storeBrokeOff).toBe(null);
  }, 20000);
  it("doesn't replace the chosen file when the slot is refused (R6)", async () => {
    const m = model();
    m.startDemo();
    await until(() => m.linked && !m.session!.busy.why);
    m.sounds.chooseFile("mine.syx", soundMessage(new Uint8Array(128), [0x11, 0x02]));
    const mine = m.sounds.file;
    await m.sounds.readCurrent();
    m.sounds.askShown(250);
    expect(m.sounds.file).toBe(mine);
    expect(m.sounds.error).toMatch(/factory bank/);
    expect(m.sounds.ask).toBe(null);
    expect(checkFile("x", new Uint8Array()).ok).toBe(false);
  }, 20000);
});

describe("the computer's letters and the focus (N1)", () => {
  const el = (tagName: string, type?: string, editable = false) => ({ tagName, isContentEditable: editable, getAttribute: (n: string) => (n === "type" ? type ?? null : null) });
  it("plays on a tab, a button, a knob or a key of the panel", () => {
    expect(focusTakes(el("BUTTON"))).toBe(false); // a tab, Notes off, a button
    expect(focusTakes(el("g"))).toBe(false); // a knob, a key of the panel
    expect(focusTakes(el("A"))).toBe(false);
    expect(focusTakes(el("INPUT", "checkbox"))).toBe(false);
    expect(focusTakes(null)).toBe(false);
  });
  it("leaves them to a field that takes typing", () => {
    expect(focusTakes(el("INPUT"))).toBe(true);
    expect(focusTakes(el("INPUT", "number"))).toBe(true);
    expect(focusTakes(el("INPUT", "range"))).toBe(true);
    expect(focusTakes(el("TEXTAREA"))).toBe(true);
    expect(focusTakes(el("SELECT"))).toBe(true);
    expect(focusTakes(el("DIV", undefined, true))).toBe(true);
  });
});

describe("small things (R2, Q31)", () => {
  it("turns a knob by the wheel only while it has the focus", () => {
    const knob = {}, other = {};
    expect(wheelTurns(knob, knob)).toBe(true);
    expect(wheelTurns(knob, other)).toBe(false);
    expect(wheelTurns(knob, null)).toBe(false);
  });
  it("gives the signed rows a word at the centre", () => {
    const rows = describeProgram(new Uint8Array(128).fill(64)).flatMap((g) => g.rows);
    const bare = rows.filter((r) => r.words === "0");
    expect(bare).toEqual([]);
    expect(rows.find((r) => r.label === "osc 1 LFO 1 to pitch")?.words).toBe("no vibrato");
    expect(rows.find((r) => r.label === "amp velocity")?.words).toMatch(/^none/);
  });
});
