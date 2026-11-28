"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  AttendanceDashboardData,
  AttendanceDashboardFilters,
  AttendanceDashboardStats,
} from "@/types/attendance-dashboard";
import { ATTENDANCE_EVENT_LABELS } from "@/types/attendance";

const fieldClassName =
  "mt-2 block min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-foreground outline-none focus:border-jwl-green focus:ring-4 focus:ring-jwl-sky/50";

const statusOptions = [
  ["all", "All statuses"],
  ["working", "Working"],
  ["on_break", "On break"],
  ["returned", "Returned"],
  ["checked_out", "Checked out"],
  ["not_arrived", "Not arrived"],
  ["late", "Late"],
  ["missing_checkout", "Missing checkout"],
  ["unscheduled", "Unscheduled"],
  ["excused", "Excused"],
  ["review_required", "Needs review"],
] as const;

const statCards: {
  key: keyof AttendanceDashboardStats;
  label: string;
  tone: string;
}[] = [
  { key: "total_staff", label: "Total staff", tone: "border-jwl-sky bg-jwl-sky/30" },
  { key: "present", label: "Present", tone: "border-jwl-green/25 bg-jwl-green/10" },
  { key: "currently_working", label: "Currently working", tone: "border-jwl-green/35 bg-jwl-green/15" },
  { key: "on_break", label: "On break", tone: "border-jwl-gold/60 bg-jwl-gold/20" },
  { key: "returned", label: "Returned", tone: "border-jwl-sky bg-jwl-sky/25" },
  { key: "checked_out", label: "Checked out", tone: "border-line bg-surface" },
  { key: "not_arrived", label: "Not arrived", tone: "border-jwl-gold/60 bg-jwl-gold/15" },
  { key: "late", label: "Late", tone: "border-orange-200 bg-orange-50" },
  { key: "missing_checkout", label: "Missing checkout", tone: "border-red-200 bg-red-50" },
];

const attendanceStateLabels = {
  working: "Working",
  on_break: "On break",
  returned: "Returned",
  checked_out: "Checked out",
  not_arrived: "Not arrived",
  unscheduled: "Not scheduled",
  excused: "Excused",
  review_required: "Needs review",
} as const;

function formatTime(value: string | null, timeZone: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours === 0) return `${remainder}m`;
  if (remainder === 0) return `${hours}h`;
  return `${hours}h ${remainder}m`;
}

