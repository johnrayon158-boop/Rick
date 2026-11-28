import type { StaffEmploymentStatus } from "@/validators/staff";

export interface StaffActionState {
  error?: string;
  success?: string;
  fieldErrors?: Record<string, string>;
}

export interface StaffDirectoryItem {
  id: string;
  profile_id: string;
  employee_number: string;
  job_title: string;
  employment_status: StaffEmploymentStatus | "terminated";
  hired_on: string;
  profile: {
    full_name: string;
    phone: string | null;
  };
  department: {
    id: string;
    code: string;
    name: string;
  };
  centre: {
    id: string;
    code: string;
    name: string;
  };
}

export interface StaffScheduleRecord {
  id: string;
  department_id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  ends_next_day: boolean;
  unpaid_break_minutes: number;
  grace_period_minutes: number;
  effective_from: string;
  effective_to: string | null;
}

export interface StaffSelectOption {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
}

export interface StaffCentreOption extends StaffSelectOption {
  timezone: string;
}

export interface StaffAttendanceEvent {
  event_type: "check_in" | "check_out" | "break_start" | "break_end";
  occurred_at: string;
}

export type StaffAttendanceStatus =
  | "Absent"
  | "Excused"
  | "Needs review"
  | "Incomplete"
  | "In progress"
  | "Unscheduled"
  | "Late"
  | "Early departure"
  | "Overtime"
  | "On time";

export interface StaffAttendanceDay {
  id: string;
  work_date: string;
  time_zone: string;
  day_status: "in_progress" | "complete" | "review_required" | "excused" | null;
  attendance_status: StaffAttendanceStatus;
  arrival_at: string | null;
  departure_at: string | null;
  late_minutes: number | null;
  break_minutes: number;
  worked_minutes: number;
  expected_minutes: number | null;
  early_departure_minutes: number | null;
  overtime_minutes: number | null;
  events: StaffAttendanceEvent[];
}
