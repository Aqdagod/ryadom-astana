insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('withdrawn-posters', 'withdrawn-posters', false, 5 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create table private.poster_withdrawals (
  object_name text primary key,
  event_id uuid not null,
  poster_url text not null,
  requested_at timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  withdrawn_at timestamptz
);

alter table private.poster_withdrawals enable row level security;
revoke all on private.poster_withdrawals from public, anon, authenticated, service_role;

create function private.enqueue_copyright_poster_withdrawal()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  poster_url text;
  author_id uuid;
  object_name text;
begin
  select e.poster_url, e.author_id into poster_url, author_id
  from public.events e
  join public.reports r on r.event_id = e.id
  where e.id = new.event_id and r.id = new.report_id and r.reason = 'copyright';

  object_name := substring(poster_url from '/storage/v1/object/public/posters/([a-f0-9-]+/[a-f0-9-]+\.(?:jpg|png|webp))$');
  if split_part(object_name, '/', 1) = author_id::text then
    insert into private.poster_withdrawals (object_name, event_id, poster_url)
    values (object_name, new.event_id, poster_url)
    on conflict do nothing;
  end if;
  return null;
end;
$$;

create trigger enqueue_copyright_poster_withdrawal after insert on public.moderations
  for each row when (new.decision = 'rejected' and new.report_id is not null)
  execute function private.enqueue_copyright_poster_withdrawal();

create function private.clear_withdrawn_poster()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from private.poster_withdrawals w
    where w.poster_url = new.poster_url and w.event_id = new.id
  ) then
    new.poster_url := null;
  end if;
  return new;
end;
$$;

create trigger remove_withdrawn_poster_from_draft before update of status on public.events
  for each row when (old.status = 'rejected' and new.status = 'draft')
  execute function private.clear_withdrawn_poster();

revoke execute on function private.enqueue_copyright_poster_withdrawal(), private.clear_withdrawn_poster()
  from public, anon, authenticated, service_role;

create function public.claim_poster_withdrawals()
returns table (object_name text, lease_token uuid)
language sql security definer
set search_path = ''
as $$
  with ready as (
    select w.object_name from private.poster_withdrawals w
    where w.withdrawn_at is null and (w.lease_until is null or w.lease_until <= now())
    order by w.requested_at limit 8 for update skip locked
  )
  update private.poster_withdrawals w
  set lease_until = now() + interval '5 minutes', lease_token = gen_random_uuid()
  from ready where w.object_name = ready.object_name
  returning w.object_name, w.lease_token;
$$;

create function public.finish_poster_withdrawal(p_object_name text, p_lease_token uuid)
returns boolean
language sql security definer
set search_path = ''
as $$
  with finished as (
    update private.poster_withdrawals w set withdrawn_at = now(), lease_until = null, lease_token = null
    where w.object_name = p_object_name and w.lease_token = p_lease_token and w.withdrawn_at is null
    returning 1
  )
  select exists (select 1 from finished);
$$;

revoke execute on function public.claim_poster_withdrawals(), public.finish_poster_withdrawal(text, uuid)
  from public, anon, authenticated;
grant execute on function public.claim_poster_withdrawals(), public.finish_poster_withdrawal(text, uuid)
  to service_role;
