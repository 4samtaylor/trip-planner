-- Schedules the push digest: every 2 minutes, pg_cron asks pg_net to call the `notify` Edge Function.
-- The service role key is read from Vault at run time, so it is never written into the job itself.
-- Not applied by the app. Run it once, by hand, after the function is deployed.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- One-time: put the two values in Vault (Dashboard > Project Settings > Vault, or the two lines below).
-- select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
-- select vault.create_secret('<service role key>', 'service_role_key');

-- Replace any earlier copy of the job.
select cron.unschedule(jobid) from cron.job where jobname = 'trip-notify';

select cron.schedule(
  'trip-notify',
  '*/2 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url') || '/functions/v1/notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'service_role_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  );
  $$
);

-- To check on it:
--   select * from cron.job where jobname = 'trip-notify';
--   select status, return_message, start_time from cron.job_run_details where jobid = (select jobid from cron.job where jobname = 'trip-notify') order by start_time desc limit 10;
--   select status_code, content, created from net._http_response order by created desc limit 10;
-- To stop it:
--   select cron.unschedule('trip-notify');
