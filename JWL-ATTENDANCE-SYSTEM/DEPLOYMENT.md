# Production Deployment Runbook

This runbook deploys the Next.js application to Vercel and the database,
authentication, and scheduled work to Supabase. Use separate Supabase projects
for development, staging, and production. Never point a preview deployment at
the production database.

## 1. Production environment variables

Configure variables in **Vercel > Project > Settings > Environment Variables**.
Set the public values for the environments that need them and restrict secrets
to the Production environment (and a separately provisioned staging project
for Preview). Do not add credentials to GitHub Actions, build output, or
`NEXT_PUBLIC_` variables.

| Variable | Vercel | Supabase Edge Function | Purpose |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Required | Supabase supplies `SUPABASE_URL` | Public project URL. |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Required | Not used | Public publishable key; safe for browser use with RLS enabled. |
| `NEXT_PUBLIC_SITE_URL` | Required | Not used | Canonical HTTPS app origin used for invitation/reset links and attendance QR codes. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required, server-only | Supabase supplies it | Server-side Auth administration and audit operations. Never expose to browser code. |
| `ATTENDANCE_CODE_ENCRYPTION_KEY` | Required, server-only | Required for code preparation | 32-byte AES key encoded as exactly 64 hexadecimal characters. Use the same value in both environments. |
| `AUTOMATION_JOB_SECRET` | Not used | Required for scheduled jobs | High-entropy bearer secret checked by the automation function. Also store in Vault as described below. |

Get the project URL and publishable key from **Supabase > Project > Connect**
or **Project Settings > API Keys**. Generate the encryption key and automation
secret on a trusted operator machine; store them directly in Vercel's encrypted
environment-variable settings and Supabase's secret manager. Do not paste them
into source files, SQL scripts, tickets, or chat:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

The first command generates `ATTENDANCE_CODE_ENCRYPTION_KEY`; the second
generates `AUTOMATION_JOB_SECRET`. Retain the encryption key in the approved
secret manager and restrict access: rotating or losing it prevents decrypting
currently active daily codes. If rotation is necessary, coordinate it with
code expiry and reissue active codes.

`.env.example` contains placeholders only. `.env`, `.env.local`, and other
`.env*` files are ignored by Git; do not remove the `.env.example` exception
from `.gitignore`. If a secret is ever committed, revoke and rotate it
immediately; removing it in a later commit is not sufficient.

## 2. Create and configure Supabase

1. Create a dedicated production project in the region nearest the staff and
   choose a strong, unique database password. Store it in the organization's
   secret manager.
2. Keep the Supabase project on a plan with the required backup retention and
   recovery objectives. Enable Point-in-Time Recovery (PITR) if offered by the
   selected plan.
3. Configure Auth before inviting staff:
   - In **Authentication > URL Configuration**, set **Site URL** to
     `https://<production-domain>`.
   - Add the exact redirect URL
     `https://<production-domain>/auth/callback`. Add only the exact staging
     URL for staging; avoid broad wildcard redirect rules.
   - Disable public sign-ups. Accounts should be created through the
     administrator-controlled staff invitation workflow.
   - Configure production SMTP and verify sender/domain delivery, invitation
     and password-reset templates, and rate limits. Test links end to end.
4. Configure the production and staging callback URLs in the Supabase Auth
   dashboard. `supabase/config.toml` deliberately contains localhost URLs for
   local development; do not use them as the production allowlist.
5. Apply database migrations as described below before deploying application
   code that depends on the new schema.

### Database migrations and RLS

All schema, role, attendance, RLS, audit, schedule, correction, and automation
changes are in `supabase/migrations/`, ordered by timestamp. Do not manually
recreate production objects in the SQL Editor or use `db reset` against
production. The local seed is development-only and must not be loaded into
production.

Install/use the Supabase CLI, authenticate, then link this repository to the
production project:

