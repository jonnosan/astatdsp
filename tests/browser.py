"""Goes through the built page in headless Chrome on the demo unit, at 1280 and 390 px wide and in a low window, and through the
single demo file. Fails on anything wrong in the console, on sideways scroll, and on a step that doesn't do what it says.

No MIDI device can be reached: every page gets a `requestMIDIAccess` that refuses, before its own code runs, so no test ever
opens a port.

    npm run build && uv run --no-project --with playwright python tests/browser.py
    ONLY=site-1280 ...      one of the runs
"""
import functools
import http.server
import os
import threading
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
ONLY = os.environ.get("ONLY")
bad = 0

NO_MIDI = """
window.midiAsked = 0;
Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => { window.midiAsked++; throw new DOMException('no MIDI in tests', 'NotAllowedError') } });
"""


def check(what, ok):
    global bad
    bad += not ok
    print("  ok  " if ok else "  FAIL", what, flush=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "dist")))
threading.Thread(target=srv.serve_forever, daemon=True).start()
SITE = f"http://127.0.0.1:{srv.server_port}/index.html"


class Visit:
    def __init__(self, browser, url, width, height, name):
        print(name, flush=True)
        self.name, self.n = name, 0
        self.ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500)
        self.ctx.add_init_script(NO_MIDI)
        if url.startswith("http"):
            self.ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=url.rsplit("/", 1)[0])
        self.errors, self.p = [], self.ctx.new_page()
        self.p.on("pageerror", lambda e: self.errors.append(str(e)))
        self.p.on("console", lambda m: m.type in ("error", "warning") and self.errors.append(m.text))
        self.p.goto(url)

    def shot(self, what):
        self.n += 1
        self.p.screenshot(path=str(SHOTS / f"{self.name}-{self.n:02d}-{what}.png"), full_page=True)

    def click(self, sel):
        self.p.locator(sel).first.click()

    def text(self, sel):
        return self.p.locator(sel).first.inner_text()

    def wait_text(self, sel, want, s=10):
        end = time.time() + s
        while time.time() < end:
            try:
                if want.lower() in self.text(sel).lower():
                    return True
            except Exception:
                pass
            time.sleep(0.1)
        return False

    def no_sideways(self):
        w = self.p.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check(f"no sideways scroll ({w} px)", w <= 1)

    def tab(self, name):
        self.click(f"[role=tablist] button:has-text('{name}')")

    def fault(self, sel):
        """One of the demo box's faults: they are folded away in "Faults to try"."""
        self.p.evaluate("document.getElementById('demo-faults').open = true")
        self.click(sel)

    def done(self):
        check("no console errors" + (f": {self.errors[:3]}" if self.errors else ""), not self.errors)
        check("no MIDI port asked for", self.p.evaluate("window.midiAsked") == 0)
        self.ctx.close()


