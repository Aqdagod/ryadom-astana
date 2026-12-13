alter table public.users add column weekly_digest_enabled boolean not null default false;
grant update (weekly_digest_enabled) on public.users to service_role;

create table private.weekly_digests (
  week date primary key,
  items jsonb not null,
  status public.notification_status not null default 'pending',
  attempts integer not null default 0,
  retry_at timestamptz not null default now(),
  delivery_token uuid,
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error text
);

revoke all on private.weekly_digests from public, anon, authenticated, service_role;

alter table public.notifications add column digest_week date references private.weekly_digests(week);
create unique index notifications_digest_recipient_idx on public.notifications(user_id, digest_week)
  where type = 'weekly_digest' and digest_week is not null;
drop index public.notifications_telegram_ready_idx;
create index notifications_telegram_ready_idx on public.notifications (delivery_after, created_at, id)
  where status = 'pending' and type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled', 'weekly_digest');

create function private.enqueue_weekly_digest(p_at timestamptz)
returns void
language plpgsql
set search_path = ''
as $$
declare
  local_time timestamp := p_at at time zone 'Asia/Almaty';
  thursday date := date_trunc('week', local_time)::date + 3;
  weekend_start timestamptz := (thursday + 2)::timestamp at time zone 'Asia/Almaty';
  weekend_end timestamptz := (thursday + 4)::timestamp at time zone 'Asia/Almaty';
begin
  if local_time < thursday + time '18:00' or p_at >= weekend_start then return; end if;

  insert into private.weekly_digests (week, items)
  select thursday, coalesce(jsonb_agg(to_jsonb(event) order by event.starts_at, event.id), '[]'::jsonb)
  from (
    select e.id, e.title, e.starts_at from public.events e
    where e.status = 'published' and e.price = 0 and e.starts_at >= weekend_start and e.starts_at < weekend_end
    order by e.starts_at, e.id
    limit 10
  ) event
  on conflict (week) do nothing;

  if found then
    insert into public.notifications (user_id, type, digest_week, event_title)
    select u.id, 'weekly_digest', thursday, null from public.users u
    where u.weekly_digest_enabled and not u.is_blocked and u.deleted_at is null and u.telegram_id is not null;
  end if;
end;
$$;

revoke execute on function private.enqueue_weekly_digest(timestamptz) from public, anon, authenticated, service_role;

drop function public.claim_telegram_notifications(integer);

