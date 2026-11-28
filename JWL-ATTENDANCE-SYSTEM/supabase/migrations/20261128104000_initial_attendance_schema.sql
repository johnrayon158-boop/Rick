BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  display_name text NOT NULL,
  description text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT roles_name_format CHECK (name ~ '^[a-z][a-z0-9_]*$'),
  CONSTRAINT roles_display_name_not_empty CHECK (length(btrim(display_name)) > 0)
);

INSERT INTO public.roles (name, display_name, description)
VALUES
  ('staff', 'Staff', 'Staff attendance and personal profile access.'),
  ('manager', 'Manager', 'Manage staff assigned to managed departments or centres.'),
  ('hr', 'Human Resources', 'Manage staff, schedules, attendance, and corrections.'),
  ('admin', 'Administrator', 'Full application administration.')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES public.roles (id) ON DELETE RESTRICT,
  full_name text NOT NULL,
  phone text,
  avatar_storage_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT profiles_full_name_not_empty CHECK (length(btrim(full_name)) > 0)
);

CREATE TABLE IF NOT EXISTS public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  manager_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT departments_code_format CHECK (code ~ '^[a-z0-9][a-z0-9_-]*$'),
  CONSTRAINT departments_name_not_empty CHECK (length(btrim(name)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS departments_name_lower_unique
  ON public.departments (lower(name));

CREATE TABLE IF NOT EXISTS public.centres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  timezone text NOT NULL DEFAULT 'UTC',
  address text,
  manager_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT centres_code_format CHECK (code ~ '^[a-z0-9][a-z0-9_-]*$'),
  CONSTRAINT centres_name_not_empty CHECK (length(btrim(name)) > 0),
  CONSTRAINT centres_timezone_not_empty CHECK (length(btrim(timezone)) > 0)
);

CREATE UNIQUE INDEX IF NOT EXISTS centres_name_lower_unique
  ON public.centres (lower(name));

CREATE TABLE IF NOT EXISTS public.staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL UNIQUE REFERENCES public.profiles (id) ON DELETE RESTRICT,
  employee_number text NOT NULL UNIQUE,
  department_id uuid NOT NULL REFERENCES public.departments (id) ON DELETE RESTRICT,
  centre_id uuid NOT NULL REFERENCES public.centres (id) ON DELETE RESTRICT,
  job_title text NOT NULL,
  employment_status text NOT NULL DEFAULT 'active',
  hired_on date NOT NULL DEFAULT CURRENT_DATE,
  ended_on date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_employee_number_not_empty
    CHECK (length(btrim(employee_number)) > 0),
  CONSTRAINT staff_job_title_not_empty CHECK (length(btrim(job_title)) > 0),
  CONSTRAINT staff_employment_status_valid
    CHECK (employment_status IN ('active', 'on_leave', 'inactive', 'terminated')),
  CONSTRAINT staff_employment_dates_valid
    CHECK (ended_on IS NULL OR ended_on >= hired_on),
  CONSTRAINT staff_termination_date_valid
    CHECK (employment_status <> 'terminated' OR ended_on IS NOT NULL),
  CONSTRAINT staff_id_centre_unique UNIQUE (id, centre_id)
);

CREATE TABLE IF NOT EXISTS public.work_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL,
  centre_id uuid NOT NULL,
  day_of_week smallint NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  ends_next_day boolean NOT NULL DEFAULT false,
  unpaid_break_minutes smallint NOT NULL DEFAULT 0,
  effective_from date NOT NULL,
  effective_to date,
  created_by_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT work_schedules_day_of_week_valid CHECK (day_of_week BETWEEN 0 AND 6),
  CONSTRAINT work_schedules_times_valid CHECK (
    (NOT ends_next_day AND end_time > start_time)
    OR (ends_next_day AND end_time <= start_time)
  ),
  CONSTRAINT work_schedules_break_valid
    CHECK (unpaid_break_minutes >= 0 AND unpaid_break_minutes <= 720),
  CONSTRAINT work_schedules_break_within_shift CHECK (
    unpaid_break_minutes < floor(
      extract(epoch FROM (
        end_time - start_time
        + CASE WHEN ends_next_day THEN interval '24 hours' ELSE interval '0' END
      )) / 60
    )
  ),
  CONSTRAINT work_schedules_effective_dates_valid
    CHECK (effective_to IS NULL OR effective_to > effective_from),
  CONSTRAINT work_schedules_staff_centre_fkey
    FOREIGN KEY (staff_id, centre_id)
    REFERENCES public.staff (id, centre_id) ON DELETE RESTRICT,
  CONSTRAINT work_schedules_id_staff_centre_unique UNIQUE (id, staff_id, centre_id),
  CONSTRAINT work_schedules_no_overlapping_effective_periods
    EXCLUDE USING gist (
      staff_id WITH =,
      day_of_week WITH =,
      daterange(effective_from, effective_to, '[)') WITH &&
    )
);

