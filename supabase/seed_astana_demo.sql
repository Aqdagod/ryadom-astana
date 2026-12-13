begin;

do $seed$
declare
  demo_author constant uuid := '92a16048-e377-4941-b197-0d88c5ec8627';
  demo_telegram_id constant text := '99999999999999999';
  astana_now timestamp := statement_timestamp() at time zone 'Asia/Almaty';
  astana_today date := astana_now::date;
  demo_ids uuid[];
begin
  perform pg_advisory_xact_lock(hashtext('ryadom.astana_demo'));

  insert into public.users (id, telegram_id, name)
  values (demo_author, demo_telegram_id, 'Демо-подборка «Рядом»')
  on conflict (id) do nothing;

  if not exists (select 1 from public.users where id = demo_author and telegram_id = demo_telegram_id) then
    raise exception 'The demo author identifier is already in use';
  end if;

  if exists (
    select 1 from public.events
    where author_id = demo_author and status = 'published' and ends_at > statement_timestamp()
  ) then
    raise notice 'The current Astana demo lineup is already available';
    return;
  end if;

  with lineup (category, title, venue, lat, lng, day_offset, starts, duration, price, description) as (
    values
      ('culture', 'Нур Алем изнутри', 'EXPO, павильон «Нур Алем»', 51.08921, 71.41618, 0, time '11:00', 85, 2500,
        'Маршрут по интерактивным залам об энергии ветра, воды и солнца. Подходит взрослым и школьникам.'),
      ('tech', 'Astana Frontend Meetup', 'EXPO, Astana Hub, проспект Мангилик Ел', 51.09102, 71.41827, 0, time '18:30', 100, 0,
        'Два коротких доклада про интерфейсы и доступность. После выступлений можно обсудить свои проекты.'),
      ('markets', 'Маркет казахстанских мастеров', 'Хан Шатыр, центральный атриум', 51.13222, 71.40386, 0, time '12:00', 180, 0,
        'Местные студии привезут керамику, текстиль, открытки и небольшие подарки.'),
      ('music', 'Камерный вечер: струны и фортепиано', 'Астана Опера, камерный зал', 51.13554, 71.41090, 0, time '19:00', 80, 4500,
        'Молодые исполнители представят программу из камерной классики и музыки казахстанских композиторов.'),
      ('meetups', 'Фотопрогулка у Байтерека', 'Байтерек, вход с бульвара Нуржол', 51.12836, 71.43057, 0, time '17:00', 55, 0,
        'Короткая прогулка по бульвару с заданиями на композицию и городской свет. Подойдёт камера телефона.'),
      ('cinema', 'Вечер короткого метра', 'Mega Silk Way, кинокомплекс', 51.09028, 71.41079, 0, time '20:15', 95, 2800,
        'Программа коротких фильмов молодых авторов с обсуждением после показа.'),
      ('sport', 'Лёгкая пробежка в Триатлон парке', 'Триатлон парк, вход к беговой дорожке', 51.13599, 71.45707, 1, time '09:00', 60, 0,
        'Разминка и круг в разговорном темпе. Можно присоединиться к группе для начинающих.'),
      ('education', 'Открытая лекция об архитектуре Астаны', 'Национальный музей Республики Казахстан', 51.12025, 71.47063, 1, time '15:00', 65, 0,
        'Архитектор разберёт, как рельеф, климат и река повлияли на облик правого и левого берегов.'),
      ('family', 'Семейная мастерская «Город из бумаги»', 'Mega Silk Way, мастерская на первом этаже', 51.09065, 71.40964, 1, time '12:30', 75, 1800,
        'Дети от шести лет вместе со взрослыми собирают бумажные макеты знакомых зданий.'),
      ('food', 'Пробуем кофе от местных обжарщиков', 'Улица Кунаева, квартал у Астана Опера', 51.13387, 71.41402, 1, time '16:30', 70, 3200,
        'Небольшая дегустация с разбором способов заваривания и ароматов.'),
      ('culture', 'Гуляем по набережной Есиля', 'Набережная Есиля, Атырауский мост', 51.15800, 71.41935, 2, time '16:00', 75, 0,
        'Прогулка по правому берегу с остановками у моста и смотровых площадок.'),
      ('tech', 'Прототип за вечер', 'EXPO, Astana Hub, учебная аудитория', 51.09068, 71.41749, 2, time '18:45', 120, 0,
        'Участники группами проектируют небольшие цифровые сервисы и показывают результат в конце встречи.'),
      ('clubs', 'Книжный круг: рассказы о городе', 'Национальная академическая библиотека', 51.12688, 71.43524, 3, time '17:30', 75, 0,
        'Читаем короткие тексты о городе и обсуждаем места, которые каждому запомнились.'),
      ('family', 'Прогулка с заданиями для всей семьи', 'Ботанический сад Астаны, северный вход', 51.10990, 71.41726, 4, time '14:00', 60, 0,
        'Небольшой семейный маршрут с заданиями на наблюдательность и поиск деталей.')
  ), scheduled as (
    select lineup.*, astana_today + day_offset + starts
      + case when astana_today + day_offset + starts < astana_now + interval '30 minutes'
        then interval '1 day' else interval '0 days' end as local_start
    from lineup
  ), inserted as (
    insert into public.events (author_id, category_id, title, description, starts_at, ends_at, lat, lng, address, price, status)
    select demo_author, c.id, s.title, 'Демонстрационное событие. ' || s.description,
      s.local_start at time zone 'Asia/Almaty',
      (s.local_start + s.duration * interval '1 minute') at time zone 'Asia/Almaty',
      s.lat, s.lng, s.venue, s.price, 'pending_moderation'
    from scheduled s
    join public.categories c on c.slug = s.category and c.is_active
    returning id
  )
  select array_agg(id) into demo_ids from inserted;

  if coalesce(cardinality(demo_ids), 0) <> 14 then
    raise exception 'The Astana demo requires all referenced categories to be active';
  end if;

  update public.events set status = 'published'
  where author_id = demo_author and id = any(demo_ids);
end;
$seed$;

commit;
