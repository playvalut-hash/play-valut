# PlayVault promotions & notifications

Bulk promotions to players (chat inbox + push + email), per-player
notification permission tracking, and a home-screen (PWA) install flow.
Shipped 2026-12-26. Everything fails soft until the setup below is done:
the inbox channel and the chat permission cards work immediately; push
and email wait for their keys, and stats wait for the migration.

## One-time setup

### 1. Database migration

Run `supabase/migrations/0039_promotions_notifications.sql` in the
Supabase SQL editor (whole file, once). It adds `push_subscriptions`,
`notification_permission_events`, `promotions`, `promotion_recipients`,
and the notify snapshot columns on `players`.

### 2. Push (VAPID keys)

```bash
npx web-push generate-vapid-keys
```

Add to Vercel → Project → Settings → Environment Variables, then redeploy:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | the generated **public** key |
| `VAPID_PRIVATE_KEY` | the generated **private** key (server only) |
| `VAPID_SUBJECT` | `mailto:you@example.com` (contact for push services) |

### 3. Email (pick one provider)

**Resend (recommended):**

| Variable | Value |
| --- | --- |
| `RESEND_API_KEY` | API key from resend.com |
| `EMAIL_FROM` | e.g. `PlayVault <offers@yourdomain.com>` (domain verified in Resend) |

**Or SMTP:**

| Variable | Value |
| --- | --- |
| `SMTP_HOST`, `SMTP_PORT` | e.g. `smtp.gmail.com`, `587` (or `465`) |
| `SMTP_USER`, `SMTP_PASS` | mailbox login / app password |
| `SMTP_SECURE` | `true` for implicit TLS (port 465); omit for STARTTLS |
| `EMAIL_FROM` | e.g. `PlayVault <offers@yourdomain.com>` |

### 4. Email queue cron (optional but recommended)

Promotion email is queued and sent in throttled batches of 50. The admin
Promotions page drains the queue while it is open; for unattended
sending, schedule a request every few minutes:

```
GET https://play-valut.vercel.app/api/promo/email-batch
Header: x-cron-secret: <CRON_SECRET>
```

Set `CRON_SECRET` in Vercel to any long random string. (The existing
`BACKUP_SECRET` via header `x-backup-secret` also opens this route.)

### 5. Site URL (optional)

`NEXT_PUBLIC_SITE_URL` — base URL used in email links. Defaults to
`https://play-valut.vercel.app`.

## How it works

- **Permission capture:** a gentle dismissible banner in the player app,
  plus gold cards an agent can send from the player details panel
  (“Turn on notifications” / “Add to home screen”). Browsers cannot be
  forced — the player tap opens the real browser prompt.
- **Tracking:** every grant/deny/off/on/install is recorded in
  `notification_permission_events`. Turning notifications off in browser
  settings is detected on the next app open. The details panel shows
  status, installed state, on/off counts and full history per player;
  totals sit at the top of **Admin → Promotions**.
- **Promotions:** compose once with `{name}`, pick an audience
  (all registered / regulars / inactive 7+ days / notifications on) and
  channels. Inbox messages land at the bottom of each chat thread; push
  opens `/app/chat` ready to type; email goes only to registered players
  who have chatted before, in throttled batches, with an unsubscribe
  link (`/unsubscribe?token=…`).
- **Anti-spam:** max one promotion per 24 hours (super-admin override
  checkbox), email eligibility gate, unsubscribe honoured instantly.
- **Stats:** per promotion — recipients, inbox/push/email delivered,
  opened (push click or chat landing), and chatted after.
