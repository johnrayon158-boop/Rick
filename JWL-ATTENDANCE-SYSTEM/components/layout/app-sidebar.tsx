import Link from "next/link";
import { JwlLogo } from "@/components/brand/jwl-logo";
import type { AppRole } from "@/types/auth";

interface AppSidebarProps {
  role: AppRole;
  section?: "dashboard" | "staff";
}

export function AppSidebar({ role, section = "dashboard" }: AppSidebarProps) {
  const canManageStaff = role === "SUPER_ADMIN" || role === "HR_MANAGER";
  const navigation = [
    { href: "/dashboard#overview", label: "Overview", initial: "O" },
    ...(canManageStaff
      ? [{ href: "/staff", label: "Staff management", initial: "S" }]
      : []),
    { href: "/dashboard#profile", label: "Staff profile", initial: "P" },
    { href: "/dashboard#permissions", label: "Permissions", initial: "A" },
  ];

  return (
    <aside className="hidden min-h-screen w-64 shrink-0 flex-col border-r border-line bg-white px-5 py-7 lg:flex">
      <JwlLogo href="/dashboard" />
      <p className="mb-3 mt-10 px-3 text-xs font-bold uppercase tracking-[0.16em] text-muted">
        Workspace
      </p>
      <nav aria-label="Primary navigation" className="space-y-1">
        {navigation.map((item, index) => (
          <Link
            aria-current={
              (section === "staff" && item.href === "/staff") ||
              (section === "dashboard" && index === 0)
                ? "page"
                : undefined
            }
            className={`flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-semibold transition-colors ${
              (section === "staff" && item.href === "/staff") ||
              (section === "dashboard" && index === 0)
                ? "bg-jwl-green text-white"
                : "text-jwl-dark-green hover:bg-jwl-sky/35"
            }`}
            href={item.href}
            key={item.href}
          >
            <span
              aria-hidden="true"
              className={`grid h-7 w-7 place-items-center rounded-lg text-xs font-bold ${
                ((section === "staff" && item.href === "/staff") ||
                (section === "dashboard" && index === 0))
                  ? "bg-white/15"
                  : "bg-jwl-sky/45"
              }`}
            >
              {item.initial}
            </span>
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto rounded-2xl border border-jwl-gold/60 bg-jwl-gold/15 p-4">
        <p className="text-sm font-bold text-jwl-dark-green">Attendance, together.</p>
        <p className="mt-1 text-xs leading-5 text-muted">
          Keep your staff information up to date with JWL.
        </p>
      </div>
    </aside>
  );
}
