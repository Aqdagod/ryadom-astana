# Рядом — интерактивная карта мероприятий Астаны

Веб-приложение (PWA) и Telegram-экосистема для поиска и публикации локальных городских, студенческих и культурных событий в Астане.

## Технологический стек
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Leaflet (OpenStreetMap), PWA
- **Backend & DB:** Supabase (PostgreSQL, PostGIS, Row Level Security, Edge Functions, Storage)
- **Hosting:** Vercel Edge Network

## Локальный запуск
1. Установите зависимости: `npm install`
2. Запустите `supabase start`. В локальном Vault задайте `ryadom_data_api_secret` с тем же значением, что `RYADOM_DATA_API_SECRET` в файле секретов функций.
3. Запустите `supabase functions serve --env-file /secure/path/ryadom-edge.local.env`. Для доверенного входного заголовка локального Kong задайте `RYADOM_TRUST_LOCAL_PROXY=true` в этом файле.
4. Скопируйте `.env.example` в `.env`, укажите локальные `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` и `VITE_TELEGRAM_BOT_USERNAME`, затем запустите `npm run dev`.

## Данные для демонстрации

После миграций выполните `supabase/seed_astana_demo.sql` в SQL Editor отдельной демобазы или через `psql -v ON_ERROR_STOP=1 -f supabase/seed_astana_demo.sql` с подключением к локальному Supabase. Скрипт создаёт 14 вымышленных событий на ближайшие дни по времени Астаны. Если время на сегодня уже прошло, события видны на вкладке «Завтра». Повторный запуск сохраняет активную подборку без дублей. События отмечены как демонстрационные в описании.

## Резервное копирование Supabase

[Workflow резервного копирования](.github/workflows/db-backup.yml) запускается ежедневно в 07:17 по Астане из ветки по умолчанию. Его также можно запустить вручную через **Actions → Supabase database backup → Run workflow**. GitHub хранит зашифрованный `supabase.dump.age` 14 дней.

