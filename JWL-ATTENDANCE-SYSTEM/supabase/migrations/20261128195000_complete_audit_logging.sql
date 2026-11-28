BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

ALTER TABLE public.audit_logs
  ADD COLUMN IF NOT EXISTS metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS ip_address inet,
  ADD COLUMN IF NOT EXISTS user_agent text;

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_metadata_object;
ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_metadata_object
  CHECK (jsonb_typeof(metadata) = 'object');

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_user_agent_length;
ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_user_agent_length
  CHECK (user_agent IS NULL OR length(user_agent) <= 1000);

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
      'report_exported'
    )
  );

CREATE INDEX IF NOT EXISTS audit_logs_created_at_lookup
  ON public.audit_logs (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS audit_logs_action_lookup
  ON public.audit_logs (action, created_at DESC);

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

CREATE OR REPLACE FUNCTION public.populate_audit_request_context()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  request_headers jsonb;
  candidate_ip text;
BEGIN
  BEGIN
    request_headers :=
      NULLIF(current_setting('request.headers', true), '')::jsonb;
  EXCEPTION
    WHEN invalid_text_representation THEN
      request_headers := NULL;
  END;

  IF request_headers IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.ip_address IS NULL THEN
    candidate_ip := COALESCE(
      NULLIF(btrim(request_headers ->> 'cf-connecting-ip'), ''),
      NULLIF(btrim(request_headers ->> 'x-real-ip'), ''),
      NULLIF(
        btrim(split_part(request_headers ->> 'x-forwarded-for', ',', 1)),
        ''
      )
    );

    IF candidate_ip IS NOT NULL THEN
      BEGIN
        NEW.ip_address := candidate_ip::inet;
      EXCEPTION
        WHEN invalid_text_representation THEN
          NEW.ip_address := NULL;
      END;
    END IF;
  END IF;

  IF NEW.user_agent IS NULL THEN
    NEW.user_agent := left(request_headers ->> 'user-agent', 1000);
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'Audit records are immutable.'
    USING ERRCODE = '55000';
END;
$function$;

DROP TRIGGER IF EXISTS audit_logs_request_context ON public.audit_logs;
CREATE TRIGGER audit_logs_request_context
  BEFORE INSERT ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.populate_audit_request_context();

DROP TRIGGER IF EXISTS audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_audit_log_mutation();

REVOKE ALL ON FUNCTION public.populate_audit_request_context()
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_audit_log_mutation()
  FROM PUBLIC, anon, authenticated;

REVOKE INSERT, UPDATE, DELETE ON TABLE public.audit_logs
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.audit_logs TO authenticated;

DROP POLICY IF EXISTS audit_logs_read_super_admin ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_read_admin_hr ON public.audit_logs;
CREATE POLICY audit_logs_read_admin_hr
  ON public.audit_logs FOR SELECT TO authenticated
  USING (
    (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
  );

COMMIT;
