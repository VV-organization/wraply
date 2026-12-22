# Выкладка Wraply

Используется шаблон нескольких сервисов из `deploy-templates`. Проект Compose называется `wraplys`. Репозиторий публичный. При пуше в `main` workflow `.github/workflows/deploy.yaml` запускается на одноразовом runner GitHub. Он передаёт серверу только SHA коммита по SSH. Сервер самостоятельно получает код из `main` и сверяет SHA перед сборкой.

## Подготовка

1. Установите Docker с Compose v2 и Buildx, Git, sudo, flock, jq и curl. Проверьте свободные порты 3000 и 3001. Создайте `/opt/wraplys/volumes` для PostgreSQL и Redis. Данные не зависят от рабочего каталога runner.
2. Создайте системную учётную запись `actions-runner`. Храните окружение в `/home/actions-runner/.envs/wraplys/.env` с правами 600 и доступом к каталогу только владельцу. Начните с корневого `.env.example`. Сгенерируйте отдельное случайное значение `openssl rand -hex 32` для каждой из переменных `POSTGRES_PASSWORD`, `COOKIE_HMAC_SECRET`, `DATA_ENCRYPTION_SECRET`, `EMAIL_OTP_PEPPER`. Сохраните резервную копию ключей отдельно от БД. Замена ключа шифрования без переноса данных нарушит чтение сохранённых ссылок обмена.
3. Для витрины заполните `SIH_API_KEY` и включите `COMPOSE_PROFILES=supplier`. Для проверки логина и пополнения Steam используется отдельный `SIH_STEAM_REFILL_API_KEY`. Для кода подтверждения укажите учётные данные SMTP. В контейнерах entrypoint создаёт временные файлы для интеграций в tmpfs. Не задавайте одновременно исходный ключ и его вариант `_FILE`. Секреты не нужны при сборке frontend.
4. Создайте GitHub environment `wraplys-stage` с разрешённой веткой `main` и отдельную пару ключей Ed25519. В environment сохраните приватный ключ как секрет `WRAPLYS_DEPLOY_KEY`. В переменную `WRAPLYS_HOST_KEY` поместите строку known_hosts для `wraplys.com` с проверенным публичным ключом хоста. На сервере установите [скрипт выпуска](../ops/wraplys-deploy) от root как `/usr/local/sbin/wraplys-deploy` с режимом 755. Для него нужны каталог `/opt/wraplys` и доступ к Docker. Обновляйте скрипт вручную после проверки изменений.
5. Настройте TLS и обратный прокси отдельно от Compose. Домен `wraplys.com` должен направлять все запросы на `127.0.0.1:3000` с исходным Host и протоколом. Next.js передаёт `/api/*` и манифест интеграции на внутренний адрес `http://api:5208`. На хосте API слушает только `127.0.0.1:3001`. Для OpenID используйте `PUBLIC_BASE_URL=https://wraplys.com/api` и `PUBLIC_FRONTEND_ORIGIN=https://wraplys.com`.

### Учётная запись для запуска выпуска

Используйте системную запись `wraplys-trigger` с оболочкой `/bin/sh` и закрытым входом по паролю. Домашний каталог, каталог `.ssh` и файл `authorized_keys` принадлежат root. Пользователь не входит в группу Docker. В `authorized_keys` добавьте публичный ключ выпуска со следующим префиксом.

```text
restrict,command="/usr/bin/sudo -n /usr/local/sbin/wraplys-deploy \"$SSH_ORIGINAL_COMMAND\""
```

Разрешите в sudoers только запуск скрипта выпуска. Проверьте конфигурацию через `visudo -c`.

```text
wraplys-trigger ALL=(root) NOPASSWD: /usr/local/sbin/wraplys-deploy
```

Права на запись в `main` дают возможность менять код приложения и сборки на сервере. Ограничивайте эти права доверенными авторами.

## Выпуск

