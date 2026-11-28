import "server-only";

import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getDateInTimeZone } from "@/lib/time-zone";
import type {
  StaffAttendanceDay,
  StaffCentreOption,
  StaffDirectoryItem,
  StaffScheduleRecord,
  StaffSelectOption,
} from "@/types/staff";

const staffDirectorySchema = z.object({
  id: z.uuid(),
  profile_id: z.uuid(),
  employee_number: z.string(),
  job_title: z.string(),
  employment_status: z.enum([
    "active",
    "on_leave",
    "inactive",
    "terminated",
  ]),
  hired_on: z.iso.date(),
  profile: z.object({
    full_name: z.string(),
    phone: z.string().nullable(),
  }),
  department: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
  }),
  centre: z.object({
    id: z.uuid(),
    code: z.string(),
    name: z.string(),
  }),
});

const scheduleSchema = z.object({
  id: z.uuid(),
  department_id: z.uuid(),
  day_of_week: z.number().int().min(0).max(6),
  start_time: z.string(),
  end_time: z.string(),
  ends_next_day: z.boolean(),
  unpaid_break_minutes: z.number().int().min(0).max(720),
  grace_period_minutes: z.number().int().min(0).max(180),
  effective_from: z.iso.date(),
  effective_to: z.iso.date().nullable(),
});

const selectOptionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  is_active: z.boolean(),
});

const centreSelectOptionSchema = selectOptionSchema.extend({
  timezone: z.string(),
});

const attendanceSummarySchema = z.object({
  work_date: z.iso.date(),
  time_zone: z.string(),
  attendance_day_id: z.uuid().nullable(),
  day_status: z
    .enum(["in_progress", "complete", "review_required", "excused"])
    .nullable(),
  arrival_at: z.iso.datetime().nullable(),
  departure_at: z.iso.datetime().nullable(),
  late_minutes: z.number().int().nullable(),
  break_minutes: z.number().int().nonnegative(),
  worked_minutes: z.number().int().nonnegative(),
  expected_minutes: z.number().int().nonnegative().nullable(),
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
  events: z.array(
    z.object({
      event_type: z.enum(["check_in", "check_out", "break_start", "break_end"]),
      occurred_at: z.iso.datetime(),
    }),
  ),
});

export interface StaffDirectoryFilters {
  search: string;
  status: string;
  departmentId: string;
  centreId: string;
  page: number;
}

export interface StaffDirectoryResult {
  staff: StaffDirectoryItem[];
  count: number;
  page: number;
  pageSize: number;
}

export interface StaffEditorRecord extends StaffDirectoryItem {
  email: string;
  schedules: StaffScheduleRecord[];
  centreTimeZone: string;
  scheduleEffectiveFrom: string;
}

export interface StaffAttendanceResult {
  days: StaffAttendanceDay[];
  completedDays: number;
  exceptionDays: number;
  workedMinutes: number;
  expectedMinutes: number;
}

export function getScheduleEffectiveFrom(
  daysAhead = 0,
  timeZone = "UTC",
): string {
  return getDateInTimeZone(timeZone, daysAhead);
}

function parseRecords<TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
  resource: string,
): z.infer<TSchema>[] {
  const result = z.array(schema).safeParse(value);

  if (!result.success) {
    throw new Error(`Supabase returned invalid ${resource} data.`);
  }

  return result.data;
}

export async function getStaffDirectory(
  filters: StaffDirectoryFilters,
): Promise<StaffDirectoryResult> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);
  const supabase = await createClient();
  const pageSize = 25;
  const { data, error } = await supabase.rpc("admin_search_staff", {
    p_search: filters.search || null,
    p_status: filters.status || null,
    p_department_id: filters.departmentId || null,
    p_centre_id: filters.centreId || null,
    p_page: filters.page,
    p_page_size: pageSize,
  });

  if (error) throw error;

  const results = z
    .array(
      z.object({
        staff_data: staffDirectorySchema,
        total_count: z.coerce.number().int().nonnegative(),
      }),
    )
    .safeParse(data);

  if (!results.success) {
    throw new Error("Supabase returned invalid staff directory data.");
  }

  return {
    staff: results.data.map((row) => row.staff_data),
    count: results.data[0]?.total_count ?? 0,
    page: filters.page,
    pageSize,
  };
}

