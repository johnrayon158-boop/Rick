BEGIN;

ALTER TABLE public.work_schedules
  ADD COLUMN IF NOT EXISTS department_id uuid,
  ADD COLUMN IF NOT EXISTS grace_period_minutes smallint NOT NULL DEFAULT 0;

UPDATE public.work_schedules AS schedule
SET department_id = staff.department_id
FROM public.staff AS staff
WHERE staff.id = schedule.staff_id
  AND schedule.department_id IS NULL;

CREATE OR REPLACE FUNCTION public.fill_work_schedule_department()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NEW.department_id IS NULL THEN
    SELECT staff.department_id
    INTO NEW.department_id
    FROM public.staff AS staff
    WHERE staff.id = NEW.staff_id;
  END IF;

  IF NEW.department_id IS NULL THEN
    RAISE EXCEPTION 'A work schedule requires a staff department.'
      USING ERRCODE = '23503';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS work_schedules_fill_department
  ON public.work_schedules;
CREATE TRIGGER work_schedules_fill_department
  BEFORE INSERT ON public.work_schedules
  FOR EACH ROW
  EXECUTE FUNCTION public.fill_work_schedule_department();

ALTER TABLE public.work_schedules
  ALTER COLUMN department_id SET NOT NULL;

ALTER TABLE public.work_schedules
  DROP CONSTRAINT IF EXISTS work_schedules_grace_period_valid;
ALTER TABLE public.work_schedules
  ADD CONSTRAINT work_schedules_grace_period_valid
  CHECK (grace_period_minutes BETWEEN 0 AND 180);

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.work_schedules'::regclass
      AND conname = 'work_schedules_department_fkey'
  ) THEN
    ALTER TABLE public.work_schedules
      ADD CONSTRAINT work_schedules_department_fkey
      FOREIGN KEY (department_id)
      REFERENCES public.departments (id)
      ON DELETE RESTRICT;
  END IF;
END;
$block$;

CREATE INDEX IF NOT EXISTS work_schedules_department_lookup
  ON public.work_schedules (department_id, centre_id, day_of_week);

