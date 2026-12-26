/** The page's side of the firmware steps: `src/firmware/` makes and sends the file (written and tested apart: don't change it
 *  here); this adds what the page needs around it.
 *
 *  - `send` for the sender: the bytes go to the chosen output through the tapped port, so the log sees each one (L4), and the
 *    log keeps only its header and the block number (L5, meaning.ts).
 *  - The demo unit's update file: the shape of a real one (a start message, 143 data blocks, an end message), with "DEMO" in
 *    the start message's spare bytes and data of no use to anything. `isDemoFile` finds it, and the page never sends it to a
 *    real unit (W2). */
import type { Port } from "../kit/src/core/port.js";
import { sleep } from "../kit/src/core/timer.js";
import { HEAD } from "./device.js";
import { checkStock, makeFirmware, sha256 } from "./firmware/make";
import { RESULT_SHA256, STOCK_SHA256 } from "./firmware/recipe";
import { sendFirmware } from "./firmware/send";

export { RESULT_SHA256, STOCK_SHA256, checkStock, makeFirmware, sha256 };

/** Sends `syx` paced, keeping time in a hidden tab (the kit's worker timers). Returns the number sent; AbortError on cancel. */
export function sendPaced(port: Port, syx: Uint8Array, o: { gapMs: number; signal: AbortSignal; onProgress: (sent: number, total: number, msLeft: number) => void }) {
  return sendFirmware((m) => port.send(m), syx, { ...o, sleep: (ms) => sleep(ms) });
}

/** The messages of a .syx file, F0 to F7 each. */
export function messagesOf(syx: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = [];
  let at = -1;
  for (let i = 0; i < syx.length; i++) {
    if (syx[i] === 0xf0) at = i;
    else if (syx[i] === 0xf7 && at >= 0) (out.push(syx.subarray(at, i + 1)), (at = -1));
  }
  return out;
}

const DEMO = [0x44, 0x45, 0x4d, 0x4f];
const v14 = (n: number) => [n & 0x7f, (n >> 7) & 0x7f];
/** A made-up update file for the demo unit: `blocks` data blocks, version bytes `ver`. */
export function demoFile(ver: readonly [number, number] = [0x18, 0x05], blocks = 143): Uint8Array {
  const head = (type: number) => [...HEAD, 0x7f, type, 0x00, ver[0], ver[1], 0x00, 0x00];
  const msgs: number[][] = [[...head(0x7f), ...v14(blocks), 0, 0, 0, 0, 0, ...DEMO, 0, 0, 0, 0, 0, 0, 0xf7]];
  for (let b = 0; b < blocks; b++) msgs.push([...head(0x7e), ...v14(b), 32, ...Array.from({ length: 256 }, (_, i) => (i * 7 + b) & 0x7f), 0, 0, 0, 0, 0, 0, 0, 0xf7]);
  msgs.push([...head(0x7d), 0, 0, 0, 0, 0, ...Array(10).fill(0), 0xf7]);
  return Uint8Array.from(msgs.flat());
}
export const isDemoFile = (syx: Uint8Array) => {
  const first = messagesOf(syx)[0];
  return !!first && first[7] === 0x7f && DEMO.every((b, i) => first[20 + i] === b);
};
/** The version bytes an update file carries, from its first message. */
export const fileVersion = (syx: Uint8Array): [number, number] | null => {
  const first = messagesOf(syx)[0];
  return first && first.length > 11 && HEAD.every((b, i) => first[i] === b) ? [first[9] ?? 0, first[10] ?? 0] : null;
};
