# MPAVS: Military Personnel Air Travel Verification and Coupon Management System

A secure web application for Defence Headquarters (DHQ) and the Nigerian Army, Navy and Air Force to keep a central database of **serving** personnel, verify personnel by name and service number, and issue unique military air-travel concession coupon codes.

> **Scope.** MPAVS verifies eligibility and issues coupon codes only. It does **not** book flights, show schedules or fares, take payments or issue tickets. Coupons are to be used on the official Air Peace website under the approved concession terms; their acceptance depends on an arrangement with the airline that is not yet in place.

> **Test data.** The development seed contains only **invented** personnel records, flagged `is_test_data` and using service numbers that begin with `TST-`. Do not load genuine personnel information until hosting, security and administrative arrangements are approved.

---

## Architecture

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS 4, Motion, Lucide icons, Recharts |
| Backend | Supabase: PostgreSQL 17, Row Level Security, `SECURITY DEFINER` SQL functions, one Edge Function |
| Auth | Supabase Auth (email + password) with mandatory TOTP multi-factor authentication for administrators |
| Secrets | Supabase Vault (coupon-encryption key and hashing pepper) |
| Scheduling | `pg_cron` (hourly coupon expiry and token clean-up) |

```
Browser ──HTTPS──► Supabase API ──► PostgreSQL
   │                   │              ├─ RLS on every table (anon role has NO table access)
   │                   │              ├─ verify_personnel(), generate_coupon()   ← public, rate limited
   │                   │              └─ admin_*() functions                     ← role, Service scope and MFA checked inside
   └──────────────────► Edge Function admin-users (service-role key stays on the server)
```

### Database (see `supabase/migrations/`)

| Table | Purpose |
|---|---|
| `services` | The three Services (NA, NN, NAF) |
| `admin_users` | Administrator profiles, 1:1 with `auth.users`; role and Service scope |
| `personnel` | Central register of serving personnel; unique service number |
| `upload_batches` | Bulk upload summaries and per-row rejection reasons |
| `verification_requests` | Every public verification attempt and its outcome |
| `verification_tokens` | Short-lived, single-use tokens (hash only) linking a verification to coupon generation |
| `coupons` | Coupons: reference, encrypted code, code hash, masked hint, expiry, usage limit, status |
| `coupon_redemptions` | Redemption events, ready for a future airline integration |
| `audit_logs` | Append-only audit trail (updates and deletes are blocked by trigger) |
| `system_settings` | Configurable rules (coupon expiry, limits, rate limits, MFA, alerts) |

### Roles

| Role | Can do |
|---|---|
| DHQ Super Administrator | Everything: all Services, coupons (cancel, revoke, record redemption), administrators, settings, audit trail |
| Service Administrator (Army / Navy / Air Force) | Register, upload, edit, suspend and deactivate records of **their own Service**; view their Service's verifications, coupons, uploads and reports |
| Verification Officer | Read-only monitoring of verifications, coupons and reports, for one Service or all |

All of this is enforced in the database (RLS policies and checks inside each function), not only in the interface.

---

## Run it locally

Requirements: Node 20+, Docker.

```bash
npm install
npx supabase start          # starts Postgres, Auth, API and Edge runtime in Docker
npx supabase db reset       # applies migrations and loads TEST seed data
npx supabase functions serve &   # serves the admin-users edge function
npx supabase status         # copy the API URL and ANON_KEY
cp .env.example .env.local  # paste them in
npm run dev                 # http://127.0.0.1:5173
```

Test administrator accounts (local only; password `Mpavs!Demo2026`):

| Email | Role |
|---|---|
| `dhq.admin@mpavs.test` | DHQ Super Administrator |
| `army.admin@mpavs.test` | Nigerian Army Administrator |
| `navy.admin@mpavs.test` | Nigerian Navy Administrator |
| `airforce.admin@mpavs.test` | Nigerian Air Force Administrator |
| `verification.officer@mpavs.test` | Verification Officer (all Services) |

At first sign-in each account sets up an authenticator app (Microsoft Authenticator, Google Authenticator or similar).

To try the public portal, use any test record from the Personnel database, for example a name and `TST-NA/10001`-style number.

### Tests

```bash
npm run test:db        # 67 backend checks: RLS, roles, verification, coupons, rate limits, audit
node scripts/e2e.mjs   # browser walkthrough of the portal and admin (needs Playwright + the dev server)
npm run build          # type-check and production build
```

---

## Deploy to a hosted Supabase project

### External services and credentials

