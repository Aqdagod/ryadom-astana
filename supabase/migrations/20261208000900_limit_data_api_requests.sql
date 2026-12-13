create table private.api_rate_limits (
  subject text primary key,
  request_times timestamptz[] not null default '{}',
  last_request_at timestamptz not null default statement_timestamp()
);

revoke all on private.api_rate_limits from public, anon, authenticated, service_role;
create index api_rate_limits_last_request_idx on private.api_rate_limits (last_request_at);

create function public.consume_api_quota(p_user_id uuid, p_guest_fingerprint text)
returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  bucket text;
  quota constant integer := case when p_user_id is null then 60 else 120 end;
  recent timestamptz[];
  checked_at timestamptz;
begin
  if p_user_id is null then
    if p_guest_fingerprint is null or p_guest_fingerprint !~ '^[0-9a-f]{64}$' then
      raise sqlstate 'PT400' using message = 'Invalid guest fingerprint';
    end if;
    bucket := 'guest:' || p_guest_fingerprint;
  else
    bucket := 'user:' || p_user_id::text;
  end if;

  loop
    select request_times into recent from private.api_rate_limits where subject = bucket for update;
    exit when found;
    insert into private.api_rate_limits (subject) values (bucket) on conflict do nothing;
  end loop;

  checked_at := clock_timestamp();
  select array(select hit from unnest(recent) as hit where hit > checked_at - interval '60 seconds') into recent;
  if cardinality(recent) >= quota then
    return greatest(1, ceil(extract(epoch from (recent[1] + interval '60 seconds' - checked_at)))::integer);
  end if;

  update private.api_rate_limits set request_times = array_append(recent, checked_at), last_request_at = checked_at
  where subject = bucket;
  return 0;
end;
$$;

revoke execute on function public.consume_api_quota(uuid, text) from public, anon, authenticated;
grant execute on function public.consume_api_quota(uuid, text) to service_role;

create function private.require_data_api_gateway()
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  expected text;
  supplied text := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb->>'x-ryadom-data-gateway';
begin
  if auth.role() = 'service_role' then return; end if;

  select decrypted_secret into expected from vault.decrypted_secrets where name = 'ryadom_data_api_secret';
  if expected is null or length(expected) < 32 then
    raise sqlstate 'PT503' using message = 'Data API gateway is unavailable';
  end if;

  if supplied is null or supplied <> expected then
    raise insufficient_privilege using message = 'Use the Ryadom Data API gateway';
  end if;
end;
$$;

revoke execute on function private.require_data_api_gateway() from public, anon, authenticated, service_role;
grant execute on function private.require_data_api_gateway() to anon, authenticated, service_role;
grant usage on schema private to service_role;

alter role authenticator set pgrst.db_pre_request = 'private.require_data_api_gateway';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

select cron.schedule(
  'ryadom_prune_api_rate_limits',
  '*/5 * * * *',
  $job$
    delete from private.api_rate_limits where last_request_at < statement_timestamp() - interval '2 minutes';
  $job$
);
