/**
 * The score and the weather bed. Everything here is synthesised in the browser, so there
 * are no tracks to license or download.
 *
 * The score is one slow progression in D minor played by layers: strings, a bass, a plucked
 * melody, and for the replay a fife, a field drum and low strings marking time. A mood sets
 * how loud each layer is, so moving from planning into the replay tightens the same music
 * instead of cutting to another piece.
 *
 * The wind is a separate bed that rises with the weather on the board. It follows the
 * sound switch; the score has its own switch, saved under `frost-music`.
 */

import { audioBus, isMuted } from "./feedback";

export type Mood = "menu" | "planning" | "replay" | "victory" | "defeat";

const MUSIC_KEY = "frost-music";
const MUSIC_LEVEL = 0.42;
const BPM = 72;
const BEAT = 60 / BPM;
const BAR = BEAT * 4;

type Layer = "pad" | "bass" | "pluck" | "fife" | "drum" | "low";
const LAYERS: readonly Layer[] = ["pad", "bass", "pluck", "fife", "drum", "low"];

const MIX: Record<Mood, Record<Layer, number>> = {
  menu: { pad: 0.9, bass: 0.6, pluck: 0.8, fife: 0, drum: 0, low: 0 },
  planning: { pad: 0.75, bass: 0.7, pluck: 1, fife: 0, drum: 0, low: 0 },
  replay: { pad: 1, bass: 1, pluck: 0.2, fife: 0.9, drum: 1, low: 1 },
  victory: { pad: 1, bass: 0.8, pluck: 0.9, fife: 0.5, drum: 0, low: 0 },
  defeat: { pad: 0.7, bass: 0.5, pluck: 0.25, fife: 0, drum: 0, low: 0 },
};

interface Chord {
  /** MIDI note of the root, in the octave below middle C. */
  readonly root: number;
  readonly minor: boolean;
  /** The dominant borrows C sharp from the harmonic minor. */
  readonly raised?: boolean;
}

const Dm: Chord = { root: 50, minor: true };
const Bb: Chord = { root: 46, minor: false };
const F: Chord = { root: 53, minor: false };
const C: Chord = { root: 48, minor: false };
const Gm: Chord = { root: 43, minor: true };
const A: Chord = { root: 45, minor: false, raised: true };

/** Two eight-bar sentences; the second opens in the relative major before coming home. */
const PROGRESSION: readonly Chord[] = [Dm, Bb, F, C, Dm, Gm, Bb, A, F, C, Gm, Dm, Bb, F, Gm, A];

const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;

/** D natural minor from D3 up, as MIDI notes. */
function scale(raised: boolean): number[] {
  const pcs = [2, 4, 5, 7, 9, 10, raised ? 1 : 0];
  const notes: number[] = [];
  for (let midi = 50; midi <= 88; midi += 1) {
    if (pcs.includes(midi % 12)) notes.push(midi);
  }
  return notes;
}

interface MotifNote {
  /** Eighth-note slot in the bar, 0 to 7. */
  readonly slot: number;
  /** Scale steps above the chord root. */
  readonly step: number;
}

const RHYTHMS: readonly (readonly number[])[] = [
  [0, 3, 6],
  [0, 2, 6],
  [2, 4, 7],
  [0, 4],
  [4, 6, 7],
  [0, 3, 4, 6],
  [0],
  [1, 2, 4],
];
const CHORD_STEPS = [0, 2, 4, 7, 9];

/** A two-bar idea: a rhythm for each bar and a line that walks by step between chord tones. */
function writeMotif(): MotifNote[][] {
  let step = pick([2, 4, 7]);
  const bars: MotifNote[][] = [];
  for (let bar = 0; bar < 2; bar += 1) {
    const rhythm = bar === 1 && Math.random() < 0.35 ? [0] : pick(RHYTHMS);
    const notes: MotifNote[] = [];
    for (const slot of rhythm) {
      step = Math.max(0, Math.min(9, step + pick([-2, -1, -1, 1, 1, 2])));
      if (slot % 4 === 0) {
        step = CHORD_STEPS.reduce((best, tone) => (Math.abs(tone - step) < Math.abs(best - step) ? tone : best));
      }
      notes.push({ slot, step });
    }
    bars.push(notes);
  }
  return bars;
}

