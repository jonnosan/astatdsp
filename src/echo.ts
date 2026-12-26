/** A port that hands back what the page sends (a virtual MIDI bus bridged to the unit, a MIDI merge) shows each message twice:
 *  once going out, once coming in. A message that comes in byte for byte the same as one sent within `ms` is an echo: the log
 *  says so, and the page takes nothing from it (a CC the page sent is not "turned on the unit"). Monitor replies can't be mixed
 *  up with requests anyway (their op has 0x40 set), nor dumps with their requests (type 00/03 against 40/43). Each sent message
 *  matches one echo at most. */
export class Echoes {
  private sent: { key: string; at: number }[] = [];
  constructor(private readonly ms = 1500, private readonly now: () => number = () => Date.now()) {}
  out(m: Uint8Array) {
    const t = this.now();
    this.sent = this.sent.filter((s) => t - s.at < this.ms);
    if (this.sent.length > 512) this.sent.shift();
    this.sent.push({ key: keyOf(m), at: t });
  }
  /** Whether `m` is the echo of something sent; if so, that sent message is used up. */
  take(m: Uint8Array): boolean {
    const t = this.now(), k = keyOf(m);
    const i = this.sent.findIndex((s) => s.key === k && t - s.at < this.ms);
    if (i < 0) return false;
    this.sent.splice(i, 1);
    return true;
  }
}
const keyOf = (m: Uint8Array) => (m.length > 64 ? `${m.length}:${Array.from(m.subarray(0, 32)).join(",")}:${Array.from(m.subarray(-16)).join(",")}` : Array.from(m).join(","));