def firmware_walk(v):
    """W3 on the demo unit started as a stock unit: every step, a lost block (PA ER), then the real thing and the check."""
    v.click("#original")
    check("Firmware tab opens at step 1", v.wait_text("#step-for-me", "Is this for me"))
    v.shot("fw-for-me")
    v.click("#fw-next")
    check("risks", v.wait_text("#step-risks", "Risks"))
    check("risks: install, check and going back done on a unit, from tried.ts", v.wait_text("#risks-tried", "sending the firmware to the unit in update mode, checking that it took and going back", 1))
    check("risks: recovery not tried", v.wait_text("#risks-tried", "Not yet tried on a unit: recovery", 1))
    check("risks: SELECT (mode), one name", v.wait_text("#step-risks", "Holding SELECT (mode)", 1))
    v.click("#fw-next")
    check("backup step", v.wait_text("#step-backup", "Back up"))
    v.p.locator("#step-backup a:has-text('demo unit')").first.click()
    check("demo unit started as stock", v.wait_text("#demo-box", "Novation's OS 2.1.02"))
    check("status: no answer from a stock unit", v.wait_text("#status", "no answer", 6))
    v.click("#backup-globals")
    check("globals read from a stock unit", v.p.locator("#save-globals").first.is_visible() or v.wait_text("#step-backup", "Save a-station-globals.syx"))
    check("backup: sizes in the buttons' order", v.wait_text("#step-backup", "(270 and 142 bytes)", 1))
    v.shot("fw-backup")
    v.click("#fw-next")
    check("file: Novation's downloads page linked", v.p.locator("#step-file a[href='https://downloads.focusrite.com/novation/synthesisers-legacy/station']").count() == 1)
    check("file: the zip link says it starts a 3 MB download", v.wait_text("#step-file", "starts a 3 MB download", 1))
    v.p.set_input_files("input#fw-file", files=[{"name": "astat2102.syx", "mimeType": "application/octet-stream", "buffer": b"\xf0\x00\xf7"}])
    check("file: the demo refuses a real file as it is chosen", v.wait_text("#fw-refused", "takes only its own made-up file", 2) and v.p.locator("#fw-made").count() == 0)
    v.click("#demo-file")
    check("the demo file is made", v.wait_text("#fw-made", "145 messages"))
    v.shot("fw-file")
    v.click("#fw-next")
    check("update mode step, page quiet", v.wait_text("#quiet", "sends nothing"))
    check("update mode before a send: steps 1 to 4 and Going back can be read, and the page says it sends nothing", not any(v.p.locator(f"#fw-{s}").first.is_disabled() for s in ["for-me", "risks", "backup", "file", "back"]) and v.wait_text("#fw-steps-why", "Going back can be read, but send nothing", 1))
    v.click("#fw-back")
    check("update mode before a send: Going back's text is read, the page still quiet", v.wait_text("#fwstep-back", "Going back to Novation's OS 2.1.02", 2) and v.wait_text("#quiet", "sends nothing", 1))
    v.click("#fw-mode")
    check("update mode before a send: the way out is the owner's word, at step 5", v.p.locator("#fw-not-update-mode").count() == 1)
    sent = v.p.evaluate("window.__sent = 0")
    # first try: forget AUDITION, then a lost block
    v.click("#demo-on-mode")
    check("the unit shows nu oS", v.wait_text("#demo-display", "nu", 2) or v.wait_text("#demo-display", "oS", 2))
    v.click("#demo-audition")
    check("AUDITION: SE nd", v.wait_text("#demo-display", "SE", 2) or v.wait_text("#demo-display", "nd", 2))
    v.shot("fw-mode")
    v.click("#fw-next")
    check("send: the time on your unit, the demo quicker", v.wait_text("#step-send", "On your unit about 1:12; the demo is quicker.", 1))
    v.fault("#demo-lose")
    v.click("#send-it")
    ok = v.wait_text("#fw-progress", "sent", 3)
    check("progress shows" + ("" if ok else f": {v.p.locator('main').inner_text()[-400:]}"), ok)
    v.shot("fw-sending")
    check("while sending, only the Send step is offered", v.p.locator("#fw-for-me").first.is_disabled() and v.p.locator("#fw-check").first.is_disabled() and v.p.locator("#fw-mode").first.is_disabled() and v.p.locator("#fw-restart").first.is_disabled())
    check("a lost block ends in PA ER", v.wait_text("#demo-display", "PA", 15) or v.wait_text("#demo-display", "ER", 2))
    check("the page went on to restart", v.wait_text("#step-restart", "tn oF", 5))
    v.shot("fw-pa-er")
    check("after a send: steps 1 to 4 readable, step 8 refused, Next waits for It is back on", not v.p.locator("#fw-for-me").first.is_disabled() and not v.p.locator("#fw-file").first.is_disabled() and v.p.locator("#fw-check").first.is_disabled() and v.p.locator("#fw-next").first.is_disabled() and v.wait_text("#fw-next-why", "It is back on", 1))
    v.click("#fw-trouble")
    check("after a send: Nothing happens? is read with the page still quiet", v.wait_text("#fwstep-trouble", "Nothing happens?", 2) and v.wait_text("#quiet", "sends nothing", 1))
    # again, from update mode
    v.click("#fw-mode")
    v.click("#demo-on-mode")
    v.click("#demo-audition")
    v.click("#fw-send")
    v.click("#send-it")
    check("the stop button stops it", v.wait_text("#fw-progress", "sent", 3))
    v.click("#send-stop")
    check("stopped, nothing written", v.wait_text("#fw-error", "writes nothing", 3))
    v.click("#demo-on-mode")
    v.click("#demo-audition")
    v.click("#send-it")
    check("tn oF after a whole send", v.wait_text("#demo-display", "tn", 15) or v.wait_text("#demo-display", "oF", 2))
    v.shot("fw-tn-of")
    check("restart: 30 for a moment", v.wait_text("#step-restart", "It shows 30 for a moment", 1))
    check("the wait after the send: closing the tab asks first", v.p.evaluate("() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented }"))
    check("the wait after the send: said at the top, Disconnect still offered", v.wait_text("#busy", "writing its flash", 2) and not v.p.locator("#disconnect").first.is_disabled())
    v.click("#demo-on")
    check("the demo shows 30 at switch-on", v.wait_text("#demo-display", "30", 1))
    v.click("#fw-back-on")
    check("step 8: still quiet until Ask the unit, step 1 readable", v.wait_text("#quiet", "sends nothing", 2) and not v.p.locator("#fw-for-me").first.is_disabled())
    v.click("#ask-unit")
    check("check: installed, 3.0.05", v.wait_text("#fw-result", "Installed", 6))
    check("after Ask the unit: closing the tab no longer asks", not v.p.evaluate("() => { const e = new Event('beforeunload', { cancelable: true }); dispatchEvent(e); return e.defaultPrevented }"))
    check("status says 3.0.05", v.wait_text("#status", "3.0.05", 3))
    v.shot("fw-installed")
    back_walk(v)


