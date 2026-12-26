/** The Sounds tab: the bytes of the stock dumps and requests, the file checks, the store's refusals, the read-back, and the
 *  flow on the demo unit (stock 2.1.02 and 3.0.05). Real timers: the demo unit answers about every 5 ms. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreRefused, afterTaking, programChange, programFileMessage, programRequest, readDump, soundMessage, storeMessage } from "../src/device.js";
import { checkFile, programsFile } from "../src/files.js";
import { describe as describeProgram, FIELDS } from "../src/program.js";
import { Model } from "../src/model.js";
import { ownerKeepsBackups } from "./owner.js";
import { DemoUnit, VERSION, madeUp } from "../src/unit.js";
import { describer } from "../src/meaning.js";

const hex = (m: Uint8Array) => Array.from(m, (x) => x.toString(16).padStart(2, "0")).join(" ");
const V = [0x11, 0x02] as const;
const until = async (ok: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};
// the browser starts every download, unless a test says not (tests run with no document)
let keeper: ReturnType<typeof ownerKeepsBackups>;
beforeEach(() => {
  vi.spyOn(Model.prototype, "download").mockReturnValue(true);
  keeper = ownerKeepsBackups();
});
afterEach(() => vi.restoreAllMocks());

const sound = (x = 1) => Uint8Array.from({ length: 128 }, (_, i) => (i * x) & 0x7f);

describe("the stock dumps' bytes", () => {
  it("asks for a program with control 1, bank and program", () => {
    expect(hex(programRequest(345, V))).toBe("f0 00 20 29 01 40 7f 41 01 11 02 03 2d f7");
    expect(() => programRequest(99, V)).toThrow();
    expect(() => programRequest(500, V)).toThrow();
  });
  it("chooses a program by CC 32 = the bank, then the program change, on the Rx channel", () => {
    expect(programChange(13, 345).map(hex)).toEqual(["bc 20 03", "cc 2d"]);
  });
  it("sends the current sound as type 00 and stores as type 01 with control 1, only into 300-499", () => {
    const d = sound();
    const s = soundMessage(d, V);
    expect(s.length).toBe(142);
    expect(hex(s.subarray(0, 13))).toBe("f0 00 20 29 01 40 7f 00 00 11 02 00 00");
    const st = storeMessage(345, d, V);
    expect(hex(st.subarray(0, 13))).toBe("f0 00 20 29 01 40 7f 01 01 11 02 03 2d");
    expect(st.length).toBe(142);
    for (const n of [100, 199, 250, 299]) expect(() => storeMessage(n, d, V)).toThrow(StoreRefused);
    expect(() => storeMessage(500, d, V)).toThrow(StoreRefused);
    expect(programFileMessage(345, d, V)[8]).toBe(0); // files carry control 0
    expect(() => storeMessage(345, new Uint8Array(127), V)).toThrow();
    expect(() => storeMessage(345, Uint8Array.from({ length: 128 }, () => 0x80), V)).toThrow();
  });
  it("takes a dump apart, and says what is wrong with a damaged one", () => {
    const d = readDump(storeMessage(345, sound(), V));
    expect(d).toMatchObject({ type: 1, control: 1, program: 345, version: [0x11, 0x02] });
    expect(readDump(soundMessage(sound(), V).slice(0, 120))).toMatch(/doesn't end/);
    const cut = Uint8Array.from([...soundMessage(sound(), V).subarray(0, 100), 0xf7]);
    expect(readDump(cut)).toMatch(/101 bytes, not 142/);
    expect(readDump(Uint8Array.from([0xf0, 0x43, 0x10, 0xf7]))).toBeNull();
  });
  it("knows that the unit clears filter overdrive for OS 1.0.07 and older", () => {
    const d = sound(3);
    expect(afterTaking(d, [0x08, 0x06])[43]).toBe(0);
    expect(afterTaking(d, [0x11, 0x02])[43]).toBe(d[43]);
  });
});

describe("the program map", () => {
  it("covers all 128 bytes, and names unknown ones as unknown", () => {
    const bytes = new Set(FIELDS.map((f) => f.byte));
    expect(bytes.size).toBe(128);
    const g = describeProgram(madeUp(345));
    expect(g.map((x) => x.group)).toEqual(expect.arrayContaining(["Oscillators", "Filter", "Envelopes", "LFOs", "Effects", "Arpeggiator"]));
    const unknown = g.find((x) => x.group === "Unknown")?.rows ?? [];
    expect(unknown.map((r) => r.byte)).toEqual(expect.arrayContaining([71, 124, 126]));
    const filter = g.find((x) => x.group === "Filter")?.rows.find((r) => r.label === "frequency");
    expect(filter?.words).toMatch(/≈ .*Hz/);
    const b = new Uint8Array(128);
    b[123] = 0b0000101; // bits 0 and 2 of byte 123 have no name
    expect(describeProgram(b).find((x) => x.group === "Unknown")?.rows.some((r) => r.byte === 123 && /unknown/.test(r.words))).toBe(true);
  });
});

describe("file checks", () => {
  const bank3 = programsFile(Array.from({ length: 100 }, (_, p) => ({ program: 300 + p, data: madeUp(300 + p), version: V })));
  it("takes a current sound, one program, a bank, all banks, and the unit's own pair dumps", () => {
    expect(checkFile("a.syx", soundMessage(sound(), V))).toMatchObject({ ok: true, words: "one sound (a current-sound dump)" });
    expect(checkFile("b.syx", programFileMessage(345, sound(), V))).toMatchObject({ ok: true, words: "one program (345)" });
    expect(checkFile("c.syx", bank3)).toMatchObject({ ok: true, banks: [3], words: "one bank: programs 300 to 399" });
    const pairs = new Uint8Array(50 * 270);
    for (let k = 0; k < 50; k++) pairs.set([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 2, 0, 8, 6, 4, 2 * k, ...madeUp(400 + 2 * k), ...madeUp(401 + 2 * k), 0xf7], k * 270);
    const c = checkFile("pairs.syx", pairs);
    expect(c).toMatchObject({ ok: true, banks: [4] });
    expect(c.ok && c.notes.join()).toMatch(/clears its filter overdrive/);
  });
  it("refuses what doesn't fit, and says why", () => {
    const bad = (b: Uint8Array) => {
      const c = checkFile("x.syx", b);
      return c.ok ? "taken" : c.why;
    };
    expect(bad(new Uint8Array())).toMatch(/empty/);
    expect(bad(Uint8Array.from([1, 2, 3]))).toMatch(/not a SysEx file/);
    expect(bad(soundMessage(sound(), V).slice(0, 100))).toMatch(/cut short/);
    const cut = Uint8Array.from([...soundMessage(sound(), V).subarray(0, 100), 0xf7]);
    expect(bad(cut)).toMatch(/101 bytes, not 142/);
    expect(bad(Uint8Array.from([0xf0, 0x00, 0x20, 0x29, 0x01, 0x41, 0x7f, 0x00, 0xf7]))).toMatch(/another Novation device/);
    const odd = soundMessage(sound(), V);
    odd[9] = 0x22;
    expect(bad(odd)).toMatch(/version 22 02/);
    expect(bad(new Uint8Array([...programFileMessage(345, sound(), V), ...programFileMessage(345, sound(), V)]))).toMatch(/twice/);
    const g = Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 3, 0, 0x11, 2, 0, 0, ...new Uint8Array(256), 0xf7]);
    expect(bad(g)).toMatch(/global settings only/);
  });
});

describe("the log's words", () => {
  it("says what each dump and request is, and makes a bulk job one counting line", () => {
    const d = describer(() => false, () => null);
    expect(d("out", programRequest(345, V)).text).toBe("ask for program 345 (stock dump request)");
    expect(d("out", storeMessage(345, sound(), V)).text).toBe("store as program 345: writes the unit's memory");
    expect(d("out", soundMessage(sound(), V)).text).toMatch(/make this the current sound \(heard at once, not stored\), OS 2\.1\.02/);
    expect(d("in", programFileMessage(345, sound(), V)).text).toBe("program 345 from the unit's memory, 142 bytes");
    const b = describer(() => false, () => "programs read from the unit's memory");
    expect(b("out", programRequest(345, V)).group).toBe("programs read from the unit's memory");
    expect(b("out", programRequest(345, V)).hidden).toBeUndefined();
    expect(d("in", programFileMessage(345, sound(), V)).hidden).toBe(13);
  });
});

describe("the demo unit's memory", () => {
  it("answers 41 and 42, stores 01 with control 1 only, and not with memory protect on", () => {
    const u = new DemoUnit("stock");
    const ask = (m: Uint8Array) => {
      const got: Uint8Array[] = [];
      const off = u.listen((x) => got.push(x));
      u.send(m);
      u.step(2);
      off();
      return got[0] ?? null;
    };
    expect(hex(ask(programRequest(345, V))!.subarray(0, 13))).toBe("f0 00 20 29 01 40 7f 01 01 11 02 03 2d");
    expect(ask(Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 0x42, 1, 0x11, 2, 3, 4, 0xf7]))?.length).toBe(270);
    const d = sound(5);
    ask(programFileMessage(345, d, V)); // control 0: not stored
    expect(Array.from(u.memory.get(345) ?? [])).toEqual([]);
    u.protect = true;
    ask(storeMessage(345, d, V));
    expect(u.memory.has(345)).toBe(false);
    u.protect = false;
    ask(storeMessage(345, d, V));
    expect(Array.from((readDump(ask(programRequest(345, V))!) as { data: Uint8Array }).data)).toEqual(Array.from(d));
    u.shortReply = true;
    expect(ask(programRequest(345, V))?.length).toBe(122);
  });
  it("chooses the bank by CC 32 and the program by program change", () => {
    const u = new DemoUnit();
    for (const m of programChange(1, 412)) u.send(m);
    expect(u.program).toBe(412);
  });
});

let m: Model;
afterEach(() => m?.stop());

describe("the Sounds flow on the demo unit", () => {
  it("reads the current sound on a stock unit, chooses and reads programs, and saves a bank", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds;
    await until(() => s.why === "");
    await s.readCurrent();
    expect(s.error).toBe("");
    expect(s.shown?.what).toBe("the current sound");
    await s.choose(345);
    expect(s.error).toBe("");
    expect(m.unit?.program).toBe(345);
    expect(s.globals).not.toBeNull(); // read first, for the Rx channel
    await s.readProgram(410);
    expect(s.shown?.program).toBe(410);
    expect(Array.from(s.shown!.data)).toEqual(Array.from(madeUp(410)));
    await s.saveBank(3);
    expect(s.error).toBe("");
    expect(s.made[0]?.name).toBe("a-station-bank-3.syx");
    expect(s.made[0]?.data.length).toBe(14200);
    const c = checkFile("x", s.made[0]!.data);
    expect(c.ok && c.banks).toEqual([3]);
    // the log: the bulk as one counting line
    const lines = m.log.entries.filter((e) => e.group === "programs read from the unit's memory");
    expect(lines.length).toBe(1);
    expect(lines[0]?.count).toBe(200);
  }, 20000);
  it("stops a bank read when asked, and says nothing changed", async () => {
    m = new Model();
    m.startDemo();
    const s = m.sounds;
    await until(() => m.linked && s.why === "");
    const job = s.saveBank("all");
    await until(() => s.done > 3);
    s.cancel();
    await job;
    expect(s.error).toMatch(/Stopped after \d+ of 400 programs. Nothing on the unit changed/);
    expect(s.made.length).toBe(0);
  }, 20000);
  it("auditions a file, refuses a factory slot and protect on, backs up, stores and reads back", async () => {
    m = new Model();
    m.startDemo();
    const s = m.sounds, u = m.unit!;
    await until(() => m.linked && s.why === "");
    const d = sound(7);
    s.chooseFile("mine.syx", soundMessage(d, V));
    expect(s.file?.ok).toBe(true);
    await s.audition(0);
    expect(s.error).toBe("");
    expect(s.result).toMatch(/plays it now \(read back: the same\)/);
    expect(s.shown?.file).toEqual({ name: "mine.syx", version: V }); // shown as from the file, made by the file's OS
    expect(Array.from(u.programBytes())).toEqual(Array.from(d));
    s.askSlot(0, 250);
    expect(s.ask).toBeNull();
    expect(s.error).toMatch(/factory bank/);
    u.protect = true;
    s.askSlot(0, 345);
    await s.storeSlot();
    expect(s.error).toMatch(/Memory protect is on/);
    expect(u.memory.has(345)).toBe(false);
    u.protect = false;
    const before = madeUp(345);
    s.askSlot(0, 345);
    expect(s.ask).toMatchObject({ kind: "slot", slot: 345 });
    await s.storeSlot();
    expect(s.error).toBe("");
    expect(s.result).toMatch(/Stored as program 345, and read back the same/);
    expect(Array.from(u.memory.get(345)!)).toEqual(Array.from(d));
    const bk = s.made.find((f) => /^a-station-345-before-\d{8}-\d{6}(-\d+)?\.syx$/.test(f.name));
    const c = bk && checkFile("b", bk.data);
    expect(c && c.ok && Array.from(c.sounds[0]!.data)).toEqual(Array.from(before));
  }, 20000);
  it("says a store did not take when the read-back differs, and a cut-short reply in words", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds, u = m.unit!;
    await until(() => s.why === "");
    s.chooseFile("mine.syx", programFileMessage(345, sound(9), V));
    s.askSlot(0, 345);
    // protect read as off, then turned on before the store lands: the unit takes the message and stores nothing
    const send = u.send.bind(u);
    u.send = (x: Uint8Array) => (x[7] === 1 && x[8] === 1 && (u.protect = true), send(x));
    await s.storeSlot();
    expect(s.error).toMatch(/read back different from the file .* did not store it as sent/);
    u.shortReply = true;
    await s.readCurrent();
    expect(s.error).toMatch(/cut short or damaged/);
  }, 20000);
  it("stores a whole bank into bank 4 after backing it up, never into banks 1 and 2", async () => {
    m = new Model();
    m.startDemo();
    const s = m.sounds, u = m.unit!;
    await until(() => m.linked && s.why === "");
    const file = programsFile(Array.from({ length: 100 }, (_, p) => ({ program: 300 + p, data: sound(p + 1), version: V })));
    s.chooseFile("bank3.syx", file);
    s.askBank(3, 2);
    expect(s.ask).toBeNull();
    expect(s.error).toMatch(/factory sounds/);
    s.askBank(3, 4);
    await s.storeBank();
    expect(s.error).toBe("");
    expect(s.result).toMatch(/Bank 4 stored from bank 3 of the file, all 100 read back the same/);
    expect(Array.from(u.memory.get(457)!)).toEqual(Array.from(sound(58)));
    expect(s.made.some((f) => /^a-station-bank-4-before-\d{8}-\d{6}/.test(f.name) && f.backup && f.data.length === 14200)).toBe(true);
    expect([...u.memory.keys()].every((n) => n >= 400)).toBe(true);
  }, 30000);
});

/** The unit's reply to request 40 after a sound tried, or to 41 after a store, is the very bytes the page sent when the file's
 *  version bytes are the unit's: it is the reply, not an echo (R14 review, 26 Dec 2026). */
