import { NextResponse, type NextRequest } from "next/server";
import { hasPermission, APP_PERMISSIONS } from "@/lib/auth/permissions";
import { getCurrentUserContext } from "@/lib/supabase/auth";
import { createAttendanceReportExport } from "@/services/attendance-report-exports";
import { getAttendanceReport } from "@/services/attendance-reports";
import { recordAuditEvent } from "@/services/audit-logging";
import { attendanceReportFiltersSchema } from "@/validators/reports";
import type { AttendanceReportExportFormat } from "@/services/attendance-report-exports";
import { z } from "zod";

const formatSchema = z.enum(["csv", "xlsx", "pdf"]);

function responseError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

export async function GET(request: NextRequest) {
  const user = await getCurrentUserContext();
  if (!user) return responseError("Authentication required.", 401);

  const search = request.nextUrl.searchParams;
  const formatResult = formatSchema.safeParse(search.get("format"));
  if (!formatResult.success) {
    return responseError("Choose CSV, Excel, or PDF export.", 400);
  }

  const filterResult = attendanceReportFiltersSchema.safeParse({
    reportType: search.get("type"),
    dateFrom: search.get("from"),
    dateTo: search.get("to"),
    staffId: search.get("staff") ?? "",
    centreId: search.get("centre") ?? "",
    departmentId: search.get("department") ?? "",
    status: search.get("status") ?? "all",
  });
  if (!filterResult.success) {
    return responseError(
      filterResult.error.issues[0]?.message ?? "Invalid report filters.",
      400,
    );
  }

  if (
    user.role === "STAFF" &&
    (!user.staff ||
      !hasPermission(user.role, APP_PERMISSIONS.GENERATE_OWN_REPORTS) ||
      filterResult.data.reportType !== "individual_staff" ||
      (filterResult.data.staffId !== "" &&
        filterResult.data.staffId !== user.staff.id))
  ) {
    return responseError(
      "Staff may only export their own individual report.",
      403,
    );
  }

  if (
    user.role === "CENTRE_MANAGER" &&
    !hasPermission(user.role, APP_PERMISSIONS.VIEW_CENTRE_ATTENDANCE)
  ) {
    return responseError("You are not authorized to export reports.", 403);
  }

  if (
    user.role !== "STAFF" &&
    user.role !== "CENTRE_MANAGER" &&
    !hasPermission(user.role, APP_PERMISSIONS.GENERATE_REPORTS)
  ) {
    return responseError("You are not authorized to export reports.", 403);
  }

  const filters = user.role === "STAFF" && user.staff
    ? {
        ...filterResult.data,
        staffId: user.staff.id,
        centreId: user.staff.centre_id,
        departmentId: user.staff.department_id,
      }
    : filterResult.data;

  let report;
  try {
    report = await getAttendanceReport(filters);
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "42501"
    ) {
      return responseError("You are not authorized to export this report.", 403);
    }
    throw error;
  }

  if (report.row_count > report.rows.length) {
    return responseError(
      "This report exceeds the export limit. Narrow the date range or filters.",
      413,
    );
  }

  const format: AttendanceReportExportFormat = formatResult.data;
  const exported = await createAttendanceReportExport(report, filters, format);
  await recordAuditEvent({
    action: "report_exported",
    actorProfileId: user.profile.id,
    entityTable: "attendance_reports",
    metadata: {
      format,
      reportType: filters.reportType,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      rowCount: report.rows.length,
      staffId: filters.staffId || null,
      centreId: filters.centreId || null,
      departmentId: filters.departmentId || null,
      status: filters.status,
    },
  });
  const fileName = `jwl-attendance-${filters.reportType}-${filters.dateFrom}-to-${filters.dateTo}.${exported.extension}`;
  const body = new Uint8Array(exported.body.byteLength);
  body.set(exported.body);

  return new Response(body.buffer, {
    headers: {
      "Content-Type": exported.contentType,
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
