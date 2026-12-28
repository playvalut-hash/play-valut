/**
 * Casino-lobby background MUSIC for the player home hero
 * (2026-12-28). The user asked for the kind of looping music a
 * game plays when it opens (Juwa / GameVault / Fire Kirin feel),
 * NOT a one-shot trink sound effect.
 *
 * All 5 tracks are original loops generated live with WebAudio —
 * chord pads, a bass line, a soft plucked melody and light hats,
 * scheduled bar by bar. No audio files (speed), no copyrighted
 * game music. Volume is admin/player controlled (0-100 slider,
 * default 70 — the old fixed 0.14 gain was far too quiet).
 *
 * Browsers block audio before a user tap, so callers start the
 * music from a tap (speaker unmute / admin preview) or arm it on
 * the first interaction when the admin default is unmuted.
 */

export interface HeroTrack {
  id: string;
  label: string;
  /** Beats per minute. */
  bpm: number;
  /** One chord per bar, 4-bar loop. Frequencies in Hz (pad). */
  chords: number[][];
  /** Bass root per bar (Hz). */
  bass: number[];
  /** Melody scale (Hz) the pluck pattern walks. */
  scale: number[];
  /** 16-step pluck pattern per bar; -1 = rest, else scale index. */
  pattern: number[];
  /** Oscillator flavour for the pluck melody. */
  wave: OscillatorType;
  /** Hat density: play a hat every N 16th steps. */
  hatEvery: number;
}

/* Note helper: equal-temperament frequency from a MIDI number. */
const n = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

export const HERO_TRACKS: HeroTrack[] = [
  {
    id: "casino-lounge",
    label: "Casino Lounge",
    bpm: 92,
    // Cmaj7 – Am7 – Dm7 – G7, warm lobby jazz
    chords: [
      [n(60), n(64), n(67), n(71)],
      [n(57), n(60), n(64), n(67)],
      [n(62), n(65), n(69), n(72)],
      [n(59), n(62), n(65), n(67)],
    ],
    bass: [n(36), n(33), n(38), n(43)],
    scale: [n(72), n(74), n(76), n(79), n(81), n(84)],
    pattern: [0, -1, 2, -1, 4, -1, 3, 2, 1, -1, 2, -1, 0, -1, -1, -1],
    wave: "triangle",
    hatEvery: 2,
  },
  {
    id: "neon-slots",
    label: "Neon Slots",
    bpm: 112,
    // Am – F – C – G, bright synth arpeggio energy
    chords: [
      [n(57), n(60), n(64)],
      [n(53), n(57), n(60)],
      [n(60), n(64), n(67)],
      [n(55), n(59), n(62)],
    ],
    bass: [n(33), n(29), n(36), n(31)],
    scale: [n(69), n(72), n(76), n(81), n(84), n(88)],
    pattern: [0, 1, 2, 3, 4, 3, 2, 1, 0, 1, 2, 3, 5, 4, 3, 2],
    wave: "square",
    hatEvery: 1,
  },
  {
    id: "jackpot-jazz",
    label: "Jackpot Jazz",
    bpm: 100,
    // Dm7 – G7 – Cmaj7 – A7, walking casino swing feel
    chords: [
      [n(62), n(65), n(69), n(72)],
      [n(59), n(62), n(65), n(67)],
      [n(60), n(64), n(67), n(71)],
      [n(61), n(64), n(67), n(69)],
    ],
    bass: [n(38), n(43), n(36), n(33)],
    scale: [n(74), n(77), n(81), n(84), n(86), n(89)],
    pattern: [2, -1, -1, 3, -1, 4, -1, 3, 2, -1, 1, -1, 0, -1, 2, -1],
    wave: "triangle",
    hatEvery: 2,
  },
  {
    id: "royal-vegas",
    label: "Royal Vegas",
    bpm: 104,
    // F – Bb – F – C, grand major-key showroom
    chords: [
      [n(53), n(57), n(60), n(64)],
      [n(58), n(62), n(65), n(69)],
      [n(53), n(57), n(60), n(64)],
      [n(60), n(64), n(67), n(71)],
    ],
    bass: [n(29), n(34), n(29), n(36)],
    scale: [n(77), n(81), n(84), n(86), n(89), n(93)],
    pattern: [0, -1, 1, -1, 2, -1, 1, 0, 3, -1, 2, -1, 1, -1, -1, -1],
    wave: "sawtooth",
    hatEvery: 2,
  },
  {
    id: "midnight-fortune",
    label: "Midnight Fortune",
    bpm: 84,
    // Em – C – G – D, slow late-night chill
    chords: [
      [n(52), n(55), n(59), n(62)],
      [n(48), n(52), n(55), n(59)],
      [n(55), n(59), n(62), n(66)],
      [n(50), n(54), n(57), n(61)],
    ],
    bass: [n(28), n(36), n(31), n(38)],
    scale: [n(64), n(67), n(71), n(74), n(76), n(79)],
    pattern: [0, -1, -1, -1, 2, -1, -1, 1, 3, -1, -1, -1, 2, -1, 1, -1],
    wave: "sine",
    hatEvery: 4,
  },
];

/** Old one-shot sound ids (pre-2026-12-28 hero) map onto tracks so
 *  a saved config keeps working and just becomes music. */
