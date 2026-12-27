# Our firmware for the A-Station: OS 3.0.05

Our source, MIT (see ../LICENSE). It is applied to Novation's own OS 2.1.02 (`astat2102.syx`, from Novation's
`a-station-os2.zip`), which is never in this repo: where our build checks the stock code, this folder holds a place,
a length and a SHA-256, not the bytes. The page does the same build in the browser (`../src/firmware/`, from the recipe
`gen_recipe.py` writes).

| File | What |
|---|---|
| `mon.s` | the SysEx monitor (H8/300H): ping, peek, the panel read, keys, knobs, the demo player's ops, and the DSP ops 09-0E |
| `dspload.s` | the DSP loader (ops 09-0C): checks a blob, resets the DSP56362, boots our program; the gate over the stock senders |
| `build.py` | builds the update file from the owner's `astat2102.syx`; refuses any other file; checks every change |
| `os_file.py` | the update file's format (decode and encode) |
| `astation_dsp.py` | the DSP side's constants and the blob format, shared with the tests |
| `gen_recipe.py` | writes the page's recipe (our bytes only) from a build |

    python3 build.py astat2102.syx OUT --version 3.0.05

It needs binutils for h8300-elf: `h8300-elf-as`, `-ld`, `-objcopy`, `-objdump` and `-nm`. The build looks for them first in
`H8300_PREFIX` (one or more folders, separated as in `PATH`; a folder or its `bin/`), then on `PATH`. For example:

    H8300_PREFIX=~/h8300/bin python3 build.py astat2102.syx OUT --version 3.0.05

The result's SHA-256 must be `cfc4e85a74f1a8f6e24ebcd01f6222fd17f3ffbb9b1e77ea7d202d3537b0a894` (the file the page makes and that runs on our unit).
