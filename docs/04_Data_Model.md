# «Рядом». Модель данных

Источник — `Рядом_модель_данных_неделя_8.pdf`. Номера страниц соответствуют порядку в PDF.

## Страница 1

### Текст и подписи страницы

```text
НЕДЕЛЯ 8 · МОДЕЛЬ ДАННЫХ

Рядом
Интерактивная карта мероприятий Астаны
Сущности, атрибуты, ключи, связи и ER-диаграмма
```

## Страница 2

### Текст и подписи страницы

```text
11 сущностей в 4 группах

  Ядро                             Действия                   Автосбор                     Контроль и связь
                                   пользователя
  User                                                        Source                       Moderation
                                   Attendance
  Event                                                       EventSource                  Notification
                                   Favorite
  Category
                                   Subscription

                                   Report

Роли хранятся в поле User.role: user, moderator, admin. Гость не хранится. Автор события — это User (Event.author_id).

Рядом · Модель данных · Неделя 8                                                                                    2
```

## Страница 3

Один User создаёт много Event через Event.author_id. Каждому Event соответствует одна Category. Attendance и Favorite соединяют User и Event через составной первичный ключ. У Report собственный id и уникальная пара reporter_id/event_id. Moderation связывает мероприятие с модератором, Notification — с получателем. Subscription имеет подписчика и одну цель, категорию либо автора. EventSource связывает событие и канал Source, поэтому несколько объявлений могут вести к одной карточке. Обозначения 1, N и 0..1 показывают кратность. Физические типы и ограничения фиксируются миграциями в `supabase/migrations`. Идентификаторы основных сущностей имеют тип `uuid`, время хранится как `timestamptz`, цена как `numeric`. Публичная проекция `public_authors` отдаёт только ID автора и имя. Для Telegram ID используется строковое представление целого идентификатора. При входе запись `User.id` получает UUID из Supabase Auth. При обезличивании аккаунта доменная запись остаётся для сохранения истории.

### Текст и подписи страницы

```text
ER-диаграмма
                                      автор события (Event.author_id)                             Обозначения
                                               Attendance
                                                                                                             один (1)
                                     PK, FK    user_id
                                     PK, FK    event_id                                                      много (N)
                                                                                                             0 или 1 (необязат.)
                                                Favorite
                                     PK, FK    user_id                                            PK первичный, FK внешний, UK
                                     PK, FK    event_id                                           уникальный ключ

                                                 Report
                                     PK        id                             Event                             EventSource
          User
                                     FK, UK    reporter_id              PK   id                         PK        id
 PK        id
                                     FK, UK    event_id                 FK   author_id                  FK        event_id
 UK        telegram_id
                                                                        FK   category_id                FK        source_id
                                               Moderation
                                     PK        id
                                     FK        event_id
      user_id            author_id   FK        moderator_id
                                                                                    category_id
                                              Notification
                                     PK        id                                                                  Source
                                     FK        user_id                                                  PK        id
      Subscription                   FK        event_id                                                 UK        handle
 PK        id                                                                Category
 FK        user_id                                                      PK   id
 FK        category_id                                                  UK   slug
 FK        author_id

Рядом · Модель данных · Неделя 8                                                                                                   3
```

## Страница 4

| Сущность | Ключи | Атрибуты | FR |
| --- | --- | --- | --- |
| User | PK id UK telegram id _ | name, role, language, is blocked, created at, deleted at _ _ _ | FR-06–08 |
| Event | PK id, FK author_id, FK category_id | title, description, starts_at, ends_at, lat, lng, address, price, poster_url, status, rejection_reason, created_at, updated_at. Необязательное `external_url` хранит HTTPS-ссылку на билеты или источник ручного события. | FR-01–04, FR-07–10 |
| Category | PK id, UK slug | name_ru, name_kz, icon (необязательная), sort_order, is_active. Неактивная категория сохраняется у связанных событий и не назначается новым карточкам. | FR-02, F-42 |
| Moderation | PK id, FK event_id, moderator_id, report_id (необязательная) | decision, reason, created_at. `report_id` связывает решение о снятии публикации с жалобой. | FR-10, FR-12 |

Для F-23 служебная таблица `private.poster_withdrawals` хранит путь афиши, ID события, срок захвата задачи и время снятия публичного доступа. Очередь закрыта для клиентов. Файлы, снятые по подтверждённым жалобам на авторские права, находятся в закрытом бакете `withdrawn-posters`.

### Текст и подписи страницы

```text
Атрибуты и ключи: ядро
 Сущность          Ключи                       Атрибуты                                                            FR

 User              PK id                       name, role, language, is_blocked, created_at, deleted_at            FR-06–08
                   UK telegram_id

 Event             PK id                       title, description, starts_at, ends_at, lat, lng, address, price,   FR-01–04, 09–
                   FK author_id, category_id   poster_url, status, rejection_reason, created_at                                      11

 Category          PK id                       name_ru, name_kz                                                    FR-02
                   UK slug

 Moderation        PK id                       decision, reason, created_at                                        FR-12
                   FK event_id, moderator_id

Рядом · Модель данных · Неделя 8                                                                                                   4
```

## Страница 5