const LEGACY_SOUND_TO_TRACK: Record<string, string> = {
  coin: "casino-lounge",
  sparkle: "neon-slots",
  magic: "jackpot-jazz",
  chime: "royal-vegas",
  bell: "midnight-fortune",
};

export function resolveHeroTrackId(id: unknown): string | null {
  if (typeof id !== "string") return null;
  if (HERO_TRACKS.some((t) => t.id === id)) return id;
  return LEGACY_SOUND_TO_TRACK[id] ?? null;
}

/* ── Player engine ──────────────────────────────────────────── */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let currentTrackId: string | null = null;
let step = 0; // global 16th-note step counter
let nextStepTime = 0;
let volumePercent = 70;

/** Slider percent (0-100) -> master gain. Perceptual curve so the
 *  low half of the slider still moves audibly; 70 lands ~0.53,
 *  about 4x the old fixed 0.14. Compressor catches peaks. */
export function heroVolumeToGain(percent: number): number {
  const p = Math.min(100, Math.max(0, percent)) / 100;
  return Math.pow(p, 1.5) * 0.9;
}

/** Set music volume live (admin preview + player slider). Safe
 *  before the context exists — applied when it is created. */
export function setHeroMusicVolume(percent: number) {
  volumePercent = Math.min(100, Math.max(0, Math.round(percent)));
  if (ctx && master) {
    master.gain.setTargetAtTime(
      heroVolumeToGain(volumePercent),
      ctx.currentTime,
      0.05,
    );
  }
}

function ensureContext(): AudioContext | null {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -24;
      comp.connect(ctx.destination);
      master = ctx.createGain();
      master.gain.value = heroVolumeToGain(volumePercent);
      // Gentle lowpass keeps generated tones warm, never harsh.
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 5200;
      master.connect(filter).connect(comp);
    }
    return ctx;
  } catch {
    return null;
  }
}

function note(
  freq: number,
  at: number,
  dur: number,
  type: OscillatorType,
  peak: number,
  attack = 0.01,
) {
  if (!ctx || !master) return;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain).connect(master);
  osc.start(at);
  osc.stop(at + dur + 0.05);
}

function hat(at: number, accent: boolean) {
  if (!ctx || !master) return;
  const len = Math.floor(ctx.sampleRate * 0.03);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = "highpass";
  filter.frequency.value = 7000;
  const gain = ctx.createGain();
  gain.gain.value = accent ? 0.05 : 0.025;
  src.connect(filter).connect(gain).connect(master);
  src.start(at);
}

function scheduleStep(track: HeroTrack, globalStep: number, at: number) {
  const bar = Math.floor(globalStep / 16) % 4;
  const s = globalStep % 16;
  const stepDur = 60 / track.bpm / 4;

  // Chord pad at the top of each bar, soft swell.
  if (s === 0) {
    for (const freq of track.chords[bar]) {
      note(freq, at, stepDur * 16, "triangle", 0.045, stepDur * 2);
    }
  }
  // Bass: root on 1, fifth-ish bounce on the off beats.
  if (s === 0 || s === 8) note(track.bass[bar], at, stepDur * 6, "sine", 0.22);
  if (s === 6 || s === 14)
    note(track.bass[bar] * 1.5, at, stepDur * 2, "sine", 0.1);
  // Soft kick on quarter notes.
  if (s % 4 === 0) note(58, at, 0.12, "sine", 0.16);
  // Hats.
  if (s % track.hatEvery === 0) hat(at, s % 4 === 2);
  // Plucked melody pattern; shift up a scale step each bar so the
  // loop feels alive instead of identical every 4 bars.
  const idx = track.pattern[s];
  if (idx >= 0) {
    const shifted = track.scale[(idx + bar) % track.scale.length];
    note(shifted, at, stepDur * 3, track.wave, track.wave === "square" ? 0.035 : 0.07);
  }
}

function scheduler(track: HeroTrack) {
  if (!ctx) return;
  const stepDur = 60 / track.bpm / 4;
  while (nextStepTime < ctx.currentTime + 0.3) {
    scheduleStep(track, step, nextStepTime);
    nextStepTime += stepDur;
    step += 1;
  }
}

/** Start (or switch to) a looping background-music track. Safe to
 *  call repeatedly; same track keeps playing. Returns false when
 *  audio is unavailable/blocked so callers stay honest. */
export function startHeroMusic(id: string, volume?: number): boolean {
  if (typeof volume === "number") setHeroMusicVolume(volume);
  const trackId = resolveHeroTrackId(id);
  if (!trackId) return false;
  const audio = ensureContext();
  if (!audio) return false;
  void audio.resume();
  if (currentTrackId === trackId && timer) return true;
  stopScheduler();
  const track = HERO_TRACKS.find((t) => t.id === trackId) ?? HERO_TRACKS[0];
  currentTrackId = track.id;
  step = 0;
  nextStepTime = audio.currentTime + 0.06;
  scheduler(track);
  timer = setInterval(() => scheduler(track), 100);
  return true;
}

function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
  currentTrackId = null;
}

/** Stop the music (mute / leave page / admin preview off). Already
 *  scheduled notes ring out within ~0.3s, like a natural fade. */
export function stopHeroMusic() {
  stopScheduler();
}

export function playingHeroTrackId(): string | null {
  return currentTrackId;
}
