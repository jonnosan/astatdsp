/** Every message in words, for the MIDI log (L1): the monitor's ops and their replies and refusals, the stock dumps, notes,
 *  controllers with the A-Station's name for each, NRPNs, real-time messages. Anything else says "unknown", never nothing.
 *
 *  - Reading the panel (op 07 and its reply) is regular polling (L2): counted, listed only when asked.
 *  - A run of DSP staging blocks (0D) is a group: one counting line, by size, not contents (L5).
 *  - A dump's data and staging blocks are hidden after their header. */
import type { Describe, Meaning } from "../kit/src/core/log.js";
import { DUMP, HEAD, MON, OP, PANEL_BYTES, REFUSALS, buildOf, u7, unNibble } from "./device.js";
import { KNOBS, SWITCHES } from "./params.js";
import { charOf } from "./segments.js";
import { MODES, keyName } from "./unit.js";

const hx = (n: number, w = 2) => (n >>> 0).toString(16).toUpperCase().padStart(w, "0");
const NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export const noteName = (n: number) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;
export const GROUPS = { stage: "DSP program blocks into the staging RAM", clock: "MIDI clock", firmware: "firmware to the boot loader" } as const;

/** The A-Station's name for a controller (the manual's list), with the knob that sends it where there is one. */
const CC_NAMES: Record<number, string> = {
  1: "mod wheel", 2: "breath", 3: "arp pattern", 5: "portamento time", 6: "NRPN value", 7: "volume", 8: "preglide", 9: "arp rate", 10: "pan position",
  12: "pan rate", 13: "pan rate, synced", 14: "vocoder stereo width", 15: "vocoder sibilance level", 16: "mod wheel to distortion", 17: "distortion compensation",
  18: "mod wheel to delay send", 19: "delay time", 20: "delay time, synced", 21: "delay feedback", 22: "delay stereo width", 23: "delay L:R ratio",
  24: "mod wheel to reverb", 25: "reverb decay", 26: "mod wheel to chorus", 27: "chorus rate", 28: "chorus rate, synced", 29: "chorus feedback",
  30: "chorus mod depth", 31: "chorus centre", 32: "bank select", 33: "output EQ level", 34: "EQ frequency", 35: "EQ LFO rate", 36: "EQ LFO rate, synced",
  37: "EQ LFO depth", 64: "sustain / arp latch", 65: "envelope trigger and osc phase (packed)", 67: "unison, voice mode, filter slope (packed)",
  68: "unison detune", 69: "oscillator drift", 70: "oscillator waveforms (packed)", 71: "octaves and sync (packed)", 72: "osc 1 level", 73: "osc 2 level",
  74: "osc 3 level", 75: "noise level", 76: "ring mod level", 77: "external input level", 78: "LFO waveforms (packed)", 79: "LFO keysync, lock, phase (packed)",
  80: "LFO 1 speed", 81: "LFO 1 speed, synced", 82: "LFO 1 delay", 83: "LFO 2 speed", 84: "LFO 2 speed, synced", 85: "LFO 2 delay", 87: "arp sync",
  88: "arp gate time", 89: "arpeggiator (packed)", 90: "distortion level", 91: "reverb send", 92: "delay send", 93: "chorus send", 94: "pan mod depth",
  95: "vocoder balance", 98: "NRPN number", 102: "filter LFO 2 depth", 103: "filter Q normalise", 104: "filter overdrive", 105: "filter frequency",
  106: "filter resonance", 107: "filter mod env depth", 108: "amp attack", 109: "amp decay", 110: "amp sustain", 111: "amp release",
  112: "amp env velocity", 114: "mod attack", 115: "mod decay", 116: "mod sustain", 117: "mod release", 118: "mod env velocity", 119: "voice level",
  120: "all sound off", 121: "reset controllers", 122: "local control", 123: "all notes off",
};
for (let o = 0; o < 3; o++) {
  const names = ["semitone", "detune", "bend amount", "LFO 1 to pitch", "mod env to pitch", "pulse width", "LFO 2 to PWM", "mod env to PWM"];
  names.forEach((n, i) => (CC_NAMES[40 + 8 * o + i] = `osc ${o + 1} ${n}`));
}
export const ccName = (n: number) => CC_NAMES[n] ?? (n >= 124 ? "all notes off" : "");
const NRPN_NAMES: Record<number, string> = { 11: "filter key track", 26: "switches (packed, inferred)", 32: "MIDI Rx channel", 33: "MIDI Tx channel", 38: "clock source", 40: "master tune" };

