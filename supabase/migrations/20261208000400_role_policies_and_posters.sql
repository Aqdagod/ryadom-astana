create schema if not exists private;
grant usage on schema private to authenticated, anon;

create function private.app_role()
returns public.user_role
language sql stable security definer
set search_path = ''
as $$
  select role from public.users
  where id = auth.uid() and not is_blocked and deleted_at is null;
$$;

create function private.event_is_public(event_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events
    where id = event_id and status = 'published' and ends_at > statement_timestamp()
  );
$$;

create function private.event_has_source(event_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.event_sources where event_sources.event_id = $1);
$$;

revoke execute on function private.app_role(), private.event_is_public(uuid),
  private.event_has_source(uuid) from public;
grant execute on function private.app_role(), private.event_is_public(uuid),
  private.event_has_source(uuid) to authenticated;
grant execute on function private.app_role() to anon;

grant select on public.users, public.moderations, public.attendances, public.favorites,
  public.subscriptions, public.reports, public.sources, public.notifications to authenticated;
grant select on public.event_sources to anon, authenticated;
grant update (language, role, is_blocked) on public.users to authenticated;
grant insert (slug, name_ru, name_kz), update (slug, name_ru, name_kz)
  on public.categories to authenticated;
grant insert (author_id, category_id, title, description, starts_at, ends_at, lat, lng, address, price, poster_url, status),
  update (category_id, title, description, starts_at, ends_at, lat, lng, address, price, poster_url, status)
  on public.events to authenticated;
grant insert (user_id, event_id), delete on public.attendances, public.favorites to authenticated;
grant insert (user_id, type, category_id, author_id), delete on public.subscriptions to authenticated;
grant insert (event_id, reporter_id, reason) on public.reports to authenticated;
grant insert (handle, name, is_active), update (handle, name, is_active) on public.sources to authenticated;

create policy users_read_self_or_admin on public.users for select to authenticated
  using (deleted_at is null and (id = (select auth.uid()) or (select private.app_role()) = 'admin'));
create policy users_update_self_or_admin on public.users for update to authenticated
  using (deleted_at is null and (
    (id = (select auth.uid()) and (select private.app_role()) is not null)
    or (select private.app_role()) = 'admin'
  ))
  with check (deleted_at is null);

create function private.protect_user_update()
returns trigger
language plpgsql security invoker
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if (new.role, new.is_blocked) is distinct from (old.role, old.is_blocked)
       and (private.app_role() is distinct from 'admin' or old.id = auth.uid()) then
      raise insufficient_privilege using message = 'Недостаточно прав';
    end if;
    if new.language is distinct from old.language and old.id <> auth.uid() then
      raise insufficient_privilege using message = 'Недостаточно прав';
    end if;
  end if;
  return new;
end;
$$;

create trigger protect_user_update before update on public.users
  for each row execute function private.protect_user_update();

create policy categories_insert_admin on public.categories for insert to authenticated
  with check ((select private.app_role()) = 'admin');
create policy categories_update_admin on public.categories for update to authenticated
  using ((select private.app_role()) = 'admin') with check ((select private.app_role()) = 'admin');

create policy events_read_author on public.events for select to authenticated
  using ((select private.app_role()) = 'user' and author_id = (select auth.uid()));
create policy events_read_saved_history on public.events for select to authenticated
  using ((select private.app_role()) = 'user'
    and (status in ('archived', 'cancelled') or (status = 'published' and ends_at <= statement_timestamp()))
    and (exists (select 1 from public.attendances where event_id = events.id and user_id = (select auth.uid()))
      or exists (select 1 from public.favorites where event_id = events.id and user_id = (select auth.uid()))));
create policy events_read_moderation on public.events for select to authenticated
  using ((select private.app_role()) = 'moderator' and (
    status in ('pending_moderation', 'published')
    or exists (select 1 from public.reports where event_id = events.id)
  ));
