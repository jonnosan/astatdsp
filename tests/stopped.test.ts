/** What Jonno will do on the unit (27 Dec 2026): it runs Novation's OS; the install is stopped part-way; the page says that nothing was written, stays quiet
 *  until asked, and then finds Novation's OS still there; the next whole send puts 3.0.05 on. On a unit behind a fake Web MIDI. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { demoFile, messagesOf, sha256 } from "../src/fwbridge.js";
import { LEAVE_CUT_WHY } from "../src/model.js";
import { PING, atSEnd, fakeLocks, hex, isFw, model, realUnit, setup, sleep, teardown, until } from "./fakes.js";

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
  // what the page says of it is true now: no flash write, and ways out that are there
  expect([m.cut, m.whole, m.stepsWhy]).toEqual([true, false, LEAVE_CUT_WHY]);
  expect(m.session!.busy.why).not.toMatch(/writing its flash/);
  await sleep(1500); // more than a poll's and a ping's time
  expect(r.sent.slice(n0).every((e) => isFw(e.x))).toBe(true);
  expect(r.u.firmware).toBe("stock");

  // straight from the send step: it is back on, ask it
  r.u.switchOff(), r.u.switchOn();
  expect([m.backOn(), m.fw.step, m.cutBefore]).toEqual([true, "check", true]);
  await sleep(300);
  const n1 = r.sent.length;
  expect(r.sent.slice(n0).every((e) => isFw(e.x))).toBe(true); // still quiet
  const asking = m.check();
  await sleep(50);
  expect([m.fwGo("mode"), m.fw.busy]).toEqual([false, "asking"]); // its late end must not fall into a send begun meanwhile
  await m.sendFile();
  expect(m.fw.error).toMatch(/asking the unit/);
  await asking;
  expect(hex(r.sent[n1]!.x)).toBe(PING);
  expect(m.fw.result).toBe("stock 11 02");
  expect(m.unitRecord).toBe(null);

  // again, all of it
  expect(m.fwGo("file")).toBe(true);
  toSend();
  await m.sendFile();
  expect([m.fw.result, m.fw.step, m.whole, m.cut, m.cutBefore]).toEqual(["sent", "restart", true, false, false]);
  await until(() => r.u.boot === "done"); // tn oF: written
  r.u.switchOn(); // it takes effect now
  expect(r.u.firmware).toBe("3.0.05");
  expect(m.backOn()).toBe(true);
  await m.check();
  expect(m.fw.result).toMatch(/OS 3\.0\.05/);
}, 60_000);

it("the port gone and back between two messages ends the send: what was on its way may be lost", async () => {
  const r = realUnit({ firmware: "stock" }), m = model();
  await m.connect();
  await until(() => m.session?.status.phase === "silent");
  vi.spyOn(m, "gapMs", "get").mockReturnValue(40);
  const syx = demoFile();
  m.fw = { ...m.fw, file: { name: "x", syx, sha: await sha256(syx), chosenSha: "", messages: 145, stock: false, demo: false, version: [0x18, 0x05] } };
  m.go("Firmware"), m.fwGo("mode"), atSEnd(r.u), m.fwGo("send");
  const send = m.sendFile();
  await until(() => m.fw.done >= 5);
  const ports = m.ports as unknown as { attach(i: unknown, o: unknown, link: string, back: boolean): void; input: unknown; output: unknown };
  const { input, output } = ports;
  ports.attach(null, null, "unplugged", false);
  ports.attach(input, output, "open", true);
  await send;
  expect([m.fw.result, m.cut, m.fw.done < 10]).toEqual(["failed", true, true]);
  expect(m.fw.error).toMatch(/cut off/);
}, 20_000);
it("what came of a send to your unit isn't shown beside the demo unit, nor its answer taken for yours", async () => {
  const r = realUnit({ firmware: "stock" }), m = model();
  await m.connect();
  await until(() => m.session?.status.phase === "silent");
  vi.spyOn(m, "gapMs", "get").mockReturnValue(40);
  const syx = demoFile();
  m.fw = { ...m.fw, file: { name: "x", syx, sha: await sha256(syx), chosenSha: "", messages: 145, stock: false, demo: false, version: [0x18, 0x05] } };
  m.go("Firmware"), m.fwGo("mode"), atSEnd(r.u), m.fwGo("send");
  const send = m.sendFile();
  await until(() => m.fw.done >= 5);
  m.cancelSend();
  await send;
  await m.disconnect();
  m.startDemo("3.0.05", { force: true });
  expect([m.cut, m.fw.result, m.fw.done, m.unitRecord?.phase]).toEqual([false, "", 0, "update-mode"]);
}, 20_000);

/** To the send step with a file chosen, the unit at SE nd. */
async function atSend(m: ReturnType<typeof model>, u: { switchOnHoldingMode(): void; pressAudition(): void }, demo = false) {
  vi.spyOn(m, "gapMs", "get").mockReturnValue(40);
  const syx = demoFile();
  m.fw = { ...m.fw, file: { name: "x", syx, sha: await sha256(syx), chosenSha: "", messages: 145, stock: false, demo, version: [0x18, 0x05] } };
  m.go("Firmware"), m.fwGo("mode");
  u.switchOnHoldingMode(), u.pressAudition();
  expect(m.fwGo("send")).toBe(true);
}
const stopAt = async (m: ReturnType<typeof model>, n: number) => {
  const send = m.sendFile();
  await until(() => m.fw.done >= n);
  m.cancelSend();
  await send;
};
const quietSaysSafe = (m: ReturnType<typeof model>) => m.cut || m.stepsWhy === LEAVE_CUT_WHY || (!!m.session && !/writing its flash/.test(m.session.busy.why ?? ""));

