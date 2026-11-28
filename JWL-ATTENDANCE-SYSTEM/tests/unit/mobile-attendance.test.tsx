import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttendanceActionState } from "@/app/attendance/actions";
import { StaffAttendanceDashboard } from "@/components/attendance/staff-attendance-dashboard";

const mocks = vi.hoisted(() => ({
  recordAttendanceAction: vi.fn(),
}));

vi.mock("@/app/attendance/actions", () => ({
  recordAttendanceAction: mocks.recordAttendanceAction,
}));

afterEach(cleanup);

describe("staff mobile attendance workflow", () => {
  beforeEach(() => {
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 390,
    });
    mocks.recordAttendanceAction.mockReset();
    mocks.recordAttendanceAction.mockResolvedValue({
      success: "Attendance recorded successfully.",
      requestId: "90000000-0000-4000-8000-000000000002",
    } satisfies AttendanceActionState);
  });

  it("lets a logged-in staff member submit the daily code and start work on a phone-sized viewport", async () => {
    render(
      <StaffAttendanceDashboard
        availableEvents={["check_in"]}
        currentDate="2026-11-28"
        dayStatus={null}
        initialCode="JWL-DAY-CODE"
        initialNow="2026-11-28T08:00:00.000Z"
        initialRequestId="90000000-0000-4000-8000-000000000001"
        locationOutsideBehavior="prevent"
        locationVerificationEnabled={false}
        staffId="JWL-001"
        staffIsActive
        staffName="Test Staff"
        timeZone="UTC"
        todayEvents={[]}
      />,
    );

    const code = screen.getByLabelText("Daily access code") as HTMLInputElement;
    expect(code.value).toBe("JWL-DAY-CODE");
    expect(code.className).toContain("min-h-12");
    expect(code.className).toContain("w-full");
    expect(screen.getByText("Not started")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "START WORK" }));
    });
    await waitFor(() => {
      expect(mocks.recordAttendanceAction).toHaveBeenCalledTimes(1);
    });

    const submittedForm = mocks.recordAttendanceAction.mock.calls[0][1] as FormData;
    expect(submittedForm.get("accessCode")).toBe("JWL-DAY-CODE");
    expect(submittedForm.get("eventType")).toBe("check_in");
  });

  it("keeps the next attendance action full-width and touch-sized", () => {
    render(
      <StaffAttendanceDashboard
        availableEvents={["break_start", "check_out"]}
        currentDate="2026-11-28"
        dayStatus="in_progress"
        initialCode="JWL-DAY-CODE"
        initialNow="2026-11-28T12:00:00.000Z"
        initialRequestId="90000000-0000-4000-8000-000000000001"
        locationOutsideBehavior="prevent"
        locationVerificationEnabled={false}
        staffId="JWL-001"
        staffIsActive
        staffName="Test Staff"
        timeZone="UTC"
        todayEvents={[
          {
            id: "50000000-0000-4000-8000-000000000003",
            attendance_day_id: "50000000-0000-4000-8000-000000000001",
            event_type: "break_end",
            occurred_at: "2026-11-28T11:00:00.000Z",
            created_at: "2026-11-28T11:00:00.000Z",
          },
        ]}
      />,
    );

    const startBreak = screen.getByRole("button", { name: "START BREAK" });
    expect(startBreak.className).toContain("w-full");
    expect(startBreak.className).toContain("min-h-16");
    expect(screen.getByRole("button", { name: "END WORK" })).toBeTruthy();
    expect(window.innerWidth).toBe(390);
  });
});
