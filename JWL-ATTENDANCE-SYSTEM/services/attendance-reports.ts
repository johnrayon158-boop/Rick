import "server-only";

import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { requireUserContext } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import type { AttendanceReportData } from "@/types/attendance-report";
import {
  attendanceReportFiltersSchema,
  attendanceReportStatusFilters,
  attendanceReportTypes,
  type AttendanceReportFilters,
} from "@/validators/reports";

const reportSchema = z.object({
  row_count: z.number().int().nonnegative(),
  rows: z.array(
    z.object({
      staff_id: z.uuid(),
      full_name: z.string(),
      employee_number: z.string(),
      work_date: z.iso.date(),
      department_id: z.uuid(),
      department_name: z.string(),
      centre_id: z.uuid(),
      centre_name: z.string(),
      time_zone: z.string(),
      arrival_at: z.iso.datetime({ offset: true }).nullable(),
      break_times: z.array(z.string()),
      return_times: z.array(z.string()),
      checkout_at: z.iso.datetime({ offset: true }).nullable(),
      worked_minutes: z.number().int().nonnegative(),
      break_minutes: z.number().int().nonnegative(),
      expected_minutes: z.number().int().nonnegative(),
      late_minutes: z.number().int().nonnegative().nullable(),
      early_departure_minutes: z.number().int().nonnegative().nullable(),
      overtime_minutes: z.number().int().nonnegative().nullable(),
      attendance_status: z.enum([
        "Absent",
        "Excused",
        "Needs review",
        "Incomplete",
        "In progress",
        "Unscheduled",
        "Late",
        "Early departure",
        "Overtime",
        "On time",
      ]),
      missing_checkout: z.boolean(),
    }),
  ),
  staff_options: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      employee_number: z.string(),
    }),
  ),
  centres: z.array(z.object({ id: z.uuid(), name: z.string() })),
  departments: z.array(z.object({ id: z.uuid(), name: z.string() })),
});

export const reportTypeSchema = z.enum(attendanceReportTypes);
export const reportStatusSchema = z.enum(attendanceReportStatusFilters);

export async function getAttendanceReport(
  filters: AttendanceReportFilters,
): Promise<AttendanceReportData> {
  const parsedFilters = attendanceReportFiltersSchema.safeParse(filters);
  if (!parsedFilters.success) {
    throw new Error(
      parsedFilters.error.issues[0]?.message ?? "Invalid report filters.",
    );
  }

  const user = await requireUserContext();
  let staffId = parsedFilters.data.staffId || null;

  if (user.role === "STAFF") {
    await requirePermission(APP_PERMISSIONS.GENERATE_OWN_REPORTS);
    if (!user.staff) {
      throw new Error("A staff profile is required to generate your report.");
    }
    if (
      parsedFilters.data.reportType !== "individual_staff" ||
      (staffId !== null && staffId !== user.staff.id)
    ) {
      throw new Error("Staff can only generate their own individual report.");
    }
    staffId = user.staff.id;
  } else if (user.role === "CENTRE_MANAGER") {
    await requirePermission(APP_PERMISSIONS.VIEW_CENTRE_ATTENDANCE);
  } else {
    await requirePermission(APP_PERMISSIONS.GENERATE_REPORTS);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_get_attendance_report", {
    p_report_type: parsedFilters.data.reportType,
    p_date_from: parsedFilters.data.dateFrom,
    p_date_to: parsedFilters.data.dateTo,
    p_staff_id: staffId,
    p_centre_id: parsedFilters.data.centreId || null,
    p_department_id: parsedFilters.data.departmentId || null,
    p_status: parsedFilters.data.status,
  });

  if (error) throw error;

  const report = reportSchema.safeParse(data);
  if (!report.success) {
    throw new Error("Supabase returned invalid attendance report data.");
  }

  return report.data;
}
