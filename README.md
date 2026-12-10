# Smart Health Grid

**AI-assisted resource management for Primary and Community Health Centres (PHCs/CHCs).**
One district view of medicine stock, patient load, beds, doctors and diagnostics, with
explainable forecasts and recommendations that a district officer approves before anything moves.

**Live demo:** https://smart-health-grid.onrender.com
(free hosting: the first visit after a quiet period can take ~50 seconds to wake up)

> Demo environment. Every facility, person and figure is synthetic and fictional. This is not real government health data.

## Try it in 2 minutes

1. Run it locally (below) and open **/login**. On the sign-in page, click a demo account to fill the form, then **Sign in**.
   In demo mode all demo accounts use the password shown on that page. A site with a permanent
   database uses a private staff password instead, because it holds real sign-ups.
2. Suggested tour as **Dr. Kavita Rao (Demo District Admin)**:
   - **Dashboard**: district risk at a glance, with the reason behind every score.
   - **Digital twin map**: every centre on one map; switch layers (demand, stock, beds, doctors, diagnostics, alerts).
   - **Live load & overload**: early warnings before a centre runs past safe capacity, with nearby centres that have room.
   - **Redistribution / Distribution**: stock transfer suggestions, emergency borrowing with a lender ledger, and a near-expiry optimizer.
   - **Workforce**: doctor workload and approval-based redeployment.
   - **Alerts, Reports, Audit**: every action is logged.
3. Public side: open **/** and choose **Sign up**. Anyone can create an account with a mobile number, pick a service, centre and time, and get a confirmed seat with a printable slip. Staff can also register patients at **/register**, where requests are allocated fairly by distance in hourly batches.
4. Switch the language to **हिंदी** from the top bar.

| Demo account | Role | Can do |
|---|---|---|
| Dr. Kavita Rao | District admin | Everything in the district; approves transfers and redeployments |
| Ravi Kumar (PHC Amarpur) | Facility staff | Own centre: stock, footfall, beds, queue |
| Sunita Devi (CHC Sundarpur) | Facility staff | Own centre |
| Dr. Meena Joshi (CHC Sundarpur) | Facility staff (doctor) | Geofenced mobile attendance |
| A. Mehta | Read-only observer | View only |
| S. Verma (Rampur) | District admin | A second district, to show data isolation |

## Features

- **Facilities and daily operations:** inventory with batches and expiry, footfall, beds, attendance, diagnostics.
- **Explainable forecasting:** weekday-weighted demand forecasts, back-tested against a simple rolling mean; the method and accuracy are shown, not hidden.
- **Risk scoring:** a transparent weighted score per centre (stock, beds, doctor coverage, diagnostics, demand spikes) with the contributing factors listed.
- **Stock redistribution:** donor/recipient matching that never takes a donor below its safety stock; FEFO (first-expiry, first-out) issuing.
- **Medicine distribution lifecycle:** request → dispatch → receive, emergency borrowing, a borrowing ledger, replenishment and restoring the lender.
- **Patient registration and allocation:** hourly batch allocation using deferred acceptance (nearest-first, capacity-aware, deterministic tie-breaks); emergencies are never diverted.
- **Doctor workforce:** workload-based redeployment suggestions; geofenced mobile attendance with a password step-up and no biometrics. Mismatches go to review, never automatic absence.
- **District digital twin, overload warnings, live queue and wait estimates, expiry optimizer.**
- **Low-connectivity mode:** submissions made offline are queued on the device and replayed exactly once when back online.
- **Bilingual:** English and Hindi throughout.
- **Accessible:** WCAG AA colour contrast (checked by an automated test), keyboard navigation, labelled landmarks; axe audits show 0 violations on the main pages.

Recommendations are advisory: no stock, patient or staff movement happens without a human approval, and every approval is audited.

## Architecture

- **Next.js 16 (App Router) + TypeScript + Tailwind CSS 4**, server components and server actions.
- **Postgres with Row-Level Security.** The same SQL migrations (`supabase/migrations/`) run on:
  - **Supabase** in production (`DATABASE_URL`), or
  - **PGlite** (embedded Postgres) in demo mode, which needs no external services. The live demo runs this way.
- Every user query runs as that user under RLS (`withUser`); all stock movements go through `SECURITY DEFINER` SQL functions with row locks, idempotency keys and audit records.
- Analytics are plain, deterministic TypeScript in `src/lib/analytics`, `src/lib/allocation` and `src/lib/workforce`, so they can be unit-tested and explained.

## Run locally

Requires Node.js 22+.

```bash
npm ci
npm run dev          # http://localhost:3000, demo mode, seeds synthetic data on first run
```

Useful scripts:

| Command | What it does |
|---|---|
| `npm test` | All tests (unit + database integration) |
| `npm run test:coverage` | Tests with a coverage report |
| `npm run validate` | Lint, typecheck, tests with coverage, production build |
| `npm run db:reset` | Recreate the local demo database (stop `npm run dev` first) |

Configuration is via environment variables. Demo mode needs only `SHG_SESSION_SECRET`.
**Permanent database:** set `DATABASE_URL` (Supabase > Connect > Transaction pooler) and `SHG_STAFF_PASSWORD`
(10+ characters), then run `npm run db:setup`. It applies missing migrations, adds the fictional centres to an
empty database, and never resets existing data.

Optional Supabase Auth mode for staff uses `DATABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.
Never commit `.env` files.

## Testing

124 automated tests (Vitest) cover forecasting, stock assessment, risk scoring, redistribution, allocation,
distribution, workforce, validation, authorization and accessibility contrast. Integration tests run the real
SQL migrations and RLS policies against an in-memory Postgres. CI runs lint, typecheck, tests with coverage
and a production build on every push. See [TESTING.md](TESTING.md).

## Deployment

- **Render (live demo):** `render.yaml` is a Render Blueprint. It builds the app and seeds the demo database at
  build time, so it fits the free 512 MB instance.
- **Google Cloud Run:** a Cloud Build trigger deploys from `main`.
