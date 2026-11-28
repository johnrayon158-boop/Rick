BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

ALTER TABLE public.attendance_corrections
  ADD COLUMN IF NOT EXISTS supporting_explanation text;

UPDATE public.attendance_corrections
SET supporting_explanation =
  'Legacy request submitted before supporting explanations were collected.'
WHERE supporting_explanation IS NULL
   OR length(btrim(supporting_explanation)) = 0;

ALTER TABLE public.attendance_corrections
  ALTER COLUMN supporting_explanation SET NOT NULL,
  ALTER COLUMN supporting_explanation DROP DEFAULT;

ALTER TABLE public.attendance_corrections
  DROP CONSTRAINT IF EXISTS attendance_corrections_supporting_explanation_valid;
ALTER TABLE public.attendance_corrections
  ADD CONSTRAINT attendance_corrections_supporting_explanation_valid
  CHECK (
    length(btrim(supporting_explanation)) BETWEEN 1 AND 2000
  );

ALTER TABLE public.attendance_corrections
  DROP CONSTRAINT IF EXISTS attendance_corrections_reviewer_comment_valid;
ALTER TABLE public.attendance_corrections
  ADD CONSTRAINT attendance_corrections_reviewer_comment_valid
  CHECK (reviewer_comment IS NULL OR length(reviewer_comment) <= 2000);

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
      'attendance_correction_rejected'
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
  ELSIF TG_TABLE_NAME = 'attendance_corrections' THEN
    IF TG_OP = 'INSERT' THEN
      audit_action := 'attendance_correction_submitted';
    ELSIF NEW.status = 'approved' THEN
      audit_action := 'attendance_correction_approved';
    ELSIF NEW.status = 'rejected' THEN
      audit_action := 'attendance_correction_rejected';
    END IF;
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
    audit_action,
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

CREATE OR REPLACE FUNCTION public.guard_attendance_correction_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  IF OLD.status <> 'pending'
     OR NEW.status NOT IN ('approved', 'rejected')
     OR NEW.reviewed_by_profile_id IS DISTINCT FROM (SELECT auth.uid())
     OR NEW.reviewed_at IS NULL
     OR NOT public.can_review_attendance_correction(OLD.requested_by_staff_id)
  THEN
    RAISE EXCEPTION 'You are not authorized to review this correction request.'
      USING ERRCODE = '42501';
  END IF;

  IF (
    to_jsonb(NEW) - ARRAY[
      'status',
      'reviewed_by_profile_id',
      'reviewed_at',
      'reviewer_comment',
      'updated_at'
    ]
  ) IS DISTINCT FROM (
    to_jsonb(OLD) - ARRAY[
      'status',
      'reviewed_by_profile_id',
      'reviewed_at',
      'reviewer_comment',
      'updated_at'
    ]
  ) THEN
    RAISE EXCEPTION 'Submitted correction details cannot be changed.'
      USING ERRCODE = '55000';
  END IF;

  IF NEW.reviewer_comment IS NOT NULL
     AND length(NEW.reviewer_comment) > 2000
  THEN
    RAISE EXCEPTION 'Reviewer comments cannot exceed 2000 characters.'
      USING ERRCODE = '22023';
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS attendance_correction_review_guard
  ON public.attendance_corrections;
CREATE TRIGGER attendance_correction_review_guard
  BEFORE UPDATE ON public.attendance_corrections
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_attendance_correction_update();

