import "server-only";

import { z } from "zod";
import { APP_PERMISSIONS, hasPermission } from "@/lib/auth/permissions";
import { createClient } from "@/lib/supabase/server";
import type {
  AttendanceCorrectionDayOption,
  AttendanceCorrectionEventOption,
  AttendanceCorrectionRequest,
  AttendanceCorrectionWorkspace,
} from "@/types/attendance-correction";
import { ATTENDANCE_EVENT_TYPES } from "@/types/attendance";
import type { CurrentUserContext } from "@/lib/supabase/auth";

const daySchema = z.object({
  id: z.uuid(),
  work_date: z.iso.date(),
});

const eventSchema = z.object({
  id: z.uuid(),
  attendance_day_id: z.uuid(),
  event_type: z.enum(ATTENDANCE_EVENT_TYPES),
  occurred_at: z.iso.datetime(),
});

const correctionSchema = z.object({
  id: z.uuid(),
  attendance_day_id: z.uuid(),
  attendance_event_id: z.uuid().nullable(),
  requested_by_staff_id: z.uuid(),
  action: z.enum(["insert", "update", "void"]),
  proposed_event_type: z.enum(ATTENDANCE_EVENT_TYPES).nullable(),
  proposed_occurred_at: z.iso.datetime().nullable(),
  reason: z.string(),
  supporting_explanation: z.string(),
  status: z.enum(["pending", "approved", "rejected"]),
  reviewed_by_profile_id: z.uuid().nullable(),
  reviewed_at: z.iso.datetime().nullable(),
  reviewer_comment: z.string().nullable(),
  created_at: z.iso.datetime(),
});

const staffSchema = z.object({
  id: z.uuid(),
  employee_number: z.string(),
  profile_id: z.uuid(),
});

const profileSchema = z.object({
  id: z.uuid(),
  full_name: z.string(),
});

function parseRows<TSchema extends z.ZodType>(
  schema: TSchema,
  value: unknown,
  resource: string,
): z.infer<TSchema>[] {
  const parsed = z.array(schema).safeParse(value);
  if (!parsed.success) {
    throw new Error(`Supabase returned invalid ${resource} data.`);
  }
  return parsed.data;
}