```powershell
npx supabase login
npx supabase link --project-ref <production-project-ref>
npx supabase migration list
npx supabase db push --dry-run
npx supabase db push
```

Run the push during a planned release window, after taking/checking a backup.
Review the dry-run output and ensure it contains only the expected migrations.
For a new project, the full migration history should be pending. If the project
already contains manually-created schema or an unexpected migration history,
stop and reconcile that history before pushing; do not repair or mark migrations
applied by guesswork. After deployment, run `npx supabase migration list` again
and confirm the remote history matches the repository.

Before production, run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`,
and `npm run build`. The automated RLS tests use PGlite and simulated Auth
claims; they are not a substitute for validating production policies with real
test accounts. Confirm the Data API exposes only the intended schemas (normally
`public` and `graphql_public`), and verify staff, manager, HR, and admin
permissions against a non-production project.

## 3. Deploy the Next.js application

1. Import the repository in Vercel and set **Root Directory** to
   `JWL-ATTENDANCE-SYSTEM`.
2. Use the standard Next.js framework preset, `npm ci` for installation, and
   `npm run build` for the production build. Vercel manages the Next.js output
   and runtime; do not set a static export.
3. Add the required Vercel variables from the table above. Set
   `NEXT_PUBLIC_SITE_URL` to the canonical production origin, without a path,
   for example `https://attendance.example.org`. Keep the service-role and
   encryption variables server-only and do not mark them as exposed to the
   browser.
4. Deploy a Preview build first against a staging Supabase project. Verify
   Auth redirects and the staff invitation, login, reset, attendance, report,
   and correction flows.
5. Deploy the production branch only after the database migrations are
   applied. Verify the deployed domain is the same origin configured in
   `NEXT_PUBLIC_SITE_URL` and Supabase Auth.

Use the platform's server-side runtime logs for deployment and request errors.
The application returns a generic route error page instead of rendering
exception details to users. `next.config.ts` sets CSP directives that prevent
framing/object embedding, plus referrer, content-type, frame, and geolocation
permissions policies; HSTS is sent in production only. Configure platform
alerts for failed deployments, server errors, and availability; do not put
credentials or personal attendance data in log messages.

## 4. Deploy the Supabase Edge Function and schedules

The `attendance-automation` Edge Function executes the protected, idempotent
background jobs. Its `verify_jwt = false` setting is intentional: Supabase
Cron calls it with the independent `AUTOMATION_JOB_SECRET` bearer value. The
function rejects requests without the matching secret. Keep this secret
separate from Supabase Auth keys.