def back_walk(v):
    """Going back on the demo unit: a real file refused there too, the stock made-up file beside it, a fresh count for the
    second send (the demo's stock file has 145 messages, not Novation's 98), 21 at the restart and the check, Voices saying it needs 3.0.05; then 3.0.05 again, and Next to Play."""
    v.click("#fw-back")
    check("going back: the factory copy explained", v.wait_text("#factory-os", "came with 2.x", 1) and v.wait_text("#factory-os", "Novation's own OS 2.1.02 file", 1))
    v.p.set_input_files("#stock-file", files=[{"name": "astat2102.syx", "mimeType": "application/octet-stream", "buffer": b"\xf0\x00\xf7"}])
    check("going back: the demo refuses a real file as it is chosen", v.wait_text("#stock-refused", "takes only its own made-up file", 2))
    v.click("#demo-stock-file")
    check("going back: the stock made-up file", v.wait_text("#fwstep-back", "The demo file is ready", 2))
    v.click("#back-mode")
    v.click("#demo-on-mode")
    v.click("#demo-audition")
    v.click("#fw-send")
    check("going back: the last send's count is gone", v.p.locator("#fw-progress").count() == 0)
    check("going back: Novation's OS to send, nothing counted yet", v.wait_text("#step-send", "Novation's OS 2.1.02", 1))
    v.click("#send-it")
    check("going back: sent", v.wait_text("#step-restart", "tn oF", 15))
    check("restart: 21 when going back", v.wait_text("#step-restart", "It shows 21 for a moment", 1))
    v.click("#demo-on")
    check("the demo shows 21 at switch-on", v.wait_text("#demo-display", "21", 1))
    v.click("#fw-back-on")
    check("check: 21 and 02 when going back", v.wait_text("#step-check", "shows 21 and then 02", 1))
    v.click("#ask-unit")
    check("check: back on Novation's OS", v.wait_text("#fw-result", "Back on Novation's OS 2.1.02", 8))
    v.tab("Voices (DSP)")
    check("Voices on a stock unit: needs OS 3.0.05", v.wait_text("#dsp-why", "Needs OS 3.0.05: see the Firmware tab", 8))
    v.shot("voices-stock")
    v.tab("Firmware")
    v.click("#fw-file")
    v.click("#demo-file")
    v.click("#fw-mode")
    v.click("#demo-on-mode")
    v.click("#demo-audition")
    v.click("#fw-send")
    v.click("#send-it")
    check("3.0.05 again", v.wait_text("#step-restart", "tn oF", 15))
    v.click("#demo-on")
    v.click("#fw-back-on")
    v.click("#ask-unit")
    check("check: installed again", v.wait_text("#fw-result", "Installed", 6))
    check("next after an install: play it", v.wait_text("#fw-next", "Play it: volume down, then a note (Z to M)", 1))
    v.click("#fw-next")
    check("next goes to the Play tab", v.p.locator("[role=tablist] button[aria-selected=true]").first.inner_text() == "Play")


def voices_walk(v):
    """W5 Voices on the demo unit (3.0.05 after the firmware walk): brass1 loaded, the Play tab still playing, a load the DSP
    doesn't answer (07, the unit said to be safe), and back to the stock sound."""
    v.tab("Voices (DSP)")
    check("Voices: running unknown after the connection", v.wait_text("#dsp-running", "unknown", 3))
    check("Voices: load no longer labelled untested (tried on our unit)", "UNTESTED ON A UNIT" not in v.text("#brass1"))
    v.shot("voices")
    v.click("#dsp-load")
    ok = v.wait_text("#dsp-result", "brass1 runs", 15)
    check("Voices: brass1 loaded" + ("" if ok else f": {v.p.locator('main').inner_text()[-300:]}"), ok)
    check("Voices: brass1 named as running", v.wait_text("#dsp-running", "brass1, played by the panel", 2))
    v.shot("voices-brass1")
    v.tab("Play")
    check("Play still works while brass1 runs", v.p.locator("#play-why").count() == 0)
    v.tab("Voices (DSP)")
    v.fault("#demo-dsp-silent")
    v.click("#dsp-load")
    check("Voices: a load the DSP doesn't answer is explained", v.wait_text("#dsp-error", "DSP did not answer", 15))
    check("Voices: the unit is said to be safe", v.wait_text("#dsp-safe", "nothing is written to its flash", 2))
    v.shot("voices-07")
    v.click("#dsp-stock")
    check("Voices: back to the stock sound", v.wait_text("#dsp-result", "stock sound is back", 8))
    check("Voices: stock named as running", v.wait_text("#dsp-running", "the stock sound", 2))
    v.tab("MIDI log")
    check("log has the staging as one line", v.wait_text("#midi-log", "DSP program blocks into the staging RAM", 2))
    check("log has op 09 in words", v.wait_text("#midi-log", "load the DSP program staged at B400", 2))


def syx(kind):
    """Sound files of our own made-up bytes (never Novation's): a current sound, a bank of 100 programs, and a broken one."""
    head = lambda t, c, b, p: bytes([0xF0, 0x00, 0x20, 0x29, 0x01, 0x40, 0x7F, t, c, 0x11, 0x02, b, p])
    body = lambda k: bytes((i * k + 64) & 0x7F for i in range(128))
    if kind == "sound":
        return head(0, 0, 0, 0) + body(3) + b"\xF7"
    if kind == "bank":
        return b"".join(head(1, 0, 3, p) + body(p + 1) + b"\xF7" for p in range(100))
    return head(0, 0, 0, 0) + body(3)[:90] + b"\xF7"