| Item | Where it comes from | Who holds it |
|---|---|---|
| Supabase project URL | Supabase dashboard → Project Settings → API | Frontend build (`VITE_SUPABASE_URL`) |
| Publishable / anon key | Same page | Frontend build (`VITE_SUPABASE_ANON_KEY`); safe to expose, RLS protects data |
| Service-role key | Same page | **Server only.** Supabase injects it into the Edge Function automatically. Used once on your own computer by `scripts/create-admin.mjs`. Never commit or share it. |
| Database password | Set when creating the project | Only for `supabase db push` / `link` |
| Static hosting (Vercel, Netlify or Cloudflare Pages) | Your account | Serves the built frontend over HTTPS with the security headers in `vercel.json` / `public/_headers` |
| Custom domain + TLS certificate | Your DNS provider; certificates are issued automatically by the host | |
| SMTP provider (optional) | For password-reset emails from Supabase Auth | Supabase dashboard → Auth → SMTP |

### Steps

1. **Create the project** on supabase.com (a paid plan is recommended for daily backups and point-in-time recovery). Choose the region closest to Nigeria that meets your data-residency policy.
2. **Link and push the schema** (does not load test data):
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   npx supabase db push
   npx supabase config push   # applies auth settings from supabase/config.toml (MFA, password rules, sign-ups off)
   npx supabase functions deploy admin-users
   npx supabase secrets set MPAVS_ALLOWED_ORIGINS=https://your-domain.example
   ```
3. **Enable `pg_cron`** under Database → Extensions if it was not created by the migration, then run `npx supabase db push` again.
4. **Check Auth settings** in the dashboard: sign-ups disabled, minimum password length 12 with mixed characters, TOTP MFA enabled, JWT expiry 1 hour.
5. **Create the first DHQ Super Administrator** from your own computer:
   ```bash
   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=<service-role-key> \
     node scripts/create-admin.mjs officer@example.mil "Full Name" "Rank"
   ```
   Further administrators are created in the app under **Administrators**.
6. **Build and host the frontend** with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set, e.g. on Vercel (uses `vercel.json`) or Netlify/Cloudflare Pages (uses `public/_headers` and `public/_redirects`).
7. **Backups:** confirm daily backups (and PITR if purchased) under Database → Backups. For an additional offline copy: `npx supabase db dump --data-only -f backup.sql` on a schedule, stored encrypted.

---

## Security controls

| Requirement | Implementation |
|---|---|
| HTTPS / TLS | Supabase API is TLS-only; HSTS and a strict Content-Security-Policy are set on the frontend host |
| Password hashing | Supabase Auth (bcrypt); 12+ character passwords with mixed character classes |
| MFA for administrators | TOTP required by default; enforced in RLS (`aal2` claim) and in every admin function and the Edge Function |
| RBAC | Roles and Service scope in `admin_users`; checked by RLS and inside every function |
| Session management | Sessions in `sessionStorage` (end when the tab closes), 1-hour tokens, auto sign-out after 15 minutes idle, sign-in and sign-out logged |
| Input validation / SQL injection / XSS | All writes go through parameterised SQL functions that validate every field; React escapes all output; CSP blocks inline scripts |
| Rate limiting | Per network address (default 10/hour) and per service number (5 failures/hour lock-out) on the public portal; failed admin sign-ins logged |
| Encryption at rest | Supabase encrypts disks (AES-256). Coupon codes are additionally encrypted with a key in Supabase Vault and stored with a SHA-256 hash; administrators only see a masked code. Client IPs are stored only as salted hashes |
| No public database access | The `anon` role has no table privileges at all; the public portal can call only `verify_personnel`, `generate_coupon` and `get_public_config`, which never return other people's data and do not say whether the name or the number was wrong |
| Unauthorised coupon generation | A coupon needs a single-use, 15-minute token issued only by a successful verification; rows are locked so simultaneous requests cannot issue two coupons |
| Unauthorised downloads | Exports are limited to the user's scope by RLS, capped (default 10,000 rows) and recorded in the audit trail; the audit trail itself can only be exported by DHQ |
| Uploaded files | Only `.csv`/`.xlsx`, max 5 MB and 10,000 rows, parsed in the browser; every row is re-validated on the server; exported cells are protected against spreadsheet formula injection |
| Error handling | Database errors are mapped to plain messages; internal details are never shown |
| Audit | Personnel create/update/status/delete, bulk uploads, verification outcomes, coupon generate/cancel/revoke/redeem, admin sign-in/out and failures, administrator changes, settings changes (old and new values), report exports |

## Future Air Peace integration

The data model already supports it: `coupons.code_hash` allows lookup without decrypting codes, `usage_limit`/`usage_count` track use, and `coupon_redemptions.source = 'airline_api'` is reserved. A future validation endpoint would accept a code, hash it, check status and expiry, and record a redemption, authenticated with an airline-specific key. It is intentionally not built yet.
