"use client";

import { useState } from "react";
import type {
  AttendanceReportData,
  AttendanceReportFilters,
  AttendanceReportType,
} from "@/types/attendance-report";
import { getReportTypeLabel } from "@/types/attendance-report";
import {
  attendanceReportStatusFilters,
  attendanceReportTypes,
} from "@/validators/reports";

const fieldClassName =
  "mt-2 block min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-foreground outline-none focus:border-jwl-green focus:ring-4 focus:ring-jwl-sky/50";

const reportTypeLabels: Record<AttendanceReportType, string> = {
  daily: "Daily report",
  weekly: "Weekly report",
  monthly: "Monthly report",
  individual_staff: "Individual staff report",
  centre: "Centre report",
  department: "Department report",
  late_arrival: "Late-arrival report",
  early_departure: "Early-departure report",
  break: "Break report",
  missing_checkout: "Missing-checkout report",
  working_hours: "Working-hours report",
};

const statusLabels: Record<(typeof attendanceReportStatusFilters)[number], string> =
  {
    all: "All statuses",
    absent: "Absent",
    excused: "Excused",
    needs_review: "Needs review",
    incomplete: "Incomplete",
    in_progress: "In progress",
    unscheduled: "Unscheduled",
    late: "Late",
    early_departure: "Early departure",
    overtime: "Overtime",
    on_time: "On time",
    missing_checkout: "Missing checkout",
  };

