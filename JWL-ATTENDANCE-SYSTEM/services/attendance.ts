import "server-only";

import { z } from "zod";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";
import { createClient } from "@/lib/supabase/server";
import {
  ATTENDANCE_EVENT_TYPES,
  type AttendanceEventType,
} from "@/types/attendance";

const attendanceDaySchema = z.object({
  id: z.uuid(),
  work_date: z.iso.date(),
  status: z.enum(["in_progress", "complete", "review_required", "excused"]),
});

const attendanceEventSchema = z.object({
  id: z.uuid(),
  attendance_day_id: z.uuid(),
  event_type: z.enum(ATTENDANCE_EVENT_TYPES),
  occurred_at: z.iso.datetime(),
  created_at: z.iso.datetime(),
});

const locationSettingsSchema = z.object({
  enabled: z.boolean(),
  outside_behavior: z.enum(["prevent", "flag"]),
});

export type OwnAttendanceEvent = z.infer<typeof attendanceEventSchema>;

function getCentreLocalDate(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return `${values.year}-${values.month}-${values.day}`;
}

function getAvailableEvents(
  lastEvent: AttendanceEventType | undefined,
): AttendanceEventType[] {
  if (!lastEvent) return ["check_in"];

  switch (lastEvent) {
    case "check_in":
      return ["break_start", "check_out"];
    case "break_start":
      return ["break_end"];
    case "break_end":
      return ["break_start", "check_out"];
    case "check_out":
      return [];
  }
}

export async function getOwnAttendanceHistory(): Promise<{
  staffName: string;
  staffId: string | null;
  staffIsActive: boolean;
  timeZone: string;
  currentDate: string;
  dayStatus: z.infer<typeof attendanceDaySchema>["status"] | null;
  locationVerificationEnabled: boolean;
  locationOutsideBehavior: "prevent" | "flag";
  availableEvents: AttendanceEventType[];
  todayEvents: OwnAttendanceEvent[];
}> {
  const user = await requirePermission(APP_PERMISSIONS.VIEW_OWN_ATTENDANCE);

  if (!user.staff) {
    const timeZone = "UTC";

    return {
      staffName: user.profile.full_name,
      staffId: null,
      staffIsActive: false,
      timeZone,
      currentDate: getCentreLocalDate(timeZone),
      dayStatus: null,
      locationVerificationEnabled: false,
      locationOutsideBehavior: "prevent",
      availableEvents: [],
      todayEvents: [],
    };
  }

  const supabase = await createClient();
  const staffIsActive = user.staff.employment_status === "active";
  const timeZone = user.staff.centre.timezone;
  const currentDate = getCentreLocalDate(timeZone);
  const { data: dayData, error: dayError } = await supabase
    .from("attendance_days")
    .select("id, work_date, status")
    .eq("staff_id", user.staff.id)
    .eq("work_date", currentDate)
    .maybeSingle();

  if (dayError) throw dayError;

  const parsedDay = dayData
    ? attendanceDaySchema.safeParse(dayData)
    : undefined;
  if (parsedDay && !parsedDay.success) {
    throw new Error("Supabase returned invalid attendance history data.");
  }

  let todayEvents: OwnAttendanceEvent[] = [];
  if (parsedDay?.success) {
    const { data: eventData, error: eventError } = await supabase
      .from("attendance_events")
      .select("id, attendance_day_id, event_type, occurred_at, created_at")
      .eq("attendance_day_id", parsedDay.data.id)
      .order("occurred_at", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });

    if (eventError) throw eventError;

    const parsedEvents = z.array(attendanceEventSchema).safeParse(eventData);
    if (!parsedEvents.success) {
      throw new Error("Supabase returned invalid attendance event data.");
    }

    todayEvents = parsedEvents.data;
  }

  const { data: locationSettingsData, error: locationSettingsError } =
    await supabase.rpc("get_attendance_location_settings");
  if (locationSettingsError) throw locationSettingsError;
  const locationSettings = z
    .array(locationSettingsSchema)
    .length(1)
    .safeParse(locationSettingsData);
  if (!locationSettings.success) {
    throw new Error("Supabase returned invalid location verification settings.");
  }

  const day = parsedDay?.success ? parsedDay.data : null;
  const lastTodayEvent = todayEvents.at(-1)?.event_type;
  const availableEvents =
    !staffIsActive ||
    day?.status === "complete" ||
    day?.status === "review_required" ||
    day?.status === "excused"
      ? []
      : getAvailableEvents(lastTodayEvent);

  return {
    staffName: user.profile.full_name,
    staffId: user.staff.employee_number,
    staffIsActive,
    timeZone,
    currentDate,
    dayStatus: day?.status ?? null,
    locationVerificationEnabled: locationSettings.data[0].enabled,
    locationOutsideBehavior: locationSettings.data[0].outside_behavior,
    availableEvents,
    todayEvents,
  };
}