CREATE INDEX IF NOT EXISTS work_schedules_staff_lookup
  ON public.work_schedules (staff_id, day_of_week, effective_from DESC);

CREATE INDEX IF NOT EXISTS work_schedules_centre_lookup
  ON public.work_schedules (centre_id, day_of_week);

CREATE TABLE IF NOT EXISTS public.attendance_days (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id uuid NOT NULL REFERENCES public.staff (id) ON DELETE RESTRICT,
  centre_id uuid NOT NULL REFERENCES public.centres (id) ON DELETE RESTRICT,
  work_date date NOT NULL,
  schedule_id uuid REFERENCES public.work_schedules (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'in_progress',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_days_status_valid
    CHECK (status IN ('in_progress', 'complete', 'review_required', 'excused')),
  CONSTRAINT attendance_days_staff_date_unique UNIQUE (staff_id, work_date),
  CONSTRAINT attendance_days_id_staff_unique UNIQUE (id, staff_id),
  CONSTRAINT attendance_days_id_staff_centre_unique UNIQUE (id, staff_id, centre_id),
  CONSTRAINT attendance_days_id_date_unique UNIQUE (id, work_date),
  CONSTRAINT attendance_days_schedule_staff_centre_fkey
    FOREIGN KEY (schedule_id, staff_id, centre_id)
    REFERENCES public.work_schedules (id, staff_id, centre_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS attendance_days_centre_date_lookup
  ON public.attendance_days (centre_id, work_date DESC);

CREATE TABLE IF NOT EXISTS public.daily_access_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  centre_id uuid NOT NULL REFERENCES public.centres (id) ON DELETE RESTRICT,
  valid_on date NOT NULL,
  code_hash text NOT NULL,
  valid_from timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daily_access_codes_hash_format
    CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  CONSTRAINT daily_access_codes_validity
    CHECK (expires_at > valid_from),
  CONSTRAINT daily_access_codes_revocation_valid
    CHECK (revoked_at IS NULL OR revoked_at >= created_at),
  CONSTRAINT daily_access_codes_centre_date_unique UNIQUE (centre_id, valid_on),
  CONSTRAINT daily_access_codes_id_centre_unique UNIQUE (id, centre_id)
);

CREATE INDEX IF NOT EXISTS daily_access_codes_active_lookup
  ON public.daily_access_codes (centre_id, valid_on, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS public.attendance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_day_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  centre_id uuid NOT NULL,
  daily_access_code_id uuid,
  event_type text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL,
  recorded_by_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_events_type_valid
    CHECK (event_type IN ('check_in', 'check_out', 'break_start', 'break_end')),
  CONSTRAINT attendance_events_source_valid
    CHECK (source IN ('access_code', 'correction', 'system')),
  CONSTRAINT attendance_events_source_code_valid
    CHECK (source <> 'access_code' OR daily_access_code_id IS NOT NULL),
  CONSTRAINT attendance_events_day_staff_centre_fkey
    FOREIGN KEY (attendance_day_id, staff_id, centre_id)
    REFERENCES public.attendance_days (id, staff_id, centre_id) ON DELETE RESTRICT,
  CONSTRAINT attendance_events_code_centre_fkey
    FOREIGN KEY (daily_access_code_id, centre_id)
    REFERENCES public.daily_access_codes (id, centre_id) ON DELETE RESTRICT,
  CONSTRAINT attendance_events_id_day_unique UNIQUE (id, attendance_day_id)
);

CREATE INDEX IF NOT EXISTS attendance_events_day_time_lookup
  ON public.attendance_events (attendance_day_id, occurred_at, id);

CREATE INDEX IF NOT EXISTS attendance_events_staff_time_lookup
  ON public.attendance_events (staff_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS attendance_events_access_code_lookup
  ON public.attendance_events (daily_access_code_id)
  WHERE daily_access_code_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.attendance_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attendance_day_id uuid NOT NULL REFERENCES public.attendance_days (id) ON DELETE RESTRICT,
  attendance_event_id uuid,
  requested_by_staff_id uuid NOT NULL REFERENCES public.staff (id) ON DELETE RESTRICT,
  action text NOT NULL,
  proposed_event_type text,
  proposed_occurred_at timestamptz,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  reviewed_by_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  reviewer_comment text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_corrections_action_valid
    CHECK (action IN ('insert', 'update', 'void')),
  CONSTRAINT attendance_corrections_event_type_valid
    CHECK (
      proposed_event_type IS NULL
      OR proposed_event_type IN ('check_in', 'check_out', 'break_start', 'break_end')
    ),
  CONSTRAINT attendance_corrections_reason_not_empty
    CHECK (length(btrim(reason)) > 0),
  CONSTRAINT attendance_corrections_status_valid
    CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT attendance_corrections_proposal_valid CHECK (
    (action = 'insert'
      AND attendance_event_id IS NULL
      AND proposed_event_type IS NOT NULL
      AND proposed_occurred_at IS NOT NULL)
    OR (action = 'update'
      AND attendance_event_id IS NOT NULL
      AND proposed_event_type IS NOT NULL
      AND proposed_occurred_at IS NOT NULL)
    OR (action = 'void'
      AND attendance_event_id IS NOT NULL
      AND proposed_event_type IS NULL
      AND proposed_occurred_at IS NULL)
  ),
  CONSTRAINT attendance_corrections_review_valid CHECK (
    (status = 'pending'
      AND reviewed_by_profile_id IS NULL
      AND reviewed_at IS NULL)
    OR (status IN ('approved', 'rejected')
      AND reviewed_at IS NOT NULL)
  ),
  CONSTRAINT attendance_corrections_event_day_fkey
    FOREIGN KEY (attendance_event_id, attendance_day_id)
    REFERENCES public.attendance_events (id, attendance_day_id) ON DELETE RESTRICT,
  CONSTRAINT attendance_corrections_day_requester_fkey
    FOREIGN KEY (attendance_day_id, requested_by_staff_id)
    REFERENCES public.attendance_days (id, staff_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS attendance_corrections_day_status_lookup
  ON public.attendance_corrections (attendance_day_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS attendance_corrections_requester_lookup
  ON public.attendance_corrections (requested_by_staff_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_table text NOT NULL,
  entity_id uuid NOT NULL,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT audit_logs_action_valid CHECK (action IN ('insert', 'update', 'delete')),
  CONSTRAINT audit_logs_entity_table_not_empty
    CHECK (length(btrim(entity_table)) > 0)
);

CREATE INDEX IF NOT EXISTS audit_logs_entity_lookup
  ON public.audit_logs (entity_table, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS audit_logs_actor_lookup
  ON public.audit_logs (actor_profile_id, created_at DESC)
  WHERE actor_profile_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.system_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key text NOT NULL UNIQUE,
  setting_value jsonb NOT NULL,
  description text NOT NULL DEFAULT '',
  updated_by_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT system_settings_key_format
    CHECK (setting_key ~ '^[a-z][a-z0-9_.-]*$')
);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_profile_id uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  category text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  action_url text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT notifications_category_not_empty
    CHECK (length(btrim(category)) > 0),
  CONSTRAINT notifications_title_not_empty
    CHECK (length(btrim(title)) > 0),
  CONSTRAINT notifications_body_not_empty
    CHECK (length(btrim(body)) > 0)
);

CREATE INDEX IF NOT EXISTS notifications_recipient_unread_lookup
  ON public.notifications (recipient_profile_id, created_at DESC)
  WHERE read_at IS NULL;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.validate_centre_timezone()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_timezone_names AS zone
    WHERE zone.name = NEW.timezone
  ) THEN
    RAISE EXCEPTION 'Unknown centre timezone: %', NEW.timezone
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS centres_timezone_validate ON public.centres;
CREATE TRIGGER centres_timezone_validate
  BEFORE INSERT OR UPDATE OF timezone ON public.centres
  FOR EACH ROW EXECUTE FUNCTION public.validate_centre_timezone();

CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT role.name
  FROM public.profiles AS profile
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE profile.id = (SELECT auth.uid())
$function$;

CREATE OR REPLACE FUNCTION public.current_role_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT profile.role_id
  FROM public.profiles AS profile
  WHERE profile.id = (SELECT auth.uid())
$function$;

CREATE OR REPLACE FUNCTION public.current_staff_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT staff.id
  FROM public.staff AS staff
  WHERE staff.profile_id = (SELECT auth.uid())
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_staff(target_staff_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT public.current_app_role()) IN ('admin', 'hr')
    OR (
      (SELECT public.current_app_role()) = 'manager'
      AND EXISTS (
        SELECT 1
        FROM public.staff AS target
        LEFT JOIN public.departments AS department
          ON department.id = target.department_id
        LEFT JOIN public.centres AS centre
          ON centre.id = target.centre_id
        WHERE target.id = target_staff_id
          AND (
            department.manager_profile_id = (SELECT auth.uid())
            OR centre.manager_profile_id = (SELECT auth.uid())
          )
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.can_manage_profile(target_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.staff AS staff
    WHERE staff.profile_id = target_profile_id
      AND public.can_manage_staff(staff.id)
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
    (SELECT public.current_app_role()) IN ('admin', 'hr')
    OR (
      (SELECT public.current_app_role()) = 'manager'
      AND EXISTS (
        SELECT 1
        FROM public.centres AS centre
        WHERE centre.id = target_centre_id
          AND centre.manager_profile_id = (SELECT auth.uid())
      )
    )
$function$;

CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.profiles (id, role_id, full_name, phone)
  SELECT
    NEW.id,
    role.id,
    COALESCE(
      NULLIF(btrim(NEW.raw_user_meta_data ->> 'full_name'), ''),
      NULLIF(split_part(COALESCE(NEW.email, ''), '@', 1), ''),
      'Staff'
    ),
    NEW.phone
  FROM public.roles AS role
  WHERE role.name = 'staff'
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
END;
$function$;

INSERT INTO public.profiles (id, role_id, full_name, phone)
SELECT
  auth_user.id,
  role.id,
  COALESCE(
    NULLIF(btrim(auth_user.raw_user_meta_data ->> 'full_name'), ''),
    NULLIF(split_part(COALESCE(auth_user.email, ''), '@', 1), ''),
    'Staff'
  ),
  auth_user.phone
FROM auth.users AS auth_user
CROSS JOIN public.roles AS role
WHERE role.name = 'staff'
ON CONFLICT (id) DO NOTHING;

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
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    old_row := to_jsonb(OLD);
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    new_row := to_jsonb(NEW);
  END IF;

  changed_row := COALESCE(new_row, old_row);
  row_id := (changed_row ->> 'id')::uuid;

  IF TG_TABLE_NAME = 'daily_access_codes' THEN
    old_row := old_row - 'code_hash';
    new_row := new_row - 'code_hash';
  END IF;

  INSERT INTO public.audit_logs (
    actor_profile_id,
    action,
    entity_table,
    entity_id,
    before_data,
    after_data
  )
  VALUES (
    (SELECT auth.uid()),
    lower(TG_OP),
    TG_TABLE_NAME,
    row_id,
    old_row,
    new_row
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.create_daily_access_code(
  p_centre_id uuid,
  p_valid_from timestamptz DEFAULT now(),
  p_valid_until timestamptz DEFAULT NULL
)
RETURNS TABLE (code_id uuid, access_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  centre_timezone text;
  code_date date;
  day_end timestamptz;
  code_expires_at timestamptz;
  generated_code text;
  generated_hash text;
  saved_code_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF NOT public.can_manage_centre(p_centre_id) THEN
    RAISE EXCEPTION 'Not authorized to create an access code for this centre.'
      USING ERRCODE = '42501';
  END IF;

  SELECT centre.timezone
  INTO centre_timezone
  FROM public.centres AS centre
  WHERE centre.id = p_centre_id
    AND centre.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Centre is unavailable.'
      USING ERRCODE = '22023';
  END IF;

  IF p_valid_from IS NULL THEN
    RAISE EXCEPTION 'A valid start time is required.'
      USING ERRCODE = '22023';
  END IF;

  code_date := (p_valid_from AT TIME ZONE centre_timezone)::date;
  day_end := ((code_date + 1)::timestamp AT TIME ZONE centre_timezone);
  code_expires_at := COALESCE(p_valid_until, day_end);

  IF code_expires_at <= p_valid_from OR code_expires_at > day_end THEN
    RAISE EXCEPTION 'Access code validity must end within its centre-local day.'
      USING ERRCODE = '22023';
  END IF;

  generated_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 24));
  generated_hash := encode(
    sha256(convert_to(lower(generated_code), 'UTF8')),
    'hex'
  );

  INSERT INTO public.daily_access_codes AS existing (
    centre_id,
    valid_on,
    code_hash,
    valid_from,
    expires_at,
    revoked_at,
    created_by_profile_id
  )
  VALUES (
    p_centre_id,
    code_date,
    generated_hash,
    p_valid_from,
    code_expires_at,
    NULL,
    (SELECT auth.uid())
  )
  ON CONFLICT (centre_id, valid_on) DO UPDATE
  SET code_hash = EXCLUDED.code_hash,
      valid_from = EXCLUDED.valid_from,
      expires_at = EXCLUDED.expires_at,
      revoked_at = NULL,
      created_by_profile_id = EXCLUDED.created_by_profile_id,
      updated_at = now()
  RETURNING existing.id INTO saved_code_id;

  RETURN QUERY SELECT saved_code_id, generated_code;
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
BEGIN
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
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

DROP TRIGGER IF EXISTS auth_user_profile_created ON auth.users;
CREATE TRIGGER auth_user_profile_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

DO $block$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'roles',
    'profiles',
    'departments',
    'centres',
    'staff',
    'work_schedules',
    'attendance_days',
    'daily_access_codes',
    'attendance_corrections',
    'system_settings',
    'notifications'
  ] LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS set_updated_at ON public.%I',
      table_name
    );
    EXECUTE format(
      'CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()',
      table_name
    );
  END LOOP;

  FOREACH table_name IN ARRAY ARRAY[
    'roles',
    'profiles',
    'departments',
    'centres',
    'staff',
    'work_schedules',
    'attendance_days',
    'daily_access_codes',
    'attendance_events',
    'attendance_corrections',
    'system_settings',
    'notifications'
  ] LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS audit_row_change ON public.%I',
      table_name
    );
    EXECUTE format(
      'CREATE TRIGGER audit_row_change AFTER INSERT OR UPDATE OR DELETE '
      'ON public.%I FOR EACH ROW EXECUTE FUNCTION public.audit_row_change()',
      table_name
    );
  END LOOP;
END;
$block$;

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.centres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_access_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance_corrections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS roles_read_authenticated ON public.roles;
CREATE POLICY roles_read_authenticated
  ON public.roles FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS roles_admin_manage ON public.roles;
CREATE POLICY roles_admin_manage
  ON public.roles FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) = 'admin')
  WITH CHECK ((SELECT public.current_app_role()) = 'admin');

DROP POLICY IF EXISTS departments_read_authenticated ON public.departments;
CREATE POLICY departments_read_authenticated
  ON public.departments FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS departments_hr_manage ON public.departments;
CREATE POLICY departments_hr_manage
  ON public.departments FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('admin', 'hr'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('admin', 'hr'));

DROP POLICY IF EXISTS centres_read_authenticated ON public.centres;
CREATE POLICY centres_read_authenticated
  ON public.centres FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS centres_hr_manage ON public.centres;
CREATE POLICY centres_hr_manage
  ON public.centres FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('admin', 'hr'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('admin', 'hr'));

DROP POLICY IF EXISTS profiles_read_authorized ON public.profiles;
CREATE POLICY profiles_read_authorized
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT public.current_app_role()) IN ('admin', 'hr')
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
  USING ((SELECT public.current_app_role()) = 'admin')
  WITH CHECK ((SELECT public.current_app_role()) = 'admin');

