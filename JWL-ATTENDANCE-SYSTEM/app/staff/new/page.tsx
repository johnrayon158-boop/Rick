import Link from "next/link";
import { StaffForm } from "@/components/staff/staff-form";
import { Button } from "@/components/ui/button";
import {
  getScheduleEffectiveFrom,
  getStaffSelectOptions,
} from "@/services/staff-management";

export default async function NewStaffPage() {
  const options = await getStaffSelectOptions();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="flex items-start gap-4">
        <Link href="/staff">
          <Button aria-label="Back to staff management" variant="outline">
            <span aria-hidden="true">&larr;</span>
          </Button>
        </Link>
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
            Staff management
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-jwl-dark-green">
            Add staff member
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Supabase will email an account invitation so the staff member can
            choose their password.
          </p>
        </div>
      </header>
      <StaffForm
        centres={options.centres}
        departments={options.departments}
        effectiveFrom={getScheduleEffectiveFrom()}
        staff={null}
      />
    </div>
  );
}
