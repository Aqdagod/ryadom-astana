create table public.web_login_sessions (
  token text primary key check (token ~ '^[A-Za-z0-9_-]{43}$'),
  browser_key_hash text not null check (browser_key_hash ~ '^[a-f0-9]{64}$'),
  user_id uuid references public.users(id) on delete cascade,
  session_token text,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'consumed')),
  claim_id uuid,
  claim_until timestamptz,
  expires_at timestamptz not null default now() + interval '5 minutes',
  created_at timestamptz not null default now(),
  check ((claim_id is null) = (claim_until is null)),
  check (status = 'pending' or (user_id is not null and claim_id is null)),
  check (status = 'confirmed' or session_token is null)
);

alter table public.web_login_sessions enable row level security;
revoke all on public.web_login_sessions from public, anon, authenticated, service_role;
grant select, insert, update on public.web_login_sessions to service_role;
create index web_login_sessions_expires_idx on public.web_login_sessions (expires_at);

create function public.consume_web_login(p_token text, p_browser_key_hash text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  login public.web_login_sessions;
  allowed boolean;
begin
  select * into login
    from public.web_login_sessions
    where token = p_token and browser_key_hash = p_browser_key_hash
    for update;

  if not found or login.expires_at <= clock_timestamp() or login.status = 'consumed' then
    return jsonb_build_object('status', 'expired');
  end if;

  if login.status = 'pending' then
    return jsonb_build_object('status', 'pending');
  end if;

  select not is_blocked and deleted_at is null into allowed
    from public.users where id = login.user_id for share;

  update public.web_login_sessions
    set status = 'consumed', session_token = null
    where token = login.token;

  if allowed is distinct from true or login.session_token is null then
    return jsonb_build_object('status', 'blocked');
  end if;

  return jsonb_build_object('status', 'confirmed', 'session_token', login.session_token);
end;
$$;

revoke all on function public.consume_web_login(text, text) from public, anon, authenticated;
grant execute on function public.consume_web_login(text, text) to service_role;

select cron.schedule(
  'ryadom_delete_expired_web_logins',
  '*/10 * * * *',
  $$delete from public.web_login_sessions where expires_at <= statement_timestamp()$$
);
