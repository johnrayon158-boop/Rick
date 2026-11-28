import type { AppRole } from "@/types/auth";

export const APP_PERMISSIONS = {
  MANAGE_USERS: "users.manage",
  MANAGE_ROLES: "roles.manage",
  MANAGE_CENTRES: "centres.manage",
  MANAGE_SCHEDULES: "schedules.manage",
  MANAGE_SETTINGS: "settings.manage",
  VIEW_ALL_ATTENDANCE: "attendance.view_all",
  CORRECT_ATTENDANCE: "attendance.correct",
  VIEW_AUDIT_LOGS: "audit_logs.view",
  GENERATE_REPORTS: "reports.generate",
  GENERATE_OWN_REPORTS: "reports.generate_own",
  MANAGE_STAFF: "staff.manage",
  MANAGE_DAILY_CODES: "daily_codes.manage",
  APPROVE_CORRECTIONS: "corrections.approve",
  VIEW_ATTENDANCE_EXCEPTIONS: "attendance_exceptions.view",
  VIEW_CENTRE_STAFF: "staff.view_centre",
  VIEW_CENTRE_ATTENDANCE: "attendance.view_centre",
  VIEW_OWN_PROFILE: "profile.view_own",
  RECORD_OWN_ATTENDANCE: "attendance.record_own",
  VIEW_OWN_ATTENDANCE: "attendance.view_own",
  SUBMIT_OWN_CORRECTIONS: "corrections.submit_own",
} as const;

export type AppPermission =
  (typeof APP_PERMISSIONS)[keyof typeof APP_PERMISSIONS];

export const APP_PERMISSION_LABELS: Record<AppPermission, string> = {
  "users.manage": "Manage user profiles",
  "roles.manage": "Assign application roles",
  "centres.manage": "Manage centres",
  "schedules.manage": "Manage work schedules",
  "settings.manage": "Manage system settings",
  "attendance.view_all": "View all attendance",
  "attendance.correct": "Correct attendance",
  "audit_logs.view": "View audit logs",
  "reports.generate": "Generate reports",
  "reports.generate_own": "Export your own attendance reports",
  "staff.manage": "Manage staff records",
  "daily_codes.manage": "Manage daily access codes",
  "corrections.approve": "Approve attendance corrections",
  "attendance_exceptions.view": "View attendance exceptions",
  "staff.view_centre": "View staff assigned to your centre",
  "attendance.view_centre": "View attendance for your centre",
  "profile.view_own": "View your own profile",
  "attendance.record_own": "Record your own attendance",
  "attendance.view_own": "View your own attendance history",
  "corrections.submit_own": "Submit attendance correction requests",
};

const ROLE_PERMISSIONS: Record<AppRole, readonly AppPermission[]> = {
  SUPER_ADMIN: Object.values(APP_PERMISSIONS),
  HR_MANAGER: [
    APP_PERMISSIONS.VIEW_OWN_PROFILE,
    APP_PERMISSIONS.MANAGE_STAFF,
    APP_PERMISSIONS.VIEW_ALL_ATTENDANCE,
    APP_PERMISSIONS.MANAGE_DAILY_CODES,
    APP_PERMISSIONS.MANAGE_SCHEDULES,
    APP_PERMISSIONS.APPROVE_CORRECTIONS,
    APP_PERMISSIONS.GENERATE_REPORTS,
    APP_PERMISSIONS.VIEW_ATTENDANCE_EXCEPTIONS,
    APP_PERMISSIONS.VIEW_AUDIT_LOGS,
  ],
  CENTRE_MANAGER: [
    APP_PERMISSIONS.VIEW_OWN_PROFILE,
    APP_PERMISSIONS.VIEW_CENTRE_STAFF,
    APP_PERMISSIONS.VIEW_CENTRE_ATTENDANCE,
    APP_PERMISSIONS.APPROVE_CORRECTIONS,
  ],
  STAFF: [
    APP_PERMISSIONS.VIEW_OWN_PROFILE,
    APP_PERMISSIONS.RECORD_OWN_ATTENDANCE,
    APP_PERMISSIONS.VIEW_OWN_ATTENDANCE,
    APP_PERMISSIONS.GENERATE_OWN_REPORTS,
    APP_PERMISSIONS.SUBMIT_OWN_CORRECTIONS,
  ],
};

export function hasPermission(
  role: AppRole,
  permission: AppPermission,
): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function getRolePermissions(role: AppRole): readonly AppPermission[] {
  return ROLE_PERMISSIONS[role];
}
