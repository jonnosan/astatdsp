/** Marks of a job under way (a DSP load, a firmware send, a store), kept in this browser's local storage so that a job cut off
 *  by a closed or reloaded tab, or by another unit started, is said at the next visit. Without Web Locks, the tab driving the
 *  unit has a mark too (driver.ts).
 *
 *  Every tab of the page shares the storage, so each mark carries the id of the tab that wrote it and a heartbeat (`at`),
 *  refreshed every BEAT_MS while the job runs. Another tab's mark with a fresh heartbeat is a job still running there ("another
 *  tab is running a job"), not one that broke off; one whose heartbeat is older than STALE_MS, or that its tab said was cut
 *  off, broke off. Understood clears only those. The storage may be missing or refuse: then a job cut off in this tab is
 *  still said in this tab, and nothing is said next time. */
export const STALE_MS = 10_000;
export const DSP_KEY = "astatdsp:dsp-job";
export const FW_KEY = "astatdsp:fw-send";
export const STORE_KEY = "astatdsp:store";
export const BEAT_MS = 2_000;

export interface Mark {
  /** the heartbeat: when the tab running the job last said it runs */
  at: number;
  /** its tab said it was cut off (the tab closing, another unit started) */
  broke?: boolean;
  /** what the job was doing, for the words at the next visit (a store: which slot or bank, the backup offered) */
  [k: string]: unknown;
}
export interface Seen {
  /** a job that broke off, said until Understood */
  broke: Mark | null;
  /** a job another tab is running now */
  elsewhere: Mark | null;
}

const newId = () => {
  try {
    const b = new Uint32Array(2);
    globalThis.crypto.getRandomValues(b);
    return `${b[0]!.toString(36)}${b[1]!.toString(36)}`;
  } catch {
    return Math.random().toString(36).slice(2);
  }
};

export class Marks {
  /** this tab's id: a reload is a new tab */
  readonly tab: string;
  private beats = new Map<string, ReturnType<typeof setInterval>>();
  /** jobs this tab cut off itself, kept here too in case the storage can't be written */
  private cut = new Map<string, Mark>();
  /** each running job's own data, kept here too: the storage may refuse, or its record go (another tab's Understood) */
  private mine = new Map<string, Record<string, unknown>>();
  constructor(private readonly now: () => number = () => Date.now(), tab = newId()) {
    this.tab = tab;
  }

  private read(key: string): Record<string, Mark> {
    try {
      const raw = globalThis.localStorage?.getItem(key);
      if (!raw) return {};
      const v: unknown = JSON.parse(raw);
      // an older page's mark (a bare time): a job that broke off
      if (typeof v === "number") return { older: { at: 0, broke: true } };
      if (!v || typeof v !== "object") return {};
      const out: Record<string, Mark> = {};
      for (const [t, m] of Object.entries(v as Record<string, unknown>)) {
        if (m && typeof m === "object" && typeof (m as Mark).at === "number") out[t] = m as Mark;
      }
      return out;
    } catch {
      return {};
    }
  }
  private write(key: string, all: Record<string, Mark>) {
    try {
      if (Object.keys(all).length) localStorage.setItem(key, JSON.stringify(all));
      else localStorage.removeItem(key);
    } catch {
      /* not kept: nothing said next time */
    }
  }
  private put(key: string, m: Mark) {
    this.write(key, { ...this.read(key), [this.tab]: m });
  }
  private stopBeat(key: string) {
    const t = this.beats.get(key);
    if (t !== undefined) clearInterval(t);
    this.beats.delete(key);
  }

  /** A job starts: its mark, refreshed until it ends. */
  begin(key: string, data: Record<string, unknown> = {}) {
    this.stopBeat(key);
    this.cut.delete(key);
    this.mine.set(key, { ...data });
    this.put(key, { ...data, at: this.now() });
    const t = setInterval(() => this.put(key, { ...this.mine.get(key), at: this.now() }), BEAT_MS);
    (t as unknown as { unref?: () => void }).unref?.();
    this.beats.set(key, t);
  }
  /** What the job is doing now, for the words at the next visit. */
  update(key: string, data: Record<string, unknown>) {
    if (!this.beats.has(key)) return;
    this.mine.set(key, { ...this.mine.get(key), ...data });
    this.put(key, { ...this.mine.get(key), at: this.now() });
  }
  /** The job ended while the page was still with it: its mark goes. */
  end(key: string) {
    this.stopBeat(key);
    this.mine.delete(key);
    const all = this.read(key);
    delete all[this.tab];
    this.write(key, all);
  }
  /** The page itself is cutting the job off (the tab going, another unit started): said now, and at the next visit. */
  cutOff(key: string) {
    if (!this.beats.has(key)) return;
    this.stopBeat(key);
    const m: Mark = { ...this.mine.get(key), at: this.now(), broke: true };
    this.mine.delete(key);
    this.cut.set(key, m);
    this.put(key, m);
  }
  /** Every job of this tab cut off. */
  cutAll() {
    for (const key of [...this.beats.keys()]) this.cutOff(key);
  }
  /** Whether this tab runs that job now. */
  holds(key: string) {
    return this.beats.has(key);
  }
  seen(key: string): Seen {
    let broke: Mark | null = this.cut.get(key) ?? null, elsewhere: Mark | null = null;
    const now = this.now();
    for (const [t, m] of Object.entries(this.read(key))) {
      if (t === this.tab && !m.broke && this.beats.has(key)) continue; // running here
      if (m.broke || now - m.at > STALE_MS || t === this.tab) broke ??= m;
      else elsewhere ??= m;
    }
    return { broke, elsewhere };
  }
  /** A new job supersedes every earlier one of its kind: the records of all tabs' jobs that broke off go, and so does any
   *  other tab's mark of the same kind on your unit (`real`), which can't be running while this one begins. A demo unit's
   *  job running in another tab stays. */
  supersede(key: string) {
    this.cut.delete(key);
    const now = this.now(), all = this.read(key);
    for (const [t, m] of Object.entries(all)) {
      const live = !m.broke && now - m.at <= STALE_MS && t !== this.tab && m.real !== true;
      if (!live) delete all[t];
    }
    this.write(key, all);
  }
  /** Understood: the records of jobs that broke off go; a job another tab is running now stays. */
  forget(key: string) {
    this.cut.delete(key);
    const now = this.now(), all = this.read(key);
    for (const [t, m] of Object.entries(all)) {
      const live = !m.broke && now - m.at <= STALE_MS && (t !== this.tab || this.beats.has(key));
      if (!live) delete all[t];
    }
    this.write(key, all);
  }
}
