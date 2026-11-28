BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS dedupe_key text;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_dedupe_key_length;
ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_dedupe_key_length
  CHECK (dedupe_key IS NULL OR length(dedupe_key) BETWEEN 1 AND 200);

CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_key_unique
  ON public.notifications (dedupe_key)
  WHERE dedupe_key IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS staff_id_centre_reference_unique
  ON public.staff (id, centre_id);

CREATE TABLE IF NOT EXISTS public.attendance_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,
  centre_id uuid NOT NULL,
  work_date date NOT NULL,
  attendance_day_id uuid,
  exception_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  detected_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_exceptions_type_valid
    CHECK (
      exception_type IN (
        'not_arrived',
        'late_arrival',
        'early_departure',
        'missing_checkout'
      )
    ),
  CONSTRAINT attendance_exceptions_details_object
    CHECK (jsonb_typeof(details) = 'object'),
  CONSTRAINT attendance_exceptions_staff_centre_fkey
    FOREIGN KEY (staff_id, centre_id)
    REFERENCES public.staff (id, centre_id) ON DELETE RESTRICT,
  CONSTRAINT attendance_exceptions_day_staff_centre_fkey
    FOREIGN KEY (attendance_day_id, staff_id, centre_id)
    REFERENCES public.attendance_days (id, staff_id, centre_id)
    ON DELETE RESTRICT,
  CONSTRAINT attendance_exceptions_staff_date_type_unique
    UNIQUE (staff_id, work_date, exception_type)
);

CREATE INDEX IF NOT EXISTS attendance_exceptions_centre_date_lookup
  ON public.attendance_exceptions (centre_id, work_date DESC, exception_type);
CREATE INDEX IF NOT EXISTS attendance_exceptions_staff_date_lookup
  ON public.attendance_exceptions (staff_id, work_date DESC);

ALTER TABLE public.attendance_exceptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attendance_exceptions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance_exceptions TO authenticated;

DROP POLICY IF EXISTS attendance_exceptions_read_authorized
  ON public.attendance_exceptions;
CREATE POLICY attendance_exceptions_read_authorized
  ON public.attendance_exceptions FOR SELECT TO authenticated
  USING (
    (SELECT public.can_view_staff(staff_id))
    OR (
      (SELECT public.current_app_role()) = 'STAFF'
      AND staff_id = (SELECT public.current_staff_id())
    )
  );

DROP TRIGGER IF EXISTS audit_row_change ON public.attendance_exceptions;
CREATE TRIGGER audit_row_change
  AFTER INSERT OR UPDATE OR DELETE ON public.attendance_exceptions
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_row_change();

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
      'password_reset_requested',
      'attendance_correction_submitted',
      'attendance_correction_approved',
      'attendance_correction_rejected',
      'auth_login',
      'auth_logout',
      'auth_login_failed',
      'staff_created',
      'staff_modified',
      'staff_deactivated',
      'role_changed',
      'attendance_action',
      'schedule_changed',
      'settings_changed',
      'admin_action',
      'profile_modified',
      'report_exported',
      'attendance_exception_detected'
    )
  );

CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  old_row jsonb;
  new_row jsonb;
  changed_row jsonb;
  row_id uuid;
  audit_action text := lower(TG_OP);
  actor_id uuid := (SELECT auth.uid());
  setting_key text;
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    old_row := to_jsonb(OLD);
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    new_row := to_jsonb(NEW);
  END IF;

  changed_row := COALESCE(new_row, old_row);
  row_id := (changed_row ->> 'id')::uuid;

  CASE TG_TABLE_NAME
    WHEN 'daily_access_codes' THEN
      old_row := old_row - 'code_hash';
      new_row := new_row - 'code_hash';
    WHEN 'attendance_corrections' THEN
      IF TG_OP = 'INSERT' THEN
        audit_action := 'attendance_correction_submitted';
      ELSIF NEW.status = 'approved' THEN
        audit_action := 'attendance_correction_approved';
      ELSIF NEW.status = 'rejected' THEN
        audit_action := 'attendance_correction_rejected';
      END IF;
    WHEN 'attendance_exceptions' THEN
      audit_action := 'attendance_exception_detected';
    WHEN 'staff' THEN
      IF TG_OP = 'INSERT' THEN
        audit_action := 'staff_created';
      ELSIF TG_OP = 'UPDATE'
        AND OLD.employment_status = 'active'
        AND NEW.employment_status <> 'active'
      THEN
        audit_action := 'staff_deactivated';
      ELSE
        audit_action := 'staff_modified';
      END IF;
    WHEN 'profiles' THEN
      IF TG_OP = 'UPDATE' AND NEW.role_id IS DISTINCT FROM OLD.role_id THEN
        audit_action := 'role_changed';
      ELSIF actor_id IS DISTINCT FROM row_id THEN
        audit_action := 'admin_action';
      ELSE
        audit_action := 'profile_modified';
      END IF;
    WHEN 'attendance_events', 'attendance_days' THEN
      audit_action := 'attendance_action';
    WHEN 'work_schedules' THEN
      audit_action := 'schedule_changed';
    WHEN 'system_settings' THEN
      audit_action := 'settings_changed';
    WHEN 'roles', 'centres', 'departments' THEN
      audit_action := 'admin_action';
    ELSE
      audit_action := lower(TG_OP);
  END CASE;

  IF TG_TABLE_NAME = 'system_settings' THEN
    setting_key := COALESCE(
      new_row ->> 'setting_key',
      old_row ->> 'setting_key',
      ''
    );
    IF setting_key ~* '(secret|password|token|credential|private|api[_-]?key)' THEN
      old_row := old_row - 'setting_value';
      new_row := new_row - 'setting_value';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (
    actor_profile_id,
    action,
    entity_table,
    entity_id,
    before_data,
    after_data,
    metadata
  )
  VALUES (
    actor_id,
    audit_action,
    TG_TABLE_NAME,
    row_id,
    old_row,
    new_row,
    jsonb_build_object(
      'operation', lower(TG_OP),
      'source', 'database_trigger'
    )
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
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
  v_is_automation boolean := (SELECT auth.role()) = 'service_role';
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
  IF v_profile_id IS NULL AND NOT v_is_automation THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF NOT v_is_automation
     AND (SELECT public.current_app_role()) NOT IN ('SUPER_ADMIN', 'HR_MANAGER')
  THEN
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
    after_data,
    metadata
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
    ),
    jsonb_build_object(
      'source',
      CASE WHEN v_is_automation THEN 'scheduled_job' ELSE 'admin_action' END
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

CREATE OR REPLACE FUNCTION public.process_attendance_exceptions(
  p_as_of timestamptz DEFAULT now(),
  p_days_back integer DEFAULT 7
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_inserted integer := 0;
BEGIN
  IF p_as_of IS NULL OR p_days_back NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'Invalid attendance exception processing window.'
      USING ERRCODE = '22023';
  END IF;

  WITH scheduled_days AS (
    SELECT
      staff.id AS staff_id,
      staff.centre_id,
      staff.employee_number,
      attendance_day.id AS attendance_day_id,
      attendance_day.status AS day_status,
      work_day.work_date,
      schedule.id AS schedule_id,
      schedule.start_time,
      schedule.end_time,
      schedule.ends_next_day,
      schedule.grace_period_minutes,
      centre.timezone,
      (
        work_day.work_date + schedule.start_time
      ) AT TIME ZONE centre.timezone AS scheduled_start_at,
      (
        work_day.work_date
        + CASE WHEN schedule.ends_next_day THEN 1 ELSE 0 END
        + schedule.end_time
      ) AT TIME ZONE centre.timezone AS scheduled_end_at,
      event_summary.arrival_at,
      event_summary.checkout_at
    FROM public.centres AS centre
    JOIN public.staff AS staff
      ON staff.centre_id = centre.id
     AND staff.employment_status = 'active'
    CROSS JOIN LATERAL generate_series(
      (
        (p_as_of AT TIME ZONE centre.timezone)::date - p_days_back
      )::timestamp,
      ((p_as_of AT TIME ZONE centre.timezone)::date)::timestamp,
      interval '1 day'
    ) AS generated(day_start)
    CROSS JOIN LATERAL (
      SELECT generated.day_start::date AS work_date
    ) AS work_day
    JOIN LATERAL (
      SELECT candidate.*
      FROM public.work_schedules AS candidate
      WHERE candidate.staff_id = staff.id
        AND candidate.centre_id = centre.id
        AND candidate.day_of_week =
          extract(dow FROM work_day.work_date)::smallint
        AND candidate.effective_from <= work_day.work_date
        AND (
          candidate.effective_to IS NULL
          OR work_day.work_date < candidate.effective_to
        )
      ORDER BY candidate.effective_from DESC
      LIMIT 1
    ) AS schedule ON true
    LEFT JOIN public.attendance_days AS attendance_day
      ON attendance_day.staff_id = staff.id
     AND attendance_day.work_date = work_day.work_date
    LEFT JOIN LATERAL (
      SELECT
        min(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_in') AS arrival_at,
        max(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_out') AS checkout_at
      FROM public.attendance_events AS event
      WHERE event.attendance_day_id = attendance_day.id
    ) AS event_summary ON true
    WHERE centre.is_active
  ),
  exceptions AS (
    SELECT
      staff_id,
      centre_id,
      work_date,
      attendance_day_id,
      'not_arrived'::text AS exception_type,
      jsonb_build_object(
        'schedule_id', schedule_id,
        'scheduled_start_at', scheduled_start_at,
        'scheduled_end_at', scheduled_end_at
      ) AS details
    FROM scheduled_days
    WHERE arrival_at IS NULL
      AND scheduled_end_at <= p_as_of
      AND COALESCE(day_status, '') NOT IN ('excused', 'review_required')

    UNION ALL

    SELECT
      staff_id,
      centre_id,
      work_date,
      attendance_day_id,
      'late_arrival',
      jsonb_build_object(
        'schedule_id', schedule_id,
        'scheduled_start_at', scheduled_start_at,
        'arrival_at', arrival_at,
        'grace_period_minutes', grace_period_minutes
      )
    FROM scheduled_days
    WHERE arrival_at > scheduled_start_at
        + make_interval(mins => grace_period_minutes)
      AND arrival_at <= p_as_of
      AND COALESCE(day_status, '') NOT IN ('excused', 'review_required')

    UNION ALL

    SELECT
      staff_id,
      centre_id,
      work_date,
      attendance_day_id,
      'early_departure',
      jsonb_build_object(
        'schedule_id', schedule_id,
        'scheduled_end_at', scheduled_end_at,
        'checkout_at', checkout_at
      )
    FROM scheduled_days
    WHERE checkout_at IS NOT NULL
      AND checkout_at < scheduled_end_at
      AND checkout_at <= p_as_of
      AND COALESCE(day_status, '') NOT IN ('excused', 'review_required')
  )
  INSERT INTO public.attendance_exceptions (
    staff_id,
    centre_id,
    work_date,
    attendance_day_id,
    exception_type,
    details
  )
  SELECT
    staff_id,
    centre_id,
    work_date,
    attendance_day_id,
    exception_type,
    details
  FROM exceptions
  ON CONFLICT (staff_id, work_date, exception_type) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.detect_missing_checkouts(
  p_as_of timestamptz DEFAULT now(),
  p_days_back integer DEFAULT 7
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_inserted integer := 0;
BEGIN
  IF p_as_of IS NULL OR p_days_back NOT BETWEEN 1 AND 31 THEN
    RAISE EXCEPTION 'Invalid missing checkout detection window.'
      USING ERRCODE = '22023';
  END IF;

  WITH scheduled_days AS (
    SELECT
      staff.id AS staff_id,
      staff.centre_id,
      attendance_day.id AS attendance_day_id,
      attendance_day.work_date,
      attendance_day.status AS day_status,
      schedule.id AS schedule_id,
      centre.timezone,
      (
        attendance_day.work_date
        + CASE WHEN schedule.ends_next_day THEN 1 ELSE 0 END
        + schedule.end_time
      ) AT TIME ZONE centre.timezone AS scheduled_end_at,
      event_summary.arrival_at
    FROM public.attendance_days AS attendance_day
    JOIN public.staff AS staff
      ON staff.id = attendance_day.staff_id
     AND staff.centre_id = attendance_day.centre_id
     AND staff.employment_status = 'active'
    JOIN public.centres AS centre
      ON centre.id = attendance_day.centre_id
     AND centre.is_active
    JOIN LATERAL (
      SELECT candidate.*
      FROM public.work_schedules AS candidate
      WHERE candidate.staff_id = staff.id
        AND candidate.centre_id = centre.id
        AND candidate.day_of_week =
          extract(dow FROM attendance_day.work_date)::smallint
        AND candidate.effective_from <= attendance_day.work_date
        AND (
          candidate.effective_to IS NULL
          OR attendance_day.work_date < candidate.effective_to
        )
      ORDER BY candidate.effective_from DESC
      LIMIT 1
    ) AS schedule ON true
    LEFT JOIN LATERAL (
      SELECT
        min(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_in') AS arrival_at,
        max(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_out') AS checkout_at
      FROM public.attendance_events AS event
      WHERE event.attendance_day_id = attendance_day.id
    ) AS event_summary ON true
    WHERE attendance_day.work_date BETWEEN
      (p_as_of AT TIME ZONE centre.timezone)::date - p_days_back
      AND (p_as_of AT TIME ZONE centre.timezone)::date
      AND attendance_day.status NOT IN ('excused', 'review_required')
      AND event_summary.arrival_at IS NOT NULL
      AND event_summary.checkout_at IS NULL
      AND (
        attendance_day.work_date
        + CASE WHEN schedule.ends_next_day THEN 1 ELSE 0 END
        + schedule.end_time
      ) AT TIME ZONE centre.timezone <= p_as_of
  )
  INSERT INTO public.attendance_exceptions (
    staff_id,
    centre_id,
    work_date,
    attendance_day_id,
    exception_type,
    details
  )
  SELECT
    staff_id,
    centre_id,
    work_date,
    attendance_day_id,
    'missing_checkout',
    jsonb_build_object(
      'schedule_id', schedule_id,
      'scheduled_end_at', scheduled_end_at,
      'arrival_at', arrival_at
    )
  FROM scheduled_days
  ON CONFLICT (staff_id, work_date, exception_type) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_end_of_day_reminders(
  p_as_of timestamptz DEFAULT now()
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_inserted integer := 0;
BEGIN
  IF p_as_of IS NULL THEN
    RAISE EXCEPTION 'Reminder timestamp is required.'
      USING ERRCODE = '22023';
  END IF;

  WITH eligible_staff AS (
    SELECT
      staff.profile_id,
      staff.id AS staff_id,
      centre.name AS centre_name,
      attendance_day.id AS attendance_day_id,
      attendance_day.work_date,
      schedule.end_time,
      schedule.ends_next_day,
      centre.timezone
    FROM public.attendance_days AS attendance_day
    JOIN public.staff AS staff
      ON staff.id = attendance_day.staff_id
     AND staff.centre_id = attendance_day.centre_id
     AND staff.employment_status = 'active'
    JOIN public.centres AS centre
      ON centre.id = attendance_day.centre_id
     AND centre.is_active
    JOIN LATERAL (
      SELECT candidate.*
      FROM public.work_schedules AS candidate
      WHERE candidate.staff_id = staff.id
        AND candidate.centre_id = centre.id
        AND candidate.day_of_week =
          extract(dow FROM attendance_day.work_date)::smallint
        AND candidate.effective_from <= attendance_day.work_date
        AND (
          candidate.effective_to IS NULL
          OR attendance_day.work_date < candidate.effective_to
        )
      ORDER BY candidate.effective_from DESC
      LIMIT 1
    ) AS schedule ON true
    JOIN LATERAL (
      SELECT
        min(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_in') AS arrival_at,
        max(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_out') AS checkout_at
      FROM public.attendance_events AS event
      WHERE event.attendance_day_id = attendance_day.id
    ) AS event_summary
      ON event_summary.arrival_at IS NOT NULL
     AND event_summary.checkout_at IS NULL
    WHERE attendance_day.status NOT IN ('excused', 'review_required')
      AND attendance_day.work_date =
        (p_as_of AT TIME ZONE centre.timezone)::date
      AND (
        attendance_day.work_date
        + CASE WHEN schedule.ends_next_day THEN 1 ELSE 0 END
        + schedule.end_time
      ) AT TIME ZONE centre.timezone + interval '15 minutes' <= p_as_of
  )
  INSERT INTO public.notifications (
    recipient_profile_id,
    category,
    title,
    body,
    action_url,
    dedupe_key
  )
  SELECT
    profile_id,
    'attendance_reminder',
    'Please complete today''s attendance',
    format(
      'Your scheduled shift at %s has ended. Record your checkout or submit a correction request if you forgot.',
      centre_name
    ),
    '/attendance',
    'end-of-day:' || attendance_day_id::text
  FROM eligible_staff
  ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$function$;

CREATE OR REPLACE FUNCTION public.send_hr_attendance_summaries(
  p_as_of timestamptz DEFAULT now()
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_inserted integer := 0;
BEGIN
  IF p_as_of IS NULL THEN
    RAISE EXCEPTION 'Summary timestamp is required.'
      USING ERRCODE = '22023';
  END IF;

  WITH report_dates AS (
    SELECT
      centre.id AS centre_id,
      centre.name AS centre_name,
      centre.timezone,
      (p_as_of AT TIME ZONE centre.timezone)::date - 1 AS work_date
    FROM public.centres AS centre
    WHERE centre.is_active
  ),
  scheduled_staff AS (
    SELECT
      report_dates.centre_id,
      report_dates.centre_name,
      report_dates.timezone,
      report_dates.work_date,
      staff.id AS staff_id,
      staff.profile_id,
      attendance_day.status AS day_status,
      schedule.start_time,
      schedule.grace_period_minutes,
      (
        report_dates.work_date + schedule.start_time
      ) AT TIME ZONE report_dates.timezone AS scheduled_start_at,
      (
        report_dates.work_date
        + CASE WHEN schedule.ends_next_day THEN 1 ELSE 0 END
        + schedule.end_time
      ) AT TIME ZONE report_dates.timezone AS scheduled_end_at,
      event_summary.arrival_at,
      event_summary.checkout_at
    FROM report_dates
    JOIN public.staff AS staff
      ON staff.centre_id = report_dates.centre_id
     AND staff.employment_status = 'active'
    JOIN LATERAL (
      SELECT candidate.*
      FROM public.work_schedules AS candidate
      WHERE candidate.staff_id = staff.id
        AND candidate.centre_id = report_dates.centre_id
        AND candidate.day_of_week =
          extract(dow FROM report_dates.work_date)::smallint
        AND candidate.effective_from <= report_dates.work_date
        AND (
          candidate.effective_to IS NULL
          OR report_dates.work_date < candidate.effective_to
        )
      ORDER BY candidate.effective_from DESC
      LIMIT 1
    ) AS schedule ON true
    LEFT JOIN public.attendance_days AS attendance_day
      ON attendance_day.staff_id = staff.id
     AND attendance_day.work_date = report_dates.work_date
    LEFT JOIN LATERAL (
      SELECT
        min(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_in') AS arrival_at,
        max(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_out') AS checkout_at
      FROM public.attendance_events AS event
      WHERE event.attendance_day_id = attendance_day.id
    ) AS event_summary ON true
  ),
  summaries AS (
    SELECT
      centre_id,
      centre_name,
      work_date,
      count(*)::integer AS scheduled_staff,
      count(*) FILTER (WHERE arrival_at IS NOT NULL)::integer AS present,
      count(*) FILTER (
        WHERE arrival_at IS NULL
          AND COALESCE(day_status, '') NOT IN ('excused', 'review_required')
      )::integer AS not_arrived,
      count(*) FILTER (
        WHERE arrival_at > scheduled_start_at
          + make_interval(mins => grace_period_minutes)
      )::integer AS late,
      count(*) FILTER (
        WHERE arrival_at IS NOT NULL AND checkout_at IS NULL
          AND COALESCE(day_status, '') NOT IN ('excused', 'review_required')
      )::integer AS missing_checkout
    FROM scheduled_staff
    GROUP BY centre_id, centre_name, work_date
  ),
  recipients AS (
    SELECT profile.id AS profile_id
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE role.name IN ('SUPER_ADMIN', 'HR_MANAGER')
  )
  INSERT INTO public.notifications (
    recipient_profile_id,
    category,
    title,
    body,
    action_url,
    dedupe_key
  )
  SELECT
    recipient.profile_id,
    'attendance_summary',
    format('Attendance summary: %s (%s)', summary.centre_name, summary.work_date),
    format(
      'Scheduled %s · Present %s · Not arrived %s · Late %s · Missing checkout %s',
      summary.scheduled_staff,
      summary.present,
      summary.not_arrived,
      summary.late,
      summary.missing_checkout
    ),
    '/dashboard',
    format(
      'hr-summary:%s:%s:%s',
      summary.centre_id,
      summary.work_date,
      recipient.profile_id
    )
  FROM summaries AS summary
  CROSS JOIN recipients AS recipient
  ON CONFLICT (dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$function$;

REVOKE ALL ON FUNCTION public.process_attendance_exceptions(timestamptz, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.detect_missing_checkouts(timestamptz, integer)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_end_of_day_reminders(timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.send_hr_attendance_summaries(timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_daily_access_code(uuid, text, text, boolean)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.process_attendance_exceptions(timestamptz, integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.detect_missing_checkouts(timestamptz, integer)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.send_end_of_day_reminders(timestamptz)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.send_hr_attendance_summaries(timestamptz)
  TO service_role;
GRANT USAGE ON SCHEMA public TO service_role;

COMMIT;
