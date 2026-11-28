BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

ALTER TABLE public.roles
  DROP CONSTRAINT IF EXISTS roles_name_format;

UPDATE public.roles
SET name = CASE name
  WHEN 'admin' THEN 'SUPER_ADMIN'
  WHEN 'hr' THEN 'HR_MANAGER'
  WHEN 'manager' THEN 'CENTRE_MANAGER'
  WHEN 'staff' THEN 'STAFF'
END
WHERE name IN ('admin', 'hr', 'manager', 'staff');

ALTER TABLE public.roles
  ADD CONSTRAINT roles_name_format
  CHECK (name ~ '^[A-Z][A-Z0-9_]*$');

CREATE OR REPLACE FUNCTION public.can_manage_staff(target_staff_id uuid)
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

CREATE OR REPLACE FUNCTION public.can_manage_centre(target_centre_id uuid)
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
  WHERE role.name = 'STAFF'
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
WHERE role.name = 'STAFF'
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS roles_admin_manage ON public.roles;
CREATE POLICY roles_admin_manage
  ON public.roles FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) = 'SUPER_ADMIN')
  WITH CHECK ((SELECT public.current_app_role()) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS departments_hr_manage ON public.departments;
CREATE POLICY departments_hr_manage
  ON public.departments FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'));

DROP POLICY IF EXISTS centres_hr_manage ON public.centres;
CREATE POLICY centres_hr_manage
  ON public.centres FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'));

DROP POLICY IF EXISTS profiles_read_authorized ON public.profiles;
CREATE POLICY profiles_read_authorized
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR (SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER')
    OR (SELECT public.can_manage_profile(id))
  );

DROP POLICY IF EXISTS profiles_update_admin ON public.profiles;
CREATE POLICY profiles_update_admin
  ON public.profiles FOR UPDATE TO authenticated
  USING ((SELECT public.current_app_role()) = 'SUPER_ADMIN')
  WITH CHECK ((SELECT public.current_app_role()) = 'SUPER_ADMIN');

DROP POLICY IF EXISTS staff_hr_manage ON public.staff;
CREATE POLICY staff_hr_manage
  ON public.staff FOR ALL TO authenticated
  USING ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'))
  WITH CHECK ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'));

DROP POLICY IF EXISTS audit_logs_read_admin_hr ON public.audit_logs;
CREATE POLICY audit_logs_read_admin_hr
  ON public.audit_logs FOR SELECT TO authenticated
  USING ((SELECT public.current_app_role()) IN ('SUPER_ADMIN', 'HR_MANAGER'));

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
