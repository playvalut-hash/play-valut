import { NextResponse } from "next/server";
import { z } from "zod";

import { createServiceClient } from "@/lib/supabase/service";
import { markPromoOpened } from "@/lib/promotions-server";

/**
 * Push-notification opened beacon from the service worker.
 * Both ids are unguessable UUIDs minted server-side into the push
 * payload; the update only ever flips that recipient's opened flag.
 */
const schema = z.object({
  promoId: z.string().uuid(),
  playerId: z.string().uuid(),
});

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid beacon" }, { status: 400 });
  }
  await markPromoOpened(
    createServiceClient(),
    parsed.data.promoId,
    parsed.data.playerId,
  );
  return NextResponse.json({ ok: true });
}
