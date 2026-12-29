import { cache } from "react";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

/**
 * Server-side Supabase client for Server Components and Server Actions
 * (RLS-scoped to the logged-in user via SSR cookies).
 *
 * Reads NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY.
 * For privileged admin operations use lib/supabase/service.ts instead.
 */
export async function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "Missing Supabase env vars: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY",
    );
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Called from a Server Component where cookies are read-only;
          // the proxy refreshes the session cookie instead.
        }
      },
    },
  });
}

/**
 * Current user, deduped per request (2026-12-27 speed): the player
 * layout and the page under it both need the user, and each
 * auth.getUser() is a network validation round trip to Supabase.
 * React cache() collapses them into one per render. Same validated
 * user as getUser() — no trust change.
 */
export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  // Fast path (2026-12-29 cold-open speed): getClaims() verifies the
  // JWT signature locally (asymmetric signing keys) instead of a
  // network round trip to the Auth server on every cold open. Same
  // trust level as getUser() per Supabase docs. Callers only use
  // id/email/is_anonymous. Any doubt -> fall back to getUser().
  try {
    const { data, error } = await supabase.auth.getClaims();
    const claims = data?.claims as
      | { sub?: string; email?: string; is_anonymous?: boolean }
      | undefined;
    if (!error && claims?.sub) {
      return {
        id: claims.sub,
        email: claims.email ?? null,
        is_anonymous: claims.is_anonymous === true,
      } as Awaited<
        ReturnType<typeof supabase.auth.getUser>
      >["data"]["user"];
    }
  } catch {
    // fall through to the network-validated path
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});