DROP POLICY IF EXISTS staff_read_authorized ON public.staff;
CREATE POLICY staff_read_authorized
  ON public.staff FOR SELECT TO authenticated
  USING (
    profile_id = (SELECT auth.uid())
    OR (SELECT public.can_manage_staff(id))
  );
DROP POLICY IF EXISTS staff_hr_manage ON public.staff;
CREATE POLICY staff_hr_manage
  ON public.staff FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('admin', 'hr'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('admin', 'hr'));

DROP POLICY IF EXISTS work_schedules_read_authorized ON public.work_schedules;
CREATE POLICY work_schedules_read_authorized
  ON public.work_schedules FOR SELECT TO authenticated
  USING (
    staff_id = (SELECT public.current_staff_id())
    OR (SELECT public.can_manage_staff(staff_id))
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
    staff_id = (SELECT public.current_staff_id())
    OR (SELECT public.can_manage_staff(staff_id))
  );

DROP POLICY IF EXISTS attendance_events_read_authorized ON public.attendance_events;
CREATE POLICY attendance_events_read_authorized
  ON public.attendance_events FOR SELECT TO authenticated
  USING (
    staff_id = (SELECT public.current_staff_id())
    OR (SELECT public.can_manage_staff(staff_id))
  );

DROP POLICY IF EXISTS daily_access_codes_read_managers ON public.daily_access_codes;
CREATE POLICY daily_access_codes_read_managers
  ON public.daily_access_codes FOR SELECT TO authenticated
  USING ((SELECT public.can_manage_centre(centre_id)));