function getDefaultRange(
  reportType: AttendanceReportType,
  endDate: string,
  currentStartDate: string,
) {
  if (reportType === "daily") {
    return { startDate: endDate, endDate };
  }
  if (reportType === "weekly") {
    const date = new Date(`${endDate}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 6);
    return {
      startDate: date.toISOString().slice(0, 10),
      endDate,
    };
  }
  if (reportType === "monthly") {
    return { startDate: `${endDate.slice(0, 7)}-01`, endDate };
  }
  return { startDate: currentStartDate, endDate };
}

function formatTime(value: string | null, timeZone: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatMinutes(minutes: number | null) {
  if (minutes === null) return "—";
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (!hours) return `${remainder}m`;
  return remainder ? `${hours}h ${remainder}m` : `${hours}h`;
}

function createExportHref(
  filters: AttendanceReportFilters,
  format: "csv" | "xlsx" | "pdf",
) {
  const query = new URLSearchParams({
    format,
    type: filters.reportType,
    from: filters.dateFrom,
    to: filters.dateTo,
    status: filters.status,
  });
  if (filters.staffId) query.set("staff", filters.staffId);
  if (filters.centreId) query.set("centre", filters.centreId);
  if (filters.departmentId) query.set("department", filters.departmentId);
  return `/api/reports/export?${query.toString()}`;
}

export function AttendanceReports({
  filters,
  data,
  isStaff,
  reportError,
  updatedAt,
}: {
  filters: AttendanceReportFilters;
  data: AttendanceReportData;
  isStaff: boolean;
  reportError?: string;
  updatedAt: string;
}) {
  const [reportType, setReportType] = useState(filters.reportType);
  const [dateFrom, setDateFrom] = useState(filters.dateFrom);
  const [dateTo, setDateTo] = useState(filters.dateTo);
  const [staffId, setStaffId] = useState(filters.staffId);
  const [centreId, setCentreId] = useState(filters.centreId);
  const [departmentId, setDepartmentId] = useState(filters.departmentId);
  const [status, setStatus] = useState(filters.status);
  const isTruncated = data.row_count > data.rows.length;

  function updateReportType(nextReportType: AttendanceReportType) {
    setReportType(nextReportType);
    const range = getDefaultRange(nextReportType, dateTo, dateFrom);
    setDateFrom(range.startDate);
    setDateTo(range.endDate);
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
            JWL attendance analytics
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-jwl-dark-green">
            Attendance reports
          </h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted">
            Review daily, weekly, monthly, staff, centre, and exception reports.
            Attendance dates and times follow each centre&apos;s timezone.
          </p>
        </div>
        <p className="text-xs text-muted">Updated {updatedAt}</p>
      </header>

      <form
        action="/reports"
        className="grid gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm shadow-jwl-dark-green/5 sm:grid-cols-2 sm:p-5 lg:grid-cols-4"
        method="get"
      >
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="report-type"
          >
            Report
          </label>
          <select
            className={fieldClassName}
            id="report-type"
            name="type"
            onChange={(event) =>
              updateReportType(event.target.value as AttendanceReportType)
            }
            value={reportType}
          >
            {(isStaff
              ? (["individual_staff"] as const)
              : attendanceReportTypes
            ).map((type) => (
              <option key={type} value={type}>
                {reportTypeLabels[type]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="report-date-from"
          >
            Date from
          </label>
          <input
            className={fieldClassName}
            id="report-date-from"
            name="from"
            onChange={(event) => setDateFrom(event.target.value)}
            required
            type="date"
            value={dateFrom}
          />
        </div>
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="report-date-to"
          >
            Date to
          </label>
          <input
            className={fieldClassName}
            id="report-date-to"
            name="to"
            onChange={(event) => {
              const nextEndDate = event.target.value;
              setDateTo(nextEndDate);
              if (reportType === "daily") setDateFrom(nextEndDate);
            }}
            required
            type="date"
            value={dateTo}
          />
        </div>
        {!isStaff && (
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="report-staff"
            >
              Staff
            </label>
            <select
              className={fieldClassName}
              id="report-staff"
              name="staff"
              onChange={(event) => setStaffId(event.target.value)}
              value={staffId}
            >
              <option value="">All staff</option>
              {data.staff_options.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.name} ({staff.employee_number})
                </option>
              ))}
            </select>
          </div>
        )}
        {!isStaff && (
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="report-centre"
            >
              Centre
            </label>
            <select
              className={fieldClassName}
              id="report-centre"
              name="centre"
              onChange={(event) => setCentreId(event.target.value)}
              value={centreId}
            >
              <option value="">All centres</option>
              {data.centres.map((centre) => (
                <option key={centre.id} value={centre.id}>
                  {centre.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {!isStaff && (
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="report-department"
            >
              Department
            </label>
            <select
              className={fieldClassName}
              id="report-department"
              name="department"
              onChange={(event) => setDepartmentId(event.target.value)}
              value={departmentId}
            >
              <option value="">All departments</option>
              {data.departments.map((department) => (
                <option key={department.id} value={department.id}>
                  {department.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label
            className="text-sm font-semibold text-jwl-dark-green"
            htmlFor="report-status"
          >
            Status
          </label>
          <select
            className={fieldClassName}
            id="report-status"
            name="status"
            onChange={(event) =>
              setStatus(
                event.target.value as AttendanceReportFilters["status"],
              )
            }
            value={status}
          >
            {attendanceReportStatusFilters.map((filter) => (
              <option key={filter} value={filter}>
                {statusLabels[filter]}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 lg:col-span-4 lg:flex lg:items-center lg:justify-between">
          <p className="text-xs leading-5 text-muted">
            Daily reports cover one day; weekly reports up to seven days;
            monthly reports up to 31 days. Other reports support up to one year.
          </p>
          <button
            className="mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl bg-jwl-green px-5 text-sm font-bold text-white hover:bg-jwl-dark-green lg:mt-0 lg:w-auto"
            type="submit"
          >
            Generate report
          </button>
        </div>
      </form>

      {reportError && (
        <div
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-800"
          role="alert"
        >
          {reportError}
        </div>
      )}

      <section
        aria-labelledby="report-results-title"
        className="overflow-hidden rounded-2xl border border-line bg-white shadow-sm shadow-jwl-dark-green/5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-4 sm:px-5">
          <div>
            <h2
              className="text-lg font-bold text-jwl-dark-green"
              id="report-results-title"
            >
              {getReportTypeLabel(filters.reportType)}
            </h2>
            <p className="mt-1 text-sm text-muted">
              {filters.dateFrom} to {filters.dateTo} · {data.row_count} row
              {data.row_count === 1 ? "" : "s"}
            </p>
          </div>
          {!reportError && !isTruncated && (
            <nav
              aria-label={isStaff ? "Export your personal report" : "Export report"}
              className="flex flex-wrap gap-2"
            >
              {(
                [
                  ["csv", isStaff ? "Export my CSV" : "Export CSV"],
                  ["xlsx", isStaff ? "Export my Excel" : "Export Excel"],
                  ["pdf", isStaff ? "Export my PDF" : "Export PDF"],
                ] as const
              ).map(([format, label]) => (
                <a
                  className="inline-flex min-h-10 items-center justify-center rounded-xl border border-jwl-green/25 bg-jwl-green/5 px-3 text-sm font-semibold text-jwl-dark-green hover:bg-jwl-sky/35"
                  href={createExportHref(filters, format)}
                  key={format}
                >
                  {label}
                </a>
              ))}
            </nav>
          )}
        </div>

        {isTruncated && (
          <p className="border-b border-jwl-gold/60 bg-jwl-gold/15 px-4 py-3 text-sm text-jwl-dark-green sm:px-5">
            This report has more than 10,000 rows. Narrow the date range or
            filters; exports are disabled until all rows fit.
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[1450px] border-collapse text-left text-sm">
            <thead className="bg-jwl-sky/25 text-xs uppercase tracking-wide text-jwl-dark-green">
              <tr>
                <th className="px-3 py-3 font-bold">Date</th>
                <th className="px-3 py-3 font-bold">Staff</th>
                <th className="px-3 py-3 font-bold">Staff ID</th>
                <th className="px-3 py-3 font-bold">Centre</th>
                <th className="px-3 py-3 font-bold">Department</th>
                <th className="px-3 py-3 font-bold">Arrival</th>
                <th className="px-3 py-3 font-bold">Breaks</th>
                <th className="px-3 py-3 font-bold">Returns</th>
                <th className="px-3 py-3 font-bold">Checkout</th>
                <th className="px-3 py-3 font-bold">Worked</th>
                <th className="px-3 py-3 font-bold">Expected</th>
                <th className="px-3 py-3 font-bold">Late</th>
                <th className="px-3 py-3 font-bold">Early</th>
                <th className="px-3 py-3 font-bold">Overtime</th>
                <th className="px-3 py-3 font-bold">Status</th>
              </tr>
            </thead>
            <tbody>
              {!reportError &&
                data.rows.map((row) => (
                  <tr
                    className="border-t border-line align-top text-foreground"
                    key={`${row.staff_id}-${row.work_date}`}
                  >
                    <td className="whitespace-nowrap px-3 py-3">
                      {row.work_date}
                    </td>
                    <td className="px-3 py-3 font-semibold text-jwl-dark-green">
                      {row.full_name}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {row.employee_number}
                    </td>
                    <td className="px-3 py-3">{row.centre_name}</td>
                    <td className="px-3 py-3">{row.department_name}</td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {formatTime(row.arrival_at, row.time_zone)}
                    </td>
                    <td className="px-3 py-3">
                      <p className="whitespace-nowrap">
                        {row.break_times.join(", ") || "—"}
                      </p>
                      <p className="mt-0.5 whitespace-nowrap text-xs text-muted">
                        {formatMinutes(row.break_minutes)}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {row.return_times.join(", ") || "—"}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3">
                      {formatTime(row.checkout_at, row.time_zone)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-semibold tabular-nums">
                      {formatMinutes(row.worked_minutes)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                      {formatMinutes(row.expected_minutes)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                      {formatMinutes(row.late_minutes)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                      {formatMinutes(row.early_departure_minutes)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                      {formatMinutes(row.overtime_minutes)}
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex max-w-48 flex-wrap gap-1">
                        <span className="inline-flex whitespace-nowrap rounded-full bg-jwl-sky/35 px-2.5 py-1 text-xs font-bold text-jwl-dark-green">
                          {row.attendance_status}
                        </span>
                        {row.missing_checkout && (
                          <span className="inline-flex whitespace-nowrap rounded-full bg-red-50 px-2.5 py-1 text-xs font-bold text-red-800 ring-1 ring-red-200">
                            Missing checkout
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              {!reportError && data.rows.length === 0 && (
                <tr>
                  <td
                    className="px-4 py-10 text-center text-sm text-muted"
                    colSpan={15}
                  >
                    No attendance records matched these filters.
                  </td>
                </tr>
              )}
              {reportError && (
                <tr>
                  <td
                    className="px-4 py-10 text-center text-sm text-muted"
                    colSpan={15}
                  >
                    Correct the filters to generate the report.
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
