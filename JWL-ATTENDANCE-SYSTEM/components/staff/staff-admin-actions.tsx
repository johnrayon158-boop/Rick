"use client";

import { useActionState } from "react";
import {
  requestPasswordResetAction,
  setStaffStatusAction,
} from "@/app/staff/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

interface StaffAdminActionsProps {
  staffId: string;
  employmentStatus: "active" | "inactive" | "on_leave" | "terminated";
}

function ActionFeedback({
  error,
  success,
}: {
  error?: string;
  success?: string;
}) {
  if (error) return <Alert tone="error">{error}</Alert>;
  if (success) return <Alert tone="success">{success}</Alert>;
  return null;
}

export function StaffAdminActions({
  staffId,
  employmentStatus,
}: StaffAdminActionsProps) {
  const [statusState, statusAction, statusPending] = useActionState(
    setStaffStatusAction,
    {},
  );
  const [resetState, resetAction, resetPending] = useActionState(
    requestPasswordResetAction,
    {},
  );
  const nextStatus =
    employmentStatus === "active" ? "inactive" : "active";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-3">
        {employmentStatus !== "terminated" && (
          <form action={statusAction}>
            <input name="staffId" type="hidden" value={staffId} />
            <input
              name="employmentStatus"
              type="hidden"
              value={nextStatus}
            />
            <Button
              disabled={statusPending}
              type="submit"
              variant={nextStatus === "inactive" ? "outline" : "secondary"}
            >
              {statusPending
                ? "Updating..."
                : nextStatus === "active"
                  ? "Activate staff"
                  : "Deactivate staff"}
            </Button>
          </form>
        )}
        <form action={resetAction}>
          <input name="staffId" type="hidden" value={staffId} />
          <Button disabled={resetPending} type="submit" variant="outline">
            {resetPending ? "Sending..." : "Send password reset"}
          </Button>
        </form>
      </div>
      <ActionFeedback
        error={statusState.error}
        success={statusState.success}
      />
      <ActionFeedback error={resetState.error} success={resetState.success} />
    </div>
  );
}