create policy events_insert_author on public.events for insert to authenticated
  with check ((select private.app_role()) = 'user'
    and author_id = (select auth.uid()) and status in ('draft', 'pending_moderation'));
create policy events_update_author on public.events for update to authenticated
  using ((select private.app_role()) = 'user'
    and author_id = (select auth.uid()) and status in ('draft', 'published', 'rejected'))
  with check ((select private.app_role()) = 'user' and author_id = (select auth.uid())
    and status in ('draft', 'pending_moderation', 'published', 'cancelled'));
create policy events_update_imported_in_queue on public.events for update to authenticated
  using ((select private.app_role()) = 'moderator' and status = 'pending_moderation' and private.event_has_source(id))
  with check ((select private.app_role()) = 'moderator' and status = 'pending_moderation' and private.event_has_source(id));

create policy moderations_read_moderator on public.moderations for select to authenticated
  using ((select private.app_role()) = 'moderator');
create policy moderations_read_author on public.moderations for select to authenticated
  using ((select private.app_role()) = 'user' and exists (
    select 1 from public.events where id = event_id and author_id = (select auth.uid())
  ));

create policy attendances_read_own on public.attendances for select to authenticated
  using ((select private.app_role()) = 'user' and user_id = (select auth.uid()));
create policy attendances_insert_own on public.attendances for insert to authenticated
  with check ((select private.app_role()) = 'user' and user_id = (select auth.uid()) and private.event_is_public(event_id));
create policy attendances_delete_own on public.attendances for delete to authenticated
  using ((select private.app_role()) = 'user' and user_id = (select auth.uid()) and private.event_is_public(event_id));

create policy favorites_read_own on public.favorites for select to authenticated
  using ((select private.app_role()) = 'user' and user_id = (select auth.uid()));
create policy favorites_insert_own on public.favorites for insert to authenticated
  with check ((select private.app_role()) = 'user' and user_id = (select auth.uid()) and private.event_is_public(event_id));
create policy favorites_delete_own on public.favorites for delete to authenticated
  using ((select private.app_role()) = 'user' and user_id = (select auth.uid()));

create policy subscriptions_read_own on public.subscriptions for select to authenticated
  using ((select private.app_role()) = 'user' and user_id = (select auth.uid()));
create policy subscriptions_insert_own on public.subscriptions for insert to authenticated
  with check ((select private.app_role()) = 'user' and user_id = (select auth.uid()) and (
    type = 'category' or exists (
      select 1 from public.events where events.author_id = subscriptions.author_id
        and status = 'published' and ends_at > statement_timestamp()
    )
  ));
create policy subscriptions_delete_own on public.subscriptions for delete to authenticated
  using ((select private.app_role()) = 'user' and user_id = (select auth.uid()));

create policy reports_read_own_or_moderator on public.reports for select to authenticated
  using ((select private.app_role()) = 'moderator'
    or ((select private.app_role()) = 'user' and reporter_id = (select auth.uid())));
create policy reports_insert_own on public.reports for insert to authenticated
  with check ((select private.app_role()) = 'user'
    and reporter_id = (select auth.uid()) and private.event_is_public(event_id));

create policy sources_read_admin on public.sources for select to authenticated
  using ((select private.app_role()) = 'admin');
create policy sources_insert_admin on public.sources for insert to authenticated
  with check ((select private.app_role()) = 'admin');
create policy sources_update_admin on public.sources for update to authenticated
  using ((select private.app_role()) = 'admin') with check ((select private.app_role()) = 'admin');

create policy event_sources_follow_event_visibility on public.event_sources for select to anon, authenticated
  using (exists (select 1 from public.events where id = event_id));

alter table public.notifications add column read_at timestamptz;
grant update (read_at) on public.notifications to authenticated;
create policy notifications_read_own on public.notifications for select to authenticated
  using ((select private.app_role()) is not null and user_id = (select auth.uid()));
