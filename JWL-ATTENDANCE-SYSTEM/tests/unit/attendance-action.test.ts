import { beforeEach, describe, expect, it, vi } from "vitest";
import { recordAttendanceAction } from "@/app/attendance/actions";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));

const previousState = {
  requestId: "90000000-0000-4000-8000-000000000001",
};
const attendanceEventId = "50000000-0000-4000-8000-000000000003";

function attendanceForm(overrides: Record<string, string> = {}) {
  const formData = new FormData();
  formData.set("accessCode", " today-code ");
  formData.set("eventType", "check_in");
  formData.set("requestId", previousState.requestId);
  for (const [name, value] of Object.entries(overrides)) {
    formData.set(name, value);
  }
  return formData;
}

function useRpcResponse(response: {
  data: unknown;
  error: { code: string; message: string } | null;
}) {
  const rpc = vi.fn().mockResolvedValue(response);
  mocks.createClient.mockResolvedValue({ rpc });
  return rpc;
}

describe("attendance Server Action API contract", () => {
  beforeEach(() => {
    mocks.createClient.mockReset();
    mocks.revalidatePath.mockReset();
  });

  it("rejects malformed input before calling Supabase", async () => {
    const result = await recordAttendanceAction(
      previousState,
      attendanceForm({
        accessCode: "short",
        eventType: "delete_event",
        latitude: "91",
      }),
    );

    expect(result).toEqual({
      error: "Enter the current access code and choose an event.",
      requestId: previousState.requestId,
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("sends a validated event to the server RPC and rotates the retry identifier", async () => {
    const rpc = useRpcResponse({
      data: [{ event_id: attendanceEventId, location_status: null }],
      error: null,
    });

    const result = await recordAttendanceAction(
      previousState,
      attendanceForm({
        latitude: "-1.2864",
        longitude: "36.8172",
        accuracyMeters: "12",
      }),
    );

    expect(rpc).toHaveBeenCalledWith("record_attendance_event_with_location", {
      p_access_code: "today-code",
      p_event_type: "check_in",
      p_request_id: previousState.requestId,
      p_latitude: -1.2864,
      p_longitude: 36.8172,
      p_accuracy_meters: 12,
    });
    expect(result.success).toBe("Attendance recorded successfully.");
    expect(result.requestId).not.toBe(previousState.requestId);
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/attendance");
  });

  it("returns a clear invalid/expired-code message when the RPC returns no event", async () => {
    useRpcResponse({
      data: [{ event_id: null, location_status: null }],
      error: null,
    });

    const result = await recordAttendanceAction(
      previousState,
      attendanceForm(),
    );

    expect(result.error).toMatch(/invalid, expired, or temporarily rate-limited/);
    expect(result.requestId).toBe(previousState.requestId);
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("maps state, idempotency, and location errors to user-facing responses", async () => {
    useRpcResponse({
      data: null,
      error: {
        code: "23514",
        message: "You are already on a break.",
      },
    });
    const transition = await recordAttendanceAction(
      previousState,
      attendanceForm(),
    );
    expect(transition.error).toBe("You are already on a break.");

    useRpcResponse({
      data: null,
      error: {
        code: "23505",
        message: "duplicate request identifier",
      },
    });
    const duplicate = await recordAttendanceAction(
      previousState,
      attendanceForm(),
    );
    expect(duplicate.error).toMatch(/already used for another action/);

    useRpcResponse({
      data: null,
      error: {
        code: "P0001",
        message: "Location verification: location is outside the workplace.",
      },
    });
    const location = await recordAttendanceAction(
      previousState,
      attendanceForm(),
    );
    expect(location.error).toBe("location is outside the workplace.");
  });

  it("rejects malformed Supabase response payloads instead of failing open", async () => {
    useRpcResponse({ data: { event_id: attendanceEventId }, error: null });

    await expect(
      recordAttendanceAction(previousState, attendanceForm()),
    ).rejects.toThrow("Supabase returned invalid attendance event data.");
  });
});
