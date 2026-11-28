import type { AttendanceEventType } from "@/types/attendance";

export interface AttendanceCorrectionDayOption {
  id: string;
  work_date: string;
}

export interface AttendanceCorrectionEventOption {
  id: string;
  attendance_day_id: string;
  event_type: AttendanceEventType;
  occurred_at: string;
}

export interface AttendanceCorrectionRequest {
  id: string;
  attendance_day_id: string;
  work_date: string;
  attendance_event_id: string | null;
  original_event_type: AttendanceEventType | null;
  original_occurred_at: string | null;
  requested_by_staff_id: string;
  requester_name: string;
  employee_number: string;
  action: "insert" | "update" | "void";
  proposed_event_type: AttendanceEventType | null;
  proposed_occurred_at: string | null;
  reason: string;
  supporting_explanation: string;
  status: "pending" | "approved" | "rejected";
  reviewed_by_profile_id: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  reviewer_comment: string | null;
  created_at: string;
}

export interface AttendanceCorrectionWorkspace {
  canSubmit: boolean;
  canReview: boolean;
  timeZone: string;
  days: AttendanceCorrectionDayOption[];
  events: AttendanceCorrectionEventOption[];
  requests: AttendanceCorrectionRequest[];
}
