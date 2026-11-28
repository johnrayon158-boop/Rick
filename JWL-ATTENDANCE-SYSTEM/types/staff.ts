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
  day_of_week: number;
  start_time: string;
  end_time: string;
  ends_next_day: boolean;
  unpaid_break_minutes: number;
  effective_from: string;
  effective_to: string | null;
}

export interface StaffSelectOption {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
}

export interface StaffAttendanceEvent {
  event_type: "check_in" | "check_out" | "break_start" | "break_end";
  occurred_at: string;
}

export interface StaffAttendanceDay {
  id: string;
  work_date: string;
  status: "in_progress" | "complete" | "review_required" | "excused";
  events: StaffAttendanceEvent[];
}
