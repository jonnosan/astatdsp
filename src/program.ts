/** The 128 bytes of an A-Station program, as a player reads them: grouped as oscillators, mixer, filter, envelopes, LFOs,
 *  effects, arpeggiator, voice and the wheels, each value in real units where we know them (G1).
 *
 *  Sources: which CC or NRPN each byte answers to is read from OS 2.1.02's own map (our `txmap.py`, not public; the
 *  receive map at 0xA4AE, its inverse at 0xA33A); the meanings are the manual's lists, paraphrased (our device notes, not public: "CCs"), and
 *  the packed bytes' fields its packed-parameter table, as facts. The studio editor set all 68 CC controls on our unit and
 *  each moved the byte this table names (10 Dec 2026). Times and frequencies use params.ts's curves, which were not measured
 *  on the unit: they are shown with "≈". A byte or bit whose meaning nobody has written down says "unknown". */
import { curve, hz, secs } from "./params.js";

export type Group = "Oscillators" | "Mixer" | "Filter" | "Envelopes" | "LFOs" | "Effects" | "Arpeggiator" | "Voice" | "Wheel, aftertouch and breath" | "Panel selections" | "Unknown";
export const GROUPS: Group[] = ["Oscillators", "Mixer", "Filter", "Envelopes", "LFOs", "Effects", "Arpeggiator", "Voice", "Wheel, aftertouch and breath", "Panel selections", "Unknown"];

export interface Field {
  byte: number;
  group: Group;
  label: string;
  /** "CC 105", "NRPN 11", or "" */
  via: string;
  /** a packed field: its lowest bit and width */
  bits?: [number, number];
  say: (v: number) => string;
}

const sgn = (v: number) => (v === 64 ? "0" : v > 64 ? `+${v - 64}` : `−${64 - v}`);
/** A signed amount with a word at the centre: "no vibrato", "+12". */
const around = (word: string) => (v: number) => (v === 64 ? word : sgn(v));
const NO_EFFECT = around("no effect"), NONE = around("none"), VEL = around("none (velocity doesn't change it)");
const OSC_CENTRE = ["", "", "no bend", "no vibrato", "no sweep", "", "none", "none"];
const pct = (v: number) => `${Math.round((100 * v) / 127)} %`;
const pick = (names: string[]) => (v: number) => names[v] ?? `${v} (unknown)`;
const onOff = (v: number) => (v ? "on" : "off");
const semis = (v: number) => `${v - 64 > 0 ? "+" : ""}${Math.max(-12, Math.min(12, v - 64))} semitones`;
const cents = (v: number) => (v === 64 ? "no detune (0 cents)" : `${v - 64 > 0 ? "+" : ""}${Math.max(-50, Math.min(50, v - 64))} cents`);
const free = (what: string, max: number) => (v: number) => (v === 0 ? "free (the rate above)" : v <= max ? `synced, step ${v} of ${max} (${what})` : `${v} (unknown)`);
const WAVES = ["sine", "triangle", "saw", "square / pulse"];
const OCT = ["−1", "0", "+1", "+2"];
const LFO_WAVES = ["triangle", "saw", "square", "sample & hold"];
const SYNC4 = ["off", "left", "centre", "right"];

const F: Field[] = [];
const add = (byte: number, group: Group, label: string, via: string, say: (v: number) => string, bits?: [number, number]) => F.push({ byte, group, label, via, say, ...(bits ? { bits } : {}) });
const cc = (n: number) => `CC ${n}`, nr = (n: number) => `NRPN ${n}`;

