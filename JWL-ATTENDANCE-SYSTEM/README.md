# JWL Staff Attendance

The application uses Next.js App Router, TypeScript, Tailwind CSS, and Supabase.

## Getting started

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set the variables described below.
3. Start the development server with `npm run dev`.

The application is available at [http://localhost:3000](http://localhost:3000).

## Checks

- `npm run typecheck`
- `npm run lint`

## Supabase

### Environment variables

Get both values from your project in the [Supabase Dashboard](https://supabase.com/dashboard):

- `NEXT_PUBLIC_SUPABASE_URL`: the Project URL shown in **Connect** or **Project
  Settings > API**.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the publishable key shown in **Project
  Settings > API Keys** (or **Connect**).

These are intended for browser use. Never put a secret or service-role key in a
`NEXT_PUBLIC_` variable or expose one to client code.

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

The initial schema migration creates the 13 attendance tables, row-level
security policies, audit/update-time triggers, and RPCs for issuing daily
centre codes and recording attendance events. Attendance dates use each
centre's timezone; weekly schedule `effective_to` dates are exclusive.
Attendance events and audit records are append-only; corrections are stored
as reviewed proposals. Daily access codes are returned once when issued and
only their SHA-256 hashes are stored.

New Supabase Auth users receive a profile with the `STAFF` role. The supported
application roles are `SUPER_ADMIN`, `HR_MANAGER`, `CENTRE_MANAGER`, and
`STAFF`; role membership is read from `profiles`/`roles` on the server and is
also enforced by RLS. Never authorize from browser-supplied role values.

After creating the first administrator Auth user, promote that profile once
from a trusted SQL session (never from browser code):

```sql
UPDATE public.profiles
SET role_id = (SELECT id FROM public.roles WHERE name = 'SUPER_ADMIN')
WHERE id = (
  SELECT id FROM auth.users WHERE email = '<initial-admin-email>'
);
```

### Authentication

Email/password login, persistent cookie sessions, protected dashboard routes,
logout, and password recovery use Supabase Auth. Configure the Supabase
Dashboard **Authentication > URL Configuration** with the local Site URL
`http://localhost:3000` and the redirect URL
`http://localhost:3000/auth/callback`. Add the equivalent callback URL for
each deployed environment. The callback exchanges the one-time PKCE code for
a cookie-backed session before redirecting to the password reset page.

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
