# The checklist

What a complete page for a device with our own firmware must have (our own web-editor checklist, not public), and how far
this one is (27 Dec 2026: the live page, 0.2.0, on panel kit v1: Start, Play, Sounds, Voices (DSP), Firmware, MIDI log, Help). "Demo" means: gone through on the demo unit by `tests/browser.py` in
headless Chrome at 1280 and 390 px and in a 700 px high window. What was tried on our own A-Station through the page is in
`src/tried.ts` (the rows marked "unit") and, in plain tables, in [TESTED.md](../TESTED.md): installing, the stopped send, checking,
going back and on again, the panel live (display, lights, keys, knobs both ways, notes), every Sounds feature on OS 3.0.05 and on
Novation's 2.1.02, and brass1 loaded and taken out again; in Chrome, and in Firefox for connecting and reading. Not tried on a
unit: Recovery after a power cut while the unit writes (not planned). The state column below is about the page; TESTED.md is
about the unit.

| State | Means |
|---|---|
| demo | built, and gone through on the demo unit |
| built | built; the last column says what was not gone through |
| part | something of the row is missing |
| open | not there |

## The page (W)

| ID | Part | State | How it is, and what is missing |
|---|---|---|---|
| W1 | Start screen | demo | one line, three ways in; without Web MIDI the demo comes first |
| W2 | Demo unit | demo | a model (`src/unit.ts`), not an emulator: OS 3.0.05, 3.0.04, 3.0.03 or stock; the display, lights, keys, knobs, dumps, the monitor's refusals, update mode with PA ER on a lost block; sound by WebAudio (`src/sound.ts`, three oscillators, 12/24 dB filter, two envelopes, LFOs, reverb). Its update file is marked and refused for a real unit. **Gaps:** keypad menus, the demo song, ring mod, sync, FM, effects other than reverb |
| W3 | Getting the firmware on | demo | rows B1 to B8; the file made by `src/firmware/` |
| W4 | Going back, and recovery | part | Novation's file sent unchanged, by the same steps; recovery starts from what the display shows. **Gap:** not gone through on the demo unit by the browser test (the unit test does it) |
| W5 | Every feature of the firmware | part | panel, keys, knobs (as the unit's own knob or as CC), notes; Voices (DSP, demo): brass1 staged by op 0D in 128-byte pieces with each sum checked, op 09 with a fresh nonce, op 0E 1, and Back to the stock sound (op 0C), every refusal in words; the blob held byte for byte to `astation_dsp.py` (`tests/vectors/dsp.json`). Sounds (demo; `src/sounds.ts`, `src/views/Sounds.tsx`): the current sound read by request 40 and shown in groups (oscillators, mixer, filter, envelopes, LFOs, effects, arpeggiator, voice, wheels, panel selections) from all 128 bytes (`src/program.ts`, the OS's own CC/NRPN map), unknown bytes and bits as unknown; a program chosen (CC 32 + PC on the Rx channel from the globals) or read (request 41); following a program chosen on the unit by its PC on the Tx channel, only once our firmware answers (otherwise Read). Works on stock 2.1.02 too (the stock dumps). **Open:** a DSP program from a file, the demo song (04/05), editing the sound's settings on the Sounds tab |
| W6 | The front panel, live | part | the display and lights by op 07 about 8 times a second (the LFO light too, from the reply; MIDI TX CH from the mode byte), keys by op 06, knobs by op 08, a knob turned on the unit by its CC on the Tx channel (LFO 1 or 2's by the CC it sends). **Gaps:** the switches can't be moved from the page (their events aren't traced): dimmed on a real unit with the reason; not on the Start, Firmware and Help tabs |
| W7 | Your data as files | part | the globals and the current sound to files (Firmware step 3); Sounds (demo): the shown sound, one bank or all 400 to the unit's own SysEx (type 00, or type 01 control 0 per program), paced, one request at a time, progress, Stop, kit long-job guards; a file checked (header, type, length, bank/program, 7-bit data, version; no checksum in the format) and then tried (type 00, read back and compared) or stored into 300-499 only (type 01 control 1): a confirm naming the slot, the slot read and saved first (always, for one slot as for a bank: each backup named with the time, never replacing another in the list, kept offered until saved if the browser could not start the download, and the page says to keep it), refused with protect on (global byte 2, read just before) with how to turn it off, every stored program read back and compared; anything that breaks off once a store went out (no answer, cut reply, port lost, Stop, which also ends the waits) says which programs are the file's, which may have been written, and the backup's name. **Open:** putting the globals back from a file |
| W8 | Help, with credits | demo | H1 to H9 written in full, Sounds and Voices covered; gone through by the browser test |
| W9 | MIDI log | demo | rows L1 to L5 |
| W10 | Connection | part | in the header always; the kit's `MidiPorts` (remembered ports, by name); the causes when nothing answers; recovers by itself. **Gap:** not tried on made-up ports (silent, taken, unplugged) in the browser test |
| W11 | "Untested" labels | demo | one table, `src/tried.ts`, shown in Help. **Gap:** no test holds README and checklist to it yet |
| W12 | Offers only what the unit has | built | by the ping's version: 3.0.01/02 no panel ops, 3.0.03 panel, 3.0.04 DSP, 3.0.05 staging (the Voices tab offers loading only there and says why otherwise); an unknown build is named and nothing is offered |
| W13 | The firmware's source | built | footer link to `firmware/` in the repo: `mon.s`, `dspload.s`, `build.py` (builds the same file as the page from the owner's `astat2102.syx`; Novation's code checked by SHA-256s, never its bytes), `os_file.py`, `astation_dsp.py`, `gen_recipe.py` |
| W14 | Report a bug | built | the kit's link, first in the footer, beside Copy in the log, in Help; the repo is public, with issues on |

## Getting the firmware on (B)

| ID | Step | State | How it is, and what is missing |
|---|---|---|---|
| B1 | Is this for me? | demo | models and versions, how to read the version at switch-on, what is needed, time, what is kept |
| B2 | Risks, plainly | demo | update mode never written, a part-way send writes nothing, tn oF wait, own risk |
| B3 | Back up first | demo | optional: globals and current sound to files, on stock too (the owner asks); all 400 programs on the Sounds tab |
| B4 | Get the image legally | demo | Novation's zip linked, Mac and Windows unzip steps, SHA-256 before and after, nothing uploaded, result offered as a file |
| B5 | Install | demo | update mode steps, ports, Send with progress, time left and Stop; wake lock and leave warning (kit guards); the page sends nothing else while the unit may be in update mode |
| B6 | Check it took | demo | what the display shows, then one ping: installed, not answering (with how to tell why), or another build |
| B7 | Nothing happens | demo | nu oS, no percentage, PA ER, CS ER, file refused, no answer after |
| B8 | First use | part | a link to Play, volume down. **Gap:** no first sound chosen for the owner |

Rules R1 to R5 before our own round trip: R1 labels on every install, going-back and recovery step; R2 the boot loader is never
written by an update (the page sends only an update file); R3 SHA-256 before and after, paced send; R4 nothing the stock OS
can't undo (programs and globals untouched); R5 the demo unit runs every step. **Our own round trip through the page: done** (26 and 27 Dec 2026: stock to 3.0.05, back to
Novation's 2.1.02 and on to 3.0.05 again, a stopped send that wrote nothing; TESTED.md).

## Help (H)

| ID | Section | State |
|---|---|---|
| H1 | Start | built |
| H2 | Controls | built |
| H3 | The device with our firmware | built |
| H4 | Firmware | built (links to the tab and to firmware/, version shown) |
| H5 | Limits | built |
| H6 | Nothing happens? | built (a table: W10's causes, Sounds' failures, protect; B7 on the Firmware tab) |
| H7 | More | built (Novation's downloads page, the Firmware tab, firmware/, the page's source, our notes) |
| H8 | Credits | built |
| H9 | Privacy | built |

## MIDI log (L)

| ID | Must | State | How |
|---|---|---|---|
| L1 | Both ways, time, hex, words | demo | `src/meaning.ts`: every monitor op, reply and refusal, the stock dumps and requests 40-43 (a store says it writes the unit's memory), CCs by the A-Station's names, NRPNs; echoes of the page's own messages marked; "unknown" otherwise |
| L2 | Polling and bulk as counting lines | demo | the panel read is polling; firmware blocks, DSP staging, a bank read and a bank store are groups |
| L3 | Size limit, clear, Copy | demo | the kit's `LogView`, 24 KB kept |
| L4 | Taken at the port | built | the kit's `tap` under the session; the firmware goes through the same tapped port |
| L5 | Blocks by size, no serials | built | firmware blocks keep their 13-byte header only; the report has no port names |

## Kit gaps met

| ID | Gap | What this page did |
|---|---|---|
| K1 | `Panel` has no 7-segment display, no slide switch of 4 positions, no CC printed under a knob, no free-form shapes | its own `src/views/Face.tsx` from `src/panel.json` |
| K2 | `Monitor` is the 5-byte-address four-op monitor; the A-Station's has 4-byte addresses, n always, ops up to 0E | its own framing in `src/device.ts`, held to `mon_client.py`'s bytes |
| K3 | No paced firmware send (kit L3) | `src/firmware/send.ts`, with the kit's worker-timer `sleep` |
| K4 | No echo handling for ports that hand back what is sent | `src/echo.ts`: whole messages compared, each sent one an echo once; a dump that answers the request in flight is the reply even when it equals what was sent (a sound tried, a program stored); a candidate for `port.ts` |
