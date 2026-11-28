import { Suspense } from "react";
import { Alert } from "@/components/ui/alert";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { AttendanceReports } from "@/components/reports/attendance-reports";
import { getAttendanceReport } from "@/services/attendance-reports";
import { getDateInTimeZone } from "@/lib/time-zone";
import { requireUserContext } from "@/lib/supabase/auth";
import { attendanceReportFiltersSchema } from "@/validators/reports";

type SearchParams = Record<string, string | string[] | undefined>;

function getValue(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

function getDefaultFilters(today: string) {
  return {
    reportType: "monthly" as const,
    dateFrom: `${today.slice(0, 7)}-01`,
    dateTo: today,
    staffId: "",
    centreId: "",
    departmentId: "",
    status: "all" as const,
  };
}

async function AttendanceReportsContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const [user, params] = await Promise.all([
    requireUserContext(),
    searchParams,
  ]);
  const today = getDateInTimeZone("UTC");
  const defaults = getDefaultFilters(today);
  const isStaff = user.role === "STAFF";

  if (isStaff && !user.staff) {
    return (
      <div className="min-h-screen bg-background lg:flex">
        <AppSidebar role={user.role} section="reports" />
        <div className="min-w-0 flex-1">
          <AppHeader
            fullName={user.profile.full_name}
            role={user.role}
            section="reports"
          />
          <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
            <div className="mx-auto max-w-7xl">
              <Alert tone="warning" title="Staff profile not assigned">
                Your account does not have a staff record. Contact HR to have
                your profile assigned before generating your personal report.
              </Alert>
            </div>
          </main>
        </div>
      </div>
    );
  }

  const candidateFilters = {
    reportType: isStaff
      ? "individual_staff"
      : getValue(params.type) || defaults.reportType,
    dateFrom: getValue(params.from) || defaults.dateFrom,
    dateTo: getValue(params.to) || defaults.dateTo,
    staffId: isStaff
      ? user.staff!.id
      : getValue(params.staff),
    centreId: isStaff
      ? user.staff!.centre_id
      : getValue(params.centre),
    departmentId: isStaff
      ? user.staff!.department_id
      : getValue(params.department),
    status: getValue(params.status) || defaults.status,
  };
  const parsedFilters =
    attendanceReportFiltersSchema.safeParse(candidateFilters);
  const filters = parsedFilters.success
    ? parsedFilters.data
    : isStaff
      ? {
          ...defaults,
          reportType: "individual_staff" as const,
          staffId: user.staff!.id,
          centreId: user.staff!.centre_id,
          departmentId: user.staff!.department_id,
        }
      : defaults;
  const report = await getAttendanceReport(filters);
  const reportError = parsedFilters.success
    ? undefined
    : (parsedFilters.error.issues[0]?.message ?? "Invalid report filters.");
  const updatedAt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(new Date());

  return (
    <div className="min-h-screen bg-background lg:flex">
      <AppSidebar role={user.role} section="reports" />
      <div className="min-w-0 flex-1">
        <AppHeader
          fullName={user.profile.full_name}
          role={user.role}
          section="reports"
        />
        <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <AttendanceReports
              data={report}
              filters={filters}
              isStaff={isStaff}
              reportError={reportError}
              updatedAt={updatedAt}
            />
          </div>
        </main>
      </div>
    </div>
  );
}

export default function AttendanceReportsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  return (
    <Suspense
      fallback={
        <main
          aria-live="polite"
          className="min-h-screen bg-background px-4 py-10 text-muted"
        >
          <p className="mx-auto max-w-7xl">Loading attendance reports...</p>
        </main>
      }
    >
      <AttendanceReportsContent searchParams={searchParams} />
    </Suspense>
  );
}
