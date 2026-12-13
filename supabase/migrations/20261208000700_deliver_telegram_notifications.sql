alter table public.notifications
  add column event_title text,
  add column rejection_reason text,
  add column delivery_attempts integer not null default 0 check (delivery_attempts >= 0),
  add column delivery_after timestamptz not null default now(),
  add column delivery_token uuid,
  add column delivery_claimed_at timestamptz,
  add column delivery_error text,
  add constraint notifications_delivery_lease check (
    (delivery_token is null) = (delivery_claimed_at is null)
    and (status = 'pending' or delivery_token is null)
  );

update public.notifications n
set event_title = e.title,
    rejection_reason = case when n.type = 'event_rejected' then coalesce((
      select m.reason from public.moderations m
      where m.event_id = e.id and m.decision = 'rejected' and m.created_at <= n.created_at
      order by m.created_at desc, m.id desc limit 1
    ), e.rejection_reason) end
from public.events e
where e.id = n.event_id;

create function private.snapshot_notification_event()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.event_id is not null then
    select e.title, case when new.type = 'event_rejected' then e.rejection_reason end
    into new.event_title, new.rejection_reason
    from public.events e where e.id = new.event_id;
  end if;
  return new;
end;
$$;

revoke execute on function private.snapshot_notification_event() from public, anon, authenticated;
create trigger snapshot_notification_event before insert on public.notifications
  for each row execute function private.snapshot_notification_event();

create index notifications_telegram_ready_idx on public.notifications (delivery_after, created_at, id)
  where status = 'pending' and type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled');

create function public.claim_telegram_notifications(p_limit integer default 12)
returns table (
  id uuid, delivery_token uuid, telegram_id text, language public.user_language,
  type public.notification_type, event_id uuid, event_title text, rejection_reason text
)
language plpgsql security definer
set search_path = ''
as $$
declare
  current_time_utc timestamptz := statement_timestamp();
  lease_boundary timestamptz := current_time_utc - interval '2 minutes';
  day_start timestamptz := date_trunc('day', current_time_utc, 'Asia/Almaty');
  day_end timestamptz := day_start + interval '24 hours';
begin
  if not pg_try_advisory_xact_lock(204623187, 1) then return; end if;

  update public.notifications n
  set status = case when u.deleted_at is not null or u.is_blocked
        then 'skipped'::public.notification_status else 'failed'::public.notification_status end,
      delivery_error = case when u.deleted_at is not null or u.is_blocked
        then 'recipient_inactive' else 'delivery_expired' end,
      delivery_token = null, delivery_claimed_at = null
  from public.users u
  where n.user_id = u.id and n.status = 'pending'
    and n.type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled')
    and (n.delivery_claimed_at is null or n.delivery_claimed_at <= lease_boundary)
    and (u.deleted_at is not null or u.is_blocked or n.delivery_attempts >= 5);

  update public.notifications n
  set status = 'skipped', delivery_error = 'daily_limit', delivery_token = null, delivery_claimed_at = null
  where n.status = 'pending' and n.type = 'event_approved'
    and n.delivery_after <= current_time_utc
    and (n.delivery_claimed_at is null or n.delivery_claimed_at <= lease_boundary)
    and (select count(*) from public.notifications s where s.user_id = n.user_id
      and s.status = 'sent' and s.type not in ('event_rejected', 'event_changed', 'event_cancelled')
      and s.sent_at >= day_start and s.sent_at < day_end) >= 3;

  return query
  with ranked as (
    select n.id, n.user_id, n.type, n.created_at,
      row_number() over (partition by n.user_id, n.type order by n.created_at, n.id) as position
    from public.notifications n
    where n.status = 'pending' and n.type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled')
      and n.delivery_after <= current_time_utc
      and (n.delivery_claimed_at is null or n.delivery_claimed_at <= lease_boundary)
  ), eligible as (
    select r.id
    from ranked r
    where r.type <> 'event_approved' or r.position <= 3 - (
      select count(*) from public.notifications s where s.user_id = r.user_id
        and s.type not in ('event_rejected', 'event_changed', 'event_cancelled')
        and ((s.status = 'sent' and s.sent_at >= day_start and s.sent_at < day_end)
          or (s.status = 'pending' and s.delivery_claimed_at > lease_boundary))
    )
    order by (r.type = 'event_approved'), r.created_at, r.id
    limit greatest(1, least(coalesce(p_limit, 12), 24))
  ), claimed as (
    update public.notifications n
    set delivery_token = gen_random_uuid(), delivery_claimed_at = current_time_utc,
        delivery_attempts = n.delivery_attempts + 1
    from eligible e where n.id = e.id and n.status = 'pending'
    returning n.*
  )
  select n.id, n.delivery_token, u.telegram_id, u.language, n.type, n.event_id, n.event_title, n.rejection_reason
  from claimed n join public.users u on u.id = n.user_id
  order by n.created_at, n.id;
end;
$$;

create function public.finish_telegram_notification(
  p_id uuid, p_delivery_token uuid, p_outcome text, p_error text default null, p_retry_after integer default null
)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_outcome is null or p_outcome not in ('sent', 'failed', 'retry') then
    raise sqlstate 'PT400' using message = 'Invalid delivery outcome';
  end if;

  update public.notifications n
  set status = case
        when p_outcome = 'sent' then 'sent'::public.notification_status
        when p_outcome = 'retry' and n.delivery_attempts < 5 then 'pending'::public.notification_status
        else 'failed'::public.notification_status end,
      sent_at = case when p_outcome = 'sent' then clock_timestamp() end,
      delivery_token = null, delivery_claimed_at = null,
      delivery_error = case when p_outcome <> 'sent' then left(p_error, 40) end,
      delivery_after = case when p_outcome = 'retry' and n.delivery_attempts < 5 then
        statement_timestamp() + make_interval(secs => greatest(
          least(3600, coalesce(p_retry_after, 0)), 60 * (1 << (n.delivery_attempts - 1))
        )) else n.delivery_after end
  where n.id = p_id and n.status = 'pending' and n.delivery_token = p_delivery_token;
  return found;
end;
$$;

revoke execute on function public.claim_telegram_notifications(integer),
  public.finish_telegram_notification(uuid, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_telegram_notifications(integer),
  public.finish_telegram_notification(uuid, uuid, text, text, integer) to service_role;

create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

select cron.schedule(
  'ryadom_deliver_telegram_notifications',
  '* * * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'ryadom_telegram_function_url'),
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Ryadom-Dispatch-Secret', s.decrypted_secret),
      body := '{}'::jsonb,
      timeout_milliseconds := 45000
    )
    from vault.decrypted_secrets s
    where s.name = 'ryadom_telegram_dispatch_secret'
      and exists (
        select 1 from vault.decrypted_secrets where name = 'ryadom_telegram_function_url'
      )
      and exists (
        select 1 from public.notifications n where n.status = 'pending'
          and n.type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled')
          and n.delivery_after <= statement_timestamp()
          and (n.delivery_claimed_at is null or n.delivery_claimed_at <= statement_timestamp() - interval '2 minutes')
      );
  $job$
);