CREATE OR REPLACE FUNCTION public.admin_save_staff_record_with_schedule_rules(
  p_staff_id uuid,
  p_profile_id uuid,
  p_employee_number text,
  p_department_id uuid,
  p_centre_id uuid,
  p_job_title text,
  p_full_name text,
  p_phone text,
  p_employment_status text,
  p_effective_from date,
  p_schedules jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_staff_id uuid;
  v_updated_schedules integer;
BEGIN
  IF (SELECT auth.uid()) IS NULL
    OR coalesce((SELECT public.current_app_role()), '')
      NOT IN ('SUPER_ADMIN', 'HR_MANAGER')
  THEN
    RAISE EXCEPTION 'You are not authorized to manage work schedules.'
      USING ERRCODE = '42501';
  END IF;

  IF p_schedules IS NULL OR jsonb_typeof(p_schedules) <> 'array' THEN
    RAISE EXCEPTION 'A weekly schedule is required.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_schedules) AS schedule(
      day_of_week integer,
      grace_period_minutes integer
    )
    WHERE schedule.day_of_week NOT BETWEEN 0 AND 6
      OR schedule.grace_period_minutes IS NULL
      OR schedule.grace_period_minutes NOT BETWEEN 0 AND 180
  ) THEN
    RAISE EXCEPTION 'One or more schedule grace periods are invalid.'
      USING ERRCODE = '22023';
  END IF;

  v_staff_id := public.admin_save_staff_record(
    p_staff_id,
    p_profile_id,
    p_employee_number,
    p_department_id,
    p_centre_id,
    p_job_title,
    p_full_name,
    p_phone,
    p_employment_status,
    p_effective_from,
    p_schedules
  );

  UPDATE public.work_schedules AS schedule
  SET department_id = p_department_id,
      grace_period_minutes = requested.grace_period_minutes
  FROM jsonb_to_recordset(p_schedules) AS requested(
    day_of_week integer,
    grace_period_minutes smallint
  )
  WHERE schedule.staff_id = v_staff_id
    AND schedule.effective_from = p_effective_from
    AND schedule.day_of_week = requested.day_of_week;

  GET DIAGNOSTICS v_updated_schedules = ROW_COUNT;
  IF v_updated_schedules <> jsonb_array_length(p_schedules) THEN
    RAISE EXCEPTION 'The saved schedule rules did not match the weekly schedule.'
      USING ERRCODE = '22023';
  END IF;

  RETURN v_staff_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_save_staff_record_with_schedule_rules(
  uuid, uuid, text, uuid, uuid, text, text, text, text, date, jsonb
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_staff_record_with_schedule_rules(
  uuid, uuid, text, uuid, uuid, text, text, text, text, date, jsonb
) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_get_staff_attendance_summary(
  p_staff_id uuid
)
RETURNS TABLE (
  work_date date,
  time_zone text,
  attendance_day_id uuid,
  day_status text,
  arrival_at timestamptz,
  departure_at timestamptz,
  late_minutes integer,
  break_minutes integer,
  worked_minutes integer,
  expected_minutes integer,
  early_departure_minutes integer,
  overtime_minutes integer,
  attendance_status text,
  events jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_time_zone text;
  v_now timestamptz := clock_timestamp();
  v_today date;
  v_first_day date;
BEGIN
  IF v_actor_id IS NULL
    OR coalesce((SELECT public.current_app_role()), '')
      NOT IN ('SUPER_ADMIN', 'HR_MANAGER')
  THEN
    RAISE EXCEPTION 'You are not authorized to view staff attendance.'
      USING ERRCODE = '42501';
  END IF;

  SELECT centre.timezone
  INTO v_time_zone
  FROM public.staff AS staff
  JOIN public.centres AS centre ON centre.id = staff.centre_id
  WHERE staff.id = p_staff_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff record not found.'
      USING ERRCODE = 'P0002';
  END IF;

  v_today := (v_now AT TIME ZONE v_time_zone)::date;
  v_first_day := v_today - 29;

  RETURN QUERY
  WITH calendar AS (
    SELECT (v_first_day + series.day_number)::date AS work_date
    FROM generate_series(0, 29) AS series(day_number)
  ),
  candidates AS (
    SELECT
      calendar.work_date,
      coalesce(schedule_centre.timezone, day_centre.timezone, staff_centre.timezone)
        AS time_zone,
      schedule.id AS schedule_id,
      schedule.start_time,
      schedule.end_time,
      schedule.ends_next_day,
      schedule.unpaid_break_minutes,
      schedule.grace_period_minutes,
      day.id AS attendance_day_id,
      day.status AS day_status
    FROM calendar
    JOIN public.staff AS staff ON staff.id = p_staff_id
    JOIN public.centres AS staff_centre ON staff_centre.id = staff.centre_id
    LEFT JOIN public.work_schedules AS schedule
      ON schedule.staff_id = staff.id
      AND schedule.day_of_week = extract(dow FROM calendar.work_date)::smallint
      AND schedule.effective_from <= calendar.work_date
      AND (
        schedule.effective_to IS NULL
        OR calendar.work_date < schedule.effective_to
      )
    LEFT JOIN public.centres AS schedule_centre
      ON schedule_centre.id = schedule.centre_id
    LEFT JOIN public.attendance_days AS day
      ON day.staff_id = staff.id
      AND day.work_date = calendar.work_date
    LEFT JOIN public.centres AS day_centre
      ON day_centre.id = day.centre_id
    WHERE schedule.id IS NOT NULL OR day.id IS NOT NULL
  ),
  event_rows AS (
    SELECT
      event.id,
      event.attendance_day_id,
      candidate.work_date,
      candidate.time_zone,
      event.event_type,
      event.occurred_at,
      event.created_at,
      lag(event.event_type) OVER event_order AS previous_event_type,
      lag(event.occurred_at) OVER event_order AS previous_occurred_at,
      lead(event.event_type) OVER event_order AS next_event_type
    FROM candidates AS candidate
    JOIN public.attendance_events AS event
      ON event.attendance_day_id = candidate.attendance_day_id
    WINDOW event_order AS (
      PARTITION BY event.attendance_day_id
      ORDER BY event.occurred_at, event.created_at, event.id
    )
  ),
  event_totals AS (
    SELECT
      event.attendance_day_id,
      min(event.occurred_at)
        FILTER (WHERE event.event_type = 'check_in') AS arrival_at,
      max(event.occurred_at)
        FILTER (WHERE event.event_type = 'check_out') AS departure_at,
      floor(coalesce(sum(
        CASE
          WHEN event.event_type = 'break_end'
            AND event.previous_event_type = 'break_start'
          THEN extract(epoch FROM (
            event.occurred_at - event.previous_occurred_at
          ))
          WHEN event.event_type = 'break_start'
            AND event.next_event_type IS NULL
            AND event.work_date = (v_now AT TIME ZONE event.time_zone)::date
          THEN extract(epoch FROM (v_now - event.occurred_at))
          ELSE 0
        END
      ), 0) / 60)::integer AS break_minutes,
      floor(coalesce(sum(
        CASE
          WHEN event.event_type IN ('break_start', 'check_out')
            AND event.previous_event_type IN ('check_in', 'break_end')
          THEN extract(epoch FROM (
            event.occurred_at - event.previous_occurred_at
          ))
          WHEN event.event_type IN ('check_in', 'break_end')
            AND event.next_event_type IS NULL
            AND event.work_date = (v_now AT TIME ZONE event.time_zone)::date
          THEN extract(epoch FROM (v_now - event.occurred_at))
          ELSE 0
        END
      ), 0) / 60)::integer AS worked_minutes,
      coalesce(
        jsonb_agg(
          jsonb_build_object(
            'event_type', event.event_type,
            'occurred_at', event.occurred_at
          )
          ORDER BY event.occurred_at, event.created_at, event.id
        ),
        '[]'::jsonb
      ) AS events
    FROM event_rows AS event
    GROUP BY event.attendance_day_id
  ),
  scheduled AS (
    SELECT
      candidate.*,
      totals.arrival_at,
      totals.departure_at,
      coalesce(totals.break_minutes, 0)::integer AS break_minutes,
      coalesce(totals.worked_minutes, 0)::integer AS worked_minutes,
      coalesce(totals.events, '[]'::jsonb) AS events,
      CASE
        WHEN candidate.schedule_id IS NULL THEN NULL
        ELSE (
          candidate.work_date + candidate.start_time
        ) AT TIME ZONE candidate.time_zone
      END AS scheduled_start_at,
      CASE
        WHEN candidate.schedule_id IS NULL THEN NULL
        ELSE (
          candidate.work_date
          + CASE WHEN candidate.ends_next_day THEN 1 ELSE 0 END
          + candidate.end_time
        ) AT TIME ZONE candidate.time_zone
      END AS scheduled_end_at
    FROM candidates AS candidate
    LEFT JOIN event_totals AS totals
      ON totals.attendance_day_id = candidate.attendance_day_id
  ),
  calculated AS (
    SELECT
      scheduled.*,
      CASE
        WHEN scheduled.schedule_id IS NULL THEN NULL
        ELSE greatest(
          0,
          floor(extract(epoch FROM (
            scheduled.scheduled_end_at - scheduled.scheduled_start_at
          )) / 60)::integer - scheduled.unpaid_break_minutes
        )
      END AS expected_minutes,
      CASE
        WHEN scheduled.arrival_at IS NULL
          OR scheduled.scheduled_start_at IS NULL
        THEN NULL
        ELSE greatest(
          0,
          ceil((
            extract(epoch FROM (
              scheduled.arrival_at - scheduled.scheduled_start_at
            )) - scheduled.grace_period_minutes * 60
          ) / 60)::integer
        )
      END AS late_minutes,
      CASE
        WHEN scheduled.departure_at IS NULL
          OR scheduled.scheduled_end_at IS NULL
        THEN NULL
        ELSE greatest(
          0,
          floor(extract(epoch FROM (
            scheduled.scheduled_end_at - scheduled.departure_at
          )) / 60)::integer
        )
      END AS early_departure_minutes,
      CASE
        WHEN scheduled.departure_at IS NULL
          OR scheduled.scheduled_end_at IS NULL
        THEN NULL
        ELSE greatest(
          0,
          floor(extract(epoch FROM (
            scheduled.departure_at - scheduled.scheduled_end_at
          )) / 60)::integer
        )
      END AS overtime_minutes
    FROM scheduled
  )
  SELECT
    calculated.work_date,
    calculated.time_zone,
    calculated.attendance_day_id,
    calculated.day_status,
    calculated.arrival_at,
    calculated.departure_at,
    calculated.late_minutes,
    calculated.break_minutes,
    calculated.worked_minutes,
    calculated.expected_minutes,
    calculated.early_departure_minutes,
    calculated.overtime_minutes,
    CASE
      WHEN calculated.day_status = 'excused' THEN 'Excused'
      WHEN calculated.day_status = 'review_required' THEN 'Needs review'
      WHEN calculated.attendance_day_id IS NULL THEN 'Absent'
      WHEN calculated.schedule_id IS NULL THEN 'Unscheduled'
      WHEN calculated.arrival_at IS NULL THEN 'Incomplete'
      WHEN calculated.departure_at IS NULL THEN 'In progress'
      WHEN calculated.late_minutes > 0 THEN 'Late'
      WHEN calculated.early_departure_minutes > 0 THEN 'Early departure'
      WHEN calculated.overtime_minutes > 0 THEN 'Overtime'
      ELSE 'On time'
    END,
    calculated.events
  FROM calculated
  ORDER BY calculated.work_date DESC;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_staff_attendance_summary(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_staff_attendance_summary(uuid)
  TO authenticated;

COMMIT;
