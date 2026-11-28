import Link from "next/link";
import { JwlLogo } from "@/components/brand/jwl-logo";
import { APP_PERMISSIONS, hasPermission } from "@/lib/auth/permissions";
import type { AppRole } from "@/types/auth";

interface AppSidebarProps {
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

export function AppSidebar({ role, section = "dashboard" }: AppSidebarProps) {
  const canManageStaff = hasPermission(role, APP_PERMISSIONS.MANAGE_STAFF);
  const canManageDailyCodes = hasPermission(
    role,
    APP_PERMISSIONS.MANAGE_DAILY_CODES,
  );
  const canRecordAttendance = hasPermission(
    role,
    APP_PERMISSIONS.RECORD_OWN_ATTENDANCE,
  );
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
  const canViewReports =
    hasPermission(role, APP_PERMISSIONS.GENERATE_REPORTS) ||
    hasPermission(role, APP_PERMISSIONS.VIEW_CENTRE_ATTENDANCE) ||
    hasPermission(role, APP_PERMISSIONS.GENERATE_OWN_REPORTS);
  const navigation = [
    { href: "/dashboard#overview", label: "Overview", initial: "O" },
    ...(canViewReports
      ? [{ href: "/reports", label: "Attendance reports", initial: "R" }]
      : []),
    ...(canManageStaff
      ? [{ href: "/staff", label: "Staff management", initial: "S" }]
      : []),
    ...(canManageDailyCodes
      ? [{ href: "/daily-codes", label: "Daily access code", initial: "C" }]
      : []),
    ...(canRecordAttendance
      ? [{ href: "/attendance", label: "My attendance", initial: "A" }]
      : []),
    ...(canAccessCorrections
      ? [{ href: "/corrections", label: "Correction requests", initial: "C" }]
      : []),
    ...(canViewAuditLogs
      ? [{ href: "/audit-logs", label: "Audit logs", initial: "L" }]
      : []),
    ...(canManageSettings
      ? [{ href: "/settings", label: "Admin settings", initial: "A" }]
      : []),
    { href: "/dashboard#profile", label: "Staff profile", initial: "P" },
    { href: "/dashboard#permissions", label: "Permissions", initial: "A" },
  ];

  function isActive(href: string, index: number) {
    if (section === "dashboard") return index === 0;
    if (section === "staff") return href === "/staff";
    if (section === "daily-codes") return href === "/daily-codes";
    if (section === "attendance") return href === "/attendance";
    if (section === "reports") return href === "/reports";
    if (section === "corrections") return href === "/corrections";
    if (section === "audit-logs") return href === "/audit-logs";
    if (section === "settings") return href === "/settings";
    return false;
  }

  return (
    <aside className="hidden min-h-screen w-64 shrink-0 flex-col border-r border-line bg-white px-5 py-7 lg:flex">
      <JwlLogo href="/dashboard" />
      <p className="mb-3 mt-10 px-3 text-xs font-bold uppercase tracking-[0.16em] text-muted">
        Workspace
      </p>
      <nav aria-label="Primary navigation" className="space-y-1">
        {navigation.map((item, index) => {
          const active = isActive(item.href, index);
          return (
            <Link
              aria-current={active ? "page" : undefined}
              className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${active ? "bg-jwl-green text-white" : "text-jwl-dark-green hover:bg-jwl-sky/35"}`}
              href={item.href}
              key={item.href}
            >
              <span
                aria-hidden="true"
                className={`grid h-7 w-7 place-items-center rounded-lg text-xs font-bold ${active ? "bg-white/15" : "bg-jwl-sky/45"}`}
              >
                {item.initial}
              </span>
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="mt-auto rounded-2xl border border-jwl-gold/60 bg-jwl-gold/15 p-4">
        <p className="text-sm font-bold text-jwl-dark-green">Attendance, together.</p>
        <p className="mt-1 text-xs leading-5 text-muted">
          Keep your staff information up to date with JWL.
        </p>
      </div>
    </aside>
  );
}
