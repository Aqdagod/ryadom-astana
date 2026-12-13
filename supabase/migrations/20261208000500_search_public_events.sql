create extension if not exists pg_trgm with schema extensions;

create type public.public_event_result as (
  id uuid,
  author_id uuid,
  category_id uuid,
  title text,
  description text,
  starts_at timestamptz,
  ends_at timestamptz,
  lat double precision,
  lng double precision,
  address text,
  price numeric,
  poster_url text,
  status public.event_status,
  created_at timestamptz,
  author_name text,
  category_slug text,
  category_name_ru text,
  category_name_kz text,
  attendees_count bigint,
  source_url text,
  distance_m double precision
);

create function public.get_events_in_bbox(
  p_bbox double precision[] default null,
  p_lat double precision default null,
  p_lng double precision default null,
  p_radius_m double precision default null,
  p_category_ids uuid[] default null,
  p_from timestamptz default null,
  p_until timestamptz default null,
  p_price text default 'all',
  p_min_price numeric default null,
  p_max_price numeric default null,
  p_search text default null,
  p_sort text default 'time',
  p_limit integer default 200,
  p_offset integer default 0,
  p_event_id uuid default null,
  p_author_id uuid default null
)
returns setof public.public_event_result
language plpgsql stable security definer
set search_path = ''
set plan_cache_mode = 'force_custom_plan'
as $$
declare
  bounds extensions.geometry;
  origin extensions.geography;
  search_text text := lower(btrim(p_search));
begin
  if p_bbox is not null then
    if (array_ndims(p_bbox) = 1 and array_lower(p_bbox, 1) = 1 and cardinality(p_bbox) = 4
        and p_bbox[1] between -180 and 180 and p_bbox[3] between -180 and 180
        and p_bbox[2] between -90 and 90 and p_bbox[4] between -90 and 90
        and p_bbox[1] < p_bbox[3] and p_bbox[2] < p_bbox[4]) is not true then
      raise sqlstate 'PT400' using message = 'Некорректные границы карты';
    end if;
    bounds := extensions.st_makeenvelope(p_bbox[1], p_bbox[2], p_bbox[3], p_bbox[4], 4326);
  end if;

  if p_lat is not null or p_lng is not null then
    if (p_lat between -90 and 90 and p_lng between -180 and 180) is not true then
      raise sqlstate 'PT400' using message = 'Некорректные координаты точки';
    end if;
    origin := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  end if;

  if p_radius_m is not null and (origin is null or not (p_radius_m > 0 and p_radius_m < 'Infinity'::float8)) then
    raise sqlstate 'PT400' using message = 'Для радиуса нужна точка отсчёта и положительное расстояние';
  end if;

  if (p_price in ('all', 'free', 'paid') and p_sort in ('time', 'distance')
      and p_limit between 1 and 200 and p_offset >= 0) is not true
      or (p_sort = 'distance' and origin is null)
      or (p_min_price is not null and not (p_min_price >= 0 and p_min_price < 'Infinity'::numeric))
      or (p_max_price is not null and not (p_max_price >= 0 and p_max_price < 'Infinity'::numeric))
      or p_min_price > p_max_price or p_from >= p_until then
    raise sqlstate 'PT400' using message = 'Некорректные параметры фильтров';
  end if;

  return query
  with matches as materialized (
    select e.*, d.distance_m
    from public.events as e
    cross join lateral (
      select case when origin is not null then extensions.st_distance(
        extensions.st_setsrid(extensions.st_makepoint(e.lng, e.lat), 4326)::extensions.geography, origin
      ) end as distance_m
    ) d
    where e.status = 'published' and e.ends_at > statement_timestamp()
      and (bounds is null or extensions.st_setsrid(extensions.st_makepoint(e.lng, e.lat), 4326)
        operator(extensions.&&) bounds)
      and (p_radius_m is null or extensions.st_dwithin(
        extensions.st_setsrid(extensions.st_makepoint(e.lng, e.lat), 4326)::extensions.geography, origin, p_radius_m))
      and (coalesce(cardinality(p_category_ids), 0) = 0 or e.category_id = any (p_category_ids))
      and (p_from is null or e.starts_at >= p_from)
      and (p_until is null or e.starts_at < p_until)
      and (p_price = 'all' or (p_price = 'free' and e.price = 0) or (p_price = 'paid' and e.price > 0))
      and (p_min_price is null or e.price >= p_min_price)
      and (p_max_price is null or e.price <= p_max_price)
      and (coalesce(search_text, '') = '' or strpos(lower(concat_ws(' ', e.title, e.description, e.address)), search_text) > 0)
      and (p_event_id is null or e.id = p_event_id)
      and (p_author_id is null or e.author_id = p_author_id)
    order by case when p_sort = 'distance' then d.distance_m end, e.starts_at, e.id
    limit p_limit offset p_offset
  )
  select m.id, m.author_id, m.category_id, m.title, m.description, m.starts_at, m.ends_at,
    m.lat, m.lng, m.address, m.price, m.poster_url, m.status, m.created_at,
    u.name, c.slug, c.name_ru, c.name_kz,
    (select count(*) from public.attendances a where a.event_id = m.id),
    (select s.original_url from public.event_sources s where s.event_id = m.id order by s.fetched_at, s.id limit 1),
    m.distance_m
  from matches m
  join public.users u on u.id = m.author_id
  join public.categories c on c.id = m.category_id
  order by case when p_sort = 'distance' then m.distance_m end, m.starts_at, m.id;
