-- Run after enabling pg_cron, pg_net, and Supabase Vault.
-- Re-running this script safely replaces the three required schedules.
DO $block$
DECLARE
  job record;
  job_id bigint;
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

  FOR job IN
    SELECT existing.jobid
    FROM cron.job AS existing
    WHERE existing.jobname IN (
      'jwl-daily-code-preparation',
      'jwl-attendance-exception-processing',
      'jwl-missing-checkout-detection'
    )
  LOOP
    PERFORM cron.unschedule(job.jobid);
  END LOOP;

  SELECT cron.schedule(
    'jwl-daily-code-preparation',
    '*/5 * * * *',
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
        body := '{"job":"prepare_daily_codes"}'::jsonb,
        timeout_milliseconds := 10000
      );
    $command$
  ) INTO job_id;

  SELECT cron.schedule(
    'jwl-attendance-exception-processing',
    '30 3 * * *',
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
        body := '{"job":"process_attendance_exceptions"}'::jsonb,
        timeout_milliseconds := 10000
      );
    $command$
  ) INTO job_id;

  SELECT cron.schedule(
    'jwl-missing-checkout-detection',
    '*/15 * * * *',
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
        body := '{"job":"detect_missing_checkouts"}'::jsonb,
        timeout_milliseconds := 10000
      );
    $command$
  ) INTO job_id;

END;
$block$;
