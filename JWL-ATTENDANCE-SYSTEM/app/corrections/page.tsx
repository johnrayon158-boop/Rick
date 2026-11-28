import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { CorrectionWorkspace } from "@/components/corrections/correction-workspace";
import { APP_PERMISSIONS, hasPermission } from "@/lib/auth/permissions";
import { requireUserContext } from "@/lib/supabase/auth";
import { getAttendanceCorrectionWorkspace } from "@/services/attendance-corrections";

async function AttendanceCorrectionsContent() {
  const user = await requireUserContext();
  const canAccessCorrections =
    hasPermission(user.role, APP_PERMISSIONS.SUBMIT_OWN_CORRECTIONS) ||
    hasPermission(user.role, APP_PERMISSIONS.APPROVE_CORRECTIONS);

  if (!canAccessCorrections) {
    redirect("/dashboard");
  }

  const workspace = await getAttendanceCorrectionWorkspace(user);

  return (
    <div className="min-h-screen bg-background lg:flex">
      <AppSidebar role={user.role} section="corrections" />
      <div className="min-w-0 flex-1">
        <AppHeader
          fullName={user.profile.full_name}
          role={user.role}
          section="corrections"
        />
        <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <CorrectionWorkspace {...workspace} />
        </main>
      </div>
    </div>
  );
}

export default function AttendanceCorrectionsPage() {
  return (
    <Suspense
      fallback={
        <main
          aria-live="polite"
          className="min-h-screen bg-background px-4 py-10 text-muted"
        >
          <p className="mx-auto max-w-5xl">Loading correction requests...</p>
        </main>
      }
    >
      <AttendanceCorrectionsContent />
    </Suspense>
  );
}
