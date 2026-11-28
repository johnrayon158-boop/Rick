BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

CREATE OR REPLACE FUNCTION public.can_view_staff(target_staff_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
    OR (
      (SELECT public.current_app_role()) = 'CENTRE_MANAGER'
      AND EXISTS (
        SELECT 1
        FROM public.staff AS target
        JOIN public.centres AS centre ON centre.id = target.centre_id
        WHERE target.id = target_staff_id
          AND centre.manager_profile_id = (SELECT auth.uid())
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_staff(target_staff_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
    AND EXISTS (
      SELECT 1 FROM public.staff AS target WHERE target.id = target_staff_id
    )
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_profile(target_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
    OR EXISTS (
      SELECT 1
      FROM public.staff AS target
      WHERE target.profile_id = target_profile_id
        AND public.can_view_staff(target.id)
    )
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_centre(target_centre_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
    AND EXISTS (
      SELECT 1 FROM public.centres AS target WHERE target.id = target_centre_id
    )
$function$;

CREATE OR REPLACE FUNCTION public.can_review_attendance_correction(
  target_staff_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
    OR (
      (SELECT public.current_app_role()) = 'CENTRE_MANAGER'
      AND EXISTS (
        SELECT 1
        FROM public.staff AS target
        JOIN public.centres AS centre ON centre.id = target.centre_id
        WHERE target.id = target_staff_id
          AND centre.manager_profile_id = (SELECT auth.uid())
      )
    )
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
BEGIN
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF (SELECT public.current_app_role()) NOT IN ('SUPER_ADMIN', 'STAFF') THEN
    RAISE EXCEPTION 'This role cannot record attendance.'
      USING ERRCODE = '42501';
  END IF;

  IF p_access_code IS NULL OR length(btrim(p_access_code)) NOT BETWEEN 8 AND 64 THEN
    RAISE EXCEPTION 'Invalid or expired access code.'
      USING ERRCODE = '28000';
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

  v_work_date := (v_event_time AT TIME ZONE v_centre_timezone)::date;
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

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invalid or expired access code.'
      USING ERRCODE = '28000';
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

  RETURN v_event_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.can_view_staff(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_review_attendance_correction(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_view_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_review_attendance_correction(uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_centre(uuid) TO authenticated;

DROP POLICY IF EXISTS roles_admin_manage ON public.roles;
REVOKE INSERT, UPDATE, DELETE ON TABLE public.roles FROM authenticated;

DROP POLICY IF EXISTS departments_hr_manage ON public.departments;
CREATE POLICY departments_hr_manage
  ON public.departments FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'));

DROP POLICY IF EXISTS centres_hr_manage ON public.centres;
DROP POLICY IF EXISTS centres_super_admin_manage ON public.centres;
CREATE POLICY centres_super_admin_manage
  ON public.centres FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) = 'SUPER_ADMIN')
  WITH CHECK ((SELECT public.current_app_role()) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS profiles_read_authorized ON public.profiles;
CREATE POLICY profiles_read_authorized
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT public.can_manage_profile(id))
  );

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self
  ON public.profiles FOR UPDATE TO authenticated
  USING (id = (SELECT auth.uid()))
  WITH CHECK (
    id = (SELECT auth.uid())
    AND role_id = (SELECT public.current_role_id())
  );

DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
CREATE POLICY profiles_update_admin
  ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT public.current_app_role()) = 'SUPER_ADMIN')
  WITH CHECK ((SELECT public.current_app_role()) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS staff_read_authorized ON public.staff;
CREATE POLICY staff_read_authorized
  ON public.staff FOR SELECT TO authenticated
  USING (
    profile_id = (SELECT auth.uid())
    OR (SELECT public.can_view_staff(id))
  );

DROP POLICY IF EXISTS staff_hr_manage ON public.staff;
CREATE POLICY staff_hr_manage
  ON public.staff FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'));

DROP POLICY IF EXISTS work_schedules_read_authorized ON public.work_schedules;
CREATE POLICY work_schedules_read_authorized
  ON public.work_schedules FOR SELECT TO authenticated
  USING (
    (SELECT public.can_view_staff(staff_id))
    OR (
      (SELECT public.current_app_role()) = 'STAFF'
      AND staff_id = (SELECT public.current_staff_id())
    )
  );

DROP POLICY IF EXISTS work_schedules_manage_authorized ON public.work_schedules;
CREATE POLICY work_schedules_manage_authorized
  ON public.work_schedules FOR ALL TO authenticated
  USING ((SELECT public.can_manage_staff(staff_id)))
  WITH CHECK ((SELECT public.can_manage_staff(staff_id)));

DROP POLICY IF EXISTS attendance_days_read_authorized ON public.attendance_days;
CREATE POLICY attendance_days_read_authorized
  ON public.attendance_days FOR SELECT TO authenticated
  USING (
    (SELECT public.can_view_staff(staff_id))
    OR (
      (SELECT public.current_app_role()) = 'STAFF'
      AND staff_id = (SELECT public.current_staff_id())
    )
  );

DROP POLICY IF EXISTS attendance_events_read_authorized ON public.attendance_events;
CREATE POLICY attendance_events_read_authorized
  ON public.attendance_events FOR SELECT TO authenticated
  USING (
    (SELECT public.can_view_staff(staff_id))
    OR (
      (SELECT public.current_app_role()) = 'STAFF'
      AND staff_id = (SELECT public.current_staff_id())
    )
  );

DROP POLICY IF EXISTS daily_access_codes_read_managers
  ON public.daily_access_codes;
CREATE POLICY daily_access_codes_read_managers
  ON public.daily_access_codes FOR SELECT TO authenticated
  USING ((SELECT public.can_manage_centre(centre_id)));

DROP POLICY IF EXISTS attendance_corrections_read_authorized
  ON public.attendance_corrections;
CREATE POLICY attendance_corrections_read_authorized
  ON public.attendance_corrections FOR SELECT TO authenticated
  USING (
    (SELECT public.can_view_staff(requested_by_staff_id))
    OR (
      (SELECT public.current_app_role()) = 'STAFF'
      AND requested_by_staff_id = (SELECT public.current_staff_id())
    )
  );

DROP POLICY IF EXISTS attendance_corrections_request_own
  ON public.attendance_corrections;
CREATE POLICY attendance_corrections_request_own
  ON public.attendance_corrections FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'STAFF')
    AND requested_by_staff_id = (SELECT public.current_staff_id())
    AND status = 'pending'
    AND reviewed_by_profile_id IS NULL
    AND reviewed_at IS NULL
  );

DROP POLICY IF EXISTS attendance_corrections_review
  ON public.attendance_corrections;
CREATE POLICY attendance_corrections_review
  ON public.attendance_corrections FOR UPDATE TO authenticated
  USING (
    status = 'pending'
    AND (
      SELECT public.can_review_attendance_correction(requested_by_staff_id)
    )
  )
  WITH CHECK (
    status IN ('approved', 'rejected')
    AND reviewed_by_profile_id = (SELECT auth.uid())
    AND reviewed_at IS NOT NULL
    AND (
      SELECT public.can_review_attendance_correction(requested_by_staff_id)
    )
  );

DROP POLICY IF EXISTS audit_logs_read_admin_hr ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_read_super_admin ON public.audit_logs;
CREATE POLICY audit_logs_read_super_admin
  ON public.audit_logs FOR SELECT TO authenticated
  USING ((SELECT public.current_app_role()) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS system_settings_admin_manage ON public.system_settings;
CREATE POLICY system_settings_admin_manage
  ON public.system_settings FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) = 'SUPER_ADMIN')
  WITH CHECK ((SELECT public.current_app_role()) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS notifications_read_recipient ON public.notifications;
CREATE POLICY notifications_read_recipient
  ON public.notifications FOR SELECT TO authenticated
  USING (
    recipient_profile_id = (SELECT auth.uid())
    OR (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
  );

DROP POLICY IF EXISTS notifications_insert_hr ON public.notifications;
CREATE POLICY notifications_insert_hr
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'));

COMMIT;
