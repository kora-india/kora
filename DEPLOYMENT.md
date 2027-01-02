# SchoolOS — Deployment Guide

## Stack

| Layer          | Technology                             |
| -------------- | -------------------------------------- |
| Frontend / API | Next.js 15 (App Router) on **Vercel**  |
| Database       | PostgreSQL on **Neon** or **Supabase** |
| Auth           | NextAuth v5 (JWT, credentials)         |
| ORM            | Prisma 5                               |
| Monorepo       | Turborepo + pnpm                       |

---

## 1. Prerequisites

- Node.js ≥ 18
- pnpm ≥ 9 (`npm i -g pnpm`)
- A PostgreSQL database (Neon free tier works)

---

## 2. Environment Variables

Copy the example and fill in real values:

```bash
cp .env.example .env
```

| Variable                   | Required | Notes                                                                                                                          |
| -------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `DATABASE_URL`             | ✅       | Full PostgreSQL connection string. Add `?sslmode=require` for Neon/Supabase                                                    |
| `NEXTAUTH_SECRET`          | ✅       | `openssl rand -base64 32`                                                                                                      |
| `NEXTAUTH_URL`             | ✅       | Your production URL, e.g. `https://www.koraschools.in`                                                                         |
| `NEXT_PUBLIC_APP_URL`      | ✅       | Same as `NEXTAUTH_URL`                                                                                                         |
| `AUTH_GOOGLE_ID`           | –        | Google sign-in (see "Sign in with Google" below). Leave both unset to hide the button                                          |
| `AUTH_GOOGLE_SECRET`       | –        | The same OAuth client's secret                                                                                                 |
| `CRON_SECRET`              | ✅       | `openssl rand -hex 32`. The scheduled jobs refuse to run without it; Vercel sends it to them by itself                         |
| `UPSTASH_REDIS_REST_URL`   | ✅       | Upstash Redis REST URL. Holds sign-in sessions ("Where you're signed in", instant sign-out), rate limits and caching           |
| `UPSTASH_REDIS_REST_TOKEN` | ✅       | The same database's REST token                                                                                                 |
| `RESEND_API_KEY`           | ✅       | Resend API key (resend.com → API Keys, "Sending access"). Sends sign-up codes, login details, password resets and salary slips |
| `EMAIL_FROM`               | –        | Sender, default `Kora <no-reply@koraschools.in>`. Its domain must be verified in Resend → Domains                              |
| `EMAIL_REPLY_TO`           | –        | Where replies go, e.g. `korahubindia@gmail.com`. koraschools.in can't receive mail, so set this                                |
| `WHATSAPP_TOKEN`           | –        | WhatsApp Cloud API: a permanent System User token. Leave unset to turn WhatsApp off (see "WhatsApp" below)                     |
| `WHATSAPP_PHONE_NUMBER_ID` | –        | The sending number's Phone number ID (WhatsApp Manager → API setup), not the phone number itself                               |
| `WHATSAPP_APP_SECRET`      | –        | The Meta app's secret (App settings → Basic). Checks that delivery updates really come from Meta                               |
| `WHATSAPP_VERIFY_TOKEN`    | –        | Any random string; type the same one in the app's webhook settings                                                             |
| `WHATSAPP_DAILY_LIMIT`     | –        | Optional cap on different parents messaged in 24 hours. Unset: Kora asks Meta for the number's limit (250 for a new number)    |

Sessions live in Redis for 7 days. A session Redis vouches for re-reads the user and school from the database every 30 minutes, to catch changes made outside the app (scripts, edits by hand); everything done in the app ends sessions at once. If Redis is unreachable, sign-in still works and the database is checked every 2 minutes instead.

---

## 3. Database Setup & Migrations

SchoolOS uses version-controlled **Prisma Migrations** for safe, zero-downtime schema evolution.

```bash
# Install dependencies
pnpm install

# Generate Prisma client
pnpm db:generate

# Apply pending migrations to database (Production / Staging / Dev)
pnpm db:deploy

# (Optional) For developing new schema features locally:
pnpm db:migrate

# Seed demo data
pnpm db:seed
```