В публичном репозитории GitHub автоматически отключает расписание после 60 дней без активности репозитория. [Условия запуска по расписанию](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

1. В Supabase откройте **Connect → Session pooler**. Подставьте пароль базы в URI и используйте `sslmode=require`. Сохраните URI в **Settings → Secrets and variables → Actions → Secrets** под именем `SUPABASE_DB_URL`. [Подключение к Supabase](https://supabase.com/docs/guides/deployment/ci/backups).
2. Создайте ключ командой `age-keygen -o /secure/path/supabase-recovery.agekey`. Сохраните публичный ключ `age1…` в **Settings → Secrets and variables → Actions → Variables** под именем `SUPABASE_BACKUP_RECIPIENT`. Ключ восстановления храните отдельно от GitHub и резервных копий.
3. Скачайте артефакт успешного запуска, распакуйте его и проверьте архив. Для пробного восстановления используйте отдельную совместимую среду Supabase. Дамп содержит схему и данные PostgreSQL. Для файлов Supabase Storage, параметров Edge Functions и других настроек платформы нужен отдельный экспорт.

```bash
age --decrypt --identity /secure/path/supabase-recovery.agekey --output supabase.dump supabase.dump.age
pg_restore --list supabase.dump
```

## Развёртывание в production

### 1. Свяжите репозиторий с облачным Supabase

Замените `PROJECT_REF` идентификатором целевого проекта и выполните команды из каталога репозитория.

```bash
supabase login
supabase link --project-ref PROJECT_REF
supabase migration list --remote
supabase db push --remote --dry-run
```

### 2. Настройте секреты

Создайте файл окружения Edge Functions вне репозитория.

| Переменная | Значение |
| --- | --- |
| `TELEGRAM_BOT_TOKEN` | Токен бота из BotFather |
| `TELEGRAM_WEBHOOK_SECRET` | Случайный секрет для входящих обновлений Telegram из символов `A–Z`, `a–z`, `0–9`, `_` и `-` |
| `TELEGRAM_DISPATCH_SECRET` | Отдельный случайный секрет для фоновой доставки |
| `RYADOM_DATA_API_SECRET` | Случайный секрет длиной не менее 32 символов для доступа прокси к PostgREST |
| `APP_URL` | Публичный HTTPS-адрес PWA |

Supabase передаёт `SUPABASE_URL`, `SUPABASE_ANON_KEY` и `SUPABASE_SERVICE_ROLE_KEY` функциям автоматически.

Создайте три обязательные записи в Supabase Vault. Для публикации дайджеста добавьте четвёртую запись с каналом. [Документация Supabase Vault](https://supabase.com/docs/guides/database/vault).

| Имя в Vault | Значение |
| --- | --- |
| `ryadom_data_api_secret` | Точное значение `RYADOM_DATA_API_SECRET` |
| `ryadom_telegram_function_url` | `https://PROJECT_REF.supabase.co/functions/v1/notify-telegram` |
| `ryadom_telegram_dispatch_secret` | Точное значение `TELEGRAM_DISPATCH_SECRET` |
| `ryadom_telegram_digest_channel` | `@username` или числовой ID канала дайджеста. Боту нужна роль администратора с правом публикации. |

```bash
supabase secrets set --env-file /secure/path/ryadom-edge.env
```

### 3. Примените миграции, разверните функции и опубликуйте PWA

`supabase db push --remote` применяет отсутствующие версии в порядке имён файлов.

1. `20261208000100_create_event_schema.sql`
2. `20261208000200_enforce_event_lifecycle.sql`
3. `20261208000300_schedule_event_archiving.sql`
4. `20261208000400_role_policies_and_posters.sql`
5. `20261208000500_search_public_events.sql`
6. `20261208000600_complete_event_card_actions.sql`
7. `20261208000700_deliver_telegram_notifications.sql`
8. `20261208000800_complete_staff_cabinets.sql`
9. `20261208000900_limit_data_api_requests.sql`
10. `20261208001000_schedule_weekly_digest.sql`
11. `20261213001100_web_login_sessions.sql`
12. `20261213001200_withdraw_copyright_posters.sql`
13. `20261213001300_schedule_poster_withdrawals.sql`

```bash
supabase db push --remote
supabase migration list --remote
supabase functions deploy auth-telegram
supabase functions deploy notify-telegram
supabase functions deploy data-api
```

В Vercel задайте `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` с публичным ключом и `VITE_TELEGRAM_BOT_USERNAME` с именем бота без `@`. Команда сборки — `npm run build`, каталог публикации — `dist`. Если обновляете действующий проект, подготовьте сборку заранее и опубликуйте её сразу после миграции 009. Начиная с этой версии клиент обращается к PostgREST через `data-api`.

Хостинг Edge Functions должен передавать настоящий адрес посетителя в `CF-Connecting-IP` с доверенного входного прокси. При отсутствии заголовка гостевые запросы используют общий резервный лимит. `RYADOM_TRUST_LOCAL_PROXY=true` предназначено для локального Kong. На локальном стенде можно указать `TELEGRAM_API_ORIGIN` с адресом мок-сервера Bot API.

### 4. Подключите Telegram-бота

В BotFather настройте домен PWA для виджета входа. Зарегистрируйте `https://PROJECT_REF.supabase.co/functions/v1/notify-telegram` через [`setWebhook`](https://core.telegram.org/bots/api#setwebhook). Передайте `TELEGRAM_WEBHOOK_SECRET` как `secret_token` и `message` в `allowed_updates`. Проверьте результат через `getWebhookInfo`. Задача `ryadom_deliver_telegram_notifications` проверяет очередь раз в минуту.

Перед запуском команд загрузите `TELEGRAM_BOT_TOKEN` и `TELEGRAM_WEBHOOK_SECRET` в окружение PowerShell.

```powershell
$api = 'https://api.telegram.org/bot' + $env:TELEGRAM_BOT_TOKEN
$body = @{
  url = 'https://PROJECT_REF.supabase.co/functions/v1/notify-telegram'
  secret_token = $env:TELEGRAM_WEBHOOK_SECRET
  allowed_updates = @('message')
} | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri "$api/setWebhook" -ContentType 'application/json' -Body $body
Invoke-RestMethod -Uri "$api/getWebhookInfo"
```

### 5. Проверьте опубликованную версию

- Откройте карту и карточку по прямой ссылке. Проверьте манифест, Service Worker и офлайн-перезапуск после загрузки афиши.
- Войдите через Telegram, откройте `/start` в личном чате и проверьте уведомление после модерации тестового события.
- Подпишитесь на дайджест командой `/subscribe`. В четверг в 18:00 по Астане бот собирает бесплатные опубликованные события на субботу и воскресенье. Он отправляет подборку подписчикам и публикует её в настроенном канале. Команда `/unsubscribe` отключает личную рассылку.
- Проверьте, что превышение 60 запросов в минуту гостем или 120 подтверждённой сессией возвращает 429 с `Retry-After`. Чтения и записи Data API используют одну квоту.

Для личного чата `/start` показывает состояние привязки и кнопку PWA. Вход в PWA и открытие чата должны выполняться одним Telegram-аккаунтом. При ответе Telegram 403 проверьте `notifications.status` и `delivery_error` или журнал Edge Function. Если Telegram принял сообщение, а сохранение результата прервалось, повтор по истечении аренды может продублировать доставку.