describe("a reply equal to what the page sent", () => {
  const asks41 = (u: DemoUnit, n: number) => {
    const seen = { n: 0 };
    const send = u.send.bind(u);
    u.send = (x: Uint8Array) => (x[7] === 0x41 && x[11] === Math.floor(n / 100) && x[12] === n % 100 && seen.n++, send(x));
    return seen;
  };
  for (const [fw, ver] of [["stock", VERSION.stock], ["3.0.05", VERSION["3.0.05"]], ["stock", [0x18, 0x05]], ["3.0.05", [0x11, 0x02]]] as const) {
    it(`tries and stores at once on the ${fw} demo unit with a file at ${hex(Uint8Array.from(ver))}`, async () => {
      m = new Model();
      m.startDemo(fw);
      const s = m.sounds, u = m.unit!;
      await until(() => s.why === "" && (fw === "stock" || m.linked));
      s.chooseFile("a.syx", soundMessage(sound(7), ver));
      // a job waits for a session job under way: on a stock unit a ping waits out its time-out first (not timed here)
      await m.session!.idle();
      let t = Date.now();
      await s.audition(0);
      expect(s.error).toBe("");
      expect(s.result).toMatch(/plays it now/);
      expect(Date.now() - t).toBeLessThan(1000);
      s.chooseFile("b.syx", programFileMessage(345, sound(9), ver));
      const seen = asks41(u, 345);
      s.askSlot(0, 345);
      await m.session!.idle();
      t = Date.now();
      await s.storeSlot();
      expect(s.error).toBe("");
      expect(s.result).toMatch(/Stored as program 345, and read back the same/);
      expect(Date.now() - t).toBeLessThan(1000);
      expect(seen.n).toBe(2); // the backup and the read-back: no retry
    }, 20000);
  }
  it("stores a bank in well under a reply's wait per program on the stock unit, files at the unit's version", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds;
    await until(() => s.why === "");
    s.chooseFile("bank3.syx", programsFile(Array.from({ length: 100 }, (_, p) => ({ program: 300 + p, data: sound(p + 1), version: VERSION.stock }))));
    s.askBank(3, 4);
    const t = Date.now();
    await s.storeBank();
    expect(s.error).toBe("");
    expect(s.result).toMatch(/all 100 read back the same/);
    expect((Date.now() - t) / 100).toBeLessThan(150); // per program, backup read included; a reply taken as an echo costs 2.5 s
  }, 30000);
  it("still takes a port's echoes for echoes when the unit is behind it (a merge)", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds, u = m.unit!;
    await until(() => s.why === "");
    const send = u.send.bind(u), emit = (u as unknown as { emit(x: Uint8Array): void }).emit.bind(u);
    u.send = (x: Uint8Array) => (emit(x.slice()), send(x));
    s.chooseFile("a.syx", soundMessage(sound(7), VERSION.stock));
    await s.audition(0);
    expect(s.error).toBe("");
    s.chooseFile("b.syx", programFileMessage(345, sound(9), VERSION.stock));
    s.askSlot(0, 345);
    const t = Date.now();
    await s.storeSlot();
    expect(s.error).toBe("");
    expect(Date.now() - t).toBeLessThan(1500);
    expect(m.log.entries.some((e) => /^echo of the page's own message/.test(e.text))).toBe(true);
  }, 20000);
});

