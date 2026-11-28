"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveStaffAction } from "@/app/staff/actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldError, TextInput } from "@/components/ui/input";
import { Table, TableHead } from "@/components/ui/table";
import { getDateInTimeZone } from "@/lib/time-zone";
import type { StaffEditorRecord } from "@/services/staff-management";
import type {
  StaffCentreOption,
  StaffScheduleRecord,
  StaffSelectOption,
} from "@/types/staff";
import type { StaffEmploymentStatus } from "@/validators/staff";

const dayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const selectClassName =
  "mt-2 block min-h-12 w-full rounded-xl border border-line bg-white px-3.5 py-3 text-base text-foreground outline-none focus:border-jwl-green focus:ring-4 focus:ring-jwl-sky/50";

function activeScheduleForDay(
  schedules: StaffScheduleRecord[],
  dayOfWeek: number,
  effectiveFrom: string,
) {
  return schedules.find(
    (schedule) =>
      schedule.day_of_week === dayOfWeek &&
      schedule.effective_from <= effectiveFrom &&
      (!schedule.effective_to || effectiveFrom < schedule.effective_to),
  );
}

interface StaffFormProps {
  staff: StaffEditorRecord | null;
  departments: StaffSelectOption[];
  centres: StaffCentreOption[];
  effectiveFrom: string;
}

