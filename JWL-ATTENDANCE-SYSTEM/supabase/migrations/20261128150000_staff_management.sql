BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_action_valid;
ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_action_valid
  CHECK (action IN ('insert', 'update', 'delete', 'password_reset_requested'));

CREATE UNIQUE INDEX IF NOT EXISTS staff_employee_number_case_insensitive_unique
  ON public.staff (lower(employee_number));

REVOKE INSERT, UPDATE, DELETE ON TABLE
  public.staff,
  public.work_schedules
FROM authenticated;

CREATE OR REPLACE FUNCTION public.admin_search_staff(
  p_search text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_centre_id uuid DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 25
)
RETURNS TABLE(staff_data jsonb, total_count bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL
    OR coalesce(
      (SELECT public.current_app_role()),
      ''
    ) NOT IN ('SUPER_ADMIN', 'HR_MANAGER')
  THEN
    RAISE EXCEPTION 'You are not authorized to view staff management.'
      USING ERRCODE = '42501';
  END IF;

  IF p_page IS NULL OR p_page < 1 OR p_page > 10000
    OR p_page_size IS NULL OR p_page_size < 1 OR p_page_size > 100
    OR length(coalesce(p_search, '')) > 100
  THEN
    RAISE EXCEPTION 'Invalid staff directory page.'
      USING ERRCODE = '22023';
  END IF;

  IF p_status IS NOT NULL AND p_status NOT IN (
    'active', 'on_leave', 'inactive', 'terminated'
  ) THEN
    RAISE EXCEPTION 'Invalid staff status filter.'
      USING ERRCODE = '22023';
  END IF;

  RETURN QUERY
  WITH filtered AS (
    SELECT
      staff.id,
      staff.profile_id,
      staff.employee_number,
      staff.job_title,
      staff.employment_status,
      staff.hired_on,
      profile.full_name,
      profile.phone,
      department.id AS department_id,
      department.code AS department_code,
      department.name AS department_name,
      centre.id AS centre_id,
      centre.code AS centre_code,
      centre.name AS centre_name
    FROM public.staff AS staff
    JOIN public.profiles AS profile ON profile.id = staff.profile_id
    JOIN public.departments AS department ON department.id = staff.department_id
    JOIN public.centres AS centre ON centre.id = staff.centre_id
    WHERE (p_status IS NULL OR staff.employment_status = p_status)
      AND (p_department_id IS NULL OR staff.department_id = p_department_id)
      AND (p_centre_id IS NULL OR staff.centre_id = p_centre_id)
      AND (
        nullif(btrim(p_search), '') IS NULL
        OR position(lower(btrim(p_search)) IN lower(concat_ws(
          ' ',
          profile.full_name,
          staff.employee_number,
          staff.job_title
        ))) > 0
      )
  ),
  counted AS (
    SELECT filtered.*, count(*) OVER () AS total_count
    FROM filtered
  )
  SELECT
    jsonb_build_object(
      'id', counted.id,
      'profile_id', counted.profile_id,
      'employee_number', counted.employee_number,
      'job_title', counted.job_title,
      'employment_status', counted.employment_status,
      'hired_on', counted.hired_on,
      'profile', jsonb_build_object(
        'full_name', counted.full_name,
        'phone', counted.phone
      ),
      'department', jsonb_build_object(
        'id', counted.department_id,
        'code', counted.department_code,
        'name', counted.department_name
      ),
      'centre', jsonb_build_object(
        'id', counted.centre_id,
        'code', counted.centre_code,
        'name', counted.centre_name
      )
    ),
    counted.total_count
  FROM counted
  ORDER BY counted.employee_number
  LIMIT p_page_size
  OFFSET (p_page - 1) * p_page_size;
END;
$function$;

ALTER TABLE public.work_schedules
  DROP CONSTRAINT IF EXISTS work_schedules_staff_centre_fkey;

DO $block$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.work_schedules'::regclass
      AND conname = 'work_schedules_staff_fkey'
  ) THEN
    ALTER TABLE public.work_schedules
      ADD CONSTRAINT work_schedules_staff_fkey
      FOREIGN KEY (staff_id) REFERENCES public.staff (id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.work_schedules'::regclass
      AND conname = 'work_schedules_centre_fkey'
  ) THEN
    ALTER TABLE public.work_schedules
      ADD CONSTRAINT work_schedules_centre_fkey
      FOREIGN KEY (centre_id) REFERENCES public.centres (id) ON DELETE RESTRICT;
  END IF;