export async function getAttendanceCorrectionWorkspace(
  user: CurrentUserContext,
): Promise<AttendanceCorrectionWorkspace> {
  const canSubmit = hasPermission(
    user.role,
    APP_PERMISSIONS.SUBMIT_OWN_CORRECTIONS,
  );
  const canReview = hasPermission(
    user.role,
    APP_PERMISSIONS.APPROVE_CORRECTIONS,
  );
  const supabase = await createClient();
  let days: AttendanceCorrectionDayOption[] = [];
  let events: AttendanceCorrectionEventOption[] = [];

  if (canSubmit && user.staff) {
    const { data: dayData, error: dayError } = await supabase
      .from("attendance_days")
      .select("id, work_date")
      .eq("staff_id", user.staff.id)
      .order("work_date", { ascending: false })
      .limit(366);

    if (dayError) throw dayError;
    days = parseRows(daySchema, dayData, "attendance correction day");

    if (days.length > 0) {
      const { data: eventData, error: eventError } = await supabase
        .from("attendance_events")
        .select("id, attendance_day_id, event_type, occurred_at")
        .in(
          "attendance_day_id",
          days.map((day) => day.id),
        )
        .order("occurred_at", { ascending: false });

      if (eventError) throw eventError;
      events = parseRows(
        eventSchema,
        eventData,
        "attendance correction event",
      );
    }
  }

  if (!canReview && (!canSubmit || !user.staff)) {
    return {
      canSubmit,
      canReview,
      timeZone: user.staff?.centre.timezone ?? "UTC",
      days,
      events,
      requests: [],
    };
  }

  let correctionQuery = supabase
    .from("attendance_corrections")
    .select(
      "id, attendance_day_id, attendance_event_id, requested_by_staff_id, action, proposed_event_type, proposed_occurred_at, reason, supporting_explanation, status, reviewed_by_profile_id, reviewed_at, reviewer_comment, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(200);

  if (canReview) {
    correctionQuery = correctionQuery.eq("status", "pending");
  } else {
    correctionQuery = correctionQuery.eq(
      "requested_by_staff_id",
      user.staff!.id,
    );
  }

  const { data: correctionData, error: correctionError } =
    await correctionQuery;
  if (correctionError) throw correctionError;
  const corrections = parseRows(
    correctionSchema,
    correctionData,
    "attendance correction request",
  );

  if (corrections.length === 0) {
    return {
      canSubmit,
      canReview,
      timeZone: user.staff?.centre.timezone ?? "UTC",
      days,
      events,
      requests: [],
    };
  }

  const dayIds = [...new Set(corrections.map((row) => row.attendance_day_id))];
  const staffIds = [
    ...new Set(corrections.map((row) => row.requested_by_staff_id)),
  ];
  const reviewerIds = [
    ...new Set(
      corrections
        .map((row) => row.reviewed_by_profile_id)
        .filter((id): id is string => id !== null),
    ),
  ];
  const originalEventIds = [
    ...new Set(
      corrections
        .map((row) => row.attendance_event_id)
        .filter((id): id is string => id !== null),
    ),
  ];

  const [dayResult, staffResult, eventResult] = await Promise.all([
    supabase
      .from("attendance_days")
      .select("id, work_date")
      .in("id", dayIds),
    supabase
      .from("staff")
      .select("id, employee_number, profile_id")
      .in("id", staffIds),
    originalEventIds.length > 0
      ? supabase
          .from("attendance_events")
          .select("id, attendance_day_id, event_type, occurred_at")
          .in("id", originalEventIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (dayResult.error) throw dayResult.error;
  if (staffResult.error) throw staffResult.error;
  if (eventResult.error) throw eventResult.error;

  const daysById = new Map(
    parseRows(daySchema, dayResult.data, "attendance correction day").map(
      (row) => [row.id, row],
    ),
  );
  const staff = parseRows(staffSchema, staffResult.data, "correction requester");
  const staffById = new Map(staff.map((row) => [row.id, row]));
  const profilesQueryIds = [
    ...new Set([
      ...staff.map((row) => row.profile_id),
      ...reviewerIds,
    ]),
  ];
  const profileResult =
    profilesQueryIds.length > 0
      ? await supabase
          .from("profiles")
          .select("id, full_name")
          .in("id", profilesQueryIds)
      : { data: [], error: null };

  if (profileResult.error) throw profileResult.error;

  const profiles = parseRows(
    profileSchema,
    profileResult.data,
    "attendance correction profile",
  );
  const profileNames = new Map(
    profiles.map((profile) => [profile.id, profile.full_name]),
  );
  const originalEvents = parseRows(
    eventSchema,
    eventResult.data,
    "original attendance event",
  );
  const eventsById = new Map(originalEvents.map((row) => [row.id, row]));

  const requests: AttendanceCorrectionRequest[] = corrections.flatMap(
    (correction) => {
      const day = daysById.get(correction.attendance_day_id);
      const requester = staffById.get(correction.requested_by_staff_id);
      if (!day || !requester) return [];

      const originalEvent = correction.attendance_event_id
        ? eventsById.get(correction.attendance_event_id)
        : undefined;

      return [
        {
          ...correction,
          work_date: day.work_date,
          original_event_type: originalEvent?.event_type ?? null,
          original_occurred_at: originalEvent?.occurred_at ?? null,
          requester_name:
            profileNames.get(requester.profile_id) ?? "Staff member",
          employee_number: requester.employee_number,
          reviewer_name: correction.reviewed_by_profile_id
            ? (profileNames.get(correction.reviewed_by_profile_id) ?? null)
            : null,
        },
      ];
    },
  );

  return {
    canSubmit,
    canReview,
    timeZone: user.staff?.centre.timezone ?? "UTC",
    days,
    events,
    requests,
  };
}
