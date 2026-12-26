/** What was tried and how, for every "untested" label on the page: the only table of it (W11). A row becomes "unit" only after
 *  that part was done on a real A-Station THROUGH THIS PAGE. The demo unit doesn't count, and neither do our own tools that
 *  do the same thing (mon_client.py, send_os.py). */
export type TryState = "unit" | "untested";
export interface Trial {
  part: string;
  state: TryState;
  how: string;
}
const DEMO = "On the demo unit only";
export const TRIALS = {
  connect: { part: "Connecting, the ping and which build answers", state: "untested", how: `${DEMO}; our own tool's ping answered on the unit (3.0.01 to 3.0.04)` },
  panel: { part: "The display and the five lights, live", state: "untested", how: `${DEMO}; the same op read the unit with our own tool on 3.0.03` },
  keys: { part: "The panel's keys from the page", state: "untested", how: `${DEMO}; key events worked on the unit with our own tool on 3.0.03` },
  knobs: { part: "The knobs from the page (as the unit's own knob)", state: "untested", how: `${DEMO}; one knob reading worked on the unit with our own tool` },
  ccs: { part: "Knobs as CCs, notes, Notes off", state: "untested", how: DEMO },
  fromUnit: { part: "A knob turned on the unit showing on the page", state: "untested", how: `${DEMO}; the unit's CCs were seen on the Tx channel with our own tool` },
  dumps: { part: "Reading the channels and the current sound", state: "untested", how: `${DEMO}; both dumps answered our own tool` },
  backup: { part: "Backing up the sound and the globals to files", state: "untested", how: DEMO },
  make: { part: "Making OS 3.0.05 from Novation's file in the browser", state: "untested", how: "In the tests, from Novation's own file: the same bytes as our build, by SHA-256. Not yet in a browser" },
  install: { part: "Sending the firmware to the unit in update mode", state: "untested", how: `${DEMO}, with a lost block; our own tool sent 3.0.01 to 3.0.04 the same way` },
  check: { part: "Checking that it took", state: "untested", how: DEMO },
  back: { part: "Going back to Novation's OS 2.1.02", state: "untested", how: `${DEMO}; not done on our unit with any tool since 3.0.01` },
  recover: { part: "Recovery when it doesn't start", state: "untested", how: "Not tried. MODE at power-on reached update mode on our unit every time" },
} satisfies Record<string, Trial> as Record<string, Trial>;
export type TrialId = "connect" | "panel" | "keys" | "knobs" | "ccs" | "fromUnit" | "dumps" | "backup" | "make" | "install" | "check" | "back" | "recover";
export const UNTESTED = "UNTESTED ON A UNIT";
export const labelOf = (id: TrialId): string | null => (TRIALS[id]?.state === "unit" ? null : UNTESTED);
