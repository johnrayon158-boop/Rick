BEGIN;

SET LOCAL search_path = public, extensions, pg_catalog;

CREATE TABLE IF NOT EXISTS public.workplace_locations (
  id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  centre_id uuid PRIMARY KEY REFERENCES public.centres (id) ON DELETE RESTRICT,
  latitude numeric(9, 6) NOT NULL,
  longitude numeric(9, 6) NOT NULL,
  radius_meters integer NOT NULL DEFAULT 150,
  updated_by_profile_id uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT workplace_locations_latitude_valid
    CHECK (latitude BETWEEN -90 AND 90),
  CONSTRAINT workplace_locations_longitude_valid
    CHECK (longitude BETWEEN -180 AND 180),
  CONSTRAINT workplace_locations_radius_valid
    CHECK (radius_meters BETWEEN 25 AND 5000)
);

ALTER TABLE public.workplace_locations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.workplace_locations FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.workplace_locations TO authenticated;

DROP POLICY IF EXISTS workplace_locations_super_admin_manage
  ON public.workplace_locations;
CREATE POLICY workplace_locations_super_admin_manage
  ON public.workplace_locations FOR SELECT TO authenticated
  USING ((SELECT public.current_app_role()) = 'SUPER_ADMIN');

DROP TRIGGER IF EXISTS set_updated_at ON public.workplace_locations;
CREATE TRIGGER set_updated_at
  BEFORE UPDATE ON public.workplace_locations
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS audit_row_change ON public.workplace_locations;
CREATE TRIGGER audit_row_change
  AFTER INSERT OR UPDATE OR DELETE ON public.workplace_locations
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_row_change();

CREATE TABLE IF NOT EXISTS public.attendance_event_location_checks (
  id uuid NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  attendance_event_id uuid PRIMARY KEY
    REFERENCES public.attendance_events (id) ON DELETE RESTRICT,
  location_status text NOT NULL,
  radius_meters integer NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT attendance_event_location_status_valid
    CHECK (
      location_status IN ('inside', 'outside', 'uncertain', 'unavailable')
    ),
  CONSTRAINT attendance_event_location_radius_valid
    CHECK (radius_meters BETWEEN 25 AND 5000)
);

ALTER TABLE public.attendance_event_location_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.attendance_event_location_checks
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.attendance_event_location_checks TO authenticated;

DROP POLICY IF EXISTS attendance_event_location_checks_read_authorized
  ON public.attendance_event_location_checks;
CREATE POLICY attendance_event_location_checks_read_authorized
  ON public.attendance_event_location_checks FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attendance_events AS event
      WHERE event.id = attendance_event_id
        AND (
          event.staff_id = (SELECT public.current_staff_id())
          OR (SELECT public.can_view_staff(event.staff_id))
        )
    )
  );

DROP TRIGGER IF EXISTS audit_row_change
  ON public.attendance_event_location_checks;
CREATE TRIGGER audit_row_change
  AFTER INSERT OR UPDATE OR DELETE
  ON public.attendance_event_location_checks
  FOR EACH ROW
  EXECUTE FUNCTION public.audit_row_change();

