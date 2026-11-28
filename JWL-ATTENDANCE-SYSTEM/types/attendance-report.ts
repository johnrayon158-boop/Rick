import type { AttendanceReportType } from "@/validators/reports";

export type {
  AttendanceReportFilters,
  AttendanceReportType,
} from "@/validators/reports";

export interface AttendanceReportRow {
  staff_id: string;
  full_name: string;
  employee_number: string;
  work_date: string;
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
  expected_minutes: number;
  late_minutes: number | null;
  early_departure_minutes: number | null;
  overtime_minutes: number | null;
  attendance_status:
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
  missing_checkout: boolean;
}

export interface AttendanceReportStaffOption {
  id: string;
  name: string;
  employee_number: string;
}

export interface AttendanceReportOption {
  id: string;
  name: string;
}

export interface AttendanceReportData {
  row_count: number;
  rows: AttendanceReportRow[];
  staff_options: AttendanceReportStaffOption[];
  centres: AttendanceReportOption[];
  departments: AttendanceReportOption[];
}

export function getReportTypeLabel(reportType: AttendanceReportType) {
  const labels: Record<AttendanceReportType, string> = {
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
  return labels[reportType];
}
