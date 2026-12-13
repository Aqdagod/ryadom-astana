alter table public.categories
  add column icon text check (icon is null or char_length(btrim(icon)) between 1 and 16),
  add column sort_order integer not null default 0 check (sort_order between 0 and 1000000),
  add column is_active boolean not null default true;

revoke update (slug) on public.categories from authenticated;
grant insert (icon, sort_order, is_active), update (icon, sort_order, is_active) on public.categories to authenticated;

create function private.require_active_event_category()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.category_id is not distinct from old.category_id then return new; end if;
  perform 1 from public.categories where id = new.category_id and is_active for share;
  if not found then raise sqlstate 'PT400' using message = 'Выберите действующую категорию'; end if;
  return new;
end;
$$;

alter function private.require_active_event_category() security definer;
revoke execute on function private.require_active_event_category() from public, anon, authenticated;
create trigger require_active_event_category before insert or update of category_id on public.events
  for each row execute function private.require_active_event_category();

alter table public.moderations add column report_id uuid references public.reports(id);
alter table public.reports add column resolved_at timestamptz;

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.users(id),
  action text not null check (action in (
    'event_approved', 'event_rejected', 'event_unpublished', 'event_edited',
    'report_resolved', 'report_dismissed', 'user_role_changed', 'user_blocked', 'user_unblocked',
    'category_created', 'category_updated', 'source_created', 'source_updated'
  )),
  target_id uuid not null,
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default clock_timestamp()
);

create index audit_logs_recent_idx on public.audit_logs (created_at desc, id desc);
create index audit_logs_actor_recent_idx on public.audit_logs (actor_id, created_at desc, id desc);

alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from public, anon, authenticated, service_role;
grant select on public.audit_logs to authenticated;
create policy audit_logs_staff_read on public.audit_logs for select to authenticated
  using ((select private.app_role()) = 'admin'
    or ((select private.app_role()) = 'moderator' and actor_id = (select auth.uid())));

create function private.record_staff_action(p_action text, p_target_id uuid, p_details jsonb)
returns void
language sql
set search_path = ''
as $$
  insert into public.audit_logs (actor_id, action, target_id, details)
  values (auth.uid(), p_action, p_target_id, p_details);
$$;
revoke execute on function private.record_staff_action(text, uuid, jsonb) from public, anon, authenticated, service_role;

create function private.audit_moderation_decision()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare event_title text;
begin
  if private.app_role() is distinct from 'moderator' or new.moderator_id is distinct from auth.uid() then return null; end if;
  select title into event_title from public.events where id = new.event_id;
  perform private.record_staff_action(
    case when new.report_id is not null then 'event_unpublished' else 'event_' || new.decision::text end,
    new.event_id,
    jsonb_strip_nulls(jsonb_build_object('title', event_title, 'reason', new.reason, 'report_id', new.report_id))
  );
  return null;
end;
$$;

create function private.record_imported_event_edit()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if private.app_role() = 'moderator' and private.event_has_source(new.id)
    and (new.title, new.description, new.starts_at, new.ends_at, new.address, new.lat, new.lng, new.category_id,
      new.price, new.poster_url, new.external_url)
      is distinct from
    (old.title, old.description, old.starts_at, old.ends_at, old.address, old.lat, old.lng, old.category_id,
      old.price, old.poster_url, old.external_url) then
    insert into public.moderations (event_id, moderator_id, decision) values (new.id, auth.uid(), 'edited');
  end if;
  return null;
end;
$$;

create function private.audit_report_resolution()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare event_title text;
begin
  if private.app_role() = 'moderator' and new.resolved_by = auth.uid() then
    select title into event_title from public.events where id = new.event_id;
    perform private.record_staff_action('report_' || new.status::text, new.id,
      jsonb_build_object('event_id', new.event_id, 'title', event_title));
  end if;
  return null;
end;
$$;

create function private.audit_admin_profile_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if private.app_role() is distinct from 'admin' then return null; end if;
  if new.role is distinct from old.role then
    perform private.record_staff_action('user_role_changed', new.id,
      jsonb_build_object('from', old.role, 'to', new.role));
  end if;
  if new.is_blocked is distinct from old.is_blocked then
    perform private.record_staff_action(case when new.is_blocked then 'user_blocked' else 'user_unblocked' end,
      new.id, '{}'::jsonb);
  end if;
  return null;
end;
$$;

create function private.audit_admin_catalog_change()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if private.app_role() is distinct from 'admin' then return null; end if;
  if tg_op = 'UPDATE' and new is not distinct from old then return null; end if;
  perform private.record_staff_action(
    case when tg_table_name = 'categories' then 'category_' else 'source_' end
      || case when tg_op = 'INSERT' then 'created' else 'updated' end,
    new.id,
    case when tg_table_name = 'categories' then jsonb_build_object(
         'title', to_jsonb(new)->>'name_ru', 'active', to_jsonb(new)->'is_active')
      else jsonb_build_object('title', to_jsonb(new)->>'name', 'active', to_jsonb(new)->'is_active') end
  );
  return null;
