"use server";

import { cookies } from "next/headers";

import {
  GUEST_MERGE_COOKIE,
  GUEST_MERGE_TTL_MS,
  mintGuestMergeToken,
} from "@/lib/guest-merge";
import { createClient } from "@/lib/supabase/server";

/**
 * Mint the signed guest-merge cookie for the Google activation
 * fallback (manual linking disabled in Supabase — see
 * lib/guest-merge.ts). Only a caller who IS the anonymous guest
 * gets a cookie, and it names only their own guest id.
 */
export async function prepareGuestGoogleActivation(): Promise<{
  ok: boolean;
}> {
  try {
    const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!secret) return { ok: false };
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user || user.is_anonymous !== true) return { ok: false };
    const cookieStore = await cookies();
    cookieStore.set(
      GUEST_MERGE_COOKIE,
      mintGuestMergeToken(user.id, secret),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: process.env.NODE_ENV === "production",
        path: "/",
        maxAge: Math.floor(GUEST_MERGE_TTL_MS / 1000),
      },
    );
    return { ok: true };
  } catch {
    return { ok: false };
  }
}