INSERT INTO public.system_settings (
  setting_key,
  setting_value,
  description
)
VALUES (
  'attendance.location_verification',
  '{"enabled":false,"outside_behavior":"prevent"}'::jsonb,
  'Optional workplace location verification for attendance.'
)
ON CONFLICT (setting_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.admin_save_location_verification(
  p_enabled boolean,
  p_outside_behavior text,
  p_locations jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_role text := (SELECT public.current_app_role());
  v_location jsonb;
  v_centre_id uuid;
  v_latitude numeric;
  v_longitude numeric;
  v_radius_meters integer;
BEGIN
  IF v_actor_id IS NULL
     OR v_role IS DISTINCT FROM 'SUPER_ADMIN'
  THEN
    RAISE EXCEPTION 'Only Super Admin can change location settings.'
      USING ERRCODE = '42501';
  END IF;

  IF p_enabled IS NULL
     OR p_outside_behavior NOT IN ('prevent', 'flag')
     OR p_locations IS NULL
     OR jsonb_typeof(p_locations) <> 'array'
  THEN
    RAISE EXCEPTION 'Invalid workplace location settings.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_locations) AS item(value)
    GROUP BY item.value ->> 'centre_id'
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'A centre can have only one authorised workplace location.'
      USING ERRCODE = '22023';
  END IF;

  FOR v_location IN
    SELECT item.value
    FROM jsonb_array_elements(p_locations) AS item(value)
  LOOP
    v_centre_id := (v_location ->> 'centre_id')::uuid;
    v_latitude := (v_location ->> 'latitude')::numeric;
    v_longitude := (v_location ->> 'longitude')::numeric;
    v_radius_meters := (v_location ->> 'radius_meters')::integer;

    IF v_latitude IS NULL OR v_latitude NOT BETWEEN -90 AND 90
       OR v_longitude IS NULL OR v_longitude NOT BETWEEN -180 AND 180
       OR v_radius_meters IS NULL OR v_radius_meters NOT BETWEEN 25 AND 5000
       OR NOT EXISTS (
         SELECT 1
         FROM public.centres AS centre
         WHERE centre.id = v_centre_id
           AND centre.is_active
       )
    THEN
      RAISE EXCEPTION 'A workplace location has invalid coordinates, radius, or centre.'
        USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.workplace_locations (
      centre_id,
      latitude,
      longitude,
      radius_meters,
      updated_by_profile_id
    )
    VALUES (
      v_centre_id,
      v_latitude,
      v_longitude,
      v_radius_meters,
      v_actor_id
    )
    ON CONFLICT (centre_id) DO UPDATE
    SET latitude = EXCLUDED.latitude,
        longitude = EXCLUDED.longitude,
        radius_meters = EXCLUDED.radius_meters,
        updated_by_profile_id = EXCLUDED.updated_by_profile_id
    WHERE public.workplace_locations.latitude IS DISTINCT FROM EXCLUDED.latitude
       OR public.workplace_locations.longitude IS DISTINCT FROM EXCLUDED.longitude
       OR public.workplace_locations.radius_meters IS DISTINCT FROM EXCLUDED.radius_meters;
  END LOOP;

  DELETE FROM public.workplace_locations AS location
  WHERE NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(p_locations) AS item(value)
    WHERE item.value ->> 'centre_id' = location.centre_id::text
  );

  IF p_enabled AND EXISTS (
    SELECT 1
    FROM public.centres AS centre
    WHERE centre.is_active
      AND NOT EXISTS (
        SELECT 1
        FROM public.workplace_locations AS location
        WHERE location.centre_id = centre.id
      )
  ) THEN
    RAISE EXCEPTION
      'Configure an authorised workplace location for every active centre before enabling verification.'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.system_settings (
    setting_key,
    setting_value,
    description,
    updated_by_profile_id
  )
  VALUES (
    'attendance.location_verification',
    jsonb_build_object(
      'enabled', p_enabled,
      'outside_behavior', p_outside_behavior
    ),
    'Optional workplace location verification for attendance.',
    v_actor_id
  )
  ON CONFLICT (setting_key) DO UPDATE
  SET setting_value = EXCLUDED.setting_value,
      updated_by_profile_id = EXCLUDED.updated_by_profile_id
  WHERE public.system_settings.setting_value IS DISTINCT FROM EXCLUDED.setting_value;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_attendance_location_settings()
RETURNS TABLE (
  enabled boolean,
  outside_behavior text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_setting jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  SELECT setting.setting_value
  INTO v_setting
  FROM public.system_settings AS setting
  WHERE setting.setting_key = 'attendance.location_verification';

  RETURN QUERY
  SELECT
    COALESCE((v_setting ->> 'enabled')::boolean, false),
    COALESCE(v_setting ->> 'outside_behavior', 'prevent');
END;
$function$;

DO $block$
BEGIN
  IF to_regprocedure(
    'public.record_attendance_event_core(text,text,uuid)'
  ) IS NULL THEN
    ALTER FUNCTION public.record_attendance_event(text, text, uuid)
      RENAME TO record_attendance_event_core;
  END IF;
END;
$block$;

REVOKE ALL ON FUNCTION public.record_attendance_event_core(text, text, uuid)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.record_attendance_event_with_location(
  p_access_code text,
  p_event_type text,
  p_request_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_accuracy_meters double precision
)
RETURNS TABLE (
  event_id uuid,
  location_status text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_profile_id uuid := (SELECT auth.uid());
  v_role text := (SELECT public.current_app_role());
  v_staff_id uuid;
  v_centre_id uuid;
  v_setting jsonb;
  v_location record;
  v_enabled boolean := false;
  v_outside_behavior text := 'prevent';
  v_location_status text;
  v_request_hash text;
  v_existing_event_id uuid;
  v_existing_request_hash text;
  v_existing_location_status text;
  v_core_event_id uuid;
  v_distance_radians double precision;
  v_distance_meters double precision;
BEGIN
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = '28000';
  END IF;

  IF v_role IS NULL OR v_role NOT IN ('SUPER_ADMIN', 'STAFF') THEN
    RAISE EXCEPTION 'This role cannot record attendance.'
      USING ERRCODE = '42501';
  END IF;

  IF lower(btrim(p_event_type)) NOT IN (
    'check_in', 'check_out', 'break_start', 'break_end'
  ) OR p_request_id IS NULL
  THEN
    RAISE EXCEPTION 'A valid attendance event and request identifier are required.'
      USING ERRCODE = '22023';
  END IF;

  SELECT staff.id, staff.centre_id
  INTO v_staff_id, v_centre_id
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
        lower(btrim(COALESCE(p_access_code, '')))
          || ':' || lower(btrim(p_event_type)),
        'UTF8'
      )
    ),
    'hex'
  );

  SELECT event.id, event.request_hash, location_check.location_status
  INTO v_existing_event_id, v_existing_request_hash, v_existing_location_status
  FROM public.attendance_events AS event
  LEFT JOIN public.attendance_event_location_checks AS location_check
    ON location_check.attendance_event_id = event.id
  WHERE event.recorded_by_profile_id = v_profile_id
    AND event.request_id = p_request_id;

  IF FOUND THEN
    IF v_existing_request_hash IS DISTINCT FROM v_request_hash THEN
      RAISE EXCEPTION
        'This request identifier was already used for a different attendance action.'
        USING ERRCODE = '23505';
    END IF;

    RETURN QUERY SELECT v_existing_event_id, v_existing_location_status;
    RETURN;
  END IF;

  SELECT setting.setting_value
  INTO v_setting
  FROM public.system_settings AS setting
  WHERE setting.setting_key = 'attendance.location_verification';

  v_enabled := COALESCE((v_setting ->> 'enabled')::boolean, false);
  v_outside_behavior := COALESCE(
    v_setting ->> 'outside_behavior',
    'prevent'
  );

  IF v_enabled THEN
    SELECT location.latitude, location.longitude, location.radius_meters
    INTO v_location
    FROM public.workplace_locations AS location
    WHERE location.centre_id = v_centre_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION
        'Location verification: no authorised workplace location is configured for your centre.'
        USING ERRCODE = 'P0001';
    END IF;

    IF p_latitude IS NULL AND p_longitude IS NULL THEN
      v_location_status := 'unavailable';
    ELSIF p_latitude IS NULL OR p_longitude IS NULL
       OR p_latitude NOT BETWEEN -90 AND 90
       OR p_longitude NOT BETWEEN -180 AND 180
       OR p_accuracy_meters IS NULL
       OR p_accuracy_meters < 0
       OR p_accuracy_meters > 10000
    THEN
      RAISE EXCEPTION
        'Location verification: a valid location fix is required.'
        USING ERRCODE = 'P0001';
    ELSE
      v_distance_radians := 2 * asin(sqrt(LEAST(1, GREATEST(0,
        power(sin(radians(p_latitude - v_location.latitude::double precision) / 2), 2)
        + cos(radians(v_location.latitude::double precision))
        * cos(radians(p_latitude))
        * power(sin(radians(p_longitude - v_location.longitude::double precision) / 2), 2)
      ))));
      v_distance_meters := 6371000 * v_distance_radians;

      IF v_distance_meters + p_accuracy_meters <= v_location.radius_meters THEN
        v_location_status := 'inside';
      ELSIF v_distance_meters - p_accuracy_meters > v_location.radius_meters THEN
        v_location_status := 'outside';
      ELSE
        v_location_status := 'uncertain';
      END IF;
    END IF;

    IF v_outside_behavior = 'prevent'
       AND v_location_status <> 'inside'
    THEN
      RAISE EXCEPTION
        'Location verification: attendance was not recorded because your location could not be verified within the authorised workplace area.'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  v_core_event_id := public.record_attendance_event_core(
    p_access_code,
    p_event_type,
    p_request_id
  );

  IF v_core_event_id IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, NULL::text;
    RETURN;
  END IF;

  IF v_enabled THEN
    INSERT INTO public.attendance_event_location_checks (
      attendance_event_id,
      location_status,
      radius_meters
    )
    VALUES (
      v_core_event_id,
      v_location_status,
      v_location.radius_meters
    )
    ON CONFLICT (attendance_event_id) DO NOTHING;
  END IF;

  RETURN QUERY SELECT v_core_event_id, v_location_status;
