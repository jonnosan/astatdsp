/** A port that hands back what the page sends (a virtual MIDI bus bridged to the unit, a MIDI merge) shows each message twice:
 *  once going out, once coming in. The log says which incoming messages are such echoes, and the page takes nothing from them
 *  (a CC the page sent is not "turned on the unit").
 *
 *  The rule: a message that comes in equal, byte for byte and whole, to one sent within `ms` is that message's echo, and each
 *  sent message is used up by one echo at most. One exception, because a stock dump reply can be the very bytes the page sent
 *  (a sound tried, then request 40: the unit answers with what it was sent; a program stored, then request 41): while a dump
 *  request waits for its reply, a dump of the reply's type that equals something sent before the request is the reply, not an
 *  echo, unless this port is known to echo (seen handing back a request, which the unit never sends) and the request's own
 *  echo has not come back yet (an echo port hands messages back in order: the earlier message's echo, the request's, then the
 *  reply). Either way that sent copy is used up, so the same bytes again are the unit's. Monitor replies can't be mixed up
 *  with requests (their op has 0x40 set). */
export class Echoes {
  private sent: { m: Uint8Array; at: number; seq: number }[] = [];
  /** dump requests sent and not yet answered: the reply's type, when, and whether their own echo came back */
  private asked: { reply: number; at: number; seq: number; echoed: boolean }[] = [];
  private seq = 0;
  /** whether this port hands back what is sent: null until known */
  echoes: boolean | null = null;
  constructor(private readonly ms = 1500, private readonly now: () => number = () => Date.now(), private readonly askMs = 6000) {}
  /** A new port: nothing sent on it yet. */
  reset() {
    this.sent = [];
    this.asked = [];
    this.echoes = null;
  }
  out(m: Uint8Array) {
    const t = this.now(), seq = ++this.seq;
    this.expire(t);
    if (this.sent.length > 512) this.sent.shift();
    this.sent.push({ m: m.slice(), at: t, seq });
    const r = replyType(m);
    if (r !== null) this.asked.push({ reply: r, at: t, seq, echoed: false });
  }
  /** Whether `m` is the echo of something sent; if so, that sent message is used up. */
  take(m: Uint8Array): boolean {
    const t = this.now();
    this.expire(t);
    const i = this.sent.findIndex((s) => same(s.m, m));
    const type = dumpType(m);
    const ask = type === null ? undefined : this.asked.find((a) => a.reply === type);
    const lateEcho = i >= 0 && this.echoes === true && !!ask && !ask.echoed;
    if (ask && (i < 0 || this.sent[i]!.seq < ask.seq) && !lateEcho) {
      // the reply to the request in flight
      if (!ask.echoed && this.echoes === null) this.echoes = false; // answered before its own echo: this port doesn't echo
      this.asked.splice(this.asked.indexOf(ask), 1);
      if (i >= 0) this.sent.splice(i, 1); // its twin sent before is never taken as an echo later
      return false;
    }
    if (i < 0) return false;
    const [s] = this.sent.splice(i, 1);
    if (isRequest(m)) this.echoes = true;
    const own = this.asked.find((a) => a.seq === s!.seq);
    if (own) own.echoed = true;
    return true;
  }
  private expire(t: number) {
    this.sent = this.sent.filter((s) => t - s.at < this.ms);
    this.asked = this.asked.filter((a) => t - a.at < this.askMs);
  }
}

const HEAD = [0xf0, 0x00, 0x20, 0x29, 0x01, 0x40, 0x7f] as const;
const novation = (m: Uint8Array) => m.length > 8 && HEAD.every((b, k) => m[k] === b);
/** A stock dump's type (00 to 03), or null. */
const dumpType = (m: Uint8Array) => (novation(m) && m[7]! <= 3 ? m[7]! : null);
/** A dump request's reply type (requests 40 to 43 are answered with dumps 00 to 03), or null. */
const replyType = (m: Uint8Array) => (novation(m) && m[7]! >= 0x40 && m[7]! <= 0x43 ? m[7]! - 0x40 : null);
/** What only the page sends: a dump request, or a monitor request (08, its op without 0x40). */
const isRequest = (m: Uint8Array) => replyType(m) !== null || (novation(m) && m[7] === 0x08 && m[8]! < 0x40);
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, k) => x === b[k]);
