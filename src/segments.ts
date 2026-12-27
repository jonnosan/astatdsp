/** The display's two 7-segment digits: bit 0 to 6 = segments a to g, bit 7 = the dot (our device notes, not public: RP3). The page draws the
 *  segment bits it reads, so it needs no font for the unit. This font is our own, for the demo unit and for the log's words; the
 *  unit's own shapes differ in a few letters (it draws N, U, O, R, C, T as lower-case shapes), so the log says "looks like". */
const FONT: Record<string, number> = {
  "0": 0x3f, "1": 0x06, "2": 0x5b, "3": 0x4f, "4": 0x66, "5": 0x6d, "6": 0x7d, "7": 0x07, "8": 0x7f, "9": 0x6f,
  A: 0x77, B: 0x7c, C: 0x58, D: 0x5e, E: 0x79, F: 0x71, G: 0x3d, H: 0x76, I: 0x30, J: 0x1e, L: 0x38, N: 0x54, O: 0x5c,
  P: 0x73, Q: 0x67, R: 0x50, S: 0x6d, T: 0x78, U: 0x1c, Y: 0x6e, "-": 0x40, " ": 0x00,
};
const BACK = new Map<number, string>();
for (const [c, v] of Object.entries(FONT)) if (!BACK.has(v)) BACK.set(v, c);
BACK.set(0x3e, "U");
BACK.set(0x39, "C");

/** Two characters (a "." after one lights its dot) as two segment bytes. */
export function segmentsOf(text: string): [number, number] {
  const out: number[] = [];
  for (const ch of text.toUpperCase()) {
    if (ch === "." && out.length) out[out.length - 1] = (out[out.length - 1] ?? 0) | 0x80;
    else out.push(FONT[ch] ?? 0x40);
  }
  return [out[0] ?? 0, out[1] ?? 0];
}
/** What a segment byte looks like, as a character ("?" for a shape this font hasn't). */
export const charOf = (b: number) => (BACK.get(b & 0x7f) ?? "?") + (b & 0x80 ? "." : "");
