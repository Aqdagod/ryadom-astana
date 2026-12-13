create extension if not exists pg_cron;

select cron.schedule(
  'ryadom_archive_ended_events',
  '* * * * *',
  $job$
    update public.events
    set status = 'archived'
    where status = 'published' and ends_at <= statement_timestamp();
  $job$
);