DROP POLICY IF EXISTS attendance_corrections_read_authorized
  ON public.attendance_corrections;
CREATE POLICY attendance_corrections_read_authorized
  ON public.attendance_corrections FOR SELECT TO authenticated
  USING (
    requested_by_staff_id = (SELECT public.current_staff_id())
    OR (SELECT public.can_manage_staff(requested_by_staff_id))
  );
DROP POLICY IF EXISTS attendance_corrections_request_own
  ON public.attendance_corrections;
CREATE POLICY attendance_corrections_request_own
  ON public.attendance_corrections FOR INSERT TO authenticated
  WITH CHECK (
    requested_by_staff_id = (SELECT public.current_staff_id())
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
    AND (SELECT public.can_manage_staff(requested_by_staff_id))
  )
  WITH CHECK (
    status IN ('approved', 'rejected')
    AND reviewed_by_profile_id = (SELECT auth.uid())
    AND reviewed_at IS NOT NULL
    AND (SELECT public.can_manage_staff(requested_by_staff_id))
  );

DROP POLICY IF EXISTS audit_logs_read_admin_hr ON public.audit_logs;
CREATE POLICY audit_logs_read_admin_hr
  ON public.audit_logs FOR SELECT TO authenticated
  USING ((SELECT public.current_app_role()) IN ('admin', 'hr'));