const slotName = (slot: number) => KNOBS.find((k) => k.slot === slot)?.label;

/** The display and lights of a panel reply, in words. */
export function panelWords(d: Uint8Array) {
  const a = d[12] ?? 0, b = d[13] ?? 0, pb = d[26] ?? 0xff;
  const lit = MODES.filter((_, i) => !((pb >> i) & 1));
  if (!((pb >> 6) & 1)) lit.push("FUNCTION" as never);
  return `the display shows "${charOf(a | ((d[10] ?? 0) & 0x80))}${charOf(b | ((d[11] ?? 0) & 0x80))}", lit: ${lit.join(", ") || "none"}`;
}

function monitor(dir: "in" | "out", m: Uint8Array): Meaning {
  const op = m[8] ?? 0;
  if (dir === "out" || op < 0x40) {
    const addr = u7(m, 9, 4), n = u7(m, 13, 2), p = unNibble(m.subarray(15, -1), 0, Math.floor((m.length - 16) / 2));
    switch (op) {
      case OP.ping: return { text: "ping: is our firmware there, and which build?" };
      case OP.peek: return { text: `peek ${n} bytes at ${hx(addr, 6)}` };
      case OP.play: return { text: "start the demo song" };
      case OP.stop: return { text: "stop the demo song" };
      case OP.keys: {
        const words = [];
        for (let i = 0; i + 1 < p.length; i += 2) words.push(`${keyName(p[i + 1] ?? 0)} ${p[i] ? "pressed" : "let go"}`);
        return { text: `keys: ${words.join(", ") || "none"}` };
      }
      case OP.panel: return { text: "read the display and the lights", poll: true };
      case OP.knob: return { text: `turn knob ${slotName(p[0] ?? -1) ?? `slot ${p[0]}`} to ${p[1]}` };
      case OP.load: return { text: `load the DSP program staged at ${hx(addr, 4)}, ${n.toLocaleString("en")} bytes, nonce ${hx(((p[0] ?? 0) << 8) | (p[1] ?? 0), 4)}: reset the DSP and start it` };
      case OP.dspWrite: return { text: "write DSP memory (a developer op; this page never sends it)" };
      case OP.dspRead: return { text: "read DSP memory (a developer op; this page never sends it)" };
      case OP.stockDsp: return { text: "back to the stock DSP program and the current sound (closes the gate first if it is open)" };
      case OP.stage: return { text: `${n} bytes at ${hx(addr, 4)}, ${(addr - 0xb400 + n).toLocaleString("en")} bytes staged so far`, group: GROUPS.stage, hidden: 15 };
      case OP.gate: return { text: addr === 1 ? "open the gate: the panel, keys and MIDI play our DSP program" : addr === 0 ? "close the gate: our DSP program alone again" : `gate, address ${addr} (unknown)` };
      case OP.poke: return { text: `poke ${n} bytes at ${hx(addr, 6)} (this page never sends it)`, hidden: 15 };
      case OP.call: return { text: `call ${hx(addr, 6)} (this page never sends it)` };
      default: return { text: `monitor op ${hx(op)} (unknown)` };
    }
  }
  const b = m.subarray(9, -1);
  switch (op) {
    case 0x40: {
      const v: [number, number] = [b[0] ?? 0, b[1] ?? 0];
      return { text: `ping reply: ${buildOf(v)?.name ?? `a build this page doesn't know (${hx(v[0])} ${hx(v[1])})`}` };
    }
    case 0x41: return { text: `peek reply, ${u7(b, 4, 2)} bytes from ${hx(u7(b, 0, 4), 6)}`, hidden: 15 };
    case 0x44: return { text: "the demo song starts" };
    case 0x45: return { text: b[0] ? "the demo song stopped" : "stop: it wasn't playing" };
    case 0x46: return { text: `the unit took ${b[0]} key event${b[0] === 1 ? "" : "s"}` };
    case 0x47: return b.length === 2 * PANEL_BYTES ? { text: panelWords(unNibble(b, 0, PANEL_BYTES)), poll: true } : { text: "panel reply, wrong length (unknown)" };
    case 0x48: return { text: "the knob reading was taken" };
    case 0x49: return { text: "the DSP program is loaded and running" };
    case 0x4c: return { text: "the stock DSP program is back" };
    case 0x4d: return { text: `staged, sum ${hx(b[0] ?? 0)}`, group: GROUPS.stage };
    case 0x4e: return { text: "the gate is set" };
    case 0x7f: return { text: `refused op ${hx(b[0] ?? 0)}: ${REFUSALS[b[1] ?? 0] ?? `code ${b[1]} (unknown)`}` };
    default: return { text: `monitor reply ${hx(op)} (unknown)` };
  }
}

/** @param echo whether the message coming in now is the port handing back one the page sent (echo.ts) */
export function describer(echo: () => boolean = () => false): Describe {
  const plain = words(echo);
  return (dir, m) => {
    if (dir !== "in" || !echo()) return plain(dir, m);
    const d = plain("out", m);
    return { ...d, text: `echo of the page's own message (the port hands it back): ${d.text}`, poll: d.poll ?? false };
  };
}

function words(_echo: () => boolean): Describe {
  const nrpnAt: Record<string, number | null> = { in: null, out: null };
  let blocks = 0;
  return (dir, m) => {
    const s = m[0] ?? 0;
    if (s === 0xf0) {
      if (m[m.length - 1] !== 0xf7) return { text: `part of a SysEx, ${m.length} bytes (unknown)`, hidden: 8 };
      if (!HEAD.every((h, i) => m[i] === h)) return { text: `SysEx, maker ${hx(m[1] ?? 0)}, ${m.length} bytes (unknown)`, hidden: 8 };
      const type = m[7] ?? -1;
      if (type === MON) return monitor(dir, m);
      if (type === DUMP.askSound) return { text: "ask for the current sound (stock dump request)" };
      if (type === DUMP.askGlobals) return { text: "ask for the global settings (stock dump request)" };
      if (type === DUMP.sound) return { text: `the current sound, ${m.length} bytes`, hidden: 13 };
      if (type === DUMP.globals) return { text: `the global settings, ${m.length} bytes`, hidden: 13 };
      if (type === DUMP.program || type === DUMP.pair) return { text: `a stored program dump, ${m.length} bytes`, hidden: 13 };
      if (type === 0x7f) {
        blocks = u7(m, 13, 2) + 2;
        return { text: `firmware block 1 of ${blocks} (start, version ${hx(m[9] ?? 0)} ${hx(m[10] ?? 0)}), ${m.length} bytes`, group: GROUPS.firmware, hidden: 13 };
      }
      if (type === 0x7e) return { text: `firmware block ${u7(m, 13, 2) + 2} of ${blocks || "?"}, ${m.length} bytes`, group: GROUPS.firmware, hidden: 13 };
      if (type === 0x7d) return { text: `firmware block ${blocks || "?"} of ${blocks || "?"} (end), ${m.length} bytes`, group: GROUPS.firmware, hidden: 13 };
      return { text: `A-Station SysEx type ${hx(type)}, ${m.length} bytes (unknown)`, hidden: 13 };
    }
    if (s === 0xf8) return { text: "clock", group: GROUPS.clock };
    if (s === 0xfa) return { text: "start" };
    if (s === 0xfb) return { text: "continue" };
    if (s === 0xfc) return { text: "stop" };
    if (s === 0xfe) return { text: "active sensing", poll: true };
    const ch = (s & 15) + 1, kind = s & 0xf0, d1 = m[1] ?? 0, d2 = m[2] ?? 0;
    const from = dir === "in" ? " (from the unit's panel)" : "";
    if (kind === 0x90 && d2 > 0) return { text: `note on ${noteName(d1)}, velocity ${d2}, channel ${ch}` };
    if (kind === 0x80 || kind === 0x90) return { text: `note off ${noteName(d1)}, channel ${ch}` };
    if (kind === 0xb0) {
      if (d1 === 98) {
        nrpnAt[dir] = d2;
        return { text: `NRPN number ${d2}${NRPN_NAMES[d2] ? ` (${NRPN_NAMES[d2]})` : ""}, channel ${ch}` };
      }
      if (d1 === 6 && nrpnAt[dir] !== null) return { text: `NRPN ${nrpnAt[dir]}${NRPN_NAMES[nrpnAt[dir] ?? -1] ? ` (${NRPN_NAMES[nrpnAt[dir] ?? -1]})` : ""} = ${d2}, channel ${ch}${from}` };
      const name = ccName(d1);
      return { text: `CC ${d1}${name ? ` ${name}` : " (unknown to the A-Station)"} = ${d2}, channel ${ch}${from}` };
    }
    if (kind === 0xc0) return { text: `program change ${d1}, channel ${ch}` };
    if (kind === 0xe0) return { text: `pitch bend, channel ${ch}` };
    if (kind === 0xd0) return { text: `aftertouch ${d1}, channel ${ch}` };
    return { text: `${hx(s)}, ${m.length} bytes (unknown)` };
  };
}
export { SWITCHES };
