/** Every control on the A-Station's face: its knob slot (op 08), the CC it sends and takes (which can depend on a switch:
 *  osc select, lfo select, pwm source, mixer source), and its value in words. One table for the panel, the Play view, the
 *  demo unit and the log. Sources: our device notes (not public), "CCs" (the manual's list), and the knob slot table read from the 2.1.02
 *  image (research notes, 26 Dec 2026).
 *
 *  Values in real units (G1) come from the manual's ranges laid on an even curve: the A-Station's own curves were not
 *  measured, so every such value is shown with "≈". Signed controls have 64 as zero. */

export interface Selection {
  /** osc select 1, 2, 3 → 0, 1, 2 */
  osc: number;
  /** lfo select 1, 2 → 0, 1 */
  lfo: number;
  /** pwm source: 0 manual, 1 lfo2 */
  pwm: number;
  /** mixer source: 0 noise, 1 ring (1*2), 2 ext */
  src: number;
}
export const NO_SELECTION: Selection = { osc: 0, lfo: 0, pwm: 0, src: 0 };

/** Where a value lives in the page's model of the sound: a CC number, or "n" + an NRPN number, or a knob of its own. */
export type Key = `cc${number}` | `n${number}` | "mix12";

export interface KnobDef {
  id: string;
  label: string;
  section: "master" | "lfo" | "osc" | "mixer" | "filter" | "amp" | "mod";
  slot: number;
  /** the value's place for the current selection */
  key(s: Selection): Key;
  /** the CC or NRPN as printed beside the knob, for the current selection */
  print(s: Selection): string;
  say(v: number): string;
  /** the knob changes with a switch: say which */
  follows?: string;
  /** a knob whose whole turn covers only a part of the CC's values */
  part?: Part;
}

/** Semitone and detune. As a CC and in a stored sound they are 64 + semitones and 64 + cents, one for one. The unit's own knobs, and so op 08, spread the
 *  range over their whole turn. `first`: at which of the knob's 128 positions each value begins, measured on our unit (3.0.05, 28 Dec 2026: every position sent,
 *  and the current sound read after each; the same for all 128 CC values). */
export class Part {
  constructor(readonly lo: number, private readonly first: readonly number[]) {}
  get hi() { return this.lo + this.first.length - 1; }
  /** the value the unit takes from its knob at `at` */
  value(at: number) { return this.lo + this.first.filter((x) => x <= at).length - 1; }
  /** where its knob must stand for `v`: the middle of its positions */
  at(v: number) { const i = Math.max(0, Math.min(this.first.length - 1, v - this.lo)); return ((this.first[i] ?? 0) + (this.first[i + 1] ?? 128) - 1) >> 1; }
}
const SEMITONES = new Part(52, [
  0, 4, 9, 14, 20, 25, 30, 35, 41, 46, 51, 56, 61, 67, 72, 77, 82, 88, 93, 98, 103, 109, 114, 119, 124]);
const CENTS = new Part(14, [
  0, 1, 3, 4, 5, 6, 8, 9, 10, 12, 13, 14, 15, 17, 18, 19, 20, 22, 23, 24, 25, 27, 28, 29, 31, 32, 33, 34, 36, 37, 38, 39, 41, 42,
  43, 44, 46, 47, 48, 50, 51, 52, 53, 55, 56, 57, 58, 60, 61, 62, 63, 65, 66, 67, 69, 70, 71, 72, 74, 75, 76, 77, 79, 80, 81, 83, 84, 85,
  86, 88, 89, 90, 91, 93, 94, 95, 96, 98, 99, 100, 102, 103, 104, 105, 107, 108, 109, 110, 112, 113, 114, 115, 117, 118, 119, 121, 122, 123, 124, 126, 127]);

