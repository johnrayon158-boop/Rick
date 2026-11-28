import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAttendanceReportExport } from "@/services/attendance-report-exports";
import type { AttendanceReportData } from "@/types/attendance-report";
import type { AttendanceReportFilters } from "@/validators/reports";

vi.mock("server-only", () => ({}));

const filters: AttendanceReportFilters = {
  reportType: "individual_staff",
  dateFrom: "2026-11-28",
  dateTo: "2026-11-28",
  staffId: "40000000-0000-4000-8000-000000000001",
  centreId: "",
  departmentId: "",
  status: "all",
};

const report: AttendanceReportData = {
  row_count: 1,
  rows: [
    {
      staff_id: "40000000-0000-4000-8000-000000000001",
      full_name: '=HYPERLINK("https://example.invalid")',
      employee_number: "JWL-001",
      work_date: "2026-11-28",
      department_id: "30000000-0000-4000-8000-000000000001",
      department_name: "Operations",
      centre_id: "30000000-0000-4000-8000-000000000002",
      centre_name: "North",
      time_zone: "UTC",
      arrival_at: "2026-11-28T08:00:00Z",
      break_times: [],
      return_times: [],
      checkout_at: "2026-11-28T16:00:00Z",
      worked_minutes: 480,
      break_minutes: 0,
      expected_minutes: 480,
      late_minutes: 0,
      early_departure_minutes: 0,
      overtime_minutes: 0,
      attendance_status: "On time",
      missing_checkout: false,
    },
  ],
  staff_options: [],
  centres: [],
  departments: [],
};

describe("attendance report exports", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("generates a valid XLSX after the UUID dependency update", async () => {
    const exported = await createAttendanceReportExport(report, filters, "xlsx");

    expect(exported.contentType).toContain(
      "application/vnd.openxmlformats-officedocument",
    );
    expect(exported.extension).toBe("xlsx");
    expect(String.fromCharCode(...exported.body.slice(0, 2))).toBe("PK");
  });

  it("escapes formula-like content in CSV output", async () => {
    const exported = await createAttendanceReportExport(report, filters, "csv");
    const csv = new TextDecoder().decode(exported.body);

    expect(exported.contentType).toContain("text/csv");
    expect(csv).toContain(
      `"'=HYPERLINK(""https://example.invalid"")"`,
    );
  });
});