/**
 * The instruments, bound to one audio context. It only ever schedules ahead from a given
 * time, so the same code plays live and renders offline for level checks.
 */
export class Score {
  readonly out: GainNode;
  private readonly layers: Record<Layer, GainNode>;
  private readonly hall: GainNode;
  private readonly noise: AudioBuffer;
  private motifA = writeMotif();
  private motifB = writeMotif();
  private readonly ac: BaseAudioContext;

  constructor(ac: BaseAudioContext, destination: AudioNode) {
    this.ac = ac;
    this.out = ac.createGain();
    this.out.connect(destination);

    const convolver = ac.createConvolver();
    convolver.buffer = hallImpulse(ac);
    const wet = ac.createGain();
    wet.gain.value = 0.55;
    this.hall = ac.createGain();
    this.hall.connect(convolver);
    convolver.connect(wet);
    wet.connect(this.out);

    const make = (): GainNode => {
      const gain = ac.createGain();
      gain.gain.value = 0;
      gain.connect(this.out);
      return gain;
    };
    this.layers = { pad: make(), bass: make(), pluck: make(), fife: make(), drum: make(), low: make() };

    const length = Math.floor(ac.sampleRate * 0.4);
    this.noise = ac.createBuffer(1, length, ac.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  }

  /** Move every layer toward a mood's mix. `seconds` is roughly how long the change takes. */
  mix(mood: Mood, at: number, seconds = 1.2): void {
    for (const layer of LAYERS) {
      this.layers[layer].gain.setTargetAtTime(MIX[mood][layer], at, seconds / 3);
    }
  }

  private send(node: AudioNode, amount: number): void {
    const send = this.ac.createGain();
    send.gain.value = amount;
    node.connect(send);
    send.connect(this.hall);
  }

  /** One bar of every layer, starting at `at`. */
  bar(index: number, at: number): void {
    const chord = PROGRESSION[index % PROGRESSION.length]!;
    if (index > 0 && index % 32 === 0) this.motifB = writeMotif();
    if (index > 0 && index % 64 === 0) this.motifA = writeMotif();

    this.strings(chord, at);
    this.bassNote(chord, at);

    // A A B A over eight bars; the last bar of each sentence rests on the root.
    const phrase = Math.floor((index % 8) / 2);
    const motif = phrase === 2 ? this.motifB : this.motifA;
    const closing = index % 8 === 7;
    const notes: readonly MotifNote[] = closing ? [{ slot: 0, step: 7 }] : motif[index % 2]!;
    this.melody(chord, notes, at, closing);

    this.drums(index, at);
    this.lowStrings(chord, at);
  }

  private strings(chord: Chord, at: number): void {
    const ac = this.ac;
    const third = chord.minor ? 3 : 4;
    const notes = [chord.root, chord.root + 7, chord.root + 12, chord.root + 12 + third];
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.Q.value = 0.4;
    filter.frequency.setValueAtTime(520, at);
    filter.frequency.linearRampToValueAtTime(1150, at + BAR * 0.6);
    filter.frequency.linearRampToValueAtTime(700, at + BAR + 1.4);
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(0.11, at + 1.1);
    env.gain.setValueAtTime(0.11, at + BAR - 0.2);
    env.gain.linearRampToValueAtTime(0.0001, at + BAR + 1.6);
    filter.connect(env);
    env.connect(this.layers.pad);
    this.send(env, 0.5);
    for (const note of notes) {
      for (const cents of [-7, 6]) {
        const osc = ac.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = hz(note);
        osc.detune.value = cents;
        osc.connect(filter);
        osc.start(at);
        osc.stop(at + BAR + 1.7);
      }
    }
  }

  private bassNote(chord: Chord, at: number): void {
    const ac = this.ac;
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(0.2, at + 0.25);
    env.gain.setValueAtTime(0.2, at + BAR - 0.4);
    env.gain.linearRampToValueAtTime(0.0001, at + BAR + 0.3);
    env.connect(this.layers.bass);
    for (const [type, octave, level] of [
      ["sine", -12, 1],
      ["triangle", 0, 0.35],
    ] as const) {
      const osc = ac.createOscillator();
      osc.type = type;
      osc.frequency.value = hz(chord.root + octave);
      const gain = ac.createGain();
      gain.gain.value = level;
      osc.connect(gain);
      gain.connect(env);
      osc.start(at);
      osc.stop(at + BAR + 0.4);
    }
  }

  private melody(chord: Chord, notes: readonly MotifNote[], at: number, closing: boolean): void {
    const tones = scale(chord.raised === true);
    // The chord root, lifted into the octave above middle C.
    let base = chord.root + 12;
    while (base < 60) base += 12;
    const origin = tones.indexOf(base);
    if (origin < 0) return;
    notes.forEach((note, i) => {
      const midi = tones[Math.min(tones.length - 1, origin + note.step)]!;
      const start = at + note.slot * (BEAT / 2);
      const nextSlot = notes[i + 1]?.slot ?? 8;
      const held = closing ? BAR * 0.9 : Math.min(BEAT * 1.5, (nextSlot - note.slot) * (BEAT / 2));
      this.pluck(midi, start, closing ? 0.16 : note.slot % 4 === 0 ? 0.15 : 0.11);
      this.fife(midi + 12, start, held);
    });
  }

  private pluck(midi: number, at: number, level: number): void {
    const ac = this.ac;
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(level, at + 0.006);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 2.2);
    const filter = ac.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(4200, at);
    filter.frequency.exponentialRampToValueAtTime(900, at + 1.2);
    filter.connect(env);
    env.connect(this.layers.pluck);
    this.send(env, 0.7);
    for (const [type, ratio, gain] of [
      ["triangle", 1, 1],
      ["sine", 2, 0.28],
      ["sine", 3, 0.08],
    ] as const) {
      const osc = ac.createOscillator();
      osc.type = type;
      osc.frequency.value = hz(midi) * ratio;
      const g = ac.createGain();
      g.gain.value = gain;
      osc.connect(g);
      g.connect(filter);
      osc.start(at);
      osc.stop(at + 2.3);
    }
  }