1. In Supabase Database > Extensions, enable `pg_cron`, `pg_net`, and Vault.
2. In **Edge Functions > Secrets** in the Supabase Dashboard, set
   `ATTENDANCE_CODE_ENCRYPTION_KEY` and `AUTOMATION_JOB_SECRET`.
   Supabase supplies `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the
   function runtime. Enter secret values directly in the secret manager; do
   not put them in a saved SQL file, script, or shell command history.
3. Deploy the function:

   ```powershell
   npx supabase functions deploy attendance-automation
   ```

4. Add two secrets in Supabase Vault:
   - `jwl_project_url`: the production project URL.
   - `jwl_automation_job_secret`: exactly the same secret as
     `AUTOMATION_JOB_SECRET`.
5. Run `supabase/automation/schedule_jobs.sql` in the production SQL Editor.
   This installs the three required schedules; all cron expressions are UTC:

   | Job | Schedule | Purpose |
   | --- | --- | --- |
   | Daily code preparation | Every 5 minutes | Prepares the centre-local daily code once per scheduled centre/day. |
   | Attendance exception processing | 03:30 daily | Processes late arrivals, early departures, and non-arrivals in the preceding seven days. |
   | Missing checkout detection | Every 15 minutes | Finds ended shifts with a check-in and no checkout. |

6. Only if JWL approves these notifications, run
   `supabase/automation/schedule_optional_jobs.sql` for end-of-day reminders
   and HR summaries. Review notification recipient rules before enabling.
7. Verify jobs under Database > Cron Jobs and inspect Edge Function and
   `pg_net` request logs. Send a test request without the bearer secret and
   confirm it is rejected; do not include the secret in shell history or logs.

The SQL scripts replace their named schedules when re-run. Function/database
idempotency prevents duplicate codes, exceptions, and notification records on
retries. Monitor failed HTTP requests as well as scheduled job status; a Cron
entry alone does not prove that the Edge Function completed successfully.

## 5. Storage

The current application does not upload or retrieve objects from Supabase
Storage. `avatar_storage_path` is a profile field only; there are no storage
buckets or Storage policies in the migrations. Do not create a public bucket
for this deployment. If uploads are introduced later, add a migration for a
private bucket, object-size/type limits, narrowly scoped `storage.objects` RLS
policies, and short-lived signed URLs; test cross-user access denial.

## 6. Backups and recovery

Attendance records are operational and sensitive. Assign a named owner for
backup monitoring and recovery.

- Enable Supabase managed backups and PITR where the production plan supports
  them. Confirm the actual retention window and restore point objectives in
  the Supabase dashboard; do not assume a plan includes PITR.
- Keep a separate encrypted database backup in approved, access-controlled
  storage with retention aligned to JWL policy. Use a protected database
  connection string from the secret manager with `pg_dump` (custom format),
  and never put a production password in a committed script or command file.
  For example, from a restricted backup workspace, after loading `DATABASE_URL`
  from the secret manager into the backup operator's protected environment:

  ```powershell
  pg_dump --format=custom --no-owner --no-acl --file .\jwl-production.dump $env:DATABASE_URL
  ```

  Encrypt and transfer the dump to the approved backup store, then remove the
  local copy after confirming the stored backup. Keep the output outside the
  application repository.
- Retain and test any required backup for Supabase Storage if buckets are
  introduced. The current system has no uploaded objects to back up.
- Record recovery contacts, project identifiers, backup locations, retention,
  and restore steps in JWL's restricted operations documentation—not in this
  public repository.
- Rehearse restoring into a separate project on a regular schedule. Verify
  migrations, login, RLS role isolation, attendance history, and scheduled
  jobs before considering the restore successful.
- Treat the encryption key and database backup as a recovery pair: a backup of
  encrypted active access codes is not sufficient to display them if the
  corresponding `ATTENDANCE_CODE_ENCRYPTION_KEY` has been lost.

Do not test recovery by restoring over the live production project. Use
Supabase's supported recovery flow and a separately isolated restore target.

## 7. Release and operations checklist

- [ ] Production and staging use separate Supabase projects and credentials.
- [ ] Required application environment variables are present in Vercel.
- [ ] `.env*`, Supabase secrets, database passwords, and production credentials
  are absent from Git history and build artifacts.
- [ ] Auth production Site URL, callback allowlist, SMTP, and disabled public
  signup have been verified.
- [ ] All migrations are applied and migration history is reconciled.
- [ ] RLS and role authorization have been checked with real non-production
  accounts for STAFF, CENTRE_MANAGER, HR_MANAGER, and SUPER_ADMIN.
- [ ] Edge Function secrets, Vault values, and required Cron jobs are configured
  and observable; optional schedules are enabled only by approval.
- [ ] Backup retention and recovery ownership are confirmed, and a restore
  drill has succeeded.
- [ ] Production login, staff invitation/reset, attendance lifecycle, report
  export, correction review, and audit-log access have been smoke-tested.
- [ ] Vercel, Supabase Auth, Database, Cron, and Edge Function alerts/logs have
  named operational owners.

For application rollback, use Vercel's deployment rollback after confirming
compatibility with the already-applied database schema. Database migrations
are not automatically reversed by an application rollback; use a reviewed
forward-fix migration or the approved recovery plan.