def sounds_walk(v, phone):
    """W5/W7 Sounds on the demo unit: read and show the current sound, choose a program, follow one chosen on the unit, save a
    bank, a file checked (good and broken), tried, stored into 312 with the backup first and read back, and the refusals."""
    v.tab("Sounds")
    check("Sounds: says it works on Novation's OS too", v.wait_text("#sounds", "Novation's OS 2.1.02 and on ours", 3))
    check("Sounds: the current sound and following no longer labelled (both tried on our unit)", v.wait_text("#current", "The current sound", 2) and "UNTESTED" not in v.text("#current"))
    check("Sounds: choosing a program no longer labelled untested (tried on our unit)", "UNTESTED" not in v.text("#programs h3") and v.wait_text("#programs", "Choose it on the unit", 1) and v.p.locator("#programs .untested").count() == 0)
    v.click("#read-current")
    check("Sounds: the current sound shown", v.wait_text("#shown h2", "The current sound", 5))
    check("Sounds: grouped as a player thinks", all(v.p.locator(f"#shown [data-group='{g}']").count() == 1 for g in ["Oscillators", "Filter", "Envelopes", "LFOs", "Effects", "Arpeggiator"]))
    check("Sounds: real units", v.wait_text("#shown", "Hz", 1) and v.wait_text("#shown", "ms", 1))
    check("Sounds: unknown bytes named", v.wait_text("#shown [data-group='Unknown']", "unknown", 1))
    v.shot("sounds-current")
    v.p.fill("#prog-number", "45")
    v.click("#prog-choose")
    check("Sounds: program 345 chosen", v.wait_text("#sounds-result", "Program 345 chosen", 5))
    check("Sounds: shown as program 345", v.wait_text("#shown", "program 345", 2))
    v.click("#demo-next-prog")
    end = time.time() + 3
    while time.time() < end and "345" in v.text("#shown h2"):
        time.sleep(0.1)
    check("Sounds: follows a program chosen on the unit", "345" not in v.text("#shown h2") and v.wait_text("#demo-display", "46", 1))
    v.p.select_option("#save-which", "3")
    v.click("#save-bank")
    ok = v.wait_text("#made", "a-station-bank-3.syx", 15)
    check("Sounds: bank 3 saved to a file" + ("" if ok else f": {v.text('#sounds')[-300:]}"), ok)
    check("Sounds: 14,200 bytes", v.wait_text("#made", "14,200 bytes", 1))
    v.p.set_input_files("#sound-file", files=[{"name": "broken.syx", "mimeType": "application/octet-stream", "buffer": syx("broken")}])
    check("Sounds: a broken file is refused, with why", v.wait_text("#file-check", "not taken", 3) and v.wait_text("#file-check", "cut short", 1))
    v.p.set_input_files("#sound-file", files=[{"name": "mine.syx", "mimeType": "application/octet-stream", "buffer": syx("sound")}])
    check("Sounds: a good file fits", v.wait_text("#file-check", "fits", 3))
    v.click("#audition")
    check("Sounds: tried, read back the same", v.wait_text("#sounds-result", "plays it now", 5))
    check("Sounds: shown as from the file, made by its OS", v.wait_text("#shown-from", "From mine.syx (made by OS 2.1.02), not stored", 2))
    v.p.fill("#store-slot", "250")
    v.click("#store-ask")
    check("Sounds: a factory slot is refused", v.wait_text("#sounds-error", "factory bank", 2))
    v.p.fill("#store-slot", "312")
    v.click("#store-ask")
    check("Sounds: the confirm names the slot", v.wait_text("#store-confirm", "Store into program 312", 2) and v.wait_text("#store-confirm", "overwritten", 1))
    check("Sounds: the backup is always made, and the confirm says to keep it", v.wait_text("#backup-first", "keep it", 1) and v.p.locator("#backup-first input").count() == 0)
    check("Sounds: the confirm says nothing is stored until the owner has the backup", v.wait_text("#backup-first", "I have the backup file", 1))
    v.shot("sounds-confirm")
    v.fault("#demo-protect")
    v.click("#store-go")
    check("Sounds: memory protect on refuses, with how to turn it off", v.wait_text("#sounds-error", "Memory protect is on", 5) and v.wait_text("#sounds-error", "UTILITY", 1))
    v.fault("#demo-protect")
    v.click("#store-ask")
    v.click("#store-go")
    # a download the browser started may still be blocked: the store waits for the owner's word, with nothing stored
    check("Sounds: the store waits for \"I have the backup file\"", v.wait_text("#backup-keep", "nothing is stored until then", 6) and v.p.locator("#backup-again").count() == 1)
    time.sleep(0.5)
    check("Sounds: still waiting, nothing stored", v.p.locator("#backup-have").count() == 1 and "Stored as program 312" not in v.text("#sounds-status"))
    with v.p.expect_download() as dl:
        v.click("#backup-again")
    check("Sounds: Save it again offers the backup once more", dl.value.suggested_filename.startswith("a-station-312-before-"))
    v.shot("sounds-backup-keep")
    v.click("#backup-have")
    ok = v.wait_text("#sounds-result", "Stored as program 312, and read back the same", 6)
    check("Sounds: stored and read back" + ("" if ok else f": {v.text('#sounds')[-300:]}"), ok)
    check("Sounds: the backup file is offered, named with the time", v.wait_text("#made", "a-station-312-before-", 2) and v.wait_text("#sounds-result", "keep it", 1))
    v.p.set_input_files("#sound-file", files=[{"name": "bank3.syx", "mimeType": "application/octet-stream", "buffer": syx("bank")}])
    check("Sounds: a bank file fits", v.wait_text("#file-check", "one bank", 3))
    v.p.select_option("#bank-to", "4")
    v.click("#store-bank-ask")
    check("Sounds: the bank confirm says all 100 are overwritten", v.wait_text("#store-confirm", "all 100 programs of bank 4", 2))
    v.click("#store-go")
    check("Sounds: the bank store waits for the backup too", v.wait_text("#backup-keep", "a-station-bank-4-before-", 10))
    v.click("#backup-have")
    ok = v.wait_text("#sounds-result", "all 100 read back the same", 20)
    check("Sounds: bank stored after its backup" + ("" if ok else f": {v.text('#sounds')[-300:]}"), ok)
    v.shot("sounds-stored")
    if phone:
        v.no_sideways()
        v.p.evaluate("scrollTo(0, 0)")
        time.sleep(0.2)
        r = v.p.locator("#sounds-status").first.evaluate("e => { const r = e.getBoundingClientRect(); return [r.top, r.height, innerHeight] }")
        check(f"Sounds: the status bar in sight at the top of the tab, compact ({r[1]:.0f} px)", r[0] < r[2] and r[0] + r[1] <= r[2] + 1 and r[1] <= 96)
    v.tab("MIDI log")
    check("log: a bank read as one counting line", v.wait_text("#midi-log", "programs read from the unit's memory", 2))
    check("log: stores as one counting line", v.wait_text("#midi-log", "programs stored into the unit's memory", 2))
    check("log: the try in words", v.wait_text("#midi-log", "make this the current sound", 2))


