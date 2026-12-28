"use server";

import { randomInt } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import {
  SPIN_DAILY_LIMIT,
  SPIN_SEGMENTS,
  spinDayKey,
  spinOutcome,
  type SpinPrize,
} from "@/lib/spin";

export interface SpinRecord {
  spinNumber: number;
  label: string;
  points: number;
}

export interface SpinState {
  prizes: SpinPrize[];
  isGuest: boolean;
  spins: SpinRecord[];
  balance: number;
  spinsLeft: number;
  setupPending: boolean;
}

export type SpinResult =
  | {
      ok: true;
      prizeIndex: number;
      prizeLabel: string;
      message: string;
      spinNumber: number;
      delta: number;
      balance: number;
      spinsLeft: number;
    }
  | { ok: false; error: string };

async function currentPlayer(): Promise<{
  id: string;
  isGuest: boolean;
  isBlocked: boolean;
} | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data } = await createServiceClient()
    .from("players")
    .select("email, is_blocked")
    .eq("id", user.id)
    .maybeSingle();
  const row = data as { email: string | null; is_blocked: boolean } | null;
  return {
    id: user.id,
    isGuest: user.is_anonymous === true || !user.email || row?.email === null,
    isBlocked: row?.is_blocked === true,
  };
}

async function todaysSpins(
  playerId: string,
): Promise<{ spins: SpinRecord[]; setupPending: boolean }> {
  const { data, error } = await createServiceClient()
    .from("spin_wins")
    .select("prize_label, spin_number, points")
    .eq("player_id", playerId)
    .eq("spin_day", spinDayKey())
    .order("spin_number", { ascending: true });
  if (error) return { spins: [], setupPending: true };
  const spins = ((data ?? []) as Array<{
    prize_label: string;
    spin_number: number;
    points: number;
  }>).map((r) => ({
    spinNumber: r.spin_number,
    label: r.prize_label,
    points: r.points,
  }));
  return { spins, setupPending: false };
}

const balanceOf = (spins: SpinRecord[]) =>
  spins.reduce((sum, s) => sum + s.points, 0);

/** Wheel state: segments, guest flag, today's spins + coins. */
export async function getSpinState(): Promise<SpinState> {
  const prizes = [...SPIN_SEGMENTS];
  const player = await currentPlayer();
  if (!player) {
    return {
      prizes,
      isGuest: true,
      spins: [],
      balance: 0,
      spinsLeft: SPIN_DAILY_LIMIT,
      setupPending: false,
    };
  }
  const { spins, setupPending } = await todaysSpins(player.id);
  return {
    prizes,
    isGuest: player.isGuest,
    spins,
    balance: balanceOf(spins),
    spinsLeft: Math.max(0, SPIN_DAILY_LIMIT - spins.length),
    setupPending,
  };
}

/**
 * Spin the wheel (owner rule, 2026-12-27): 3 free spins a day.
 * Spin 1 adds random 2/3/4/5 points, spin 2 removes the same
 * points (coins back to 0), spin 3 is try-again. Net win always
 * zero; points live only in the wheel UI. Unique
 * (player_id, spin_day, spin_number) stops parallel extra spins.
 * Nothing goes to chat.
 */
export async function spinWheel(): Promise<SpinResult> {
  const player = await currentPlayer();
  if (!player) return { ok: false, error: "Please sign in again." };
  if (player.isBlocked)
    return {
      ok: false,
      error: "Your account has been blocked. Please contact support.",
    };
  if (player.isGuest)
    return {
      ok: false,
      error: "Activate your account first, then your free spins are ready.",
    };

  const { spins, setupPending } = await todaysSpins(player.id);
  if (setupPending)
    return {
      ok: false,
      error: "Spin & Win is being set up. Please try again in a little while.",
    };
  if (spins.length >= SPIN_DAILY_LIMIT)
    return {
      ok: false,
      error: "You used all 3 free spins today. Come back tomorrow.",
    };

  const spinNumber = spins.length + 1;
  const firstPoints = spins.find((s) => s.spinNumber === 1)?.points ?? 0;
  const outcome = spinOutcome(
    spinNumber,
    firstPoints,
    randomInt(0, 1_000_000) / 1_000_000,
  );

  const { error } = await createServiceClient().from("spin_wins").insert({
    player_id: player.id,
    spin_day: spinDayKey(),
    spin_number: spinNumber,
    points: outcome.delta,
    prize_label: outcome.label,
  });
  if (error) {
    if (error.code === "23505")
      return {
        ok: false,
        error: "That spin already counted. Refresh and spin again.",
      };
    return {
      ok: false,
      error: "Spin & Win is being set up. Please try again in a little while.",
    };
  }

  return {
    ok: true,
    prizeIndex: outcome.segmentIndex,
    prizeLabel: outcome.label,
    message: outcome.message,
    spinNumber,
    delta: outcome.delta,
    balance: balanceOf(spins) + outcome.delta,
    spinsLeft: SPIN_DAILY_LIMIT - spinNumber,
  };
}
