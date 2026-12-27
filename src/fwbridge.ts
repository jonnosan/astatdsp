/** The page's side of the firmware steps: `src/firmware/` makes and sends the file (written and tested apart: don't change it
 *  here); this adds what the page needs around it.
 *
 *  - `send` for the sender: the bytes go to the chosen output through the tapped port, so the log sees each one (L4), and the
 *    log keeps only its header and the block number (L5, meaning.ts).
 *  - The demo unit's update file: the shape of a real one (a start message, 143 data blocks, an end message), with "DEMO" in
 *    the start message's spare bytes and data of no use to anything. `isDemoFile` finds it, and the page never sends it to a
 *    real unit (W2). */
import type { Port } from "jtx-panel-kit/core/port";
import { HEAD } from "./device.js";
import { checkStock, makeFirmware, sha256 } from "./firmware/make";
import { RESULT_SHA256, STOCK_SHA256 } from "./firmware/recipe";
import { messages } from "./firmware/osfile";
import { sendTimed } from "jtx-panel-kit/install/send";

export { RESULT_SHA256, STOCK_SHA256, checkStock, makeFirmware, sha256 };

/** Sends `syx` to the A-Station's boot loader with the kit's timed sender: its messages one at a time, a fixed gap apart (0.5 s, as our unit was updated;
 *  Novation's own updater used 250 ms), nothing else. What is sent is a copy whose SHA-256 is `sha`. The boot loader writes nothing to flash until the whole
 *  file has passed its checks, so a send that stops part-way changes nothing. After the last message the unit writes for a few seconds ("tn oF" when done):
 *  the page's after-send wait (model.ts) begins there. Returns the number sent; AbortError on cancel; what `port.send` throws is thrown on. */
export async function sendPaced(port: Port, syx: Uint8Array, o: { sha: string; gapMs: number; signal: AbortSignal; onProgress: (sent: number, total: number, msLeft: number) => void }): Promise<number> {
  let thrown: unknown, sent = 0;
  const send = (m: Uint8Array) => {
    try {
      port.send(m);
    } catch (e) {
      thrown = e;
      throw e;
    }
  };
  const total = messagesOf(syx).length;
  const r = await sendTimed({ send, lost: () => null }, syx, {
    allowed: [o.sha], messages: (f) => messages(f).map((m) => Uint8Array.from([0xf0, ...m, 0xf7])), waitMs: (n) => (n < total - 1 ? o.gapMs : 0), firstWritten: Infinity,
  }, { signal: o.signal, progress: (n) => o.onProgress((sent = n), total, (total - n) * o.gapMs) });
  if (r.is === "done") return sent;
  if (r.stopped) throw new DOMException(r.why, "AbortError");
  throw thrown ?? new Error(r.why.replace(/\.$/, ""));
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