export function StaffForm({
  staff,
  departments,
  centres,
  effectiveFrom,
}: StaffFormProps) {
  const [state, formAction, isPending] = useActionState(saveStaffAction, {});
  const initialSchedules = dayNames.map((_, dayOfWeek) =>
    activeScheduleForDay(staff?.schedules ?? [], dayOfWeek, effectiveFrom),
  );
  const [enabledDays, setEnabledDays] = useState(
    initialSchedules.map((schedule) => Boolean(schedule)),
  );
  const [selectedDepartmentId, setSelectedDepartmentId] = useState(
    staff?.department.id ?? "",
  );
  const [selectedCentreId, setSelectedCentreId] = useState(
    staff?.centre.id ?? "",
  );
  const [effectiveDate, setEffectiveDate] = useState(effectiveFrom);
  const [minimumEffectiveDate, setMinimumEffectiveDate] =
    useState(effectiveFrom);
  const [effectiveDateChanged, setEffectiveDateChanged] = useState(false);
  const selectedDepartment = departments.find(
    (option) => option.id === selectedDepartmentId,
  );
  const selectedCentre = centres.find(
    (option) => option.id === selectedCentreId,
  );
  const departmentOptions = departments.filter(
    (option) => option.is_active || option.id === staff?.department.id,
  );
  const centreOptions = centres.filter(
    (option) => option.is_active || option.id === staff?.centre.id,
  );

  return (
    <form action={formAction} className="space-y-6">
      {staff && <input name="staffId" type="hidden" value={staff.id} />}

      {state.error && <Alert tone="error">{state.error}</Alert>}

      {!staff && (
        <Card>
          <CardHeader>
            <CardTitle>Account details</CardTitle>
          </CardHeader>
          <CardContent>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="email"
            >
              Work email
            </label>
            <TextInput
              autoComplete="email"
              id="email"
              maxLength={254}
              name="email"
              required
              type="email"
              aria-invalid={Boolean(state.fieldErrors?.email)}
            />
            {state.fieldErrors?.email && (
              <FieldError>{state.fieldErrors.email}</FieldError>
            )}
            <p className="mt-2 text-sm leading-6 text-muted">
              Supabase Auth sends an invitation so the staff member can set
              their own password.
            </p>
          </CardContent>
        </Card>
      )}

      {staff && (
        <Card>
          <CardHeader>
            <CardTitle>Account details</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-semibold text-jwl-dark-green">
              Work email
            </p>
            <p className="mt-2 break-all text-sm text-muted">{staff.email}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Staff information</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-5 sm:grid-cols-2">
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="fullName"
            >
              Full name
            </label>
            <TextInput
              autoComplete="name"
              defaultValue={staff?.profile.full_name ?? ""}
              id="fullName"
              maxLength={200}
              name="fullName"
              required
              aria-invalid={Boolean(state.fieldErrors?.fullName)}
            />
            {state.fieldErrors?.fullName && (
              <FieldError>{state.fieldErrors.fullName}</FieldError>
            )}
          </div>
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="phone"
            >
              Phone number
            </label>
            <TextInput
              autoComplete="tel"
              defaultValue={staff?.profile.phone ?? ""}
              id="phone"
              maxLength={40}
              name="phone"
              type="tel"
            />
          </div>
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="employeeNumber"
            >
              Staff ID
            </label>
            <TextInput
              defaultValue={staff?.employee_number ?? ""}
              id="employeeNumber"
              maxLength={80}
              name="employeeNumber"
              required
              aria-invalid={Boolean(state.fieldErrors?.employeeNumber)}
            />
            {state.fieldErrors?.employeeNumber && (
              <FieldError>{state.fieldErrors.employeeNumber}</FieldError>
            )}
          </div>
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="jobTitle"
            >
              Job title
            </label>
            <TextInput
              defaultValue={staff?.job_title ?? ""}
              id="jobTitle"
              maxLength={120}
              name="jobTitle"
              required
              aria-invalid={Boolean(state.fieldErrors?.jobTitle)}
            />
            {state.fieldErrors?.jobTitle && (
              <FieldError>{state.fieldErrors.jobTitle}</FieldError>
            )}
          </div>
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="departmentId"
            >
              Department
            </label>
            <select
              className={selectClassName}
              defaultValue={staff?.department.id ?? ""}
              id="departmentId"
              name="departmentId"
              onChange={(event) => setSelectedDepartmentId(event.target.value)}
              required
            >
              <option disabled value="">
                Select a department
              </option>
              {departmentOptions.map((option) => (
                <option disabled={!option.is_active} key={option.id} value={option.id}>
                  {option.name}{option.is_active ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="centreId"
            >
              Centre
            </label>
            <select
              className={selectClassName}
              defaultValue={staff?.centre.id ?? ""}
              id="centreId"
              name="centreId"
              onChange={(event) => {
                const centreId = event.target.value;
                setSelectedCentreId(centreId);
                const centre = centres.find(
                  (option) => option.id === centreId,
                );
                if (centre) {
                  const localEffectiveDate = getDateInTimeZone(
                    centre.timezone,
                    staff ? 1 : 0,
                  );
                  setMinimumEffectiveDate(localEffectiveDate);
                  if (!effectiveDateChanged) {
                    setEffectiveDate(localEffectiveDate);
                  }
                }
              }}
              required
            >
              <option disabled value="">
                Select a centre
              </option>
              {centreOptions.map((option) => (
                <option disabled={!option.is_active} key={option.id} value={option.id}>
                  {option.name}{option.is_active ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="employmentStatus"
            >
              Employment status
            </label>
            <select
              className={selectClassName}
              defaultValue={staff?.employment_status ?? "active"}
              id="employmentStatus"
              name="employmentStatus"
              required
            >
              {(["active", "on_leave", "inactive"] as const satisfies readonly StaffEmploymentStatus[]).map(
                (status) => (
                  <option key={status} value={status}>
                    {status.replaceAll("_", " ")}
                  </option>
                ),
              )}
            </select>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Weekly work schedule</CardTitle>
          <p className="mt-1 text-sm leading-6 text-muted">
            Set an effective date and choose up to one shift for each weekday.
            Schedules apply to {selectedDepartment?.name ?? "the selected department"} at{" "}
            {selectedCentre?.name ?? "the selected centre"}. Times use the centre&apos;s{" "}
            {selectedCentre?.timezone ?? "local"} timezone. Existing schedules
            remain in the audit history.
          </p>
        </CardHeader>
        <CardContent>
          <div className="mb-5 max-w-xs">
            <label
              className="text-sm font-semibold text-jwl-dark-green"
              htmlFor="effectiveFrom"
            >
              Effective from
            </label>
            <TextInput
              onChange={(event) => {
                setEffectiveDate(event.target.value);
                setEffectiveDateChanged(true);
              }}
              value={effectiveDate}
              id="effectiveFrom"
              min={minimumEffectiveDate}
              name="effectiveFrom"
              required
              type="date"
            />
          </div>
          <Table aria-label="Weekly staff work schedule">
            <thead>
              <tr>
                <TableHead>Day</TableHead>
                <TableHead>Scheduled</TableHead>
                <TableHead>Start</TableHead>
                <TableHead>End</TableHead>
                <TableHead>Overnight</TableHead>
                <TableHead>Unpaid break (min)</TableHead>
                <TableHead>Grace (min)</TableHead>
              </tr>
            </thead>
            <tbody>
              {dayNames.map((dayName, dayOfWeek) => {
                const schedule = initialSchedules[dayOfWeek];
                const enabled = enabledDays[dayOfWeek];

                return (
                  <tr key={dayName}>
                    <td className="border-t border-line px-4 py-3 font-semibold text-jwl-dark-green">
                      {dayName}
                    </td>
                    <td className="border-t border-line px-4 py-3">
                      <input
                        aria-label={`${dayName} is scheduled`}
                        checked={enabled}
                        className="h-5 w-5 accent-jwl-green"
                        name={`schedule_${dayOfWeek}_enabled`}
                        onChange={(event) =>
                          setEnabledDays((days) =>
                            days.map((value, index) =>
                              index === dayOfWeek ? event.target.checked : value,
                            ),
                          )
                        }
                        type="checkbox"
                        value="on"
                      />
                    </td>
                    <td className="border-t border-line px-2 py-2">
                      <input
                        aria-label={`${dayName} start time`}
                        className={selectClassName}
                        defaultValue={schedule?.start_time.slice(0, 5) ?? ""}
                        disabled={!enabled}
                        name={`schedule_${dayOfWeek}_start`}
                        type="time"
                      />
                    </td>
                    <td className="border-t border-line px-2 py-2">
                      <input
                        aria-label={`${dayName} end time`}
                        className={selectClassName}
                        defaultValue={schedule?.end_time.slice(0, 5) ?? ""}
                        disabled={!enabled}
                        name={`schedule_${dayOfWeek}_end`}
                        type="time"
                      />
                    </td>
                    <td className="border-t border-line px-4 py-3">
                      <input
                        aria-label={`${dayName} ends the next day`}
                        defaultChecked={schedule?.ends_next_day ?? false}
                        disabled={!enabled}
                        name={`schedule_${dayOfWeek}_overnight`}
                        type="checkbox"
                      />
                    </td>
                    <td className="border-t border-line px-2 py-2">
                      <input
                        aria-label={`${dayName} scheduled unpaid break in minutes`}
                        className={`${selectClassName} min-w-24`}
                        defaultValue={schedule?.unpaid_break_minutes ?? 0}
                        disabled={!enabled}
                        max={720}
                        min={0}
                        name={`schedule_${dayOfWeek}_break`}
                        type="number"
                      />
                    </td>
                    <td className="border-t border-line px-2 py-2">
                      <input
                        aria-label={`${dayName} late arrival grace period in minutes`}
                        className={`${selectClassName} min-w-24`}
                        defaultValue={schedule?.grace_period_minutes ?? 0}
                        disabled={!enabled}
                        max={180}
                        min={0}
                        name={`schedule_${dayOfWeek}_grace`}
                        type="number"
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
          <p className="mt-3 text-xs leading-5 text-muted">
            The unpaid break value is the expected daily break allowance.
            Actual break duration is calculated from recorded break events.
          </p>
        </CardContent>
      </Card>

      <div className="flex flex-wrap gap-3">
        <Button disabled={isPending} type="submit">
          {isPending ? "Saving..." : staff ? "Save changes" : "Invite staff"}
        </Button>
        <Link
          className="inline-flex min-h-11 items-center justify-center rounded-xl px-4 text-sm font-semibold text-jwl-dark-green hover:bg-jwl-sky/35"
          href={staff ? `/staff/${staff.id}` : "/staff"}
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
