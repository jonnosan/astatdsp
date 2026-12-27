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
  connect: { part: "Connecting, the ping and which build answers", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: through a MIDI bridge (IAC) to a network hub; it answered 18 05; remembered ports reopened by themselves" },
  panel: { part: "The display and the five lights, live", state: "untested", how: `${DEMO}; the same op read the unit with our own tool on 3.0.03` },
  keys: { part: "The panel's keys from the page", state: "unit", how: "On our A-Station through this page from its public address, 27 Dec 2026: + and − pressed on the drawn panel; the unit answered each (op 46), moved to program 65 and back to 64 (its CC 32 and program change), and the page's display followed" },
  knobs: { part: "The knobs from the page (as the unit's own knob)", state: "unit", how: "On our A-Station through this page from its public address, 27 Dec 2026: frequency turned as the unit's own knob (op 08), 58 to 127 to 37 and back to 58, with C3 held: the recording's brightness rose from about 700 Hz to about 5,300 Hz and fell again" },
  ccs: { part: "Knobs as CCs, notes, Notes off", state: "unit", how: "On our A-Station through this page from its public address, 27 Dec 2026: C3, E3, G3 from the computer keys, recorded through the SB at 132, 164 and 196 Hz; a chord, then Notes off (three note-offs and CC 123); frequency as CC 105 swept the recording's brightness the same way" },
  fromUnit: { part: "A knob turned on the unit showing on the page", state: "untested", how: `${DEMO}; the unit's CCs were seen on the Tx channel with our own tool` },
  dumps: { part: "Reading the channels and the current sound", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: the settings (channel 13, memory protect off) and the current sound read" },
  backup: { part: "Backing up the sound and the globals to files", state: "unit", how: "On our A-Station through this page from its public address, 27 Dec 2026: the settings (270 bytes) and the current sound (142 bytes) read and saved as two files, whole and well formed" },
  make: { part: "Making OS 3.0.05 from Novation's file in the browser", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: in Chrome, the same file as our build by SHA-256 (cfc4e85a…), three times" },
  install: { part: "Sending the firmware to the unit in update mode", state: "unit", how: "On our A-Station through the page at /next/, from its public address, 27 Dec 2026: stock 2.1.02 to 3.0.05, 145 of 145 then tn oF, 30 at switch-on. Just before, the same send stopped after 50 messages: nothing was written, and the unit still started Novation's OS. The page before this one did it twice, 26 Dec 2026" },
  check: { part: "Checking that it took", state: "unit", how: "On our A-Station through the page at /next/, from its public address, 27 Dec 2026: \"Installed\", 18 05; after going back \"Back on Novation's OS 2.1.02\"; after the stopped send \"Still Novation's OS 2.1.02\"" },
  back: { part: "Going back to Novation's OS 2.1.02", state: "unit", how: "On our A-Station through the page at /next/, from its public address, 27 Dec 2026: 3.0.05 to Novation's file unchanged, 98 messages, tn oF; it started 21, the ping went unanswered, its globals answered 11 02" },
  dspLoad: { part: "Loading a DSP program (brass1) on OS 3.0.05", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: all 39 pieces staged with their sums right, loaded and opened with no refusal; then played (C3, a C major chord) and recorded: our engine at the right pitch, wider and brighter than the stock sound on the same patch" },
  dspBack: { part: "Back to the stock sound (op 0C) without switching off", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: from brass1 playing, answered done, and the page went back to reading the panel" },
  soundRead: { part: "Reading the current sound and showing its settings", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: read and shown; values set by CC beforehand read back as set (osc cents -8/+8, 24 dB, reverb send)" },
  follow: { part: "Following a program chosen on the unit", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: + pressed on the panel: the unit sent CC 32 and a program change, and the page read the new sound 0.9 s later" },
  choose: { part: "Choosing a program on the unit (CC 32, then program change)", state: "unit", how: "On our A-Station through this page from its public address, 27 Dec 2026: program 300 chosen, then 164 (CC 32 and program change on channel 13), each read back by the page" },
  programRead: { part: "Reading one program, a bank or all 400 (request 41)", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: program 300 read, and bank 3 saved to a file of 100 programs; 300 and 301 the same bytes as a direct read, 301 equal to 101 (bank 3 copies bank 1): the request reads by its own bank byte; all 400 read to one file in about 45 s, no retries" },
  audition: { part: "Trying a sound from a file (not stored)", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: program 301 from a bank file this page saved, sent as the current sound and read back the same (a reply equal to what was sent, over a port that echoes)" },
  store: { part: "Storing a sound or a bank from a file into 300-499, with the backup first and the read-back", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: one sound stored into 499 (backed up first, read back the same; a separate read confirmed the bytes), then the backup stored back into 499 the same way (499 as it began); a whole bank too: bank 3 of a file into bank 4 (bank 4 backed up first, 100 read back the same), then bank 4's backup back, checked by a separate read: bank 4 as it began" },
  protect: { part: "Refusing to store while memory protect is on (read from the globals)", state: "unit", how: "On our A-Station through this page from its public address, 26 Dec 2026: protect turned on at the panel: the page read it from the settings and refused before reading or writing anything; off again, read as off" },
  stockSounds: { part: "The Sounds tab on Novation's OS 2.1.02 (reading, saving, trying and storing programs)", state: "untested", how: `${DEMO} (started as a stock unit). Through this page Novation's OS answered its own globals request after going back (26 Dec 2026); reading, trying and storing programs on it were not tried` },
  recover: { part: "Recovery when it doesn't start", state: "untested", how: "Not tried, and not planned (27 Dec 2026): a unit that won't start needs the power cut in the second or two while it writes its flash, which almost never happens by itself. A send stopped part-way writes nothing. SELECT (mode) at power-on reached update mode on our unit every time" },
} satisfies Record<string, Trial> as Record<string, Trial>;
export type TrialId = "connect" | "panel" | "keys" | "knobs" | "ccs" | "fromUnit" | "dumps" | "backup" | "make" | "install" | "check" | "back" | "dspLoad" | "dspBack" | "recover" | "soundRead" | "follow" | "choose" | "programRead" | "audition" | "store" | "protect" | "stockSounds";
export const UNTESTED = "UNTESTED ON A UNIT";
export const labelOf = (id: TrialId): string | null => (TRIALS[id]?.state === "unit" ? null : UNTESTED);
/** The firmware steps, in their order on the Firmware tab: Risks says from this table which were done on a unit and which not. */
export const FW_TRIALS: TrialId[] = ["make", "install", "check", "back", "recover"];
const lower = (t: Trial) => t.part[0]!.toLowerCase() + t.part.slice(1);
const and = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);
/** "making …, sending … and going back …" for the firmware steps in `state`. */
export const fwParts = (state: TryState) => and(FW_TRIALS.map((id) => TRIALS[id]).filter((t): t is Trial => t?.state === state).map(lower));
