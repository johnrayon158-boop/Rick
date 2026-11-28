BEGIN;

ALTER TABLE public.attendance_events
  ADD COLUMN IF NOT EXISTS request_id uuid,
  ADD COLUMN IF NOT EXISTS request_hash text;

ALTER TABLE public.attendance_events
  DROP CONSTRAINT IF EXISTS attendance_events_request_pair_valid;
ALTER TABLE public.attendance_events
  ADD CONSTRAINT attendance_events_request_pair_valid
  CHECK (
    (request_id IS NULL AND request_hash IS NULL)
    OR (
      request_id IS NOT NULL
      AND recorded_by_profile_id IS NOT NULL
      AND request_hash IS NOT NULL
      AND request_hash ~ '^[0-9a-f]{64}$'
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS attendance_events_request_unique
  ON public.attendance_events (recorded_by_profile_id, request_id)
  WHERE request_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.prevent_attendance_event_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION
    'Official attendance events are immutable. Submit an attendance correction request instead.'
    USING ERRCODE = '55000';
END;
$function$;

DROP TRIGGER IF EXISTS attendance_events_immutable
  ON public.attendance_events;
CREATE TRIGGER attendance_events_immutable
  BEFORE UPDATE OR DELETE ON public.attendance_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_attendance_event_mutation();

DROP FUNCTION IF EXISTS public.record_attendance_event(text, text);

CREATE OR REPLACE FUNCTION public.record_attendance_event(
  p_access_code text,
  p_event_type text,
  p_request_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile_id uuid := (SELECT auth.uid());
  v_staff_id uuid;
  v_centre_id uuid;
  v_centre_timezone text;
  v_work_date date;
  v_event_type text := lower(btrim(p_event_type));
  v_code_hash text;
  v_request_hash text;
  v_access_code_id uuid;
  v_attendance_day_id uuid;
  v_attendance_day_centre_id uuid;
  v_attendance_day_status text;
  v_schedule_id uuid;
  v_last_event_type text;
  v_has_previous_event boolean;
  v_event_time timestamptz;
  v_event_id uuid;
  v_code_expires_at timestamptz;
  v_existing_event_id uuid;
  v_existing_request_hash text;
  v_window_started_at timestamptz;
  v_failed_attempts integer;
  v_locked_until timestamptz;
BEGIN
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF (SELECT public.current_app_role()) NOT IN ('SUPER_ADMIN', 'STAFF') THEN
    RAISE EXCEPTION 'This role cannot record attendance.'
      USING ERRCODE = '42501';
  END IF;

  IF v_event_type IS NULL
    OR v_event_type NOT IN ('check_in', 'check_out', 'break_start', 'break_end')
  THEN
    RAISE EXCEPTION 'Unsupported attendance event type.'
      USING ERRCODE = '22023';
  END IF;

  IF p_request_id IS NULL THEN
    RAISE EXCEPTION 'A request identifier is required.'
      USING ERRCODE = '22023';
  END IF;

  SELECT staff.id, staff.centre_id, centre.timezone
  INTO v_staff_id, v_centre_id, v_centre_timezone
  FROM public.staff AS staff
  JOIN public.centres AS centre ON centre.id = staff.centre_id
  WHERE staff.profile_id = v_profile_id
    AND staff.employment_status = 'active'
    AND centre.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'An active staff profile and centre are required.'
      USING ERRCODE = '42501';
  END IF;

  v_request_hash := encode(
    sha256(
      convert_to(
        lower(btrim(COALESCE(p_access_code, ''))) || ':' || v_event_type,
        'UTF8'
      )
    ),
    'hex'
  );

  PERFORM pg_advisory_xact_lock(
    hashtextextended(v_profile_id::text || ':' || p_request_id::text, 0)
  );

  SELECT event.id, event.request_hash
  INTO v_existing_event_id, v_existing_request_hash
  FROM public.attendance_events AS event
  WHERE event.recorded_by_profile_id = v_profile_id
    AND event.request_id = p_request_id;

  IF FOUND THEN
    IF v_existing_request_hash <> v_request_hash THEN
      RAISE EXCEPTION
        'This request identifier was already used for a different attendance action.'
        USING ERRCODE = '23505';
    END IF;

    RETURN v_existing_event_id;
  END IF;

  INSERT INTO private.attendance_code_attempts (profile_id)
  VALUES (v_profile_id)
  ON CONFLICT (profile_id) DO NOTHING;

  SELECT attempts.window_started_at, attempts.failed_attempts, attempts.locked_until
  INTO v_window_started_at, v_failed_attempts, v_locked_until
  FROM private.attendance_code_attempts AS attempts
  WHERE attempts.profile_id = v_profile_id
  FOR UPDATE;

  v_event_time := clock_timestamp();

  IF v_locked_until > v_event_time THEN
    RETURN NULL;
  END IF;

  IF v_window_started_at <= v_event_time - interval '15 minutes' THEN
    UPDATE private.attendance_code_attempts
    SET window_started_at = v_event_time,
        failed_attempts = 0,
        locked_until = NULL
    WHERE profile_id = v_profile_id;
    v_failed_attempts := 0;
  END IF;

  v_work_date := (v_event_time AT TIME ZONE v_centre_timezone)::date;
  IF p_access_code IS NULL
    OR length(btrim(p_access_code)) NOT BETWEEN 8 AND 64
  THEN
    v_access_code_id := NULL;
  ELSE
    v_code_hash := encode(
      sha256(convert_to(lower(btrim(p_access_code)), 'UTF8')),
      'hex'
    );

    SELECT code.id, code.expires_at
    INTO v_access_code_id, v_code_expires_at
    FROM public.daily_access_codes AS code
    WHERE code.centre_id = v_centre_id
      AND code.valid_on = v_work_date
      AND code.code_hash = v_code_hash
      AND code.valid_from <= v_event_time
      AND code.expires_at > v_event_time
      AND code.revoked_at IS NULL
    FOR SHARE;
  END IF;

  IF v_access_code_id IS NULL THEN
    UPDATE private.attendance_code_attempts
    SET failed_attempts = failed_attempts + 1,
        locked_until = CASE
          WHEN failed_attempts + 1 >= 5
            THEN v_event_time + interval '15 minutes'
          ELSE NULL
        END
    WHERE profile_id = v_profile_id;
    RETURN NULL;
  END IF;

  SELECT schedule.id
  INTO v_schedule_id
  FROM public.work_schedules AS schedule
  WHERE schedule.staff_id = v_staff_id
    AND schedule.centre_id = v_centre_id
    AND schedule.day_of_week = extract(dow FROM v_work_date)::smallint
    AND schedule.effective_from <= v_work_date
    AND (
      schedule.effective_to IS NULL
      OR v_work_date < schedule.effective_to
    )
  ORDER BY schedule.effective_from DESC
  LIMIT 1;

  INSERT INTO public.attendance_days (
    staff_id,
    centre_id,
    work_date,
    schedule_id
  )
  VALUES (
    v_staff_id,
    v_centre_id,
    v_work_date,
    v_schedule_id
  )
  ON CONFLICT (staff_id, work_date) DO NOTHING;

  SELECT day.id, day.centre_id, day.status
  INTO v_attendance_day_id, v_attendance_day_centre_id, v_attendance_day_status
  FROM public.attendance_days AS day
  WHERE day.staff_id = v_staff_id
    AND day.work_date = v_work_date
  FOR UPDATE;

  v_event_time := clock_timestamp();
  IF (v_event_time AT TIME ZONE v_centre_timezone)::date <> v_work_date
    OR v_code_expires_at <= v_event_time
  THEN
    RAISE EXCEPTION 'Invalid or expired access code.'
      USING ERRCODE = '28000';
  END IF;

  IF v_attendance_day_centre_id <> v_centre_id THEN
    RAISE EXCEPTION 'Attendance for this work day is already assigned to another centre.'
      USING ERRCODE = '23514';
  END IF;

  IF v_attendance_day_status IN ('review_required', 'excused') THEN
    RAISE EXCEPTION 'Attendance for this work day is not open for new events.'
      USING ERRCODE = '23514';
  END IF;

  SELECT event.event_type
  INTO v_last_event_type
  FROM public.attendance_events AS event
  WHERE event.attendance_day_id = v_attendance_day_id
  ORDER BY event.occurred_at DESC, event.created_at DESC, event.id DESC
  LIMIT 1;
  v_has_previous_event := FOUND;

  IF (
    (NOT v_has_previous_event AND v_event_type <> 'check_in')
    OR (v_has_previous_event AND v_last_event_type = 'check_out')
    OR (v_has_previous_event AND v_event_type = 'check_in')
    OR (
      v_event_type = 'break_start'
      AND (
        NOT v_has_previous_event
        OR v_last_event_type NOT IN ('check_in', 'break_end')
      )
    )
    OR (
      v_event_type = 'break_end'
      AND (NOT v_has_previous_event OR v_last_event_type <> 'break_start')
    )
    OR (
      v_event_type = 'check_out'
      AND (
        NOT v_has_previous_event
        OR v_last_event_type NOT IN ('check_in', 'break_end')
      )
    )
  ) THEN
    IF v_has_previous_event AND v_last_event_type = 'check_out' THEN
      RAISE EXCEPTION 'Work has already ended for this workday.'
        USING ERRCODE = '23514';
    ELSIF v_event_type = 'check_in' THEN
      RAISE EXCEPTION 'Work has already started for this workday.'
        USING ERRCODE = '23514';
    ELSIF v_event_type = 'break_start' AND NOT v_has_previous_event THEN
      RAISE EXCEPTION 'Start work before starting a break.'
        USING ERRCODE = '23514';
    ELSIF v_event_type = 'break_start' AND v_last_event_type = 'break_start' THEN
      RAISE EXCEPTION 'You are already on a break.'
        USING ERRCODE = '23514';
    ELSIF v_event_type = 'break_end' THEN
      RAISE EXCEPTION 'You are not currently on a break.'
        USING ERRCODE = '23514';
    ELSIF v_event_type = 'check_out' AND NOT v_has_previous_event THEN
      RAISE EXCEPTION 'Start work before ending work.'
        USING ERRCODE = '23514';
    ELSIF v_event_type = 'check_out' AND v_last_event_type = 'break_start' THEN
      RAISE EXCEPTION 'Return from your break before ending work.'
        USING ERRCODE = '23514';
    ELSE
      RAISE EXCEPTION 'That attendance event is not valid in your current work state.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO public.attendance_events (
    attendance_day_id,
    staff_id,
    centre_id,
    daily_access_code_id,
    event_type,
    occurred_at,
    source,
    recorded_by_profile_id,
    request_id,
    request_hash
  )
  VALUES (
    v_attendance_day_id,
    v_staff_id,
    v_centre_id,
    v_access_code_id,
    v_event_type,
    v_event_time,
    'access_code',
    v_profile_id,
    p_request_id,
    v_request_hash
  )
  RETURNING id INTO v_event_id;

  UPDATE public.attendance_days
  SET status = CASE
    WHEN v_event_type = 'check_out' THEN 'complete'
    ELSE 'in_progress'
  END
  WHERE id = v_attendance_day_id;

  DELETE FROM private.attendance_code_attempts
  WHERE profile_id = v_profile_id;

  INSERT INTO public.audit_logs (
    actor_profile_id,
    action,
    entity_table,
    entity_id,
    after_data
  )
  VALUES (
    v_profile_id,
    'attendance_code_used',
    'daily_access_codes',
    v_access_code_id,
    jsonb_build_object(
      'attendance_day_id', v_attendance_day_id,
      'attendance_event_id', v_event_id,
      'event_type', v_event_type,
      'staff_id', v_staff_id
    )
  );

  RETURN v_event_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.prevent_attendance_event_mutation()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_attendance_event(text, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_attendance_event(text, text, uuid)
  TO authenticated;

COMMIT;
