# Whose work is in this

## In the built page

| ID | What | Licence | Where |
|---|---|---|---|
| B1 | [Preact](https://preactjs.com/) 11.2.0, Copyright (c) 2015-present Jason Miller | MIT, below | `node_modules/preact` |
| B2 | [jtx-panel-kit](https://github.com/jonnosan/jtx-panel-kit), Copyright (c) 2026 Jonno Downes | MIT, its `LICENSE` (the build adds it to `THIRD-PARTY.txt`) | an npm git dependency, pinned to one commit in `package.json` (`node_modules/jtx-panel-kit`) |

## Used to make it, not in it

| ID | What | Licence |
|---|---|---|
| D1 | [Vite](https://vite.dev/) and [Vitest](https://vitest.dev/) | MIT |
| D2 | [TypeScript](https://www.typescriptlang.org/) | Apache-2.0 |
| D3 | [@types/node](https://github.com/DefinitelyTyped/DefinitelyTyped) | MIT |
| D4 | [Playwright for Python](https://playwright.dev/python/), in the browser test | Apache-2.0 |
| D5 | [Ghidra](https://ghidra-sre.org/), to read Novation's OS 2.1.02 and to emulate our builds | Apache-2.0 |
| D6 | [dsp56300](https://github.com/dsp56300/dsp56300), the DSP56300 emulator: its line assembler (in our `dspasm`) assembles `dsp/brass1.asm`, and its core ran brass1 before the unit did | GPL-3.0 |

## This project's licence

`LICENSE` (MIT, Copyright (c) 2026 Jonno Downes) covers this project's own code and drawings. It gives no rights in
Novation's A-Station OS, which is Focusrite's and is not in this repository.

## Novation's

Novation and A-Station are Focusrite's names, used only to say what this page works with. Not made or endorsed by Novation or
Focusrite. One piece of Novation's code is in the repo and the page: brass1 (`dsp/brass1.asm`, `src/dsp/brass1.ts`) starts the DSP as
Novation's OS 2.1.02 does, 58 words of it the same, word for word, and a few before them; part of its handshake with the main
processor follows theirs. The sound itself is written for this project. For OS 3.0.05, `src/firmware/recipe.ts` holds our own bytes, and for theirs
places, lengths and a SHA-256. The build (`firmware/build.py`) checks a few short stock fragments by their SHA-256 only; the
page takes the 28 stock bytes our gate stubs displace from the owner's own file. The owner's copy of Novation's `astat2102.syx` is changed in the owner's browser. The panel is our
own drawing from photos of our unit; the demo unit's sound, display font and stored programs are ours (none of Novation's
factory sounds is in the repo or the page). The program layout in `src/program.ts` is facts from the OS's own map and the user
guide's lists, in our words.

## Preact's licence

    The MIT License (MIT)

    Copyright (c) 2015-present Jason Miller

    Permission is hereby granted, free of charge, to any person obtaining a copy
    of this software and associated documentation files (the "Software"), to deal
    in the Software without restriction, including without limitation the rights
    to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
    copies of the Software, and to permit persons to whom the Software is
    furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all
    copies or substantial portions of the Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
    IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
    FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
    AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
    LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
    OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
    SOFTWARE.