const signed = (v: number) => (v === 64 ? "0" : v > 64 ? `+${v - 64}` : `−${64 - v}`);
/** A signed depth in words: "no vibrato" at the centre, "vibrato +12" either side. */
const depth = (what: string) => (v: number) => (v === 64 ? `no ${what}` : `${what} ${signed(v)}`);
const pct = (v: number) => `${Math.round((100 * v) / 127)} %`;
const exp = (lo: number, hi: number, v: number) => lo * (hi / lo) ** (v / 127);
export const hz = (f: number) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} kHz` : f >= 10 ? `${Math.round(f)} Hz` : f >= 1 ? `${f.toFixed(1)} Hz` : `${Number(f.toPrecision(2))} Hz`);
export const secs = (t: number) => (t < 0.001 ? `${Math.round(t * 1e6)} µs` : t < 1 ? `${Math.round(t * 1000)} ms` : `${t.toFixed(1)} s`);

/** The curves the demo unit plays and the page shows, all approximate (the A-Station's own were not measured). */
export const curve = {
  cutoff: (v: number) => exp(5, 24000, v),
  attack: (v: number) => exp(0.00025, 20, v),
  /** the FM envelope's attack starts at 500 µs (the manual's range), the amp and mod envelopes' at 250 µs */
  fmAttack: (v: number) => exp(0.0005, 20, v),
  time: (v: number) => exp(0.001, 20, v),
  /** LFO speed (free) to Hz, as the OS computes it: x = 0x4700 + 2/3 of the value in 1/1024 octaves, a 2^(x/1024) with a
   *  straight-line mantissa, faded to 0 below 32; the DSP adds the word to a 24-bit phase 3038.19 times a second (Fs / 16).
   *  Worked out from the firmware and measured on our unit at 50, 70 and 90 (1.4, 4.8, 15.1 Hz), 26 Dec 2026. */
  lfoHz: (v: number) => lfoWord(v) * (48611.1 / 16) / 2 ** 24,
  lfoDelay: (v: number) => (5 * v) / 127,
  porta: (v: number) => (v === 0 ? 0 : exp(0.005, 5, v)),
  semis: (v: number) => Math.max(-12, Math.min(12, v - 64)),
  cents: (v: number) => Math.max(-50, Math.min(50, v - 64)),
  /** a signed depth, -1 to +1 */
  depth: (v: number) => Math.max(-1, Math.min(1, (v - 64) / 63)),
  pulse: (v: number) => Math.max(0.05, Math.min(0.95, 0.5 + ((v - 64) / 64) * 0.45)),
};

const ccAt = (n: number): Key => `cc${n}`;
const osc = (base: number) => (s: Selection) => ccAt(base + 8 * s.osc);
const oscPrint = (base: number) => (s: Selection) => `CC ${base + 8 * s.osc}`;

/** a level of that knob: it goes to 126 */
const share = (v: number) => (v ? `${Math.min(100, Math.round((100 * v) / 126))} %` : "off");
export const mixWords = (a: number, b: number) => `osc 1 ${share(a)}, osc 2 ${share(b)}`;

export const KNOBS: KnobDef[] = [
  { id: "volume", label: "volume", section: "master", slot: 0, key: () => "cc7", print: () => "CC 7", say: (v) => (v === 0 ? "silent" : pct(v)) },
  { id: "porta", label: "porta/data", section: "master", slot: 1, key: () => "cc5", print: () => "CC 5", say: (v) => (v === 0 ? "no glide" : `glide ≈ ${secs(curve.porta(v))}`) },
  { id: "lfoSpeed", label: "speed", section: "lfo", slot: 2, key: (s) => ccAt(s.lfo ? 83 : 80), print: (s) => `CC ${s.lfo ? 83 : 80}`, say: (v) => (v === 0 ? "stopped (0 Hz)" : hz(curve.lfoHz(v))), follows: "lfo select" },
  { id: "lfoDelay", label: "delay", section: "lfo", slot: 3, key: (s) => ccAt(s.lfo ? 85 : 82), print: (s) => `CC ${s.lfo ? 85 : 82}`, say: (v) => (v === 0 ? "no delay" : `fades in over ≈ ${secs(curve.lfoDelay(v))}`), follows: "lfo select" },
  { id: "semitone", label: "semitone", section: "osc", slot: 4, key: osc(40), print: oscPrint(40), say: (v) => `${curve.semis(v) > 0 ? "+" : ""}${curve.semis(v)} semitones`, follows: "osc select", part: SEMITONES },
  { id: "detune", label: "detune", section: "osc", slot: 5, key: osc(41), print: oscPrint(41), say: (v) => `${curve.cents(v) > 0 ? "+" : ""}${curve.cents(v)} cents`, follows: "osc select", part: CENTS },
  { id: "pw", label: "pulse width", section: "osc", slot: 6, key: (s) => ccAt((s.pwm ? 46 : 45) + 8 * s.osc), print: (s) => `CC ${(s.pwm ? 46 : 45) + 8 * s.osc}`, say: (v) => `${Math.round(curve.pulse(v) * 100)} % pulse${v === 64 ? " (the centre: square)" : ` (${signed(v)})`}`, follows: "osc select, pwm source (lfo2: the PWM depth, CC 46; inferred)" },
  { id: "oscModEnv", label: "mod env depth", section: "osc", slot: 7, key: osc(44), print: oscPrint(44), say: depth("pitch from the mod envelope"), follows: "osc select" },
  { id: "oscLfo1", label: "lfo1 depth", section: "osc", slot: 8, key: osc(43), print: oscPrint(43), say: depth("vibrato"), follows: "osc select" },
  { id: "mix12", label: "osc 1 · 1&2 · 2", section: "mixer", slot: 9, key: () => "mix12", print: () => "CC 72/73", say: (v) => mixWords(...mix12(v)) },
  { id: "osc3", label: "osc3", section: "mixer", slot: 10, key: () => "cc74", print: () => "CC 74", say: (v) => (v === 0 ? "off" : pct(v)) },
  { id: "level", label: "level", section: "mixer", slot: 0x12, key: (s) => ccAt(75 + s.src), print: (s) => `CC ${75 + s.src}`, say: (v) => (v === 0 ? "off" : pct(v)), follows: "source" },
  { id: "cutoff", label: "frequency", section: "filter", slot: 0x0b, key: () => "cc105", print: () => "CC 105", say: (v) => `≈ ${hz(curve.cutoff(v))}` },
  { id: "resonance", label: "resonance", section: "filter", slot: 0x0c, key: () => "cc106", print: () => "CC 106", say: (v) => (v === 0 ? "none" : v < 40 ? `mild (${v})` : v < 100 ? `strong (${v})` : `near self-oscillation (${v})`) },
  { id: "filterLfo2", label: "lfo2 depth", section: "filter", slot: 0x0d, key: () => "cc102", print: () => "CC 102", say: depth("wah from LFO 2") },
  { id: "keyTrack", label: "key track", section: "filter", slot: 0x13, key: () => "n11", print: () => "NRPN 11", say: (v) => (v === 0 ? "none" : `${pct(v)} of the keyboard`) },
  { id: "filterModEnv", label: "mod env depth", section: "filter", slot: 0x14, key: () => "cc107", print: () => "CC 107", say: (v) => (v === 64 ? "no sweep" : `sweep ${signed(v)} (≈ ${(curve.depth(v) * 7).toFixed(1)} octaves at the peak)`) },
  { id: "ampA", label: "attack", section: "amp", slot: 0x0e, key: () => "cc108", print: () => "CC 108", say: (v) => `≈ ${secs(curve.attack(v))}` },
  { id: "ampD", label: "decay", section: "amp", slot: 0x0f, key: () => "cc109", print: () => "CC 109", say: (v) => `≈ ${secs(curve.time(v))}` },
  { id: "ampS", label: "sustain", section: "amp", slot: 0x10, key: () => "cc110", print: () => "CC 110", say: (v) => (v === 0 ? "silent" : pct(v)) },
  { id: "ampR", label: "release", section: "amp", slot: 0x11, key: () => "cc111", print: () => "CC 111", say: (v) => `≈ ${secs(curve.time(v))}` },
  { id: "modA", label: "attack", section: "mod", slot: 0x15, key: () => "cc114", print: () => "CC 114", say: (v) => `≈ ${secs(curve.attack(v))}` },
  { id: "modD", label: "decay", section: "mod", slot: 0x16, key: () => "cc115", print: () => "CC 115", say: (v) => `≈ ${secs(curve.time(v))}` },
  { id: "modS", label: "sustain", section: "mod", slot: 0x17, key: () => "cc116", print: () => "CC 116", say: (v) => pct(v) },
  { id: "modR", label: "release", section: "mod", slot: 0x18, key: () => "cc117", print: () => "CC 117", say: (v) => `≈ ${secs(curve.time(v))}` },
];
export const knobById = new Map(KNOBS.map((k) => [k.id, k]));
export const knobBySlot = new Map(KNOBS.map((k) => [k.slot, k]));
/** What a CC says about the switches: the knob that sent it, and how the switches it follows stand for it to be that CC. CC 46: pulse width, osc 1, pwm by lfo2. */
export const sentBy = new Map<Key, { id: string; at: Partial<Selection> }>();
for (const k of KNOBS) if (k.follows) for (let osc = 0; osc < 3; osc++) for (let lfo = 0; lfo < 2; lfo++) for (let pwm = 0; pwm < 2; pwm++) for (let src = 0; src < 3; src++) {
  const key = k.key({ osc, lfo, pwm, src });
  // pulse width has a third source, the mod envelope (CC 47, 55, 63), which the drawn switch doesn't have: only the oscillator is taken from that
  if (k.id === "pw") sentBy.set(`cc${47 + 8 * osc}`, { id: k.id, at: { osc } });
  if (!sentBy.has(key)) sentBy.set(key, { id: k.id, at: k.section === "lfo" ? { lfo } : k.section === "mixer" ? { src } : k.id === "pw" ? { osc, pwm } : { osc } });
}

/** The mixer's one knob for oscillators 1 and 2, as two levels (CC 72 and 73): osc 1 comes in over the first third of its turn, osc 2 joins it over the second,
 *  and osc 1 goes out over the last. Fully left both are silent. Measured on our unit, all 128 positions (28 Dec 2026). */
export function mix12(v: number): [number, number] {
  return [v <= 84 ? Math.min(126, 3 * v) : 3 * (127 - v), Math.max(0, Math.min(126, 3 * (v - 42)))];
}
/** Where that knob would stand for two levels; for levels that it can't set itself, the nearest place. */
export function mixFromLevels(a: number, b: number): number {
  let best = 0, least = Infinity;
  for (let v = 0; v < 128; v++) {
    const [x, y] = mix12(v), far = (x - Math.min(126, a)) ** 2 + (y - Math.min(126, b)) ** 2;
    if (far < least) (least = far), (best = v);
  }
  return best;
}

export interface SwitchDef {
  id: string;
  label: string;
  positions: string[];
  /** per oscillator or per LFO: the selection that picks which one is shown */
  per?: "osc" | "lfo";
  /** what it changes, for the tooltip and the log */
  sends: string;
}
export const SWITCHES: SwitchDef[] = [
  { id: "function", label: "function", positions: ["normal", "shift"], sends: "nothing: shift gives the keys their menus and the knobs their second job" },
  { id: "lfoSelect", label: "lfo select", positions: ["1", "2"], sends: "which LFO the two knobs set" },
  { id: "lfoWave", label: "waveform", positions: ["tri", "saw", "sqr", "s/h"], per: "lfo", sends: "CC 78, packed" },
  { id: "octave", label: "octave", positions: ["-1", "0", "+1", "+2"], per: "osc", sends: "CC 71, packed" },
  { id: "oscWave", label: "waveform", positions: ["saw", "pulse"], per: "osc", sends: "CC 70, packed" },
  { id: "pwmSource", label: "pwm source", positions: ["manual", "lfo2"], sends: "NRPN 26, packed (inferred)" },
  { id: "sync", label: "osc1-2 sync", positions: ["off", "on"], sends: "CC 71, packed" },
  { id: "oscSelect", label: "osc select", positions: ["1", "2", "3"], sends: "which oscillator the knobs above set (NRPN 26, inferred)" },
  { id: "source", label: "source", positions: ["noise", "1*2", "ext"], sends: "which input the level knob sets (NRPN 26, inferred)" },
  { id: "slope", label: "slope", positions: ["12dB", "24dB"], sends: "CC 67, packed" },
];
export const switchById = new Map(SWITCHES.map((s) => [s.id, s]));
/** The place of a switch's position in the model: per oscillator or LFO where it is. */
export const switchKey = (d: SwitchDef, s: Selection) => (d.per === "osc" ? `${d.id}${s.osc}` : d.per === "lfo" ? `${d.id}${s.lfo}` : d.id);

/** Program bytes of the current sound (dump type 00) that the knobs show, by the place they live (research notes: the
 *  knob slot table's program bytes). Bytes 13/21/29 for the PWM depth are inferred. */
export const PROGRAM_BYTES: [Key, number][] = [
  ["cc5", 3], ["cc40", 7], ["cc41", 8], ["cc43", 10], ["cc44", 11], ["cc45", 12], ["cc46", 13],
  ["cc48", 15], ["cc49", 16], ["cc51", 18], ["cc52", 19], ["cc53", 20], ["cc54", 21],
  ["cc56", 23], ["cc57", 24], ["cc59", 26], ["cc60", 27], ["cc61", 28], ["cc62", 29],
  ["cc72", 37], ["cc73", 38], ["cc74", 39], ["cc75", 40], ["cc76", 41], ["cc77", 42],
  ["cc106", 44], ["cc105", 46], ["n11", 47], ["cc102", 51], ["cc107", 52],
  ["cc108", 62], ["cc109", 63], ["cc110", 64], ["cc111", 65], ["cc114", 67], ["cc115", 68], ["cc116", 69], ["cc117", 70],
  ["cc80", 72], ["cc82", 74], ["cc83", 75], ["cc85", 77],
];

/** The factory name of a program (user guide appendix A-1), for banks 1 and 2; banks 3 and 4 hold the owner's own. */
const CATEGORY = ["Bass", "Hard Lead", "Arpeggio", "Dance", "Pad", "Keyboard", "Strings", "Brass", "Organ", "Soft Lead"];
export function factoryName(program: number): string | null {
  const bank = Math.floor(program / 100), tens = Math.floor((program % 100) / 10), digit = program % 10;
  if (bank === 1) return `${CATEGORY[digit]}${tens + 1}`;
  if (bank !== 2) return null;
  const high = tens >= 5, n = (tens % 5) + 1;
  if (digit === 6) return `Trance${high ? n + 5 : n}`;
  if (digit === 8) return high ? `SFX${n}` : `Motion${n}`;
  if (digit === 9) return high ? (tens <= 7 ? `Vocoder${tens - 4}` : tens === 8 ? "Ex Aud Trig" : "Ex Aud to FX") : `FM${n}`;
  return `${CATEGORY[digit]}${high ? n + 15 : n + 10}`;
}

/** The 24-bit rate word the OS sends the DSP for an LFO speed value 0..127 (free-running). */
export function lfoWord(v: number): number {
  const s = Math.max(0, Math.min(127, Math.round(v)));
  const x = 0x4700 + Math.floor((s * 128 * 0xaaab) / 65536);
  const sh = (x >> 10) - 11, m = 0x400 | (x & 0x3ff);
  const e = sh >= 0 ? m * 2 ** sh : Math.floor(m / 2 ** -sh);
  const er1 = 2 * Math.floor((e * (Math.min(s, 32) << 10)) / 65536);
  return Math.floor(er1 / 256);
}
