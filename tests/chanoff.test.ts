// A fresh page (no channel kept) reads the unit's channel from its settings: nothing goes to the unit for it (seen in
// Firefox on our unit, 27 Dec 2026: an all-notes-off on channel 1 right after the settings read). Notes held are still let go.
import { afterEach, beforeEach, expect, it } from "vitest";
import { model, outgoing, realUnit, setup, sleep, teardown, until } from "./fakes.js";

beforeEach(() => setup());
afterEach(teardown);

it("a channel read from the unit sends nothing when no note is held", async () => {
  const r = realUnit();
  r.u.rx = 13;
  const m = model();
  const out = outgoing(m);
  await m.connect();
  await until(() => m.linked);
  await until(() => m.channel === 13);
  await sleep(300);
  const chan = out.filter((x) => (x[0]! & 0xf0) !== 0xf0);
  expect(chan.map((x) => Array.from(x, (b) => b.toString(16)).join(" "))).toEqual([]);
}, 20000);

it("notes held on the old channel are still let go when it changes", async () => {
  const r = realUnit();
  const m = model();
  const out = outgoing(m);
  await m.connect();
  await until(() => m.linked);
  m.playNote(60);
  await sleep(100);
  const n0 = out.length;
  m.setChannel(5);
  await sleep(100);
  const sent = out.slice(n0).map((x) => Array.from(x, (b) => b.toString(16).padStart(2, "0")).join(" "));
  expect(sent).toContain("80 3c 40");
}, 20000);
