import { z } from "zod";

export const attendanceReportTypes = [
  "daily",
  "weekly",
  "monthly",
  "individual_staff",
  "centre",
  "department",
  "late_arrival",
  "early_departure",
  "break",
  "missing_checkout",
  "working_hours",
] as const;

export const attendanceReportStatusFilters = [
  "all",
  "absent",
  "excused",
  "needs_review",
  "incomplete",
  "in_progress",
  "unscheduled",
  "late",
  "early_departure",
  "overtime",
  "on_time",
  "missing_checkout",
] as const;

export const attendanceReportFiltersSchema = z
  .object({
    reportType: z.enum(attendanceReportTypes),
    dateFrom: z.iso.date(),
    dateTo: z.iso.date(),
    staffId: z.union([z.literal(""), z.uuid()]),
    centreId: z.union([z.literal(""), z.uuid()]),
    departmentId: z.union([z.literal(""), z.uuid()]),
    status: z.enum(attendanceReportStatusFilters),
  })
  .superRefine((filters, context) => {
    const from = Date.parse(`${filters.dateFrom}T00:00:00Z`);
    const to = Date.parse(`${filters.dateTo}T00:00:00Z`);

    if (from > to) {
      context.addIssue({
        code: "custom",
        message: "The start date must be on or before the end date.",
        path: ["dateTo"],
      });
      return;
    }

    const days = Math.round((to - from) / 86_400_000) + 1;
    const maximumDays =
      filters.reportType === "daily"
        ? 1
        : filters.reportType === "weekly"
          ? 7
          : filters.reportType === "monthly"
            ? 31
            : 366;

    if (days > maximumDays) {
      context.addIssue({
        code: "custom",
        message: `This report type supports up to ${maximumDays} calendar day${maximumDays === 1 ? "" : "s"}.`,
        path: ["dateTo"],
      });
    }

    if (filters.reportType === "individual_staff" && !filters.staffId) {
      context.addIssue({
        code: "custom",
        message: "Select a staff member for an individual report.",
        path: ["staffId"],
      });
    }

    if (filters.reportType === "centre" && !filters.centreId) {
      context.addIssue({
        code: "custom",
        message: "Select a centre for a centre report.",
        path: ["centreId"],
      });
    }

    if (filters.reportType === "department" && !filters.departmentId) {
      context.addIssue({
        code: "custom",
        message: "Select a department for a department report.",
        path: ["departmentId"],
      });
    }
  });

export type AttendanceReportType = (typeof attendanceReportTypes)[number];
export type AttendanceReportFilters = z.infer<
  typeof attendanceReportFiltersSchema
>;
export type AttendanceReportStatusFilter =
  (typeof attendanceReportStatusFilters)[number];
