import Link from "next/link";
import type { ReactNode } from "react";

interface AuthCardProps {
  title: string;
  description: string;
  children: ReactNode;
}

export function AuthCard({ title, description, children }: AuthCardProps) {
  return (
    <section className="w-full max-w-md rounded-2xl border border-white/10 bg-white p-8 text-slate-900 shadow-2xl shadow-black/20">
      <Link
        className="text-sm font-bold uppercase tracking-[0.18em] text-indigo-700"
        href="/"
      >
        JWL Attendance
      </Link>
      <h1 className="mt-8 text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="mt-2 text-sm leading-6 text-slate-600">{description}</p>
      <div className="mt-7">{children}</div>
    </section>
  );
}