Скрипт на сервере использует `/opt/wraplys/checkout`, проверяет SHA текущего `main`, копирует окружение с правами 600, выполняет `docker compose build` и `docker compose up -d --wait`. При выходе скрипт удаляет временный файл окружения. После миграций и проверки готовности API через Next.js скрипт записывает SHA в `/opt/wraplys/revision`. Лог сборки остаётся на хосте в `/var/log/wraplys-release.log`. GitHub Actions отдельно проверяет сайт и API по HTTPS. Фоновые процессы обновляют каталог, выполняют заказы, сверяют платежи и доставляют уведомления. Если при первой загрузке ещё нет предложений, процесс загрузки метаданных повторит попытку в течение минуты.

Выполняйте ручную проверку из каталога с файлом Compose, когда workflow завершён. Блок создаёт временную ссылку на окружение и убирает её при выходе. Если файл уже существует, команда остановится до установки обработчика очистки.

```sh
(
  set -eu
  ln -s /home/actions-runner/.envs/wraplys/.env .env
  trap 'unlink .env' EXIT
  docker compose config --quiet
  docker compose ps --all
)
curl -fsS http://127.0.0.1:3001/health/ready
curl -fsS http://127.0.0.1:3000/api/health/capabilities
curl -fsS http://127.0.0.1:3000/api/storefront/config
curl -fsS 'http://127.0.0.1:3000/api/catalog?category=skins&game=cs2&limit=1' | jq .pagination
```

Контейнер миграций должен завершиться с кодом 0. Повторите HTTP-проверки через HTTPS, проверьте страницу товара и переход на Steam. Успешный readiness подтверждает соединение с базой и Redis. Возможность покупки и пополнения отражена в `storefront/config`.

## Продажи

- Установите [согласованный курс закупки и наценку](../backend/PRICING.md). До этого момента в production отсутствуют продажные цены.
- Подключите магазин Arco Pay. Задайте `ARCO_PAY_SHOP_ID`, `ARCO_PAY_API_KEY`, `ARCO_PAY_BEARER_TOKEN` и `ARCO_PAY_PUBLIC_KEY` для проверки уведомлений, укажите согласованные методы платежа. Для PEM в одну строку используйте литералы `\n`. Убедитесь, что магазин отправляет уведомления по адресу `https://wraplys.com/api/payments/webhooks/arco-pay`.
- После проверки реквизитов включите `ARCO_PAY_PROVIDER_MODE=real`, `WRAPLY_PAYMENTS_ENABLED=true`. За закупку и пополнение Steam отвечает `WRAPLY_FULFILLMENT_ENABLED`, за оформление корзины — `WRAPLY_CHECKOUT_ENABLED`, за гостевой режим Steam — `GUEST_STEAM_REFILL_ENABLED`. Изменения окружения применяются при пересоздании контейнеров.
- Отдельно проверьте одобренную контрольную операцию от перехода на платёжную страницу до уведомления, зачисления и передачи предмета. Не запускайте повторное списание при неизвестном результате первого запроса.

Перед обновлением схемы сохраните резервную копию базы. Если выпуск не прошёл, сначала проверьте код выхода миграций, логи API и доступность предыдущих контейнеров. Возвращайте предыдущую проверенную версию через revert в main только после проверки совместимости со схемой. Не очищайте тома и очередь при откате.

## Состав выпуска

Серверный деплой создан с нуля. В репозитории после удаления старого GitHub Pages не было рабочего workflow. Удалён оставшийся `frontend/scripts/build-pages.mjs`, изменены `frontend/next.config.ts` и `frontend/package.json`, добавлен `frontend/scripts/standalone.mjs`. Образ сервера и локальные тесты используют один и тот же standalone-выпуск.

| Назначение | Файлы |
| --- | --- |
| Основное окружение | `docker-compose.yaml`, `.env.example`, `.dockerignore` |
| Сборка API и воркеров | `backend/Dockerfile`, `backend/.dockerignore`, `backend/docker-entrypoint.sh` |
| Сборка витрины | `frontend/Dockerfile`, `frontend/.dockerignore` |
| Автоматическая выкладка | `.github/workflows/deploy.yaml`, `ops/wraplys-deploy` |
| Локальная БД и Redis | `compose.dev.yaml`, `backend/.env.example` |

Связки портов на хосте и в контейнере — `127.0.0.1:3000 → frontend:3000` и `127.0.0.1:3001 → api:5208`. Полный перечень переменных приведён в [шаблоне окружения](../.env.example). Публичная витрина доступна по адресу https://wraplys.com.
