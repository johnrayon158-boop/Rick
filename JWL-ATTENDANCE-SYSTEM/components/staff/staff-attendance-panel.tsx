import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableCell,
  TableHead,
} from "@/components/ui/table";
import type { StaffAttendanceResult } from "@/services/staff-management";

function formatDuration(minutes: number) {
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function formatEventLabel(eventType: string) {
  return eventType.replaceAll("_", " ");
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
        </div>

        {attendance.days.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-5 py-8 text-center text-sm text-muted">
            No attendance has been recorded in the last 30 days.
          </p>
        ) : (
          <Table aria-label="Staff attendance in the last 30 days">
            <thead>
              <tr>
                <TableHead>Work date</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Events</TableHead>
                <TableHead>Recorded hours</TableHead>
              </tr>
            </thead>
            <tbody>
              {attendance.days.map((day) => {
                const minutes = day.events.reduce((sum, event, index) => {
                  if (
                    event.event_type !== "break_start" &&
                    event.event_type !== "check_out"
                  ) {
                    return sum;
                  }
                  const previous = day.events[index - 1];
                  if (
                    !previous ||
                    (previous.event_type !== "check_in" &&
                      previous.event_type !== "break_end")
                  ) {
                    return sum;
                  }
                  const duration =
                    new Date(event.occurred_at).getTime() -
                    new Date(previous.occurred_at).getTime();
                  return sum + Math.max(0, Math.floor(duration / 60_000));
                }, 0);

                return (
                  <tr key={day.id}>
                    <TableCell>
                      {new Date(`${day.work_date}T12:00:00`).toLocaleDateString(
                        undefined,
                        {
                          year: "numeric",
                          month: "short",
                          day: "numeric",
                        },
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={day.status} />
                    </TableCell>
                    <TableCell>
                      {day.events.length ? (
                        <ul className="space-y-1">
                          {day.events.map((event, index) => (
                            <li
                              className="text-xs text-muted"
                              key={`${day.id}-${event.occurred_at}-${index}`}
                            >
                              <span className="font-semibold capitalize text-jwl-dark-green">
                                {formatEventLabel(event.event_type)}
                              </span>
                              <span className="ml-2">
                                {new Date(event.occurred_at).toLocaleTimeString(
                                  undefined,
                                  { hour: "2-digit", minute: "2-digit" },
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-xs text-muted">No events</span>
                      )}
                    </TableCell>
                    <TableCell>{formatDuration(minutes)}</TableCell>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
        <p className="mt-3 text-xs leading-5 text-muted">
          Hours are calculated from attendance events and exclude recorded
          breaks. Incomplete shifts may not include current ongoing time.
        </p>
      </CardContent>
    </Card>
  );
}
