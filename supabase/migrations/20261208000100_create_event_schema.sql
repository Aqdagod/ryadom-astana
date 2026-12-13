create schema if not exists extensions;
create extension if not exists postgis with schema extensions;

create type public.user_role as enum ('user', 'moderator', 'admin');
create type public.user_language as enum ('ru', 'kz');
create type public.event_status as enum (
  'draft', 'pending_moderation', 'published', 'rejected', 'cancelled', 'archived'
);
create type public.moderation_decision as enum ('approved', 'rejected', 'edited');
create type public.subscription_type as enum ('category', 'author');
create type public.report_reason as enum ('spam', 'wrong_info', 'offensive', 'fraud', 'copyright');
create type public.report_status as enum ('open', 'resolved', 'dismissed');
create type public.notification_type as enum (
  'event_approved', 'event_rejected', 'event_changed', 'event_cancelled',
  'new_from_subscription', 'reminder', 'weekly_digest'
);
create type public.notification_status as enum ('pending', 'sent', 'failed', 'skipped');

create table public.users (
  id uuid primary key default gen_random_uuid(),
  telegram_id text unique,
  name text not null check (btrim(name) <> ''),
  role public.user_role not null default 'user',
  language public.user_language not null default 'ru',
  is_blocked boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint users_telegram_identity check (
    (deleted_at is null and telegram_id is not null and telegram_id ~ '^[1-9][0-9]*$')
    or (deleted_at is not null and telegram_id is null and deleted_at >= created_at)
  )
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name_ru text not null check (btrim(name_ru) <> ''),
  name_kz text not null check (btrim(name_kz) <> '')
);

create table public.events (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.users(id),
  category_id uuid not null references public.categories(id),
  title text not null,
  description text not null default '',
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  lat double precision not null,
  lng double precision not null,
  address text not null check (btrim(address) <> ''),
  price numeric not null default 0,
  poster_url text check (poster_url ~ '^https?://[^[:space:]]+$'),
  status public.event_status not null default 'draft',
  rejection_reason text,
  created_at timestamptz not null default now(),
  constraint events_title_length check (char_length(btrim(title)) between 3 and 100),
  constraint events_time_order check (
    isfinite(starts_at) and isfinite(ends_at) and ends_at > starts_at
  ),
  constraint events_astana_coordinates check (
    lat between 51.01 and 51.28 and lng between 71.25 and 71.62
  ),
  constraint events_finite_price check (price >= 0 and price < 'Infinity'::numeric),
  constraint events_rejection_reason check (
    (status = 'rejected' and rejection_reason is not null and char_length(btrim(rejection_reason)) >= 10)
    or (status <> 'rejected' and rejection_reason is null)
  )
);

create table public.moderations (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  moderator_id uuid not null references public.users(id),
  decision public.moderation_decision not null,
  reason text,
  created_at timestamptz not null default now(),
  constraint moderations_rejection_reason check (
    decision <> 'rejected' or (reason is not null and char_length(btrim(reason)) >= 10)
  )
);

create table public.attendances (
  user_id uuid not null references public.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);

create table public.favorites (
  user_id uuid not null references public.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  type public.subscription_type not null,
  category_id uuid references public.categories(id) on delete cascade,
  author_id uuid references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint subscriptions_one_target check (
    (type = 'category' and category_id is not null and author_id is null)
    or (type = 'author' and author_id is not null and category_id is null)
  ),
  unique (user_id, category_id),
  unique (user_id, author_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id),
  reporter_id uuid not null references public.users(id),
  reason public.report_reason not null,
  status public.report_status not null default 'open',
  resolved_by uuid references public.users(id),
  created_at timestamptz not null default now(),
  unique (reporter_id, event_id),
  constraint reports_resolver check ((status = 'open') = (resolved_by is null))
);

create table public.sources (
  id uuid primary key default gen_random_uuid(),
  handle text not null unique check (handle ~ '^[a-z0-9_]+$'),
  name text not null check (btrim(name) <> ''),
  is_active boolean not null default true,
  last_fetched_at timestamptz
);

