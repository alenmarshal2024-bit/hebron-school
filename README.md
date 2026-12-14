# School Staff Portal

A web app that helps two schools in India — **Hebron School** and **True Light English Medium School** — run their day: teachers take attendance and keep student notes, the front office records fees, and the principal keeps parents informed on WhatsApp.

Designed and built by **Alen Marshal** with AI-assisted development (Claude). Currently in pilot testing with made-up data before the schools go live.

![Principal dashboard](docs/screenshots/principal-dashboard.png)

## What it does

| | |
|---|---|
| **Daily attendance** | Teachers mark their class (Present / Absent / Late / Half day) from a phone in under a minute, and can correct it later. The principal sees today's numbers per class and an automatic list of students **absent 3+ school days in a row** (holidays and weekends are skipped automatically). |
| **Parent updates on WhatsApp** | Teachers record quick notes on hygiene, uniform, homework and punctuality. The app turns them into one friendly message per child, plus absence alerts and event announcements. The principal taps **Send on WhatsApp** — no WhatsApp Business account needed. A sent log stops anyone messaging the same parent twice. |
| **Fee collection** | Front office and principal record cash, UPI, bank and cheque payments. Amounts are stored exactly in paise, and a double-tapped "save" can never record the same payment twice. |
| **Students and staff** | Teachers add or import (CSV) students for their own classes, with row-by-row error checking before anything is saved. The principal invites staff and assigns classes. |
| **Two schools, one app** | A central administrator switches between schools; each school has its own name, crest and colours, and staff of one school can never see the other's data. |

## Who can do what

Permissions follow how the schools actually work, and are enforced on the server (not just hidden in the screens).

| Task | Principal | Teachers | Front office |
|---|---|---|---|
| Take attendance | View only | ✅ Own classes | — |
| Collect fees | ✅ | — | ✅ |
| Parent messages | ✅ Only the principal | — | — |
| Add / import students | ✅ | ✅ Own classes | — |
| Add staff | ✅ Only the principal | — | — |

<p>
<img src="docs/screenshots/attendance-phone.png" width="260" alt="Teacher taking attendance on a phone">
<img src="docs/screenshots/parent-messages.png" width="560" alt="Parent messages ready to send on WhatsApp">
</p>

![Second school with its own branding](docs/screenshots/true-light-branding.png)

## How it's built

- **Cloudflare Workers** — serves the app and its API on Cloudflare's free tier; every push to `main` deploys automatically.
- **Neon Postgres** — the database; each school's data is kept separate by `school_id`.
- **Plain JavaScript** — no framework, so the app loads fast on low-end phones and stays easy to change.
- **Tested** — 33 automated tests, plus a permission audit of 21 actions × 6 staff roles and cross-school isolation checks.

The code is in [`hebron-neon-ready/`](hebron-neon-ready/). Setup and developer notes are in its [README](hebron-neon-ready/README.md).

All screenshots use made-up students and staff. Phone numbers are masked.
