import "server-only";

import { z } from "zod";
import { requireUserContext } from "@/lib/supabase/auth";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import {
  ATTENDANCE_DASHBOARD_STATES,
  type AttendanceDashboardData,
  type AttendanceDashboardFilters,
  type AttendanceLocationFlag,
} from "@/types/attendance-dashboard";

const optionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
});

const locationFlagSchema = z.object({
  staff_id: z.uuid(),
  location_status: z.enum(["outside", "uncertain", "unavailable"]),
  event_type: z.enum(["check_in", "break_start", "break_end", "check_out"]),
  occurred_at: z.iso.datetime({ offset: true }),
});

const dashboardSchema = z.object({
  stats: z.object({
    total_staff: z.number().int().nonnegative(),
    present: z.number().int().nonnegative(),
    currently_working: z.number().int().nonnegative(),
    on_break: z.number().int().nonnegative(),
    returned: z.number().int().nonnegative(),
    checked_out: z.number().int().nonnegative(),
    not_arrived: z.number().int().nonnegative(),
    late: z.number().int().nonnegative(),
    missing_checkout: z.number().int().nonnegative(),
  }),
  rows: z.array(
    z.object({
      staff_id: z.uuid(),
      full_name: z.string(),
      employee_number: z.string(),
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
      attendance_state: z.enum(ATTENDANCE_DASHBOARD_STATES),
      is_late: z.boolean(),
      missing_checkout: z.boolean(),
    }),
  ),
  centres: z.array(optionSchema),
  departments: z.array(optionSchema),
});

export async function getAttendanceDashboard(
  filters: AttendanceDashboardFilters,
): Promise<AttendanceDashboardData> {
  const user = await requireUserContext();
  await requirePermission(
    user.role === "CENTRE_MANAGER"
      ? APP_PERMISSIONS.VIEW_CENTRE_ATTENDANCE
      : APP_PERMISSIONS.VIEW_ALL_ATTENDANCE,
  );
  const supabase = await createClient();
  const [dashboardResult, locationFlagsResult] = await Promise.all([
    supabase.rpc("admin_get_attendance_dashboard", {
      p_work_date: filters.date,
      p_staff_search: filters.staff || null,
      p_centre_id: filters.centre || null,
      p_department_id: filters.department || null,
      p_status: filters.status,
    }),
    supabase.rpc("admin_get_attendance_location_flags", {
      p_work_date: filters.date,
      p_centre_id: filters.centre || null,
    }),
  ]);

  if (dashboardResult.error) throw dashboardResult.error;
  if (locationFlagsResult.error) throw locationFlagsResult.error;

  const dashboard = dashboardSchema.safeParse(dashboardResult.data);
  if (!dashboard.success) {
    throw new Error("Supabase returned invalid attendance dashboard data.");
  }

  const locationFlags = z
    .array(locationFlagSchema)
    .safeParse(locationFlagsResult.data);
  if (!locationFlags.success) {
    throw new Error("Supabase returned invalid attendance location flags.");
  }

  if (
    user.role === "CENTRE_MANAGER" &&
    filters.centre &&
    !dashboard.data.centres.some((centre) => centre.id === filters.centre)
  ) {
    throw new Error("Attendance dashboard returned an unauthorized centre.");
  }

  const flagsByStaff = new Map<string, AttendanceLocationFlag[]>();
  for (const flag of locationFlags.data) {
    const flags = flagsByStaff.get(flag.staff_id) ?? [];
    flags.push(flag);
    flagsByStaff.set(flag.staff_id, flags);
  }

  return {
    ...dashboard.data,
    rows: dashboard.data.rows.map((row) => ({
      ...row,
      location_flags: flagsByStaff.get(row.staff_id) ?? [],
    })),
  };
}
