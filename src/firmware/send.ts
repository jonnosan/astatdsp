// Send an OS update file to the A-Station's boot loader: its messages one at a time, a fixed gap apart (0.5 s, as
// our sender on the studio's unit; Novation's own updater used 250 ms), nothing else. The boot loader writes nothing
// to flash until the whole file has passed its checks, so a send that stops part-way changes nothing: power off,
// hold SELECT (mode) at power-on, and send it all again. After the last message the unit writes for a few seconds (it shows
// "tn oF" when done on our unit): it must not be powered off before.

import { messages } from "./osfile";

export interface SendOptions {
  gapMs?: number;
  signal?: AbortSignal;
  onProgress?: (sent: number, total: number, msLeft: number) => void;
  /** wait that keeps time in a hidden tab (the kit's worker timer); defaults to setTimeout */
  sleep?: (ms: number) => Promise<void>;
}

export type Sender = (message: Uint8Array) => void | Promise<void>;

/** Returns the number sent; throws on abort or a failed send, after which the unit has written nothing. */
export async function sendFirmware(send: Sender, syx: Uint8Array, o: SendOptions = {}): Promise<number> {
  const gap = o.gapMs ?? 500;
  const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const msgs = messages(syx).map((m) => Uint8Array.from([0xf0, ...m, 0xf7]));
  for (let k = 0; k < msgs.length; k++) {
    if (o.signal?.aborted) throw new DOMException("stopped before message " + (k + 1), "AbortError");
    await send(msgs[k]!);
    o.onProgress?.(k + 1, msgs.length, (msgs.length - k - 1) * gap);
    if (k < msgs.length - 1) await sleep(gap);
  }
  return msgs.length;
}