create policy notifications_update_read_at on public.notifications for update to authenticated
  using ((select private.app_role()) is not null and user_id = (select auth.uid()))
  with check ((select private.app_role()) is not null and user_id = (select auth.uid()));

create view public.public_authors with (security_barrier = true) as
  select users.id, users.name from public.users
  where exists (
    select 1 from public.events where author_id = users.id
      and status = 'published' and ends_at > statement_timestamp()
  ) or (
    private.app_role() = 'user' and users.deleted_at is null
    and exists (select 1 from public.subscriptions where author_id = users.id and user_id = auth.uid())
  );

create view public.event_attendance_counts with (security_barrier = true) as
  select events.id as event_id,
    (select count(*) from public.attendances where event_id = events.id) as attendees_count
  from public.events
  where status = 'published' and ends_at > statement_timestamp();

revoke all on public.public_authors, public.event_attendance_counts from public, anon, authenticated;
grant select on public.public_authors, public.event_attendance_counts to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('posters', 'posters', true, 5 * 1024 * 1024, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = excluded.public,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy posters_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'posters' and (select private.app_role()) = 'user'
    and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy posters_read_own_metadata on storage.objects for select to authenticated
  using (bucket_id = 'posters' and (select private.app_role()) = 'user'
    and (storage.foldername(name))[1] = (select auth.uid())::text);

create function public.moderate_event(p_event_id uuid, p_decision public.moderation_decision, p_reason text default null)
returns public.events
language plpgsql security definer
set search_path = ''
as $$
declare
  event public.events;
  reason text := regexp_replace(p_reason, '^[[:space:]]+|[[:space:]]+$', '', 'g');
begin
  if private.app_role() is distinct from 'moderator' then
    raise insufficient_privilege using message = 'Недостаточно прав';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected') then
    raise sqlstate 'PT400' using message = 'Недопустимое решение';
  end if;
  if p_decision = 'rejected' and (reason is null or char_length(reason) < 10) then
    raise sqlstate 'PT400' using message = 'Причина отклонения должна содержать минимум 10 символов';
  end if;

  update public.events set
    status = case when p_decision = 'approved' then 'published'::public.event_status else 'rejected'::public.event_status end,
    rejection_reason = case when p_decision = 'rejected' then reason end
  where id = p_event_id and status = 'pending_moderation'
  returning * into event;
  if not found then
    raise sqlstate 'PT409' using message = 'Событие больше не находится на модерации';
  end if;

  insert into public.moderations (event_id, moderator_id, decision, reason)
    values (event.id, auth.uid(), p_decision, event.rejection_reason);
  insert into public.notifications (user_id, event_id, type)
    select id, event.id,
      case when p_decision = 'rejected' then 'event_rejected'::public.notification_type else 'event_approved'::public.notification_type end
    from public.users where id = event.author_id and deleted_at is null;
  return event;
end;
$$;

create function public.resolve_event_report(p_report_id uuid, p_resolution public.report_status)
returns public.reports
language plpgsql security definer
set search_path = ''
as $$
declare
  report public.reports;
  event public.events;
  reason text;
begin
  if private.app_role() is distinct from 'moderator' then
    raise insufficient_privilege using message = 'Недостаточно прав';
  end if;
  if p_resolution is null or p_resolution not in ('resolved', 'dismissed') then
    raise sqlstate 'PT400' using message = 'Недопустимое решение по жалобе';
  end if;

  update public.reports set status = p_resolution, resolved_by = auth.uid()
  where id = p_report_id and status = 'open'
  returning * into report;
  if not found then
    raise sqlstate 'PT409' using message = 'Жалоба уже обработана или отсутствует';
  end if;

  if p_resolution = 'resolved' then
    reason := 'Снято с публикации по жалобе';
    update public.events set status = 'rejected', rejection_reason = reason
    where id = report.event_id and status = 'published'
    returning * into event;
    if not found then
      raise sqlstate 'PT409' using message = 'Событие больше не опубликовано';
    end if;
    insert into public.moderations (event_id, moderator_id, decision, reason)
      values (event.id, auth.uid(), 'rejected', reason);
    insert into public.notifications (user_id, event_id, type)
      select id, event.id, 'event_rejected'
      from public.users where id = event.author_id and deleted_at is null;
  end if;
  return report;
end;
$$;

revoke execute on function public.moderate_event(uuid, public.moderation_decision, text),
  public.resolve_event_report(uuid, public.report_status) from public, anon, authenticated;
grant execute on function public.moderate_event(uuid, public.moderation_decision, text),
  public.resolve_event_report(uuid, public.report_status) to authenticated;

create function private.enqueue_event_changes()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.status = 'cancelled'
    or (old.starts_at, old.ends_at, old.address, old.lat, old.lng)
       is distinct from (new.starts_at, new.ends_at, new.address, new.lat, new.lng) then
    insert into public.notifications (user_id, event_id, type)
      select attendances.user_id, new.id,
        case when new.status = 'cancelled' then 'event_cancelled'::public.notification_type
          else 'event_changed'::public.notification_type end
      from public.attendances
      join public.users on users.id = attendances.user_id and users.deleted_at is null
      where attendances.event_id = new.id;
  end if;
  return null;
end;
$$;

create trigger enqueue_event_changes after update on public.events for each row
  when (old.status = 'published') execute function private.enqueue_event_changes();

create function public.anonymize_telegram_account(p_user_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform id from auth.users where id = p_user_id for update;
  if not found then
    raise sqlstate 'PT401' using message = 'Сессия недействительна';
  end if;

  update public.users set telegram_id = null, name = 'Удалённый пользователь',
    role = 'user', language = 'ru', is_blocked = true, deleted_at = statement_timestamp()
  where id = p_user_id and deleted_at is null;
  if not found then
    raise sqlstate 'PT403' using message = 'Профиль недоступен';
  end if;

  delete from public.attendances where user_id = p_user_id;
  delete from public.favorites where user_id = p_user_id;
  delete from public.subscriptions where user_id = p_user_id or author_id = p_user_id;
  delete from public.notifications where user_id = p_user_id;

  update storage.objects set owner_id = null, owner = null
  where bucket_id = 'posters' and (owner_id = p_user_id::text or owner = p_user_id);
  delete from auth.users where id = p_user_id;
end;
$$;

revoke execute on function public.anonymize_telegram_account(uuid) from public, anon, authenticated;
grant execute on function public.anonymize_telegram_account(uuid) to service_role;

create function private.protect_telegram_auth_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.email is distinct from old.email and not (
      old.email ~ '^tg_[0-9]+@telegram[.]ryadom[.]local$'
      and coalesce(new.email, '') ~ '^tg_[0-9a-f]{64}@telegram[.]ryadom[.]invalid$'
    ))
    or (new.email_change is distinct from old.email_change and nullif(new.email_change, '') is not null)
    or (new.phone is distinct from old.phone and nullif(new.phone, '') is not null)
    or (new.phone_change is distinct from old.phone_change and nullif(new.phone_change, '') is not null)
    or (new.encrypted_password is distinct from old.encrypted_password
      and nullif(new.encrypted_password, '') is not null) then
    raise insufficient_privilege using message = 'Telegram is the sign-in method for this account';
  end if;

  new.raw_user_meta_data := jsonb_strip_nulls(jsonb_build_object(
    'email_verified', new.raw_user_meta_data -> 'email_verified',
    'phone_verified', new.raw_user_meta_data -> 'phone_verified'
  ));
  return new;
end;
$$;

create trigger protect_telegram_auth_identity before update on auth.users
  for each row when (old.email ~ '^tg_[0-9a-f]+@telegram[.]ryadom[.](local|invalid)$')
  execute function private.protect_telegram_auth_identity();

revoke execute on function private.protect_user_update(), private.enqueue_event_changes(),
  private.protect_telegram_auth_identity() from public, anon, authenticated;
