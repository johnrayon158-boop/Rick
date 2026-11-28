import { notFound } from "next/navigation";
import { StaffForm } from "@/components/staff/staff-form";
import { Button } from "@/components/ui/button";
import {
  getScheduleEffectiveFrom,
  getStaffForEditor,
  getStaffSelectOptions,
} from "@/services/staff-management";
import Link from "next/link";
import { z } from "zod";

export default async function EditStaffPage({
  params,
}: {
  params: Promise<{ staffId: string }>;
}) {
  const { staffId } = await params;
  const id = z.uuid().safeParse(staffId);
  if (!id.success) notFound();

  const [staff, options] = await Promise.all([
    getStaffForEditor(id.data),
    getStaffSelectOptions(),
  ]);
  if (!staff) notFound();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-start gap-4">
        <Link href={`/staff/${staff.id}`}>
          <Button aria-label="Back to staff profile" variant="outline">
            <span aria-hidden="true">&larr;</span>
          </Button>
        </Link>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
            Staff management
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-jwl-dark-green">
            Edit {staff.profile.full_name}
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Updates to staff, profile, and schedule records are recorded in the
            audit log.
          </p>
        </div>
      </header>
      <StaffForm
        centres={options.centres}
        departments={options.departments}
        effectiveFrom={staff.scheduleEffectiveFrom || getScheduleEffectiveFrom(1)}
        staff={staff}
      />
    </div>
  );
}
