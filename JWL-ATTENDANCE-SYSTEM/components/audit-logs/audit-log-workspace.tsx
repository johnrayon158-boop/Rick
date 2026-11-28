import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { AuditLogPageData } from "@/types/audit-log";

const actionOptions = [
  "admin_action",
  "attendance_action",
  "attendance_code_used",
  "attendance_correction_approved",
  "attendance_correction_rejected",
  "attendance_correction_submitted",
  "auth_login",
  "auth_login_failed",
  "auth_logout",
  "daily_code_generated",
  "daily_code_regenerated",
  "delete",
  "insert",
  "profile_modified",
  "report_exported",
  "role_changed",
  "schedule_changed",
  "settings_changed",
  "staff_created",
  "staff_deactivated",
  "staff_modified",
  "update",
] as const;

function actionLabel(value: string) {
  return value
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function formatTimestamp(value: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "medium",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(new Date(value));
}

function pageHref(
  page: number,
  filters: AuditLogPageData["filters"],
): string {
  const search = new URLSearchParams();
  if (filters.from) search.set("from", filters.from);
  if (filters.to) search.set("to", filters.to);
  if (filters.action) search.set("action", filters.action);
  if (filters.entityTable) search.set("entity", filters.entityTable);
  if (filters.actorProfileId) search.set("user", filters.actorProfileId);
  search.set("page", String(page));
  return `/audit-logs?${search.toString()}`;
}

function jsonLabel(value: unknown) {
  if (value === null || value === undefined) return "None";
  return JSON.stringify(value, null, 2);
}

export function AuditLogWorkspace({
  entries,
  filters,
  page,
  pageSize,
  totalCount,
  totalPages,
  filterError,
}: AuditLogPageData & { filterError?: string }) {
  const firstRecord =
    totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const lastRecord = Math.min(page * pageSize, totalCount);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="rounded-3xl bg-jwl-green p-6 text-white shadow-lg shadow-jwl-dark-green/15 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-jwl-gold">
          Administration
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Audit logs
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/85">
          Review sign-in activity, attendance actions, staff and schedule
          changes, approvals, exports, and other administrative events.
        </p>
      </header>

      {filterError && (
        <Alert tone="warning" title="Some filters were ignored">
          {filterError}
        </Alert>
      )}

      <Card>
        <form className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
            From (UTC)
            <input
              className="min-h-11 rounded-xl border border-line bg-white px-3 text-ink"
              defaultValue={filters.from}
              name="from"
              type="date"
            />
          </label>
          <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
            To (UTC)
            <input
              className="min-h-11 rounded-xl border border-line bg-white px-3 text-ink"
              defaultValue={filters.to}
              name="to"
              type="date"
            />
          </label>
          <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
            Action
            <select
              className="min-h-11 rounded-xl border border-line bg-white px-3 text-ink"
              defaultValue={filters.action}
              name="action"
            >
              <option value="">All actions</option>
              {actionOptions.map((action) => (
                <option key={action} value={action}>
                  {actionLabel(action)}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
            Target type
            <input
              className="min-h-11 rounded-xl border border-line bg-white px-3 text-ink"
              defaultValue={filters.entityTable}
              maxLength={60}
              name="entity"
              placeholder="e.g. staff"
            />
          </label>
          <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
            User profile ID
            <input
              className="min-h-11 rounded-xl border border-line bg-white px-3 text-ink"
              defaultValue={filters.actorProfileId}
              name="user"
              placeholder="UUID"
            />
          </label>
          <div className="flex items-end gap-3 sm:col-span-2 lg:col-span-5">
            <Button type="submit">Apply filters</Button>
            <Link
              className="inline-flex min-h-11 items-center rounded-xl px-4 text-sm font-semibold text-jwl-dark-green hover:bg-jwl-sky/30"
              href="/audit-logs"
            >
              Clear
            </Link>
          </div>
        </form>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p aria-live="polite" className="text-sm text-muted">
          Showing {firstRecord.toLocaleString()}–{lastRecord.toLocaleString()} of{" "}
          {totalCount.toLocaleString()} audit record
          {totalCount === 1 ? "" : "s"} · Page {page} of {totalPages}
        </p>
        <div className="flex gap-2">
          {page > 1 && (
            <Link
              className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-jwl-dark-green hover:bg-jwl-sky/30"
              href={pageHref(page - 1, filters)}
            >
              Previous
            </Link>
          )}
          {page < totalPages && (
            <Link
              className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-jwl-dark-green hover:bg-jwl-sky/30"
              href={pageHref(page + 1, filters)}
            >
              Next
            </Link>
          )}
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        {entries.length === 0 ? (
          <p className="p-6 text-sm text-muted">
            No audit records match the selected filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-[900px] w-full border-collapse text-left text-sm">
              <thead className="bg-jwl-sky/25 text-xs uppercase tracking-wide text-jwl-dark-green">
                <tr>
                  <th className="px-4 py-3 font-bold">Timestamp (UTC)</th>
                  <th className="px-4 py-3 font-bold">User</th>
                  <th className="px-4 py-3 font-bold">Action</th>
                  <th className="px-4 py-3 font-bold">Target</th>
                  <th className="px-4 py-3 font-bold">Request device</th>
                  <th className="px-4 py-3 font-bold">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((entry) => (
                  <tr className="align-top" key={entry.id}>
                    <td className="whitespace-nowrap px-4 py-4 tabular-nums text-muted">
                      {formatTimestamp(entry.created_at)}
                    </td>
                    <td className="px-4 py-4 font-medium text-jwl-dark-green">
                      {entry.actor_name ?? "Unauthenticated"}
                      {entry.actor_profile_id && (
                        <span className="mt-1 block max-w-48 truncate text-xs font-normal text-muted">
                          {entry.actor_profile_id}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4 font-semibold text-jwl-dark-green">
                      {actionLabel(entry.action)}
                    </td>
                    <td className="px-4 py-4">
                      <span className="font-semibold text-jwl-dark-green">
                        {entry.entity_table}
                      </span>
                      <span className="mt-1 block font-mono text-xs text-muted">
                        {entry.entity_id}
                      </span>
                    </td>
                    <td className="max-w-56 px-4 py-4 text-muted">
                      {entry.ip_address ?? "IP unavailable"}
                      {entry.user_agent && (
                        <span className="mt-1 block break-words text-xs">
                          {entry.user_agent}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <details>
                        <summary className="cursor-pointer font-semibold text-jwl-green">
                          View metadata
                        </summary>
                        <div className="mt-2 space-y-3">
                          <pre className="max-h-64 max-w-xl overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-ink">
                            {jsonLabel(entry.metadata)}
                          </pre>
                          {(entry.before_data !== null ||
                            entry.after_data !== null) && (
                            <pre className="max-h-64 max-w-xl overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-ink">
                              {jsonLabel({
                                before: entry.before_data,
                                after: entry.after_data,
                              })}
                            </pre>
                          )}
                        </div>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <p className="text-xs leading-5 text-muted">
        Audit records are immutable. Sensitive setting values are excluded from
        audit snapshots.
      </p>
    </div>
  );
}
