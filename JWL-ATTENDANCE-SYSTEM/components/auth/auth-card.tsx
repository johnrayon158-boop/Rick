import type { ReactNode } from "react";
import { JwlLogo } from "@/components/brand/jwl-logo";

interface AuthCardProps {
  title: string;
  description: string;
  children: ReactNode;
}

export function AuthCard({ title, description, children }: AuthCardProps) {
  return (
    <section className="mx-auto w-full max-w-md rounded-3xl border border-line bg-white p-6 shadow-xl shadow-jwl-dark-green/10 sm:p-8">
      <div className="flex justify-center">
        <JwlLogo href="/login" />
      </div>
      <h1 className="mt-8 text-2xl font-bold tracking-tight text-jwl-dark-green">
        {title}
      </h1>
      <p className="mt-2 text-sm leading-6 text-muted">{description}</p>
      <div className="mt-7">{children}</div>
    </section>
  );
}