end;
$$;

create function public.get_nearby_events(
  user_lat double precision,
  user_lng double precision,
  radius_km double precision default 5,
  window_hours double precision default 3
)
returns setof public.public_event_result
language sql stable
set search_path = ''
as $$
  select * from public.get_events_in_bbox(
    p_lat => user_lat,
    p_lng => user_lng,
    p_radius_m => radius_km * 1000,
    p_from => statement_timestamp(),
    p_until => statement_timestamp() + make_interval(secs => least(window_hours, 3) * 3600),
    p_sort => 'distance',
    p_limit => 3
  );
$$;

create function public.find_event_duplicates(
  p_lat double precision, p_lng double precision, p_starts_at timestamptz, p_title text,
  p_exclude_id uuid default null
)
returns table (id uuid, title text, starts_at timestamptz, distance_m double precision)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  origin extensions.geography;
begin
  if private.app_role() is distinct from 'user' then
    raise insufficient_privilege using message = 'Недостаточно прав';
  end if;
  if (p_lat between 51.01 and 51.28 and p_lng between 71.25 and 71.62
      and isfinite(p_starts_at) and char_length(btrim(p_title)) between 3 and 100) is not true then
    raise sqlstate 'PT400' using message = 'Некорректные данные для поиска совпадений';
  end if;
  origin := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;

  return query
  select c.id, c.title, c.starts_at, extensions.st_distance(c.point, origin) as distance_m
  from (
    select e.id, e.title, e.starts_at,
      extensions.st_setsrid(extensions.st_makepoint(e.lng, e.lat), 4326)::extensions.geography as point
    from public.events e
    where e.status = 'published' and e.ends_at > statement_timestamp()
      and e.starts_at between p_starts_at - interval '2 hours' and p_starts_at + interval '2 hours'
      and extensions.st_dwithin(
        extensions.st_setsrid(extensions.st_makepoint(e.lng, e.lat), 4326)::extensions.geography, origin, 150
      )
    union all
    select e.id, e.title, e.starts_at,
      extensions.st_setsrid(extensions.st_makepoint(e.lng, e.lat), 4326)::extensions.geography as point
    from public.events e
    where e.author_id = auth.uid() and e.status in ('draft', 'pending_moderation')
      and e.starts_at between p_starts_at - interval '2 hours' and p_starts_at + interval '2 hours'
      and extensions.st_dwithin(
        extensions.st_setsrid(extensions.st_makepoint(e.lng, e.lat), 4326)::extensions.geography, origin, 150
      )
  ) c
  where c.id is distinct from p_exclude_id
  order by extensions.similarity(lower(c.title), lower(p_title)) desc, 4, c.starts_at, c.id
  limit 5;
end;
$$;

revoke execute on function public.get_events_in_bbox(float8[], float8, float8, float8, uuid[],
  timestamptz, timestamptz, text, numeric, numeric, text, text, integer, integer, uuid, uuid),
  public.get_nearby_events(float8, float8, float8, float8) from public, anon, authenticated;
grant execute on function public.get_events_in_bbox(float8[], float8, float8, float8, uuid[],
  timestamptz, timestamptz, text, numeric, numeric, text, text, integer, integer, uuid, uuid),
  public.get_nearby_events(float8, float8, float8, float8) to anon, authenticated, service_role;

revoke execute on function public.find_event_duplicates(float8, float8, timestamptz, text, uuid)
  from public, anon, authenticated;
grant execute on function public.find_event_duplicates(float8, float8, timestamptz, text, uuid) to authenticated;
