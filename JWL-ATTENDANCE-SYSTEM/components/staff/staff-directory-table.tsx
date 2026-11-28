import Link from "next/link";
import { StatusBadge } from "@/components/ui/status-badge";
import {
  Table,
  TableCell,
  TableHead,
} from "@/components/ui/table";
import type { StaffDirectoryItem } from "@/types/staff";

export function StaffDirectoryTable({
  staff,
}: {
  staff: StaffDirectoryItem[];
}) {
  if (staff.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-line bg-white px-6 py-12 text-center">
        <h2 className="font-bold text-jwl-dark-green">No staff found</h2>
        <p className="mt-2 text-sm text-muted">
          Try changing the filters or add a new staff member.
        </p>
      </div>
    );
  }

  return (
    <Table aria-label="Staff directory">
      <thead>
        <tr>
          <TableHead>Staff member</TableHead>
          <TableHead>Staff ID</TableHead>
          <TableHead>Department</TableHead>
          <TableHead>Centre</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </tr>
      </thead>
      <tbody>
        {staff.map((member) => (
          <tr className="bg-white transition-colors hover:bg-jwl-sky/10" key={member.id}>
            <TableCell>
              <Link
                className="font-bold text-jwl-dark-green underline-offset-4 hover:underline"
                href={`/staff/${member.id}`}
              >
                {member.profile.full_name}
              </Link>
              <p className="mt-1 text-xs text-muted">{member.job_title}</p>
            </TableCell>
            <TableCell className="font-mono text-xs">
              {member.employee_number}
            </TableCell>
            <TableCell>{member.department.name}</TableCell>
            <TableCell>{member.centre.name}</TableCell>
            <TableCell>
              <StatusBadge status={member.employment_status} />
            </TableCell>
            <TableCell>
              <Link
                className="font-semibold text-jwl-green hover:text-jwl-dark-green"
                href={`/staff/${member.id}`}
              >
                View
              </Link>
            </TableCell>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
