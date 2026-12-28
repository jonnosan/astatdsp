/** The demo unit's voice, in WebAudio: a sketch of the A-Station's engine, not the engine. Per voice three oscillators (saw or
 *  pulse, octave, semitone, detune, LFO 1 and the mod envelope to pitch), noise, a 12 or 24 dB low-pass with resonance, key
 *  tracking, LFO 2 and the mod envelope on the cutoff, the amp envelope; eight voices, the oldest taken when all sound; glide;
 *  a short reverb on CC 91. Curves are `params.ts`'s, approximate. Not modelled: ring mod, sync, FM, the other effects, the
 *  arpeggiator, the LFO's S/H (played as a square), PWM from LFO 2.
 *
 *  It is made only on a click (the browser's rule for sound) and only where there is an AudioContext: never in the tests. */
import { curve } from "./params.js";

export interface Patch {
  get(key: string): number;
  sw(key: string): number;
}

const VOICES = 8;

class Voice {
  readonly note: number;
  started: number;
  private oscs: OscillatorNode[] = [];
  private amp: GainNode;
  private filters: BiquadFilterNode[] = [];
  private stopAt = 0;
  constructor(private readonly s: Synth, note: number, vel: number, from: number | null, p: Patch) {
    const ctx = s.ctx, t = ctx.currentTime;
    this.note = note;
    this.started = t;
    this.amp = ctx.createGain();
    this.amp.gain.value = 0;
    const slope = p.sw("slope") === 1 ? 2 : 1;
    const res = p.get("cc106") / 127;
    let last: AudioNode = this.amp;
    for (let i = slope - 1; i >= 0; i--) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.Q.value = slope === 2 ? 0.5 + res * res * 9 : 0.7 + res * res * 18;
      this.filters.unshift(f);
      f.connect(last);
      last = f;
    }
    const pre = ctx.createGain();
    pre.gain.value = 0.22 * (0.4 + (0.6 * vel) / 127);
    pre.connect(this.filters[0] as BiquadFilterNode);
    this.amp.connect(s.out);
    // cutoff, key tracking, the mod envelope, LFO 2
    const kt = p.get("n11") / 127;
    const base = Math.min(ctx.sampleRate / 2 - 100, curve.cutoff(p.get("cc105")) * 2 ** (((note - 60) / 12) * kt));
    const depth = curve.depth(p.get("cc107")) * 7 * 1200;
    const [mA, mD, mS] = [curve.attack(p.get("cc114")), curve.time(p.get("cc115")), p.get("cc116") / 127];
    for (const f of this.filters) {
      f.frequency.value = base;
      f.detune.setValueAtTime(0, t);
      f.detune.linearRampToValueAtTime(depth, t + mA);
      f.detune.setTargetAtTime(depth * mS, t + mA, mD / 3);
      s.lfo2Gain.connect(f.detune);
    }
    // oscillators
    const levels = [p.get("cc72"), p.get("cc73"), p.get("cc74")]; // not the mix knob's place: a stored sound can have levels that it can't make
    const pitchEnv = (o: number) => curve.depth(p.get(`cc${44 + 8 * o}`)) * 2400;
    for (let o = 0; o < 3; o++) {
      if (!levels[o]) continue;
      const osc = ctx.createOscillator();
      const pulse = p.sw(`oscWave${o}`) === 1;
      if (pulse) osc.setPeriodicWave(s.pulseWave(curve.pulse(p.get(`cc${45 + 8 * o}`))));
      else osc.type = "sawtooth";
      const semis = (p.sw(`octave${o}`) - 1) * 12 + curve.semis(p.get(`cc${40 + 8 * o}`));
      const hz = (n: number) => 440 * 2 ** ((n + semis - 69) / 12);
      osc.frequency.value = hz(note);
      const glide = curve.porta(p.get("cc5"));
      if (from !== null && glide > 0) {
        osc.frequency.setValueAtTime(hz(from), t);
        osc.frequency.setTargetAtTime(hz(note), t, glide / 3);
      }
      osc.detune.setValueAtTime(curve.cents(p.get(`cc${41 + 8 * o}`)), t);
      const pe = pitchEnv(o);
      if (pe) {
        osc.detune.linearRampToValueAtTime(curve.cents(p.get(`cc${41 + 8 * o}`)) + pe, t + mA);
        osc.detune.setTargetAtTime(curve.cents(p.get(`cc${41 + 8 * o}`)) + pe * mS, t + mA, mD / 3);
      }
      const vib = ctx.createGain();
      const d = curve.depth(p.get(`cc${43 + 8 * o}`));
      vib.gain.value = Math.sign(d) * d * d * 1200;
      s.lfo1Fade.connect(vib);
      vib.connect(osc.detune);
      const g = ctx.createGain();
      g.gain.value = (levels[o] ?? 0) / 127;
      osc.connect(g).connect(pre);
      osc.start(t);
      this.oscs.push(osc);
    }
    const noise = p.get("cc75");
    if (noise && s.noise) {
      const n = ctx.createBufferSource();
      n.buffer = s.noise;
      n.loop = true;
      const g = ctx.createGain();
      g.gain.value = (0.7 * noise) / 127;
      n.connect(g).connect(pre);
      n.start(t);
      this.oscs.push(n as unknown as OscillatorNode);
    }
    // the amp envelope
    const [a, dcy, sus] = [curve.attack(p.get("cc108")), curve.time(p.get("cc109")), p.get("cc110") / 127];
    const g = this.amp.gain;
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(1, t + a);
    g.setTargetAtTime(sus, t + a, dcy / 3);
  }
  release(p: Patch, now = this.s.ctx.currentTime) {
    if (this.stopAt) return;
    const r = curve.time(p.get("cc111"));
    const g = this.amp.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(0, now, r / 4);
    this.stopAt = now + r * 1.5 + 0.05;
    for (const o of this.oscs) o.stop(this.stopAt);
    setTimeout(() => this.amp.disconnect(), (this.stopAt - now) * 1000 + 200);
  }
  get released() {
    return this.stopAt > 0;
  }
}

