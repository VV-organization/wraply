# Wraply

Магазин скинов CS2, Rust и TF2 на Next.js и NestJS. PostgreSQL хранит каталог, пользователей, заказы, платёжные операции и движения средств. Redis используется сервером и фоновыми задачами. В браузере запросы идут через тот же домен по пути `/api`. Серверные ключи доступны только сервисам бэкенда.

- [План и правила покупки](docs/implementation.md)
- [Выкладка и проверка сервера](docs/deploy.md)
- [Тариф поставщика](backend/PRICING.md)
- [Контракт HTTP API](backend/openapi.json)

## Разработка

Нужны Node.js 24, npm, Docker и Docker Compose v2. Выполните из корня проекта.

```sh
docker compose -f compose.dev.yaml up -d --wait
npm --prefix backend ci
npm --prefix frontend ci
cp -n backend/.env.example backend/.env
npm --prefix backend run db:migrate
npm --prefix backend run dev
```

Во втором окне выполните `npm --prefix frontend run dev` и откройте http://127.0.0.1:5378. API слушает порт 5208. Параметр `WRAPLY_BACKEND_ORIGIN` позволяет указать другое расположение API для Next.js. Не копируйте боевые ключи в локальную конфигурацию. Без интеграций предложения и внешняя оплата недоступны. Картинки из макета сами по себе не подтверждают цену или наличие.

## Проверки

```sh
npm --prefix frontend run lint
npm --prefix frontend run typecheck
npm --prefix frontend test
npm --prefix frontend run build
npm --prefix backend run verify
export WRAPLY_TEST_DATABASE_URL=postgresql://wraply_test:wraply_test_local@127.0.0.1:55482/wraply_test
npm --prefix backend run test:integration
(cd backend && npx playwright install chromium)
npm --prefix backend run test:browser
```

Интеграционные и браузерные тесты пересоздают схемы только в отдельной локальной БД `wraply_test`. Тесты браузера запускают собранный Next.js, NestJS и Chromium на временных портах. Они используют тестовую сессию Steam, читают код из тестовой очереди, имитируют платёжную страницу и ответ поставщика. Живые провайдеры в этих проверках не участвуют.

Для остановки локальной БД и Redis используйте `docker compose -f compose.dev.yaml stop`.

Для отдельной проверки чтения каталога SIH укажите путь к файлу с ключом рынка в `SIH_API_KEY_FILE` и выполните `SIH_ACCEPT_GAMES=cs2,rust,tf2 npm --prefix backend run acceptance:sih-catalog`. Тест запрашивает список предложений и минимальную цену одного доступного предмета для каждой игры. Он не использует БД или операции покупки.