// 0: packed: unison, voice mode, filter slope
add(0, "Voice", "unison", cc(67), (v) => (v === 0 ? "off" : `${v + 1} voices a note`), [0, 3]);
add(0, "Voice", "voice mode", cc(67), pick(["mono", "mono, autoglide", "poly 1", "poly 2 (reuses a voice on the same note)"]), [3, 2]);
add(0, "Filter", "slope", cc(67), pick(["12 dB/oct", "24 dB/oct"]), [5, 1]);
add(1, "Voice", "unison detune", cc(68), pct);
add(2, "Oscillators", "drift (random detune)", cc(69), pct);
add(3, "Voice", "portamento", cc(5), (v) => (v === 0 ? "no glide" : `glide ≈ ${secs(curve.porta(v))}`));
add(4, "Voice", "preglide", cc(8), (v) => (v === 64 ? "off" : semis(v)));
for (let o = 0; o < 3; o++) {
  add(5, "Oscillators", `osc ${o + 1} waveform`, cc(70), pick(WAVES), [2 * o, 2]);
  add(6, "Oscillators", `osc ${o + 1} octave`, cc(71), pick(OCT), [2 * o, 2]);
}
add(5, "Voice", "portamento curve", cc(70), pick(["exponential", "linear"]), [6, 1]);
add(6, "Oscillators", "osc 1 → 2 sync", cc(71), onOff, [6, 1]);
const OSC = ["semitone", "cents", "pitch bend amount", "LFO 1 to pitch", "mod env to pitch", "pulse width", "LFO 2 to pulse width", "mod env to pulse width"];
for (let o = 0; o < 3; o++) {
  OSC.forEach((name, i) => add(7 + 8 * o + i, "Oscillators", `osc ${o + 1} ${name}`, cc(40 + 8 * o + i), i === 0 ? semis : i === 1 ? cents : i === 5 ? (v) => (v === 64 ? "50 % (square)" : sgn(v)) : around(OSC_CENTRE[i] ?? "none")));
}
["mod wheel to pitch", "aftertouch to pitch", "breath to pitch", "mod wheel to vibrato (LFO 1)", "aftertouch to vibrato (LFO 1)", "breath to vibrato (LFO 1)"].forEach((n, i) => add(31 + i, "Wheel, aftertouch and breath", n, nr(5 + i), NO_EFFECT));
["osc 1", "osc 2", "osc 3", "noise", "ring mod 1 × 2", "external input"].forEach((n, i) => add(37 + i, "Mixer", n, cc(72 + i), (v) => (v === 0 ? "off" : pct(v))));
add(43, "Filter", "overdrive", cc(104), (v) => (v === 0 ? "none" : pct(v)));
add(44, "Filter", "resonance", cc(106), (v) => (v === 0 ? "none" : pct(v)));
add(45, "Filter", "Q normalise", cc(103), pct);
add(46, "Filter", "frequency", cc(105), (v) => `≈ ${hz(curve.cutoff(v))}`);
add(47, "Filter", "key tracking", nr(11), (v) => (v === 0 ? "none" : v === 127 ? "follows the pitch exactly" : pct(v)));
["mod wheel to frequency", "aftertouch to frequency", "breath to frequency"].forEach((n, i) => add(48 + i, "Wheel, aftertouch and breath", n, nr(12 + i), NO_EFFECT));
add(51, "Filter", "LFO 2 to frequency", cc(102), around("no wobble"));
add(52, "Filter", "mod env to frequency", cc(107), around("no sweep"));
["mod wheel to filter wobble (LFO 2)", "aftertouch to filter wobble (LFO 2)", "breath to filter wobble (LFO 2)"].forEach((n, i) => add(53 + i, "Wheel, aftertouch and breath", n, nr(15 + i), NO_EFFECT));
add(56, "Oscillators", "FM (osc 2 → 3) fixed level", nr(0), pct);
add(57, "Oscillators", "FM envelope depth", nr(1), NONE);
add(58, "Oscillators", "FM envelope velocity", nr(2), VEL);
add(59, "Envelopes", "FM envelope attack", nr(3), (v) => `≈ ${secs(curve.fmAttack(v))}`);
add(60, "Envelopes", "FM envelope decay", nr(4), (v) => `≈ ${secs(curve.time(v))}`);
add(61, "Envelopes", "amp velocity", cc(112), VEL);
add(62, "Envelopes", "amp attack", cc(108), (v) => `≈ ${secs(curve.attack(v))}`);
add(63, "Envelopes", "amp decay", cc(109), (v) => `≈ ${secs(curve.time(v))}`);
add(64, "Envelopes", "amp sustain", cc(110), (v) => (v === 0 ? "silent" : pct(v)));
add(65, "Envelopes", "amp release", cc(111), (v) => `≈ ${secs(curve.time(v))}`);
add(66, "Envelopes", "mod velocity", cc(118), VEL);
add(67, "Envelopes", "mod attack", cc(114), (v) => `≈ ${secs(curve.attack(v))}`);
add(68, "Envelopes", "mod decay", cc(115), (v) => `≈ ${secs(curve.time(v))}`);
add(69, "Envelopes", "mod sustain", cc(116), pct);
add(70, "Envelopes", "mod release", cc(117), (v) => `≈ ${secs(curve.time(v))}`);
add(71, "Unknown", "byte 71", cc(113), (v) => `${v} (the manual leaves it for later; unknown)`);
for (let l = 0; l < 2; l++) {
  add(72 + 3 * l, "LFOs", `LFO ${l + 1} speed`, cc(80 + 3 * l), (v) => (v === 0 ? "stopped (0 Hz)" : hz(curve.lfoHz(v))));  // the OS's own arithmetic (params.ts lfoWord), measured
  add(73 + 3 * l, "LFOs", `LFO ${l + 1} sync`, cc(81 + 3 * l), free("32nd triplet … 12 bars", 34));
  add(74 + 3 * l, "LFOs", `LFO ${l + 1} delay`, cc(82 + 3 * l), (v) => (v === 0 ? "none" : `fades in over ≈ ${secs(curve.lfoDelay(v))}`));
  add(78, "LFOs", `LFO ${l + 1} delay multi`, cc(78), onOff, [l, 1]);
  add(78, "LFOs", `LFO ${l + 1} waveform`, cc(78), pick(LFO_WAVES), [2 + 2 * l, 2]);
  add(79, "LFOs", `LFO ${l + 1} keysync phase shift`, cc(79), onOff, [3 * l, 1]);
  add(79, "LFOs", `LFO ${l + 1} keysync`, cc(79), onOff, [3 * l + 1, 1]);
  add(79, "LFOs", `LFO ${l + 1} lock (all voices in phase)`, cc(79), onOff, [3 * l + 2, 1]);
}
["amp", "mod", "FM"].forEach((e, i) => add(80, "Envelopes", `${e} envelope trigger`, cc(65), pick(["single", "multi"]), [i, 1]));
add(80, "Oscillators", "start phase", cc(65), (v) => (v === 0 ? "free-running" : `${(v - 1) * 24}°`), [3, 4]);
["mod wheel to level", "aftertouch to level", "breath to level"].forEach((n, i) => add(81 + i, "Wheel, aftertouch and breath", n, nr(18 + i), NO_EFFECT));
add(84, "Arpeggiator", "rate", cc(9), (v) => `${v + 64} BPM`);
add(85, "Arpeggiator", "sync", cc(87), (v) => (v === 0 ? "free (the rate)" : v <= 15 ? `synced, step ${v} of 15 (32nd triplet … 1 bar)` : `${v} (unknown)`));
add(86, "Arpeggiator", "gate time", cc(88), (v) => (v >= 100 ? `${v} (ties notes in mono)` : pct(v)));
add(87, "Arpeggiator", "pattern", cc(3), pick(["up", "down", "up/down 1", "up/down 2", "order played", "random"]));
add(88, "Arpeggiator", "octaves", cc(89), (v) => `${v + 1}`, [0, 2]);
add(88, "Arpeggiator", "on", cc(89), onOff, [2, 1]);
add(88, "Arpeggiator", "keysync", cc(89), onOff, [3, 1]);
add(88, "Arpeggiator", "latch", cc(89), onOff, [4, 1]);
add(88, "Arpeggiator", "notes to", cc(89), pick(["the A-Station", "MIDI OUT only", "the A-Station and MIDI OUT", "MIDI OUT, and the held notes played"]), [5, 2]);
add(89, "Effects", "vocoder balance", cc(95), (v) => (v === 0 ? "off" : v === 64 ? "full vocoder" : v === 127 ? "the input alone" : `${v}`));
add(90, "Effects", "vocoder stereo width", cc(14), pct);
add(91, "Effects", "vocoder sibilance level", cc(15), pct);
add(92, "Effects", "EQ filter level", cc(33), (v) => (v === 0 ? "low-pass" : v < 64 ? `low-pass shelf (${sgn(v)})` : v === 64 ? "flat" : v < 127 ? `high-pass shelf (${sgn(v)})` : "high-pass"));
add(93, "Effects", "EQ frequency", cc(34), pct);
add(94, "Effects", "EQ LFO rate", cc(35), (v) => `${v}`);
add(95, "Effects", "EQ LFO sync", cc(36), free("32nd triplet … 12 bars", 34));
add(96, "Effects", "EQ LFO depth", cc(37), pct);
add(97, "Effects", "distortion", cc(90), (v) => (v === 0 ? "off" : pct(v)));
add(98, "Effects", "mod wheel to distortion", cc(16), NO_EFFECT);
add(99, "Effects", "distortion compensation", cc(17), pct);
add(100, "Effects", "delay send", cc(92), (v) => (v === 0 ? "off" : pct(v)));
add(101, "Effects", "mod wheel to delay send", cc(18), pct);
add(102, "Effects", "delay time", cc(19), (v) => `${v}`);
add(103, "Effects", "delay sync", cc(20), free("32nd triplet … 2 bars", 19));
add(104, "Effects", "delay feedback", cc(21), pct);
add(105, "Effects", "delay stereo width", cc(22), pct);
add(106, "Effects", "delay left:right ratio", cc(23), (v) => (v <= 12 ? `choice ${v + 1} of 13` : `${v} (unknown)`));
add(107, "Effects", "reverb send", cc(91), (v) => (v === 0 ? "off" : pct(v)));
add(108, "Effects", "mod wheel to reverb", cc(24), NO_EFFECT);
add(109, "Effects", "reverb decay", cc(25), pct);
add(110, "Effects", "chorus send", cc(93), (v) => (v === 0 ? "off" : pct(v)));
add(111, "Effects", "mod wheel to chorus", cc(26), NO_EFFECT);
add(112, "Effects", "chorus rate", cc(27), (v) => `${v}`);
add(113, "Effects", "chorus sync", cc(28), free("32nd triplet … 12 bars", 34));
add(114, "Effects", "chorus feedback", cc(29), NONE);
add(115, "Effects", "chorus depth", cc(30), pct);
add(116, "Effects", "chorus centre", cc(31), pct);
add(117, "Effects", "pan position", cc(10), (v) => (v === 64 ? "centre" : v < 64 ? `left ${64 - v}` : `right ${v - 64}`));
add(118, "Effects", "auto-pan rate", cc(12), (v) => `${v}`);
add(119, "Effects", "auto-pan sync", cc(13), free("32nd triplet … 12 bars", 34));
add(120, "Effects", "auto-pan depth", cc(94), (v) => (v === 0 ? "off" : pct(v)));
add(121, "Effects", "reverb type", nr(21), pick(["echo chamber", "small room", "small hall", "large room", "large hall", "grand hall"]), [0, 3]);
add(121, "Effects", "chorus or phaser", nr(21), pick(["chorus", "phaser"]), [3, 1]);
add(122, "Effects", "chorus restart (global sync)", nr(22), pick(SYNC4), [0, 2]);
add(122, "Effects", "auto-pan restart (global sync)", nr(22), pick(SYNC4), [2, 2]);
add(122, "Effects", "EQ frequency restart (global sync)", nr(22), pick(["off", "low", "mid", "high"]), [4, 2]);
add(123, "Effects", "vocoder sibilance from", nr(23), pick(["a high-pass of the input", "noise"]), [3, 1]);
add(123, "Effects", "the input triggers the envelopes", nr(23), onOff, [5, 1]);
add(123, "Effects", "the input straight to the effects", nr(23), onOff, [6, 1]);
add(124, "Unknown", "byte 124", nr(24), (v) => `${v} (the manual leaves it for later; unknown)`);
add(125, "Voice", "voice level", cc(119), (v) => `${v} (64 is the usual; measured on our unit: 0 plays as 64, 32 is 30 dB down, 96 and up are silent)`);
add(126, "Unknown", "byte 126", nr(25), (v) => `${v} (the manual leaves it for later; unknown)`);
add(127, "Panel selections", "osc select", nr(26), pick(["osc 1", "osc 2", "osc 3"]), [0, 2]);
add(127, "Panel selections", "mixer source", nr(26), pick(["noise", "ring mod 1 × 2", "external input"]), [2, 2]);
add(127, "Panel selections", "pwm source", nr(26), pick(["pulse width knob", "LFO 2", "mod env"]), [4, 2]);
add(127, "Panel selections", "lfo select", nr(26), pick(["LFO 1", "LFO 2"]), [6, 1]);

