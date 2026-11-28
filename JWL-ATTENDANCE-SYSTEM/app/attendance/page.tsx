import { randomUUID } from "node:crypto";
import { StaffAttendanceDashboard } from "@/components/attendance/staff-attendance-dashboard";
import { getOwnAttendanceHistory } from "@/services/attendance";
import { z } from "zod";

interface AttendancePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AttendancePage({
  searchParams,
}: AttendancePageProps) {
  const params = await searchParams;
  const codeValue = typeof params.code === "string" ? params.code : "";
  const initialCode = z.string().min(8).max(64).safeParse(codeValue);
  const history = await getOwnAttendanceHistory();

  return (
    <StaffAttendanceDashboard
      availableEvents={history.availableEvents}
      currentDate={history.currentDate}
      dayStatus={history.dayStatus}
      initialCode={initialCode.success ? initialCode.data : ""}
      initialNow={new Date().toISOString()}
      initialRequestId={randomUUID()}
      locationOutsideBehavior={history.locationOutsideBehavior}
      locationVerificationEnabled={history.locationVerificationEnabled}
      staffId={history.staffId}
      staffIsActive={history.staffIsActive}
      staffName={history.staffName}
      timeZone={history.timeZone}
      todayEvents={history.todayEvents}
    />
  );
}
