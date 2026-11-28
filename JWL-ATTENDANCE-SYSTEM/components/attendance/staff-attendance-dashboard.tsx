"use client";

import Image from "next/image";
import { useActionState, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import {
  type AttendanceEventType,
} from "@/types/attendance";
import {
  recordAttendanceAction,
  type AttendanceActionState,
} from "@/app/attendance/actions";
import type { OwnAttendanceEvent } from "@/services/attendance";

interface StaffAttendanceDashboardProps {
  staffName: string;
  staffId: string | null;
  staffIsActive: boolean;
  timeZone: string;
  currentDate: string;
  initialNow: string;
  dayStatus: "in_progress" | "complete" | "review_required" | "excused" | null;
  locationVerificationEnabled: boolean;
  locationOutsideBehavior: "prevent" | "flag";
  availableEvents: AttendanceEventType[];
  todayEvents: OwnAttendanceEvent[];
  initialCode: string;
  initialRequestId: string;
}

function getAttendanceStatus({
  staffIsActive,
  dayStatus,
  todayEvents,
}: Pick<
  StaffAttendanceDashboardProps,
  "staffIsActive" | "dayStatus" | "todayEvents"
>): string {
  if (!staffIsActive) return "Unavailable";
  if (dayStatus === "review_required") return "Needs review";
  if (dayStatus === "excused") return "Excused";
  if (dayStatus === "complete") return "Completed";

  switch (todayEvents.at(-1)?.event_type) {
    case "check_in":
    case "break_end":
      return "Working";
    case "break_start":
      return "On break";
    case "check_out":
      return "Completed";
    default:
      return "Not started";
  }
}

function calculateDailySeconds(
  events: OwnAttendanceEvent[],
  now: number,
): { worked: number; onBreak: number } {
  let worked = 0;
  let onBreak = 0;
  let activePeriod: { kind: "work" | "break"; startedAt: number } | null = null;

  for (const event of events) {
    const occurredAt = new Date(event.occurred_at).getTime();

    switch (event.event_type) {
      case "check_in":
        activePeriod = { kind: "work", startedAt: occurredAt };
        break;
      case "break_start":
        if (activePeriod?.kind === "work") {
          worked += Math.max(0, occurredAt - activePeriod.startedAt) / 1000;
        }
        activePeriod = { kind: "break", startedAt: occurredAt };
        break;
      case "break_end":
        if (activePeriod?.kind === "break") {
          onBreak += Math.max(0, occurredAt - activePeriod.startedAt) / 1000;
        }
        activePeriod = { kind: "work", startedAt: occurredAt };
        break;
      case "check_out":
        if (activePeriod?.kind === "work") {
          worked += Math.max(0, occurredAt - activePeriod.startedAt) / 1000;
        }
        activePeriod = null;
        break;
    }
  }

  if (activePeriod) {
    const elapsed = Math.max(0, now - activePeriod.startedAt) / 1000;
    if (activePeriod.kind === "work") worked += elapsed;
    else onBreak += elapsed;
  }

  return { worked, onBreak };
}

function formatDuration(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${hours}h ${minutes.toString().padStart(2, "0")}m`;
}

function formatWorkDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function formatEventTime(value: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

function getEventDescription(eventType: AttendanceEventType): string {
  switch (eventType) {
    case "check_in":
      return "Started work";
    case "break_start":
      return "Started break";
    case "break_end":
      return "Returned to work";
    case "check_out":
      return "Ended work";
  }
}

function getActionLabel(eventType: AttendanceEventType): string {
  switch (eventType) {
    case "check_in":
      return "START WORK";
    case "break_start":
      return "START BREAK";
    case "break_end":
      return "RETURN TO WORK";
    case "check_out":
      return "END WORK";
  }
}

export function StaffAttendanceDashboard({
  staffName,
  staffId,
  staffIsActive,
  timeZone,
  currentDate,
  initialNow,
  dayStatus,
  locationVerificationEnabled,
  locationOutsideBehavior,
  availableEvents,
  todayEvents,
  initialCode,
  initialRequestId,
}: StaffAttendanceDashboardProps) {
  const [now, setNow] = useState(() => Date.parse(initialNow));
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [state, formAction, isPending] = useActionState(
    recordAttendanceAction,
    { requestId: initialRequestId } satisfies AttendanceActionState,
  );
  const status = getAttendanceStatus({
    staffIsActive,
    dayStatus,
    todayEvents,
  });
  const totals = calculateDailySeconds(todayEvents, now);
  const isComplete = status === "Completed";
  const noAvailableActions = availableEvents.length === 0;
  const isSubmitting = isPending || isLocating;

  function handleAttendanceSubmit(event: FormEvent<HTMLFormElement>) {
    if (!locationVerificationEnabled) return;

    event.preventDefault();
    if (isSubmitting) return;

    const formData = new FormData(event.currentTarget);
    setLocationError(null);
    setIsLocating(true);

    const submitWithoutLocation = () => {
      setIsLocating(false);
      if (locationOutsideBehavior === "flag") {
        formAction(formData);
      } else {
        setLocationError(
          "Location permission is required to record attendance. Allow location access and try again.",
        );
      }
    };

    if (!navigator.geolocation) {
      submitWithoutLocation();
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        formData.set("latitude", String(position.coords.latitude));
        formData.set("longitude", String(position.coords.longitude));
        formData.set("accuracyMeters", String(position.coords.accuracy));
        setIsLocating(false);
        formAction(formData);
      },
      submitWithoutLocation,
      { enableHighAccuracy: true, maximumAge: 0, timeout: 10_000 },
    );
  }

  useEffect(() => {
    const serverTime = Date.parse(initialNow);
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      setNow(serverTime + performance.now() - startedAt);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [initialNow]);

  const timeLabel = new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZone,
  }).format(now);

  return (
    <div className="mx-auto max-w-xl space-y-4 pb-8">
      <header className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-white px-4 py-3 shadow-sm">
        <Image
          alt="Jesuit Worldwide Learning"
          className="h-auto w-28 object-contain sm:w-32"
          height={154}
          priority
          src="/jwl-logo.jpeg"
          width={247}
        />
        <div className="text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Current time
          </p>
          <p
            aria-label={`Current time ${timeLabel}`}
            className="mt-1 whitespace-nowrap text-xl font-bold tabular-nums text-jwl-dark-green"
          >
            {timeLabel}
          </p>
        </div>
      </header>

      <section
        aria-labelledby="attendance-dashboard-title"
        className="rounded-3xl bg-jwl-green p-5 text-white shadow-lg shadow-jwl-dark-green/15 sm:p-6"
      >
        <p className="text-sm font-semibold text-jwl-gold">
          {formatWorkDate(currentDate)}
        </p>
        <h1
          className="mt-2 text-2xl font-bold tracking-tight"
          id="attendance-dashboard-title"
        >
          Hello, {staffName}
        </h1>
        <p className="mt-1 text-sm text-white/85">
          Staff ID: {staffId ?? "Not assigned"}
        </p>

        <div className="mt-5 flex items-center justify-between gap-3">
          <span className="text-sm font-medium text-white/85">
            Attendance status
          </span>
          <span className="rounded-full bg-white px-3 py-1 text-sm font-bold text-jwl-dark-green">
            {status}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div className="rounded-2xl bg-white/10 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/75">
              Worked today
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums">
              {formatDuration(totals.worked)}
            </p>
          </div>
          <div className="rounded-2xl bg-white/10 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/75">
              Break time
            </p>
            <p className="mt-1 text-2xl font-bold tabular-nums">
              {formatDuration(totals.onBreak)}
            </p>
          </div>
        </div>
      </section>

      <Card>
        <CardTitle>Record attendance</CardTitle>
        <p className="mt-1 text-sm text-muted">
          Enter today&apos;s access code, then choose your next action.
        </p>

        <form
          action={formAction}
          className="mt-4 space-y-3"
          onSubmit={handleAttendanceSubmit}
        >
          <input name="requestId" type="hidden" value={state.requestId} />
          {locationVerificationEnabled && (
            <p className="rounded-xl border border-jwl-gold/50 bg-jwl-gold/15 px-4 py-3 text-sm leading-5 text-jwl-dark-green">
              Workplace location verification is enabled. Your device will ask
              for location access when you submit. Your coordinates are checked
              for this action and are not stored.
              {locationOutsideBehavior === "flag"
                ? " If location cannot be verified or is outside the workplace area, the event will be flagged for HR."
                : " Attendance is recorded only when your location can be verified inside the workplace area."}
            </p>
          )}
          <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
            Daily access code
            <input
              autoCapitalize="characters"
              autoComplete="one-time-code"
              className="min-h-12 w-full rounded-xl border border-line bg-white px-4 font-mono text-lg tracking-widest text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20 disabled:bg-slate-50"
              defaultValue={initialCode}
              disabled={!staffIsActive || noAvailableActions}
              inputMode="text"
              maxLength={64}
              name="accessCode"
              required={!noAvailableActions && staffIsActive}
              spellCheck={false}
              type="text"
            />
          </label>

          {availableEvents.length > 0 ? (
            <div className="space-y-2 pt-1">
              {availableEvents.map((eventType, index) => (
                <Button
                  className={`w-full font-extrabold tracking-wide ${index === 0 ? "min-h-16 text-lg" : "min-h-12"}`}
                  disabled={isSubmitting || !staffIsActive}
                  key={eventType}
                  name="eventType"
                  size={index === 0 ? "lg" : "md"}
                  type="submit"
                  value={eventType}
                  variant={index === 0 ? "primary" : "outline"}
                >
                  {isLocating
                    ? "CHECKING LOCATION..."
                    : isPending
                      ? "RECORDING..."
                      : getActionLabel(eventType)}
                </Button>
              ))}
            </div>
          ) : (
            <Button
              className="min-h-14 w-full font-extrabold tracking-wide"
              disabled
              size="lg"
              type="button"
              variant="secondary"
            >
              {isComplete
                ? "ATTENDANCE COMPLETED"
                : staffIsActive
                  ? "CONTACT YOUR MANAGER"
                  : "ATTENDANCE UNAVAILABLE"}
            </Button>
          )}

          {state.error && (
            <p
              aria-live="polite"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {state.error}
            </p>
          )}
          {locationError && (
            <p
              aria-live="polite"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {locationError}
            </p>
          )}
          {state.success && (
            <p
              aria-live="polite"
              className="rounded-xl border border-jwl-green/20 bg-jwl-green/5 px-4 py-3 text-sm text-jwl-dark-green"
            >
              {state.success}
            </p>
          )}
        </form>
      </Card>

      <Card>
        <CardTitle>Today&apos;s timeline</CardTitle>
        {todayEvents.length === 0 ? (
          <p className="mt-3 text-sm text-muted">
            Your attendance events will appear here after you start work.
          </p>
        ) : (
          <ol
            aria-label="Today's attendance events"
            className="mt-4 divide-y divide-line"
          >
            {todayEvents.map((event) => (
              <li
                className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                key={event.id}
              >
                <span className="font-semibold text-jwl-dark-green">
                  {getEventDescription(event.event_type)}
                </span>
                <time
                  className="shrink-0 text-sm font-medium tabular-nums text-muted"
                  dateTime={event.occurred_at}
                >
                  {formatEventTime(event.occurred_at, timeZone)}
                </time>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