DROP POLICY IF EXISTS system_settings_admin_manage ON public.system_settings;
CREATE POLICY system_settings_admin_manage
  ON public.system_settings FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) = 'admin')
  WITH CHECK ((SELECT public.current_app_role()) = 'admin');

DROP POLICY IF EXISTS notifications_read_recipient ON public.notifications;
CREATE POLICY notifications_read_recipient
  ON public.notifications FOR SELECT TO authenticated
  USING (
    recipient_profile_id = (SELECT auth.uid())
    OR (SELECT public.current_app_role()) IN ('admin', 'hr')
  );
DROP POLICY IF EXISTS notifications_insert_hr ON public.notifications;
CREATE POLICY notifications_insert_hr
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.current_app_role()) IN ('admin', 'hr'));
DROP POLICY IF EXISTS notifications_update_recipient ON public.notifications;
CREATE POLICY notifications_update_recipient
  ON public.notifications FOR UPDATE TO authenticated
  USING (recipient_profile_id = (SELECT auth.uid()))
  WITH CHECK (recipient_profile_id = (SELECT auth.uid()));

REVOKE ALL ON TABLE
  public.roles,
  public.profiles,
  public.departments,
  public.centres,
  public.staff,
  public.work_schedules,
  public.attendance_days,
  public.attendance_events,
  public.daily_access_codes,
  public.attendance_corrections,
  public.audit_logs,
  public.system_settings,
  public.notifications
