create function public.enforce_event_lifecycle()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  critical_fields_changed boolean;
  content_changed boolean;
begin
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'pending_moderation') then
      raise exception using errcode = '23514', message = 'New events must be drafts or explicitly submitted to moderation';
    end if;
    if new.starts_at < statement_timestamp() then
      raise exception using errcode = '23514', message = 'Event starts_at cannot be in the past';
    end if;
    return new;
  end if;

  critical_fields_changed :=
    (new.starts_at, new.ends_at, new.lat, new.lng, new.address, new.category_id)
    is distinct from
    (old.starts_at, old.ends_at, old.lat, old.lng, old.address, old.category_id);

  content_changed := critical_fields_changed or
    (new.title, new.description, new.price, new.poster_url)
    is distinct from
    (old.title, old.description, old.price, old.poster_url);

  if old.status = 'published' and critical_fields_changed and new.status = 'published' then
    new.status := 'pending_moderation';
  end if;

  if old.status = 'published' and critical_fields_changed and new.status <> 'pending_moderation' then
    raise exception using errcode = '23514', message = 'Critical edits to a published event require moderation';
  end if;

  if new.status is distinct from old.status then
    if not (
      (old.status = 'draft' and new.status = 'pending_moderation')
      or (old.status = 'pending_moderation' and new.status in ('published', 'rejected'))
      or (old.status = 'rejected' and new.status = 'draft')
      or (old.status = 'published' and new.status in ('cancelled', 'rejected', 'archived'))
      or (old.status = 'published' and new.status = 'pending_moderation' and critical_fields_changed)
    ) then
      raise exception using errcode = '23514', message = format(
        'Invalid event status transition: %s -> %s', old.status, new.status
      );
    end if;

    if new.status = 'published' and new.ends_at <= statement_timestamp() then
      raise exception using errcode = '23514', message = 'Cannot publish an ended event';
    end if;

    if new.status = 'cancelled' and new.starts_at <= statement_timestamp() then
      raise exception using errcode = '23514', message = 'Cannot cancel an event that has already started';
    end if;

    if new.status = 'archived' and new.ends_at > statement_timestamp() then
      raise exception using errcode = '23514', message = 'Cannot archive an event before it ends';
    end if;

    if old.status = 'rejected' then
      new.rejection_reason := null;
    end if;
  end if;

  if (content_changed or (old.status = 'draft' and new.status = 'pending_moderation'))
      and new.starts_at < statement_timestamp() then
    raise exception using errcode = '23514', message = 'Event starts_at cannot be in the past';
  end if;

  return new;
end;
$$;

create trigger enforce_event_lifecycle
before insert or update on public.events
for each row execute function public.enforce_event_lifecycle();

revoke execute on function public.enforce_event_lifecycle() from public, anon, authenticated;
