BEGIN;

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS private.daily_access_code_secrets (
  code_id uuid PRIMARY KEY
    REFERENCES public.daily_access_codes (id) ON DELETE CASCADE,
  encrypted_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private.attendance_code_attempts (
  profile_id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  failed_attempts integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until timestamptz
);

REVOKE ALL ON TABLE private.daily_access_code_secrets
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.attendance_code_attempts
  FROM PUBLIC, anon, authenticated;

ALTER TABLE public.daily_access_codes
  DROP CONSTRAINT IF EXISTS daily_access_codes_centre_date_unique;

CREATE UNIQUE INDEX IF NOT EXISTS daily_access_codes_hash_unique
  ON public.daily_access_codes (code_hash);

CREATE UNIQUE INDEX IF NOT EXISTS daily_access_codes_one_active_per_day
  ON public.daily_access_codes (centre_id, valid_on)
  WHERE revoked_at IS NULL;

UPDATE public.daily_access_codes
SET revoked_at = now(), updated_at = now()
WHERE revoked_at IS NULL;

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_action_valid;
ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_action_valid
  CHECK (
    action IN (
      'insert',
      'update',
      'delete',
      'daily_code_generated',
      'daily_code_regenerated',
      'attendance_code_used',
      'password_reset_requested'
    )
  );

DROP FUNCTION IF EXISTS public.create_daily_access_code(
  uuid,
  timestamptz,
  timestamptz
);

CREATE OR REPLACE FUNCTION public.get_daily_access_code(
  p_centre_id uuid
)
RETURNS TABLE (
  code_id uuid,
  centre_id uuid,
  centre_name text,
  valid_on date,
  valid_from timestamptz,
  expires_at timestamptz,
  encrypted_code text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_timezone text;
  v_valid_on date;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF (SELECT public.current_app_role()) NOT IN ('SUPER_ADMIN', 'HR_MANAGER') THEN
    RAISE EXCEPTION 'Not authorized to view daily access codes.'
      USING ERRCODE = '42501';
  END IF;

  SELECT centre.timezone
  INTO v_timezone
  FROM public.centres AS centre
  WHERE centre.id = p_centre_id
    AND centre.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Centre is unavailable.'
      USING ERRCODE = '22023';
  END IF;

  v_valid_on := (now() AT TIME ZONE v_timezone)::date;

  RETURN QUERY
  SELECT
    code.id,
    code.centre_id,
    centre.name,
    code.valid_on,
    code.valid_from,
    code.expires_at,
    secret.encrypted_code
  FROM public.daily_access_codes AS code
  JOIN public.centres AS centre ON centre.id = code.centre_id
  JOIN private.daily_access_code_secrets AS secret ON secret.code_id = code.id
  WHERE code.centre_id = p_centre_id
    AND code.valid_on = v_valid_on
    AND code.valid_from <= now()
    AND code.expires_at > now()
    AND code.revoked_at IS NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.issue_daily_access_code(
  p_centre_id uuid,
  p_code_hash text,
  p_encrypted_code text,
  p_regenerate boolean DEFAULT false
)
RETURNS TABLE (
  code_id uuid,
  centre_id uuid,
  centre_name text,
  valid_on date,
  valid_from timestamptz,
  expires_at timestamptz,
  encrypted_code text,
  issued boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile_id uuid := (SELECT auth.uid());
  v_timezone text;
  v_centre_name text;
  v_now timestamptz := now();
  v_valid_on date;
  v_valid_from timestamptz;
  v_expires_at timestamptz;
  v_code_id uuid;
  v_existing record;
  v_regenerate boolean := COALESCE(p_regenerate, false);
BEGIN
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF (SELECT public.current_app_role()) NOT IN ('SUPER_ADMIN', 'HR_MANAGER') THEN
    RAISE EXCEPTION 'Not authorized to issue an access code.'
      USING ERRCODE = '42501';
  END IF;

  IF p_code_hash IS NULL OR p_code_hash !~ '^[0-9a-f]{64}$'
    OR p_encrypted_code IS NULL
    OR p_encrypted_code !~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{1,128}$'
  THEN
    RAISE EXCEPTION 'A valid code hash and encrypted code are required.'
      USING ERRCODE = '22023';
  END IF;

  SELECT centre.timezone, centre.name
  INTO v_timezone, v_centre_name
  FROM public.centres AS centre
  WHERE centre.id = p_centre_id
    AND centre.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Centre is unavailable.'
      USING ERRCODE = '22023';
  END IF;

  v_valid_on := (v_now AT TIME ZONE v_timezone)::date;
  v_valid_from := v_valid_on::timestamp AT TIME ZONE v_timezone;
  v_expires_at := (v_valid_on + 1)::timestamp AT TIME ZONE v_timezone;

  IF NOT EXISTS (
    SELECT 1
    FROM public.staff AS staff
    JOIN public.work_schedules AS schedule
      ON schedule.staff_id = staff.id
     AND schedule.centre_id = staff.centre_id
    WHERE staff.centre_id = p_centre_id
      AND staff.employment_status = 'active'
      AND schedule.day_of_week = extract(dow FROM v_valid_on)::smallint
      AND schedule.effective_from <= v_valid_on
      AND (schedule.effective_to IS NULL OR v_valid_on < schedule.effective_to)
  ) THEN
    RAISE EXCEPTION 'No active staff work schedule is configured for this centre today.'
      USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(p_centre_id::text || ':' || v_valid_on::text, 0)
  );

  SELECT code.id, secret.encrypted_code
  INTO v_existing
  FROM public.daily_access_codes AS code
  LEFT JOIN private.daily_access_code_secrets AS secret ON secret.code_id = code.id
  WHERE code.centre_id = p_centre_id
    AND code.valid_on = v_valid_on
    AND code.revoked_at IS NULL
    AND code.expires_at > v_now
  FOR UPDATE OF code;

  IF FOUND AND NOT v_regenerate AND v_existing.encrypted_code IS NOT NULL THEN
    RETURN QUERY
    SELECT
      code.id,
      code.centre_id,
      centre.name,
      code.valid_on,
      code.valid_from,
      code.expires_at,
      secret.encrypted_code,
      false
    FROM public.daily_access_codes AS code
    JOIN public.centres AS centre ON centre.id = code.centre_id
    JOIN private.daily_access_code_secrets AS secret ON secret.code_id = code.id
    WHERE code.id = v_existing.id;
    RETURN;
  END IF;

  IF FOUND THEN
    UPDATE public.daily_access_codes
    SET revoked_at = v_now, updated_at = v_now
    WHERE id = v_existing.id;
  END IF;

  INSERT INTO public.daily_access_codes (
    centre_id,
    valid_on,
    code_hash,
    valid_from,
    expires_at,
    created_by_profile_id
  )
  VALUES (
    p_centre_id,
    v_valid_on,
    p_code_hash,
    v_valid_from,
    v_expires_at,
    v_profile_id
  )
  RETURNING id INTO v_code_id;

  INSERT INTO private.daily_access_code_secrets (code_id, encrypted_code)
  VALUES (v_code_id, p_encrypted_code);

  INSERT INTO public.audit_logs (
    actor_profile_id,
    action,
    entity_table,
    entity_id,
    after_data
  )
  VALUES (
    v_profile_id,
    CASE WHEN v_regenerate THEN 'daily_code_regenerated'
         ELSE 'daily_code_generated' END,
    'daily_access_codes',
    v_code_id,
    jsonb_build_object(
      'centre_id', p_centre_id,
      'valid_on', v_valid_on,
      'expires_at', v_expires_at
    )
  );

  RETURN QUERY
  SELECT
    code.id,
    code.centre_id,
    v_centre_name,
    code.valid_on,
    code.valid_from,
    code.expires_at,
    p_encrypted_code,
    true
  FROM public.daily_access_codes AS code
  WHERE code.id = v_code_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_attendance_event(
  p_access_code text,
  p_event_type text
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
  v_access_code_id uuid;
  v_attendance_day_id uuid;
  v_attendance_day_centre_id uuid;
  v_attendance_day_status text;
  v_schedule_id uuid;
  v_last_event_type text;
  v_has_previous_event boolean;
  v_event_time timestamptz := now();
  v_event_id uuid;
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

  INSERT INTO private.attendance_code_attempts (profile_id)
  VALUES (v_profile_id)
  ON CONFLICT (profile_id) DO NOTHING;

  SELECT attempts.window_started_at, attempts.failed_attempts, attempts.locked_until
  INTO v_window_started_at, v_failed_attempts, v_locked_until
  FROM private.attendance_code_attempts AS attempts
  WHERE attempts.profile_id = v_profile_id
  FOR UPDATE;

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

    SELECT code.id
    INTO v_access_code_id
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
    (v_event_type = 'check_in'
      AND v_has_previous_event
      AND v_last_event_type <> 'check_out')
    OR (v_event_type = 'check_out'
      AND (NOT v_has_previous_event OR v_last_event_type NOT IN ('check_in', 'break_end')))
    OR (v_event_type = 'break_start'
      AND (NOT v_has_previous_event OR v_last_event_type NOT IN ('check_in', 'break_end')))
    OR (v_event_type = 'break_end'
      AND (NOT v_has_previous_event OR v_last_event_type <> 'break_start'))
  ) THEN
    RAISE EXCEPTION 'Attendance event is not valid for the current work-day state.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.attendance_events (
    attendance_day_id,
    staff_id,
    centre_id,
    daily_access_code_id,
    event_type,
    occurred_at,
    source,
    recorded_by_profile_id
  )
  VALUES (
    v_attendance_day_id,
    v_staff_id,
    v_centre_id,
    v_access_code_id,
    v_event_type,
    v_event_time,
    'access_code',
    v_profile_id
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

REVOKE ALL ON FUNCTION public.get_daily_access_code(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.issue_daily_access_code(uuid, text, text, boolean)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_attendance_event(text, text)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_daily_access_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.issue_daily_access_code(uuid, text, text, boolean)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_attendance_event(text, text)
  TO authenticated;

COMMIT;