  /** A wooden fife: a near-pure tone with breath on the attack and a late, shallow vibrato. */
  private fife(midi: number, at: number, held: number): void {
    const ac = this.ac;
    const end = at + held;
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(0.085, at + 0.04);
    env.gain.setValueAtTime(0.075, Math.max(at + 0.05, end - 0.06));
    env.gain.linearRampToValueAtTime(0.0001, end + 0.05);
    env.connect(this.layers.fife);
    this.send(env, 0.45);

    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.value = hz(midi);
    const overtone = ac.createOscillator();
    overtone.type = "sine";
    overtone.frequency.value = hz(midi) * 2;
    const overtoneGain = ac.createGain();
    overtoneGain.gain.value = 0.22;
    const vibrato = ac.createOscillator();
    vibrato.frequency.value = 5.4;
    const depth = ac.createGain();
    depth.gain.setValueAtTime(0, at);
    depth.gain.linearRampToValueAtTime(hz(midi) * 0.006, at + Math.min(0.5, held));
    vibrato.connect(depth);
    depth.connect(osc.frequency);
    osc.connect(env);
    overtone.connect(overtoneGain);
    overtoneGain.connect(env);

    const breath = ac.createBufferSource();
    breath.buffer = this.noise;
    const breathFilter = ac.createBiquadFilter();
    breathFilter.type = "bandpass";
    breathFilter.frequency.value = hz(midi) * 2;
    breathFilter.Q.value = 2;
    const breathGain = ac.createGain();
    breathGain.gain.setValueAtTime(0.5, at);
    breathGain.gain.exponentialRampToValueAtTime(0.02, at + 0.12);
    breath.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(env);

    for (const node of [osc, overtone, vibrato]) {
      node.start(at);
      node.stop(end + 0.08);
    }
    breath.start(at);
    breath.stop(at + 0.2);
  }

