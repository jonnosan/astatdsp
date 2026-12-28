/** The A-Station's front panel, live (W6), drawn from `panel.json` with the labels and CCs of `params.ts` (G5). The kit's
 *  `Panel` has no 7-segment display, no slide switch of four positions and no printed CC, so this page draws its own; the
 *  rules are the kit's: no MIDI here, values in and actions out, every control reachable by keyboard, "lit" said in words.
 *
 *  - The display and the lights are what op 07 last read; until then they are drawn dark and say "not read".
 *  - The phones socket is drawn and marked: the page has nothing to do with it.
 *  - Knobs turn by drag (up or right; on a touch screen up and down only, and a sideways swipe on a knob scrolls the panel, done
 *    here: the knob takes the whole touch, touch-action none, as touch-action on an SVG part isn't kept by every browser), the
 *    mouse wheel over a knob that has the focus (so that scrolling the page over the panel scrolls it), arrow keys; Shift for
 *    fine steps. Switches by click or arrows. A knob not read yet is drawn without its pointer.
 *  - On a real unit the switches are dimmed: their events aren't traced yet, so the page can't move them. A control the DSP
 *    program running doesn't read (brass1) is dimmed, with the reason.
 *  - Below WIDE_PX the panel is drawn in two rows (oscillators and to the left, then mixer, filter and envelopes), so that it
 *    is legible at 1280 px; wider, in one row. */
import { useEffect, useRef, useState } from "preact/hooks";
import type { Model } from "../model.js";
import panelJson from "../panel.json";
import { ledLit, lfoLit } from "../device.js";
import { KNOBS, SWITCHES, knobById, switchById, type KnobDef } from "../params.js";

interface P {
  view: [number, number, number, number];
  shapes: { x: number; y: number; w: number; h: number; fill: string }[];
  texts: { x: number; y: number; text: string; size: number; fill: string; weight: number; anchor: "start" | "middle" | "end"; spacing?: number; opacity?: number }[];
  knobs: { id: string; x: number; y: number; r: number; ring?: string; dark?: boolean }[];
  switches: { id: string; x: number; y: number; w: number; dark?: boolean }[];
  keys: { code: number; x: number; y: number; w: number; h: number; label: string; sub: string; sub2?: string; blue?: boolean; big?: boolean }[];
  display: { x: number; y: number; w: number; h: number };
  leds: { bit: number; label: string; x: number; y: number }[];
  fnLed: { x: number; y: number; bit: number };
  lfoLed: { x: number; y: number };
  phones: { x: number; y: number };
}
export const panel = panelJson as unknown as P;
const BLUE = "#3d7bd9";
/** The printed blue, darker than the knobs' rings so the words read on the grey (4.8:1). */
const INK = "#1d4fa3";
const enter = (e: KeyboardEvent) => e.key === "Enter" || e.key === " ";
/** Where the two rows part: between the oscillators and the mixer, where no control crosses. */
export const SPLIT = 2525;
const ROW_GAP = 16;
/** From this width, one row: the print is then at least as big as two rows' at 1280 px. */
export const WIDE_PX = 2240;

/** Whether the mouse wheel over `knob` turns it: only while it has the focus. */
export const wheelTurns = (knob: unknown, focused: unknown) => !!knob && knob === focused;

