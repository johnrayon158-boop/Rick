export const ATTENDANCE_DASHBOARD_STATES = [
  "working",
  "on_break",
  "returned",
  "checked_out",
  "not_arrived",
  "unscheduled",
  "excused",
  "review_required",
] as const;

export type AttendanceDashboardState =
  (typeof ATTENDANCE_DASHBOARD_STATES)[number];

export const ATTENDANCE_DASHBOARD_FILTER_STATUSES = [
  "all",
  ...ATTENDANCE_DASHBOARD_STATES,
  "late",
  "missing_checkout",
] as const;

export type AttendanceDashboardFilterStatus =
  (typeof ATTENDANCE_DASHBOARD_FILTER_STATUSES)[number];

export interface AttendanceDashboardFilters {
  date: string;
  staff: string;
  centre: string;
  department: string;
  status: AttendanceDashboardFilterStatus;
}

export interface AttendanceDashboardStats {
  total_staff: number;
  present: number;
  currently_working: number;
  on_break: number;
  returned: number;
  checked_out: number;
  not_arrived: number;
  late: number;
  missing_checkout: number;
}

export interface AttendanceDashboardRow {
  staff_id: string;
  full_name: string;
  employee_number: string;
  department_id: string;
  department_name: string;
  centre_id: string;
  centre_name: string;
  time_zone: string;
  arrival_at: string | null;
  break_times: string[];
  return_times: string[];
  checkout_at: string | null;
  worked_minutes: number;
  break_minutes: number;
  attendance_state: AttendanceDashboardState;
  is_late: boolean;
  missing_checkout: boolean;
  location_flags: AttendanceLocationFlag[];
}

export interface AttendanceLocationFlag {
  staff_id: string;
  location_status: "outside" | "uncertain" | "unavailable";
  event_type: "check_in" | "break_start" | "break_end" | "check_out";
  occurred_at: string;
}

export interface AttendanceDashboardOption {
  id: string;
  name: string;
}

export interface AttendanceDashboardData {
  stats: AttendanceDashboardStats;
  rows: AttendanceDashboardRow[];
  centres: AttendanceDashboardOption[];
  departments: AttendanceDashboardOption[];
}
