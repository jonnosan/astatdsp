/** One tab drives (D1) and the real unit's state (D2), shared by the page's tabs in this browser.
 *
 *  - `Driver`: only one tab of the page has MIDI ports open or connects a real unit at all. It holds the Web Lock
 *    `astatdsp:driver` for the whole life of its real-unit session, and listens on the BroadcastChannel of the same name. A tab
 *    that can't get the lock opens no port and sends nothing; "Use this tab instead" asks the driving tab, over the channel,
 *    to let go. That tab refuses while a job, an update-mode quiet or an after-send wait runs (and says why); otherwise it
 *    disconnects and lets go. Without Web Locks a heartbeat mark (`astatdsp:driver`, marks.ts) stands in: no tab connects a real
 *    unit while another tab's mark is fresh. The demo unit opens no port and needs none of this.
 *  - `UnitState`: the record `astatdsp:unit-state` = {phase, step, since}, set from the moment the owner reaches update mode
 *    (step 5), whatever is connected, until their own word with the real unit connected in the driving tab (model.ts). In storage, so a reload
 *    or another tab reads it; in this tab's memory too, so that a storage that refuses keeps it for as long as the tab is open. */
import { FW_KEY, Marks } from "./marks.js";

export const DRIVER = "astatdsp:driver";
export const UNIT_KEY = "astatdsp:unit-state";
/** set once a real unit is connected to the page in this browser */
export const SEEN_KEY = "astatdsp:real-unit-seen";
/** how long "Use this tab instead" waits for the other tab to let go */
export const TAKE_OVER_MS = 4000;

export type UnitPhase = "update-mode" | "after-send";
export interface UnitRecord {
  phase: UnitPhase;
  step: string;
  since: number;
}

export class UnitState {
  private memory: UnitRecord | null = null;
  /** false once the storage refused to keep the record: a reload forgets it */
  saved = true;
  private read(): { ok: boolean; rec: UnitRecord | null } {
    try {
      const raw = globalThis.localStorage?.getItem(UNIT_KEY);
      if (raw === undefined) return { ok: false, rec: null };
      if (!raw) return { ok: true, rec: null };
      const v = JSON.parse(raw) as Partial<UnitRecord>;
      if ((v.phase === "update-mode" || v.phase === "after-send") && typeof v.step === "string") return { ok: true, rec: { phase: v.phase, step: v.step, since: typeof v.since === "number" ? v.since : 0 } };
      return { ok: true, rec: null };
    } catch {
      return { ok: false, rec: null };
    }
  }
  /** The record: the storage's (shared by the tabs), or, where the storage refused, this tab's own. */
  get(): UnitRecord | null {
    const { ok, rec } = this.read();
    if (rec) return rec;
    return ok && this.saved ? null : this.memory;
  }
  set(rec: UnitRecord) {
    this.memory = { ...rec };
    try {
      localStorage.setItem(UNIT_KEY, JSON.stringify(rec));
      this.saved = this.read().rec !== null;
    } catch {
      this.saved = false;
    }
  }
  /** Whether the storage keeps a record now (shared by the tabs). */
  writable(): boolean {
    try {
      localStorage.setItem(UNIT_KEY + ":probe", "1");
      const ok = localStorage.getItem(UNIT_KEY + ":probe") === "1";
      localStorage.removeItem(UNIT_KEY + ":probe");
      return ok;
    } catch {
      return false;
    }
  }
  private seenHere = false;
  /** Whether a real unit may ever have been connected to this page in this browser. `astatdsp:real-unit-seen` is new (the
   *  0.2.0 page never wrote it), so the traces an older page leaves count too: the kit's remembered ports (`midi-ports:`
   *  followed by a page's address: a port was chosen) and a firmware send's mark for a real unit (`astatdsp:fw-send` with
   *  `real: true`, or an older page's bare time). Any of them, or storage that can't be read, counts as seen: the page then
   *  never offers to forget a record. */
  realSeen(): boolean {
    if (this.seenHere) return true;
    try {
      const ls = globalThis.localStorage;
      if (!ls) return false;
      if (ls.getItem(SEEN_KEY) === "1") return true;
      if (ls.getItem(`midi-ports:${globalThis.location?.pathname ?? ""}`) !== null) return true;
      const n = typeof ls.length === "number" && typeof ls.key === "function" ? ls.length : 0;
      for (let i = 0; i < n; i++) if (ls.key(i)?.startsWith("midi-ports:")) return true;
      const raw = ls.getItem(FW_KEY);
      if (raw) {
        const v: unknown = JSON.parse(raw);
        if (typeof v === "number") return true;
        if (v && typeof v === "object" && Object.values(v as Record<string, unknown>).some((m) => !!m && typeof m === "object" && (m as { real?: unknown }).real === true)) return true;
      }
      return false;
    } catch {
      return true;
    }
  }
  markRealSeen() {
    this.seenHere = true;
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* the storage refuses: this tab's memory keeps it */
    }
  }
  /** Only by the owner's word, with the real unit connected in the driving tab (model.ts), or `forgetRecord` for an update-mode
   *  record the owner says came from reading the steps only, with no trace of a real unit here. */
  clear() {
    this.memory = null;
    this.saved = true;
    try {
      localStorage.removeItem(UNIT_KEY);
    } catch {
      /* the storage refuses: there is nothing in it */
    }
  }
}