END;
$block$;

CREATE OR REPLACE FUNCTION public.admin_save_staff_record(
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
  v_actor_id uuid := (SELECT auth.uid());
  v_profile_id uuid;
  v_staff_id uuid;
  v_current_centre_id uuid;
BEGIN
  IF v_actor_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF coalesce(
    (SELECT public.current_app_role()),
    ''
  ) NOT IN ('SUPER_ADMIN', 'HR_MANAGER') THEN
    RAISE EXCEPTION 'You are not authorized to manage staff.'
      USING ERRCODE = '42501';
  END IF;

  IF p_employee_number IS NULL
    OR length(btrim(p_employee_number)) = 0
    OR p_department_id IS NULL
    OR p_centre_id IS NULL
    OR p_job_title IS NULL
    OR length(btrim(p_job_title)) = 0
    OR p_full_name IS NULL
    OR length(btrim(p_full_name)) = 0
    OR length(btrim(p_full_name)) > 200
    OR length(btrim(p_employee_number)) > 80
    OR length(btrim(p_job_title)) > 120
    OR length(btrim(coalesce(p_phone, ''))) > 40
  THEN
    RAISE EXCEPTION 'Staff ID, name, and job title are required.'
      USING ERRCODE = '22023';
  END IF;

  IF p_employment_status IS NULL
    OR p_employment_status NOT IN ('active', 'inactive', 'on_leave')
  THEN
    RAISE EXCEPTION 'Unsupported employment status.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.departments AS department
    WHERE department.id = p_department_id
      AND (
        department.is_active
        OR EXISTS (
          SELECT 1
          FROM public.staff AS existing
          WHERE existing.id = p_staff_id
            AND existing.department_id = department.id
        )
      )
  ) OR NOT EXISTS (
    SELECT 1
    FROM public.centres AS centre
    WHERE centre.id = p_centre_id
      AND (
        centre.is_active
        OR EXISTS (
          SELECT 1
          FROM public.staff AS existing
          WHERE existing.id = p_staff_id
            AND existing.centre_id = centre.id
        )
      )
  ) THEN
    RAISE EXCEPTION 'Choose an active department and centre.'
      USING ERRCODE = '23514';
  END IF;

  IF p_effective_from IS NULL OR p_effective_from < current_date
    OR (p_staff_id IS NOT NULL AND p_effective_from = current_date)
  THEN
    RAISE EXCEPTION 'Schedule changes must start today for new staff or on a future date for existing staff.'
      USING ERRCODE = '22023';
  END IF;

  IF p_schedules IS NULL OR jsonb_typeof(p_schedules) <> 'array' THEN
    RAISE EXCEPTION 'A weekly schedule is required.'
      USING ERRCODE = '22023';
  END IF;

  IF jsonb_array_length(p_schedules) = 0 THEN
    RAISE EXCEPTION 'At least one weekly workday is required.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_schedules) AS schedule(
      day_of_week integer,
      start_time time,
      end_time time,
      ends_next_day boolean,
      unpaid_break_minutes integer
    )
    WHERE schedule.day_of_week NOT BETWEEN 0 AND 6
      OR schedule.start_time IS NULL
      OR schedule.end_time IS NULL
      OR schedule.ends_next_day IS NULL
      OR schedule.unpaid_break_minutes IS NULL
      OR schedule.unpaid_break_minutes < 0
      OR schedule.unpaid_break_minutes > 720
      OR (NOT schedule.ends_next_day AND schedule.end_time <= schedule.start_time)
      OR (schedule.ends_next_day AND schedule.end_time > schedule.start_time)
      OR schedule.unpaid_break_minutes >= floor(
        extract(epoch FROM (
          schedule.end_time - schedule.start_time
          + CASE WHEN schedule.ends_next_day
            THEN interval '24 hours'
            ELSE interval '0 hours'
          END
        )) / 60
      )
  ) THEN
    RAISE EXCEPTION 'One or more work schedule entries are invalid.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT schedule.day_of_week
    FROM jsonb_to_recordset(p_schedules) AS schedule(day_of_week integer)
    GROUP BY schedule.day_of_week
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'A weekday may only have one schedule.'
      USING ERRCODE = '22023';
  END IF;

  IF p_staff_id IS NULL THEN
    IF p_profile_id IS NULL THEN
      RAISE EXCEPTION 'An invited Supabase user is required.'
        USING ERRCODE = '22023';
    END IF;

    SELECT profile.id
    INTO v_profile_id
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = p_profile_id
      AND role.name = 'STAFF'
    FOR UPDATE OF profile;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The invited account does not have the STAFF role.'
        USING ERRCODE = '42501';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.staff AS staff WHERE staff.profile_id = v_profile_id
    ) THEN
      RAISE EXCEPTION 'A staff record already exists for this account.'
        USING ERRCODE = '23505';
    END IF;

    UPDATE public.profiles
    SET full_name = btrim(p_full_name),
        phone = nullif(btrim(p_phone), '')
    WHERE id = v_profile_id;

    INSERT INTO public.staff (
      profile_id,
      employee_number,
      department_id,
      centre_id,
      job_title,
      employment_status
    )
    VALUES (
      v_profile_id,
      btrim(p_employee_number),
      p_department_id,
      p_centre_id,
      btrim(p_job_title),
      p_employment_status
    )
    RETURNING id INTO v_staff_id;
  ELSE
    SELECT staff.profile_id, staff.centre_id
    INTO v_profile_id, v_current_centre_id
    FROM public.staff AS staff
    WHERE staff.id = p_staff_id
    FOR UPDATE;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Staff record not found.'
        USING ERRCODE = 'P0002';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.staff AS staff
      WHERE staff.id = p_staff_id
        AND staff.employment_status = 'terminated'
    ) THEN
      RAISE EXCEPTION 'Terminated staff records cannot be edited.'
        USING ERRCODE = '23514';
    END IF;

    IF NOT EXISTS (
      SELECT 1
      FROM public.profiles AS profile
      JOIN public.roles AS role ON role.id = profile.role_id
      WHERE profile.id = v_profile_id
        AND role.name = 'STAFF'
    ) THEN
      RAISE EXCEPTION 'Only STAFF accounts can be managed here.'
        USING ERRCODE = '42501';
    END IF;

    IF p_centre_id <> v_current_centre_id
      AND EXISTS (
        SELECT 1
        FROM public.attendance_days AS day
        WHERE day.staff_id = p_staff_id
          AND day.centre_id = v_current_centre_id
          AND day.status = 'in_progress'
      )
    THEN
      RAISE EXCEPTION 'The staff member has an open attendance day at their current centre.'
        USING ERRCODE = '23514';
    END IF;

    UPDATE public.profiles
    SET full_name = btrim(p_full_name),
        phone = nullif(btrim(p_phone), '')
    WHERE id = v_profile_id;

    UPDATE public.staff
    SET employee_number = btrim(p_employee_number),
        department_id = p_department_id,
        centre_id = p_centre_id,
        job_title = btrim(p_job_title),
        employment_status = p_employment_status
    WHERE id = p_staff_id;

    v_staff_id := p_staff_id;
  END IF;

  UPDATE public.work_schedules
  SET effective_to = p_effective_from
  WHERE staff_id = v_staff_id
    AND effective_from < p_effective_from
    AND (effective_to IS NULL OR effective_to > p_effective_from);

  DELETE FROM public.work_schedules
  WHERE staff_id = v_staff_id
    AND effective_from >= p_effective_from;

  INSERT INTO public.work_schedules (
    staff_id,
    centre_id,
    day_of_week,
    start_time,
    end_time,
    ends_next_day,
    unpaid_break_minutes,
    effective_from,
    created_by_profile_id
  )
  SELECT
    v_staff_id,
    p_centre_id,
    schedule.day_of_week,
    schedule.start_time,
    schedule.end_time,
    schedule.ends_next_day,
    schedule.unpaid_break_minutes,
    p_effective_from,
    v_actor_id
  FROM jsonb_to_recordset(p_schedules) AS schedule(
    day_of_week smallint,
    start_time time,
    end_time time,
    ends_next_day boolean,
    unpaid_break_minutes smallint
  );

  RETURN v_staff_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.audit_staff_password_reset_request(
  p_staff_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_profile_id uuid;
  v_audit_id uuid;
BEGIN
  IF v_actor_id IS NULL
    OR coalesce(
      (SELECT public.current_app_role()),
      ''
    ) NOT IN ('SUPER_ADMIN', 'HR_MANAGER')
  THEN
    RAISE EXCEPTION 'You are not authorized to reset staff passwords.'
      USING ERRCODE = '42501';
  END IF;

  SELECT staff.profile_id
  INTO v_profile_id
  FROM public.staff AS staff
  JOIN public.profiles AS profile ON profile.id = staff.profile_id
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE staff.id = p_staff_id;

  IF NOT FOUND OR NOT EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    JOIN public.roles AS role ON role.id = profile.role_id
    WHERE profile.id = v_profile_id
      AND role.name = 'STAFF'
  ) THEN
    RAISE EXCEPTION 'Staff record not found.'
      USING ERRCODE = 'P0002';
  END IF;

  INSERT INTO public.audit_logs (
    actor_profile_id,
    action,
    entity_table,
    entity_id,
    after_data
  )
  VALUES (
    v_actor_id,
    'password_reset_requested',
    'staff',
    p_staff_id,
    jsonb_build_object('target_profile_id', v_profile_id, 'delivery', 'email')
  )
  RETURNING id INTO v_audit_id;

  RETURN v_audit_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_set_staff_status(
  p_staff_id uuid,
  p_employment_status text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_updated_status text;
BEGIN
  IF v_actor_id IS NULL
    OR coalesce(
      (SELECT public.current_app_role()),
      ''
    ) NOT IN ('SUPER_ADMIN', 'HR_MANAGER')
  THEN
    RAISE EXCEPTION 'You are not authorized to manage staff.'
      USING ERRCODE = '42501';
  END IF;

  IF p_employment_status NOT IN ('active', 'inactive') THEN
    RAISE EXCEPTION 'Only active or inactive status can be toggled.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.staff AS staff
    WHERE staff.id = p_staff_id
      AND staff.employment_status = 'terminated'
  ) THEN
    RAISE EXCEPTION 'Terminated staff accounts cannot be reactivated.'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.staff AS staff
  SET employment_status = p_employment_status
  FROM public.profiles AS profile
  JOIN public.roles AS role ON role.id = profile.role_id
  WHERE staff.id = p_staff_id
    AND profile.id = staff.profile_id
    AND role.name = 'STAFF'
  RETURNING staff.employment_status INTO v_updated_status;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Staff record not found.'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN v_updated_status;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_save_staff_record(
  uuid, uuid, text, uuid, uuid, text, text, text, text, date, jsonb
) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_search_staff(
  text, text, uuid, uuid, integer, integer
) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.audit_staff_password_reset_request(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_staff_status(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_staff_record(
  uuid, uuid, text, uuid, uuid, text, text, text, text, date, jsonb
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_search_staff(
  text, text, uuid, uuid, integer, integer
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.audit_staff_password_reset_request(uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_staff_status(uuid, text)
  TO authenticated;

COMMIT;
