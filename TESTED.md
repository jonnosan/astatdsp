# What has been tested

One A-Station, from 26 to 28 December 2026. It left the factory with OS 1.0.06 and had Novation's 2.1.02 on it before
this page. "Unit" means that real unit, worked through this page from its public address (or the next version of the page,
at /next/), in Chrome on macOS unless it says otherwise. The MIDI went through a network MIDI bridge to the unit's DIN
ports. "Demo" means the page's pretend unit. Our own scripts that do the same thing don't count here.

The page keeps the same parts in brief in `src/tried.ts`, and shows it in Help. Anything not tried on a unit is labelled
UNTESTED ON A UNIT on the page itself.

## The firmware

| Part | Tested on | Result |
|---|---|---|
| Making OS 3.0.05 from Novation's `astat2102.syx` in the browser | unit | the same file as our own build, by SHA-256, three times |
| Stock 2.1.02 to 3.0.05 | unit | works, four times on 26 and 27 Dec: 145 of 145 messages, tn oF, then 30 at switch-on |
| A send stopped after 50 of 145 messages | unit | nothing was written; the unit still started Novation's OS, and the page said so |
| A send cut at 136 of 145 by a network fault | unit | nothing was written; the next whole send worked |
| The page asking the unit while it waited at SE nd | unit | the unit ignored it and stayed at SE nd, then took the file as usual |
| Checking it took (step 8) | unit | "Installed" (monitor 18 05); after going back, "Back on Novation's OS 2.1.02"; after the stopped send, "Still Novation's OS 2.1.02" |
| Going back: Novation's file sent unchanged | unit | works, three times: 98 messages, tn oF, then 21 at switch-on; Novation's settings request answers 11 02 |
| Programs and settings kept through an update | unit | yes: the same 100 programs of bank 3 read on 3.0.05 and on 2.1.02 |
| Recovery after a power cut while the unit writes its flash | **not tried** | not planned: it needs the power cut in the second or two after the send. What the page says about it comes from reading the unit's start-up code |
| The factory copy put back by its key combination | **not tried** | |
| A unit on OS 1.x, or bought new with 2.x | not tried | |

## The front panel

| Part | Tested on | Result |
|---|---|---|
| Connecting, the ping, which build answers | unit | answered 18 05; remembered ports reopened by themselves |
| The display and the five lights, live | unit, by eye | the digits matched; PROGRAM lit, MIDI TX CH dark and the LFO light flashing, as on the unit |
| The panel's keys from the page | unit | + and − moved the unit to program 65 and back to 64; the page's display followed |
| A knob from the page, as the unit's own knob | unit, recorded | the filter frequency swept the recording's brightness from about 700 Hz to 5,300 Hz and back |
| Every knob set high and low, and read back from the unit | unit, 28 Dec | the same values. Before that run the page had the scale of semitone, detune and the osc 1 / 2 mix wrong; all 128 positions of these three were then measured on the unit |
| A knob that follows a switch (osc select, pwm source, source, lfo select) | unit, 28 Dec | the page can't see the switches. The unit's first report says which one it was, and the page shows that one from then on |
| Knobs as CCs, notes, Notes off | unit, recorded | C3, E3, G3 from the computer keys at 132, 164 and 196 Hz; Notes off sent three note-offs and CC 123 |
| A knob turned on the unit showing on the page | unit | the LFO speed knob sent CC 83, and the page showed LFO 2 at 31 (0.48 Hz) |
| The panel's switches from the page | not possible | their events aren't traced; dimmed on a real unit, with the reason |
| Keypad menus, the demo song, ring mod, sync, FM, effects other than reverb | demo only | the demo unit doesn't model them |

## Sounds

| Part | Tested on | Result |
|---|---|---|
| Reading the channels, settings and the current sound | unit | read; values set by CC beforehand read back as set |
| Backing up the settings and the current sound to files (Firmware step 3) | unit | 270 and 142 bytes, whole and well formed |
| The knobs on Play following a program chosen on the unit | unit, 28 Dec | 164, 165 and back: the knobs changed with it, and back to the same |
| Following a program chosen on the unit | unit | the page read the new sound 0.9 s after + was pressed on the unit |
| Choosing a program from the page | unit | 300, then 164, each read back |
| Reading one program, a bank, all 400 | unit | all 400 in about 45 s, no retries; a bank to a file of 100 programs |
| Trying a sound from a file, not stored | unit | sent as the current sound and read back the same |
| Storing one sound into 300-499 | unit | backed up first, stored into 499, read back the same, then the backup put back the same way |
| Storing a whole bank | unit | a file's bank into bank 4, backed up first, 100 read back the same; then the backup put back, checked by a separate read |
| Refusing to store with memory protect on | unit | refused before reading or writing anything, with how to turn protect off |
| The Sounds tab on Novation's OS 2.1.02 | unit | settings, current sound and a program read; a bank saved; a sound tried; 499 stored and put back |
| A sound saved on one OS tried on the other | unit | both ways, read back the same |
| A store whose backup download the browser blocked | unit | the page waited at "I have the backup file", storing nothing, until downloads were allowed |
| Putting the settings back from a file | not offered | |

## Voices (DSP)

| Part | Tested on | Result |
|---|---|---|
| Loading brass1 on OS 3.0.05 | unit, recorded | all 39 pieces staged with their sums right, loaded and opened with no refusal, three times; C3 at 130 Hz; wider and brighter than the stock sound on the same patch |
| Back to the stock sound without switching off | unit | answered done; the page went back to reading the panel |
| A DSP program that doesn't answer | demo only | the page explains it; on a unit it would hang until switched off and on (RAM only) |
| A DSP program from a file | not offered | |

## Browsers

| Browser | Tested on | Result |
|---|---|---|
| Chrome on macOS | unit | everything above |
| Firefox on macOS (with its Web MIDI add-on) | unit | connected, ping answered, settings and sound read, the panel read; Firefox drew a dot after the first digit that Chrome didn't: not compared with the unit |
| Edge, Windows, Linux, a real phone | not tried | |
| Safari | no Web MIDI | the demo unit only |
| Headless Chrome at 1280 and 390 px, and in a 700 px high window | demo | every tab, by `tests/browser.py` |
