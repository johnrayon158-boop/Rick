# Security Review

**Review date:** 2026-11-28  
**Scope:** Application source, Supabase migrations/RLS/RPCs, authentication and
sessions, route handlers/server actions, validation, rate limits, secrets,
audit logging, and attendance integrity.

## Summary

The review flagged a potential medium-severity integrity gap in direct
correction inserts. Follow-up testing found that existing composite foreign
keys already reject references to another employee's attendance day or event;
the suspected bypass was not reproducible. A follow-up migration now also
checks those ownership relationships in the INSERT RLS policy as
defense-in-depth.

| # | Severity | File | Lines | Finding | Confidence | Status |
|---|----------|------|-------|---------|------------|--------|
| 1 | 🟡 MEDIUM | `supabase/migrations/20261128120000_role_based_access_control.sql` | 401 | Potential direct correction-reference gap; existing composite foreign keys already blocked cross-employee references. Explicit ownership checks are now also enforced by RLS. | 9/10 | Closed; no bypass reproduced |

## Role and direct-access checks

| Actor | Result |
|---|---|
| Anonymous | Table and RPC access denied by grants and RLS. |
| STAFF | Own-data workflows are scoped; direct official attendance-event updates/deletes and role changes are denied. Cross-employee correction references are rejected by composite foreign keys and the correction INSERT RLS policy. |
| CENTRE_MANAGER | Attendance and staff data are scoped to managed centres. |
| HR_MANAGER | Authorized HR-wide staff, attendance, correction, report, code, schedule, and audit access. |
| SUPER_ADMIN | Administrative access across application data and settings. |

RLS was exercised against the local PGlite migration fixture. A hosted
Supabase project was not available, so deployed policies and live HTTP/session
behavior were not independently tested.

## Areas reviewed

- Authentication identity and server-side session handling.
- Role checks and authorization in Supabase policies and privileged RPCs.
- Route handlers, Server Actions, server-side input validation, and Zod use.
- SQL query construction and database-side attendance validation.
- XSS/CSRF protections applicable to the app's rendering and request model.
- Rate limiting and daily access-code handling.
- Secret handling, audit-log access, and immutable attendance events.

No additional confirmed application vulnerability was reported in these areas.
This is not a live penetration test. The deployed response headers could not be
checked. The application now configures CSP directives that prevent framing
and object embedding, HSTS in production, frame/content-type/referrer headers,
and a restrictive Permissions-Policy; confirm these headers on the deployed
host. The ExcelJS UUID dependency is overridden to a patched UUID release;
`npm audit` reports no known vulnerabilities.

## Dynamic test results

- `npm run test:rls`: **18 tests passed**. The suite exercised RLS and workflows
  for anonymous, STAFF, CENTRE_MANAGER, HR_MANAGER, and SUPER_ADMIN roles,
  including direct Supabase-style table/RPC calls. Regression attempts to
  reference another employee's attendance day or event were rejected.
- `npm run typecheck`: passed.
- `npm run lint`: passed.
- `npm run build`: passed.
- `npm run test:unit`: **23 tests passed**.
- `npm audit`: **0 vulnerabilities** after pinning ExcelJS's UUID dependency
  to a patched compatible release; XLSX and CSV exports are regression-tested.

## Remediation

The new
`supabase/migrations/20261128213000_scope_attendance_correction_requests.sql`
makes correction-request RLS explicitly verify that the attendance day belongs
to the requester and any referenced event belongs to that day and requester.
The migration is applied twice in the PGlite fixture to verify reapplication,
and direct cross-employee reference attempts are regression-tested.