function StatusTag({
  children,
  tone,
}: {
  children: string;
  tone: "default" | "warning" | "danger" | "success";
}) {
  const styles = {
    default: "bg-jwl-sky/40 text-jwl-dark-green ring-jwl-sky",
    warning: "bg-jwl-gold/25 text-jwl-dark-green ring-jwl-gold/60",
    danger: "bg-red-50 text-red-800 ring-red-200",
    success: "bg-jwl-green/10 text-jwl-dark-green ring-jwl-green/20",
  };

  return (
    <span
      className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${styles[tone]}`}
    >
      {children}
    </span>
  );
}

export function AttendanceDashboard({
  filters,
  data,
  updatedAt,
}: {
  filters: AttendanceDashboardFilters;
  data: AttendanceDashboardData;
  updatedAt: string;
}) {
  const router = useRouter();
  const [autoRefresh, setAutoRefresh] = useState(false);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => router.refresh(), 30_000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, router]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
            JWL attendance overview
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-jwl-dark-green">
            HR &amp; centre manager dashboard
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            Monitor daily attendance, work status, and checkout exceptions.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted">Updated {updatedAt}</span>
          <button
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-jwl-dark-green hover:bg-jwl-sky/30"
            onClick={() => router.refresh()}
            type="button"
          >
            Refresh now
          </button>
          <button
            aria-pressed={autoRefresh}
            className={`inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold ${
              autoRefresh
                ? "bg-jwl-green text-white"
                : "border border-jwl-green/30 bg-jwl-green/5 text-jwl-dark-green"
            }`}
            onClick={() => setAutoRefresh((enabled) => !enabled)}
            type="button"
          >
            Live refresh {autoRefresh ? "on" : "off"}
          </button>
        </div>
      </header>

      <form
        action="/dashboard"
        className="grid gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm shadow-jwl-dark-green/5 sm:grid-cols-2 sm:p-5 lg:grid-cols-5"
        method="get"
      >
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="attendance-date"
          >
            Date
          </label>
          <input
            className={fieldClassName}
            id="attendance-date"
            name="date"
            required
            type="date"
            defaultValue={filters.date}
          />
        </div>
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="attendance-staff"
          >
            Staff name or ID
          </label>
          <input
            className={fieldClassName}
            id="attendance-staff"
            maxLength={100}
            name="staff"
            placeholder="Search staff"
            type="search"
            defaultValue={filters.staff}
          />
        </div>
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="attendance-centre"
          >
            Centre
          </label>
          <select
            className={fieldClassName}
            defaultValue={filters.centre}
            id="attendance-centre"
            name="centre"
          >
            <option value="">All centres</option>
            {data.centres.map((centre) => (
              <option key={centre.id} value={centre.id}>
                {centre.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="attendance-department"
          >
            Department
          </label>
          <select
            className={fieldClassName}
            defaultValue={filters.department}
            id="attendance-department"
            name="department"
          >
            <option value="">All departments</option>
            {data.departments.map((department) => (
              <option key={department.id} value={department.id}>
                {department.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="attendance-status"
          >
            Status
          </label>
          <select
            className={fieldClassName}
            defaultValue={filters.status}
            id="attendance-status"
            name="status"
          >
            {statusOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 lg:col-span-5 lg:flex lg:items-center lg:justify-between">
          <p className="text-xs leading-5 text-muted">
            The date follows each centre&apos;s local calendar. Summary counts
            follow date, staff, centre, and department filters; status narrows
            the table only.
          </p>
          <button
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-jwl-green px-5 text-sm font-bold text-white hover:bg-jwl-dark-green lg:mt-0 lg:w-auto"
            type="submit"
          >
            Apply filters
          </button>
        </div>
      </form>

      <section aria-label="Attendance statistics">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {statCards.map((card) => (
            <article
              className={`rounded-2xl border p-4 shadow-sm shadow-jwl-dark-green/5 sm:p-5 ${card.tone}`}
              key={card.key}
            >
              <p className="text-xs font-bold uppercase leading-5 tracking-wide text-jwl-dark-green/75">
                {card.label}
              </p>
              <p className="mt-2 text-3xl font-bold tabular-nums text-jwl-dark-green">
                {data.stats[card.key]}
              </p>
            </article>
          ))}
        </div>
        <p className="mt-3 text-xs leading-5 text-muted">
          Currently working includes staff who have returned from a break.
          Returned is a subset of that count. Late and missing checkout may
          overlap other attendance states.
        </p>
      </section>

      <section
        aria-labelledby="attendance-table-title"
        className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm shadow-jwl-dark-green/5"
      >
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
          <div>
            <h2
              className="text-lg font-bold text-jwl-dark-green"
              id="attendance-table-title"
            >
              Daily attendance
            </h2>
            <p className="mt-1 text-sm text-muted">
              {data.rows.length} staff member{data.rows.length === 1 ? "" : "s"}
              {filters.status !== "all" ? " match this status filter" : ""}
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1050px] border-collapse text-left text-sm">
            <thead className="bg-jwl-sky/25 text-xs uppercase tracking-wide text-jwl-dark-green">
              <tr>
                <th className="px-4 py-3 font-bold">Staff</th>
                <th className="px-4 py-3 font-bold">Staff ID</th>
                <th className="px-4 py-3 font-bold">Centre</th>
                <th className="px-4 py-3 font-bold">Arrival</th>
                <th className="px-4 py-3 font-bold">Break</th>
                <th className="px-4 py-3 font-bold">Return</th>
                <th className="px-4 py-3 font-bold">Checkout</th>
                <th className="px-4 py-3 font-bold">Worked hours</th>
                <th className="px-4 py-3 font-bold">Location verification</th>
                <th className="px-4 py-3 font-bold">Status</th>
              </tr>
            </thead>
            <tbody>
              {data.rows.map((row) => (
                <tr
                  className="border-t border-line align-top text-foreground"
                  key={row.staff_id}
                >
                  <td className="px-4 py-3">
                    <p className="font-semibold text-jwl-dark-green">
                      {row.full_name}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {row.department_name}
                    </p>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-medium">
                    {row.employee_number}
                  </td>
                  <td className="px-4 py-3">{row.centre_name}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {formatTime(row.arrival_at, row.time_zone)}
                  </td>
                  <td className="px-4 py-3">
                    <p className="whitespace-nowrap">
                      {row.break_times.join(", ") || "—"}
                    </p>
                    {row.break_minutes > 0 && (
                      <p className="mt-0.5 text-xs text-muted">
                        {formatMinutes(row.break_minutes)}
                      </p>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {row.return_times.join(", ") || "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {formatTime(row.checkout_at, row.time_zone)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-semibold tabular-nums">
                    {row.arrival_at ? formatMinutes(row.worked_minutes) : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex max-w-56 flex-wrap gap-1.5">
                      {row.location_flags.length === 0 ? (
                        <span className="text-muted">—</span>
                      ) : (
                        row.location_flags.map((flag) => (
                          <StatusTag
                            key={`${flag.event_type}-${flag.occurred_at}`}
                            tone={
                              flag.location_status === "outside"
                                ? "danger"
                                : "warning"
                            }
                          >
                            {`${flag.location_status === "outside"
                              ? "Outside area"
                              : flag.location_status === "uncertain"
                                ? "Uncertain location"
                                : "Location unavailable"} · ${
                              ATTENDANCE_EVENT_LABELS[flag.event_type]
                            } ${formatTime(flag.occurred_at, row.time_zone)}`}
                          </StatusTag>
                        ))
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex max-w-48 flex-wrap gap-1.5">
                      <StatusTag
                        tone={
                          row.attendance_state === "checked_out" ||
                          row.attendance_state === "working" ||
                          row.attendance_state === "returned"
                            ? "success"
                            : row.attendance_state === "not_arrived" ||
                                row.attendance_state === "on_break" ||
                                row.attendance_state === "review_required"
                              ? "warning"
                              : "default"
                        }
                      >
                        {attendanceStateLabels[row.attendance_state]}
                      </StatusTag>
                      {row.is_late && (
                        <StatusTag tone="warning">Late</StatusTag>
                      )}
                      {row.missing_checkout && (
                        <StatusTag tone="danger">Missing checkout</StatusTag>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {data.rows.length === 0 && (
                <tr>
                  <td
                    className="px-4 py-10 text-center text-sm text-muted"
                    colSpan={10}
                  >
                    No staff attendance matched these filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