def extra_walk(v):
    """The QA review's fixes in a browser: keys on every panel tab, Back between tabs, a new unit during a job asks first, and
    a DSP load cut off by a reload said on the next visit."""
    v.tab("Sounds")
    check("Sounds: the keys under the panel", v.p.locator("#panel .keystrip .keyboard").count() == 1)
    v.tab("Voices (DSP)")
    v.tab("MIDI log")
    v.p.go_back()
    check("Back goes to the tab before", v.wait_text("[role=tablist] button[aria-selected=true]", "Voices", 2))
    v.click("#dsp-load")
    v.tab("Start")
    check("Start: the demo unit in use, not offered again", v.wait_text("#in-use", "the demo unit", 2) and v.p.locator("#demo").count() == 0)
    if v.p.locator("#mine").count():
        v.click("#mine")
        check("connecting during a load asks first, in the page", v.wait_text("#switch-ask", "would cut off what is running", 2))
        v.click("#switch-cancel")
        check("kept running", v.p.locator("#switch-ask").count() == 0)
    v.tab("Voices (DSP)")
    v.wait_text("#dsp-result", "brass1 runs", 15)
    v.click("#dsp-load")
    time.sleep(0.15)
    v.p.once("dialog", lambda d: d.accept())
    v.p.reload()
    check("a load cut off by a reload is said at the next visit", v.wait_text("#dsp-broke-off", "broke off before it finished", 5))
    v.click("#dsp-broke-off-ok")
    check("Understood clears it", v.p.locator("#dsp-broke-off").count() == 0)


