"use server";

import { revalidatePath } from "next/cache";
import { APP_PERMISSIONS, hasPermission } from "@/lib/auth/permissions";
import { requireUserContext } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import {
  attendanceCorrectionRequestSchema,
  attendanceCorrectionReviewSchema,
} from "@/validators/attendance-correction";

export interface CorrectionActionState {
  error?: string;
  success?: string;
}

function formString(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function requestErrorMessage(error: { code?: string }) {
  if (error.code === "42501") {
    return "That attendance day or event is not available for your account.";
  }
  if (error.code === "22023" || error.code === "23514") {
    return "Check the requested date, time, reason, and explanation.";
  }
  return "Unable to submit the correction request. Please try again.";
}

export async function submitAttendanceCorrectionAction(
  _previousState: CorrectionActionState,
  formData: FormData,
): Promise<CorrectionActionState> {
  const user = await requireUserContext();
  if (
    !hasPermission(user.role, APP_PERMISSIONS.SUBMIT_OWN_CORRECTIONS) ||
    !user.staff
  ) {
    return { error: "Your account cannot submit attendance corrections." };
  }

  const input = attendanceCorrectionRequestSchema.safeParse({
    attendanceDayId: formString(formData, "attendanceDayId"),
    attendanceEventId: formString(formData, "attendanceEventId"),
    eventType: formString(formData, "eventType"),
    requestedDate: formString(formData, "requestedDate"),
    requestedTime: formString(formData, "requestedTime"),
    reason: formString(formData, "reason"),
    supportingExplanation: formString(formData, "supportingExplanation"),
  });

  if (!input.success) {
    return {
      error:
        input.error.issues[0]?.message ??
        "Check the correction details and try again.",
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_attendance_correction", {
    p_attendance_day_id: input.data.attendanceDayId,
    p_attendance_event_id: input.data.attendanceEventId,
    p_proposed_event_type: input.data.eventType,
    p_proposed_local_date: input.data.requestedDate,
    p_proposed_local_time: input.data.requestedTime,
    p_reason: input.data.reason,
    p_supporting_explanation: input.data.supportingExplanation,
  });

  if (error) {
    return { error: requestErrorMessage(error) };
  }

  revalidatePath("/corrections");
  revalidatePath("/attendance");
  return { success: "Your correction request was submitted for review." };
}

export async function reviewAttendanceCorrectionAction(
  _previousState: CorrectionActionState,
  formData: FormData,
): Promise<CorrectionActionState> {
  const user = await requireUserContext();
  if (!hasPermission(user.role, APP_PERMISSIONS.APPROVE_CORRECTIONS)) {
    return { error: "Your account cannot review attendance corrections." };
  }

  const input = attendanceCorrectionReviewSchema.safeParse({
    correctionId: formString(formData, "correctionId"),
    decision: formString(formData, "decision"),
    reviewerComment: formString(formData, "reviewerComment"),
  });

  if (!input.success) {
    return {
      error:
        input.error.issues[0]?.message ??
        "Check the review decision and try again.",
    };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("review_attendance_correction", {
    p_correction_id: input.data.correctionId,
    p_decision: input.data.decision,
    p_reviewer_comment: input.data.reviewerComment || null,
  });

  if (error?.code === "42501") {
    return {
      error:
        "This request is no longer pending or is outside your review scope.",
    };
  }
  if (error?.code === "22023") {
    return { error: "Check the review decision and comment." };
  }
  if (error) throw error;

  revalidatePath("/corrections");
  revalidatePath("/reports");
  return {
    success:
      input.data.decision === "approved"
        ? "Correction request approved."
        : "Correction request rejected.",
  };
}
