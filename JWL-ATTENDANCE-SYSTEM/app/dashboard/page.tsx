import { Suspense } from "react";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { PermissionsCard } from "@/components/dashboard/permissions-card";
import { ProfileSummaryCard } from "@/components/dashboard/profile-summary-card";
import { AttendanceDashboard } from "@/components/dashboard/attendance-dashboard";
import { APP_ROLE_LABELS } from "@/types/auth";
import {
  ATTENDANCE_DASHBOARD_FILTER_STATUSES,
  type AttendanceDashboardFilters,
} from "@/types/attendance-dashboard";
import { getDateInTimeZone } from "@/lib/time-zone";
import { getAttendanceDashboard } from "@/services/attendance-dashboard";
import { requireUserContext } from "@/lib/supabase/auth";
import { z } from "zod";

type DashboardSearchParams = Record<string, string | string[] | undefined>;

function getSingleValue(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

function parseDashboardFilters(
  params: DashboardSearchParams,
): AttendanceDashboardFilters {
  const parsedDate = z.iso.date().safeParse(getSingleValue(params.date));
  const parsedCentre = z.uuid().safeParse(getSingleValue(params.centre));
  const parsedDepartment = z.uuid().safeParse(
    getSingleValue(params.department),
  );
  const parsedStatus = z
    .enum(ATTENDANCE_DASHBOARD_FILTER_STATUSES)
    .safeParse(getSingleValue(params.status));

  return {
    date: parsedDate.success ? parsedDate.data : getDateInTimeZone("UTC"),
    staff: getSingleValue(params.staff).trim().slice(0, 100),
    centre: parsedCentre.success ? parsedCentre.data : "",
    department: parsedDepartment.success ? parsedDepartment.data : "",
    status: parsedStatus.success ? parsedStatus.data : "all",
  };
}

async function DashboardContent({
  searchParams,
}: {
  searchParams: Promise<DashboardSearchParams>;
}) {
  const user = await requireUserContext();
  const isAttendanceManager = [
    "SUPER_ADMIN",
    "HR_MANAGER",
    "CENTRE_MANAGER",
  ].includes(user.role);

  if (isAttendanceManager) {
    const filters = parseDashboardFilters(await searchParams);
    const dashboard = await getAttendanceDashboard(filters);
    const updatedAt = new Intl.DateTimeFormat("en-GB", {
      timeZone: "UTC",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date());

    return (
      <div className="min-h-screen bg-background lg:flex">
        <AppSidebar role={user.role} />
        <div className="min-w-0 flex-1">
          <AppHeader fullName={user.profile.full_name} role={user.role} />
          <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
            <div className="mx-auto max-w-7xl">
              <AttendanceDashboard
                data={dashboard}
                filters={filters}
                updatedAt={updatedAt}
              />
            </div>
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background lg:flex">
      <AppSidebar role={user.role} />
      <div className="min-w-0 flex-1">
        <AppHeader fullName={user.profile.full_name} role={user.role} />
        <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto max-w-7xl">
            <section
              aria-labelledby="dashboard-title"
              className="overflow-hidden rounded-3xl bg-jwl-green p-6 text-white shadow-lg shadow-jwl-dark-green/15 sm:p-8"
              id="overview"
            >
              <div className="flex flex-wrap items-start justify-between gap-5">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-jwl-gold">
                    JWL staff workspace
                  </p>
                  <h1
                    className="mt-3 text-2xl font-bold tracking-tight sm:text-3xl"
                    id="dashboard-title"
                  >
                    Welcome, {user.profile.full_name}
                  </h1>
                  <p className="mt-2 text-sm leading-6 text-white/85">
                    Your attendance and work information, in one place.
                  </p>
                </div>
                <span className="inline-flex items-center rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-sm font-semibold text-white">
                  {APP_ROLE_LABELS[user.role]}
                </span>
              </div>
              <div
                aria-hidden="true"
                className="mt-7 h-1 w-20 rounded-full bg-jwl-gold"
              />
            </section>

            <div className="mt-6 grid gap-6 xl:grid-cols-2">
              <ProfileSummaryCard profile={user.profile} staff={user.staff} />
              <PermissionsCard role={user.role} />
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}

export default function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<DashboardSearchParams>;
}) {
  return (
    <Suspense
      fallback={
        <main
          aria-live="polite"
          className="min-h-screen bg-background px-4 py-10 text-muted"
        >
          <p className="mx-auto max-w-7xl">Loading your JWL workspace...</p>
        </main>
      }
    >
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}
