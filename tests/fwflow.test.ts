/** The Firmware tab's flow on the demo unit, through the model as the page drives it: a real file refused as it is chosen (and
 *  nothing made from it), the demo's own file for each section, a new file clearing the last send's count, and Risks' words
 *  made from tried.ts. Nothing here reaches a MIDI port. */
import { afterEach, describe, expect, it } from "vitest";
import { Model, NEEDS_3005 } from "../src/model.js";
import { FW_TRIALS, TRIALS, fwParts } from "../src/tried.js";

const until = async (ok: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};
let m: Model;
afterEach(() => m?.stop());

describe("the firmware steps on the demo unit", () => {
  it("refuses a real file as it is chosen, in step 4 and in Going back, and makes nothing from it", async () => {
    m = new Model();
    m.startDemo("stock");
    for (const stock of [false, true]) {
      await m.chooseFile("astat2102.syx", new Uint8Array([0xf0, 0x00, 0xf7]), stock);
      expect(m.fw.file).toBeNull();
      expect(m.fw.busy).toBe("");
      expect(m.fw.refused).toEqual({ name: "astat2102.syx", stock });
    }
  });
  it("gives each section its own made-up file, and a new file clears the last send's count", async () => {
    m = new Model();
    m.startDemo("stock");
    m.chooseDemoFile(false);
    await until(() => !!m.fw.file);
    expect(m.fw.file?.stock).toBe(false);
    m.fw = { ...m.fw, done: 145, total: 145, result: "sent" }; // as after a whole send
    m.chooseDemoFile(true);
    await until(() => !!m.fw.file?.stock);
    expect(m.fw.file?.name).toBe("demo astat2102.syx");
    expect([m.fw.done, m.fw.total, m.fw.result, m.fw.refused]).toEqual([0, 0, "", null]);
  });
  it("on a stock unit, Voices says it needs OS 3.0.05", async () => {
    m = new Model();
    m.startDemo("stock");
    await until(() => m.session?.status.phase === "silent", 8000);
    expect(m.dspWhy).toBe(NEEDS_3005);
    expect(m.dspWhy).toMatch(/^Needs OS 3\.0\.05: see the Firmware tab/);
  });
});

describe("Risks agrees with tried.ts", () => {
  it("names install, check and going back as done on a unit, and recovery as not tried", () => {
    expect(FW_TRIALS.every((id) => TRIALS[id])).toBe(true);
    expect(fwParts("unit")).toBe("making OS 3.0.05 from Novation's file in the browser, sending the firmware to the unit in update mode, checking that it took and going back to Novation's OS 2.1.02");
    expect(fwParts("untested")).toBe("recovery when it doesn't start");
  });
});