FROM anon, authenticated;

GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT ON TABLE
  public.roles,
  public.profiles,
  public.departments,
  public.centres,
  public.staff,
  public.work_schedules,
  public.attendance_days,
  public.attendance_events,
  public.daily_access_codes,
  public.attendance_corrections,
  public.audit_logs,
  public.system_settings,
  public.notifications
TO authenticated;

GRANT INSERT, UPDATE, DELETE ON TABLE public.roles TO authenticated;
GRANT UPDATE (full_name, phone, avatar_storage_path, role_id)
  ON TABLE public.profiles TO authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE
  public.departments,
  public.centres,
  public.staff,
  public.work_schedules,
  public.system_settings
TO authenticated;
GRANT INSERT ON TABLE public.attendance_corrections TO authenticated;
GRANT UPDATE (
  status,
  reviewed_by_profile_id,
  reviewed_at,
  reviewer_comment
) ON TABLE public.attendance_corrections TO authenticated;
GRANT INSERT (
  recipient_profile_id,
  category,
  title,
  body,
  action_url
) ON TABLE public.notifications TO authenticated;
GRANT UPDATE (read_at) ON TABLE public.notifications TO authenticated;

REVOKE ALL ON FUNCTION public.current_app_role() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_role_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.current_staff_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_staff(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_profile(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_manage_centre(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_daily_access_code(uuid, timestamptz, timestamptz)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_attendance_event(text, text)
  FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_app_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_role_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.current_staff_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_staff(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_manage_centre(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_daily_access_code(uuid, timestamptz, timestamptz)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_attendance_event(text, text)
  TO authenticated;

COMMIT;