| Сущность | Ключи | Атрибуты | FR |
| --- | --- | --- | --- |
| Attendance | PK (user id, event id) _ _ | created at _ | FR-13 |
| Favorite | PK (user id, event id) _ _ | created at _ | FR-14 |
| Subscription | PK id; FK user id _ | type, category id или author id _ _ | FR-15 |
| Report | PK id; UK (reporter_id, event_id) | reason, status, resolved_by, resolved_at, created_at. Необязательное `comment` содержит до 1000 символов и доступно автору жалобы и модератору. | FR-12 |
| Source | PK id; UK handle | name, is active, last fetched at _ _ _ | FR-17 |
| EventSource | PK id; FK event id, source id _ _ | original url, fetched at _ _ | FR-04, 17 |
| Notification | PK id, FK user_id, FK event_id | type, status, sent_at, created_at. Для еженедельного дайджеста `event_id` равен NULL. Поле `read_at` хранит время чтения уведомления в кабинете и не влияет на статус доставки в Telegram. | FR-09, FR-10, F-31, F-34 |
| AuditLog (`audit_logs`) | PK id, FK actor_id, target_id | action, details, created_at. Запись создаётся вместе с изменением. Администратор видит весь журнал кабинетов, модератор видит собственные записи. | F-44 |

`Notification.event_title` и `rejection_reason` фиксируют содержимое на момент постановки в очередь. Поля `delivery_attempts`, `delivery_after`, `delivery_token`, `delivery_claimed_at` и `delivery_error` обслуживают повторы и параллельную обработку.

`User.weekly_digest_enabled` фиксирует подписку на личный дайджест, установленную через бота. `Notification.digest_week` связывает доставку с выпуском. `private.weekly_digests` хранит один снимок подборки на неделю и технический статус доставки выпуска в Telegram-канал.

`web_login_sessions` хранит одноразовый токен браузерного входа, хеш отдельного ключа браузера и состояния `pending`, `confirmed`, `consumed`. После подтверждения запись связывается с `User`. Сессия хранится в зашифрованном виде до погашения, срок действия ссылки составляет пять минут. Доступ к таблице и атомарному погашению закрыт для клиентских ролей.

### Текст и подписи страницы

```text
Атрибуты и ключи: остальные
 Сущность           Ключи                               Атрибуты                                  FR

 Attendance         PK (user_id, event_id)              created_at                                FR-13

 Favorite           PK (user_id, event_id)              created_at                                FR-14

 Subscription       PK id; FK user_id                   type, category_id или author_id           FR-15

 Report             PK id; UK (reporter_id, event_id)   reason, status, resolved_by, created_at   FR-16

 Source             PK id; UK handle                    name, is_active, last_fetched_at          FR-17

 EventSource        PK id; FK event_id, source_id       original_url, fetched_at                  FR-04, 17

 Notification       PK id; FK user_id, event_id         type, status, sent_at, created_at          FR-09, FR-10, F-31, F-34

Рядом · Модель данных · Неделя 8                                                                                  5
```

## Страница 6

| Связь | Тип | Смысл | FR |
| --- | --- | --- | --- |
| User — Event | 1 : N | автор создаёт события | FR-09, 11 |
| Category — Event | 1 : N | у события одна категория | FR-02 |
| User — Event (Attendance) | M : N | отметка «Иду» | FR-13 |
| User — Event (Favorite) | M : N | избранное | FR-14 |
| User — Event (Report) | M : N | жалоба, одна на пару | FR-16 |
| Event — Moderation | 1 : N | история решений модератора | FR-12 |
| Event — Source (EventSource) | M : N | дубли из каналов в одной карточке | FR-17 |
| User — Subscription | 1 : N | подписки на категории и авторов | FR-15 |
| User — Notification | 1 : N | уведомления, до 3 в сутки | FR-15 |

### Текст и подписи страницы

```text
Связи между сущностями
 Связь                             Тип   Смысл                               FR

 User — Event                      1:N   автор создаёт события               FR-09, 11

 Category — Event                  1:N   у события одна категория            FR-02

 User — Event (Attendance)         M:N   отметка «Иду»                       FR-13

 User — Event (Favorite)           M:N   избранное                           FR-14

 User — Event (Report)             M:N   жалоба, одна на пару                FR-16

 Event — Moderation                1:N   история решений модератора          FR-12

 Event — Source (EventSource)      M:N   дубли из каналов в одной карточке   FR-17

 User — Subscription               1:N   подписки на категории и авторов     FR-15

 User — Notification               1:N   уведомления, до 3 в сутки           FR-15

Рядом · Модель данных · Неделя 8                                                         6
```

## Страница 7

Для проверки координат MVP использует границы, уже заданные формой выбора точки (`src/utils/time.ts`): широта 51.01–51.28, долгота 71.25–71.62, WGS 84. Геометрия вычисляется из `lng` и `lat`. Два функциональных индекса GiST поддерживают выборку по `bbox` и расстоянию. Индекс по статусу и времени начала поддерживает афишу, частичный индекс по окончанию ускоряет архивацию.

### Текст и подписи страницы

```text
Статусы и правила целостности

  Event.status: draft, pending_moderation, published, rejected, cancelled, archived.
  Матрица переходов приведена в 07_Behavior.md.
  title: 3–100 символов; ends_at позже starts_at; price не меньше 0.
  При отклонении у события и решения модератора обязательна причина от 10 символов.
  Одна отметка «Иду», одна отметка избранного и одна жалоба на пару (user, event).
  Подписка имеет ровно одну цель (автор или категория); повтор той же цели исключён.
  Источники и связи с постами входят в схему, автосбор включается на этапе P1.
```
