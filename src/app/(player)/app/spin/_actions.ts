"use server";

import { randomInt } from "node:crypto";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import {
  normalizeSpinPrizes,
  pickSpinOutcome,
  spinDayKey,
  spinNoWinLine,
  type SpinPrize,
} from "@/lib/spin";

export interface SpinState {
  prizes: SpinPrize[];
  isGuest: boolean;
  /** Today's prize label, when the player already spun. */
  todayPrize: string | null;
  /** Migration 0045 not run yet: the wheel shows but cannot spin. */
  setupPending: boolean;
}

export type SpinResult =
  | { ok: true; prizeIndex: number; prizeLabel: string; message: string }
  | { ok: false; error: string; todayPrize?: string };

async function loadPrizes(): Promise<SpinPrize[]> {
  try {
    const { data, error } = await createServiceClient()
      .from("branding")
      .select("spin_prizes")
      .eq("id", 1)
      .maybeSingle();
    if (error) return normalizeSpinPrizes(null);
    return normalizeSpinPrizes(
      (data as { spin_prizes?: unknown } | null)?.spin_prizes,
    );
  } catch {
    return normalizeSpinPrizes(null);
  }
}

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

/** Wheel state for the page: prizes, guest flag, today's result. */
export async function getSpinState(): Promise<SpinState> {
  const [prizes, player] = await Promise.all([loadPrizes(), currentPlayer()]);
  if (!player) {
    return { prizes, isGuest: true, todayPrize: null, setupPending: false };
  }
  const { data, error } = await createServiceClient()
    .from("spin_wins")
    .select("prize_label")
    .eq("player_id", player.id)
    .eq("spin_day", spinDayKey())
    .maybeSingle();
  if (error) {
    // Table missing (0045 not run) or transient: say so plainly
    // instead of letting the player spin into a silent failure.
    return { prizes, isGuest: player.isGuest, todayPrize: null, setupPending: true };
  }
  return {
    prizes,
    isGuest: player.isGuest,
    todayPrize: (data as { prize_label: string } | null)?.prize_label ?? null,
    setupPending: false,
  };
}

/**
 * Spin the wheel. Server decides the prize (crypto roll, weighted),
 * records it in spin_wins — unique (player_id, spin_day) makes a
 * second spin today impossible even with parallel requests — then
 * always lands on a no-prize segment (owner rule): no prize is
 * awarded, nothing goes to chat, no balance, no money.
 */
export async function spinWheel(): Promise<SpinResult> {
  const player = await currentPlayer();
  if (!player) return { ok: false, error: "Please sign in again." };
  if (player.isBlocked)
    return { ok: false, error: "Your account has been blocked. Please contact support." };
  if (player.isGuest)
    return {
      ok: false,
      error: "Activate your account first, then your free spin is ready.",
    };

  const prizes = await loadPrizes();
  const prizeIndex = pickSpinOutcome(prizes, randomInt(0, 1_000_000) / 1_000_000);
  const prizeLabel = prizes[prizeIndex].label;
  const service = createServiceClient();

  const { error } = await service.from("spin_wins").insert({
    player_id: player.id,
    spin_day: spinDayKey(),
    prize_label: prizeLabel,
  });
  if (error) {
    if (error.code === "23505") {
      const { data } = await service
        .from("spin_wins")
        .select("prize_label")
        .eq("player_id", player.id)
        .eq("spin_day", spinDayKey())
        .maybeSingle();
      const todayPrize =
        (data as { prize_label: string } | null)?.prize_label ?? undefined;
      return {
        ok: false,
        error: "You already used today's free spin. Come back tomorrow.",
        todayPrize,
      };
    }
    return {
      ok: false,
      error:
        "Spin & Win is being set up. Please try again in a little while.",
    };
  }

  // No chat message and no notification: the spin never awards a
  // prize, so there is nothing for an agent to apply. The record
  // above only enforces the one-spin-per-day limit.
  return {
    ok: true,
    prizeIndex,
    prizeLabel,
    message: spinNoWinLine(randomInt(0, 1_000_000) / 1_000_000),
  };
}