Search (⌘K) uses the `pg_trgm` extension for typo-tolerant names. The `search_trigram` migration enables it, so nothing needs doing by hand. If it was already turned on from the Supabase dashboard (which puts it in the `extensions` schema), that migration stops with an "operator class gin_trgm_ops does not exist" error. Then run `DROP EXTENSION pg_trgm;` in the SQL editor, mark the failed migration with `pnpm --filter @schoolos/db exec prisma migrate resolve --rolled-back 20261213100000_search_trigram`, and deploy again, so the migration installs it where the app looks.

### Multi-Region Backup & Disaster Recovery (DR)

SchoolOS supports a secondary hot-standby replica in AWS `ap-southeast-1`:

```bash
# Replicate tenant data to standby database:
pnpm db:dr:sync

# Verify 100% table row parity across regions:
pnpm db:dr:verify

# Export an offline JSON database snapshot:
pnpm db:dr:dump
```

See [`DISASTER_RECOVERY.md`](./DISASTER_RECOVERY.md) for the emergency failover runbook ($<5\text{min}$ RTO).

---

## 4. Deploy to Vercel

### Option A — Vercel CLI

```bash
npm i -g vercel
vercel --cwd apps/admin-web
```

Set environment variables in the Vercel dashboard under **Project → Settings → Environment Variables**.

### Option B — GitHub Integration