create table public.event_sources (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events(id) on delete cascade,
  source_id uuid not null references public.sources(id),
  original_url text not null unique check (original_url ~ '^https://t[.]me/[^[:space:]]+$'),
  fetched_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  event_id uuid references public.events(id),
  type public.notification_type not null,
  status public.notification_status not null default 'pending',
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_event check ((type = 'weekly_digest') = (event_id is null)),
  constraint notifications_delivery_time check (
    (status = 'sent') = (sent_at is not null) and (sent_at is null or sent_at >= created_at)
  )
);

create index events_bbox_idx on public.events using gist (
  extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)
) where status = 'published';

create index events_distance_idx on public.events using gist (
  (extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography)
) where status = 'published';

create index events_status_starts_at_idx on public.events (status, starts_at);
create index events_published_ends_at_idx on public.events (ends_at) where status = 'published';
create index events_author_starts_at_idx on public.events (author_id, starts_at);
create index events_category_id_idx on public.events (category_id);
create index moderations_event_created_at_idx on public.moderations (event_id, created_at desc);
create index attendances_event_id_idx on public.attendances (event_id);
create index favorites_event_id_idx on public.favorites (event_id);
create index subscriptions_category_id_idx on public.subscriptions (category_id) where category_id is not null;
create index subscriptions_author_id_idx on public.subscriptions (author_id) where author_id is not null;
create index reports_queue_idx on public.reports (status, created_at);
create index reports_event_id_idx on public.reports (event_id);
create index event_sources_event_id_idx on public.event_sources (event_id);
create index event_sources_source_id_idx on public.event_sources (source_id);
create index notifications_queue_idx on public.notifications (status, created_at);
create index notifications_user_sent_at_idx on public.notifications (user_id, sent_at) where status = 'sent';

insert into public.categories (slug, name_ru, name_kz) values
  ('education', 'Учёба и лекции', 'Оқу және дәрістер'),
  ('tech', 'Технологии и хакатоны', 'Технологиялар және хакатондар'),
  ('culture', 'Культура и выставки', 'Мәдениет және көрмелер'),
  ('music', 'Музыка и концерты', 'Музыка және концерттер'),
  ('cinema', 'Кино', 'Кино'),
  ('sport', 'Спорт и активности', 'Спорт және белсенді демалыс'),
  ('clubs', 'Клубы по интересам', 'Қызығушылық клубтары'),
  ('markets', 'Маркеты и ярмарки', 'Маркеттер мен жәрмеңкелер'),
  ('volunteering', 'Благотворительность и волонтёрство', 'Қайырымдылық және еріктілік'),
  ('food', 'Еда и дегустации', 'Тағам және дәм тату'),
  ('family', 'Для детей и семей', 'Балалар мен отбасыларға арналған'),
  ('business', 'Открытия и акции бизнеса', 'Бизнес ашылулары мен акциялары'),
  ('meetups', 'Спонтанные встречи', 'Тосын кездесулер');

alter table public.users enable row level security;
alter table public.categories enable row level security;
alter table public.events enable row level security;
alter table public.moderations enable row level security;
alter table public.attendances enable row level security;
alter table public.favorites enable row level security;
alter table public.subscriptions enable row level security;
alter table public.reports enable row level security;
alter table public.sources enable row level security;
alter table public.event_sources enable row level security;
alter table public.notifications enable row level security;

revoke all on public.users, public.categories, public.events, public.moderations,
  public.attendances, public.favorites, public.subscriptions, public.reports,
  public.sources, public.event_sources, public.notifications from public, anon, authenticated;
grant select, insert, update, delete on public.users, public.categories, public.events,
  public.moderations, public.attendances, public.favorites, public.subscriptions,
  public.reports, public.sources, public.event_sources, public.notifications to service_role;
grant select on public.categories, public.events to anon, authenticated;

create policy read_categories on public.categories
  for select to anon, authenticated using (true);

create policy read_active_published_events on public.events
  for select to anon, authenticated
  using (status = 'published' and ends_at > statement_timestamp());
