BEGIN;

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
  v_centre_timezone text;
  v_previous_timezone text;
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

  SELECT centre.timezone
  INTO v_centre_timezone
  FROM public.centres AS centre
  WHERE centre.id = p_centre_id
    AND centre.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Choose an active centre.'
      USING ERRCODE = '22023';
  END IF;

  v_previous_timezone := current_setting('TimeZone');
  PERFORM set_config('TimeZone', v_centre_timezone, true);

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

  PERFORM set_config('TimeZone', v_previous_timezone, true);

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

COMMIT;
