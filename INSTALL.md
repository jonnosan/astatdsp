# Installing OS 3.0.05

The page's **Firmware** tab has these steps, makes the file for you and sends it. Allow about 5 minutes; the send itself
takes about 72 seconds. You can go through every step first on the demo unit, as a stock unit, with nothing connected.

![The Firmware tab](public/screenshot-firmware.png)

## Is it for my unit?

The Novation **A-Station** with OS **2.1.02** (Novation's last), or one of our builds, 3.0.01 to 3.0.05.

- **Not the K-Station.** Its updates are made for it alone.
- **OS 1.x:** first put Novation's 2.1.02 on it, with the same steps and Novation's file unchanged (see "Going back"), then ours.
- **Which OS is on it:** switch it on. For under half a second the display shows **21** (Novation's 2.1) or **30** (ours).
  Hold key 3 while switching on to see the rest: **02** on Novation's 2.1.02, **01** to **05** on ours.

Your programs and global settings are kept: an OS update doesn't touch them. Nothing needs the case opened.

## You need

- a computer with Chrome (Edge is Chromium based but untested; Firefox, with its Web MIDI add-on, has connected to our unit and read it; a firmware
  send from Firefox is untested. Safari has no Web MIDI)
- a MIDI interface and two cables: the interface's OUT to the A-Station's MIDI IN, and the A-Station's MIDI OUT back to the
  interface's IN (the page uses that one for the backup and for the check at the end)
- Novation's free `a-station-os2.zip`, from Novation's downloads page for its legacy Station synths (the page links it)

## Risks

- **Update mode can't be harmed.** It is in the unit's own start-up code, which an update never writes (as we read that
  start-up code, and as seen on our one unit). Holding SELECT (mode) while switching on always reaches it, so you can
  always send a file again.
- **A send that stops part-way changes nothing.** The unit keeps what it receives in memory and writes it only after the
  whole file has passed its checks. If a cable is pulled, the tab closed or the power cut during the send, switch off and
  start again from update mode. We stopped a send part-way on our unit: it still started its old OS.
- **Don't switch it off while it writes:** the few seconds after the send, until the display shows **tn oF**.
- The OS the unit left the factory with is kept apart, and an update never writes it (from reading the unit's start-up
  code; not tried on our unit).
- This is unofficial firmware, not made or endorsed by Novation or Focusrite. At your own risk.

## Steps

The page numbers its own steps 1 to 8 (1 and 2 are "Is this for me" and the risks, as above). The steps here are
lettered, and each says which of the page's steps it is.

- **A. Back up (optional): the page's step 3.** With the unit running normally, connected both ways, press *Read the
  global settings* and *Read the current sound*, and save the two files (270 and 142 bytes). To keep all 400 programs
  too, save them on the Sounds tab first ("all 400 programs", about 45 seconds). These are the unit's own dumps: any
  SysEx librarian can send them back.
- **B. Make the file: the page's step 4.** Download `a-station-os2.zip` (3 MB) and take **astat2102.syx** out of it: it
  is in the zip's folder **astn_2102**, beside the folders Mac and PC. Not `PC/astat2102.OS`, which is for Novation's
  own updater. On a Mac, double-click the zip; on Windows, right-click it and Extract All. Choose that file on the page's
  step 4. The page checks it by its SHA-256, adds our code, and checks the result. Nothing is uploaded: it all happens
  in your browser.
- **C. Update mode: the page's step 5.** Switch the A-Station off. Hold **SELECT (mode)** and switch it on; let go when
  the display shows **nu oS**. Then press **AUDITION** (the ♪ key, marked demo) until it shows **SE nd**. Without that
  press the unit takes nothing. Choose the MIDI port its MIDI IN is on. From here the page sends nothing by itself.
- **D. Send: the page's step 6.** Press *Send it*: 145 messages, one every half second. The unit shows the percentage
  received. Keep the tab open and in front; the page keeps the screen awake, and closing the tab asks first. *Stop* is
  safe: nothing is written.
- **E. Restart: the page's step 7.** Wait. After the last message the unit writes for a few seconds, then shows
  **tn oF**. Don't switch it off before. Then switch it off, and on again with no key held. It shows **30** for a
  moment, then its program number. Press *It is back on*.
- **F. Check it took: the page's step 8.** Press *Ask the unit*. The page should say **Installed**, with OS 3.0.05
  (monitor 18 05). Then go to Play, with the volume down first.

If you would rather send the file with another program, the page's step 4 offers it as `astat3005.syx`: send it the
same way, one message every half second.

## Checksums

| File | SHA-256 |
|---|---|
| Novation's `astat2102.syx` | `88619a106a9599fd43b3bfb8e2b17a4fd54f8d46bc9cdc40d8013bbfb9222d58` |
| OS 3.0.05, as the page makes it | `cfc4e85a74f1a8f6e24ebcd01f6222fd17f3ffbb9b1e77ea7d202d3537b0a894` |

## If something is wrong

| You see | Do |
|---|---|
| The display stays at **nu oS** while the page sends | AUDITION wasn't pressed, so nothing was taken. Press it until **SE nd**, then send again |
| No percentage while the page sends | The file isn't reaching the unit: the wrong output port, the cable not in MIDI IN, or another program holds the port |
| **PA ER** | A message went missing or was damaged. Nothing was written. Switch off and start again from update mode, with the unit connected as directly as you can |
| **CS ER** | The end of the file, or its sum, was wrong. Nothing was written. Start again; if it keeps happening, make the file again |
| The page says the file isn't Novation's | Take astat2102.syx from the zip again, unchanged: some programs change a .syx when they open it |
| All well, but the page gets no answer afterwards | The input port, or the cable from the unit's MIDI OUT. The display at switch-on says which OS runs: **30** is ours |
| **nu oS** at a start with no key held | SELECT (mode) is held or stuck. Switch on again. The old OS still starts |
| Dark display, or stuck at **30** or **21** | Switch off. Hold SELECT (mode) and switch on: update mode is always there. Send Novation's file unchanged |

## Going back

Novation's own file, sent the same way. On the Firmware tab press *Going back*:

- Choose Novation's **astat2102.syx**, unchanged. The page checks it by its SHA-256 and sends it as it is.
- Then update mode, Send and Restart as above (C to E here, the page's steps 5 to 7). It is 98 messages.
- At switch-on the unit shows **21**. *Ask the unit* should say **Back on Novation's OS 2.1.02**: the page's own
  questions go unanswered, and Novation's settings request answers with version 11 02.

Your programs and settings stay. We have done this three times on our unit through the page, and gone on to 3.0.05 again
each time.

## If an update was cut off while the unit wrote

Only switching off, or a power cut, in the second or two between the last message and **tn oF** can leave the update area
half written. **We have not tried this on our unit.** From reading the unit's start-up code: at every switch-on it checks the
update area, and if the check fails it starts the OS it left the factory with, from a copy no update writes, showing **FA OS**
for a moment. Update mode belongs to that copy, so it is still there: send Novation's file, or ours, the usual way.