function useWide() {
  const q = typeof matchMedia === "function" ? matchMedia(`(min-width: ${WIDE_PX}px)`) : null;
  const [wide, setWide] = useState(!!q?.matches);
  useEffect(() => {
    if (!q) return;
    const on = () => setWide(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return wide;
}

export function Face({ m }: { m: Model }) {
  const p = m.panel;
  const read = !!p;
  const two = !useWide();
  const [x, y, w, h] = panel.view;
  const svg = useRef<SVGSVGElement>(null);
  // a touch that begins on a knob is the knob's: the browser neither scrolls nor zooms for it (the knob scrolls the panel
  // sideways itself); listeners that may cancel, as Preact's are passive for touch
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const mine = (e: TouchEvent) => {
      const t = e.target as Element | null;
      if (t && typeof t.closest === "function" && t.closest(".control.knob") && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", mine, { passive: false });
    el.addEventListener("touchmove", mine, { passive: false });
    return () => (el.removeEventListener("touchstart", mine), el.removeEventListener("touchmove", mine));
  }, []);
  const lit = (bit: number) => ledLit(p, bit);
  // two rows: what lies right of SPLIT is moved down a row and left by SPLIT
  const at = (px: number) => (two && px >= SPLIT ? `translate(${-SPLIT} ${h + ROW_GAP})` : undefined);
  const vb = two ? `${x} ${y} ${SPLIT} ${2 * h + ROW_GAP}` : `${x} ${y} ${w} ${h}`;
  const print = (row: 0 | 1) => (
    <>
      {panel.shapes.map((s, i) => <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} fill={s.fill} />)}
      {panel.texts.filter((t) => !two || (row === 1) === t.x >= SPLIT).map((t, i) => (
        <text key={i} x={t.x} y={t.y} font-size={t.size} fill={t.fill === BLUE ? INK : t.fill} font-weight={t.weight} text-anchor={t.anchor} letter-spacing={t.spacing} opacity={t.opacity} class="print">{t.text}</text>
      ))}
    </>
  );
  return (
    <>
    <p class="dim small facehint" id="face-hint">Swipe the panel sideways to see all of it.</p>
    <div class={`facewrap ${two ? "two" : "one"}`}>
      <svg ref={svg} class={`face ${two ? "two" : "one"} ${m.linked ? "" : "unlinked"}`} viewBox={vb} role="group" aria-label="A-Station front panel">
        <defs>
          <clipPath id="row-a"><rect x={0} y={0} width={SPLIT} height={h} /></clipPath>
          <clipPath id="row-b"><rect x={SPLIT} y={0} width={w - SPLIT} height={h} /></clipPath>
        </defs>
        {two ? (
          <g aria-hidden="true">
            <g clip-path="url(#row-a)">{print(0)}</g>
            <g transform={at(SPLIT)}><g clip-path="url(#row-b)">{print(1)}</g></g>
          </g>
        ) : <g aria-hidden="true">{print(0)}</g>}
        <g role="img" aria-label="phones socket (nothing the page does)">
          <circle cx={panel.phones.x} cy={panel.phones.y} r={30} fill="#111" stroke="#888" stroke-width={4} />
          <text x={panel.phones.x} y={panel.phones.y + 75} class="print wl" text-anchor="middle">phones</text>
        </g>
        <g role="img" aria-label="LFO light, flashing at the LFO's speed" id="lfo-light">
          <title>The LFO light: it flashes at the LFO's speed. The page looks a few times a second, so a fast one looks uneven here</title>
          <circle cx={panel.lfoLed.x} cy={panel.lfoLed.y} r={9} fill={lfoLit(p) ? "#ff2a2a" : "#4a1515"} class={lfoLit(p) ? "glow" : ""} />
        </g>
        <circle cx={panel.fnLed.x} cy={panel.fnLed.y} r={8} fill={lit(panel.fnLed.bit) ? "#ff2a2a" : "#5a1414"} class={lit(panel.fnLed.bit) ? "glow" : ""} aria-label={lit(panel.fnLed.bit) ? "FUNCTION light, lit" : "FUNCTION light"} role="img" />
        <Display m={m} />
        {panel.leds.map((l) => (
          <g key={l.bit} role="img" aria-label={`${l.label}${lit(l.bit) ? ", lit" : ""}${read ? "" : ", not read"}`}>
            {l.bit === 2 && <title>Lit here in the MIDI TX CH mode. On the unit it also flashes whenever it sends MIDI, its answers to this page too</title>}
            <text x={955} y={l.y + 6} class="print led">{l.label}</text>
            <circle cx={l.x} cy={l.y} r={9} fill={lit(l.bit) ? "#ff2a2a" : "#4a1515"} class={lit(l.bit) ? "glow" : ""} />
          </g>
        ))}
        {panel.keys.map((k) => <g key={k.code + k.label} transform={at(k.x)}><KeyView k={k} m={m} /></g>)}
        {panel.knobs.map((k) => {
          const d = knobById.get(k.id);
          return d ? <g key={k.id} transform={at(k.x)}><KnobView k={k} d={d} m={m} /></g> : null;
        })}
        {panel.switches.map((s) => <g key={s.id} transform={at(s.x)}><SwitchView s={s} m={m} /></g>)}
      </svg>
    </div>
    </>
  );
}

// ---- the display: two digits, segments a to g and the dot, as op 07 reads them

const SEG: Record<string, [number, number, number, number]> = {
  a: [12, 0, 56, 12], b: [68, 10, 12, 54], c: [68, 72, 12, 54], d: [12, 124, 56, 12], e: [0, 72, 12, 54], f: [0, 10, 12, 54], g: [12, 62, 56, 12],
};
function Digit({ x, y, byte, dot }: { x: number; y: number; byte: number; dot: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) skewX(-6)`}>
      {"abcdefg".split("").map((s, i) => {
        const [sx, sy, sw, sh] = SEG[s] as [number, number, number, number];
        const on = (byte >> i) & 1;
        return <rect key={s} x={sx} y={sy} width={sw} height={sh} rx={5} fill={on ? "#ff2a2a" : "#3a1212"} class={on ? "glow" : ""} />;
      })}
      <circle cx={92} cy={130} r={8} fill={dot ? "#ff2a2a" : "#3a1212"} class={dot ? "glow" : ""} />
    </g>
  );
}
function Display({ m }: { m: Model }) {
  const d = panel.display, r = m.panel?.ram;
  const a = r?.[12] ?? 0, b = r?.[13] ?? 0;
  const dotA = !!r && !!((a | (r[10] ?? 0)) & 0x80), dotB = !!r && !!((b | (r[11] ?? 0)) & 0x80);
  return (
    <g role="img" aria-label={r ? "the display, as read from the unit" : "the display: not read"}>
      <title>{r ? "The display, read from the unit about eight times a second" : "The display: not read (no unit answering with the panel op)"}</title>
      <rect x={d.x} y={d.y} width={d.w} height={d.h} rx={8} fill="#140a0a" stroke="#555" />
      <Digit x={d.x + 30} y={d.y + 10} byte={a} dot={dotA} />
      <Digit x={d.x + 135} y={d.y + 10} byte={b} dot={dotB} />
      <text x={d.x + 22} y={d.y + d.h - 4} class="print led small">EDIT ┘</text>
      <text x={d.x + 160} y={d.y + d.h - 4} class="print led small">WRITE ┘</text>
      {!r && <text x={d.x + d.w / 2} y={d.y + 92} text-anchor="middle" class="print notread">not read</text>}
    </g>
  );
}

// ---- keys, knobs, switches

/** The focus ring: dark outside, amber inside, so it shows on the dark and the light part of the panel alike. */
function Ring({ x, y, r }: { x: number; y: number; r: number }) {
  return (
    <g class="ring" aria-hidden="true">
      <circle cx={x} cy={y} r={r} fill="none" stroke="#111" stroke-width={12} />
      <circle cx={x} cy={y} r={r} fill="none" stroke="#ffbf3c" stroke-width={6} />
    </g>
  );
}
function RingBox({ x, y, w, h }: { x: number; y: number; w: number; h: number }) {
  return (
    <g class="ring" aria-hidden="true">
      <rect x={x} y={y} width={w} height={h} rx={12} fill="none" stroke="#111" stroke-width={12} />
      <rect x={x} y={y} width={w} height={h} rx={12} fill="none" stroke="#ffbf3c" stroke-width={6} />
    </g>
  );
}

function KeyView({ k, m }: { k: P["keys"][number]; m: Model }) {
  const down = useRef(false);
  const held = m.keys?.state().down.has(k.code) ?? false;
  const off = m.cantSend;
  const set = (on: boolean) => {
    if (down.current === on) return;
    // nothing is asked for while the page can't send: no down, so no up either
    if (on && off) return m.say(off);
    down.current = on;
    on ? m.keyDown(k.code) : m.keyUp(k.code);
  };
  const name = `${k.label === "♪" ? "AUDITION (demo)" : k.label === "SELECT" ? "SELECT (mode)" : `Key ${k.label}`}${k.sub && k.label !== "♪" && k.label !== "SELECT" ? `, ${k.sub}` : ""}`;
  const subY = k.y + k.h + (k.big ? 44 : 22);
  return (
    <g class={`control key ${held ? "down" : ""} ${off ? "off" : ""}`} role="button" tabindex={0} aria-label={name} aria-disabled={off ? "true" : undefined} data-code={k.code}
      onPointerDown={(e) => (e.button === 0 && (e.currentTarget.setPointerCapture(e.pointerId), set(true)))}
      onPointerUp={() => set(false)} onPointerCancel={() => set(false)} onBlur={() => set(false)}
      onKeyDown={(e) => enter(e) && (e.preventDefault(), !e.repeat && set(true))} onKeyUp={(e) => enter(e) && set(false)}>
      <title>{name}</title>
      <RingBox x={k.x - 9} y={k.y - 9} w={k.w + 18} h={k.h + 18} />
      <rect class="cap" x={k.x} y={k.y} width={k.w} height={k.h} rx={10} />
      <text x={k.x + k.w / 2} y={k.y + k.h / 2 + (k.label === "SELECT" ? 8 : 11)} class="print keyname" text-anchor="middle" font-size={k.label === "SELECT" ? 21 : 30}>{k.label}</text>
      {k.blue && <rect x={k.x - 6} y={k.y + 50} width={k.w + 12} height={24} rx={3} fill="#3d6fc8" />}
      <text x={k.x + k.w / 2} y={k.sub2 && !k.big ? k.y + 68 : subY} class="print wl" text-anchor="middle" font-size={k.big ? 22 : 18}>{k.sub}</text>
      {k.sub2 && <text x={k.x + k.w / 2} y={k.big ? subY + 28 : k.y + 96} class="print wl dimp" text-anchor="middle" font-size={k.big ? 22 : 17}>{k.sub2}</text>}
    </g>
  );
}

function KnobView({ k, d, m }: { k: P["knobs"][number]; d: KnobDef; m: Model }) {
  const v = m.valueOf(d);
  const known = v !== null;
  const lo = d.part?.lo ?? 0, hi = d.part?.hi ?? 127, val = Math.max(lo, Math.min(hi, v ?? 64)); // a stored sound may hold more than the knob can set: its end, then
  /** a drag: where it began, and for a touch which way it goes once it has moved (up and down turns, sideways scrolls) */
  const drag = useRef<{ y: number; x: number; v: number; touch: boolean; axis: "" | "x" | "y"; lastX: number } | null>(null);
  const set = (n: number) => m.turn(d, n);
  const pull = 1.5 * (127 / (hi - lo)), few = hi - lo < 40; // the same way of the hand for the whole turn
  const angle = -135 + (270 * (val - lo)) / (hi - lo);
  const t = ((angle - 90) * Math.PI) / 180, r = k.r;
  const off = m.ignored(d.id);
  const words = `${known ? `${v}: ${m.sayOf(d)}` : "not read yet"}${off ? `; ${off}` : ""}`;
  const ccText = d.print(m.selection);
  return (
    <g class={`control knob ${known ? "" : "unread"} ${off ? "ignored" : ""}`} role="slider" tabindex={0} aria-label={`${d.label} (${ccText})`} aria-valuemin={lo} aria-valuemax={hi} aria-valuenow={known ? val : undefined} aria-valuetext={words} data-knob={d.id}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const touch = e.pointerType !== "mouse";
        e.currentTarget.setPointerCapture?.(e.pointerId);
        drag.current = { y: e.clientY, x: e.clientX, v: val, touch, axis: touch ? "" : "y", lastX: e.clientX };
      }}
      onPointerMove={(e) => {
        const g = drag.current;
        if (!g) return;
        if (g.touch) {
          const dx = e.clientX - g.x, dy = e.clientY - g.y;
          if (!g.axis) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
            g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
            g.y = e.clientY; // the turn starts from here, so the first steps don't jump
          }
          if (g.axis === "x") {
            const wrap = (e.currentTarget as Element).closest(".facewrap");
            if (wrap) wrap.scrollLeft -= e.clientX - g.lastX;
            g.lastX = e.clientX;
            return;
          }
          return set(g.v + (g.y - e.clientY) / (e.shiftKey ? 4 * pull : pull));
        }
        set(g.v + (g.y - e.clientY + (e.clientX - g.x) * 0.6) / (e.shiftKey ? 4 * pull : pull));
      }}
      onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => {
        // only a knob that has the focus: otherwise the wheel scrolls the page, as over anything else
        if (!wheelTurns(e.currentTarget, typeof document === "undefined" ? null : document.activeElement)) return;
        e.preventDefault();
        set(val - Math.sign(e.deltaY) * (e.shiftKey || few ? 1 : 3));
      }}
      onKeyDown={(e) => {
        const s = e.shiftKey || few ? 1 : 3, page = few ? 4 : 16;
        const n = { ArrowUp: val + s, ArrowRight: val + s, ArrowDown: val - s, ArrowLeft: val - s, PageUp: val + page, PageDown: val - page, Home: lo, End: hi }[e.key];
        if (n === undefined) return;
        e.preventDefault();
        set(n);
      }}>
      <title>{`${d.label} (${ccText}): ${words}${d.follows ? `. Follows ${d.follows}` : ""}`}</title>
      <Ring x={k.x} y={k.y} r={r + 30} />
      {k.ring === "solid" ? (
        <>
          <circle cx={k.x} cy={k.y} r={r + 20} fill={BLUE} />
          <circle cx={k.x} cy={k.y} r={r + 8} fill="#2a3140" />
        </>
      ) : (
        <>
          <circle cx={k.x} cy={k.y} r={r + 20} fill="#30343a" />
          {Array.from({ length: 11 }, (_, i) => {
            const a = ((-135 + 27 * i - 90) * Math.PI) / 180;
            return <circle key={i} cx={k.x + (r + 12) * Math.cos(a)} cy={k.y + (r + 12) * Math.sin(a)} r={4.5} fill={BLUE} />;
          })}
        </>
      )}
      <circle cx={k.x} cy={k.y} r={r} fill="#121315" />
      <circle cx={k.x} cy={k.y - 4} r={r - 10} fill="#1c1d20" />
      {known ? <line x1={k.x + (r - 30) * Math.cos(t)} y1={k.y + (r - 30) * Math.sin(t)} x2={k.x + (r - 4) * Math.cos(t)} y2={k.y + (r - 4) * Math.sin(t)} stroke="#f2f2f2" stroke-width={7} stroke-linecap="round" />
        : <text x={k.x} y={k.y + 9} class="print notread small" text-anchor="middle">?</text>}
      <text x={k.x} y={k.y + r + 48} class={`print lbl ${k.dark ? "ondark" : ""}`} text-anchor="middle">{d.label}</text>
      <text x={k.x} y={k.y + r + 76} class={`print cc ${k.dark ? "ondark" : ""}`} text-anchor="middle">{ccText}</text>
    </g>
  );
}

function SwitchView({ s, m }: { s: P["switches"][number]; m: Model }) {
  const d = switchById.get(s.id);
  if (!d) return null;
  const n = d.positions.length;
  const pos = m.switchValue(s.id);
  const can = m.mode === "demo";
  const at = pos ?? 0;
  const go = (i: number) => can && m.flip(s.id, Math.max(0, Math.min(n - 1, i)));
  const why = can ? "" : m.mode === "unit" ? ": set it on the unit; the page can't move the switches yet" : "";
  const off = m.ignored(s.id);
  const said = `${d.label}: ${pos === null ? "not read" : d.positions[at]}${why}${off ? `; ${off}` : ""}`;
  const x0 = s.x - s.w / 2;
  return (
    <g class={`control switch ${can ? "" : "off"} ${off ? "ignored" : ""}`} role="slider" tabindex={0} aria-label={d.label} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={at} aria-valuetext={said} aria-disabled={can ? undefined : "true"} data-switch={s.id}
      onClick={(e) => {
        const b = (e.currentTarget.querySelector(".slot") as SVGGraphicsElement).getBoundingClientRect();
        go(n === 2 ? 1 - at : Math.round(((e.clientX - b.left) / b.width) * (n - 1)));
      }}
      onKeyDown={(e) => {
        const to = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, " ": (at + 1) % n, Enter: (at + 1) % n }[e.key];
        if (to === undefined) return;
        e.preventDefault();
        go(to);
      }}>
      <title>{`${said}. ${d.sends}`}</title>
      <RingBox x={x0 - 10} y={s.y - 26} w={s.w + 20} h={52} />
      <rect class="slot" x={x0} y={s.y - 16} width={s.w} height={32} rx={4} fill="#0c0c0d" stroke="#555" />
      {pos !== null && <rect x={x0 + 8 + ((s.w - 40) * at) / Math.max(1, n - 1)} y={s.y - 12} width={24} height={24} rx={3} fill="#2b2c2f" stroke="#999" />}
      {d.positions.map((l, i) => (
        <text key={l} x={x0 + 20 + ((s.w - 40) * i) / Math.max(1, n - 1)} y={s.y + 44} class={`print sl ${s.dark ? "ondark" : ""} ${pos === i ? "now" : ""}`} text-anchor="middle">{l}</text>
      ))}
      <text x={s.x} y={s.y + 72} class={`print lbl ${s.dark ? "ondark" : ""}`} text-anchor="middle">{d.label}</text>
    </g>
  );
}
export { KNOBS, SWITCHES };
