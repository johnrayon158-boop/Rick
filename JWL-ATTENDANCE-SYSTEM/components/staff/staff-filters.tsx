"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { StaffSelectOption } from "@/types/staff";

interface StaffFiltersProps {
  search: string;
  status: string;
  departmentId: string;
  centreId: string;
  departments: StaffSelectOption[];
  centres: StaffSelectOption[];
}

const selectClassName =
  "min-h-11 w-full rounded-xl border border-line bg-white px-3 text-sm text-foreground outline-none focus:border-jwl-green focus:ring-4 focus:ring-jwl-sky/50";

export function StaffFilters({
  search,
  status,
  departmentId,
  centreId,
  departments,
  centres,
}: StaffFiltersProps) {
  const [query, setQuery] = useState(search);

  return (
    <form
      action="/staff"
      className="grid gap-3 rounded-2xl border border-line bg-white p-4 shadow-sm md:grid-cols-2 xl:grid-cols-[minmax(14rem,2fr)_1fr_1fr_1fr_auto]"
      method="get"
    >
      <label className="sr-only" htmlFor="staff-search">
        Search staff
      </label>
      <input
        className={selectClassName}
        id="staff-search"
        maxLength={100}
        name="q"
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Search name, staff ID, or job title"
        type="search"
        value={query}
      />
      <label className="sr-only" htmlFor="staff-status">
        Employment status
      </label>
      <select
        className={selectClassName}
        defaultValue={status}
        id="staff-status"
        name="status"
      >
        <option value="">All statuses</option>
        <option value="active">Active</option>
        <option value="on_leave">On leave</option>
        <option value="inactive">Inactive</option>
        <option value="terminated">Terminated</option>
      </select>
      <label className="sr-only" htmlFor="staff-department">
        Department
      </label>
      <select
        className={selectClassName}
        defaultValue={departmentId}
        id="staff-department"
        name="department"
      >
        <option value="">All departments</option>
        {departments.map((department) => (
          <option key={department.id} value={department.id}>
            {department.name}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="staff-centre">
        Centre
      </label>
      <select
        className={selectClassName}
        defaultValue={centreId}
        id="staff-centre"
        name="centre"
      >
        <option value="">All centres</option>
        {centres.map((centre) => (
          <option key={centre.id} value={centre.id}>
            {centre.name}
          </option>
        ))}
      </select>
      <Button className="w-full md:col-span-2 xl:col-span-1" type="submit">
        Apply filters
      </Button>
    </form>
  );
}