interface LocksLike {
  request(name: string, opts: { ifAvailable?: boolean; signal?: AbortSignal }, fn: (lock: unknown) => Promise<unknown>): Promise<unknown>;
  query?(): Promise<{ held?: { name?: string }[] }>;
}
interface ChannelLike {
  postMessage(m: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  unref?(): void;
}
type Msg = { kind: "let-go?"; from: string } | { kind: "refused"; to: string; why: string } | { kind: "let-go"; to: string } | { kind: "free"; from: string };

export interface DriverHooks {
  /** why this tab may not let go of the unit now (a job, the update-mode quiet, the after-send wait), or "" */
  keep(): string;
  /** let go: disconnect (the lock goes with it) */
  letGo(): void;
  tell(): void;
}

export class Driver {
  /** this tab drives the real unit (holds the lock, or without locks its mark) */
  held = false;
  /** another tab of the page drives it: this tab opens no port ("Use this tab instead") */
  blocked = false;
  /** asking the other tab to let go */
  asking = false;
  /** the other tab's answer when it refused, in words */
  refused = "";
  private free: (() => void) | null = null;
  private readonly locks: LocksLike | null;
  private readonly channel: ChannelLike | null;
  private readonly marks: Marks;
  private answer: ((m: Msg) => void) | null = null;

