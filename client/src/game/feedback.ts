/**
 * Zero-dependency procedural soundscape via the Web Audio API.
 * Mute persists in localStorage under `wq-mute`.
 */

const MUTE_KEY = "wq-mute";

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let muted = readMute();

function readMute(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeMute(value: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, value ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
}

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    audioCtx = new AC();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = muted ? 0 : 1;
    masterGain.connect(audioCtx.destination);
  }
  return audioCtx;
}

async function resume(): Promise<AudioContext | null> {
  const ac = ensureCtx();
  if (!ac) return null;
  if (ac.state === "suspended") await ac.resume();
  return ac;
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(value: boolean): void {
  muted = value;
  writeMute(value);
  if (masterGain) masterGain.gain.value = value ? 0 : 1;
}

export function toggleMute(): boolean {
  setMuted(!muted);
  return muted;
}

export function haptic(pattern: number | number[] = 12): void {
  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    navigator.vibrate(pattern);
  }
}

function out(): GainNode | null {
  ensureCtx();
  return masterGain;
}

function noiseBuffer(ac: AudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(ac.sampleRate * seconds));
  const buffer = ac.createBuffer(1, length, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function playNoise(
  ac: AudioContext,
  opts: {
    duration: number;
    gain: number;
    type?: BiquadFilterType;
    frequency?: number;
    Q?: number;
    attack?: number;
  },
): void {
  const dest = out();
  if (!dest) return;
  const src = ac.createBufferSource();
  src.buffer = noiseBuffer(ac, Math.max(opts.duration, 0.05));
  const filter = ac.createBiquadFilter();
  filter.type = opts.type ?? "bandpass";
  filter.frequency.value = opts.frequency ?? 1200;
  filter.Q.value = opts.Q ?? 0.8;
  const g = ac.createGain();
  const now = ac.currentTime;
  const attack = opts.attack ?? 0.005;
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(opts.gain, now + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);
  src.connect(filter);
  filter.connect(g);
  g.connect(dest);
  src.start(now);
  src.stop(now + opts.duration + 0.02);
}

function playTone(
  ac: AudioContext,
  opts: {
    freq: number;
    duration: number;
    gain: number;
    type?: OscillatorType;
    slideTo?: number;
    delay?: number;
  },
): void {
  const dest = out();
  if (!dest) return;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  const now = ac.currentTime + (opts.delay ?? 0);
  osc.type = opts.type ?? "triangle";
  osc.frequency.setValueAtTime(opts.freq, now);
  if (opts.slideTo !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), now + opts.duration);
  }
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(opts.gain, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);
  osc.connect(g);
  g.connect(dest);
  osc.start(now);
  osc.stop(now + opts.duration + 0.02);
}

/** Crisp paper rustle — territory select / order sketch. */
export function playPaperRustle(): void {
  void resume().then((ac) => {
    if (!ac) return;
    playNoise(ac, {
      duration: 0.09,
      gain: 0.045,
      type: "bandpass",
      frequency: 2800,
      Q: 0.55,
      attack: 0.002,
    });
    playNoise(ac, {
      duration: 0.06,
      gain: 0.025,
      type: "highpass",
      frequency: 4200,
      Q: 0.4,
      attack: 0.001,
    });
  });
}

/** Wax-seal thud on Lock In. */
export function playSealStamp(): void {
  void resume().then((ac) => {
    if (!ac) return;
    playTone(ac, { freq: 95, duration: 0.14, gain: 0.08, type: "sine", slideTo: 55 });
    playNoise(ac, {
      duration: 0.08,
      gain: 0.05,
      type: "lowpass",
      frequency: 420,
      Q: 0.7,
    });
    haptic(18);
  });
}

/** Snare drum roll as marches launch. */
export function playSnareRoll(): void {
  void resume().then((ac) => {
    if (!ac) return;
    const hits = 7;
    for (let i = 0; i < hits; i += 1) {
      const t = ac.currentTime + i * 0.045;
      const dest = out();
      if (!dest) return;
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer(ac, 0.06);
      const filter = ac.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1800 + i * 40;
      filter.Q.value = 1.2;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.055, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      src.connect(filter);
      filter.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + 0.06);
    }
    haptic(10);
  });
}

/** Marching boots / transfer arrive. */
export function playMarch(): void {
  void resume().then((ac) => {
    if (!ac) return;
    for (let i = 0; i < 4; i += 1) {
      playTone(ac, {
        freq: 140 - i * 8,
        duration: 0.05,
        gain: 0.035,
        type: "square",
        delay: i * 0.07,
      });
    }
  });
}

/** Musket crackle + cannon volley on clashes / battles. */
export function playCannon(): void {
  void resume().then((ac) => {
    if (!ac) return;
    // Cannon boom
    playTone(ac, { freq: 70, duration: 0.22, gain: 0.1, type: "sine", slideTo: 32 });
    playNoise(ac, {
      duration: 0.18,
      gain: 0.07,
      type: "lowpass",
      frequency: 280,
      Q: 0.6,
    });
    // Musket crackles
    for (let i = 0; i < 3; i += 1) {
      const t = ac.currentTime + 0.05 + i * 0.055;
      const dest = out();
      if (!dest) return;
      const src = ac.createBufferSource();
      src.buffer = noiseBuffer(ac, 0.04);
      const filter = ac.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 2500;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.06, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
      src.connect(filter);
      filter.connect(g);
      g.connect(dest);
      src.start(t);
      src.stop(t + 0.04);
    }
    haptic([20, 30, 20]);
  });
}

export function playIceCrack(): void {
  void resume().then((ac) => {
    if (!ac) return;
    playTone(ac, { freq: 920, duration: 0.06, gain: 0.03, type: "triangle", slideTo: 1400 });
    playNoise(ac, {
      duration: 0.07,
      gain: 0.03,
      type: "bandpass",
      frequency: 3200,
      Q: 2.5,
    });
  });
}

/** Howling wind for blizzard / Long Winter shifts. */
export function playBlizzard(): void {
  void resume().then((ac) => {
    if (!ac) return;
    const dest = out();
    if (!dest) return;
    const src = ac.createBufferSource();
    src.buffer = noiseBuffer(ac, 0.9);
    const filter = ac.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(420, ac.currentTime);
    filter.frequency.linearRampToValueAtTime(780, ac.currentTime + 0.45);
    filter.frequency.linearRampToValueAtTime(360, ac.currentTime + 0.85);
    filter.Q.value = 0.7;
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, ac.currentTime);
    g.gain.exponentialRampToValueAtTime(0.04, ac.currentTime + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + 0.85);
    // Soft howl tone under the wind
    playTone(ac, { freq: 180, duration: 0.7, gain: 0.02, type: "sine", slideTo: 120 });
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start();
    src.stop(ac.currentTime + 0.9);
    haptic(30);
  });
}

/** Soft click when dropping a map ping. */
export function playPingDrop(): void {
  void resume().then((ac) => {
    if (!ac) return;
    playTone(ac, { freq: 520, duration: 0.05, gain: 0.03, type: "triangle" });
    playPaperRustle();
  });
}

export function playDispatchEvent(type: string): void {
  switch (type) {
    case "EVENT_ENTRENCH":
    case "EVENT_REINFORCE":
      playPaperRustle();
      break;
    case "EVENT_BORDER_CLASH":
    case "EVENT_BATTLE_RESULT":
      playCannon();
      break;
    case "EVENT_MARCH_ARRIVE":
      playSnareRoll();
      playMarch();
      break;
    case "EVENT_WEATHER_SHIFT":
      playBlizzard();
      playIceCrack();
      break;
    default:
      break;
  }
}
