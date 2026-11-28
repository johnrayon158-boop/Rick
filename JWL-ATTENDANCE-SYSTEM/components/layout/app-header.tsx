import { JwlLogo } from "@/components/brand/jwl-logo";
import { LogoutButton } from "@/components/auth/logout-button";
import { MobileNavigation } from "@/components/layout/mobile-navigation";
import { APP_PERMISSIONS, hasPermission } from "@/lib/auth/permissions";
import type { AppRole } from "@/types/auth";
import { APP_ROLE_LABELS } from "@/types/auth";

interface AppHeaderProps {
  fullName: string;
  role: AppRole;
  section?:
    | "dashboard"
    | "staff"
    | "daily-codes"
    | "attendance"
    | "reports"
    | "corrections"
    | "audit-logs"
    | "settings";
}

export function AppHeader({
  fullName,
  role,
  section = "dashboard",
}: AppHeaderProps) {
  const canManageStaff = hasPermission(role, APP_PERMISSIONS.MANAGE_STAFF);
  const canManageDailyCodes = hasPermission(
    role,
    APP_PERMISSIONS.MANAGE_DAILY_CODES,
  );
  const canRecordAttendance = hasPermission(
    role,
    APP_PERMISSIONS.RECORD_OWN_ATTENDANCE,
  );
  const canViewReports =
    hasPermission(role, APP_PERMISSIONS.GENERATE_REPORTS) ||
    hasPermission(role, APP_PERMISSIONS.VIEW_CENTRE_ATTENDANCE) ||
    hasPermission(role, APP_PERMISSIONS.GENERATE_OWN_REPORTS);
  const canAccessCorrections =
    hasPermission(role, APP_PERMISSIONS.SUBMIT_OWN_CORRECTIONS) ||
    hasPermission(role, APP_PERMISSIONS.APPROVE_CORRECTIONS);
  const canViewAuditLogs = hasPermission(
    role,
    APP_PERMISSIONS.VIEW_AUDIT_LOGS,
  );
  const canManageSettings = hasPermission(
    role,
    APP_PERMISSIONS.MANAGE_SETTINGS,
  );

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-white/95 px-4 py-3 backdrop-blur sm:px-6 lg:px-8">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3 lg:hidden">
          <MobileNavigation
            canManageDailyCodes={canManageDailyCodes}
            canManageStaff={canManageStaff}
            canRecordAttendance={canRecordAttendance}
            canViewReports={canViewReports}
            canAccessCorrections={canAccessCorrections}
            canViewAuditLogs={canViewAuditLogs}
            canManageSettings={canManageSettings}
            section={section}
          />
          <JwlLogo compact href="/dashboard" />
        </div>
        <div className="hidden min-w-0 lg:block">
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-jwl-green">
            Staff workspace
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-jwl-dark-green">
            Welcome back, {fullName}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="max-w-48 truncate text-sm font-semibold text-jwl-dark-green">
              {fullName}
            </p>
            <p className="text-xs text-muted">{APP_ROLE_LABELS[role]}</p>
          </div>
          <LogoutButton />
        </div>
      </div>
    </header>
  );
}