describe("a store that breaks off", () => {
  const backupRe = /a-station-345-before-\d{8}-\d{6}(-\d+)?\.syx/;
  it("says the slot may have been written and names the backup, when Stop is pressed during the read-back's wait", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds, u = m.unit!;
    await until(() => s.why === "");
    s.chooseFile("b.syx", programFileMessage(345, sound(9), V));
    s.askSlot(0, 345);
    const send = u.send.bind(u);
    u.send = (x: Uint8Array) => (x[7] === 1 && x[8] === 1 && setTimeout(() => s.cancel(), 2), send(x));
    await m.session!.idle(); // a ping under way on the stock unit waits out its time-out first: not timed here
    const t = Date.now();
    await s.storeSlot();
    expect(Date.now() - t).toBeLessThan(500); // the wait ends at Stop
    expect(s.error).toMatch(/You stopped it after the store went out/);
    expect(s.error).toMatch(/Program 345 may have been written/);
    expect(s.error).toMatch(backupRe);
    expect(s.error).toMatch(/keep it/);
  }, 20000);
  it("says the slot may have been written when the unit stops answering after the store", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds, u = m.unit!;
    await until(() => s.why === "");
    s.chooseFile("b.syx", programFileMessage(345, sound(9), V));
    s.askSlot(0, 345);
    const send = u.send.bind(u);
    u.send = (x: Uint8Array) => (x[7] === 1 && x[8] === 1 && u.switchOff(), send(x));
    await s.storeSlot();
    expect(s.error).toMatch(/broke off after the store went out: No answer/);
    expect(s.error).toMatch(/Program 345 may have been written/);
    expect(s.error).toMatch(backupRe);
  }, 20000);
  it("says which programs of a bank are the file's, which may be written, and the backup, when the port is lost", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds, u = m.unit!;
    await until(() => s.why === "");
    s.chooseFile("bank3.syx", programsFile(Array.from({ length: 100 }, (_, p) => ({ program: 300 + p, data: sound(p + 1), version: V }))));
    s.askBank(3, 4);
    const send = u.send.bind(u);
    let stores = 0;
    u.send = (x: Uint8Array) => {
      if (stores >= 4) throw new Error("port closed");
      if (x[7] === 1 && x[8] === 1) stores++;
      return send(x);
    };
    await s.storeBank();
    expect(s.error).toMatch(/port is gone/);
    expect(s.error).toMatch(/Programs 400 to 402 are the file's now\. Program 403 may have been written\. Programs 404 to 499 are as they were\./);
    expect(s.error).toMatch(/a-station-bank-4-before-\d{8}-\d{6}(-\d+)?\.syx/);
    expect(s.error).toMatch(/holds the whole bank as it was before/);
  }, 30000);
  it("says the same when Stop is pressed between programs of a bank", async () => {
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds;
    await until(() => s.why === "");
    s.chooseFile("bank3.syx", programsFile(Array.from({ length: 100 }, (_, p) => ({ program: 300 + p, data: sound(p + 1), version: V }))));
    s.askBank(3, 4);
    const job = s.storeBank();
    await until(() => s.bulk === "programs stored into the unit's memory, each read back" && s.done >= 2);
    s.cancel();
    await job;
    expect(s.error).toMatch(/You stopped it/);
    expect(s.error).toMatch(/Programs 400 to 4\d\d are the file's now/);
    expect(s.error).toMatch(/may have been written|are as they were/);
    expect(s.error).toMatch(/a-station-bank-4-before-/);
  }, 30000);
});

