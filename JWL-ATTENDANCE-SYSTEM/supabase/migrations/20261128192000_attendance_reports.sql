BEGIN;

CREATE OR REPLACE FUNCTION public.admin_get_attendance_report(
  p_report_type text,
  p_date_from date,
  p_date_to date,
  p_staff_id uuid DEFAULT NULL,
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
  v_staff_id uuid := p_staff_id;
  v_own_staff_id uuid;
  v_own_centre_id uuid;
  v_own_department_id uuid;
  v_days integer;
  v_now timestamptz := clock_timestamp();
BEGIN
  IF v_actor_id IS NULL
    OR v_role NOT IN (
      'SUPER_ADMIN', 'HR_MANAGER', 'CENTRE_MANAGER', 'STAFF'
    )
  THEN
    RAISE EXCEPTION 'You are not authorized to generate attendance reports.'
      USING ERRCODE = '42501';
  END IF;

  IF p_report_type NOT IN (
    'daily', 'weekly', 'monthly', 'individual_staff', 'centre', 'department',
    'late_arrival', 'early_departure', 'break', 'missing_checkout',
    'working_hours'
  )
    OR p_status IS NULL
    OR p_status NOT IN (
      'all', 'absent', 'excused', 'needs_review', 'incomplete', 'in_progress',
      'unscheduled', 'late', 'early_departure', 'overtime', 'on_time',
      'missing_checkout'
    )
    OR p_date_from IS NULL
    OR p_date_to IS NULL
    OR p_date_from > p_date_to
  THEN
    RAISE EXCEPTION 'Invalid attendance report filters.'
      USING ERRCODE = '22023';
  END IF;

  v_days := p_date_to - p_date_from + 1;
  IF v_days > 366
    OR (p_report_type = 'daily' AND v_days <> 1)
    OR (p_report_type = 'weekly' AND v_days > 7)
    OR (p_report_type = 'monthly' AND v_days > 31)
  THEN
    RAISE EXCEPTION 'The date range is too large for this report type.'
      USING ERRCODE = '22023';
  END IF;

  IF (p_report_type = 'individual_staff' AND p_staff_id IS NULL)
    OR (p_report_type = 'centre' AND p_centre_id IS NULL)
    OR (p_report_type = 'department' AND p_department_id IS NULL)
  THEN
    RAISE EXCEPTION 'Select the required staff, centre, or department.'
      USING ERRCODE = '22023';
  END IF;

  IF v_role = 'STAFF' THEN
    SELECT staff.id, staff.centre_id, staff.department_id
    INTO v_own_staff_id, v_own_centre_id, v_own_department_id
    FROM public.staff AS staff
    WHERE staff.profile_id = v_actor_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'A staff profile is required to export attendance.'
        USING ERRCODE = '42501';
    END IF;

    IF p_report_type <> 'individual_staff'
      OR (p_staff_id IS NOT NULL AND p_staff_id <> v_own_staff_id)
      OR (p_centre_id IS NOT NULL AND p_centre_id <> v_own_centre_id)
      OR (
        p_department_id IS NOT NULL
        AND p_department_id <> v_own_department_id
      )
    THEN
      RAISE EXCEPTION 'Staff may only export their own individual report.'
        USING ERRCODE = '42501';
    END IF;

    v_staff_id := v_own_staff_id;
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
    RAISE EXCEPTION 'You are not authorized to report on this centre.'
      USING ERRCODE = '42501';
  END IF;

  RETURN (
    WITH date_values AS (
      SELECT series.work_date::date AS work_date
      FROM generate_series(p_date_from, p_date_to, interval '1 day')
        AS series(work_date)
    ),
    authorized_staff AS (
      SELECT
        staff.id AS staff_id,
        staff.profile_id,
        staff.employee_number,
        staff.employment_status,
        staff.hired_on,
        staff.ended_on,
        staff.department_id AS current_department_id,
        staff.centre_id AS current_centre_id,
        profile.full_name
      FROM public.staff AS staff
      JOIN public.profiles AS profile ON profile.id = staff.profile_id
      WHERE staff.hired_on <= p_date_to
        AND (staff.ended_on IS NULL OR staff.ended_on >= p_date_from)
        AND (v_staff_id IS NULL OR staff.id = v_staff_id)
        AND (
          v_role <> 'CENTRE_MANAGER'
          OR EXISTS (
            SELECT 1
            FROM public.centres AS managed_centre
            WHERE managed_centre.id = staff.centre_id
              AND managed_centre.manager_profile_id = v_actor_id
          )
        )
        AND (
          v_role <> 'STAFF'
          OR staff.id = v_own_staff_id
        )
    ),
    available_centres AS (
      SELECT centre.id, centre.name
      FROM public.centres AS centre
      WHERE centre.is_active
        AND (
          v_role <> 'CENTRE_MANAGER'
          OR centre.manager_profile_id = v_actor_id
        )
        AND (
          v_role <> 'STAFF'
          OR centre.id = v_own_centre_id
        )
    ),
    staff_days AS (
      SELECT
        dates.work_date,
        staff.staff_id,
        staff.full_name,
        staff.employee_number,
        coalesce(schedule.department_id, staff.current_department_id)
          AS department_id,
        department.name AS department_name,
        coalesce(attendance.centre_id, schedule.centre_id, staff.current_centre_id)
          AS centre_id,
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
      FROM authorized_staff AS staff
      CROSS JOIN date_values AS dates
      LEFT JOIN public.attendance_days AS attendance
        ON attendance.staff_id = staff.staff_id
        AND attendance.work_date = dates.work_date
      LEFT JOIN LATERAL (
        SELECT candidate.*
        FROM public.work_schedules AS candidate
        WHERE candidate.staff_id = staff.staff_id
          AND (
            (
              attendance.schedule_id IS NOT NULL
              AND candidate.id = attendance.schedule_id
            )
            OR (
              attendance.schedule_id IS NULL
              AND candidate.centre_id = coalesce(
                attendance.centre_id,
                staff.current_centre_id
              )
              AND candidate.day_of_week = extract(dow FROM dates.work_date)::smallint
              AND candidate.effective_from <= dates.work_date
              AND (
                candidate.effective_to IS NULL
                OR dates.work_date < candidate.effective_to
              )
            )
          )
        ORDER BY candidate.effective_from DESC
        LIMIT 1
      ) AS schedule ON true
      JOIN public.centres AS centre
        ON centre.id = coalesce(
          attendance.centre_id,
          schedule.centre_id,
          staff.current_centre_id
        )
      JOIN public.departments AS department
        ON department.id = coalesce(
          schedule.department_id,
          staff.current_department_id
        )
      WHERE dates.work_date >= staff.hired_on
        AND (staff.ended_on IS NULL OR dates.work_date <= staff.ended_on)
        AND (schedule.id IS NOT NULL OR attendance.id IS NOT NULL)
        AND (p_centre_id IS NULL OR centre.id = p_centre_id)
        AND (p_department_id IS NULL OR department.id = p_department_id)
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
      FROM staff_days AS staff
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
          FILTER (WHERE event.event_type = 'check_out') AS departure_at,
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
        ), 0) AS completed_break_seconds
      FROM ordered_events AS event
      GROUP BY event.attendance_day_id
    ),
    timed_rows AS (
      SELECT
        staff.*,
        event.arrival_at,
        event.departure_at,
        event.last_event_type,
        event.last_event_at,
        coalesce(event.break_times, ARRAY[]::text[]) AS break_times,
        coalesce(event.return_times, ARRAY[]::text[]) AS return_times,
        coalesce(event.completed_work_seconds, 0) AS completed_work_seconds,
        coalesce(event.completed_break_seconds, 0) AS completed_break_seconds,
        CASE
          WHEN staff.schedule_id IS NULL THEN NULL
          ELSE (staff.work_date + staff.start_time) AT TIME ZONE staff.timezone
        END AS scheduled_start_at,
        CASE
          WHEN staff.schedule_id IS NULL THEN NULL
          ELSE (
            staff.work_date
            + CASE WHEN staff.ends_next_day THEN 1 ELSE 0 END
            + staff.end_time
          ) AT TIME ZONE staff.timezone
        END AS scheduled_end_at,
        (v_now AT TIME ZONE staff.timezone)::date AS centre_today
      FROM staff_days AS staff
      LEFT JOIN event_summary AS event
        ON event.attendance_day_id = staff.attendance_day_id
    ),
    duration_rows AS (
      SELECT
        timed.*,
        floor(greatest(
          0,
          extract(epoch FROM (
            timed.scheduled_end_at - timed.scheduled_start_at
          )) / 60
        ))::integer AS shift_minutes,
        floor((
          timed.completed_work_seconds
          + CASE
            WHEN timed.departure_at IS NULL
              AND timed.last_event_type IN ('check_in', 'break_end')
              AND timed.last_event_at IS NOT NULL
            THEN greatest(
              0,
              extract(epoch FROM (
                CASE
                  WHEN timed.work_date = timed.centre_today THEN v_now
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
            WHEN timed.departure_at IS NULL
              AND timed.last_event_type = 'break_start'
              AND timed.last_event_at IS NOT NULL
            THEN greatest(
              0,
              extract(epoch FROM (
                CASE
                  WHEN timed.work_date = timed.centre_today THEN v_now
                  WHEN timed.scheduled_end_at IS NOT NULL
                    THEN least(v_now, timed.scheduled_end_at)
                  ELSE timed.last_event_at
                END - timed.last_event_at
              ))
            )
            ELSE 0
          END
        ) / 60)::integer AS break_minutes,
        CASE
          WHEN timed.arrival_at IS NULL
            OR timed.scheduled_start_at IS NULL
          THEN NULL
          ELSE greatest(
            0,
            ceil((extract(epoch FROM (
              timed.arrival_at - timed.scheduled_start_at
            )) - timed.grace_period_minutes * 60) / 60)::integer
          )
        END AS late_minutes,
        CASE
          WHEN timed.departure_at IS NULL
            OR timed.scheduled_end_at IS NULL
          THEN NULL
          ELSE greatest(
            0,
            floor(extract(epoch FROM (
              timed.scheduled_end_at - timed.departure_at
            )) / 60)::integer
          )
        END AS early_departure_minutes,
        CASE
          WHEN timed.departure_at IS NULL
            OR timed.scheduled_end_at IS NULL
          THEN NULL
          ELSE greatest(
            0,
            floor(extract(epoch FROM (
              timed.departure_at - timed.scheduled_end_at
            )) / 60)::integer
          )
        END AS overtime_minutes,
        (
          timed.arrival_at IS NOT NULL
          AND timed.departure_at IS NULL
          AND timed.day_status NOT IN ('excused', 'review_required')
          AND (
            timed.work_date < timed.centre_today
            OR (
              timed.scheduled_end_at IS NOT NULL
              AND v_now > timed.scheduled_end_at
            )
          )
        ) AS missing_checkout
      FROM timed_rows AS timed
    ),
    classified_rows AS (
      SELECT
        duration.*,
        CASE
          WHEN duration.day_status = 'excused' THEN 'Excused'
          WHEN duration.day_status = 'review_required' THEN 'Needs review'
          WHEN duration.schedule_id IS NULL THEN 'Unscheduled'
          WHEN duration.arrival_at IS NULL THEN 'Absent'
          WHEN duration.departure_at IS NULL
            AND duration.work_date = duration.centre_today
            THEN 'In progress'
          WHEN duration.departure_at IS NULL THEN 'Incomplete'
          WHEN duration.late_minutes > 0 THEN 'Late'
          WHEN duration.early_departure_minutes > 0 THEN 'Early departure'
          WHEN duration.overtime_minutes > 0 THEN 'Overtime'
          ELSE 'On time'
        END AS attendance_status,
        greatest(
          0,
          coalesce(duration.shift_minutes, 0)
            - coalesce(duration.unpaid_break_minutes, 0)
        )::integer AS expected_minutes
      FROM duration_rows AS duration
    ),
    filtered_rows AS (
      SELECT row.*
      FROM classified_rows AS row
      WHERE (
        p_status = 'all'
        OR (p_status = 'absent' AND row.attendance_status = 'Absent')
        OR (p_status = 'excused' AND row.attendance_status = 'Excused')
        OR (
          p_status = 'needs_review'
          AND row.attendance_status = 'Needs review'
        )
        OR (
          p_status = 'incomplete'
          AND row.attendance_status = 'Incomplete'
        )
        OR (
          p_status = 'in_progress'
          AND row.attendance_status = 'In progress'
        )
        OR (
          p_status = 'unscheduled'
          AND row.attendance_status = 'Unscheduled'
        )
        OR (p_status = 'late' AND coalesce(row.late_minutes, 0) > 0)
        OR (
          p_status = 'early_departure'
          AND coalesce(row.early_departure_minutes, 0) > 0
        )
        OR (p_status = 'overtime' AND coalesce(row.overtime_minutes, 0) > 0)
        OR (p_status = 'on_time' AND row.attendance_status = 'On time')
        OR (p_status = 'missing_checkout' AND row.missing_checkout)
      )
      AND (
        p_report_type NOT IN (
          'late_arrival', 'early_departure', 'break',
          'missing_checkout', 'working_hours'
        )
        OR (p_report_type = 'late_arrival'
          AND coalesce(row.late_minutes, 0) > 0)
        OR (p_report_type = 'early_departure'
          AND coalesce(row.early_departure_minutes, 0) > 0)
        OR (p_report_type = 'break' AND row.break_minutes > 0)
        OR (p_report_type = 'missing_checkout' AND row.missing_checkout)
        OR (p_report_type = 'working_hours' AND row.worked_minutes > 0)
      )
    )
    SELECT jsonb_build_object(
      'row_count', (SELECT count(*)::integer FROM filtered_rows),
      'rows',
      coalesce(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'staff_id', row.staff_id,
              'full_name', row.full_name,
              'employee_number', row.employee_number,
              'work_date', row.work_date,
              'department_id', row.department_id,
              'department_name', row.department_name,
              'centre_id', row.centre_id,
              'centre_name', row.centre_name,
              'time_zone', row.timezone,
              'arrival_at', row.arrival_at,
              'break_times', to_jsonb(row.break_times),
              'return_times', to_jsonb(row.return_times),
              'checkout_at', row.departure_at,
              'worked_minutes', row.worked_minutes,
              'break_minutes', row.break_minutes,
              'expected_minutes', row.expected_minutes,
              'late_minutes', row.late_minutes,
              'early_departure_minutes', row.early_departure_minutes,
              'overtime_minutes', row.overtime_minutes,
              'attendance_status', row.attendance_status,
              'missing_checkout', row.missing_checkout
            )
            ORDER BY row.work_date DESC, row.employee_number
          )
          FROM (
            SELECT filtered.*
            FROM filtered_rows AS filtered
            ORDER BY filtered.work_date DESC, filtered.employee_number
            LIMIT 10000
          ) AS row
        ),
        '[]'::jsonb
      ),
      'staff_options',
      coalesce(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', staff.staff_id,
              'name', staff.full_name,
              'employee_number', staff.employee_number
            )
            ORDER BY staff.employee_number
          )
          FROM authorized_staff AS staff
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
          FROM available_centres AS centre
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
              FROM authorized_staff AS staff
              WHERE staff.current_department_id = department.id
            )
        ),
        '[]'::jsonb
      )
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_get_attendance_report(
  text, date, date, uuid, uuid, uuid, text
) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_get_attendance_report(
  text, date, date, uuid, uuid, uuid, text
) TO authenticated;

COMMIT;
