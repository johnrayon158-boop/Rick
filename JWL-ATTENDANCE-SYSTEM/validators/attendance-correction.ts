import { z } from "zod";
import { ATTENDANCE_EVENT_TYPES } from "@/types/attendance";

export const attendanceCorrectionRequestSchema = z.object({
  attendanceDayId: z.uuid(),
  attendanceEventId: z.union([z.uuid(), z.literal("")]).transform((value) =>
    value === "" ? null : value,
  ),
  eventType: z.enum(ATTENDANCE_EVENT_TYPES),
  requestedDate: z.iso.date(),
  requestedTime: z.string().regex(
    /^(?:[01]\d|2[0-3]):[0-5]\d$/,
    "Enter a valid local time.",
  ),
  reason: z.string().trim().min(3).max(500),
  supportingExplanation: z.string().trim().min(10).max(2000),
});

export const attendanceCorrectionReviewSchema = z.object({
  correctionId: z.uuid(),
  decision: z.enum(["approved", "rejected"]),
  reviewerComment: z.string().trim().max(2000),
});
