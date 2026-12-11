# HitRate

Десктопное приложение для учёта и анализа эффективности рекламных листовок на основе уникальных QR-кодов и PostgreSQL.

## Структура проекта

- `db/schema.sql` - схема БД PostgreSQL (6 таблиц).
- `db/seed.sql` - тестовые данные (2 кампании, 3 листовки, переходы и ИИ-оценки).
- `server/` - бэкенд на Node.js + Express + `pg` (REST API, редирект `/r/:code`, генерация QR, ИИ-анализ).
- `desktop/` - десктопный клиент на Electron (сборка в `.exe` под Windows).
- `docker-compose.yml` - быстрый запуск PostgreSQL 16 в Docker.
- `docs/` - техническое задание и отчёты по практике.

## Быстрый запуск локально

1. **Запустите PostgreSQL** (через Docker Desktop):
   ```powershell
   docker compose up -d
   ```
   Таблицы (`schema.sql`) и тестовые данные (`seed.sql`) применятся автоматически при первом запуске.
   Если PostgreSQL запущен отдельно (или на VPS), укажите `DATABASE_URL` в `server/.env` и выполните:
   ```powershell
   cd server
   npm run db:init
   ```

2. **Запустите сервер**:
   ```powershell
   cd server
   npm start
   ```
   Проверка работы: откройте `http://localhost:3000/api/health`.

3. **Запустите десктопное приложение**:
   ```powershell
   cd desktop
   npm start
   ```

## Сборка `.exe` под Windows

```powershell
cd desktop
npm run build
```
Готовый `.exe` появится в папке `desktop/release/`.
