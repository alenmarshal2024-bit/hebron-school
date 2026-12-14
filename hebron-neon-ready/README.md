# Staff portal — developer notes

Cloudflare Worker (`worker/index.mjs`) serving the static UI from `dist/` and the API at `/api/*` (`server/api.mjs`), backed by Neon Postgres.

## Layout

```
worker/index.mjs        Cloudflare Worker entry (pages + /api)
wrangler.jsonc          Cloudflare config — no secrets
server/api.mjs          Role-protected REST API
server/security.mjs     Password hashing (PBKDF2, Web Crypto) and sessions
server/csv.mjs          CSV parsing and validation for student imports
server/finance.mjs      Integer-paise money rules
public/                 Staff portal UI (plain JS + CSS), /setup page
db/00x_*.sql            Database migrations (additive, safe to re-run)
scripts/                Build, migrate, command-line bootstrap
templates/              Student import CSV template
tests/                  Automated tests (node --test)
```

## Run locally

Node.js 20.19+.

```bash
npm install
npm run build
npm test
```

`npm run cf:dev` runs the Worker locally; it needs `DATABASE_URL` in a git-ignored `.dev.vars` file.

## Deploy (Cloudflare + Neon)

1. **Database:** run `db/001_school.sql`, `002_multi_school.sql` and `003_parent_messages.sql` in order in the Neon SQL Editor, or run `npm run db:migrate` with `DATABASE_URL` in a git-ignored `.env.local`.
2. **Cloudflare:** Workers & Pages → Import a repository → this repo. Root directory `hebron-neon-ready`, build command `npm run build`, deploy command `npx wrangler deploy`.
3. **Secrets** (Worker → Settings → Variables and Secrets, type **Secret**):
   - `DATABASE_URL` — Neon pooled connection string (required)
   - `SETUP_TOKEN` — only for creating the first principal at `/setup`; delete it afterwards
4. Check `/api/health` returns `{"ok":true,"postgres":true}`.

`keep_vars` is on in `wrangler.jsonc`, so variables set in the dashboard survive deploys.

## Before real rollout

- Password reset by email; login attempt limits.
- Daily database backups with a tested restore.
- Edit/remove students; change a staff member's classes after inviting them.
- Fee receipts and payment reversals.
- Malayalam message templates; optional automatic sending via the WhatsApp Business API (messages are already queued for it).
- Privacy review — the app holds children's data and parents' phone numbers.

Never commit `.env*`, `.dev.vars` or real student data.
