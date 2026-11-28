type Status =
  | "active"
  | "on_leave"
  | "inactive"
  | "terminated"
  | "pending"
  | "approved"
  | "rejected"
  | "complete"
  | "in_progress"
  | "review_required"
  | "excused"
  | "granted";

const statusStyles: Record<Status, string> = {
  active: "bg-jwl-green/10 text-jwl-dark-green ring-jwl-green/20",
  on_leave: "bg-jwl-sky/50 text-jwl-dark-green ring-jwl-sky",
  inactive: "bg-slate-100 text-slate-700 ring-slate-200",
  terminated: "bg-red-50 text-red-800 ring-red-200",
  pending: "bg-jwl-gold/25 text-jwl-dark-green ring-jwl-gold/60",
  approved: "bg-jwl-green/10 text-jwl-dark-green ring-jwl-green/20",
  rejected: "bg-red-50 text-red-800 ring-red-200",
  complete: "bg-jwl-green/10 text-jwl-dark-green ring-jwl-green/20",
  in_progress: "bg-jwl-sky/50 text-jwl-dark-green ring-jwl-sky",
  review_required: "bg-jwl-gold/25 text-jwl-dark-green ring-jwl-gold/60",
  excused: "bg-slate-100 text-slate-700 ring-slate-200",
  granted: "bg-jwl-green/10 text-jwl-dark-green ring-jwl-green/20",
};

export function StatusBadge({
  status,
  children,
}: {
  status: Status;
  children?: string;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold capitalize ring-1 ring-inset ${statusStyles[status]}`}
    >
      {children ?? status.replaceAll("_", " ")}
    </span>
  );
}
