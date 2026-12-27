/** Fakes for the tests of several tabs and of the real unit's record (review5): a storage, a "real" unit (a DemoUnit running
 *  our firmware behind a fake Web MIDI, every message the page sends to it counted), and Web Locks with one holder per name.
 *  No real port is ever opened. */
import { vi } from "vitest";
import type { MidiAccessLike, MidiInputLike, MidiOutputLike } from "jtx-panel-kit/core/midi";
import { Model } from "../src/model.js";
import { DemoUnit } from "../src/unit.js";

export const until = async (ok: () => boolean, ms = 8000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const hex = (x: Uint8Array) => Array.from(x, (b) => b.toString(16).padStart(2, "0")).join(" ");
export const PING = "f0 00 20 29 01 40 7f 08 00 00 00 00 00 00 00 f7";
/** a firmware update message (start, block, end) */
export const isFw = (x: Uint8Array) => x[0] === 0xf0 && x[6] === 0x7f && (x[7] === 0x7f || x[7] === 0x7e || x[7] === 0x7d);
/** a message by kind: op08 (our monitor's ops), fw, dump40 (Novation's dumps), or the channel message's status ("9x") */
export const kind = (x: Uint8Array) => x[0] === 0xf0 ? (x[6] === 0x7f && x[7] === 0x08 ? `op${x[8]!.toString(16).padStart(2, "0")}` : isFw(x) ? "fw" : `dump${x[7]!.toString(16).padStart(2, "0")}`) : `${(x[0]! >> 4).toString(16)}x`;

export const fake = { store: new Map<string, string>(), models: [] as Model[] };
/** A storage shared by the "tabs" (the models) of one test, or one that refuses everything. */
export function setup(o: { noStorage?: boolean } = {}) {
  fake.store = new Map();
  const store = fake.store;
  if (o.noStorage) {
    const no = () => {
      throw new Error("refused");
    };
    vi.stubGlobal("localStorage", { getItem: no, setItem: no, removeItem: no });
  } else vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, String(v)), removeItem: (k: string) => void store.delete(k) });
  vi.spyOn(Model.prototype, "download").mockReturnValue(true);
}
export function teardown() {
  for (const m of fake.models.splice(0)) m.stop();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
}
/** A tab of the page. */
export const model = () => {
  const m = new Model();
  fake.models.push(m);
  return m;
};
/** What the page sends, as its log sees it. */
export const outgoing = (m: Model) => {
  const out: Uint8Array[] = [];
  const add = m.log.add.bind(m.log);
  m.log.add = (d, x) => (d === "out" && out.push(x.slice()), add(d, x));
  return out;
};

/** Web Locks, one holder per name, waiters in order. `held(name)`: whether someone holds it now. */
export function fakeLocks() {
  const held = new Map<string, boolean>();
  const waiters = new Map<string, (() => void)[]>();
  const run = async (name: string, fn: (l: unknown) => Promise<unknown>) => {
    held.set(name, true);
    try {
      return await fn({});
    } finally {
      held.set(name, false);
      waiters.get(name)?.shift()?.();
    }
  };
  return {
    held: (name: string) => !!held.get(name),
    request(name: string, o: { ifAvailable?: boolean; signal?: AbortSignal }, fn: (l: unknown) => Promise<unknown>) {
      if (!held.get(name)) return run(name, fn);
      if (o.ifAvailable) return fn(null);
      return new Promise((ok, no) => {
        const go = () => void run(name, fn).then(ok, no);
        const list = waiters.get(name) ?? (waiters.set(name, []), waiters.get(name)!);
        list.push(go);
        o.signal?.addEventListener("abort", () => (list.splice(list.indexOf(go), 1), no(new Error("aborted"))));
      });
    },
    async query() {
      return { held: [...held].filter(([, h]) => h).map(([name]) => ({ name })) };
    },
  };
}

/** A "real" unit behind a fake Web MIDI: a DemoUnit running `firmware` (it answers, and shows what a ping into its update mode
 *  does). `sent`: every message the page sent it; `asked`: how often the page asked the browser for MIDI. `locks`: Web Locks
 *  for the tabs (none: the heartbeat mark stands in). */
export function realUnit(o: { firmware?: "3.0.05" | "stock"; locks?: ReturnType<typeof fakeLocks> | null } = {}) {
  const u = new DemoUnit((o.firmware ?? "3.0.05") as never);
  u.start();
  const sent: { at: number; x: Uint8Array }[] = [];
  const ears = new Set<(e: { data: Uint8Array }) => void>();
  u.listen((m) => {
    for (const e of [...ears]) e({ data: m });
  });
  const input: MidiInputLike = { id: "i", name: "A", state: "connected", open: async () => undefined, addEventListener: (_t, fn) => void ears.add(fn as never), removeEventListener: (_t, fn) => void ears.delete(fn as never) };
  const output: MidiOutputLike = { id: "o", name: "A", state: "connected", open: async () => undefined, send: (d) => {
    const x = Uint8Array.from(d);
    sent.push({ at: Date.now(), x });
    u.send(x);
  } };
  const access: MidiAccessLike = { inputs: new Map([["i", input]]), outputs: new Map([["o", output]]), addEventListener: () => undefined, removeEventListener: () => undefined };
  const midi = { asked: 0 };
  vi.stubGlobal("navigator", { userAgent: "Chrome/130", requestMIDIAccess: async () => (midi.asked++, access), ...(o.locks ? { locks: o.locks } : {}) });
  fake.store.set("midi-ports:", JSON.stringify({ input: "A", output: "A" }));
  return { u, sent, midi, kinds: (from = 0) => sent.slice(from).map((e) => kind(e.x)) };
}
/** The unit at SE nd: switched on holding SELECT (mode), AUDITION pressed. The page must send it nothing but the file, though the real one ignored a ping there. */
export const atSEnd = (u: DemoUnit) => (u.switchOnHoldingMode(), u.pressAudition());