CREATE OR REPLACE FUNCTION public.request_attendance_correction(
  p_attendance_day_id uuid,
  p_attendance_event_id uuid,
  p_proposed_event_type text,
  p_proposed_local_date date,
  p_proposed_local_time time without time zone,
  p_reason text,
  p_supporting_explanation text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile_id uuid := (SELECT auth.uid());
  v_staff_id uuid := (SELECT public.current_staff_id());
  v_timezone text;
  v_work_date date;
  v_proposed_occurred_at timestamptz;
  v_action text;
  v_request_id uuid;
BEGIN
  IF v_profile_id IS NULL
     OR (SELECT public.current_app_role()) <> 'STAFF'
     OR v_staff_id IS NULL
  THEN
    RAISE EXCEPTION 'Only authenticated staff can submit attendance corrections.'
      USING ERRCODE = '42501';
  END IF;

  IF p_proposed_event_type IS NULL
     OR p_proposed_event_type NOT IN (
    'check_in', 'check_out', 'break_start', 'break_end'
  )
     OR length(btrim(COALESCE(p_reason, ''))) NOT BETWEEN 3 AND 500
     OR length(btrim(COALESCE(p_supporting_explanation, '')))
        NOT BETWEEN 10 AND 2000
  THEN
    RAISE EXCEPTION 'Provide a valid event, reason, and supporting explanation.'
      USING ERRCODE = '22023';
  END IF;

  SELECT centre.timezone
  INTO v_timezone
  FROM public.staff AS staff
  JOIN public.centres AS centre ON centre.id = staff.centre_id
  WHERE staff.id = v_staff_id
    AND staff.profile_id = v_profile_id
    AND staff.employment_status = 'active';

  IF v_timezone IS NULL THEN
    RAISE EXCEPTION 'An active staff record and centre are required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT attendance_day.work_date
  INTO v_work_date
  FROM public.attendance_days AS attendance_day
  WHERE attendance_day.id = p_attendance_day_id
    AND attendance_day.staff_id = v_staff_id;

  IF v_work_date IS NULL THEN
    RAISE EXCEPTION 'The selected attendance day does not belong to your account.'
      USING ERRCODE = '42501';
  END IF;

  IF p_proposed_local_date IS DISTINCT FROM v_work_date THEN
    RAISE EXCEPTION 'The requested time must be on the selected attendance day.'
      USING ERRCODE = '22023';
  END IF;

  IF p_attendance_event_id IS NULL THEN
    v_action := 'insert';
  ELSE
    v_action := 'update';
    PERFORM 1
    FROM public.attendance_events AS event
    WHERE event.id = p_attendance_event_id
      AND event.attendance_day_id = p_attendance_day_id
      AND event.staff_id = v_staff_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'The selected original event does not belong to this day.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_proposed_occurred_at :=
    (p_proposed_local_date + p_proposed_local_time) AT TIME ZONE v_timezone;

  IF (v_proposed_occurred_at AT TIME ZONE v_timezone)::date <> v_work_date THEN
    RAISE EXCEPTION 'The requested time is invalid for the centre timezone.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.attendance_corrections (
    attendance_day_id,
    attendance_event_id,
    requested_by_staff_id,
    action,
    proposed_event_type,
    proposed_occurred_at,
    reason,
    supporting_explanation
  )
  VALUES (
    p_attendance_day_id,
    p_attendance_event_id,
    v_staff_id,
    v_action,
    p_proposed_event_type,
    v_proposed_occurred_at,
    btrim(p_reason),
    btrim(p_supporting_explanation)
  )
  RETURNING id INTO v_request_id;

  RETURN v_request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.review_attendance_correction(
  p_correction_id uuid,
  p_decision text,
  p_reviewer_comment text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile_id uuid := (SELECT auth.uid());
  v_requested_by_staff_id uuid;
BEGIN
  IF v_profile_id IS NULL
     OR p_decision NOT IN ('approved', 'rejected')
     OR (p_reviewer_comment IS NOT NULL
         AND length(p_reviewer_comment) > 2000)
  THEN
    RAISE EXCEPTION 'Provide a valid review decision and comment.'
      USING ERRCODE = '22023';
  END IF;

  SELECT correction.requested_by_staff_id
  INTO v_requested_by_staff_id
  FROM public.attendance_corrections AS correction
  WHERE correction.id = p_correction_id
    AND correction.status = 'pending'
  FOR UPDATE;

  IF v_requested_by_staff_id IS NULL
     OR NOT public.can_review_attendance_correction(v_requested_by_staff_id)
  THEN
    RAISE EXCEPTION 'You are not authorized to review this pending request.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.attendance_corrections
  SET status = p_decision,
      reviewed_by_profile_id = v_profile_id,
      reviewed_at = now(),
      reviewer_comment = NULLIF(btrim(COALESCE(p_reviewer_comment, '')), '')
  WHERE id = p_correction_id
    AND status = 'pending';

  RETURN p_correction_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.guard_attendance_correction_update()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_attendance_correction(
  uuid, uuid, text, date, time without time zone, text, text
) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_attendance_correction(uuid, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_attendance_correction(
  uuid, uuid, text, date, time without time zone, text, text
) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_attendance_correction(uuid, text, text)
  TO authenticated;

COMMIT;