export class Synth {
  readonly ctx: AudioContext;
  readonly out: GainNode;
  readonly lfo2Gain: GainNode;
  readonly lfo1Fade: GainNode;
  readonly noise: AudioBuffer | null;
  private lfo1: OscillatorNode;
  private lfo2: OscillatorNode;
  private master: GainNode;
  private wet: GainNode;
  private voices: Voice[] = [];
  private lastNote: number | null = null;
  private waves = new Map<number, PeriodicWave>();

  /** null where the browser has no WebAudio. */
  static make(): Synth | null {
    const C = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
    return C ? new Synth(new C()) : null;
  }
  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);
    this.out = ctx.createGain();
    this.out.connect(this.master);
    // a short reverb: decaying noise as the room
    const verb = ctx.createConvolver();
    const len = Math.round(ctx.sampleRate * 1.6), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
    }
    verb.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0;
    this.out.connect(this.wet).connect(verb).connect(this.master);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const nd = this.noise.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.lfo1 = ctx.createOscillator();
    this.lfo2 = ctx.createOscillator();
    this.lfo1Fade = ctx.createGain();
    this.lfo2Gain = ctx.createGain();
    this.lfo1.connect(this.lfo1Fade);
    this.lfo2.connect(this.lfo2Gain);
    this.lfo1.start();
    this.lfo2.start();
  }
  pulseWave(width: number) {
    const k = Math.round(width * 40);
    let w = this.waves.get(k);
    if (!w) {
      const n = 64, re = new Float32Array(n), im = new Float32Array(n), d = k / 40;
      for (let i = 1; i < n; i++) im[i] = (2 / (i * Math.PI)) * Math.sin(i * Math.PI * d);
      w = this.ctx.createPeriodicWave(re, im);
      this.waves.set(k, w);
    }
    return w;
  }
  /** The parts that change while notes sound: volume, LFO rates and shapes, LFO 2's depth, the reverb send. */
  update(p: Patch) {
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(p.get("cc7") / 127, t, 0.02);
    this.wet.gain.setTargetAtTime((0.6 * p.get("cc91")) / 127, t, 0.05);
    const shapes: OscillatorType[] = ["triangle", "sawtooth", "square", "square"];
    this.lfo1.type = shapes[p.sw("lfoWave0")] ?? "triangle";
    this.lfo2.type = shapes[p.sw("lfoWave1")] ?? "triangle";
    this.lfo1.frequency.setTargetAtTime(Math.min(1000, curve.lfoHz(p.get("cc80"))), t, 0.02);
    this.lfo2.frequency.setTargetAtTime(Math.min(1000, curve.lfoHz(p.get("cc83"))), t, 0.02);
    this.lfo2Gain.gain.setTargetAtTime(curve.depth(p.get("cc102")) * 2400, t, 0.02);
  }
  noteOn(note: number, vel: number, p: Patch) {
    void this.ctx.resume();
    this.update(p);
    this.noteOff(note, p);
    const sounding = this.voices.filter((v) => !v.released);
    if (sounding.length >= VOICES) sounding.sort((a, b) => a.started - b.started)[0]?.release(p);
    const t = this.ctx.currentTime;
    this.lfo1Fade.gain.cancelScheduledValues(t);
    this.lfo1Fade.gain.setValueAtTime(curve.lfoDelay(p.get("cc82")) > 0 ? 0 : 1, t);
    this.lfo1Fade.gain.linearRampToValueAtTime(1, t + curve.lfoDelay(p.get("cc82")) + 0.001);
    this.voices.push(new Voice(this, note, vel, this.lastNote, p));
    this.voices = this.voices.filter((v) => !v.released || v.note === note);
    this.lastNote = note;
  }
  noteOff(note: number, p: Patch) {
    for (const v of this.voices) if (v.note === note && !v.released) v.release(p);
  }
  allOff(p: Patch) {
    for (const v of this.voices) v.release(p);
    this.voices = [];
  }
  get sounding() {
    return this.voices.filter((v) => !v.released).length;
  }
  close() {
    void this.ctx.close();
  }
}
