alter table public.events
  add column external_url text,
  add column updated_at timestamptz not null default now(),
  add constraint events_external_url_https check (
    external_url is null or (
      char_length(external_url) <= 2048 and
      external_url ~* '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]([a-z0-9-]*[a-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:]\\]*)?$'
    )
  ),
  add constraint events_description_length check (char_length(description) <= 4000) not valid;

grant insert (id, external_url), update (external_url) on public.events to authenticated;

create function private.touch_event_version()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.external_url is distinct from old.external_url and new.starts_at < statement_timestamp() then
    raise check_violation using message = 'Event starts_at cannot be in the past';
  end if;
  new.updated_at := greatest(statement_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

create trigger touch_event_version before update on public.events
  for each row execute function private.touch_event_version();
revoke execute on function private.touch_event_version() from public, anon, authenticated;

alter table public.reports add column comment text
  check (comment is null or char_length(btrim(comment)) between 1 and 1000);
grant insert (comment) on public.reports to authenticated;

create function private.poster_is_referenced(p_object_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where split_part(split_part(e.poster_url, '?', 1), '#', 1)
      like '%/storage/v1/object/public/posters/%'
      and split_part(split_part(split_part(e.poster_url, '?', 1), '#', 1), '/storage/v1/object/public/posters/', 2) = p_object_name
  );
$$;

revoke execute on function private.poster_is_referenced(text) from public, anon, authenticated;
grant execute on function private.poster_is_referenced(text) to authenticated;

create policy posters_delete_own_unreferenced on storage.objects for delete to authenticated
  using (
    bucket_id = 'posters' and (select private.app_role()) = 'user'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not private.poster_is_referenced(name)
  );

create function public.set_event_attendance(p_event_id uuid, p_attending boolean)
returns table (attending boolean, attendees_count bigint)
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  target public.events;
begin
  if actor is null then
    raise sqlstate 'PT401' using message = 'Войдите через Telegram';
  end if;
  if private.app_role() is distinct from 'user' then
    raise insufficient_privilege using message = 'Недостаточно прав';
  end if;
  if p_attending is null then
    raise sqlstate 'PT400' using message = 'Укажите состояние отметки';
  end if;

  select * into target from public.events where id = p_event_id for update;
  if not found or target.status <> 'published' or target.ends_at <= clock_timestamp() then
    raise sqlstate 'PT422' using message = 'Отметка недоступна для этого события';
  end if;

  if p_attending then
    insert into public.attendances (user_id, event_id)
      values (actor, p_event_id) on conflict (user_id, event_id) do nothing;
  else
    delete from public.attendances where user_id = actor and event_id = p_event_id;
  end if;

  return query select p_attending, count(*) from public.attendances where event_id = p_event_id;
end;
$$;

revoke execute on function public.set_event_attendance(uuid, boolean) from public, anon, authenticated;
grant execute on function public.set_event_attendance(uuid, boolean) to authenticated;

revoke insert (user_id, event_id), delete on public.attendances from authenticated;
