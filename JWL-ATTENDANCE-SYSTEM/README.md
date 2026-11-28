# JWL Staff Attendance

The application uses Next.js App Router, TypeScript, Tailwind CSS, and Supabase.

## Getting started

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set the variables described below.
3. Start the development server with `npm run dev`.

The application is available at [http://localhost:3000](http://localhost:3000).

## Visual identity

The JWL palette is defined as CSS variables in `app/globals.css` and exposed
through Tailwind theme colors:

- Primary green: `#3C7828`
- Light sky blue: `#B4DCF0`
- Warm gold: `#DCAA64`
- Dark green: `#28551D`

Reusable brand and interface components live in `components/brand/`,
`components/layout/`, `components/dashboard/`, and `components/ui/`. The supplied
JWL logo is stored at `public/jwl-logo.jpeg` and rendered by `JwlLogo`.

## Checks

- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run build`

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the production Vercel/Supabase
deployment, migration, secrets, scheduled jobs, and backup runbook.

## Supabase

### Environment variables

Get both values from your project in the [Supabase Dashboard](https://supabase.com/dashboard):

- `NEXT_PUBLIC_SUPABASE_URL`: the Project URL shown in **Connect** or **Project
  Settings > API**.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the publishable key shown in **Project
  Settings > API Keys** (or **Connect**).
- `NEXT_PUBLIC_SITE_URL`: this deployment's public origin, used for Auth email
  redirects (for example `http://localhost:3000`).
- `SUPABASE_SERVICE_ROLE_KEY`: the secret/service-role key from **Project
  Settings > API Keys**, required by server-side staff invitations, account
  activation/deactivation, and password reset workflows. Keep it server-only
  and never use a `NEXT_PUBLIC_` prefix.
- `ATTENDANCE_CODE_ENCRYPTION_KEY`: a unique 32-byte (64 hexadecimal
  character) server-only key used to encrypt the active attendance code for
  authorized HR/Admin display. Generate it with
  `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
  Store it in your deployment's secret manager and keep the same key across
  restarts; losing it prevents decrypting active codes. Never expose it with a
  `NEXT_PUBLIC_` prefix or commit its value.

The Supabase URL, publishable key, and site origin are public configuration.
Never put a secret or service-role key in a `NEXT_PUBLIC_` variable or expose
one to client code.

### Daily attendance access codes

Apply the migrations, including
`supabase/migrations/20261128161000_secure_daily_access_codes.sql`, to the
Supabase project before using the attendance-code pages. HR/Admin opening
**Daily access code** on a centre's scheduled workday creates that day's code
if one does not exist. Codes expire at midnight in the centre's timezone;
regeneration revokes the previous code. The database stores a SHA-256 hash for
validation and an authenticated ciphertext in a non-exposed schema for
authorized HR/Admin display.

The QR code opens `/attendance` with the code prefilled, but that route still
requires the staff member's own authenticated account. Set
`NEXT_PUBLIC_SITE_URL` to the public app origin so QR scans on other devices
open the correct deployment. Invalid code attempts are limited to five per
15-minute window per authenticated profile.

The attendance workflow migration,
`supabase/migrations/20261128170000_attendance_state_machine.sql`, enforces
start work → start break → return from break → repeat breaks as needed → end
work. Successful submissions use a request identifier so a network retry
returns the original event rather than creating another. Event timestamps are
assigned by PostgreSQL, and official attendance events cannot be updated or
deleted; corrections must use the attendance-correction workflow.

### Optional workplace location verification

Apply `supabase/migrations/20261128210000_workplace_location_verification.sql`
to enable the optional geofence feature. It is disabled by default. A
`SUPER_ADMIN` can configure it in **Admin settings**, with one workplace
coordinate and a 25–5,000 metre radius for every active centre. When enabled,
staff are informed before submitting attendance and their device is asked for a
location fix. The setting can either block events that cannot be verified
inside the radius or accept and flag them for HR review.

Coordinates received from the browser are used only for the server-side
distance check and are not persisted. The database retains the event's
verification result, configured radius snapshot, and check time. HR, Centre
Managers, and Super Admins can view flagged events within their authorized
scope on the attendance dashboard. Browser GPS is device-reported and is not
tamper-proof; this feature is a workplace check, not cryptographic proof of
physical presence.

### Scheduled attendance automation

The `20261128201000_background_automation.sql` migration adds protected
attendance-exception records and idempotent database jobs. The
`attendance-automation` Edge Function runs them using server-side service-role
credentials and validates a separate bearer secret; it does not require a
browser session. Its endpoint has JWT verification disabled in
`supabase/config.toml` because Cron authenticates with that bearer secret.
Requests without the configured secret are rejected.

Deploy after applying migrations:

1. Enable `pg_cron`, `pg_net`, and Vault in the Supabase project's Database
   Extensions.
2. Deploy with `npx supabase functions deploy attendance-automation`.
3. Configure these Edge Function secrets in Supabase:
   - `ATTENDANCE_CODE_ENCRYPTION_KEY`: use the same 64-hex-character value as
     the web application's server-side secret.
   - `AUTOMATION_JOB_SECRET`: a randomly generated, high-entropy secret.
     Store the same value in Vault under `jwl_automation_job_secret`.
   Supabase injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into the Edge
   Function server environment. Never place either secret in browser code.
4. In Vault, create `jwl_project_url` with the project's URL and
   `jwl_automation_job_secret` with the bearer secret above.
5. Run `supabase/automation/schedule_jobs.sql` in the Supabase SQL Editor to
   install the required schedules. These schedules use UTC:

   | Job | Schedule | Purpose |
   | --- | --- | --- |
   | Daily code preparation | Every 5 minutes | Creates the current local-day code once per active centre with a schedule. |
   | Attendance exception processing | Daily at 03:30 UTC | Records late arrivals, early departures, and staff who did not arrive, for the preceding 7 days. |
   | Missing checkout detection | Every 15 minutes | Records ended shifts that have a check-in but no checkout, for the preceding 7 days. |

   Each exception is unique per staff member, work date, and exception type.
   Attendance code issuance is serialized per centre/day and returns the
   already-issued code on retries rather than rotating it.
6. End-of-day staff reminders and HR summaries are optional. To enable them,
   run `supabase/automation/schedule_optional_jobs.sql`. Reminders run every
   15 minutes after the scheduled shift end; the HR summary runs daily at
   05:15 UTC. Notification dedupe keys prevent duplicate messages on retries.
   Disable either schedule with
   `SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = '<job-name>';`
   using `jwl-end-of-day-reminders` or `jwl-hr-attendance-summaries`.

The automation migration is safe to apply repeatedly. The schedule scripts
replace schedules with their own names when rerun. Cron stores only requests
that read the endpoint URL and bearer secret from Vault at execution time; do
not paste credentials into SQL or commit them to the repository.

### Client and session usage

- `lib/supabase/client.ts` creates the browser client for Client Components.
- `lib/supabase/server.ts` creates a request-scoped client for Server
  Components, Server Actions, and Route Handlers.
- The root `proxy.ts` refreshes auth tokens and forwards updated cookies.
- Read and validate a server-side session with
  `await supabase.auth.getClaims()`; do not use `getSession()` to authorize
  server requests. With Next.js Cache Components enabled, place dynamic
  Supabase reads in a `<Suspense>` boundary in Server Components.
- `GET /api/auth/session` reports whether the current request has verified
  claims. Its response is not cacheable.

Supabase CLI settings are in `supabase/config.toml`; add SQL migrations under
`supabase/migrations/`. Start a local Supabase stack with `npx supabase start`
after installing the Supabase CLI. Apply migrations locally with
`npx supabase db reset` (this resets the local database). For a linked hosted
project, use `npx supabase link --project-ref <project-ref>` followed by
`npx supabase db push`.

### Local demo account

The configured local seed creates a sample `STAFF` account and staff profile.
After `npx supabase start`, set the app's Supabase URL and publishable key to
the local values reported by `npx supabase status`, then run
`npx supabase db reset`. Sign in with:

- Email: `demo@jwl.test`
- Password: `JWL-Demo-2026!`

These are intentionally public local-development credentials. The login page
shows them only when running in development against the local Supabase URL.
The seed is for local databases only; do not apply it to a hosted project.

The initial schema migration creates the 13 attendance tables, row-level
security policies, audit/update-time triggers, and RPCs for issuing daily
centre codes and recording attendance events. Attendance dates use each
centre's timezone; weekly schedule `effective_to` dates are exclusive.
Attendance events and audit records are append-only; corrections are stored
as reviewed proposals. Daily access codes are returned once when issued and
only their SHA-256 hashes are stored.

Weekly staff schedules are configured in the HR/admin staff editor. Each
scheduled weekday records local start/end times, overnight shifts, an unpaid
break allowance, a grace period, centre, department, and effective dates.
Attendance reports calculate arrival, lateness, actual breaks and work time,
expected time, early departure, overtime, and status using the centre's IANA
timezone. Schedule effective dates are defaulted and validated against the
selected centre's local date. Schedule edits are captured by the existing
immutable audit log.

The HR, Super Admin, and Centre Manager dashboard uses the
`20261128191000_hr_attendance_dashboard.sql` RPC for daily statistics and
attendance rows. Centre Managers are restricted to centres they manage. The
dashboard supports date, staff name/ID, centre, department, and status filters,
with optional 30-second refresh. Attendance dates and event display times use
each centre's local timezone.

New Supabase Auth users receive a profile with the `STAFF` role. The supported
application roles are `SUPER_ADMIN`, `HR_MANAGER`, `CENTRE_MANAGER`, and
`STAFF`; role membership is read from `profiles`/`roles` on the server and is
also enforced by RLS. Never authorize from browser-supplied role values.

After creating the first administrator Auth user and applying all migrations,
run this in the Supabase SQL Editor. Replace the email with the Auth user's
email; this creates a missing profile or updates the role on an existing one.
Only assign `SUPER_ADMIN` to a trusted administrator:

```sql
DO $$
DECLARE
  target_email CONSTANT text := 'admin@example.com';
  target_role CONSTANT text := 'SUPER_ADMIN';
  target_user_id uuid;
  target_role_id uuid;
BEGIN
  SELECT id
  INTO target_user_id
  FROM auth.users
  WHERE lower(email) = lower(target_email);

  IF target_user_id IS NULL THEN
    RAISE EXCEPTION 'No Supabase Auth user found for %', target_email;
  END IF;

  SELECT id
  INTO target_role_id
  FROM public.roles
  WHERE name = target_role;

  IF target_role_id IS NULL THEN
    RAISE EXCEPTION 'Role % not found; apply all database migrations first', target_role;
  END IF;

  INSERT INTO public.profiles (id, role_id, full_name, phone)
  SELECT
    auth_user.id,
    target_role_id,
    COALESCE(
      NULLIF(btrim(auth_user.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(split_part(COALESCE(auth_user.email, ''), '@', 1), ''),
      'Staff'
    ),
    auth_user.phone
  FROM auth.users AS auth_user
  WHERE auth_user.id = target_user_id
  ON CONFLICT (id) DO UPDATE
  SET role_id = EXCLUDED.role_id,
      updated_at = now();

  RAISE NOTICE 'Assigned role % to %', target_role, target_email;
END
$$;
```

### Authentication

Email/password login, persistent cookie sessions, protected dashboard routes,
logout, and password recovery use Supabase Auth. Configure the Supabase
Dashboard **Authentication > URL Configuration** with the local Site URL
`http://localhost:3000` and the redirect URL
`http://localhost:3000/auth/callback`. Add the equivalent callback URL for
each deployed environment. The callback exchanges the one-time PKCE code for
a cookie-backed session before redirecting to the password reset page.

Sign-in requires an existing Auth user in the configured Supabase project.
The `demo@jwl.test` account is only created by the local seed and does not
exist in a hosted project. Create the first hosted administrator in the
Supabase Dashboard under **Authentication > Users**, apply the database
migrations, then promote that profile using the SQL above.

Use `getClaims()` on the server for verified session identity, and
`getCurrentUserContext()` to load the caller's profile, database role, and
staff/department/centre details under RLS. Passwords are handled only by
Supabase Auth and are never written to application tables.

### Role-based access

The application permission matrix is defined in
`lib/auth/permissions.ts`; server pages and actions should call
`requirePermission()` from `lib/auth/authorization.ts` before performing a
role-specific operation. The dashboard displays only the permissions assigned
to the role read from the database.

The `20261128120000_role_based_access_control.sql` migration enforces the same
roles in PostgreSQL RLS. `SUPER_ADMIN` and `HR_MANAGER` can access organization
attendance; `CENTRE_MANAGER` access is scoped to staff whose centre names them
as manager; `STAFF` access is limited to their own profile and attendance.
Staff can submit correction proposals but cannot edit official attendance
rows. Reviewers can approve or reject only corrections in their authorized
scope. Daily-code RPC access is restricted to `SUPER_ADMIN` and `HR_MANAGER`.
Role definitions are fixed; `SUPER_ADMIN` manages role assignments through
profile records rather than adding arbitrary role names.

The `20261128193000_attendance_correction_workflow.sql` migration adds the
`/corrections` workspace. Staff can submit a missed event or request a change
to an existing event with a centre-local requested time, reason, and supporting
explanation. HR and Centre Managers can approve or reject requests within
their scope. Decisions and submissions are audited, and approval never changes
or replaces the original attendance event.

### Staff management

The `/staff` directory and its add, edit, detail, and attendance pages are
restricted server-side to `HR_MANAGER` and `SUPER_ADMIN`. Directory search and
filters run through the role-checking `admin_search_staff` database function.
Staff IDs are unique case-insensitively. New staff receive a Supabase Auth
invitation and are assigned the fixed `STAFF` role by the auth trigger; they
set their own password through the invite/reset flow.

The `20261128150000_staff_management.sql` migration adds the staff editor and
status RPCs. HR/admin changes to profiles, staff records, and schedules use the
existing audit triggers; password-reset requests are explicitly logged before
Supabase Auth sends the reset email. Deactivating a staff member also bans
their Supabase Auth account; activation reverses that ban. Set the server-only
`SUPABASE_SERVICE_ROLE_KEY` and `NEXT_PUBLIC_SITE_URL` before using invitations,
account activation, or password resets.

The `20261128195000_complete_audit_logging.sql` migration adds request IP/device
context, explicit staff/role/schedule/setting/attendance event categories, and
immutable audit records. Login, failed login, logout, and report exports are
logged by server-only code; database triggers record row changes. HR Managers
and Super Admins can search the controlled `/audit-logs` page. The
`SUPABASE_SERVICE_ROLE_KEY` is required for application-generated auth and
export audit events and must remain server-only.

The staff detail page summarizes the last 30 days of scheduled attendance,
including absent days and daily arrival, lateness, actual break/work time,
expected time, early departure, overtime, and attendance status.

Run `npm test` for the unit and database/RLS suites, or run `npm run test:unit`
and `npm run test:rls` separately. The Vitest suite checks validation,
authorization, Server Actions, login, report-export Route Handler access, and
the staff attendance flow in jsdom. The RLS suite applies the migrations twice
to an in-memory PostgreSQL-compatible PGlite database, simulates Supabase
`auth.uid()` claims, and exercises role scopes, codes, attendance transitions
and metrics (including early departure), corrections, audit logs, reports, and
geofencing.

These are local unit, component, RPC, and RLS tests; they do not start a hosted
Supabase project or run a real-browser end-to-end session. PGlite does not
include `btree_gist`, so the test fixture omits only the schedule-overlap
exclusion constraint; production migrations retain it.