  private snare(at: number, level: number): void {
    const ac = this.ac;
    const src = ac.createBufferSource();
    src.buffer = this.noise;
    const high = ac.createBiquadFilter();
    high.type = "highpass";
    high.frequency.value = 900;
    const band = ac.createBiquadFilter();
    band.type = "peaking";
    band.frequency.value = 2300;
    band.gain.value = 6;
    const env = ac.createGain();
    env.gain.setValueAtTime(0.42 * level, at);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.13);
    src.connect(high);
    high.connect(band);
    band.connect(env);
    env.connect(this.layers.drum);
    this.send(env, 0.25);
    src.start(at, Math.random() * 0.2);
    src.stop(at + 0.15);

    // The shell under the wires.
    const shell = ac.createOscillator();
    shell.type = "triangle";
    shell.frequency.setValueAtTime(200, at);
    shell.frequency.exponentialRampToValueAtTime(150, at + 0.07);
    const shellEnv = ac.createGain();
    shellEnv.gain.setValueAtTime(0.22 * level, at);
    shellEnv.gain.exponentialRampToValueAtTime(0.0001, at + 0.09);
    shell.connect(shellEnv);
    shellEnv.connect(this.layers.drum);
    shell.start(at);
    shell.stop(at + 0.1);
  }

  private bassDrum(at: number, level: number, destination: AudioNode = this.layers.drum): void {
    const ac = this.ac;
    const osc = ac.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(92, at);
    osc.frequency.exponentialRampToValueAtTime(44, at + 0.22);
    const env = ac.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.linearRampToValueAtTime(0.6 * level, at + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0001, at + 0.5);
    osc.connect(env);
    env.connect(destination);
    this.send(env, 0.2);
    osc.start(at);
    osc.stop(at + 0.55);
  }

  /** A field-drum cadence in sixteenths, with a roll into every fourth bar. */
  private drums(index: number, at: number): void {
    const sixteenth = BEAT / 4;
    const cadence = [1, 0, 0, 0.45, 0.8, 0, 0, 0.45, 1, 0, 0.4, 0.5, 0.8, 0.3, 0.5, 0.6];
    const rolling = index % 4 === 3;
    cadence.forEach((level, slot) => {
      if (rolling && slot >= 12) return;
      if (level > 0) this.snare(at + slot * sixteenth, level);
    });
    if (rolling) {
      for (let i = 0; i < 8; i += 1) this.snare(at + 12 * sixteenth + i * (sixteenth / 2), 0.3 + i * 0.09);
    }
    this.bassDrum(at, 1);
    this.bassDrum(at + BEAT * 2, 0.8);
  }

  /** Low strings marking time in eighths: root, root, fifth. */
  private lowStrings(chord: Chord, at: number): void {
    const ac = this.ac;
    const figure = [0, 0, 7, 0, 0, 7, 12, 7];
    figure.forEach((interval, slot) => {
      const start = at + slot * (BEAT / 2);
      const osc = ac.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = hz(chord.root - 12 + interval);
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(900, start);
      filter.frequency.exponentialRampToValueAtTime(260, start + 0.22);
      const env = ac.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(slot === 0 ? 0.3 : 0.21, start + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, start + 0.27);
      osc.connect(filter);
      filter.connect(env);
      env.connect(this.layers.low);
      this.send(env, 0.2);
      osc.start(start);
      osc.stop(start + 0.3);
    });
  }

  /** A short brass figure over the score: rising and major for a win, falling for a loss. */
  sting(kind: "victory" | "defeat", at: number): void {
    const ac = this.ac;
    const notes =
      kind === "victory"
        ? [
            { midi: 62, start: 0, held: 0.3 },
            { midi: 66, start: 0.22, held: 0.3 },
            { midi: 69, start: 0.44, held: 0.3 },
            { midi: 74, start: 0.66, held: 2.6 },
            { midi: 69, start: 0.66, held: 2.6 },
            { midi: 62, start: 0.66, held: 2.6 },
          ]
        : [
            { midi: 50, start: 0, held: 0.9 },
            { midi: 48, start: 0.8, held: 0.9 },
            { midi: 46, start: 1.6, held: 0.9 },
            { midi: 45, start: 2.4, held: 2.4 },
          ];
    for (const note of notes) {
      const start = at + note.start;
      const end = start + note.held;
      const filter = ac.createBiquadFilter();
      filter.type = "lowpass";
      filter.Q.value = 1.2;
      filter.frequency.setValueAtTime(500, start);
      filter.frequency.linearRampToValueAtTime(kind === "victory" ? 2400 : 900, start + 0.12);
      filter.frequency.linearRampToValueAtTime(kind === "victory" ? 1300 : 500, end);
      const env = ac.createGain();
      env.gain.setValueAtTime(0.0001, start);
      env.gain.linearRampToValueAtTime(0.085, start + 0.05);
      env.gain.setValueAtTime(0.085, Math.max(start + 0.06, end - 0.4));
      env.gain.linearRampToValueAtTime(0.0001, end + 0.3);
      filter.connect(env);
      env.connect(this.out);
      this.send(env, 0.6);
      for (const cents of [-5, 5]) {
        const osc = ac.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.value = hz(note.midi);
        osc.detune.value = cents;
        osc.connect(filter);
        osc.start(start);
        osc.stop(end + 0.35);
      }
    }
    if (kind === "victory") {
      // The drum layer is silent outside the replay, so the timpani go straight to the bus.
      this.bassDrum(at, 0.8, this.out);
      this.bassDrum(at + 0.66, 1, this.out);
    }
  }
}

