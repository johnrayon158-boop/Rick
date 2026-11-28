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
  });

  if (!input.success) {
    return {
      error: "Enter the current access code and choose an event.",
      requestId: previousState.requestId,
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_attendance_event", {
    p_access_code: input.data.accessCode,
    p_event_type: input.data.eventType,
    p_request_id: input.data.requestId,
  });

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

  if (!data) {
    return {
      error:
        "The code is invalid, expired, or temporarily rate-limited. Check with your manager if you need help.",
      requestId: previousState.requestId,
    };
  }

  revalidatePath("/attendance");
  return {
    success: "Attendance recorded successfully.",
    requestId: randomUUID(),
  };
}
