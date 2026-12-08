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

Роли хранятся в поле User.role: user, moderator, admin. Гость не хранится. автор события — это User (Event.author_id).

Рядом · Модель данных · Неделя 8                                                                                    2
```

## Страница 3

Один User создаёт много Event через Event.author_id. Каждому Event соответствует одна Category. Attendance и Favorite соединяют User и Event через составной первичный ключ. У Report собственный id и уникальная пара reporter_id/event_id. Moderation связывает мероприятие с модератором, Notification — с получателем. Subscription имеет подписчика и одну цель, категорию либо автора. EventSource связывает событие и канал Source, поэтому несколько объявлений могут вести к одной карточке. Обозначения 1, N и 0..1 показывают кратность. Физические SQL-типы всех полей в документе не приведены.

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
| Event | PK id FK author id, category id _ _ | title, description, starts at, ends at, lat, lng, address, price, _ _ poster url, status, created at _ _ | FR-01–04, 09– 11 |
| Category | PK id UK slug | name ru, name kz _ _ | FR-02 |
| Moderation | PK id FK event id, moderator id _ _ | decision, reason, created at _ | FR-12 |

### Текст и подписи страницы

```text
Атрибуты и ключи: ядро
 Сущность          Ключи                       Атрибуты                                                            FR

 User              PK id                       name, role, language, is_blocked, created_at, deleted_at            FR-06–08
                   UK telegram_id

 Event             PK id                       title, description, starts_at, ends_at, lat, lng, address, price,   FR-01–04, 09–
                   FK author_id, category_id   poster_url, status, created_at                                      11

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
| Report | PK id; UK (reporter id, event id) _ _ | reason, status, resolved by, created at _ _ | FR-16 |
| Source | PK id; UK handle | name, is active, last fetched at _ _ _ | FR-17 |
| EventSource | PK id; FK event id, source id _ _ | original url, fetched at _ _ | FR-04, 17 |
| Notification | PK id; FK user id, event id _ _ | type, status, sent at _ | FR-11, 15, 18 |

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

 Notification       PK id; FK user_id, event_id         type, status, sent_at                     FR-11, 15, 18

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

### Текст и подписи страницы

```text
Статусы и правила целостности

  Event.status: переходы                         Ограничения в БД
   • Черновик → На модерации                     • title: 3–100 символов
   • На модерации → Опубликовано или Отклонено   • ends_at позже starts_at
   • Опубликовано → Отменено, Завершено,         • price не меньше 0
     Отклонено (по жалобе)                       • координаты в пределах Астаны
   • Отклонено → Черновик                        • reason отклонения от 10 символов
   • Остальные переходы запрещены                • одна жалоба на пару (user, event)

Рядом · Модель данных · Неделя 8                                                       7
```