def quiet_walk(v):
    """The update-mode quiet (R14 review 5): the demo unit's own, out by "It isn't in update mode"; then your unit's record (D2),
    set at step 5 with nothing connected, kept through a reload and the demo unit, every step readable, the two ways out said;
    with no trace of a real unit here the page asks whether the steps were only read; and one tab drives (D1): with another tab
    holding the driver lock, Your unit opens no port, says so, and "Use this tab instead" shows the other tab's refusal."""
    v.tab("Firmware")
    v.click("#fw-backup")
    v.p.locator("#step-backup a:has-text('demo unit')").first.click()
    v.click("#fw-mode")
    check("quiet: the demo unit at update mode, the page quiet", v.wait_text("#quiet", "sends nothing", 3))
    v.click("#fw-send")
    check("quiet: no file yet, made at step 6", v.wait_text("#send-make", "the page stays quiet meanwhile", 2) and v.p.locator("#send-make #demo-file").count() == 1)
    v.click("#send-make #demo-file")
    check("quiet: the file made at step 6, still quiet", v.wait_text("#step-send", "145 messages", 2) and v.p.locator("#send-it").count() == 1 and v.wait_text("#quiet", "sends nothing", 1))
    v.tab("Start")
    if v.p.locator("#mine").count():
        v.click("#mine")
        check("quiet: a new unit asked for says the demo's update mode ends with it", v.wait_text("#switch-text", "the demo unit's own update mode", 2))
        v.click("#switch-cancel")
    v.tab("Firmware")
    v.click("#fw-mode")
    v.click("#fw-not-update-mode")
    check("quiet: It isn't in update mode ends it, steps from the start", v.wait_text("#step-for-me", "Is this for me", 2) and v.p.locator("#quiet").count() == 0)
    # your unit's record: step 5 with nothing connected (as in 0.2.0)
    v.click("#disconnect")
    time.sleep(0.3)
    v.click("#fw-mode")
    check("record: step 5 with nothing connected sets it, with the two ways out, every step readable", v.wait_text("#fw-steps-why", "Two ways out", 2) and v.p.evaluate("localStorage.getItem('astatdsp:unit-state')") is not None and not any(v.p.locator(f"#fw-{s}").first.is_disabled() for s in ["for-me", "risks", "backup", "file", "back"]) and v.p.locator("#fw-not-update-mode-how").count() == 1)
    check("record: not asked to forget in the tab that has just set it", v.p.locator("#fw-forget").count() == 0)
    v.p.reload()
    check("record: a reload comes back at step 5, with the two ways out", v.wait_text("#step-mode", "Update mode", 3) and v.wait_text("#fw-steps-why", "Two ways out", 2) and not v.p.locator("#fw-file").first.is_disabled())
    check("record: back at step 5, the page doesn't ask whether the steps were only read", v.p.locator("#fw-forget").count() == 0)
    v.click("#fw-back")
    check("record: at Going back, with no trace of a real unit here, the page asks whether the steps were only read", v.wait_text("#fw-forget", "Did you only read the steps?", 2))
    check("record: Going back's text is readable", v.wait_text("#fwstep-back", "Going back to Novation's OS 2.1.02", 2) and v.wait_text("#fwstep-back", "Recovery", 1))
    v.click("#fw-for-me")
    check("record: step 1 is readable", v.wait_text("#step-for-me", "Is this for me", 2))
    v.click("#fw-mode")
    v.click("#tab-help")
    v.p.reload()
    time.sleep(2.6)  # longer than the page takes to look at the record again
    check("record: loaded again at #help it is at Firmware, and stays there", v.p.get_attribute("#tab-firmware", "aria-selected") == "true" and v.p.evaluate("location.hash") == "#firmware")
    v.click("#hdr-demo")
    check("record: the demo unit started from where the record put the steps is not held: step 1, not quiet", v.wait_text("#step-for-me", "Is this for me", 3) and v.wait_text("#status", "3.0.05", 5) and v.p.locator("#quiet").count() == 0 and v.p.evaluate("localStorage.getItem('astatdsp:unit-state')") is not None)
    v.click("#disconnect")
    time.sleep(0.3)
    v.click("#fw-mode")
    v.click("#hdr-demo")
    check("record: the demo unit started at step 5 has its own quiet", v.wait_text("#quiet", "sends nothing", 3))
    check("record: its way out is the demo's only", v.wait_text("#step-mode", "the demo unit's only", 2))
    v.click("#fw-not-update-mode")
    check("record: the demo answers, your unit's record stays, the steps readable", v.wait_text("#status", "3.0.05", 5) and v.p.evaluate("localStorage.getItem('astatdsp:unit-state')") is not None and not v.p.locator("#fw-for-me").first.is_disabled())
    v.shot("fw-record")
    v.click("#disconnect")
    time.sleep(0.3)
    # the question is never asked where a real unit may have been
    v.p.evaluate("""() => localStorage.setItem('astatdsp:real-unit-seen', '1')""")
    v.p.reload()
    check("forget: a real unit seen here blocks the question", v.wait_text("#step-mode", "Update mode", 3) and v.p.locator("#fw-forget").count() == 0)
    v.p.evaluate("""() => { localStorage.removeItem('astatdsp:real-unit-seen'); localStorage.setItem('midi-ports:' + location.pathname, JSON.stringify({ input: 'A-Station', output: 'A-Station' })) }""")
    v.p.reload()
    check("forget: an older page's remembered ports block the question", v.wait_text("#step-mode", "Update mode", 3) and v.p.locator("#fw-forget").count() == 0)
    v.p.evaluate("""() => { localStorage.removeItem('astatdsp:real-unit-seen'); localStorage.removeItem('astatdsp:fw-send'); for (const k of Object.keys(localStorage)) if (k.startsWith('midi-ports:')) localStorage.removeItem(k) }""")
    v.p.reload()
    check("forget: not asked at step 5", v.wait_text("#step-mode", "Update mode", 3) and v.p.locator("#fw-forget").count() == 0)
    v.click("#fw-file")
    check("forget: asked as a question at step 4, with no trace of a real unit here", v.wait_text("#fw-forget", "Did you only read the steps?", 3) and v.wait_text("#fw-forget", "step 5, 6 or 7", 1))
    v.click("#fw-forget-record")
    check("forget: answered, the record goes, the steps from the start", v.wait_text("#step-for-me", "Is this for me", 2) and v.p.evaluate("localStorage.getItem('astatdsp:unit-state')") is None and v.p.locator("#fw-steps-why").count() == 0)
    # one tab drives: another tab holds the lock, and refuses to let go
    other = v.ctx.new_page()
    other.goto(SITE)
    other.evaluate("""() => new Promise((held) => {
      navigator.locks.request('astatdsp:driver', () => (held(), new Promise(() => {})));
      const c = new BroadcastChannel('astatdsp:driver');
      c.onmessage = (e) => e.data && e.data.kind === 'let-go?' && c.postMessage({ kind: 'refused', to: e.data.from, why: 'a test job runs there.' });
      window.__keep = c;
    })""")
    v.click("#hdr-connect")
    check("D1: another tab drives the unit: said, with Use this tab instead", v.wait_text("#other-tab", "This page is open in another tab: use that one", 3) and v.p.locator("#use-this-tab").count() == 1)
    v.click("#use-this-tab")
    check("D1: the other tab's refusal is said", v.wait_text("#other-tab-why", "a test job runs there", 6))
    check("D1: no MIDI asked for in this tab", v.p.evaluate("window.midiAsked") == 0)
    v.shot("other-tab")
    other.close()


