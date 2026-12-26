/** The A-Station's front panel, live (W6), drawn from `panel.json` with the labels and CCs of `params.ts` (G5). The kit's
 *  `Panel` has no 7-segment display, no slide switch of four positions and no printed CC, so this page draws its own; the
 *  rules are the kit's: no MIDI here, values in and actions out, every control reachable by keyboard, "lit" said in words.
 *
 *  - The display and the lights are what op 07 last read; until then they are drawn dark and say "not read".
 *  - The LFO light and the phones socket are drawn and marked: the page can't read the one and has nothing to do with the other.
 *  - Knobs turn by drag (up or right), mouse wheel once focused, arrow keys; Shift for fine steps. Switches by click or arrows.
 *  - On a real unit the switches are dimmed: their events aren't traced yet, so the page can't move them. */
import { useRef } from "preact/hooks";
import type { Model } from "../model.js";
import panelJson from "../panel.json";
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
const enter = (e: KeyboardEvent) => e.key === "Enter" || e.key === " ";

export function Face({ m }: { m: Model }) {
  const p = m.panel;
  const read = !!p;
  const [x, y, w, h] = panel.view;
  const lit = (bit: number) => !!p && !((p.pbdr >> bit) & 1);
  return (
    <>
    <p class="dim small facehint" id="face-hint">Swipe the panel sideways to see all of it.</p>
    <div class="facewrap">
      <svg class={`face ${m.linked ? "" : "unlinked"}`} viewBox={`${x} ${y} ${w} ${h}`} role="group" aria-label="A-Station front panel">
        {panel.shapes.map((s, i) => <rect key={i} x={s.x} y={s.y} width={s.w} height={s.h} fill={s.fill} />)}
        {panel.texts.map((t, i) => (
          <text key={i} x={t.x} y={t.y} font-size={t.size} fill={t.fill} font-weight={t.weight} text-anchor={t.anchor} letter-spacing={t.spacing} opacity={t.opacity} class="print">{t.text}</text>
        ))}
        <g role="img" aria-label="phones socket (nothing the page does)">
          <circle cx={panel.phones.x} cy={panel.phones.y} r={30} fill="#111" stroke="#888" stroke-width={4} />
          <text x={panel.phones.x} y={panel.phones.y + 75} class="print wl" text-anchor="middle">phones</text>
        </g>
        <g role="img" aria-label="LFO light: the page can't read it">
          <title>The LFO light: the page can't read it</title>
          <circle cx={panel.lfoLed.x} cy={panel.lfoLed.y} r={9} fill="#4a1515" stroke="#777" stroke-dasharray="3 3" />
        </g>
        <circle cx={panel.fnLed.x} cy={panel.fnLed.y} r={8} fill={lit(panel.fnLed.bit) ? "#ff2a2a" : "#5a1414"} class={lit(panel.fnLed.bit) ? "glow" : ""} aria-label={lit(panel.fnLed.bit) ? "FUNCTION light, lit" : "FUNCTION light"} role="img" />
        <Display m={m} />
        {panel.leds.map((l) => (
          <g key={l.bit} role="img" aria-label={`${l.label}${lit(l.bit) ? ", lit" : ""}${read ? "" : ", not read"}`}>
            <text x={955} y={l.y + 6} class="print led">{l.label}</text>
            <circle cx={l.x} cy={l.y} r={9} fill={lit(l.bit) ? "#ff2a2a" : "#4a1515"} class={lit(l.bit) ? "glow" : ""} />
          </g>
        ))}
        {panel.keys.map((k) => <KeyView key={k.code + k.label} k={k} m={m} />)}
        {panel.knobs.map((k) => {
          const d = knobById.get(k.id);
          return d ? <KnobView key={k.id} k={k} d={d} m={m} /> : null;
        })}
        {panel.switches.map((s) => <SwitchView key={s.id} s={s} m={m} />)}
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

function KeyView({ k, m }: { k: P["keys"][number]; m: Model }) {
  const down = useRef(false);
  const held = m.keys?.state().down.has(k.code) ?? false;
  const set = (on: boolean) => {
    if (down.current === on) return;
    down.current = on;
    on ? m.keyDown(k.code) : m.keyUp(k.code);
  };
  const name = `${k.label === "♪" ? "AUDITION (demo)" : k.label === "SELECT" ? "SELECT (mode)" : `Key ${k.label}`}${k.sub && k.label !== "♪" && k.label !== "SELECT" ? `, ${k.sub}` : ""}`;
  const subY = k.y + k.h + (k.big ? 44 : 22);
  return (
    <g class={`control key ${held ? "down" : ""}`} role="button" tabindex={0} aria-label={name} data-code={k.code}
      onPointerDown={(e) => (e.button === 0 && (e.currentTarget.setPointerCapture(e.pointerId), set(true)))}
      onPointerUp={() => set(false)} onPointerCancel={() => set(false)} onBlur={() => set(false)}
      onKeyDown={(e) => enter(e) && (e.preventDefault(), !e.repeat && set(true))} onKeyUp={(e) => enter(e) && set(false)}>
      <title>{name}</title>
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
  const val = v ?? 64;
  const drag = useRef<{ y: number; x: number; v: number } | null>(null);
  const set = (n: number) => m.turn(d, n);
  const angle = -135 + (270 * val) / 127;
  const t = ((angle - 90) * Math.PI) / 180, r = k.r;
  const words = known ? `${val}: ${d.say(val)}` : "not read yet";
  const ccText = d.print(m.selection);
  return (
    <g class="control knob" role="slider" tabindex={0} aria-label={`${d.label} (${ccText})`} aria-valuemin={0} aria-valuemax={127} aria-valuenow={val} aria-valuetext={words} data-knob={d.id}
      onPointerDown={(e) => (e.currentTarget.setPointerCapture(e.pointerId), (drag.current = { y: e.clientY, x: e.clientX, v: val }))}
      onPointerMove={(e) => {
        const g = drag.current;
        if (g) set(g.v + (g.y - e.clientY + (e.clientX - g.x) * 0.6) / (e.shiftKey ? 6 : 1.5));
      }}
      onPointerUp={() => (drag.current = null)} onPointerCancel={() => (drag.current = null)}
      onWheel={(e) => {
        if (document.activeElement !== e.currentTarget) return;
        e.preventDefault();
        set(val - Math.sign(e.deltaY) * (e.shiftKey ? 1 : 3));
      }}
      onKeyDown={(e) => {
        const s = e.shiftKey ? 1 : 3;
        const n = { ArrowUp: val + s, ArrowRight: val + s, ArrowDown: val - s, ArrowLeft: val - s, PageUp: val + 16, PageDown: val - 16, Home: 0, End: 127 }[e.key];
        if (n === undefined) return;
        e.preventDefault();
        set(n);
      }}>
      <title>{`${d.label} (${ccText}): ${words}${d.follows ? `. Follows ${d.follows}` : ""}`}</title>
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
      <line x1={k.x + (r - 30) * Math.cos(t)} y1={k.y + (r - 30) * Math.sin(t)} x2={k.x + (r - 4) * Math.cos(t)} y2={k.y + (r - 4) * Math.sin(t)} stroke={known ? "#f2f2f2" : "#777"} stroke-width={7} stroke-linecap="round" />
      <text x={k.x} y={k.y + r + 46} class={`print lbl ${k.dark ? "ondark" : ""}`} text-anchor="middle">{d.label}</text>
      <text x={k.x} y={k.y + r + 70} class="print cc" text-anchor="middle">{ccText}</text>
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
  const said = `${d.label}: ${pos === null ? "not read" : d.positions[at]}${why}`;
  const x0 = s.x - s.w / 2;
  return (
    <g class={`control switch ${can ? "" : "off"}`} role="slider" tabindex={0} aria-label={d.label} aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={at} aria-valuetext={said} aria-disabled={can ? undefined : "true"} data-switch={s.id}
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
