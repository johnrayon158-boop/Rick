"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import {
  reviewAttendanceCorrectionAction,
  submitAttendanceCorrectionAction,
  type CorrectionActionState,
} from "@/app/corrections/actions";
import {
  ATTENDANCE_EVENT_LABELS,
  ATTENDANCE_EVENT_TYPES,
} from "@/types/attendance";
import type {
  AttendanceCorrectionWorkspace,
} from "@/types/attendance-correction";

const initialActionState: CorrectionActionState = {};

function formatWorkDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en", {
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, day)));
}

function formatTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
    timeZone,
  }).format(new Date(value));
}

function correctionActionLabel(action: "insert" | "update" | "void") {
  switch (action) {
    case "insert":
      return "Missed attendance event";
    case "update":
      return "Correct recorded event";
    case "void":
      return "Void event";
  }
}

function statusLabel(status: "pending" | "approved" | "rejected") {
  switch (status) {
    case "pending":
      return "Pending review";
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
  }
}

export function CorrectionWorkspace({
  canSubmit,
  canReview,
  timeZone,
  days,
  events,
  requests,
}: AttendanceCorrectionWorkspace) {
  const [requestState, requestAction, isRequestPending] = useActionState(
    submitAttendanceCorrectionAction,
    initialActionState,
  );
  const [reviewState, reviewAction, isReviewPending] = useActionState(
    reviewAttendanceCorrectionAction,
    initialActionState,
  );
  const [attendanceDayId, setAttendanceDayId] = useState(days[0]?.id ?? "");
  const [attendanceEventId, setAttendanceEventId] = useState("");
  const [requestedDate, setRequestedDate] = useState(
    days[0]?.work_date ?? "",
  );
  const selectedEvents = events.filter(
    (event) => event.attendance_day_id === attendanceDayId,
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="rounded-3xl bg-jwl-green p-6 text-white shadow-lg shadow-jwl-dark-green/15 sm:p-8">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-jwl-gold">
          Attendance support
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Correction requests
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-white/85">
          Request a correction when an attendance action was missed or recorded
          incorrectly. Official attendance events are never edited by this
          workflow.
        </p>
      </header>

      {canSubmit && (
        <Card>
          <CardTitle>Submit a correction request</CardTitle>
          <CardDescription>
            Choose the attendance day and requested event time in your centre&apos;s
            local timezone ({timeZone}).
          </CardDescription>

          {days.length === 0 ? (
            <p className="mt-4 rounded-xl border border-jwl-gold/60 bg-jwl-gold/15 p-4 text-sm text-jwl-dark-green">
              No attendance days are available for correction. Contact HR if
              you need help.
            </p>
          ) : (
            <form action={requestAction} className="mt-5 grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                Attendance day
                <select
                  className="min-h-12 rounded-xl border border-line bg-white px-3 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  name="attendanceDayId"
                  onChange={(event) => {
                    const selectedDay = days.find(
                      (day) => day.id === event.target.value,
                    );
                    setAttendanceDayId(event.target.value);
                    setAttendanceEventId("");
                    setRequestedDate(selectedDay?.work_date ?? "");
                  }}
                  required
                  value={attendanceDayId}
                >
                  {days.map((day) => (
                    <option key={day.id} value={day.id}>
                      {formatWorkDate(day.work_date)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                Original event, if one was recorded
                <select
                  className="min-h-12 rounded-xl border border-line bg-white px-3 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  name="attendanceEventId"
                  onChange={(event) =>
                    setAttendanceEventId(event.target.value)
                  }
                  value={attendanceEventId}
                >
                  <option value="">No original event — report a missed step</option>
                  {selectedEvents.map((event) => (
                    <option key={event.id} value={event.id}>
                      {ATTENDANCE_EVENT_LABELS[event.event_type]} ·{" "}
                      {formatTime(event.occurred_at, timeZone)}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                Requested event
                <select
                  className="min-h-12 rounded-xl border border-line bg-white px-3 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  name="eventType"
                  required
                >
                  {ATTENDANCE_EVENT_TYPES.map((eventType) => (
                    <option key={eventType} value={eventType}>
                      {ATTENDANCE_EVENT_LABELS[eventType]}
                    </option>
                  ))}
                </select>
              </label>

              <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                Requested date
                <input
                  className="min-h-12 rounded-xl border border-line bg-white px-3 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  max={days[0]?.work_date}
                  name="requestedDate"
                  onChange={(event) => setRequestedDate(event.target.value)}
                  required
                  type="date"
                  value={requestedDate}
                />
              </label>

              <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                Requested local time
                <input
                  className="min-h-12 rounded-xl border border-line bg-white px-3 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  name="requestedTime"
                  required
                  type="time"
                />
              </label>

              <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green sm:col-span-2">
                Reason
                <input
                  className="min-h-12 rounded-xl border border-line bg-white px-3 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  maxLength={500}
                  minLength={3}
                  name="reason"
                  placeholder="For example: I forgot to check out"
                  required
                />
              </label>

              <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green sm:col-span-2">
                Supporting explanation
                <textarea
                  className="min-h-28 rounded-xl border border-line bg-white px-3 py-3 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                  maxLength={2000}
                  minLength={10}
                  name="supportingExplanation"
                  placeholder="Explain what happened and provide any relevant context."
                  required
                  rows={4}
                />
              </label>

              <div className="sm:col-span-2">
                <Button
                  className="w-full sm:w-auto"
                  disabled={isRequestPending}
                  type="submit"
                >
                  {isRequestPending ? "Submitting..." : "Submit for review"}
                </Button>
              </div>
            </form>
          )}

          {requestState.error && (
            <p
              aria-live="polite"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {requestState.error}
            </p>
          )}
          {requestState.success && (
            <p
              aria-live="polite"
              className="mt-4 rounded-xl border border-jwl-green/20 bg-jwl-green/5 px-4 py-3 text-sm text-jwl-dark-green"
            >
              {requestState.success}
            </p>
          )}
        </Card>
      )}

      <section aria-labelledby="correction-list-title">
        <div className="mb-4">
          <h2
            className="text-xl font-bold tracking-tight text-jwl-dark-green"
            id="correction-list-title"
          >
            {canReview ? "Pending review" : "Your requests"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {canReview
              ? "Review requests within your authorized HR or centre scope."
              : "Track each request and any decision from your manager."}
          </p>
        </div>

        {reviewState.error && (
          <p
            aria-live="polite"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            {reviewState.error}
          </p>
        )}
        {reviewState.success && (
          <p
            aria-live="polite"
            className="mb-4 rounded-xl border border-jwl-green/20 bg-jwl-green/5 px-4 py-3 text-sm text-jwl-dark-green"
          >
            {reviewState.success}
          </p>
        )}

        {requests.length === 0 ? (
          <Card>
            <p className="text-sm text-muted">
              {canReview
                ? "There are no correction requests awaiting your review."
                : "You have not submitted any correction requests."}
            </p>
          </Card>
        ) : (
          <div className="space-y-4">
            {requests.map((request) => (
              <Card key={request.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-bold text-jwl-dark-green">
                      {correctionActionLabel(request.action)}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {request.requester_name} · {request.employee_number} ·{" "}
                      {formatWorkDate(request.work_date)}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-3 py-1 text-xs font-bold ${
                      request.status === "approved"
                        ? "bg-jwl-green/10 text-jwl-dark-green"
                        : request.status === "rejected"
                          ? "bg-red-50 text-red-800"
                          : "bg-jwl-gold/20 text-jwl-dark-green"
                    }`}
                  >
                    {statusLabel(request.status)}
                  </span>
                </div>

                <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <dt className="font-semibold text-muted">
                      Original event
                    </dt>
                    <dd className="mt-1 text-ink">
                      {request.original_event_type &&
                      request.original_occurred_at
                        ? `${ATTENDANCE_EVENT_LABELS[request.original_event_type]} · ${formatTime(request.original_occurred_at, timeZone)}`
                        : "No existing event"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold text-muted">
                      Requested correction
                    </dt>
                    <dd className="mt-1 text-ink">
                      {request.proposed_event_type &&
                      request.proposed_occurred_at
                        ? `${ATTENDANCE_EVENT_LABELS[request.proposed_event_type]} · ${formatTime(request.proposed_occurred_at, timeZone)}`
                        : "No replacement event"}
                    </dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="font-semibold text-muted">Reason</dt>
                    <dd className="mt-1 text-ink">{request.reason}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="font-semibold text-muted">
                      Supporting explanation
                    </dt>
                    <dd className="mt-1 whitespace-pre-wrap text-ink">
                      {request.supporting_explanation}
                    </dd>
                  </div>
                </dl>

                {request.reviewed_at && (
                  <div className="mt-4 rounded-xl bg-slate-50 p-3 text-sm">
                    <p className="font-semibold text-jwl-dark-green">
                      Reviewed
                      {request.reviewer_name
                        ? ` by ${request.reviewer_name}`
                        : ""}
                      {" · "}
                      {formatTime(request.reviewed_at, timeZone)}
                    </p>
                    {request.reviewer_comment && (
                      <p className="mt-1 whitespace-pre-wrap text-muted">
                        {request.reviewer_comment}
                      </p>
                    )}
                  </div>
                )}

                {canReview && request.status === "pending" && (
                  <form
                    action={reviewAction}
                    className="mt-5 border-t border-line pt-4"
                  >
                    <input
                      name="correctionId"
                      type="hidden"
                      value={request.id}
                    />
                    <label className="grid gap-2 text-sm font-semibold text-jwl-dark-green">
                      Reviewer comment (optional)
                      <textarea
                        className="min-h-20 rounded-xl border border-line bg-white px-3 py-2 text-ink focus:border-jwl-green focus:outline-none focus:ring-2 focus:ring-jwl-green/20"
                        maxLength={2000}
                        name="reviewerComment"
                        rows={3}
                      />
                    </label>
                    <div className="mt-3 flex flex-wrap gap-3">
                      <Button
                        disabled={isReviewPending}
                        name="decision"
                        type="submit"
                        value="approved"
                      >
                        {isReviewPending ? "Saving..." : "Approve"}
                      </Button>
                      <Button
                        disabled={isReviewPending}
                        name="decision"
                        type="submit"
                        value="rejected"
                        variant="outline"
                      >
                        {isReviewPending ? "Saving..." : "Reject"}
                      </Button>
                    </div>
                  </form>
                )}
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
