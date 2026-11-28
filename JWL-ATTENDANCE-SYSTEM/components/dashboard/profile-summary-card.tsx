import type { CurrentUserContext } from "@/lib/supabase/auth";
import { Alert } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";

export function ProfileSummaryCard({
  profile,
  staff,
}: Pick<CurrentUserContext, "profile" | "staff">) {
  return (
    <Card id="profile">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle>Your staff profile</CardTitle>
            <CardDescription>
              Your directory information and current employment status.
            </CardDescription>
          </div>
          {staff && <StatusBadge status={staff.employment_status} />}
        </div>
      </CardHeader>
      <CardContent>
        {staff ? (
          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-jwl-sky/25 p-4">
              <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                Employee number
              </dt>
              <dd className="mt-1.5 font-semibold text-jwl-dark-green">
                {staff.employee_number}
              </dd>
            </div>
            <div className="rounded-xl bg-jwl-sky/25 p-4">
              <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                Job title
              </dt>
              <dd className="mt-1.5 font-semibold text-jwl-dark-green">
                {staff.job_title}
              </dd>
            </div>
            <div className="rounded-xl bg-jwl-sky/25 p-4">
              <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                Department
              </dt>
              <dd className="mt-1.5 font-semibold text-jwl-dark-green">
                {staff.department.name}
              </dd>
            </div>
            <div className="rounded-xl bg-jwl-sky/25 p-4">
              <dt className="text-xs font-bold uppercase tracking-wide text-muted">
                Centre
              </dt>
              <dd className="mt-1.5 font-semibold text-jwl-dark-green">
                {staff.centre.name}
              </dd>
            </div>
          </dl>
        ) : (
          <Alert tone="warning" title="Staff profile not assigned">
            Your account is authenticated, but a staff profile has not been
            assigned yet. Contact your JWL administrator.
          </Alert>
        )}
        <p className="mt-4 text-xs text-muted">
          Profile name: {profile.full_name}
        </p>
      </CardContent>
    </Card>
  );
}