END;
$function$;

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
  v_event_id uuid;
BEGIN
  SELECT result.event_id
  INTO v_event_id
  FROM public.record_attendance_event_with_location(
    p_access_code,
    p_event_type,
    p_request_id,
    NULL,
    NULL,
    NULL
  ) AS result;

  RETURN v_event_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.admin_get_attendance_location_flags(
  p_work_date date,
  p_centre_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_role text := (SELECT public.current_app_role());
BEGIN
  IF v_actor_id IS NULL
     OR v_role IS NULL
     OR v_role NOT IN ('SUPER_ADMIN', 'HR_MANAGER', 'CENTRE_MANAGER')
  THEN
    RAISE EXCEPTION 'You are not authorized to view location verification flags.'
      USING ERRCODE = '42501';
  END IF;

  IF p_work_date IS NULL THEN
    RAISE EXCEPTION 'A work date is required.'
      USING ERRCODE = '22023';
  END IF;

  IF v_role = 'CENTRE_MANAGER'
     AND p_centre_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM public.centres AS centre
       WHERE centre.id = p_centre_id
         AND centre.manager_profile_id = v_actor_id
     )
  THEN
    RAISE EXCEPTION 'You are not authorized to view this centre.'
      USING ERRCODE = '42501';
  END IF;

  RETURN (
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'staff_id', event.staff_id,
          'location_status', location_check.location_status,
          'event_type', event.event_type,
          'occurred_at', event.occurred_at
        )
        ORDER BY event.occurred_at
      ),
      '[]'::jsonb
    )
    FROM public.attendance_event_location_checks AS location_check
    JOIN public.attendance_events AS event
      ON event.id = location_check.attendance_event_id
    JOIN public.attendance_days AS attendance_day
      ON attendance_day.id = event.attendance_day_id
    JOIN public.centres AS centre ON centre.id = event.centre_id
    WHERE attendance_day.work_date = p_work_date
      AND location_check.location_status <> 'inside'
      AND (p_centre_id IS NULL OR event.centre_id = p_centre_id)
      AND (
        v_role <> 'CENTRE_MANAGER'
        OR centre.manager_profile_id = v_actor_id
      )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_save_location_verification(
  boolean, text, jsonb
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_location_verification(
  boolean, text, jsonb
) TO authenticated;

REVOKE ALL ON FUNCTION public.get_attendance_location_settings()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_attendance_location_settings()
  TO authenticated;

REVOKE ALL ON FUNCTION public.record_attendance_event_with_location(
  text, text, uuid, double precision, double precision, double precision
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_attendance_event_with_location(
  text, text, uuid, double precision, double precision, double precision
) TO authenticated;

REVOKE ALL ON FUNCTION public.record_attendance_event(text, text, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_attendance_event(text, text, uuid)
  TO authenticated;

REVOKE ALL ON FUNCTION public.admin_get_attendance_location_flags(date, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_attendance_location_flags(date, uuid)
  TO authenticated;

COMMIT;
