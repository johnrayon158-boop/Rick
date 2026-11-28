"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { ATTENDANCE_EVENT_TYPES } from "@/types/attendance";

export interface AttendanceActionState {
  error?: string;
  success?: string;
  requestId: string;
}

const attendanceInputSchema = z.object({
  accessCode: z.string().trim().min(8).max(64),
  eventType: z.enum(ATTENDANCE_EVENT_TYPES),
  requestId: z.uuid(),
  latitude: z.preprocess(
    (value) => (value === null || value === "" ? null : Number(value)),
    z.number().finite().min(-90).max(90).nullable(),
  ),
  longitude: z.preprocess(
    (value) => (value === null || value === "" ? null : Number(value)),
    z.number().finite().min(-180).max(180).nullable(),
  ),
  accuracyMeters: z.preprocess(
    (value) => (value === null || value === "" ? null : Number(value)),
    z.number().finite().min(0).max(10_000).nullable(),
  ),
});

const transitionMessages: Record<string, string> = {
  "Work has already started for this workday.":
    "Work has already started for today.",
  "Work has already ended for this workday.":
    "Work has already ended for today.",
  "Start work before starting a break.":
    "Start work before starting a break.",
  "You are already on a break.": "You are already on a break.",
  "You are not currently on a break.":
    "You are not currently on a break.",
  "Start work before ending work.":
    "Start work before ending your workday.",
  "Return from your break before ending work.":
    "Return from your break before ending work.",
  "Attendance for this work day is not open for new events.":
    "Attendance for today is closed. Contact your manager if this needs correction.",
};

export async function recordAttendanceAction(
  previousState: AttendanceActionState,
  formData: FormData,
): Promise<AttendanceActionState> {
  const input = attendanceInputSchema.safeParse({
    accessCode: formData.get("accessCode"),
    eventType: formData.get("eventType"),
    requestId: formData.get("requestId"),
    latitude: formData.get("latitude"),
    longitude: formData.get("longitude"),
    accuracyMeters: formData.get("accuracyMeters"),
  });

  if (!input.success) {
    return {
      error: "Enter the current access code and choose an event.",
      requestId: previousState.requestId,
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    "record_attendance_event_with_location",
    {
    p_access_code: input.data.accessCode,
    p_event_type: input.data.eventType,
    p_request_id: input.data.requestId,
      p_latitude: input.data.latitude,
      p_longitude: input.data.longitude,
      p_accuracy_meters: input.data.accuracyMeters,
    },
  );

  if (error?.code === "P0001") {
    return {
      error: error.message.startsWith("Location verification:")
        ? error.message.replace("Location verification: ", "")
        : "Location verification could not be completed.",
      requestId: previousState.requestId,
    };
  }
  if (error?.code === "23514") {
    return {
      error:
        transitionMessages[error.message] ??
        "That event is not valid for your current attendance status.",
      requestId: previousState.requestId,
    };
  }
  if (error?.code === "23505") {
    return {
      error:
        "This submission identifier was already used for another action. Refresh the page and try again.",
      requestId: previousState.requestId,
    };
  }
  if (error?.code === "42501") {
    return {
      error: "Your staff profile is not authorized to record attendance.",
      requestId: previousState.requestId,
    };
  }
  if (error) throw error;

  const result = z
    .array(
      z.object({
        event_id: z.uuid().nullable(),
        location_status: z
          .enum(["inside", "outside", "uncertain", "unavailable"])
          .nullable(),
      }),
    )
    .safeParse(data);
  if (!result.success) {
    throw new Error("Supabase returned invalid attendance event data.");
  }

  if (!result.data[0]?.event_id) {
    return {
      error:
        "The code is invalid, expired, or temporarily rate-limited. Check with your manager if you need help.",
      requestId: previousState.requestId,
    };
  }

  revalidatePath("/attendance");
  return {
    success:
      result.data[0].location_status &&
      result.data[0].location_status !== "inside"
        ? "Attendance recorded. Location verification flagged this event for HR review."
        : "Attendance recorded successfully.",
    requestId: randomUUID(),
  };
}
