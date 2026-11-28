import { z } from "zod";

const scheduleDaySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    enabled: z.boolean(),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).or(z.literal("")),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).or(z.literal("")),
    endsNextDay: z.boolean(),
    unpaidBreakMinutes: z.number().int().min(0).max(720),
    gracePeriodMinutes: z.number().int().min(0).max(180),
  })
  .superRefine((day, context) => {
    if (!day.enabled) {
      return;
    }

    if (!day.startTime || !day.endTime) {
      context.addIssue({
        code: "custom",
        message: "Set a start and end time for each scheduled day.",
        path: ["startTime"],
      });
      return;
    }

    const [startHour, startMinute] = day.startTime.split(":").map(Number);
    const [endHour, endMinute] = day.endTime.split(":").map(Number);
    const start = startHour * 60 + startMinute;
    const end = endHour * 60 + endMinute;
    const duration = day.endsNextDay ? 1440 - start + end : end - start;

    if (day.endsNextDay ? end > start : end <= start) {
      context.addIssue({
        code: "custom",
        message: "Choose an end time after the start time.",
        path: ["endTime"],
      });
    } else if (day.unpaidBreakMinutes >= duration) {
      context.addIssue({
        code: "custom",
        message: "Break time must be shorter than the shift.",
        path: ["unpaidBreakMinutes"],
      });
    }
  });

export const staffFormSchema = z
  .object({
    staffId: z.uuid().optional(),
    email: z.email().max(254).optional(),
    fullName: z.string().trim().min(1).max(200),
    phone: z.string().trim().max(40),
    employeeNumber: z.string().trim().min(1).max(80),
    departmentId: z.uuid(),
    centreId: z.uuid(),
    jobTitle: z.string().trim().min(1).max(120),
    employmentStatus: z.enum(["active", "inactive", "on_leave"]),
    effectiveFrom: z.iso.date(),
    schedules: z.array(scheduleDaySchema).length(7),
  })
  .superRefine((value, context) => {
    if (!value.staffId && !value.email) {
      context.addIssue({
        code: "custom",
        message: "Work email is required for a new staff account.",
        path: ["email"],
      });
    }

    if (!value.schedules.some((schedule) => schedule.enabled)) {
      context.addIssue({
        code: "custom",
        message: "Select at least one scheduled workday.",
        path: ["schedules"],
      });
    }

    if (new Set(value.schedules.map((day) => day.dayOfWeek)).size !== 7) {
      context.addIssue({
        code: "custom",
        message: "Schedule days must be unique.",
        path: ["schedules"],
      });
    }
  });

export const staffStatusSchema = z.enum(["active", "inactive", "on_leave"]);

export type StaffFormValues = z.infer<typeof staffFormSchema>;
export type StaffScheduleDay = z.infer<typeof scheduleDaySchema>;
export type StaffEmploymentStatus = z.infer<typeof staffStatusSchema>;
