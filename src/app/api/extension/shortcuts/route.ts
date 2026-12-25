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
    .select("id, is_active, display_name, role, permissions")
    .eq("id", user.id)
    .maybeSingle();
  if (!admin || !(admin as { is_active: boolean }).is_active) {
    return NextResponse.json({ error: "Not staff" }, { status: 403 });
  }
  let { data, error } = (await client
    .from("text_shortcuts")
    .select("key, expansion, trigger_mode, category, pinned, auto_send")
    .eq("is_enabled", true)
    .order("key", { ascending: true })) as {
    data: Array<{
      key: string;
      expansion: string;
      trigger_mode?: string | null;
      category?: string | null;
      pinned?: boolean | null;
      auto_send?: boolean | null;
      is_enabled?: boolean | null;
    }> | null;
    error: { message: string } | null;
  };
  if (error) {
    // Pre-migration 0037/0036 fallback.
    ({ data, error } = await client
      .from("text_shortcuts")
      .select("key, expansion, trigger_mode, category, pinned")
      .eq("is_enabled", true)
      .order("key", { ascending: true }));
  }
  if (error) {
    // Pre-migration 0036 fallback (no category/pinned yet).
    ({ data, error } = await client
      .from("text_shortcuts")
      .select("key, expansion, trigger_mode")
      .eq("is_enabled", true)
      .order("key", { ascending: true }));
  }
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
  const a = admin as {
    display_name: string;
    role?: string;
    permissions?: Record<string, unknown> | null;
  };
  return NextResponse.json({
    agent: a.display_name,
    canManage:
      a.role === "super_admin" || a.permissions?.shortcuts_manage === true,
    shortcuts: (data ?? []).map((r) => ({
      key: r.key,
      expansion: r.expansion,
      triggerMode: r.trigger_mode === "space" ? "space" : "instant",
      category: r.category ?? "",
      pinned: r.pinned === true,
      autoSend: r.auto_send === true,
      enabled: r.is_enabled !== false,
    })),
  });
}

/**
 * Shortcut management from the extension popup (2026-12-25): add,
 * edit and delete without opening the admin panel. Same permission
 * rule as the panel: super admin, or an agent granted
 * "shortcuts_manage". Everyone else can only sync (GET above).
 */
const KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

async function requireManager(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (!token) return { error: "Missing token", status: 401 } as const;
  const client = createServiceClient();
  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser(token);
  if (userError || !user) {
    return { error: "Invalid token", status: 401 } as const;
  }
  const { data: admin } = await client
    .from("admin_users")
    .select("id, is_active, role, permissions")
    .eq("id", user.id)
    .maybeSingle();
  const a = admin as {
    is_active: boolean;
    role?: string;
    permissions?: Record<string, unknown> | null;
  } | null;
  if (!a || !a.is_active) return { error: "Not staff", status: 403 } as const;
  if (a.role !== "super_admin" && a.permissions?.shortcuts_manage !== true) {
    return {
      error: "You do not have permission to manage shortcuts",
      status: 403,
    } as const;
  }
  return { client } as const;
}

export async function POST(request: Request) {
  const gate = await requireManager(request);
  if ("error" in gate) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }
  const body = (await request.json().catch(() => null)) as {
    originalKey?: string;
    key?: string;
    expansion?: string;
    triggerMode?: string;
    category?: string;
    pinned?: boolean;
    autoSend?: boolean;
    overwrite?: boolean;
    isEnabled?: boolean;
  } | null;
  const key = String(body?.key ?? "").trim().toLowerCase().replace(/^\//, "");
  const expansion = String(body?.expansion ?? ""); // exact format preserved
  const triggerMode = body?.triggerMode === "space" ? "space" : "instant";
  const originalKey = String(body?.originalKey ?? "").trim().toLowerCase();
  const category = String(body?.category ?? "").trim().slice(0, 40);
  const pinned = body?.pinned === true;
  const autoSend = body?.autoSend === true;
  const isEnabled = body?.isEnabled !== false;
  if (!KEY_RE.test(key)) {
    return NextResponse.json(
      { error: "Key must be lowercase letters, numbers, - or _ (max 32)" },
      { status: 400 },
    );
  }
  if (!expansion.trim() || expansion.length > 8000) {
    return NextResponse.json(
      { error: "Expansion is required (max 8000 characters)" },
      { status: 400 },
    );
  }
  const client = gate.client;
  if (originalKey && originalKey !== key) {
    // Rename: the new key must be free, then update the old row.
    const { data: clash } = await client
      .from("text_shortcuts")
      .select("key")
      .eq("key", key)
      .maybeSingle();
    if (clash) {
      return NextResponse.json(
        { error: `Shortcut "${key}" already exists` },
        { status: 409 },
      );
    }
    let { error } = await client
      .from("text_shortcuts")
      .update({ key, expansion, trigger_mode: triggerMode, category, pinned, auto_send: autoSend, is_enabled: isEnabled })
      .eq("key", originalKey);
    if (error) {
      // Pre-migration 0036 fallback.
      ({ error } = await client
        .from("text_shortcuts")
        .update({ key, expansion, trigger_mode: triggerMode, is_enabled: true })
        .eq("key", originalKey));
    }
    if (error && triggerMode === "instant") {
      ({ error } = await client
        .from("text_shortcuts")
        .update({ key, expansion, is_enabled: true })
        .eq("key", originalKey));
    }
    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    return NextResponse.json({ ok: true, key });
  }
  if (!originalKey && body?.overwrite !== true) {
    // New shortcut: never silently overwrite an existing key.
    const { data: clash } = await client
      .from("text_shortcuts")
      .select("key")
      .eq("key", key)
      .maybeSingle();
    if (clash) {
      return NextResponse.json(
        { error: `Shortcut "${key}" already exists. Edit it from the list, or choose a different key.` },
        { status: 409 },
      );
    }
  }
  let { error } = await client.from("text_shortcuts").upsert(
    { key, expansion, trigger_mode: triggerMode, category, pinned, auto_send: autoSend, is_enabled: isEnabled },
    { onConflict: "key" },
  );
  if (error) {
    // Pre-migration 0036 fallback.
    ({ error } = await client.from("text_shortcuts").upsert(
      { key, expansion, trigger_mode: triggerMode, is_enabled: true },
      { onConflict: "key" },
    ));
  }
  if (error && triggerMode === "instant") {
    // Pre-migration 0035 fallback.
    ({ error } = await client.from("text_shortcuts").upsert(
      { key, expansion, is_enabled: true },
      { onConflict: "key" },
    ));
  }
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, key });
}

export async function DELETE(request: Request) {
  const gate = await requireManager(request);
  if ("error" in gate) {
    return NextResponse.json({ error: gate.error }, { status: gate.status });
  }
  const body = (await request.json().catch(() => null)) as {
    key?: string;
  } | null;
  const key = String(body?.key ?? "").trim().toLowerCase();
  if (!KEY_RE.test(key)) {
    return NextResponse.json({ error: "Invalid key" }, { status: 400 });
  }
  const { error } = await gate.client
    .from("text_shortcuts")
    .delete()
    .eq("key", key);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, key });
}
