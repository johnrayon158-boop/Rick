BEGIN;

CREATE OR REPLACE FUNCTION public.admin_get_attendance_dashboard(
  p_work_date date,
  p_staff_search text DEFAULT NULL,
  p_centre_id uuid DEFAULT NULL,
  p_department_id uuid DEFAULT NULL,
  p_status text DEFAULT 'all'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_id uuid := (SELECT auth.uid());
  v_role text := (SELECT public.current_app_role());
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_actor_id IS NULL
    OR v_role NOT IN ('SUPER_ADMIN', 'HR_MANAGER', 'CENTRE_MANAGER')
  THEN
    RAISE EXCEPTION 'You are not authorized to view attendance dashboard data.'
      USING ERRCODE = '42501';
  END IF;

  IF p_work_date IS NULL
    OR length(coalesce(p_staff_search, '')) > 100
    OR p_status IS NULL
    OR p_status NOT IN (
      'all', 'working', 'on_break', 'returned', 'checked_out',
      'not_arrived', 'late', 'missing_checkout', 'unscheduled',
      'excused', 'review_required'
    )
  THEN
    RAISE EXCEPTION 'Invalid attendance dashboard filters.'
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
    WITH allowed_centres AS (
      SELECT centre.id, centre.name
      FROM public.centres AS centre
      WHERE centre.is_active
        AND (
          v_role <> 'CENTRE_MANAGER'
          OR centre.manager_profile_id = v_actor_id
        )
    ),
    scoped_staff AS (
      SELECT
        staff.id AS staff_id,
        staff.employee_number,
        profile.full_name,
        department.id AS department_id,
        department.name AS department_name,
        centre.id AS centre_id,
        centre.name AS centre_name,
        centre.timezone,
        schedule.id AS schedule_id,
        schedule.start_time,
        schedule.end_time,
        schedule.ends_next_day,
        schedule.unpaid_break_minutes,
        schedule.grace_period_minutes,
        attendance.id AS attendance_day_id,
        attendance.status AS day_status
      FROM public.staff AS staff
      JOIN public.profiles AS profile ON profile.id = staff.profile_id
      JOIN public.departments AS department
        ON department.id = staff.department_id
      JOIN public.centres AS centre ON centre.id = staff.centre_id
      LEFT JOIN LATERAL (
        SELECT candidate.*
        FROM public.work_schedules AS candidate
        WHERE candidate.staff_id = staff.id
          AND candidate.centre_id = staff.centre_id
          AND candidate.day_of_week = extract(dow FROM p_work_date)::smallint
          AND candidate.effective_from <= p_work_date
          AND (
            candidate.effective_to IS NULL
            OR p_work_date < candidate.effective_to
          )
        ORDER BY candidate.effective_from DESC
        LIMIT 1
      ) AS schedule ON true
      LEFT JOIN public.attendance_days AS attendance
        ON attendance.staff_id = staff.id
        AND attendance.work_date = p_work_date
      WHERE staff.employment_status = 'active'
        AND centre.is_active
        AND (
          v_role <> 'CENTRE_MANAGER'
          OR centre.manager_profile_id = v_actor_id
        )
        AND (p_centre_id IS NULL OR centre.id = p_centre_id)
        AND (p_department_id IS NULL OR department.id = p_department_id)
        AND (
          nullif(btrim(p_staff_search), '') IS NULL
          OR position(
            lower(btrim(p_staff_search))
            IN lower(concat_ws(' ', profile.full_name, staff.employee_number))
          ) > 0
        )
    ),
    ordered_events AS (
      SELECT
        staff.attendance_day_id,
        staff.timezone,
        event.id,
        event.event_type,
        event.occurred_at,
        event.created_at,
        lag(event.event_type) OVER event_order AS previous_event_type,
        lag(event.occurred_at) OVER event_order AS previous_occurred_at
      FROM scoped_staff AS staff
      JOIN public.attendance_events AS event
        ON event.attendance_day_id = staff.attendance_day_id
      WINDOW event_order AS (
        PARTITION BY event.attendance_day_id
        ORDER BY event.occurred_at, event.created_at, event.id
      )
    ),
    event_summary AS (
      SELECT
        event.attendance_day_id,
        min(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_in') AS arrival_at,
        max(event.occurred_at)
          FILTER (WHERE event.event_type = 'check_out') AS checkout_at,
        (array_agg(
          event.event_type
          ORDER BY event.occurred_at DESC, event.created_at DESC, event.id DESC
        ))[1] AS last_event_type,
        (array_agg(
          event.occurred_at
          ORDER BY event.occurred_at DESC, event.created_at DESC, event.id DESC
        ))[1] AS last_event_at,
        coalesce(
          array_agg(
            to_char(event.occurred_at AT TIME ZONE event.timezone, 'HH24:MI')
            ORDER BY event.occurred_at, event.created_at, event.id
          ) FILTER (WHERE event.event_type = 'break_start'),
          ARRAY[]::text[]
        ) AS break_times,
        coalesce(
          array_agg(
            to_char(event.occurred_at AT TIME ZONE event.timezone, 'HH24:MI')
            ORDER BY event.occurred_at, event.created_at, event.id
          ) FILTER (WHERE event.event_type = 'break_end'),
          ARRAY[]::text[]
        ) AS return_times,
        coalesce(sum(
          extract(epoch FROM (
            event.occurred_at - event.previous_occurred_at
          ))
        ) FILTER (
          WHERE event.event_type IN ('break_start', 'check_out')
            AND event.previous_event_type IN ('check_in', 'break_end')
        ), 0) AS completed_work_seconds,
        coalesce(sum(
          extract(epoch FROM (
            event.occurred_at - event.previous_occurred_at
          ))
        ) FILTER (
          WHERE event.event_type = 'break_end'
            AND event.previous_event_type = 'break_start'
        ), 0) AS completed_break_seconds,
        (array_agg(
          event.event_type
          ORDER BY event.occurred_at DESC, event.created_at DESC, event.id DESC
        ))[1] = 'break_start' AS last_event_is_break_start
      FROM ordered_events AS event
      GROUP BY event.attendance_day_id
    ),
    timed_rows AS (
      SELECT
        staff.*,
        event.arrival_at,
        event.checkout_at,
        event.last_event_type,
        event.last_event_at,
        coalesce(event.break_times, ARRAY[]::text[]) AS break_times,
        coalesce(event.return_times, ARRAY[]::text[]) AS return_times,
        coalesce(event.completed_work_seconds, 0) AS completed_work_seconds,
        coalesce(event.completed_break_seconds, 0) AS completed_break_seconds,
        coalesce(event.last_event_is_break_start, false)
          AS last_event_is_break_start,
        CASE
          WHEN staff.schedule_id IS NULL THEN NULL
          ELSE (p_work_date + staff.start_time) AT TIME ZONE staff.timezone
        END AS scheduled_start_at,
        CASE
          WHEN staff.schedule_id IS NULL THEN NULL
          ELSE (
            p_work_date
            + CASE WHEN staff.ends_next_day THEN 1 ELSE 0 END
            + staff.end_time
          ) AT TIME ZONE staff.timezone
        END AS scheduled_end_at,
        (v_now AT TIME ZONE staff.timezone)::date AS centre_today
      FROM scoped_staff AS staff
      LEFT JOIN event_summary AS event
        ON event.attendance_day_id = staff.attendance_day_id
    ),
    calculated_rows AS (
      SELECT
        timed.*,
        CASE
          WHEN timed.day_status = 'excused' THEN 'excused'
          WHEN timed.day_status = 'review_required' THEN 'review_required'
          WHEN timed.arrival_at IS NULL AND timed.schedule_id IS NULL
            THEN 'unscheduled'
          WHEN timed.arrival_at IS NULL THEN 'not_arrived'
          WHEN timed.checkout_at IS NOT NULL THEN 'checked_out'
          WHEN timed.last_event_is_break_start THEN 'on_break'
          WHEN timed.last_event_type = 'break_end' THEN 'returned'
          ELSE 'working'
        END AS attendance_state,
        (
          timed.arrival_at IS NOT NULL
          AND timed.scheduled_start_at IS NOT NULL
          AND timed.arrival_at > timed.scheduled_start_at
            + make_interval(mins => timed.grace_period_minutes)
        ) AS is_late,
        (
          timed.arrival_at IS NOT NULL
          AND timed.checkout_at IS NULL
          AND timed.day_status NOT IN ('excused', 'review_required')
          AND (
            p_work_date < timed.centre_today
            OR (
              timed.scheduled_end_at IS NOT NULL
              AND v_now > timed.scheduled_end_at
            )
          )
        ) AS missing_checkout,
        (
          p_work_date = timed.centre_today
          AND timed.checkout_at IS NULL
          AND timed.last_event_type IN ('check_in', 'break_end')
        ) AS currently_working,
        (
          timed.last_event_type = 'break_start'
          AND timed.checkout_at IS NULL
          AND p_work_date = timed.centre_today
        ) AS currently_on_break,
        floor((
          timed.completed_work_seconds
          + CASE
            WHEN timed.checkout_at IS NULL
              AND timed.last_event_type IN ('check_in', 'break_end')
              AND timed.last_event_at IS NOT NULL
            THEN greatest(
              0,
              extract(epoch FROM (
                CASE
                  WHEN p_work_date = timed.centre_today THEN v_now
                  WHEN timed.scheduled_end_at IS NOT NULL
                    THEN least(v_now, timed.scheduled_end_at)
                  ELSE timed.last_event_at
                END - timed.last_event_at
              ))
            )
            ELSE 0
          END
        ) / 60)::integer AS worked_minutes,
        floor((
          timed.completed_break_seconds
          + CASE
            WHEN timed.checkout_at IS NULL
              AND timed.last_event_is_break_start
              AND timed.last_event_at IS NOT NULL
            THEN greatest(
              0,
              extract(epoch FROM (
                CASE
                  WHEN p_work_date = timed.centre_today THEN v_now
                  WHEN timed.scheduled_end_at IS NOT NULL
                    THEN least(v_now, timed.scheduled_end_at)
                  ELSE timed.last_event_at
                END - timed.last_event_at
              ))
            )
            ELSE 0
          END
        ) / 60)::integer AS break_minutes
      FROM timed_rows AS timed
    ),
    filtered_rows AS (
      SELECT calculated.*
      FROM calculated_rows AS calculated
      WHERE p_status = 'all'
        OR (p_status = 'working' AND calculated.attendance_state = 'working')
        OR (p_status = 'on_break' AND calculated.attendance_state = 'on_break')
        OR (p_status = 'returned' AND calculated.attendance_state = 'returned')
        OR (p_status = 'checked_out' AND calculated.attendance_state = 'checked_out')
        OR (p_status = 'not_arrived' AND calculated.attendance_state = 'not_arrived')
        OR (p_status = 'late' AND calculated.is_late)
        OR (p_status = 'missing_checkout' AND calculated.missing_checkout)
        OR (p_status = 'unscheduled' AND calculated.attendance_state = 'unscheduled')
        OR (p_status = 'excused' AND calculated.attendance_state = 'excused')
        OR (
          p_status = 'review_required'
          AND calculated.attendance_state = 'review_required'
        )
    ),
    dashboard_stats AS (
      SELECT
        count(*)::integer AS total_staff,
        count(*) FILTER (
          WHERE row.arrival_at IS NOT NULL
            AND row.attendance_state NOT IN ('excused', 'review_required')
        )::integer AS present,
        count(*) FILTER (WHERE row.currently_working)::integer
          AS currently_working,
        count(*) FILTER (WHERE row.currently_on_break)::integer AS on_break,
        count(*) FILTER (
          WHERE row.attendance_state = 'returned'
            AND row.centre_today = p_work_date
        )::integer AS returned,
        count(*) FILTER (WHERE row.attendance_state = 'checked_out')::integer
          AS checked_out,
        count(*) FILTER (
          WHERE row.schedule_id IS NOT NULL
            AND row.arrival_at IS NULL
            AND row.attendance_state NOT IN ('excused', 'review_required')
        )::integer AS not_arrived,
        count(*) FILTER (WHERE row.is_late)::integer AS late,
        count(*) FILTER (WHERE row.missing_checkout)::integer
          AS missing_checkout
      FROM calculated_rows AS row
    )
    SELECT jsonb_build_object(
      'stats',
      (SELECT to_jsonb(dashboard_stats) FROM dashboard_stats),
      'rows',
      coalesce(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'staff_id', row.staff_id,
              'full_name', row.full_name,
              'employee_number', row.employee_number,
              'department_id', row.department_id,
              'department_name', row.department_name,
              'centre_id', row.centre_id,
              'centre_name', row.centre_name,
              'time_zone', row.timezone,
              'arrival_at', row.arrival_at,
              'break_times', to_jsonb(row.break_times),
              'return_times', to_jsonb(row.return_times),
              'checkout_at', row.checkout_at,
              'worked_minutes', row.worked_minutes,
              'break_minutes', row.break_minutes,
              'attendance_state', row.attendance_state,
              'is_late', row.is_late,
              'missing_checkout', row.missing_checkout
            )
            ORDER BY row.employee_number
          )
          FROM filtered_rows AS row
        ),
        '[]'::jsonb
      ),
      'centres',
      coalesce(
        (
          SELECT jsonb_agg(
            jsonb_build_object('id', centre.id, 'name', centre.name)
            ORDER BY centre.name
          )
          FROM allowed_centres AS centre
        ),
        '[]'::jsonb
      ),
      'departments',
      coalesce(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', department.id,
              'name', department.name
            )
            ORDER BY department.name
          )
          FROM public.departments AS department
          WHERE department.is_active
            AND EXISTS (
              SELECT 1
              FROM public.staff AS staff
              JOIN public.centres AS centre ON centre.id = staff.centre_id
              WHERE staff.department_id = department.id
                AND staff.employment_status = 'active'
                AND centre.is_active
                AND (
                  v_role <> 'CENTRE_MANAGER'
                  OR centre.manager_profile_id = v_actor_id
                )
            )
        ),
        '[]'::jsonb
      )
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_attendance_dashboard(
  date, text, uuid, uuid, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_attendance_dashboard(
  date, text, uuid, uuid, text
) TO authenticated;

COMMIT;
