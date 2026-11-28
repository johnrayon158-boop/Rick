import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { StaffAttendanceResult } from "@/services/staff-management";

function formatDuration(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatWorkDate(workDate: string) {
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(`${workDate}T00:00:00Z`));
}

function formatTime(value: string | null, timeZone: string) {
  if (!value) return "—";

  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

function statusStyle(status: string) {
  if (status === "On time" || status === "Overtime") {
    return "bg-jwl-green/10 text-jwl-dark-green";
  }
  if (status === "Absent" || status === "Needs review") {
    return "bg-red-50 text-red-800";
  }
  if (status === "Excused") return "bg-slate-100 text-slate-700";
  if (status === "Late" || status === "Early departure") {
    return "bg-jwl-gold/25 text-jwl-dark-green";
  }
  return "bg-jwl-sky/50 text-jwl-dark-green";
}

function Metric({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl bg-background p-3">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="mt-1 font-bold tabular-nums text-jwl-dark-green">
        {value}
      </dd>
    </div>
  );
}

export function StaffAttendancePanel({
  attendance,
}: {
  attendance: StaffAttendanceResult;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Attendance · last 30 days</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-jwl-sky/30 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">
              Completed days
            </p>
            <p className="mt-2 text-2xl font-bold text-jwl-dark-green">
              {attendance.completedDays}
            </p>
          </div>
          <div className="rounded-xl bg-jwl-gold/20 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">
              Exceptions
            </p>
            <p className="mt-2 text-2xl font-bold text-jwl-dark-green">
              {attendance.exceptionDays}
            </p>
          </div>
          <div className="rounded-xl bg-jwl-green/10 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">
              Recorded working time
            </p>
            <p className="mt-2 text-2xl font-bold text-jwl-dark-green">
              {formatDuration(attendance.workedMinutes)}
            </p>
          </div>
          <div className="rounded-xl bg-jwl-green/10 p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-muted">
              Expected working time
            </p>
            <p className="mt-2 text-2xl font-bold text-jwl-dark-green">
              {formatDuration(attendance.expectedMinutes)}
            </p>
          </div>
        </div>

        {attendance.days.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-5 py-8 text-center text-sm text-muted">
            No scheduled workdays or attendance records were found in the last
            30 days.
          </p>
        ) : (
          <div className="space-y-4">
            {attendance.days.map((day) => (
              <article
                className="rounded-2xl border border-line p-4"
                key={day.id}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-bold text-jwl-dark-green">
                    {formatWorkDate(day.work_date)}
                  </h3>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${statusStyle(day.attendance_status)}`}
                  >
                    {day.attendance_status}
                  </span>
                </div>

                <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Metric
                    label="Arrival"
                    value={formatTime(day.arrival_at, day.time_zone)}
                  />
                  <Metric
                    label="Minutes late"
                    value={
                      day.late_minutes === null ? "—" : `${day.late_minutes} min`
                    }
                  />
                  <Metric
                    label="Break duration"
                    value={formatDuration(day.break_minutes)}
                  />
                  <Metric
                    label="Worked"
                    value={formatDuration(day.worked_minutes)}
                  />
                  <Metric
                    label="Expected"
                    value={
                      day.expected_minutes === null
                        ? "—"
                        : formatDuration(day.expected_minutes)
                    }
                  />
                  <Metric
                    label="Early departure"
                    value={
                      day.early_departure_minutes === null
                        ? "—"
                        : `${day.early_departure_minutes} min`
                    }
                  />
                  <Metric
                    label="Overtime"
                    value={
                      day.overtime_minutes === null
                        ? "—"
                        : `${day.overtime_minutes} min`
                    }
                  />
                  <Metric
                    label="Departure"
                    value={formatTime(day.departure_at, day.time_zone)}
                  />
                </dl>

                {day.events.length > 0 && (
                  <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-line pt-3">
                    {day.events.map((event, index) => (
                      <li
                        className="text-xs text-muted"
                        key={`${day.id}-${event.occurred_at}-${index}`}
                      >
                        <span className="font-semibold capitalize text-jwl-dark-green">
                          {event.event_type.replaceAll("_", " ")}
                        </span>
                        <span className="ml-2">
                          {formatTime(event.occurred_at, day.time_zone)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
        <p className="mt-3 text-xs leading-5 text-muted">
          Times are interpreted in the employee&apos;s centre timezone.
          Expected working time subtracts the scheduled unpaid break. Actual
          break and worked time come from immutable attendance events.
        </p>
      </CardContent>
    </Card>
  );
}
