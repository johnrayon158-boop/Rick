import { Suspense } from "react";
import { LogoutButton } from "@/components/auth/logout-button";
import { getRolePermissions, APP_PERMISSION_LABELS } from "@/lib/auth/permissions";
import { requireUserContext } from "@/lib/supabase/auth";
import { APP_ROLE_LABELS } from "@/types/auth";

async function DashboardContent() {
  const user = await requireUserContext();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900">
      <div className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-start justify-between gap-6 border-b border-slate-200 pb-6">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.18em] text-indigo-700">
              JWL Attendance
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight">
              Welcome, {user.profile.full_name}
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Signed in as {APP_ROLE_LABELS[user.role]}.
            </p>
          </div>
          <LogoutButton />
        </header>

        <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold">Your staff profile</h2>
          {user.staff ? (
            <dl className="mt-5 grid gap-5 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-slate-500">Employee number</dt>
                <dd className="mt-1 font-medium">{user.staff.employee_number}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Job title</dt>
                <dd className="mt-1 font-medium">{user.staff.job_title}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Department</dt>
                <dd className="mt-1 font-medium">{user.staff.department.name}</dd>
              </div>
              <div>
                <dt className="text-sm text-slate-500">Centre</dt>
                <dd className="mt-1 font-medium">{user.staff.centre.name}</dd>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Your account is authenticated, but a staff profile has not been
              assigned yet. Contact your JWL administrator.
            </p>
          )}
        </section>

        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold">Your granted permissions</h2>
          <ul className="mt-4 grid gap-3 text-sm text-slate-700 sm:grid-cols-2">
            {getRolePermissions(user.role).map((permission) => (
              <li className="flex items-start gap-2" key={permission}>
                <span aria-hidden="true" className="font-bold text-indigo-700">
                  &bull;
                </span>
                {APP_PERMISSION_LABELS[permission]}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-600">
          Loading your account...
        </main>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
