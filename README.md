# astatdsp

A web page for the Novation A-Station running our OS 3.0.05: its front panel live in the browser (display, lights, keys, knobs),
playing it, its sounds read, saved to files and stored back (on Novation's OS too), and DSP programs of our own; and the way to put OS 3.0.05 on a stock unit, made in the browser from Novation's own
file, and back. Not made or endorsed by Novation or Focusrite.

**Work in progress, not yet public.** Nothing on this page has been tried on a unit through the page yet: see `src/tried.ts` and
`docs/checklist.md`.

    npm ci
    npm run dev             # http://localhost:5173
    npm test && npm run typecheck
    npm run build           # dist/ (the site) and dist/astatdsp-demo.html (the demo unit alone, one file)
    npm run browser         # clicks through the demo unit in headless Chrome; pictures in shots/

| Folder | What |
|---|---|
| `src/` | the page: `device.ts` (the messages), `program.ts` (the 128 program bytes in words), `sounds.ts` and `files.ts` (the Sounds tab, sound files), `meaning.ts` (the log's words), `params.ts` (every control), `unit.ts` (the demo unit), `sound.ts` (its voice), `model.ts`, `views/` |
| `src/firmware/` | making OS 3.0.05 from Novation's `astat2102.syx` in the browser, and sending it paced |
| `kit/` | jtx-panel-kit at a fixed commit (`kit/README.md`) |
| `src/dsp/` | the staging blob (`blob.ts`, a port of jtx-studio's `astation_dsp.py`) and brass1's words (`brass1.ts`, made by `tools/make_brass1.py`) |
| `dsp/` | `brass1.asm`, our DSP voice's source (MIT) |
| `tools/` | `make_panel.py` (the panel's data), `take-kit.sh`, `single.mjs`, `make_vectors.py` (monitor bytes from `mon_client.py`), `make_dsp_vectors.py` (blobs from `astation_dsp.py`), `make_brass1.py` (assembles `dsp/brass1.asm` with dspasm) |
| `firmware/` | our firmware's source and build (to come) |
