export const APP_ROLES = [
  "SUPER_ADMIN",
  "HR_MANAGER",
  "CENTRE_MANAGER",
  "STAFF",
] as const;

export type AppRole = (typeof APP_ROLES)[number];

export const APP_ROLE_LABELS: Record<AppRole, string> = {
  SUPER_ADMIN: "Super administrator",
  HR_MANAGER: "HR manager",
  CENTRE_MANAGER: "Centre manager",
  STAFF: "Staff",
};