end;
$$;

revoke execute on function private.audit_moderation_decision(), private.record_imported_event_edit(),
  private.audit_report_resolution(), private.audit_admin_profile_change(), private.audit_admin_catalog_change()
  from public, anon, authenticated, service_role;
create trigger audit_moderation_decision after insert on public.moderations
  for each row execute function private.audit_moderation_decision();
create trigger record_imported_event_edit after update on public.events
  for each row when (old.status = 'pending_moderation' and new.status = 'pending_moderation')
  execute function private.record_imported_event_edit();
create trigger audit_report_resolution after update of status on public.reports
  for each row when (old.status = 'open' and new.status in ('resolved', 'dismissed'))
  execute function private.audit_report_resolution();
create trigger audit_admin_profile_change after update of role, is_blocked on public.users
  for each row execute function private.audit_admin_profile_change();
create trigger audit_admin_category_change after insert or update on public.categories
  for each row execute function private.audit_admin_catalog_change();
create trigger audit_admin_source_change after insert or update on public.sources
  for each row execute function private.audit_admin_catalog_change();

drop function public.resolve_event_report(uuid, public.report_status);

create function public.resolve_event_report(p_report_id uuid, p_resolution public.report_status, p_reason text default null)
returns public.reports
language plpgsql security definer
set search_path = ''
as $$
declare
  report public.reports;
  event public.events;
  reason text := regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  if private.app_role() is distinct from 'moderator' then
    raise insufficient_privilege using message = 'Недостаточно прав';
  end if;
  if p_resolution is null or p_resolution not in ('resolved', 'dismissed') then
    raise sqlstate 'PT400' using message = 'Недопустимое решение по жалобе';
  end if;

  select e.* into event from public.events e
  join public.reports r on r.event_id = e.id where r.id = p_report_id for update of e;
  select * into report from public.reports where id = p_report_id and status = 'open' for update;
  if not found then raise sqlstate 'PT409' using message = 'Жалоба уже обработана или отсутствует'; end if;

  if p_resolution = 'resolved' and event.status = 'published' then
    if reason is null then
      raise sqlstate 'PT409' using message = 'Событие опубликовано. Укажите причину снятия с публикации';
    end if;
    if char_length(reason) < 10 then
      raise sqlstate 'PT400' using message = 'Причина снятия должна содержать минимум 10 символов';
    end if;

    update public.events set status = 'rejected', rejection_reason = reason where id = event.id;
    insert into public.moderations (event_id, moderator_id, decision, reason, report_id)
      values (event.id, auth.uid(), 'rejected', reason, report.id);
    insert into public.notifications (user_id, event_id, type)
      select id, event.id, 'event_rejected' from public.users where id = event.author_id and deleted_at is null;
  elsif p_resolution = 'resolved' and reason is not null then
    raise sqlstate 'PT409' using message = 'Событие больше не опубликовано';
  end if;

  update public.reports set status = p_resolution, resolved_by = auth.uid(), resolved_at = clock_timestamp()
  where id = report.id returning * into report;
  return report;
end;
$$;

revoke execute on function public.resolve_event_report(uuid, public.report_status, text) from public, anon, authenticated;
grant execute on function public.resolve_event_report(uuid, public.report_status, text) to authenticated;

create function public.get_admin_overview()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if private.app_role() is distinct from 'admin' then
    raise insufficient_privilege using message = 'Недостаточно прав';
  end if;

  return jsonb_build_object(
    'users', (select count(*) from public.users where deleted_at is null),
    'events', (select count(*) from public.events),
    'published', (select count(*) from public.events where status = 'published' and ends_at > statement_timestamp()),
    'pending', (select count(*) from public.events where status = 'pending_moderation'),
    'open_reports', (select count(*) from public.reports where status = 'open'),
    'top_categories', coalesce((
      select jsonb_agg(to_jsonb(top) order by top.events desc, top.id) from (
        select c.id, c.name_ru, c.name_kz, count(*) as events
        from public.categories c join public.events e on e.category_id = c.id
        where e.status = 'published' and e.ends_at > statement_timestamp()
        group by c.id order by events desc, c.id limit 5
      ) top
    ), '[]'::jsonb),
    'imported_approval_rate', (
      select round(100.0 * count(*) filter (where m.decision = 'approved') / nullif(count(*), 0), 1)
      from (
        select distinct on (m.event_id) m.decision from public.moderations m
        where m.decision in ('approved', 'rejected')
          and exists (select 1 from public.event_sources s where s.event_id = m.event_id)
        order by m.event_id, m.created_at desc, m.id desc
      ) m
    )
  );
end;
$$;

revoke execute on function public.get_admin_overview() from public, anon, authenticated;
grant execute on function public.get_admin_overview() to authenticated;
