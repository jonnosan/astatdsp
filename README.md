# astatdsp

A web page for the Novation A-Station running our OS 3.0.05: its front panel live in the browser (display, lights, keys, knobs),
playing it, its sounds read, saved to files and stored back (on Novation's OS too), and DSP programs of our own; and the way to put OS 3.0.05 on a stock unit, made in the browser from Novation's own
file, and back. Not made or endorsed by Novation or Focusrite.

The page is public at https://astatdsp.jamtronix.com. What was done on a real A-Station through it is listed in `src/tried.ts`
(the rows marked `"unit"`): among them installing OS 3.0.05, going back to Novation's 2.1.02 and on to 3.0.05 again, loading
brass1 and going back to the stock sound, reading sounds, programs, banks and all 400, trying a sound from a file, storing one
program and a whole bank, the memory-protect refusal, and following a program chosen on the unit. Everything else is labelled
UNTESTED ON A UNIT on the page itself. `docs/checklist.md` has the rest.

    npm ci
    npm run dev             # http://localhost:5173
    npm test && npm run typecheck
    npm run build           # dist/ (the site) and dist/astatdsp-demo.html (the demo unit alone, one file)
    npm run browser         # clicks through the demo unit in headless Chrome; pictures in shots/

| Folder | What |
|---|---|
| `src/` | the page: `device.ts` (the messages), `program.ts` (the 128 program bytes in words), `sounds.ts` and `files.ts` (the Sounds tab, sound files), `meaning.ts` (the log's words), `params.ts` (every control), `unit.ts` (the demo unit), `sound.ts` (its voice), `model.ts`, `views/` |
| `src/firmware/` | making OS 3.0.05 from Novation's `astat2102.syx` in the browser, and sending it paced |
| (dependency) | [jtx-panel-kit](https://github.com/jonnosan/jtx-panel-kit) at a fixed commit (`package.json`) |
| `src/dsp/` | the staging blob (`blob.ts`, a port of jtx-studio's `astation_dsp.py`) and brass1's words (`brass1.ts`, made by `tools/make_brass1.py`) |
| `dsp/` | `brass1.asm`, our DSP voice's source (MIT) |
| `tools/` | `make_panel.py` (the panel's data), `make_vectors.py` (monitor bytes from `mon_client.py`), `make_dsp_vectors.py` (blobs from `astation_dsp.py`), `make_brass1.py` (assembles `dsp/brass1.asm` with dspasm) |
| `firmware/` | our firmware's source and build (to come) |
