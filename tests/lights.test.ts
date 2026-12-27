/** The lights as Jonno saw them on the A-Station (27 Dec 2026): what the page draws must not depend on the page having asked. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ledLit, lfoLit } from "../src/device.js";
import { model, setup, sleep, teardown, until } from "./fakes.js";

beforeEach(() => void setup());
afterEach(() => (vi.useRealTimers(), teardown()));
const started = async () => {
  const m = model();
  m.startDemo("3.0.05");
  await until(() => m.linked && !!m.panel);
  return m;
};
it("MIDI TX CH is lit in its own mode only, though the port has it lit in every answer", async () => {
  const m = await started();
  expect([m.panel!.mode, (m.panel!.pbdr >> 2) & 1, ledLit(m.panel, 2), ledLit(m.panel, 0)]).toEqual([0, 0, false, true]);
  expect(ledLit({ ...m.panel!, mode: 2 }, 2)).toBe(true);
  expect(ledLit(null, 2)).toBe(false);
});
it("the LFO light flashes", async () => {
  const m = await started(), seen = new Set<boolean>();
  m.unit!.values.set("cc80", 100);
  for (const end = Date.now() + 6000; seen.size < 2 && Date.now() < end; await sleep(40)) seen.add(lfoLit(m.panel));
  expect(seen.size).toBe(2);
}, 10_000);
it("the unit's speed knob sets the other LFO: the page shows that one", async () => {
  const m = await started();
  const hear = (cc: number, v: number) => (m as unknown as { heard(x: Uint8Array): void }).heard(Uint8Array.of(0xb0 | ((m.txChannel ?? m.channel) - 1), cc, v));
  await until(() => m.txChannel !== null);
  expect(m.selection.lfo).toBe(0);
  hear(83, 77);
  expect([m.selection.lfo, m.touched?.value, m.touched?.print]).toEqual([1, 77, "CC 83"]);
  hear(80, 12);
  expect([m.selection.lfo, m.touched?.print]).toEqual([0, "CC 80"]);
});
