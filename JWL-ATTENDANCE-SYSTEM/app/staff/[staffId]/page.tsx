import Link from "next/link";
import { notFound } from "next/navigation";
import { StaffAdminActions } from "@/components/staff/staff-admin-actions";
import { StaffAttendancePanel } from "@/components/staff/staff-attendance-panel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  getStaffAttendance,
  getStaffForEditor,
} from "@/services/staff-management";
import { z } from "zod";

export default async function StaffDetailPage({
  params,
}: {
  params: Promise<{ staffId: string }>;
}) {
  const { staffId } = await params;
  const id = z.uuid().safeParse(staffId);
  if (!id.success) notFound();

  const [staff, attendance] = await Promise.all([
    getStaffForEditor(id.data),
    getStaffAttendance(id.data),
  ]);
  if (!staff) notFound();

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-4">
          <Link href="/staff">
            <Button aria-label="Back to staff directory" variant="outline">
              <span aria-hidden="true">&larr;</span>
            </Button>
          </Link>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
              Staff record
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="text-3xl font-bold tracking-tight text-jwl-dark-green">
                {staff.profile.full_name}
              </h1>
              <StatusBadge status={staff.employment_status} />
            </div>
            <p className="mt-2 text-sm text-muted">
              {staff.job_title} · {staff.employee_number}
            </p>
          </div>
        </div>
        {staff.employment_status !== "terminated" && (
          <Link href={`/staff/${staff.id}/edit`}>
            <Button variant="outline">Edit staff</Button>
          </Link>
        )}
      </header>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(18rem,0.7fr)]">
        <Card>
          <CardHeader>
            <CardTitle>Staff information</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                  Work email
                </dt>
                <dd className="mt-1 break-all font-medium text-jwl-dark-green">
                  {staff.email || "Not set"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                  Phone
                </dt>
                <dd className="mt-1 font-medium text-jwl-dark-green">
                  {staff.profile.phone || "Not set"}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                  Department
                </dt>
                <dd className="mt-1 font-medium text-jwl-dark-green">
                  {staff.department.name}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                  Centre
                </dt>
                <dd className="mt-1 font-medium text-jwl-dark-green">
                  {staff.centre.name}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                  Started
                </dt>
                <dd className="mt-1 font-medium text-jwl-dark-green">
                  {new Date(`${staff.hired_on}T12:00:00`).toLocaleDateString()}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                  Scheduled days
                </dt>
                <dd className="mt-1 font-medium text-jwl-dark-green">
                  {
                    staff.schedules.filter(
                      (schedule) =>
                        schedule.effective_from <= staff.scheduleEffectiveFrom &&
                        (!schedule.effective_to ||
                          staff.scheduleEffectiveFrom < schedule.effective_to),
                    ).length
                  }{" "}
                  per week
                </dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Account actions</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-4 text-sm leading-6 text-muted">
              Password reset links are sent by Supabase Auth. Staff members set
              their own passwords; administrators cannot view or set them.
            </p>
            <StaffAdminActions
              employmentStatus={staff.employment_status}
              staffId={staff.id}
            />
          </CardContent>
        </Card>
      </div>

      <StaffAttendancePanel attendance={attendance} />
    </div>
  );
}
