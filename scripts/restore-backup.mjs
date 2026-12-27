#!/usr/bin/env node
/**
 * Restore a PlayVault backup bundle into a NEW Supabase project.
 * See BACKUP.md for the full order and caveats. Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *     node scripts/restore-backup.mjs playvault-backup-YYYY-MM-DD.json [--dry-run]
 * Screenshot image files: place them next to the JSON under
 * screenshots/<path> and they are uploaded to the screenshots bucket.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

const file = process.argv[2];
const dryRun = process.argv.includes("--dry-run");
if (!file) {
  console.error("Usage: node scripts/restore-backup.mjs <backup.json> [--dry-run]");
  process.exit(1);
}
const bundle = JSON.parse(readFileSync(file, "utf8"));
if (bundle.format !== "playvault-backup-v1") {
  console.error("Not a playvault-backup-v1 file");
  process.exit(1);
}
console.log(
  `Bundle exported ${bundle.exported_at}:`,
  JSON.stringify(bundle.counts),
);
if (dryRun) {
  console.log("Dry run only — nothing written.");
  process.exit(0);
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (new project).");
  process.exit(1);
}
const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  "Content-Type": "application/json",
  Prefer: "resolution=merge-duplicates",
};

async function upsert(table, rows) {
  const clean = (rows ?? []).map(({ player_name, player_email, ...r }) => r);
  for (let i = 0; i < clean.length; i += 500) {
    const res = await fetch(`${url}/rest/v1/${table}`, {
      method: "POST",
      headers,
      body: JSON.stringify(clean.slice(i, i + 500)),
    });
    if (!res.ok) throw new Error(`${table}: ${res.status} ${await res.text()}`);
  }
  console.log(`${table}: ${clean.length} rows`);
}

// FK order: catalog/settings first, then people, then their data.
// NOTE: players.id references auth.users — create the auth users first
// (same UUIDs via Admin API, or let players re-register and remap ids).
// See BACKUP.md.
await upsert("games", bundle.games);
await upsert("payment_methods", bundle.payment_methods);
await upsert("branding", bundle.branding);
await upsert("offers", bundle.offers);
await upsert("offer_settings", bundle.offer_settings);
await upsert("text_shortcuts", bundle.text_shortcuts);
await upsert("players", bundle.players);
await upsert("admin_users", bundle.admin_users);
await upsert("game_accounts", bundle.game_accounts);
await upsert("player_tags", bundle.player_tags);
await upsert("player_notes", bundle.player_notes);
await upsert("deposits", bundle.deposits);
await upsert("chat_messages", bundle.chat_messages);
await upsert("notifications", bundle.notifications);
await upsert("contact_messages", bundle.contact_messages);

const base = dirname(file);
let uploaded = 0;
for (const shot of bundle.screenshots ?? []) {
  const local = join(base, "screenshots", shot.path);
  if (!existsSync(local)) continue;
  const res = await fetch(`${url}/storage/v1/object/screenshots/${shot.path}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "x-upsert": "true" },
    body: readFileSync(local),
  });
  if (!res.ok) throw new Error(`screenshot ${shot.path}: ${res.status}`);
  uploaded++;
}
console.log(`screenshots uploaded: ${uploaded}/${(bundle.screenshots ?? []).length}`);
console.log("Restore done. Players sign in via Forgot password (emails preserved).");
