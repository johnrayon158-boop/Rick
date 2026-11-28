export const ATTENDANCE_EVENT_TYPES = [
  "check_in",
  "break_start",
  "break_end",
  "check_out",
] as const;

export type AttendanceEventType = (typeof ATTENDANCE_EVENT_TYPES)[number];

export const ATTENDANCE_EVENT_LABELS: Record<AttendanceEventType, string> = {
  check_in: "Start work",
  break_start: "Start break",
  break_end: "Return from break",
  check_out: "End work",
};
