// New-message alert sounds (2026-12-25): 8 selectable WebAudio
// tones, no audio files. Choice persists per browser profile.
export const NOTIFY_SOUNDS = [
  { id: "ding", label: "Ding" },
  { id: "chime", label: "Chime" },
  { id: "pop", label: "Pop" },
  { id: "bell", label: "Bell" },
  { id: "coin", label: "Coin" },
  { id: "sparkle", label: "Sparkle" },
  { id: "bubble", label: "Bubble" },
  { id: "magic", label: "Magic" },
  { id: "off", label: "Off" },
] as const;

export function getNotifySound(): string {
  try {
    return window.localStorage.getItem("pv-notify-sound") || "ding";
  } catch {
    return "ding";
  }
}

export function setNotifySound(id: string) {
  try {
    window.localStorage.setItem("pv-notify-sound", id);
  } catch {
    // ignore
  }
}

let ctx: AudioContext | null = null;
function tone(from: number, to: number, delay: number, dur: number, type: OscillatorType = "sine") {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(Math.max(to, 1), t + dur);
  gain.gain.setValueAtTime(0.22, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.02);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.03);
}

/** Browsers keep AudioContext suspended until a user gesture; a
 *  realtime event alone cannot unlock it, so the first tap/keypress
 *  anywhere in the site arms the alert sound for later messages. */
export function unlockNotifyAudio() {
  try {
    if (!ctx || ctx.state === "closed") ctx = new AudioContext();
    void ctx.resume();
  } catch { /* audio unavailable */ }
}

export function installNotifyAudioUnlock() {
  const unlock = () => unlockNotifyAudio();
  const onVisible = () => {
    if (document.visibilityState === "visible") unlockNotifyAudio();
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
  window.addEventListener("touchstart", unlock, { passive: true });
  window.addEventListener("click", unlock);
  window.addEventListener("focus", unlock);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
    window.removeEventListener("touchstart", unlock);
    window.removeEventListener("click", unlock);
    window.removeEventListener("focus", unlock);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export function notifyAudioState(): string {
  if (!ctx) return "not started — click anywhere once";
  return ctx.state; // running | suspended | closed
}

export function playNotifySound(id?: string, retried = false) {
  const choice = id ?? getNotifySound();
  if (choice === "off") return;
  try {
    if (!ctx || ctx.state === "closed") ctx = new AudioContext();
    // Admin bug (2026-12-28): tones were scheduled while the context
    // was still suspended (tab behind/minimized, or no gesture yet
    // in this tab) and the fire-and-forget resume() landed after
    // the short tone window — silence. Wait for resume, then play.
    if (ctx.state !== "running") {
      void ctx.resume().then(
        () => { if (!retried) playNotifySound(choice, true); },
        () => { /* still blocked — desktop notification covers */ },
      );
      return;
    }
    switch (choice) {
      case "chime": tone(880, 880, 0, 0.18); tone(1320, 1320, 0.12, 0.22); break;
      case "pop": tone(500, 900, 0, 0.09, "triangle"); break;
      case "bell": tone(1568, 1568, 0, 0.35); tone(2093, 2093, 0.02, 0.3); break;
      case "coin": tone(988, 988, 0, 0.08, "square"); tone(1319, 1319, 0.08, 0.25, "square"); break;
      case "sparkle": tone(1200, 1800, 0, 0.1); tone(1600, 2400, 0.07, 0.12); tone(2000, 3000, 0.14, 0.14); break;
      case "bubble": tone(300, 700, 0, 0.12, "sine"); tone(400, 900, 0.1, 0.12); break;
      case "magic": tone(660, 990, 0, 0.14, "triangle"); tone(990, 1320, 0.1, 0.16, "triangle"); tone(1320, 1760, 0.2, 0.2, "triangle"); break;
      default: tone(1046, 1046, 0, 0.16); tone(1568, 1568, 0.1, 0.2); break; // ding
    }
  } catch {
    // audio unavailable — desktop notification still shows
  }
}