create function public.claim_telegram_notifications(p_limit integer default 12)
returns table (
  id uuid, delivery_token uuid, telegram_id text, language public.user_language,
  type public.notification_type, event_id uuid, event_title text, rejection_reason text, digest_items jsonb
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
  set status = case when u.deleted_at is not null or u.is_blocked or (n.type = 'weekly_digest' and not u.weekly_digest_enabled)
        then 'skipped'::public.notification_status else 'failed'::public.notification_status end,
      delivery_error = case when u.deleted_at is not null or u.is_blocked or (n.type = 'weekly_digest' and not u.weekly_digest_enabled)
        then 'recipient_inactive' else 'delivery_expired' end,
      delivery_token = null, delivery_claimed_at = null
  from public.users u
  where n.user_id = u.id and n.status = 'pending'
    and n.type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled', 'weekly_digest')
    and (n.delivery_claimed_at is null or n.delivery_claimed_at <= lease_boundary)
    and (u.deleted_at is not null or u.is_blocked or (n.type = 'weekly_digest' and not u.weekly_digest_enabled) or n.delivery_attempts >= 5
      or (n.type = 'weekly_digest' and n.digest_week is not null
        and (n.digest_week + 4)::timestamp at time zone 'Asia/Almaty' <= current_time_utc));

  update public.notifications n
  set status = 'skipped', delivery_error = 'daily_limit', delivery_token = null, delivery_claimed_at = null
  where n.status = 'pending' and n.type in ('event_approved', 'weekly_digest')
    and n.delivery_after <= current_time_utc
    and (n.delivery_claimed_at is null or n.delivery_claimed_at <= lease_boundary)
    and (select count(*) from public.notifications s where s.user_id = n.user_id
      and s.status = 'sent' and s.type not in ('event_rejected', 'event_changed', 'event_cancelled')
      and s.sent_at >= day_start and s.sent_at < day_end) >= 3;

  return query
  with ranked as (
    select n.id, n.user_id, n.type, n.created_at,
      row_number() over (partition by n.user_id, (n.type in ('event_approved', 'weekly_digest')) order by n.created_at, n.id) as position
    from public.notifications n
    where n.status = 'pending' and n.type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled', 'weekly_digest')
      and n.delivery_after <= current_time_utc
      and (n.delivery_claimed_at is null or n.delivery_claimed_at <= lease_boundary)
  ), eligible as (
    select r.id
    from ranked r
    where r.type not in ('event_approved', 'weekly_digest') or r.position <= 3 - (
      select count(*) from public.notifications s where s.user_id = r.user_id
        and s.type not in ('event_rejected', 'event_changed', 'event_cancelled')
        and ((s.status = 'sent' and s.sent_at >= day_start and s.sent_at < day_end)
          or (s.status = 'pending' and s.delivery_claimed_at > lease_boundary))
    )
    order by (r.type in ('event_approved', 'weekly_digest')), r.created_at, r.id
    limit greatest(1, least(coalesce(p_limit, 12), 24))
  ), claimed as (
    update public.notifications n
    set delivery_token = gen_random_uuid(), delivery_claimed_at = current_time_utc,
        delivery_attempts = n.delivery_attempts + 1
    from eligible e where n.id = e.id and n.status = 'pending'
    returning n.*
  )
  select n.id, n.delivery_token, u.telegram_id, u.language, n.type, n.event_id, n.event_title, n.rejection_reason, d.items
  from claimed n join public.users u on u.id = n.user_id
  left join private.weekly_digests d on d.week = n.digest_week
  order by n.created_at, n.id;
end;
$$;

create function public.claim_weekly_digest_channel()
returns table (week date, delivery_token uuid, chat_id text, items jsonb)
language plpgsql security definer
set search_path = ''
as $$
declare
  channel text;
begin
  select trim(decrypted_secret) into channel from vault.decrypted_secrets
  where name = 'ryadom_telegram_digest_channel';
  if channel is null or channel !~ '^(@[A-Za-z0-9_]{5,32}|-100[0-9]+)$' then return; end if;

  update private.weekly_digests d set status = 'failed', delivery_token = null, claimed_at = null, last_error = 'digest_expired'
  where d.status = 'pending' and (d.claimed_at is null or d.claimed_at <= now() - interval '2 minutes')
    and (d.attempts >= 5 or (d.week + 4)::timestamp at time zone 'Asia/Almaty' <= now());

  return query
  with ready as (
    select d.week from private.weekly_digests d
    where d.status = 'pending' and d.retry_at <= now()
      and (d.claimed_at is null or d.claimed_at <= now() - interval '2 minutes')
    order by d.week for update skip locked limit 1
  )
  update private.weekly_digests d
  set delivery_token = gen_random_uuid(), claimed_at = now(), attempts = d.attempts + 1
  from ready where d.week = ready.week returning d.week, d.delivery_token, channel, d.items;
end;
$$;

create function public.finish_weekly_digest_channel(
  p_week date, p_delivery_token uuid, p_outcome text, p_error text default null, p_retry_after integer default null
)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_outcome is null or p_outcome not in ('sent', 'failed', 'retry') then
    raise sqlstate 'PT400' using message = 'Invalid delivery outcome';
  end if;

  update private.weekly_digests d set
    status = case
      when p_outcome = 'sent' then 'sent'::public.notification_status
      when p_outcome = 'retry' and d.attempts < 5 then 'pending'::public.notification_status
      else 'failed'::public.notification_status
    end,
    sent_at = case when p_outcome = 'sent' then clock_timestamp() end,
    delivery_token = null, claimed_at = null, last_error = left(p_error, 40),
    retry_at = now() + make_interval(secs => greatest(least(3600, coalesce(p_retry_after, 0)), 60 * (1 << (d.attempts - 1))))
  where d.week = p_week and d.delivery_token = p_delivery_token and d.status = 'pending';
  return found;
end;
$$;

revoke execute on function public.claim_telegram_notifications(integer), public.claim_weekly_digest_channel(),
  public.finish_weekly_digest_channel(date, uuid, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_telegram_notifications(integer), public.claim_weekly_digest_channel(),
  public.finish_weekly_digest_channel(date, uuid, text, text, integer) to service_role;

select cron.schedule(
  'ryadom_deliver_telegram_notifications',
  '* * * * *',
  $job$
    select private.enqueue_weekly_digest(statement_timestamp());
    select net.http_post(
      url := endpoint.decrypted_secret,
      headers := jsonb_build_object('Content-Type', 'application/json', 'X-Ryadom-Dispatch-Secret', secret.decrypted_secret),
      body := '{}'::jsonb, timeout_milliseconds := 45000
    )
    from vault.decrypted_secrets secret cross join vault.decrypted_secrets endpoint
    where secret.name = 'ryadom_telegram_dispatch_secret' and endpoint.name = 'ryadom_telegram_function_url'
      and (
        exists (
          select 1 from public.notifications n
          where n.status = 'pending'
            and n.type in ('event_approved', 'event_rejected', 'event_changed', 'event_cancelled', 'weekly_digest')
            and n.delivery_after <= statement_timestamp()
            and (n.delivery_claimed_at is null or n.delivery_claimed_at <= statement_timestamp() - interval '2 minutes')
        ) or (
          exists (select 1 from vault.decrypted_secrets where name = 'ryadom_telegram_digest_channel'
            and trim(decrypted_secret) ~ '^(@[A-Za-z0-9_]{5,32}|-100[0-9]+)$')
          and exists (select 1 from private.weekly_digests d where d.status = 'pending'
            and d.retry_at <= statement_timestamp()
            and (d.claimed_at is null or d.claimed_at <= statement_timestamp() - interval '2 minutes'))
        )
      );
  $job$
);