def z_plays(v):
    v.p.keyboard.down("z")
    time.sleep(0.15)
    on = v.p.locator(".pk.on[data-note='48']").count() == 1
    v.p.keyboard.up("z")
    time.sleep(0.1)
    return on


def keys_and_focus(v, phone):
    """N1: the letters play with the focus on a tab, Notes off or a knob, not in the velocity slider. R2: the wheel turns a
    knob only while it has the focus. N2: on a touch screen a knob takes an up-and-down drag without the page moving, and a
    sideways swipe on it scrolls the panel."""
    v.click("[role=tablist] #tab-play")
    check("Z plays after clicking a tab", z_plays(v))
    v.click("#notes-off")
    check("Z plays after clicking Notes off", z_plays(v))
    v.p.locator("[data-knob=resonance]").first.focus()
    check("Z plays with a knob focused", z_plays(v))
    v.p.locator("#velocity").first.focus()
    check("Z goes to the velocity slider, not the keys", not z_plays(v))
    v.p.locator("body").click(position={"x": 5, "y": 5})
    knob = v.p.locator("[data-knob=resonance]").first
    now = lambda: knob.get_attribute("aria-valuenow")
    if not phone:
        v.p.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()")
        knob.scroll_into_view_if_needed()
        b = knob.bounding_box()
        v.p.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        was, y = now(), v.p.evaluate("scrollY")
        v.p.mouse.wheel(0, 200)
        time.sleep(0.3)
        check(f"the wheel over a knob without the focus scrolls the page, not the knob ({was} -> {now()})", now() == was and v.p.evaluate("scrollY") != y)
        knob.focus()
        b = knob.bounding_box()
        v.p.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
        was = now()
        v.p.mouse.wheel(0, -100)
        time.sleep(0.3)
        check(f"the wheel turns a focused knob ({was} -> {now()})", now() != was)
        v.p.evaluate("scrollTo(0, 0)")
        return
    knob.scroll_into_view_if_needed()
    b = knob.bounding_box()
    x, y = b["x"] + b["width"] / 2, b["y"] + b["height"] / 2
    cdp = v.ctx.new_cdp_session(v.p)
    touch = lambda kind, pts: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": px, "y": py} for px, py in pts]})
    was, sy, sl = now(), v.p.evaluate("scrollY"), v.p.evaluate("document.querySelector('.facewrap').scrollLeft")
    touch("touchStart", [(x, y)])
    for i in range(1, 9):
        touch("touchMove", [(x, y - 6 * i)])
        time.sleep(0.02)
    touch("touchEnd", [])
    time.sleep(0.3)
    check(f"a touch drag up on a knob turns it, the page stays ({was} -> {now()}, scrollY {sy} -> {v.p.evaluate('scrollY')})", now() != was and v.p.evaluate("scrollY") == sy)
    was = now()
    touch("touchStart", [(x, y)])
    for i in range(1, 11):
        touch("touchMove", [(x - 10 * i, y)])
        time.sleep(0.02)
    touch("touchEnd", [])
    time.sleep(0.3)
    sl2 = v.p.evaluate("document.querySelector('.facewrap').scrollLeft")
    check(f"a sideways swipe on a knob scrolls the panel, the knob stays ({sl} -> {sl2})", sl2 != sl and now() == was)
    cdp.detach()


