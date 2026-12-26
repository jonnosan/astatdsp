import { describe, expect, it } from "vitest";
import type { Port } from "../kit/src/core/port.js";
import { NoAnswer, Session } from "../kit/src/core/session.js";
import { OP, cc, dumpData, ping, replyTo, request } from "../src/device.js";
import { Echoes } from "../src/echo.js";
import { describer } from "../src/meaning.js";

/** A virtual bus with nothing behind it: whatever is sent comes straight back, and nothing else. */
function echoingPort(): Port {
  const ears = new Set<(m: Uint8Array) => void>();
  return { name: "echo", send: (m) => setTimeout(() => ears.forEach((e) => e(m.slice())), 1), listen: (f) => (ears.add(f), () => void ears.delete(f)), close() {} };
}

describe("a port that echoes what the page sends", () => {
  it("never takes an echoed request for a reply: the ping goes unanswered", async () => {
    const s = new Session(echoingPort(), ping, 80);
    await expect(s.run(async () => 0)).rejects.toBeInstanceOf(NoAnswer);
  });
  it("no request matches as its own reply, and no dump request as a dump", () => {
    for (const op of [OP.ping, OP.panel, OP.keys, OP.knob, OP.stage, OP.gate, OP.stockDsp]) {
      const m = op === OP.keys ? request(op, 0, [1, 0x53]) : op === OP.knob ? request(op, 0, [1, 2]) : op === OP.stage ? request(op, 0xb400, [1]) : request(op);
      expect(replyTo(op)(m)).toBeUndefined();
    }
    const ask = Uint8Array.from([0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f, 0x40, 0, 0x18, 5, 0, 0, 0xf7]);
    expect(dumpData(ask, 0)).toBeUndefined();
  });
  it("marks echoes in the log, and each sent message matches one echo only", () => {
    let t = 0;
    const e = new Echoes(1500, () => t);
    let echo = false;
    const d = describer(() => echo);
    const m = cc(1, 105, 56);
    e.out(m);
    echo = e.take(m);
    expect(echo).toBe(true);
    expect(d("in", m).text).toMatch(/^echo of the page's own message/);
    expect(e.take(m)).toBe(false); // the unit sending the same CC afterwards is the unit's
    e.out(m);
    t = 2000;
    expect(e.take(m)).toBe(false); // too late to be an echo
  });
});

describe("a reply that equals what the page sent (a sound tried, a program stored)", () => {
  const head = [0xf0, 0, 0x20, 0x29, 1, 0x40, 0x7f];
  const dump = (type: number, x: number) => Uint8Array.from([...head, type, type, 0x11, 2, 3, 45, ...Array.from({ length: 128 }, (_, i) => (i * x) & 0x7f), 0xf7]);
  const ask = (type: number) => Uint8Array.from([...head, type, 1, 0x11, 2, 3, 45, 0xf7]);
  const monPing = Uint8Array.from([...head, 0x08, 0x00, 0, 0, 0, 0, 0, 0, 0xf7]);
  it("is the reply on a port that doesn't echo, and the same bytes again are the unit's too", () => {
    for (const [sent, req] of [[dump(0, 7), ask(0x40)], [dump(1, 9), ask(0x41)]] as const) {
      const e = new Echoes(1500, () => 0);
      e.out(sent);
      e.out(req);
      expect(e.take(sent.slice())).toBe(false);
      expect(e.take(sent.slice())).toBe(false);
    }
  });
  it("on an echoing port: the echo once, then the request's echo, then the reply", () => {
    const e = new Echoes(1500, () => 0);
    const a = dump(0, 7);
    e.out(a);
    expect(e.take(a)).toBe(true);
    e.out(ask(0x40));
    expect(e.take(ask(0x40))).toBe(true);
    expect(e.take(a)).toBe(false);
    expect(e.echoes).toBe(true);
  });
  it("on a port known to echo, an echo that comes after the request went out but before the request's echo is still an echo", () => {
    const e = new Echoes(1500, () => 0);
    e.out(monPing);
    expect(e.take(monPing)).toBe(true); // only the page sends a request: this port echoes
    const a = dump(1, 9);
    e.out(a);
    e.out(ask(0x41));
    expect(e.take(a)).toBe(true);
    expect(e.take(ask(0x41))).toBe(true);
    expect(e.take(a)).toBe(false);
  });
  it("compares whole messages: one byte apart in the middle is not an echo", () => {
    const e = new Echoes(1500, () => 0);
    const a = dump(0, 7), b = a.slice();
    b[70] = (b[70]! + 1) & 0x7f;
    e.out(a);
    expect(e.take(b)).toBe(false);
    expect(e.take(a)).toBe(true);
    expect(e.take(a)).toBe(false); // a type 00 equal to one sent is an echo once only
  });
});
