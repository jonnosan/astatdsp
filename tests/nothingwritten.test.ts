/** "Nothing was written" is said only while it is true: never after a whole file went out since, from any tab (R14 review,
 *  27 Dec 2026). */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoFile, sha256 } from "../src/fwbridge.js";
import type { Model } from "../src/model.js";
type FakeUnit = ReturnType<typeof realUnit>["u"];
import { fakeLocks, model, realUnit, setup, teardown, until, sleep } from "./fakes.js";
beforeEach(() => void setup());
afterEach(() => void teardown());

/** a 145-message file of ours, paced fast, at step 6 with the unit at SE nd */
async function atSend(m: Model, u: FakeUnit) {
  vi.spyOn(m, "gapMs", "get").mockReturnValue(40);
  const syx = demoFile();
  m.fw = { ...m.fw, file: { name: "x", syx, sha: await sha256(syx), chosenSha: "", messages: 145, stock: false, demo: false, version: [0x18, 0x05] } } as never;
  m.go("Firmware");
  m.fwGo("mode");
  u.switchOnHoldingMode();
  u.pressAudition();
  expect(m.fwGo("send")).toBe(true);
}

it("a send cut by closing the tab, then a whole file from a new tab: no 'switch it off' while it may be writing", async () => {
  const r = realUnit({ firmware: "stock", locks: fakeLocks() }), a = model();
  await a.connect();
  await until(() => a.session?.status.phase === "silent");
  await atSend(a, r.u);
  const s = a.sendFile();
  await until(() => a.fw.done >= 3);
  a.leaving();
  await s;
  const b = model();
  expect((await b.connect()) || (await b.useThisTab())).toBe(true);
  await sleep(300);
  // the record says the unit may be writing: the after-send wait speaks, not the banner that says to switch it off
  expect(b.unitRecord?.phase).toBe("after-send");
  expect(b.fwBrokeOff).toBe(false);
  expect(b.fwBrokeOffWaiting).toBe(true); // the broke-off is still said, without advice to switch off
  r.u.switchOn();
  b.fwGo("restart");
  b.backOn();
  await b.check();
  expect(b.unitRecord).toBe(null);
  await atSend(b, r.u);
  const sending = b.sendFile();
  await until(() => b.fw.done >= 3);
  expect(b.fwBrokeOff).toBe(false); // superseded by this send
  expect(b.fwBrokeOffWaiting).toBe(false);
  await sending;
  expect([b.fw.result, b.fw.step, b.unitRecord?.phase]).toEqual(["sent", "restart", "after-send"]);
  expect(b.fwBrokeOff).toBe(false);
  // still not, once the wait has ended
  await until(() => r.u.boot === "done");
  r.u.switchOn();
  b.backOn();
  await b.check();
  expect(b.fwBrokeOff).toBe(false);
}, 40_000);

it("tab A's 'nothing was written' at step 8 ends when tab B sends the whole file", async () => {
  const r = realUnit({ firmware: "stock", locks: fakeLocks() }), a = model(), b = model();
  await a.connect();
  await until(() => a.session?.status.phase === "silent");
  await atSend(a, r.u);
  const s = a.sendFile();
  await until(() => a.fw.done >= 3);
  a.cancelSend();
  await s;
  r.u.switchOn();
  expect(a.backOn()).toBe(true);
  expect([a.fw.step, a.cutBefore]).toEqual(["check", true]);
  await a.disconnect();
  expect(a.cutBefore).toBe(true); // the record is as it was: still true
  expect((await b.connect()) || (await b.useThisTab())).toBe(true);
  // B: the owner goes back to step 5 and sends the whole file there
  vi.spyOn(b, "gapMs", "get").mockReturnValue(40);
  const syx = demoFile();
  b.fw = { ...b.fw, file: { name: "x", syx, sha: await sha256(syx), chosenSha: "", messages: 145, stock: false, demo: false, version: [0x18, 0x05] } } as never;
  b.fwGo("mode");
  r.u.switchOnHoldingMode();
  r.u.pressAudition();
  expect(b.fwGo("send")).toBe(true);
  await b.sendFile();
  expect([b.fw.result, b.fw.step]).toEqual(["sent", "restart"]);
  expect(a.cutBefore).toBe(false); // the record says after-send
  b.backOn();
  await b.disconnect();
  await a.connect();
  expect(a.fw.step).toBe("check");
  expect(a.cutBefore).toBe(false);
}, 40_000);
