/** What a run on our unit found on 28 Dec 2026: the semitone and detune knobs' own scale, and a knob that follows a switch which the page can't see. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KNOBS, curve, mix12, mixFromLevels, sentBy } from "../src/params.js";
import { model, realUnit, setup, sleep, teardown, until } from "./fakes.js";
beforeEach(() => setup());
afterEach(teardown);
const knob = (id: string) => KNOBS.find((k) => k.id === id)!;
const connected = async () => {
  const { u: unit } = realUnit(), m = model();
  await m.connect();
  await until(() => m.linked && m.valueOf(knob("semitone")) !== null);
  return { unit, m };
};
describe("semitone and detune", () => {
  it("every value has a place on the unit's own knob that gives it back", () => {
    for (const [id, lo, hi, say] of [["semitone", 52, 76, "+12 semitones"], ["detune", 14, 114, "+50 cents"]] as const) {
      const p = knob(id).part!;
      expect([p.lo, p.hi, knob(id).say(hi)]).toEqual([lo, hi, say]);
      for (let v = lo; v <= hi; v++) expect(p.value(p.at(v)), `${id} ${v}`).toBe(v);
    }
    // as measured
    expect([27, 100].map((x) => knob("semitone").part!.value(x))).toEqual([57, 71]);
    expect([0, 27, 82, 93, 100, 111, 127].map((x) => knob("detune").part!.value(x))).toEqual([14, 35, 78, 87, 93, 101, 114]);
    expect(curve.cents(14)).toBe(-50);
  });
  it("what the page says is what the unit then has, and reads back as", async () => {
    const { unit, m } = await connected();
    for (const [id, v, words] of [["semitone", 71, "+7 semitones"], ["semitone", 127, "+12 semitones"], ["detune", 14, "-50 cents"], ["detune", 93, "+29 cents"]] as const) {
      const k = knob(id);
      m.turn(k, v);
      await m.session!.idle();
      await sleep(30);
      expect(k.say(m.valueOf(k)!)).toBe(words);
      expect(unit.values.get(k.key(unit.selection)), `${id} ${v}`).toBe(m.valueOf(k));
    }
  });
});
describe("a knob that follows a switch", () => {
  it("the unit's report says how the switch stands, and what the page took it for goes back", async () => {
    const { unit, m } = await connected();
    unit.switches.set("pwmSource", 1); unit.switches.set("source", 2); unit.switches.set("oscSelect", 1); // nobody tells the page
    const before = ["cc45", "cc75", "cc41"].map((c) => m.values.get(c));
    for (const id of ["pw", "level", "detune"]) { m.turn(knob(id), 80); m.turn(knob(id), 90); }
    await m.session!.idle();
    await sleep(60);
    expect(m.selection).toMatchObject({ osc: 1, pwm: 1, src: 2 });
    expect(["cc45", "cc75", "cc41"].map((c) => m.values.get(c))).toEqual(before);
    expect(["cc54", "cc77", "cc49"].map((c) => m.values.get(c))).toEqual([90, 90, 90]);
    expect(knob("level").print(m.selection)).toBe("CC 77");
  });
  it("each such CC belongs to one knob", () => {
    expect(sentBy.get("cc55")).toEqual({ id: "pw", at: { osc: 1 } }); // pulse width by the mod envelope
    expect([sentBy.get("cc46"), sentBy.get("cc76"), sentBy.get("cc83"), sentBy.get("cc57"), sentBy.get("cc105")]).toEqual([{ id: "pw", at: { osc: 0, pwm: 1 } }, { id: "level", at: { src: 1 } }, { id: "lfoSpeed", at: { lfo: 1 } }, { id: "detune", at: { osc: 2 } }, undefined]);
  });
});
describe("the mix of oscillators 1 and 2", () => {
  it("as measured on the unit; and a sound's two levels give the knob's place back", () => {
    expect([0, 1, 41, 42, 43, 84, 85, 86, 100, 126, 127].map(mix12)).toEqual([[0, 0], [3, 0], [123, 0], [126, 0], [126, 3], [126, 126], [126, 126], [123, 126], [81, 126], [3, 126], [0, 126]]);
    expect(knob("mix12").say(0)).toBe("osc 1 off, osc 2 off");
    for (let v = 0; v < 128; v++) expect(mixFromLevels(...mix12(v))).toBe(v === 85 ? 84 : v);
    expect(mixFromLevels(127, 127)).toBe(84);
  });
});
describe("another program chosen on the unit", () => {
  it("the knobs on Play follow, also when they weren't in sight then; nothing but the two questions goes out", async () => {
    const { unit, m } = await connected(), now = () => KNOBS.filter((k) => k.id !== "volume").map((k) => m.valueOf(k)), has = () => KNOBS.filter((k) => k.id !== "volume").map((k) => unit.values.get(k.key(m.selection)) ?? null);
    m.go("Play");
    const first = now();
    unit.choose(301);
    await until(() => now().join() !== first.join());
    expect(now()).toEqual(has());
    m.go("MIDI log");
    const second = now();
    unit.choose(302);
    await sleep(500);
    expect(now()).toEqual(second); // nobody looks, nothing is asked
    m.go("Play");
    await until(() => now().join() !== second.join());
    expect(now()).toEqual(has());
  });
  it("a knob turned just before doesn't bring the last program's value back", async () => {
    const { unit, m } = await connected();
    m.go("Play");
    unit.switches.set("source", 1);
    m.turn(knob("level"), 90);
    unit.choose(301);
    await sleep(600);
    expect(m.values.get("cc75")).toBe(unit.values.get("cc75"));
  });
});
describe("what a review found in the first version of this", () => {
  const cc = (u: unknown, n: number, v: number) => (u as { emit(x: Uint8Array): void }).emit(Uint8Array.from([0xb0, n, v]));
  it("a right guess is settled by the unit's report: moving the switch later takes nothing back", async () => {
    const { unit, m } = await connected();
    m.turn(knob("detune"), 90);
    await sleep(600);
    unit.switches.set("oscSelect", 1);
    unit.turn("detune", 40);
    await sleep(50);
    expect([m.values.get("cc41"), m.values.get("cc49")]).toEqual([90, unit.values.get("cc49")]);
    expect(m.selection.osc).toBe(1);
  });
  it("the mix knob goes on past its middle in single steps; a late report of an older place doesn't pull it back", async () => {
    const { unit, m } = await connected(), k = knob("mix12"), seen: number[] = [];
    m.turn(k, 82);
    for (let i = 0; i < 5; i++) { m.turn(k, m.valueOf(k)! + 1); await sleep(500); seen.push(m.valueOf(k)!); }
    expect(seen).toEqual([83, 84, 85, 86, 87]);
    m.turn(k, 100);
    const [a, b] = mix12(60);
    cc(unit, 72, a); cc(unit, 73, b);
    expect(m.valueOf(k)).toBe(100);
  });
  it("two levels that the knob can't make are said as they are", async () => {
    const { unit, m } = await connected();
    cc(unit, 72, 60); cc(unit, 73, 60);
    await sleep(20);
    expect(m.sayOf(knob("mix12"))).toBe("osc 1 48 %, osc 2 48 %");
  });
  it("a program chosen while a job has the unit is read after the job, and not before", async () => {
    const { unit, m } = await connected();
    m.go("Play");
    let end = () => undefined as void;
    const job = m.session!.busy.begin("a job", { job: true, controls: true, all: true } as never) as () => void;
    end = job;
    const at = m.values.get("cc105");
    unit.choose(301);
    await sleep(900);
    expect(m.values.get("cc105")).toBe(at);
    end();
    await until(() => m.values.get("cc105") === unit.values.get("cc105") && m.values.get("cc105") !== at);
  });
  it("a knob turned while the sound is on its way keeps its place", async () => {
    const { unit, m } = await connected();
    m.turn(knob("cutoff"), 111);
    const old = new Uint8Array(128).fill(5);
    m.takeSound(old, Date.now() - 50);
    expect([m.values.get("cc105"), m.values.get("cc106")]).toEqual([111, 5]);
    m.takeSound(old, Date.now() + 1);
    expect(m.values.get("cc105")).toBe(5);
    await m.session!.idle();
    await sleep(30);
    expect(unit.values.get("cc105")).toBe(111);
  });
  it("the demo's plain sound has both oscillators full", () => {
    const m = model();
    m.startDemo("3.0.05");
    expect([m.unit!.get("cc72"), m.unit!.get("cc73"), m.unit!.get("mix12")]).toEqual([126, 126, 84]);
  });
});
