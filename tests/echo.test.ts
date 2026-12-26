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
