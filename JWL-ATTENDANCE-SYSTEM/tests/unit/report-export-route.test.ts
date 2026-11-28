import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/reports/export/route";

const mocks = vi.hoisted(() => ({
  getCurrentUserContext: vi.fn(),
  createAttendanceReportExport: vi.fn(),
  getAttendanceReport: vi.fn(),
  recordAuditEvent: vi.fn(),
}));

vi.mock("@/lib/supabase/auth", () => ({
  getCurrentUserContext: mocks.getCurrentUserContext,
}));

vi.mock("@/services/attendance-report-exports", () => ({
  createAttendanceReportExport: mocks.createAttendanceReportExport,
}));

vi.mock("@/services/attendance-reports", () => ({
  getAttendanceReport: mocks.getAttendanceReport,
}));

vi.mock("@/services/audit-logging", () => ({
  recordAuditEvent: mocks.recordAuditEvent,
}));

const staffId = "40000000-0000-4000-8000-000000000001";
const otherStaffId = "40000000-0000-4000-8000-000000000002";
const profileId = "10000000-0000-4000-8000-000000000004";

function staffContext() {
  return {
    profile: {
      id: profileId,
      role_id: "20000000-0000-4000-8000-000000000001",
      full_name: "Test Staff",
      phone: null,
      avatar_storage_path: null,
    },
    role: "STAFF" as const,
    staff: {
      id: staffId,
      employee_number: "JWL-001",
      job_title: "Officer",
      employment_status: "active" as const,
      department_id: "30000000-0000-4000-8000-000000000001",
      centre_id: "30000000-0000-4000-8000-000000000002",
      department: { code: "OPS", name: "Operations" },
      centre: { code: "NORTH", name: "North", timezone: "UTC" },
    },
  };
}

function reportRequest(query: string) {
  return new NextRequest(
    `http://localhost/api/reports/export?${query}`,
  );
}

describe("attendance report export Route Handler", () => {
  beforeEach(() => {
    mocks.getCurrentUserContext.mockReset();
    mocks.createAttendanceReportExport.mockReset();
    mocks.getAttendanceReport.mockReset();
    mocks.recordAuditEvent.mockReset().mockResolvedValue(undefined);
  });

  it("requires authentication and validates export format", async () => {
    mocks.getCurrentUserContext.mockResolvedValue(null);
    const unauthenticated = await GET(
      reportRequest("format=csv&type=daily&from=2026-11-28&to=2026-11-28"),
    );
    expect(unauthenticated.status).toBe(401);

    mocks.getCurrentUserContext.mockResolvedValue(staffContext());
    const invalidFormat = await GET(
      reportRequest("format=exe&type=daily&from=2026-11-28&to=2026-11-28"),
    );
    expect(invalidFormat.status).toBe(400);
    expect(mocks.getAttendanceReport).not.toHaveBeenCalled();
  });

  it("denies STAFF exports of another employee before querying the report", async () => {
    mocks.getCurrentUserContext.mockResolvedValue(staffContext());

    const response = await GET(
      reportRequest(
        `format=csv&type=individual_staff&from=2026-11-28&to=2026-11-28&staff=${otherStaffId}`,
      ),
    );

    expect(response.status).toBe(403);
    expect(mocks.getAttendanceReport).not.toHaveBeenCalled();
    expect(mocks.createAttendanceReportExport).not.toHaveBeenCalled();
  });

  it("exports only the current staff member's report and writes an audit event", async () => {
    mocks.getCurrentUserContext.mockResolvedValue(staffContext());
    mocks.getAttendanceReport.mockResolvedValue({
      row_count: 1,
      rows: [{ staff_id: staffId }],
    });
    mocks.createAttendanceReportExport.mockResolvedValue({
      body: new TextEncoder().encode("staff report"),
      contentType: "text/csv",
      extension: "csv",
    });

    const response = await GET(
      reportRequest(
        `format=csv&type=individual_staff&from=2026-11-28&to=2026-11-28&staff=${staffId}`,
      ),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(mocks.getAttendanceReport).toHaveBeenCalledWith(
      expect.objectContaining({
        reportType: "individual_staff",
        staffId,
        centreId: "30000000-0000-4000-8000-000000000002",
        departmentId: "30000000-0000-4000-8000-000000000001",
      }),
    );
    expect(mocks.recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "report_exported",
        actorProfileId: profileId,
      }),
    );
    expect(await response.text()).toBe("staff report");
  });
});
