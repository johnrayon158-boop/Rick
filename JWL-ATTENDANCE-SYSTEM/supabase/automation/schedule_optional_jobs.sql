-- Opt-in schedules for staff reminders and HR summaries.
-- Re-running this script safely replaces these two schedules.
DO $block$
DECLARE
  optional_job record;
  existing_job_id bigint;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'jwl_project_url'
  ) OR NOT EXISTS (
    SELECT 1 FROM vault.decrypted_secrets
    WHERE name = 'jwl_automation_job_secret'
  ) THEN
    RAISE EXCEPTION
      'Create Vault secrets jwl_project_url and jwl_automation_job_secret first.';
  END IF;

  FOR optional_job IN
    SELECT *
    FROM (
      VALUES
        ('jwl-end-of-day-reminders', '*/15 * * * *', 'send_end_of_day_reminders'),
        ('jwl-hr-attendance-summaries', '15 5 * * *', 'send_hr_attendance_summaries')
    ) AS configured(job_name, schedule, function_name)
  LOOP
    SELECT job.jobid
    INTO existing_job_id
    FROM cron.job AS job
    WHERE job.jobname = optional_job.job_name;

    IF existing_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(existing_job_id);
    END IF;

    PERFORM cron.schedule(
      optional_job.job_name,
      optional_job.schedule,
      format(
        $command$
          SELECT net.http_post(
            url := (
              SELECT decrypted_secret
              FROM vault.decrypted_secrets
              WHERE name = 'jwl_project_url'
            ) || '/functions/v1/attendance-automation',
            headers := jsonb_build_object(
              'Content-Type', 'application/json',
              'Authorization', 'Bearer ' || (
                SELECT decrypted_secret
                FROM vault.decrypted_secrets
                WHERE name = 'jwl_automation_job_secret'
              )
            ),
            body := jsonb_build_object('job', %L),
            timeout_milliseconds := 10000
          );
        $command$,
        optional_job.function_name
      )
    );
  END LOOP;
END;
$block$;