export async function getStaffSelectOptions(): Promise<{
  departments: StaffSelectOption[];
  centres: StaffCentreOption[];
}> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);
  const supabase = await createClient();
  const [departments, centres] = await Promise.all([
    supabase
      .from("departments")
      .select("id, code, name, is_active")
      .order("name"),
    supabase
      .from("centres")
      .select("id, code, name, is_active, timezone")
      .order("name"),
  ]);

  if (departments.error) throw departments.error;
  if (centres.error) throw centres.error;

  return {
    departments: parseRecords(
      selectOptionSchema,
      departments.data,
      "departments",
    ),
    centres: parseRecords(
      centreSelectOptionSchema,
      centres.data,
      "centres",
    ),
  };
}

export async function getStaffForEditor(
  staffId: string,
): Promise<StaffEditorRecord | null> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("staff")
    .select(
      "id, profile_id, employee_number, job_title, employment_status, hired_on, profile:profiles!staff_profile_id_fkey(full_name, phone), department:departments!staff_department_id_fkey(id, code, name), centre:centres!staff_centre_id_fkey(id, code, name, timezone)",
    )
    .eq("id", staffId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const staff = staffDirectorySchema.safeParse(data);
  if (!staff.success) {
    throw new Error("Supabase returned invalid staff record data.");
  }
  const centreTimeZone = z
    .object({ timezone: z.string() })
    .safeParse(data.centre);
  if (!centreTimeZone.success) {
    throw new Error("Supabase returned invalid staff centre timezone data.");
  }

  const { data: scheduleData, error: scheduleError } = await supabase
    .from("work_schedules")
    .select(
      "id, department_id, day_of_week, start_time, end_time, ends_next_day, unpaid_break_minutes, grace_period_minutes, effective_from, effective_to",
    )
    .eq("staff_id", staffId)
    .order("day_of_week")
    .order("effective_from", { ascending: false });

  if (scheduleError) throw scheduleError;

  const schedules = parseRecords(
    scheduleSchema,
    scheduleData,
    "work schedule",
  ) as StaffScheduleRecord[];
  const admin = createAdminClient();
  const { data: authUser, error: authError } =
    await admin.auth.admin.getUserById(staff.data.profile_id);

  if (authError) throw authError;

  return {
    ...staff.data,
    email: authUser.user.email ?? "",
    schedules,
    centreTimeZone: centreTimeZone.data.timezone,
    scheduleEffectiveFrom: getScheduleEffectiveFrom(
      1,
      centreTimeZone.data.timezone,
    ),
  };
}

export async function getStaffAttendance(
  staffId: string,
): Promise<StaffAttendanceResult> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    "admin_get_staff_attendance_summary",
    { p_staff_id: staffId },
  );

  if (error) throw error;

  const summary = z.array(attendanceSummarySchema).safeParse(data);
  if (!summary.success) {
    throw new Error("Supabase returned invalid staff attendance summary data.");
  }

  const attendanceDays: StaffAttendanceDay[] = summary.data.map(
    ({ attendance_day_id, ...day }) => ({
      ...day,
      id: attendance_day_id ?? day.work_date,
    }),
  );
  const workedMinutes = attendanceDays.reduce(
    (sum, day) => sum + day.worked_minutes,
    0,
  );

  return {
    days: attendanceDays,
    completedDays: attendanceDays.filter((day) => day.day_status === "complete")
      .length,
    exceptionDays: attendanceDays.filter(
      (day) =>
        ["Absent", "Needs review", "Incomplete", "Late", "Early departure"].includes(
          day.attendance_status,
        ),
    ).length,
    workedMinutes,
    expectedMinutes: attendanceDays.reduce(
      (sum, day) => sum + (day.expected_minutes ?? 0),
      0,
    ),
  };
}