1. Push to GitHub
2. Import repo in [vercel.com/new](https://vercel.com/new)
3. Set **Root Directory** to `apps/admin-web`
4. Add all environment variables
5. Deploy

### Vercel Build Settings

| Setting         | Value                                                 |
| --------------- | ----------------------------------------------------- |
| Framework       | Next.js                                               |
| Root Directory  | `apps/admin-web`                                      |
| Build Command   | `cd ../.. && pnpm build --filter=@schoolos/admin-web` |
| Install Command | `pnpm install`                                        |

### Sign in with Google

Optional. With both keys set, the login pages show "Continue with Google" and
the sign-up page shows "Sign up with Google".

- An existing login (school admin, accountant, teacher) signs in with the
  Google account of the same email, once Google has verified it.
- The sign-up page makes a new school admin account, which goes on to school
  setup. The teacher app never makes accounts.
- A login still on a temporary password doesn't have to change it after a
  Google sign-in: the temporary password simply stops working.
- The platform super admin always signs in with a password.

Set up once, in [Google Cloud Console](https://console.cloud.google.com/):

1. **APIs & Services → OAuth consent screen**: app name "Kora", your support
   email and your domain. Scopes: `openid`, `email` and `profile` only. Then
   **Publish app**; while it's in testing, only listed test users can sign in.
2. **Credentials → Create credentials → OAuth client ID → Web application.**
   - Authorized JavaScript origins: `https://<admin domain>` and
     `https://<teacher domain>`
   - Authorized redirect URIs:
     `https://<admin domain>/api/auth/callback/google` and
     `https://<teacher domain>/api/auth/callback/google`
   - For local testing, also `http://localhost:3000` and
     `http://localhost:3000/api/auth/callback/google` (3001 for the teacher app).
3. Put the client ID and secret into `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`
   in **both** Vercel projects (admin and teacher), then redeploy.

Google only returns to the addresses listed in step 2, so Google sign-in works
on the production domains, not on Vercel preview URLs.

### Scheduled jobs (crons)

The jobs are listed in `apps/admin-web/vercel.json`. Vercel reads `vercel.json`
from the project's Root Directory, so a copy at the repo root is ignored.

| Job                         | When (UTC)                       | What it does                                                   |
| --------------------------- | -------------------------------- | -------------------------------------------------------------- |
| `/api/cron/generate-fees`   | 00:00 on the 1st–5th (05:30 IST) | Makes each month's bills; the later days catch anything missed |
| `/api/cron/apply-late-fees` | 02:00 daily (07:30 IST)          | Adds late fees to overdue bills                                |

After deploying, check **Settings → Cron Jobs** (or Observability → Schedules)
lists both. Each run's log shows under the job.

---

## 5. Neon Database Setup

1. Create a project at [neon.tech](https://neon.tech)
2. Copy the **connection string** (Pooled connection for production)
3. Add `?sslmode=require` if not already present
4. Set as `DATABASE_URL` in Vercel environment variables

### WhatsApp

Parents get fee receipts, fee reminders and absence alerts from one Kora WhatsApp number. Each school switches each message on in **Settings → WhatsApp**. Nothing is queued or sent until `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID` are set.

1. In Meta's App Dashboard, add the **WhatsApp** product to a Business app. For testing, use the free test number: it can message up to five numbers you add as recipients.
2. Submit the four templates in [docs/whatsapp-templates.md](docs/whatsapp-templates.md), with exactly those names, in the **Utility** category and language **English**. Messages only go out once Meta approves them.
3. Set the four `WHATSAPP_*` variables above and redeploy.
4. **Webhook:** WhatsApp → Configuration → Edit. Callback URL `https://www.koraschools.in/api/whatsapp/webhook`, verify token = `WHATSAPP_VERIFY_TOKEN`. Then subscribe to the **messages** field. This brings in delivery ticks and STOP replies.
   **Then link the WhatsApp account to the app**, or Meta sends the events only to its own test tool and every message stays at "Sent". Check with `GET https://graph.facebook.com/v23.0/<WABA_ID>/subscribed_apps`, and if your app isn't listed, `POST` to the same URL with the system-user token. Every new WhatsApp account (such as the one for a real number) needs this once.
5. For production, a System User token (Business Settings → Users → System users) with `whatsapp_business_messaging`, because the dashboard's temporary token expires in a day.

Receipts go out a moment after a payment is recorded. The daily job (`/api/cron/whatsapp`, 11 AM India time) sends due reminders (3 days before the due date), overdue reminders (3 and 10 days after) and that day's absence alerts, and retries anything still waiting. A parent who replies STOP gets nothing more from any school until they reply START.

**Limits, holds and replies**

- **Daily limit.** Meta limits how many different people a number may message in 24 hours: 250 for a new number, raised automatically as messages go out without complaints. Kora asks Meta for the current limit every hour and leaves anything over it queued for the next run.
- **Holds.** When Meta refuses for a reason that would fail every message (payment problem 131042, expired token 190, locked account, too many blocks 131048, a paused or missing template), the message goes back in the queue without using up a try and sending stops. Kora logs it to Sentry and emails `SUPER_ADMIN_EMAIL`, at most every 6 hours per problem. Messages still waiting after 3 days are dropped as out of date.
- **Replies.** A parent who replies STOP or START gets a confirmation. Any other reply gets one message a day saying the number isn't read, naming the school (and its phone, if set in the school profile). Replies within 24 hours of the parent's message are free.

---

## 6. Post-Deploy Steps

```bash
# 1. Run migrations on production DB
cd packages/db && DATABASE_URL="<prod-url>" pnpm prisma migrate deploy

# 2. Seed demo data (optional — only for demo environments)
DATABASE_URL="<prod-url>" pnpm db:seed

# 3. Verify health check
curl https://your-domain.com/api/health
```

Expected health check response:

```json
{
  "status": "ok",
  "database": { "status": "connected", "latencyMs": 12 }
}
```

---

## 7. First School Onboarding

1. Login as **Super Admin**: `super@schoolos.com`
2. Navigate to **Schools → Add School**
3. Fill school name, subdomain, admin email
4. Check "Seed default classes" for a quick start
5. Copy the generated temporary password
6. Share credentials with the school admin
7. School admin logs in and changes their password

---

## 8. Demo Credentials (after seed)

| Role         | Email               | Password    |
| ------------ | ------------------- | ----------- |
| Super Admin  | super@schoolos.com  | admin123    |
| School Admin | admin@dps.edu.in    | admin123    |
| Teacher      | priya@dps.edu.in    | teacher123  |
| Accountant   | accounts@dps.edu.in | accounts123 |

---

## 9. Resetting Demo Data

```bash
# Drop and re-seed (destructive!)
cd packages/db
pnpm prisma migrate reset --force
pnpm seed
```

---

## 10. Common Issues

| Issue                       | Fix                                                          |
| --------------------------- | ------------------------------------------------------------ |
| `NEXTAUTH_URL` mismatch     | Must exactly match your deployment URL including protocol    |
| Prisma client not generated | Run `pnpm db:generate` before build                          |
| Build fails in monorepo     | Ensure `Root Directory` is set to `apps/admin-web` in Vercel |
| Database SSL error          | Add `?sslmode=require` to `DATABASE_URL`                     |
| `NEXTAUTH_SECRET` too short | Must be at least 32 characters                               |