def help_walk(v):
    v.tab("Help")
    for what in ["Start", "Controls", "The A-Station with our firmware", "Sounds and Voices", "Limits", "Nothing happens?", "More", "Credits", "Privacy"]:
        check(f"help: {what}", v.wait_text(".help", what, 1))
    check("help: Novation's downloads linked", v.p.locator(".help a[href*='downloads.focusrite.com/novation']").count() > 0)
    check("help: our firmware folder linked", v.p.locator(".help a[href$='/tree/main/firmware']").count() > 0)
    check("help: storage keys listed", v.wait_text(".help", "astatdsp:channel", 1) and v.wait_text(".help", "astatdsp:dsp-job", 1) and v.wait_text(".help", "astatdsp:store", 1) and v.wait_text(".help", "astatdsp:unit-state", 1) and v.wait_text(".help", "astatdsp:driver", 1) and v.wait_text(".help", "Web Lock", 1))
    check("help: Sounds rows in the tried table", v.wait_text("#tried", "Storing a sound or a bank", 1))
    check("help: the mode key is SELECT (mode)", v.wait_text(".help", "SELECT (mode) until the UTILITY light", 1) and "MODE SELECT" not in v.text(".help"))


def play_walk(v, phone):
    v.tab("Play")
    check("panel display read", v.wait_text("#status", "3.0.05", 5))
    if phone:
        check("Play: a hint to swipe the panel sideways", v.p.locator("#face-hint").first.is_visible() and v.wait_text("#face-hint", "Swipe the panel sideways", 1))
    time.sleep(0.6)
    v.shot("play")
    if not phone:
        v.p.evaluate("scrollTo(0, 0)")
        bottom = v.p.locator("#panel .keyboard").first.evaluate("e => e.getBoundingClientRect().bottom")
        check(f"Play: the keys right under the panel, in sight at 1280 by 768 ({bottom:.0f} px)", bottom <= 768)
    knob = v.p.locator("[data-knob=cutoff]").first
    knob.focus()
    for _ in range(4):
        v.p.keyboard.press("ArrowUp")
    check("readout shows the filter", v.wait_text("#readout", "frequency", 2))
    check("a focused knob shows its ring", knob.evaluate("e => getComputedStyle(e.querySelector('.ring')).display") != "none")
    if not phone:
        h = v.p.locator("[data-knob=cutoff] .print.cc").first.evaluate("e => e.getBoundingClientRect().height")
        check(f"the CC numbers are legible ({h:.1f} px)", h >= 10)
    time.sleep(0.6)
    v.click("#demo-turn")
    check("a knob turned on the unit shows", v.wait_text("#readout", "turned on the unit", 3))
    mode = v.p.locator("[data-code='83']").first
    mode.dispatch_event("pointerdown", {"button": 0, "pointerId": 1})
    mode.dispatch_event("pointerup", {"button": 0, "pointerId": 1})
    check("SELECT (mode) changes the light", v.wait_text("#demo-box", "SAVE light", 3))
    v.p.keyboard.press("Escape")
    v.p.locator("body").click(position={"x": 5, "y": 5})
    v.p.keyboard.down("z")
    time.sleep(0.2)
    check("Z plays C3", v.p.locator(".pk.on[data-note='48']").count() == 1)
    v.p.keyboard.press("=")
    v.p.keyboard.up("z")
    time.sleep(0.2)
    check("Z let go after an octave change: nothing held", v.p.locator(".pk.on").count() == 0)
    v.p.keyboard.press("-")
    v.p.keyboard.down("x")
    time.sleep(0.1)
    v.tab("Help")
    v.p.keyboard.up("x")
    v.tab("Play")
    check("X let go when the tab changed: nothing held", v.p.locator(".pk.on").count() == 0)
    v.click("#notes-off")
    keys_and_focus(v, phone)
    v.tab("MIDI log")
    check("log has words", v.wait_text("#midi-log", "the knob reading was taken", 3) or v.wait_text("#midi-log", "turn knob", 1))
    check("log has firmware as one line", v.wait_text("#midi-log", "firmware to the boot loader", 2))
    v.shot("log")
    v.tab("Help")
    check("help has credits", v.wait_text(".help", "Not made or endorsed by Novation"))
    v.shot("help")
    if phone:
        v.no_sideways()


with sync_playwright() as pw:
    try:
        browser = pw.chromium.launch()
    except Exception:  # this Playwright's own browser isn't downloaded: use the newest headless shell that is
        shells = sorted(Path.home().glob("Library/Caches/ms-playwright/chromium_headless_shell-*/*/chrome-headless-shell"))
        browser = pw.chromium.launch(executable_path=str(shells[-1]))
    for name, w, h in [("site-1280", 1280, 900), ("site-390", 390, 844), ("site-low", 1280, 700)]:
        if ONLY and ONLY != name:
            continue
        v = Visit(browser, SITE, w, h, name)
        v.shot("start")
        v.no_sideways()
        firmware_walk(v)
        voices_walk(v)
        sounds_walk(v, w < 500)
        play_walk(v, w < 500)
        help_walk(v)
        extra_walk(v)
        quiet_walk(v)
        v.done()
    if not ONLY or ONLY == "single":
        v = Visit(browser, (ROOT / "dist" / "astatdsp-demo.html").as_uri(), 1280, 900, "single")
        check("single file shows the demo first", v.wait_text("#demo", "Start the demo"))
        v.click("#demo")
        check("single file demo answers", v.wait_text("#status", "3.0.05", 5))
        v.shot("single")
        v.done()
    browser.close()
print("browser:", "ok" if not bad else f"{bad} failed")
raise SystemExit(1 if bad else 0)