/** A long, soft hall for the score: a church rather than the tent the foley sits in. */
function hallImpulse(ac: BaseAudioContext, seconds = 3.2): AudioBuffer {
  const length = Math.floor(ac.sampleRate * seconds);
  const ir = ac.createBuffer(2, length, ac.sampleRate);
  for (let channel = 0; channel < 2; channel += 1) {
    const data = ir.getChannelData(channel);
    let smooth = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      smooth = smooth * 0.72 + (Math.random() * 2 - 1) * 0.28;
      data[i] = smooth * Math.pow(1 - t, 2.6) * 0.8;
    }
  }
  return ir;
}

// --- Wind ------------------------------------------------------------------------

class Wind {
  private readonly level: GainNode;
  private readonly howl: BiquadFilterNode;
  private readonly ac: BaseAudioContext;

  constructor(ac: BaseAudioContext, destination: AudioNode) {
    this.ac = ac;
    const seconds = 7;
    const length = Math.floor(ac.sampleRate * seconds);
    const buffer = ac.createBuffer(2, length, ac.sampleRate);
    const fade = Math.floor(ac.sampleRate * 0.5);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = buffer.getChannelData(channel);
      let last = 0;
      for (let i = 0; i < length; i += 1) {
        last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
        data[i] = last * 3;
      }
      // Fold the tail into the head so the loop has no seam.
      for (let i = 0; i < fade; i += 1) {
        const t = i / fade;
        data[i] = data[i]! * t + data[length - fade + i]! * (1 - t);
      }
    }
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.loopEnd = (length - fade) / ac.sampleRate;

    this.howl = ac.createBiquadFilter();
    this.howl.type = "bandpass";
    this.howl.Q.value = 3.5;
    this.howl.frequency.value = 480;
    const howlGain = ac.createGain();
    howlGain.gain.value = 0.8;
    const body = ac.createBiquadFilter();
    body.type = "lowpass";
    body.frequency.value = 700;
    const bodyGain = ac.createGain();
    bodyGain.gain.value = 0.5;

