import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  getStaffDirectory,
  getStaffSelectOptions,
} from "@/services/staff-management";
import { StaffDirectoryTable } from "@/components/staff/staff-directory-table";
import { StaffFilters } from "@/components/staff/staff-filters";
import { staffStatusSchema } from "@/validators/staff";
import { z } from "zod";

interface StaffDirectoryPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function StaffDirectoryPage({
  searchParams,
}: StaffDirectoryPageProps) {
  const params = await searchParams;
  const rawSearch = typeof params.q === "string" ? params.q.trim() : "";
  const search = rawSearch.slice(0, 100);
  const parsedStatus = staffStatusSchema
    .or(z.literal("terminated"))
    .safeParse(typeof params.status === "string" ? params.status : "");
  const departmentId = z
    .uuid()
    .safeParse(typeof params.department === "string" ? params.department : "");
  const centreId = z
    .uuid()
    .safeParse(typeof params.centre === "string" ? params.centre : "");
  const pageNumber = Number(typeof params.page === "string" ? params.page : "1");
  const page = Number.isSafeInteger(pageNumber)
    ? Math.max(1, Math.min(10_000, pageNumber))
    : 1;
  const filters = {
    search,
    status: parsedStatus.success ? parsedStatus.data : "",
    departmentId: departmentId.success ? departmentId.data : "",
    centreId: centreId.success ? centreId.data : "",
    page,
  };
  const [directory, options] = await Promise.all([
    getStaffDirectory(filters),
    getStaffSelectOptions(),
  ]);
  const pageCount = Math.max(1, Math.ceil(directory.count / directory.pageSize));

  function pageHref(targetPage: number) {
    const query = new URLSearchParams();
    if (filters.search) query.set("q", filters.search);
    if (filters.status) query.set("status", filters.status);
    if (filters.departmentId) query.set("department", filters.departmentId);
    if (filters.centreId) query.set("centre", filters.centreId);
    query.set("page", String(targetPage));
    return `/staff?${query.toString()}`;
  }

  if (directory.count > 0 && page > pageCount) {
    redirect(pageHref(pageCount));
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-jwl-green">
            People administration
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-jwl-dark-green">
            Staff management
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Manage staff accounts, assignments, schedules, and attendance.
          </p>
        </div>
        <Link href="/staff/new">
          <Button>Add staff</Button>
        </Link>
      </header>

      <StaffFilters
        centres={options.centres}
        centreId={filters.centreId}
        departments={options.departments}
        departmentId={filters.departmentId}
        search={filters.search}
        status={filters.status}
      />

      <Card className="p-0">
        <CardContent className="p-4 sm:p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">
              <span className="font-bold text-jwl-dark-green">
                {directory.count}
              </span>{" "}
              staff member{directory.count === 1 ? "" : "s"}
            </p>
            <p className="text-xs text-muted">
              Page {directory.page} of {pageCount}
            </p>
          </div>
          <StaffDirectoryTable staff={directory.staff} />
          {pageCount > 1 && (
            <nav
              aria-label="Staff directory pages"
              className="mt-4 flex justify-end gap-2"
            >
              <Link
                aria-disabled={page <= 1}
                className={`inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm font-semibold ${
                  page <= 1
                    ? "pointer-events-none text-muted/50"
                    : "text-jwl-dark-green hover:bg-jwl-sky/30"
                }`}
                href={pageHref(page - 1)}
              >
                Previous
              </Link>
              <Link
                aria-disabled={page >= pageCount}
                className={`inline-flex min-h-10 items-center rounded-xl border border-line px-3 text-sm font-semibold ${
                  page >= pageCount
                    ? "pointer-events-none text-muted/50"
                    : "text-jwl-dark-green hover:bg-jwl-sky/30"
                }`}
                href={pageHref(page + 1)}
              >
                Next
              </Link>
            </nav>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