describe("backups before a store", () => {
  it("always makes one, each with its own name, never dropped, offered until saved when the browser can't download", async () => {
    keeper.mockRestore(); // this owner saves it from the list
    m = new Model();
    m.startDemo("stock");
    const s = m.sounds;
    await until(() => s.why === "");
    s.chooseFile("b.syx", programFileMessage(345, sound(9), V));
    vi.spyOn(Model.prototype, "download").mockReturnValue(false); // the browser blocks the download
    for (let k = 0; k < 2; k++) {
      s.askSlot(0, 345);
      const going = s.storeSlot();
      // nothing is stored until the backup is saved from the list
      await until(() => /The browser did not save the backup/.test(s.result));
      const pending = s.made.find((f) => f.backup && !f.saved)!;
      await new Promise((r) => setTimeout(r, 300));
      expect(s.result).toMatch(/nothing is stored until then/);
      s.savedFile(pending.name); // saved from the list: offered, and still waiting for the owner's word (D3)
      await new Promise((r) => setTimeout(r, 300));
      expect(s.keepAsk).toBe(pending.name);
      s.haveBackup();
      await going;
      expect(s.error).toBe("");
      expect(s.result).toMatch(/Stored as program 345/);
    }
    const names = s.made.filter((f) => f.backup).map((f) => f.name);
    expect(names.length).toBe(2);
    expect(new Set(names).size).toBe(2);
    for (let k = 0; k < 10; k++) await s.readProgram(410), s.saveShown();
    await s.saveBank(3);
    expect(s.made.filter((f) => f.backup).map((f) => f.name)).toEqual(names);
    expect(s.made.filter((f) => !f.backup).length).toBeLessThanOrEqual(8);
    s.savedFile(names[0]!);
    expect(s.made.find((f) => f.name === names[0])?.saved).toBe(true);
  }, 30000);
});
