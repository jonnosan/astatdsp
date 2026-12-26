/** Sound files: the unit's own SysEx, so that other tools read them, and the checks a file must pass before the page sends any
 *  of it (W7). There is no checksum in the A-Station's dumps; the checks are the header, each message's type and length, the
 *  bank and program, 7-bit data and the version bytes.
 *
 *  - The current sound: one type 00 message (142 bytes), as the unit sends it.
 *  - Programs: one type 01 message each (142 bytes), control byte 0 (the unit's own bank dumps use 0 too, so a file sent by
 *    another program doesn't store into a set slot by itself). A bank file holds 100, the all-banks file 400.
 *  - Read too: program pairs (type 02, 270 bytes), which is how the unit's own panel sends a bank. */
import { DUMP_NAMES, PROGRAM_LEN, programFileMessage, readDump, soundMessage, versionName, type Version } from "./device.js";

export interface FileSound {
  /** 100-499, or null for a current-sound dump */
  program: number | null;
  data: Uint8Array;
  version: [number, number];
}
export type FileCheck =
  | { ok: true; name: string; sounds: FileSound[]; banks: number[]; words: string; notes: string[] }
  | { ok: false; name: string; why: string };

const hx = (v: Version) => v.map((b) => b.toString(16).padStart(2, "0")).join(" ");

/** Every message in `bytes`, whole; or what is wrong. */
function messages(bytes: Uint8Array): Uint8Array[] | string {
  const out: Uint8Array[] = [];
  let i = 0;
  while (i < bytes.length) {
    if (bytes[i] !== 0xf0) return out.length ? `stray bytes after message ${out.length}` : "it doesn't start with F0: not a SysEx file";
    const end = bytes.indexOf(0xf7, i);
    if (end < 0) return `message ${out.length + 1} doesn't end (no F7): the file is cut short`;
    out.push(bytes.slice(i, end + 1));
    i = end + 1;
  }
  return out.length ? out : "the file is empty";
}

/** Whether a file fits an A-Station, and the sounds in it. Nothing is sent by this. */
export function checkFile(name: string, bytes: Uint8Array): FileCheck {
  const no = (why: string): FileCheck => ({ ok: false, name, why });
  if (bytes.length > 400 * 142 * 2) return no("it is far bigger than all 400 programs: not an A-Station sound file");
  const ms = messages(bytes);
  if (typeof ms === "string") return no(ms);
  const sounds: FileSound[] = [], notes = new Set<string>();
  let globals = 0;
  for (const [i, m] of ms.entries()) {
    const d = readDump(m);
    if (d === null) return no(`message ${i + 1} is not an A-Station sound (${m[1] === 0 && m[2] === 0x20 && m[3] === 0x29 ? "another Novation device, or an update file" : "another maker's"})`);
    if (typeof d === "string") return no(`message ${i + 1} is ${d}`);
    const vn = versionName(d.version);
    if (!vn) return no(`message ${i + 1} carries version ${hx(d.version)}, which no A-Station OS this page knows uses`);
    if (d.version[0] === 0x08 && d.version[1] <= 7) notes.add(`made by ${vn}: the unit clears its filter overdrive as it takes it, as it does for any sound of OS 1.0.07 or older`);
    if (d.type === 3) {
      globals++;
      continue;
    }
    if (d.type === 0) sounds.push({ program: null, data: d.data, version: d.version });
    else if (d.type === 1) sounds.push({ program: d.program, data: d.data, version: d.version });
    else for (let k = 0; k < 2; k++) sounds.push({ program: (d.program ?? 0) + k, data: d.data.slice(k * PROGRAM_LEN, (k + 1) * PROGRAM_LEN), version: d.version });
  }
  if (!sounds.length) return no(globals ? "it holds the global settings only: this page reads them but doesn't put them back" : "no sounds in it");
  const seen = new Set<number>();
  for (const s of sounds) {
    if (s.program === null) continue;
    if (seen.has(s.program)) return no(`program ${s.program} is in it twice`);
    seen.add(s.program);
  }
  const currents = sounds.filter((s) => s.program === null).length;
  if (currents > 1) return no(`it holds ${currents} current sounds: a current-sound file holds one (not a file this page made or the unit sends)`);
  if (currents && sounds.length > 1) return no("it mixes a current sound with other sounds: not a file this page made or the unit sends");
  if (globals) notes.add("the global settings in it are left alone");
  const banks = [1, 2, 3, 4].filter((b) => Array.from({ length: 100 }, (_, p) => b * 100 + p).every((n) => seen.has(n)));
  const words = sounds.length === 1
    ? sounds[0]?.program === null ? "one sound (a current-sound dump)" : `one program (${sounds[0]?.program})`
    : banks.length === 4 && sounds.length === 400 ? "all 400 programs"
    : banks.length === 1 && sounds.length === 100 ? `one bank: programs ${banks[0]}00 to ${banks[0]}99`
    : `${sounds.length} programs${banks.length ? `, banks ${banks.join(", ")} complete` : ""}`;
  return { ok: true, name, sounds, banks, words, notes: [...notes] };
}
export const describeName = (t: number) => DUMP_NAMES[t] ?? "dump";

/** The file for the current sound: the unit's type 00 message. */
export const soundFile = (data: Uint8Array, v: Version) => soundMessage(data, v);
/** A file of programs, one type 01 message (control 0) each, in order. */
export function programsFile(programs: { program: number; data: Uint8Array; version: Version }[]): Uint8Array {
  const parts = programs.map((p) => programFileMessage(p.program, p.data, p.version));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}