  constructor(private readonly id: string, private readonly hooks: DriverHooks, o: { locks?: LocksLike | null; channel?: ChannelLike | null } = {}) {
    const nav = globalThis.navigator as unknown as { locks?: LocksLike } | undefined;
    this.locks = o.locks !== undefined ? o.locks : nav?.locks?.request ? nav.locks : null;
    this.channel = o.channel !== undefined ? o.channel : openChannel();
    this.marks = new Marks(undefined, id);
    if (this.channel) this.channel.onmessage = (e) => this.heard(e.data as Msg);
  }
  /** Whether another tab drives the unit now, as far as can be seen without asking (a fresh page: say so at once). */
  async look(): Promise<boolean> {
    let other = false;
    if (this.locks?.query) {
      try {
        const q = await this.locks.query();
        other = !this.held && !!q.held?.some((l) => l.name === DRIVER);
      } catch {
        /* can't be seen: said when Connect is pressed */
      }
    } else if (!this.locks) other = !!this.marks.seen(DRIVER).elsewhere;
    if (other !== this.blocked && !this.held) (this.blocked = other), this.hooks.tell();
    return other;
  }
  /** Take the unit for this tab if no other tab has it. Whether this tab now drives it. */
  async take(): Promise<boolean> {
    if (this.held) return true;
    // without Web Locks the tabs see each other only through the storage: with that refusing too, no tab may drive the unit
    if (!this.locks && !storageWorks()) {
      this.refused = "This browser can't make sure only one tab of the page drives your unit (no Web Locks, and it refuses to keep site data). Allow site data for this page, or use Chrome.";
      this.blocked = true;
      this.hooks.tell();
      return false;
    }
    const got = this.locks ? await this.request(true) : this.takeMark();
    this.blocked = !got;
    if (got) this.refused = "";
    this.hooks.tell();
    return got;
  }
  private takeMark(): boolean {
    if (this.marks.seen(DRIVER).elsewhere) return false;
    this.marks.begin(DRIVER);
    this.held = true;
    return true;
  }
  /** The Web Lock: at once if free (`now`), or once the other tab lets go (until `signal`). Held until `release`. */
  private request(now: boolean, signal?: AbortSignal): Promise<boolean> {
    const locks = this.locks!;
    return new Promise<boolean>((ok) => {
      void locks
        .request(DRIVER, now ? { ifAvailable: true } : { ...(signal ? { signal } : {}) }, async (lock) => {
          if (!lock) return ok(false);
          if (this.held) return; // taken meanwhile by another call: this one lets go at once
          this.held = true;
          ok(true);
          await new Promise<void>((r) => (this.free = r));
        })
        .catch(() => ok(false));
    });
  }
  /** This tab's real-unit session has ended: the lock (or mark) goes, and waiting tabs are told. */
  release() {
    if (!this.held) return;
    this.held = false;
    const f = this.free;
    this.free = null;
    f?.();
    if (!this.locks) this.marks.end(DRIVER);
    this.post({ kind: "free", from: this.id });
  }
  /** "Use this tab instead": ask the driving tab to let go, then take the unit. Whether this tab now drives it (if not,
   *  `refused` says why). */
  async takeOver(): Promise<boolean> {
    if (this.held) return true;
    if (await this.take()) return true;
    if (!this.channel) {
      this.refused = "This browser can't ask the other tab to let go. Close it, or press Disconnect there, then try again here.";
      this.hooks.tell();
      return false;
    }
    this.asking = true;
    this.refused = "";
    this.hooks.tell();
    const stop = new AbortController();
    const waited = this.locks ? this.request(false, stop.signal) : null;
    const said = new Promise<Msg | null>((ok) => {
      const t = setTimeout(() => ((this.answer = null), ok(null)), TAKE_OVER_MS);
      this.answer = (m) => (clearTimeout(t), (this.answer = null), ok(m));
    });
    this.post({ kind: "let-go?", from: this.id });
    const m = await said;
    let got = false;
    if (m?.kind === "let-go") got = waited ? await Promise.race([waited, delay(TAKE_OVER_MS).then(() => false)]) : this.takeMark();
    if (!got) stop.abort();
    this.asking = false;
    this.blocked = !got;
    this.refused = got ? "" : m?.kind === "refused" ? m.why : "The other tab didn't let go. Close it, or press Disconnect there, then try again here.";
    this.hooks.tell();
    return got;
  }
  private heard(m: Msg) {
    if (!m || typeof m !== "object") return;
    if (m.kind === "let-go?" && this.held) {
      const why = this.hooks.keep();
      if (why) return this.post({ kind: "refused", to: m.from, why });
      this.hooks.letGo(); // disconnects: `release` lets go of the lock
      this.release();
      return this.post({ kind: "let-go", to: m.from });
    }
    if ((m.kind === "refused" || m.kind === "let-go") && m.to === this.id) return this.answer?.(m);
    if (m.kind === "free" && this.blocked && !this.asking) (this.blocked = false), this.hooks.tell();
  }
  private post(m: Msg) {
    try {
      this.channel?.postMessage(m);
    } catch {
      /* the channel is gone (the tab is closing) */
    }
  }
}

function storageWorks(): boolean {
  try {
    localStorage.setItem("astatdsp:probe", "1");
    const ok = localStorage.getItem("astatdsp:probe") === "1";
    localStorage.removeItem("astatdsp:probe");
    return ok;
  } catch {
    return false;
  }
}

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
function openChannel(): ChannelLike | null {
  try {
    if (typeof BroadcastChannel !== "function") return null;
    const c = new BroadcastChannel(DRIVER) as unknown as ChannelLike;
    c.unref?.(); // in Node (tests): don't keep the process alive
    return c;
  } catch {
    return null;
  }
}
