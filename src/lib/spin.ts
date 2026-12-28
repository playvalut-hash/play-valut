/**
 * Spin & Win (user, 2026-12-27): one free spin per registered
 * player per day. Prizes are bonus offers only (bonus % / freeplay
 * style) — never balance or money. The agent applies the prize in
 * chat, exactly like every other bonus on the portal.
 *
 * Prizes live in branding.spin_prizes (migration 0045) as
 * [{label, weight}]; the admin edits them in Branding. Anything
 * missing or malformed falls back to the defaults below, so the
 * wheel always has segments.
 */

export interface SpinPrize {
  label: string;
  weight: number;
}

export const DEFAULT_SPIN_PRIZES: readonly SpinPrize[] = [
  { label: "10% bonus", weight: 1 },
  { label: "Try again tomorrow", weight: 1 },
  { label: "20% bonus", weight: 1 },
  { label: "Better luck next time", weight: 1 },
  { label: "Freeplay $5", weight: 1 },
  { label: "So close", weight: 1 },
  { label: "50% bonus", weight: 1 },
  { label: "100% bonus", weight: 1 },
] as const;

export const MIN_SPIN_PRIZES = 4;
export const MAX_SPIN_PRIZES = 12;

/** Validate/normalise a stored or admin-entered prize list. */
export function normalizeSpinPrizes(value: unknown): SpinPrize[] {
  if (!Array.isArray(value)) return [...DEFAULT_SPIN_PRIZES];
  const prizes: SpinPrize[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const label = (item as { label?: unknown }).label;
    const weight = (item as { weight?: unknown }).weight;
    if (typeof label !== "string") continue;
    const clean = label.trim().slice(0, 40);
    const w =
      typeof weight === "number" && Number.isFinite(weight)
        ? Math.min(1000, Math.max(1, Math.round(weight)))
        : 1;
    if (clean) prizes.push({ label: clean, weight: w });
    if (prizes.length >= MAX_SPIN_PRIZES) break;
  }
  if (prizes.length < MIN_SPIN_PRIZES) return [...DEFAULT_SPIN_PRIZES];
  if (!prizes.some((p) => isNoPrize(p.label))) {
    prizes.splice(Math.floor(prizes.length / 2), 0, {
      label: "Try again tomorrow",
      weight: 1,
    });
  }
  return prizes.slice(0, MAX_SPIN_PRIZES);
}

/**
 * Parse the admin textarea format: one prize per line,
 * "Label | weight" (weight optional, defaults to 1).
 * Returns null with a plain reason when the list is unusable, so
 * the editor can show the error where Save was pressed.
 */
export function parseSpinPrizesText(
  text: string,
): { prizes: SpinPrize[] } | { error: string } {
  const prizes: SpinPrize[] = [];
  for (const line of text.split("\n")) {
    const clean = line.trim();
    if (!clean) continue;
    const [labelPart, weightPart] = clean.split("|").map((s) => s.trim());
    if (!labelPart) return { error: "Every line needs a prize name." };
    if (labelPart.length > 40)
      return { error: `"${labelPart.slice(0, 24)}..." is too long (40 characters max).` };
    let weight = 1;
    if (weightPart !== undefined && weightPart !== "") {
      weight = Number(weightPart);
      if (!Number.isFinite(weight) || weight < 1 || weight > 1000)
        return { error: `Weight for "${labelPart}" must be a number from 1 to 1000.` };
      weight = Math.round(weight);
    }
    prizes.push({ label: labelPart, weight });
  }
  if (prizes.length < MIN_SPIN_PRIZES)
    return { error: `Add at least ${MIN_SPIN_PRIZES} prizes, one per line.` };
  if (prizes.length > MAX_SPIN_PRIZES)
    return { error: `Keep it to ${MAX_SPIN_PRIZES} prizes or fewer.` };
  return { prizes };
}

export function spinPrizesToText(prizes: readonly SpinPrize[]): string {
  return prizes.map((p) => `${p.label} | ${p.weight}`).join("\n");
}

/** Weighted pick. `roll` is 0..1 (crypto random on the server). */
export function pickSpinPrize(
  prizes: readonly SpinPrize[],
  roll: number,
): number {
  const total = prizes.reduce((sum, p) => sum + p.weight, 0);
  let needle = Math.min(0.999999, Math.max(0, roll)) * total;
  for (let i = 0; i < prizes.length; i++) {
    needle -= prizes[i].weight;
    if (needle < 0) return i;
  }
  return prizes.length - 1;
}

/** UTC day key — one spin per player per UTC day, server-enforced. */
export function spinDayKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isNoPrize(label: string): boolean {
  return /try again|no prize|better luck|so close|not this time/i.test(label);
}

/**
 * The wheel always lands on a no-prize segment (owner rule,
 * 2026-12-27): Spin & Win is engagement only, it never awards a
 * prize, never records a prize win and never sends a prize claim
 * to chat. `roll` only varies WHICH no-prize segment it lands on,
 * so the result reads human and different each day.
 */
export function pickSpinOutcome(
  prizes: readonly SpinPrize[],
  roll: number,
): number {
  const noPrize = prizes
    .map((p, i) => (isNoPrize(p.label) ? i : -1))
    .filter((i) => i >= 0);
  if (noPrize.length === 0) return pickSpinPrize(prizes, roll);
  const at = Math.min(
    noPrize.length - 1,
    Math.floor(Math.min(0.999999, Math.max(0, roll)) * noPrize.length),
  );
  return noPrize[at];
}

/** Varied human no-win lines shown under the wheel. */
export const SPIN_NO_WIN_LINES: readonly string[] = [
  "So close. Your next free spin is tomorrow.",
  "Not this time. Come back tomorrow for another free spin.",
  "Better luck tomorrow, your free spin resets daily.",
  "Almost there. One more free spin tomorrow.",
] as const;

export function spinNoWinLine(roll: number): string {
  const at = Math.min(
    SPIN_NO_WIN_LINES.length - 1,
    Math.floor(Math.min(0.999999, Math.max(0, roll)) * SPIN_NO_WIN_LINES.length),
  );
  return SPIN_NO_WIN_LINES[at];
}
