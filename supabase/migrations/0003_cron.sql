CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Keep credentials out of cron.job and call the function only when work is due.
SELECT cron.schedule('flowershop-due', '* * * * *', $job$
  SELECT net.http_post(
    url := endpoint,
    headers := jsonb_build_object('Content-Type','application/json','X-Flower-Tick',secret),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  )
  FROM flowershop.scheduler_config
  WHERE EXISTS (
    SELECT 1 FROM flowershop.schedules
    WHERE due > 0 AND due <= extract(epoch from now()) AND retry <= extract(epoch from now())
  );
$job$);
