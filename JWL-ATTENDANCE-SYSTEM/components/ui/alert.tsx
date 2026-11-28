import type { HTMLAttributes, ReactNode } from "react";

type AlertTone = "info" | "success" | "warning" | "error";

interface AlertProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  title?: string;
  tone?: AlertTone;
}

const tones: Record<AlertTone, string> = {
  info: "border-jwl-sky bg-jwl-sky/30 text-jwl-dark-green",
  success: "border-jwl-green/25 bg-jwl-green/10 text-jwl-dark-green",
  warning: "border-jwl-gold bg-jwl-gold/20 text-jwl-dark-green",
  error: "border-red-200 bg-red-50 text-red-900",
};

export function Alert({
  children,
  className = "",
  title,
  tone = "info",
  ...props
}: AlertProps) {
  const role = tone === "error" || tone === "warning" ? "alert" : "status";

  return (
    <div
      className={`rounded-xl border px-4 py-3 text-sm leading-6 ${tones[tone]} ${className}`}
      role={role}
      {...props}
    >
      {title && <p className="mb-1 font-bold">{title}</p>}
      {children}
    </div>
  );
}