    this.level = ac.createGain();
    this.level.gain.value = 0;
    src.connect(this.howl);
    this.howl.connect(howlGain);
    howlGain.connect(this.level);
    src.connect(body);
    body.connect(bodyGain);
    bodyGain.connect(this.level);
    this.level.connect(destination);
    src.start();
  }

  /** `storm` is 0 for a still day and 1 for a blizzard overhead. */
  set(storm: number, audible: boolean): void {
    const now = this.ac.currentTime;
    const target = audible ? 0.035 + 0.2 * Math.max(0, Math.min(1, storm)) : 0;
    this.level.gain.setTargetAtTime(target, now, 1.2);
  }

  /** Let the howl wander: called every couple of seconds. */
  gust(storm: number): void {
    const now = this.ac.currentTime;
    const span = 260 + storm * 420;
    this.howl.frequency.setTargetAtTime(340 + Math.random() * span, now, 1.6);
  }
}

// --- Live player -----------------------------------------------------------------

let score: Score | null = null;
let wind: Wind | null = null;
let mood: Mood = "menu";
let storm = 0;
let musicOn = readMusic();
let nextBar = 0;
let barIndex = 0;
let ticks = 0;

function readMusic(): boolean {
  try {
    return localStorage.getItem(MUSIC_KEY) !== "0";
  } catch {
    return true;
  }
}

export function isMusicOn(): boolean {
  return musicOn;
}

export function setMusicOn(value: boolean): void {
  musicOn = value;
  try {
    localStorage.setItem(MUSIC_KEY, value ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
  apply();
}

function hidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

function apply(): void {
  // Asking for the bus before a gesture would create an audio context the browser blocks.
  if (!score || !wind) return;
  const bus = audioBus();
  if (!bus) return;
  const playing = musicOn && !isMuted() && !hidden();
  score.out.gain.setTargetAtTime(playing ? MUSIC_LEVEL : 0, bus.ac.currentTime, 0.25);
  wind.set(storm, !isMuted() && !hidden());
}

function tick(): void {
  if (!score || !wind) return;
  const bus = audioBus();
  if (!bus) return;
  ticks += 1;
  if (ticks % 16 === 0) wind.gust(storm);
  if (!musicOn || isMuted() || hidden()) {
    // Nothing is scheduled while silent; the next bar starts fresh when sound returns.
    nextBar = 0;
    return;
  }
  const now = bus.ac.currentTime;
  if (nextBar < now) nextBar = now + 0.12;
  while (nextBar < now + 0.5) {
    score.bar(barIndex, nextBar);
    barIndex += 1;
    nextBar += BAR;
  }
}

/** Build the instruments once audio is awake. Safe to call on every gesture. */
function start(): void {
  if (score) {
    apply();
    return;
  }
  const bus = audioBus();
  if (!bus) return;
  score = new Score(bus.ac, bus.out);
  wind = new Wind(bus.ac, bus.out);
  score.mix(mood, bus.ac.currentTime, 0.1);
  apply();
  tick();
  window.setInterval(tick, 125);
}

if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", start, { capture: true });
  window.addEventListener("keydown", start, { capture: true });
  document.addEventListener("visibilitychange", apply);
  if (import.meta.env.DEV) {
    (window as unknown as { __frostScore?: typeof Score }).__frostScore = Score;
  }
}

/** Set what the score should be doing. A win or a loss plays its figure once, on the change. */
export function setMood(next: Mood): void {
  if (next === mood) return;
  const previous = mood;
  mood = next;
  if (!score) return;
  const bus = audioBus();
  if (!bus) return;
  const now = bus.ac.currentTime;
  score.mix(next, now, next === "replay" ? 0.6 : 1.6);
  if ((next === "victory" || next === "defeat") && previous !== "victory" && previous !== "defeat") {
    if (musicOn && !isMuted()) score.sting(next, now + 0.1);
  }
}

/** How hard the weather is blowing on the board, 0 to 1. */
export function setStorm(level: number): void {
  storm = level;
  apply();
}

/** Re-read the sound switch after it changes. */
export function refreshAudio(): void {
  apply();
}
