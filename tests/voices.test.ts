/** The Voices tab's flow on the demo unit, through the model as the page drives it: brass1 loaded, a refusal (the DSP not
 *  answering, 07), and back to the stock sound. Real timers: the demo unit answers about every 5 ms. */
import { afterEach, describe, expect, it } from "vitest";
import { Model } from "../src/model.js";

const until = async (ok: () => boolean, ms = 5000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
};
let m: Model;
afterEach(() => m?.stop());

describe("Voices (DSP) on the demo unit", () => {
  it("loads brass1 in 128-byte pieces, then op 09 and op 0E, and goes back to stock", async () => {
    m = new Model();
    m.startDemo();
    await until(() => m.linked && m.log.entries.some((e) => e.text.startsWith("the current sound"))); // the reads at connection done
    expect(m.dspWhy).toBe("");
    expect(m.dsp.running).toBe("unknown"); // after a connection the page can't know
    const sent: Uint8Array[] = [];
    const send = m.session!.port.send.bind(m.session!.port);
    m.session!.port.send = (x: Uint8Array) => (x[7] === 8 && x[8] !== 7 && sent.push(x.slice()), send(x));
    await m.loadBrass1();
    expect(m.dsp.error).toBe("");
    expect(m.dsp.running).toBe("brass1");
    expect(m.unit?.dsp).toBe("open");
    expect(m.unit?.dspProgram).toBe("brass1");
    const ops = sent.map((x) => x[8]);
    expect(ops.filter((o) => o === 0x0d).length).toBe(Math.ceil(4868 / 128));
    expect(ops.slice(-2)).toEqual([0x09, 0x0e]);
    expect(m.dsp.done).toBe(m.dsp.total);
    // the log: the staging as one counting line (both ways), then op 09 and op 0E in words
    const lines = m.log.entries.filter((e) => e.group === "DSP program blocks into the staging RAM");
    expect(lines.length).toBe(1);
    expect(lines[0]?.count).toBe(2 * ops.filter((o) => o === 0x0d).length);
    expect(m.log.entries.some((e) => /load the DSP program staged at B400, 4,868 bytes/.test(e.text))).toBe(true);
    expect(m.log.entries.some((e) => /open the gate/.test(e.text))).toBe(true);
    await m.backToStock();
    expect(m.dsp.running).toBe("stock");
    expect(m.unit?.dsp).toBe("stock");
    await m.backToStock();
    expect(m.dsp.result).toMatch(/runs already/);
  }, 20000);
  it("says the unit is safe when the DSP doesn't answer the load (07), and Back to stock brings it back", async () => {
    m = new Model();
    m.startDemo();
    await until(() => m.linked);
    m.unit!.dspSilent = true;
    await m.loadBrass1();
    expect(m.dsp.error).toMatch(/did not load it: the DSP did not answer/);
    expect(m.dsp.safe).toBe(true);
    expect(m.dsp.running).toBe("none");
    expect(m.unit?.dsp).toBe("dead");
    await m.backToStock();
    expect(m.dsp.error).toBe("");
    expect(m.dsp.running).toBe("stock");
  }, 20000);
  it("offers nothing on 3.0.04 or 3.0.03, and says why", async () => {
    for (const fw of ["3.0.04", "3.0.03"] as const) {
      m = new Model();
      m.startDemo(fw);
      await until(() => m.linked);
      expect(m.dspWhy).toMatch(/needs OS 3\.0\.05/);
      await m.loadBrass1();
      expect(m.unit?.dsp).toBe("stock");
      m.stop();
    }
  }, 20000);
});
