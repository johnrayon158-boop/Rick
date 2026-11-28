import { describe, expect, it } from "vitest";
import { hasPermission, APP_PERMISSIONS } from "@/lib/auth/permissions";
import { getSafeRedirectPath } from "@/lib/auth/redirect";
import { getDateInTimeZone } from "@/lib/time-zone";
import { loginSchema, resetPasswordSchema } from "@/validators/auth";
import { attendanceReportFiltersSchema } from "@/validators/reports";

describe("authentication and authorization validation", () => {
  it("accepts valid login input and rejects missing or malformed credentials", () => {
    expect(
      loginSchema.safeParse({
        email: "staff@example.test",
        password: "work-password",
      }).success,
    ).toBe(true);
    expect(
      loginSchema.safeParse({ email: "not-an-email", password: "" }).success,
    ).toBe(false);
  });

  it("requires matching, sufficiently long password reset values", () => {
    expect(
      resetPasswordSchema.safeParse({
        password: "secure-password",
        confirmPassword: "secure-password",
      }).success,
    ).toBe(true);
    expect(
      resetPasswordSchema.safeParse({
        password: "short",
        confirmPassword: "different",
      }).success,
    ).toBe(false);
  });

  it("allows only same-origin local redirect paths", () => {
    expect(getSafeRedirectPath("/attendance?code=TODAY")).toBe(
      "/attendance?code=TODAY",
    );
    expect(getSafeRedirectPath("//evil.example")).toBe("/dashboard");
    expect(getSafeRedirectPath("https://evil.example")).toBe("/dashboard");
    expect(getSafeRedirectPath("/\\evil.example")).toBe("/dashboard");
  });

  it("enforces role-specific application permissions", () => {
    expect(
      hasPermission("STAFF", APP_PERMISSIONS.VIEW_OWN_ATTENDANCE),
    ).toBe(true);
    expect(
      hasPermission("STAFF", APP_PERMISSIONS.VIEW_ALL_ATTENDANCE),
    ).toBe(false);
    expect(
      hasPermission("CENTRE_MANAGER", APP_PERMISSIONS.VIEW_CENTRE_ATTENDANCE),
    ).toBe(true);
    expect(
      hasPermission("CENTRE_MANAGER", APP_PERMISSIONS.VIEW_ALL_ATTENDANCE),
    ).toBe(false);
    expect(
      hasPermission("HR_MANAGER", APP_PERMISSIONS.GENERATE_REPORTS),
    ).toBe(true);
    expect(
      hasPermission("SUPER_ADMIN", APP_PERMISSIONS.MANAGE_SETTINGS),
    ).toBe(true);
  });
});

describe("report filters and centre-local dates", () => {
  const validFilters = {
    reportType: "weekly" as const,
    dateFrom: "2026-11-23",
    dateTo: "2026-11-29",
    staffId: "",
    centreId: "",
    departmentId: "",
    status: "all" as const,
  };

  it("accepts a valid weekly range and rejects overlong or reversed ranges", () => {
    expect(attendanceReportFiltersSchema.safeParse(validFilters).success).toBe(
      true,
    );
    expect(
      attendanceReportFiltersSchema.safeParse({
        ...validFilters,
        dateTo: "2026-11-30",
      }).success,
    ).toBe(false);
    expect(
      attendanceReportFiltersSchema.safeParse({
        ...validFilters,
        dateFrom: "2026-11-30",
      }).success,
    ).toBe(false);
  });

  it("requires staff selection for individual reports", () => {
    expect(
      attendanceReportFiltersSchema.safeParse({
        ...validFilters,
        reportType: "individual_staff",
      }).success,
    ).toBe(false);
  });

  it("calculates dates in the configured centre timezone", () => {
    const instant = new Date("2026-11-28T23:30:00.000Z");
    expect(getDateInTimeZone("Pacific/Kiritimati", 0, instant)).toBe(
      "2026-11-29",
    );
    expect(getDateInTimeZone("America/Adak", 0, instant)).toBe("2026-11-28");
  });
});