export const FIELDS: readonly Field[] = F;
/** The bits of each byte that a field covers; a packed byte's other bits are unknown. */
export const KNOWN_BITS = (() => {
  const m = new Array<number>(128).fill(0);
  for (const f of F) m[f.byte] = (m[f.byte] ?? 0) | (f.bits ? ((1 << f.bits[1]) - 1) << f.bits[0] : 0x7f);
  return m;
})();

export interface Row {
  byte: number;
  label: string;
  via: string;
  raw: number;
  words: string;
  unknown: boolean;
}
/** A program's 128 bytes as rows by group, in the table's order; bits nobody has named, if set, as an "unknown" row. */
export function describe(block: ArrayLike<number>): { group: Group; rows: Row[] }[] {
  const by = new Map<Group, Row[]>(GROUPS.map((g) => [g, []]));
  for (const f of F) {
    const b = block[f.byte] ?? 0, raw = f.bits ? (b >> f.bits[0]) & ((1 << f.bits[1]) - 1) : b;
    by.get(f.group)?.push({ byte: f.byte, label: f.label, via: f.via, raw, words: f.say(raw), unknown: f.group === "Unknown" });
  }
  for (let i = 0; i < 128; i++) {
    const extra = (block[i] ?? 0) & ~(KNOWN_BITS[i] ?? 0) & 0x7f;
    if (extra) by.get("Unknown")?.push({ byte: i, label: `byte ${i}, bits not named`, via: "", raw: extra, words: `set: ${extra.toString(2).padStart(7, "0")} (unknown)`, unknown: true });
  }
  return GROUPS.map((group) => ({ group, rows: by.get(group) ?? [] })).filter((g) => g.rows.length);
}
