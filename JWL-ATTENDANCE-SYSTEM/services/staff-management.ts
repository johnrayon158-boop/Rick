import "server-only";

import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type {
  StaffAttendanceDay,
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
  day_of_week: z.number().int().min(0).max(6),
  start_time: z.string(),
  end_time: z.string(),
  ends_next_day: z.boolean(),
  unpaid_break_minutes: z.number().int().min(0).max(720),
  effective_from: z.iso.date(),
  effective_to: z.iso.date().nullable(),
});

const selectOptionSchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  is_active: z.boolean(),
});

const attendanceDaySchema = z.object({
  id: z.uuid(),
  work_date: z.iso.date(),
  status: z.enum(["in_progress", "complete", "review_required", "excused"]),
});

const attendanceEventSchema = z.object({
  attendance_day_id: z.uuid(),
  event_type: z.enum(["check_in", "check_out", "break_start", "break_end"]),
  occurred_at: z.iso.datetime(),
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
  scheduleEffectiveFrom: string;
}

export interface StaffAttendanceResult {
  days: StaffAttendanceDay[];
  completedDays: number;
  exceptionDays: number;
  workedMinutes: number;
}

export function getScheduleEffectiveFrom(daysAhead = 0): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  return date.toISOString().slice(0, 10);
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
  centres: StaffSelectOption[];
}> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);
  const supabase = await createClient();
  const [departments, centres] = await Promise.all([
    supabase
      .from("departments")
      .select("id, code, name, is_active")
      .order("name"),
    supabase.from("centres").select("id, code, name, is_active").order("name"),
  ]);

  if (departments.error) throw departments.error;
  if (centres.error) throw centres.error;

  return {
    departments: parseRecords(
      selectOptionSchema,
      departments.data,
      "departments",
    ),
    centres: parseRecords(selectOptionSchema, centres.data, "centres"),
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
      "id, profile_id, employee_number, job_title, employment_status, hired_on, profile:profiles!staff_profile_id_fkey(full_name, phone), department:departments!staff_department_id_fkey(id, code, name), centre:centres!staff_centre_id_fkey(id, code, name)",
    )
    .eq("id", staffId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  const staff = staffDirectorySchema.safeParse(data);
  if (!staff.success) {
    throw new Error("Supabase returned invalid staff record data.");
  }

  const { data: scheduleData, error: scheduleError } = await supabase
    .from("work_schedules")
    .select(
      "id, day_of_week, start_time, end_time, ends_next_day, unpaid_break_minutes, effective_from, effective_to",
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
    scheduleEffectiveFrom: getScheduleEffectiveFrom(1),
  };
}

export async function getStaffAttendance(
  staffId: string,
): Promise<StaffAttendanceResult> {
  await requirePermission(APP_PERMISSIONS.MANAGE_STAFF);
  const supabase = await createClient();
  const from = new Date();
  from.setUTCDate(from.getUTCDate() - 29);
  const fromDate = from.toISOString().slice(0, 10);
  const { data: dayData, error: dayError } = await supabase
    .from("attendance_days")
    .select("id, work_date, status")
    .eq("staff_id", staffId)
    .gte("work_date", fromDate)
    .order("work_date", { ascending: false })
    .limit(90);

  if (dayError) throw dayError;
  const days = parseRecords(attendanceDaySchema, dayData, "attendance") as {
    id: string;
    work_date: string;
    status: StaffAttendanceDay["status"];
  }[];

  if (days.length === 0) {
    return { days: [], completedDays: 0, exceptionDays: 0, workedMinutes: 0 };
  }

  const { data: eventData, error: eventError } = await supabase
    .from("attendance_events")
    .select("attendance_day_id, event_type, occurred_at")
    .in(
      "attendance_day_id",
      days.map((day) => day.id),
    )
    .order("occurred_at");

  if (eventError) throw eventError;

  const events = parseRecords(
    attendanceEventSchema,
    eventData,
    "attendance event",
  );
  const eventsByDay = new Map<string, StaffAttendanceDay["events"]>();

  for (const event of events) {
    const dayEvents = eventsByDay.get(event.attendance_day_id) ?? [];
    dayEvents.push({
      event_type: event.event_type,
      occurred_at: event.occurred_at,
    });
    eventsByDay.set(event.attendance_day_id, dayEvents);
  }

  const attendanceDays: StaffAttendanceDay[] = days.map((day) => ({
    ...day,
    events: eventsByDay.get(day.id) ?? [],
  }));
  const workedMinutes = attendanceDays.reduce(
    (sum, day) => sum + calculateWorkedMinutes(day.events),
    0,
  );

  return {
    days: attendanceDays,
    completedDays: attendanceDays.filter((day) => day.status === "complete")
      .length,
    exceptionDays: attendanceDays.filter(
      (day) => day.status === "review_required",
    ).length,
    workedMinutes,
  };
}

function calculateWorkedMinutes(events: StaffAttendanceDay["events"]): number {
  let segmentStartedAt: number | null = null;
  let totalMilliseconds = 0;

  for (const event of events) {
    const occurredAt = new Date(event.occurred_at).getTime();

    if (
      (event.event_type === "check_in" || event.event_type === "break_end") &&
      segmentStartedAt === null
    ) {
      segmentStartedAt = occurredAt;
    } else if (
      (event.event_type === "break_start" || event.event_type === "check_out") &&
      segmentStartedAt !== null
    ) {
      totalMilliseconds += Math.max(0, occurredAt - segmentStartedAt);
      segmentStartedAt = null;
    }
  }

  return Math.floor(totalMilliseconds / 60_000);
}
