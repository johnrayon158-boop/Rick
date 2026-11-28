import { Suspense, type ReactNode } from "react";
import { AppHeader } from "@/components/layout/app-header";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { APP_PERMISSIONS } from "@/lib/auth/permissions";
import { requirePermission } from "@/lib/auth/authorization";

async function DailyCodesShell({ children }: { children: ReactNode }) {
  const user = await requirePermission(APP_PERMISSIONS.MANAGE_DAILY_CODES);

  return (
    <div className="min-h-screen bg-background lg:flex">
      <AppSidebar role={user.role} section="daily-codes" />
      <div className="min-w-0 flex-1">
        <AppHeader
          fullName={user.profile.full_name}
          role={user.role}
          section="daily-codes"
        />
        <main className="px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="mx-auto max-w-7xl">{children}</div>
        </main>
      </div>
    </div>
  );
}

export default function DailyCodesLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <main
          aria-live="polite"
          className="min-h-screen bg-background px-4 py-10 text-muted"
        >
          <p className="mx-auto max-w-7xl">Loading daily access codes...</p>
        </main>
      }
    >
      <DailyCodesShell>{children}</DailyCodesShell>
    </Suspense>
  );
}
