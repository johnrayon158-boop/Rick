import type { HTMLAttributes, TableHTMLAttributes, ThHTMLAttributes } from "react";

export function Table({
  children,
  className = "",
  "aria-label": ariaLabel,
}: TableHTMLAttributes<HTMLTableElement>) {
  return (
    <div
      aria-label={ariaLabel}
      className="w-full overflow-x-auto rounded-xl border border-line"
      role="region"
      tabIndex={0}
    >
      <table className={`w-full min-w-[32rem] border-collapse text-left text-sm ${className}`}>
        {children}
      </table>
    </div>
  );
}

export function TableHead({
  children,
  className = "",
  ...props
}: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={`bg-jwl-sky/35 px-4 py-3 font-bold text-jwl-dark-green ${className}`}
      scope="col"
      {...props}
    >
      {children}
    </th>
  );
}

export function TableCell({
  children,
  className = "",
  ...props
}: HTMLAttributes<HTMLTableCellElement>) {
  return (
    <td
      className={`border-t border-line px-4 py-3 text-foreground ${className}`}
      {...props}
    >
      {children}
    </td>
  );
}
