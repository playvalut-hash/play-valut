import { NextResponse } from "next/server";

import { createServiceClient } from "@/lib/supabase/service";

/**
 * PlayVault Shortcuts browser extension sync (2026-12-24).
 * The extension logs in with the agent's own email/password against
 * Supabase Auth, then calls this with the access token. Only active
 * staff (admin_users) get the enabled shortcut list — same rule as
 * getShortcutsForChat in the admin panel.
 */
export async function GET(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) {
    return NextResponse.json({ error: "Missing token" }, { status: 401 });
  }
  const client = createServiceClient();
  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser(token);
  if (userError || !user) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 });
  }
  const { data: admin } = await client
    .from("admin_users")
    .select("id, is_active, display_name")
    .eq("id", user.id)
    .maybeSingle();
  if (!admin || !(admin as { is_active: boolean }).is_active) {
    return NextResponse.json({ error: "Not staff" }, { status: 403 });
  }
  let { data, error } = (await client
    .from("text_shortcuts")
    .select("key, expansion, trigger_mode")
    .eq("is_enabled", true)
    .order("key", { ascending: true })) as {
    data: Array<{
      key: string;
      expansion: string;
      trigger_mode?: string | null;
    }> | null;
    error: { message: string } | null;
  };
  if (error) {
    // Pre-migration 0035 fallback.
    ({ data, error } = await client
      .from("text_shortcuts")
      .select("key, expansion")
      .eq("is_enabled", true)
      .order("key", { ascending: true }));
  }
  if (error) {
    return NextResponse.json({ error: "Could not load" }, { status: 500 });
  }
  return NextResponse.json({
    agent: (admin as { display_name: string }).display_name,
    shortcuts: (data ?? []).map((r) => ({
      key: r.key,
      expansion: r.expansion,
      triggerMode: r.trigger_mode === "space" ? "space" : "instant",
    })),
  });
}
