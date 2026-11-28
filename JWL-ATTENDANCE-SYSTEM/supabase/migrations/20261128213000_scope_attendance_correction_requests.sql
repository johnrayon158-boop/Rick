BEGIN;

SET LOCAL search_path = public, pg_catalog;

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
    AND EXISTS (
      SELECT 1
      FROM public.attendance_days AS attendance_day
      WHERE attendance_day.id = attendance_corrections.attendance_day_id
        AND attendance_day.staff_id = attendance_corrections.requested_by_staff_id
    )
    AND (
      attendance_event_id IS NULL
      OR EXISTS (
        SELECT 1
        FROM public.attendance_events AS attendance_event
        WHERE attendance_event.id = attendance_corrections.attendance_event_id
          AND attendance_event.attendance_day_id =
            attendance_corrections.attendance_day_id
          AND attendance_event.staff_id =
            attendance_corrections.requested_by_staff_id
      )
    )
  );

COMMIT;
