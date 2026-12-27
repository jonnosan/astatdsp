/** What Jonno will do on the unit (27 Dec 2026): it runs Novation's OS; the install is stopped part-way; the page says that nothing was written, stays quiet
 *  until asked, and then finds Novation's OS still there; the next whole send puts 3.0.05 on. On a unit behind a fake Web MIDI. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoFile, messagesOf, sha256 } from "../src/fwbridge.js";
import { PING, atSEnd, hex, isFw, model, realUnit, setup, sleep, teardown, until } from "./fakes.js";

beforeEach(() => void setup());
afterEach(() => void teardown());

it("stopped part-way: nothing was written, still Novation's OS, and the next whole send completes it", async () => {
  const r = realUnit({ firmware: "stock" }), m = model();
  await m.connect();
  await until(() => m.session?.status.phase === "silent");
  vi.spyOn(m, "gapMs", "get").mockReturnValue(40); // the demo unit's pace, not the 72 s of a real one
  const syx = demoFile(), file = { name: "astat2102.syx", syx, sha: await sha256(syx), chosenSha: "", messages: messagesOf(syx).length, stock: false, demo: false, version: [0x18, 0x05] as [number, number] };
  m.go("Firmware");

  const toSend = () => {
    m.fw = { ...m.fw, file };
    expect(m.fwGo("mode")).toBe(true);
    atSEnd(r.u);
    expect(m.fwGo("send")).toBe(true);
  };
  toSend();
  await sleep(100);
  const n0 = r.sent.length, send = m.sendFile();
  await until(() => m.fw.done >= 40);
  m.cancelSend();
  await send;
  expect([m.fw.result, m.fw.error]).toEqual(["stopped", expect.stringContaining("writes nothing")]);
  expect(m.unitRecord).toMatchObject({ phase: "update-mode" });
  await sleep(1500); // more than a poll's and a ping's time
  expect(r.sent.slice(n0).every((e) => isFw(e.x))).toBe(true);
  expect(r.u.firmware).toBe("stock");

  // straight from the send step: it is back on, ask it
  r.u.switchOff(), r.u.switchOn();
  expect([m.backOn(), m.fw.step]).toEqual([true, "check"]);
  await sleep(300);
  const n1 = r.sent.length;
  expect(r.sent.slice(n0).every((e) => isFw(e.x))).toBe(true); // still quiet
  await m.check();
  expect(hex(r.sent[n1]!.x)).toBe(PING);
  expect(m.fw.result).toBe("stock 11 02");
  expect(m.unitRecord).toBe(null);

  // again, all of it
  expect(m.fwGo("file")).toBe(true);
  toSend();
  await m.sendFile();
  expect([m.fw.result, m.fw.step]).toEqual(["sent", "restart"]);
  await until(() => r.u.boot === "done"); // tn oF: written
  r.u.switchOn(); // it takes effect now
  expect(r.u.firmware).toBe("3.0.05");
  expect(m.backOn()).toBe(true);
  await m.check();
  expect(m.fw.result).toMatch(/OS 3\.0\.05/);
}, 60_000);
