import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AuditLogWorkspace } from "@/components/audit-logs/audit-log-workspace";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { APP_PERMISSIONS, hasPermission } from "@/lib/auth/permissions";
import { requireUserContext } from "@/lib/supabase/auth";
import { getAuditLogPage } from "@/services/audit-logs";
import { auditLogFiltersSchema } from "@/validators/audit-log";

type SearchParams = Record<string, string | string[] | undefined>;

function getValue(value: string | string[] | undefined) {
  return typeof value === "string" ? value : "";
}

async function AuditLogsContent({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const user = await requireUserContext();
  if (!hasPermission(user.role, APP_PERMISSIONS.VIEW_AUDIT_LOGS)) {
    redirect("/dashboard");
  }

  const params = await searchParams;
  const parsedFilters = auditLogFiltersSchema.safeParse({
    from: getValue(params.from),
    to: getValue(params.to),
    action: getValue(params.action),
    entityTable: getValue(params.entity),
    actorProfileId: getValue(params.user),
    page: getValue(params.page) || "1",
  });
  const filters = parsedFilters.success
    ? parsedFilters.data
    : {
        from: "",
        to: "",
        action: "",
        entityTable: "",
        actorProfileId: "",
        page: 1,
      };
  const auditPage = await getAuditLogPage(filters);

  return (
    <div className="min-h-screen bg-background lg:flex">
      <AppSidebar role={user.role} section="audit-logs" />
      <div className="min-w-0 flex-1">
        <AppHeader
          fullName={user.profile.full_name}
          role={user.role}
          section="audit-logs"
        />
        <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <AuditLogWorkspace
            {...auditPage}
            filterError={
              parsedFilters.success
                ? undefined
                : (parsedFilters.error.issues[0]?.message ??
                  "Invalid audit log filters.")
            }
          />
        </main>
      </div>
    </div>
  );
}

export default function AuditLogsPage({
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
          <p className="mx-auto max-w-7xl">Loading audit logs...</p>
        </main>
      }
    >
      <AuditLogsContent searchParams={searchParams} />
    </Suspense>
  );
}
