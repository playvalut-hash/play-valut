# PlayVault database backup

## What is backed up
One JSON bundle (`playvault-backup-YYYY-MM-DD.json`):
- **All** registered customers — name + email (email `null` = guest)
- **All** game accounts (passwords as AES-256-GCM encrypted blob, never plaintext)
- Previous **10 days** of chat (customer name + email joined, same as the
  running chat), deposits and notifications
- Games, payment methods, offers, shortcuts, branding, admin users,
  tags, notes, contact messages
- Screenshot references with signed URLs valid **1 hour** — download the
  image files at the same time as the JSON and keep them under
  `screenshots/<path>` next to it

## Getting a backup
1. **Admin panel:** Storage page → "Download backup now" (super admin).
2. **Automation:** `GET /api/backup/export` with header
   `x-backup-secret: <BACKUP_SECRET>`. The env var `BACKUP_SECRET` must be
   set in Vercel; without it this door stays closed (fail closed).
   The daily job downloads the bundle + screenshot files and uploads
   them to Google Drive, keeping the last 14 days.

## Restoring into a new Supabase project
1. Create the new project, run all `supabase/migrations/*.sql` in order.
2. Set the same `GAME_CREDS_KEY` in the new deployment — without it the
   encrypted game-account passwords cannot be decrypted.
3. Auth users: `players.id` / `admin_users.id` reference `auth.users`.
   Recreate auth users with the **same UUIDs and emails** via the
   Supabase Admin API before inserting rows. Auth passwords cannot be
   exported, so everyone (players and staff) uses **Forgot password**
   with their preserved email on first sign-in. Google sign-in users
   simply sign in with Google again.
4. Run: `SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/restore-backup.mjs playvault-backup-YYYY-MM-DD.json`
   (add `--dry-run` first to inspect counts).
5. Point Vercel env vars at the new project and redeploy.

Result: all customers with name/email, all game accounts, and the last
10 days of chat history with screenshots come back as they were.
