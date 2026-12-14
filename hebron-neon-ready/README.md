# Hebron School — staff portal (Cloudflare Workers + Neon Postgres)

**Updated:** 14 December 2026. **Hosting:** moved from Netlify to **Cloudflare Workers** (Netlify's free credits ran out). **Database:** Neon Postgres. **Stage:** tested locally against a real Postgres database; not yet live.

- `/` — database-backed staff portal.
- `/setup` — one-time page to create the first principal account (no laptop commands needed).
- `/preview/` — **fictional-data-only** browser demo.
- `worker/index.mjs` — Cloudflare Worker: serves the pages and runs the API at `/api/*`.
- `server/api.mjs` — the school API. `db/001_school.sql` — database tables.

## What's implemented

- Login with staff email, PBKDF2-SHA256 password hashing (100,000 iterations, the Cloudflare maximum), server-side sessions and HttpOnly/Secure cookie.
- Admin/Principal, Teacher and Accountant home pages.
- Principal can invite staff with a temporary password, assign roles and classes, and revoke non-principal access.
- Staff must change the temporary password; teachers fill in their own profile.
- Principal adds students one by one or by CSV upload, with rejected-row preview and duplicate admission-number checks.
- Teachers see only their classes; only the class teacher can record observations and escalations.
- Fee charges and cash/UPI/bank/cheque payments in integer paise with idempotency keys; ledger and summaries.

**Not yet implemented:** emailed invites and password reset; receipt PDFs; payment reversals; WhatsApp sending; file uploads; 3-consecutive-day absence alerts; automated backups.

## Go live — all in the browser

### 1. Database (Neon)
1. In the Neon console, open the project and the **SQL Editor**.
2. Paste the whole of `db/001_school.sql` and run it.
3. Copy the **pooled connection string** (Dashboard → Connect). This is `DATABASE_URL`. Never paste it into GitHub or a chat.

### 2. Website (Cloudflare)
1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository** → choose GitHub → `hebron-school`.
2. **Root directory:** `hebron-neon-ready`. Build command: `npm run build`. Deploy command: `npx wrangler deploy` (the defaults read `wrangler.jsonc`).
3. Deploy. You'll get an address like `https://hebron-school.<your-name>.workers.dev`.
4. Worker → **Settings → Variables and Secrets** → add two **Secrets**:
   - `DATABASE_URL` — the Neon pooled connection string.
   - `SETUP_TOKEN` — any long random phrase (16+ characters) you make up and keep private.
5. Open `https://…workers.dev/api/health`. It should show `"ok":true,"postgres":true`.

### 3. First principal account
1. Open `https://…workers.dev/setup`, enter the `SETUP_TOKEN`, the principal's name, email and a strong password.
2. This works only once, while no staff account exists. Afterwards **delete the `SETUP_TOKEN` secret** in Cloudflare.
3. Sign in at `/`. Test with a **fictional** teacher, a fictional CSV and a fictional fee payment before entering real student data.

Every push to GitHub redeploys automatically. Cloudflare's free plan serves the pages without limit and allows 100,000 API requests a day.

### Local development (optional)
Node.js 20.19+: `npm install`, `npm run build`, `npm test`. `npm run cf:dev` runs the Worker locally (needs `DATABASE_URL` in a `.dev.vars` file, which is git-ignored). `scripts/migrate.mjs` and `scripts/bootstrap.mjs` remain available for command-line setup via `.env.local`.

## 5. Import students

The principal can use **Students → + Add Student** for one student, or **Students → Import CSV** for a batch. A starter template is at `templates/students_template.csv` and available from within the UI.

Accepted columns:

| Column | Required? | Example |
| --- | --- | --- |
| `admission_number` | Yes | HB2001 |
| `name` | Yes | Sample Student |
| `class` | Yes | Class 3 |
| `guardian_name` | No | Sample Guardian |
| `guardian_phone` | No | +919999999999 |
| `preferred_language` | No | `en` or `ml` |

The principal sees row-level errors before committing; unknown class, duplicate admission, invalid language and invalid phone are rejected. Each batch is capped at **1,000 students**. Parents' WhatsApp consent defaults to **false**.

**Other import options:** use Excel → **Save As CSV UTF-8**, or Google Sheets → **File → Download → CSV**, then import the CSV. Native `.xlsx` import, copy/paste from a spreadsheet and Google Sheets sync can be implemented later. For a one-off 200-student import, CSV is simplest and cheapest.

## 6. Verification (14 December 2026)

| Check | Result |
| --- | --- |
| `npm test` | 25/25 passed |
| `wrangler deploy --dry-run` | Worker bundles (≈63 KB gzipped) |
| Local Worker (`wrangler dev`) | Pages, `/preview/`, security headers and `/api` routing work |
| PBKDF2 hashing inside the Workers runtime | Works |
| Full API flow against real PostgreSQL 16 | Setup, login, classes, students, duplicates, staff invite, password change, fee payment and summary all work |
| Live Cloudflare + Neon | **Not yet done** — needs the steps above |

## 7. Structure

```
worker/index.mjs            Cloudflare Worker entry (pages + /api)
wrangler.jsonc              Cloudflare configuration (no secrets)
public/                     Staff portal UI, setup page, _headers
preview/                    Fictional-data-only demo
server/api.mjs              Role-protected REST API
server/security.mjs         Password hashing and sessions (Web Crypto)
server/csv.mjs              CSV parsing/validation
server/finance.mjs          Integer-paise financial rules
db/001_school.sql           PostgreSQL schema
scripts/                    Build, migration and command-line bootstrap
netlify/, netlify.toml      Old Netlify setup (no longer used)
tests/                      Automated tests
```

## 8. Priorities before real school rollout

1. Complete the Cloudflare + Neon go-live steps and verify with fictional data.
2. Migrate the auth flow to Neon Managed Auth if required, or formally accept independently managed application sessions; don't maintain two conflicting identity sources.
3. Confirm class-teacher assignments; add secure password recovery and invitation email provider.
4. Enable daily encrypted off-site backups and test restoration.
5. Complete fee receipts, reversals, ledger controls and daily reconciliation reports.
6. Add attendance submissions, holidays and reliable 3+ school-day absence alerts.
7. Integrate official WhatsApp Business messaging with parental opt-in, template approval and delivery audit.
8. Enable private file uploads, realtime subscriptions, and optional AI only if their use cases justify the cost and privacy obligations.

## Dashboard refresh — 11 November 2026

The principal home now includes pastel attendance cards, a recorded-attendance
ring and class breakdown, unresolved teacher concerns, quick fee entry, and a
desktop sidebar with bottom navigation on phones. Missing attendance is shown
as unmarked, not present. Late and half-day records count in the labelled
present category; percentages use marked students as the denominator.

Lesson reviews, announcements/WhatsApp and consecutive-school-day absence
tracking still require their backing workflows. Their panels explicitly show
that they are not connected. No calendar-based absence count is inferred.
The full fictional demo at /preview/ is unchanged.

Validation: build and 23 automated tests pass, including dashboard aggregation
and principal-only school-wide data. No live Neon database validation was run.
Browser screenshot validation was blocked by this environment's Chromium
socket restrictions; responsive CSS still needs a visual check after deployment.

Redeploy this complete project to the existing Netlify site with its current
Neon environment variables. Use the existing build command `npm run build`,
publish directory `dist`, and functions directory `netlify/functions`. A static
folder-only upload will not rebuild the updated API function. No schema changes
are required for this dashboard refresh.