it("a whole file sent by another tab: the tab whose own send was stopped doesn't go on saying that nothing was written", async () => {
  const r = realUnit({ firmware: "stock", locks: fakeLocks() }), a = model(), b = model();
  await a.connect();
  await until(() => a.session?.status.phase === "silent");
  await atSend(a, r.u);
  await stopAt(a, 3);
  expect(a.cut).toBe(true);
  await a.disconnect();
  expect(await b.connect() || await b.useThisTab()).toBe(true);
  await atSend(b, r.u);
  await b.sendFile();
  expect([b.fw.result, a.cut, a.stepsWhy === LEAVE_CUT_WHY]).toEqual(["sent", false, false]);
  await b.disconnect();
  await a.connect();
  expect([a.unitRecord?.phase, quietSaysSafe(a)]).toEqual(["after-send", false]);
}, 40_000);
it("a stopped send to the demo unit says nothing of your unit, which may be writing", async () => {
  const r = realUnit({ firmware: "stock" }), m = model();
  await m.connect();
  await until(() => m.session?.status.phase === "silent");
  await atSend(m, r.u);
  await m.sendFile();
  expect(m.unitRecord?.phase).toBe("after-send");
  m.startDemo("stock", { force: true });
  await atSend(m, m.unit!, true);
  await stopAt(m, 3);
  expect([m.cut, m.stepsWhy === LEAVE_CUT_WHY]).toEqual([true, false]); // the demo's own
  await m.disconnect();
  expect([m.cut, m.stepsWhy === LEAVE_CUT_WHY, m.fwStepWhy("for-me") === LEAVE_CUT_WHY]).toEqual([false, false, false]);
}, 40_000);
it("left while the unit is asked: nothing stays shut", async () => {
  const r = realUnit({ firmware: "stock" }), m = model();
  await m.connect();
  await until(() => m.session?.status.phase === "silent");
  await atSend(m, r.u);
  await stopAt(m, 3);
  r.u.switchOn();
  m.backOn();
  const asking = m.check();
  await sleep(50);
  await m.disconnect();
  await asking;
  expect(m.fw.busy).toBe("");
  await m.connect();
  expect(m.fwStepWhy("for-me")).toBe("");
}, 20_000);
it("the port fails on the very last message: the unit may have it all, so nothing says that it is safe to switch off", async () => {
  const r = realUnit({ firmware: "stock" }), m = model();
  await m.connect();
  await until(() => m.session?.status.phase === "silent");
  await atSend(m, r.u);
  const p = (m as unknown as { fwPort: { send(x: Uint8Array, at?: number): void } }).fwPort, real = p.send.bind(p);
  let n = 0;
  p.send = (x, at) => { real(x, at); if (++n === 145) throw new Error("InvalidState"); };
  await m.sendFile();
  expect([m.fw.step, m.cut, m.whole, m.unitRecord?.phase]).toEqual(["restart", false, false, "after-send"]);
  expect(m.fw.error).toMatch(/Don't switch it off until it shows tn oF/);
}, 20_000);
