# Техническая документация

Документ для разработки и отладки `omarchy-russian-orders`. Пользовательская инструкция — в [README-ru.md](README-ru.md) (English: [README.md](README.md)).

## Структура проекта

```text
manifest.json          манифест плагина и схема настроек
BarWidget.qml          логика виджета, попап, процессы и таймер
OrderCard.qml          карточка заказа
NoticeBanner.qml       предупреждение/ошибка в попапе
SettingsPage.qml       страница настроек внутри виджета
MarketOption.qml       строка-чекбокс маркетплейса
orders.js              CLI: poll, login, state; жизненный цикл опроса
lib/config.js          пути состояния и лог
lib/constants.js       общие HTTP-статусы, таймауты, лимиты, сигналы и CLI-флаги
lib/text.js            нормализация текста, массивы/объекты, joinDetail
lib/format.js          форматирование цен, дат и извлечение цены
lib/deadline.js        разбор сроков хранения в ISO-дату
lib/adapter.js         конструкторы результатов и ошибок адаптеров
lib/atomic-file.js     атомарная запись tmp+fsync+rename
lib/lifecycle.js       одноразовый release и обработчики сигналов
lib/lock.js            атомарная блокировка helper (helper.lock)
lib/schedule.js        проверка, истёк ли интервал опроса
lib/browser.js         Chrome, CDP-клиент, блокировки профиля
lib/state.js           чтение/запись state.json, очистка и лимит заказов
lib/poller.js          опрос одного маркетплейса и слияние с предыдущим состоянием
lib/notify.js          построение событий уведомлений, отправка и экранирование текста
markets/index.js       реестр адаптеров и разбор --markets
markets/ozon.js        фасад адаптера Ozon
markets/ozon/          constants.js, parse.js, interpret.js, read.js
markets/wildberries.js фасад адаптера Wildberries
markets/wildberries/   constants.js, parse.js, interpret.js, read.js
markets/avito.js       фасад адаптера Авито
markets/avito/         constants.js, parse.js, interpret.js, read.js
markets/yandex.js      фасад адаптера Яндекс Маркета
markets/yandex/        constants.js, parse.js, interpret.js, read.js
i18n/                  строки ru/en
test/orders.test.js    тесты парсеров, адаптеров и реестра
test/core.test.js      тесты расписания, состояния, опроса, уведомлений и синхронности метаданных
test/runtime.test.js   тесты блокировки, state.json, интервала и busy-сценариев (временный OMARCHY_ORDERS_DIR)
docs/screenshots/      скриншоты для README
```

Маркетплейсы разделены по доменам: общий код в `orders.js` и `lib/`, всё специфичное для Ozon, Wildberries, Авито и Яндекс Маркета — в каталогах `markets/<id>/` с модулями `constants.js`, `parse.js`, `interpret.js` и `read.js`; `markets/<id>.js` — публичный фасад для реестра и тестов. Каждый фасад экспортирует:

- `id` — идентификатор (`ozon`, `wildberries`, `avito`, `yandex`);
- `label` — короткое имя для уведомлений (`labels` с локализованными вариантами, если имя отличается в ru/en);
- `loginUrl` — страница, открываемая при входе;
- `parse` — чистый парсер (используется тестами);
- `read(browser)` — открывает нужную страницу, получает заказы и возвращает `{ needLogin, orders, truncated? }` (`truncated` необязателен; `true`, если сайт сообщил, что список обрезан лимитом);
- `interpret(result)` — чистый разбор ответа/ошибок адаптера (используется тестами).

`markets/index.js` собирает адаптеры в `MARKETS`, `MARKET_IDS` и `MARKET_BY_ID`, а также реализует `normalizeMarkets()` и `marketsFromArgs()`. Пустой или неизвестный список означает все поддерживаемые маркетплейсы.

## Поток данных

1. `BarWidget.qml` следит за `<stateDir>/state.json` через `FileView` (`OMARCHY_ORDERS_DIR` или `~/.local/state/omarchy/orders`) и применяет его в `applyState()`. Более старый `updatedAt` игнорируется, чтобы запоздалый stdout второго монитора не откатывал состояние.
2. Таймер QML срабатывает раз в 30 секунд и вызывает `maybePoll()`. Тот сравнивает `state.updatedAt` с `refreshIntervalMin`; если интервал истёк, вызывается `refresh(false)`.
3. `refresh(force)` запускает `node orders.js poll --markets <список> --interval <минуты>`; для ручных действий (кнопка, правый клик, закрытие окна входа) добавляется `--force`.
4. `orders.js` берёт атомарную блокировку `helper.lock`, повторно проверяет `pollDue()` по сохранённому `state.updatedAt` и только затем запускает временный headless Chrome с постоянным профилем, подключается по CDP и по очереди вызывает `read(browser)` у выбранных адаптеров.
5. Результат очищается, ограничивается 100 заказами на каждый маркетплейс, атомарно пишется в `state.json` (права `600`), выводится в stdout и сравнивается с предыдущим состоянием для уведомлений.
6. QML получает обновление через stdout процесса и через `FileView`.

Несколько экранов создают по экземпляру `BarWidget`, но интервал защищён в двух местах: таймеры проверяют `updatedAt`, а helper под `helper.lock` ещё раз проверяет `pollDue()` и не запускает Chrome, если интервал не истёк. Если блокировку уже держит другой poll, второй процесс тихо возвращает текущее состояние; если окно входа — выставляется `busy: true`.

Вход (`login`) запускает видимый Chrome с постоянным профилем только для страниц `loginUrl` тех выбранных маркетплейсов, у которых нет успешного входа (`ok && !needLogin` пропускаются). Если открывать нечего, окно не запускается и возвращается `{ ok: true, skipped: true }`; в попапе кнопка «Войти» в этом случае скрыта. На время окна helper держит `helper.lock`. Если Chrome не удалось запустить или окно завершилось с ошибкой/сигналом, helper возвращает `{ ok: false, closed: false, error: "chrome_..." }`, а QML показывает ошибку запуска. После нормального закрытия окна QML получает `{ closed: true }` из stdout и вызывает `refresh(true)` (внеплановое обновление разрешено только в этом случае, по кнопке и по правому клику).

## Chrome и CDP

Chrome ищется в `/usr/bin/google-chrome-stable`, `/usr/bin/google-chrome`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`, затем через `which google-chrome-stable`.

Профиль: `~/.local/state/omarchy/orders/chrome-profile/`. Для headless-запуска используются `--headless=new`, `--disable-dev-shm-usage`, SwiftShader и `--user-agent` с версией установленного Chrome. Порт DevTools выбирается свободный на `127.0.0.1`.

`lib/browser.js` содержит минимальный CDP-клиент на встроенных в Node `WebSocket` и `fetch` (Node 22+):

- `Cdp` — отправка команд, таймауты, сопоставление ответов по `id`;
- `Browser` — сессии вкладок (`Target.attachToTarget`), `openPage`, `closePage`, `evaluate` (таймаут 60 с), `evaluateWithTimeout` (свой таймаут для долгих сценариев), `waitFor`;
- `withPage()` — открыть страницу, выполнить подготовку и чтение, закрыть вкладку в `finally`.
- Запуск Chrome отслеживает и `exitCode`, и `signalCode`, а также ошибку `spawn`; `stopProcess()` не ждёт таймаут, если процесс уже завершился сигналом.

Блокировки:

- `lib/lock.js` использует абстрактный Unix-сокет Linux (`\0omarchy-russian-orders-<hash каталога состояния>`) как настоящую блокировку: привязка атомарна, а ядро автоматически освобождает её при выходе или падении процесса, поэтому гонки восстановления «протухшего» lock нет. Файл `helper.lock` (права `600`) остаётся диагностическими метаданными: pid, случайный `token`, команда (`poll`/`login`) и время; его пишет только владелец сокета, а `release()` удаляет файл только при совпадении pid и token и закрывает сокет. Старый `helper.lock.repair` при захвате удаляется.
- `profileInUse()` проверяет процессы с `--user-data-dir=<профиль>`. Видимый Chrome или уже идущий poll считаются занятостью (`profile_busy`).
- `cleanStaleLocks()` выполняется уже под `helper.lock`, поэтому гонки «проверил — запустил» между двумя helper больше нет. Он удаляет осиротевшие headless-процессы этого профиля и файлы `SingletonLock`/`SingletonCookie`/`SingletonSocket`, но не трогает видимое окно входа.
- При получении `SIGTERM`/`SIGINT`/`SIGHUP` poll убивает группу процессов headless Chrome (`detached: true`, поэтому Chrome — лидер своей группы) с запасным `proc.kill()`, освобождает `helper.lock` и завершается с кодом `143`; обработчики снимаются только после освобождения блокировки. Процесс Chrome регистрируется через `onSpawn` сразу после `spawn`, поэтому сигнал во время ожидания DevTools тоже его останавливает. `login` по сигналу освобождает `helper.lock` и завершается, оставляя видимое окно входа открытым (его можно закрыть вручную; профиль до закрытия считается занятым).
- `state.busy = true` выставляется, если poll попытался запуститься во время открытого окна входа (владелец блокировки `login`) или при занятом извне профиле.

## Адаптеры маркетплейсов

### Ozon

- Страница: `https://www.ozon.ru/my/orderlist`.
- Данные: same-origin `fetch()` к `/api/composer-api.bx/page/json/v2?url=%2Fmy%2Forderlist` с заголовком `x-o3-app-name: dweb_client`.
- Признак входа: cookie `__Secure-user-id` (не пустая и не `0`), отсутствие `profileMenuAnonymous`, наличие виджета `orderList`.
- Антибот: статусы `403`/`307`, заголовок `ozon-antibot: 1`, `challengeURL`/`captchaURL`/`incidentId`, текст `abt-challenge`, страница «Похоже, нет соединения». Один раз перезагружает страницу, ждёт прохождения Variti и повторяет запрос; при неудаче — ошибка `ozon_antibot`. Сетевой сбой (`status: 0`) даёт `ozon_network`; `307` относится к антиботу, а не ко входу.
- Парсер `parseOzonOrders()` ищет виджет `orderList-*`, строки `ordersV2`, статус по `testInfo.automatizationId = tileStatus`, товары в `rightBlock.products.products`. Цена суммируется по `payMoney`, срок хранения берётся из `postingPvzExpiration`. Полученные и отменённые заказы отбрасываются.
- Строка без `orderNumber` идентифицируется по `postingId`, а при его отсутствии — по индексу строки, чтобы перестановка строк не меняла id заказа.
- Идентификатор строки: `orderNumber`, а при нескольких отправлениях — `orderNumber-postingId...`, чтобы разные посылки одного заказа не склеивались.
- Ссылка на заказ: `https://www.ozon.ru/my/orderdetails/?orderNumber=...&postingId=...` (если найден `orderNumber`).
- Готовность: регулярное выражение `READY_RE` по статусу.

### Wildberries

- Рабочая страница: `https://www.wildberries.ru/`, вход — `https://www.wildberries.ru/lk/mypurchases`.
- Токен: `localStorage.wbx__tokenData.token`; session id: `localStorage.wbx__sessionID` (передаётся как `deviceid` для same-origin запросов).
- Заказы: `https://wbxoofex.wildberries.ru/api/v2/orders?limit=100&exclude_delivery_types=777%2C778&exclude_b2b=true&offset=0`.
- Статусы: `POST https://wbx-status-tracker.wildberries.ru/api/v5/statuses?shard=...&lang=ru` с телом `{ "ids": [...] }`; `shard_key` извлекается из payload JWT.
- Адреса ПВЗ берутся из `localStorage` ключей `wb_delivery-points*` (`self` и `courier`), запасной вариант — `full_address` из заказа.
- При `498`/`403` один раз открывается главная страница, чтобы обновить `__wbaas`-токен, затем запрос повторяется; при неудаче — `wildberries_antibot`.
- Если запрос статусов не удался или вернул невалидный JSON, адаптер возвращает статус `590` → ошибка `wildberries_network`; предыдущие заказы сохраняются, статусы не сбрасываются и ложных уведомлений нет.
- `limit=100`: если API вернул 100 заказов (или флаг `hasMore`), адаптер выставляет `truncated`, чтобы скрытые заказы не вызывали повторных уведомлений «новый заказ».
- Парсер `parseWildberriesOrders()` выбирает готовый товар, адрес, ближайший срок хранения (`expiry_dt`) или ожидаемую дату доставки (`delivery_time`).
- Код получения не запрашивается и не читается.

### Авито

- Страница: `https://www.avito.ru/orders/purchases`.
- Данные: same-origin `GET /web/1/orders?page=N&limit=20&action=buy` с `Accept: application/json` и cookie профиля. Ответ — `{ orders: [...], hasMore }`.
- Признак входа: `401` или JSON `{"code":401,"message":"user id is missing"}` → `needLogin`.
- Поля заказа: `orderId`, `status.value`/`status.label`, `cost.total`, `totalItemsCount`, `imgSet[0].alt`, `provider.label`/`provider.trackingNumber`; адрес и срок хранения ищутся по набору вероятных путей (`delivery.address`, `pickupPoint.address`, `storageDeadline`, `expiresAt` и т. п.).
- Готовность: `status.value` из `delivered_in_pvz`/`ready_for_pickup`/`waiting_pickup` или подпись статуса по `READY_RE`.
- Завершённые и отменённые заказы (`finished`, `canceled`, `completed`, `delivered` и подписи «Завершён», «Отменён», «Получен») отбрасываются.
- Ссылка на заказ: `https://www.avito.ru/orders/<orderId>` (или `url` из ответа, если он ведёт на `www.avito.ru`).
- Пагинация: до 5 страниц по 20 заказов с паузой 1 с, пока `hasMore` и не набрано 100 заказов. `Runtime.evaluate` для Авито получает увеличенный таймаут 150 с (худший случай — около 130 с). Если после последней загруженной страницы `hasMore` всё ещё `true`, адаптер возвращает `truncated: true`. Если следующая страница не загрузилась, возвращается ошибка (`avito_antibot`, `avito_network`, `avito_http_<код>`) или `needLogin` при `401`, а частичный список не записывается — предыдущие заказы сохраняются и не появляются повторно как новые.
- Срок хранения в виде текста «до 25.12» не дублирует «до»; дата без времени (`YYYY-MM-DD`) форматируется по компонентам и не сдвигается в отрицательных часовых поясах; числовые timestamp и ISO-даты со временем форматируются в `до ДД.ММ`.
- Безопасность: `429`/`439`, `too-many-requests`, `firewall`, `Доступ с вашего IP` или страница «Доступ ограничен: проблема с IP» → ошибка `avito_antibot`. Проверку QRATOR можно пройти в видимом окне входа, после чего cookie профиля позволяют опрашивать API.
- Парсер `parseAvitoOrders()` — чистый, принимает массив или `{ orders }`.

### Яндекс Маркет

- Страница: `https://market.yandex.ru/my/orders?track=menu`.
- Данные: same-origin `POST /api/web/market.offline.apphost.MarketOfflineApphost/GetOrdersListV2` с `credentials: include`, заголовками `sk`, `X-Market-Core-Service: mf-offline-desktop`, `X-Market-App-Version`, `X-Market-Front-Glue`, `X-Market-Page-Id`, `X-Market-Apphost-Target: apphost-offline-backends` и телом `{ path, params: { tab: "ACTIVE", pageSize: 20, pageToken? } }`. Значения `sk`, версии, glue и языка берутся из `window.state`.
- Признак входа: `window.state.user.uid` или `window.state.user.login`; у гостя оба пусты, и адаптер сразу возвращает `needLogin`, не обращаясь к API.
- Ответ AppHost: `{ result: { data: { ordersGroups, pageToken, isLastPage, selectedTab } } }`; поддерживаются также `result.ordersGroups`, `data.ordersGroups` и прямой `{ ordersGroups }`.
- Пагинация: до 5 страниц по 20 групп с паузой 0,7 с, пока есть `pageToken` и `isLastPage` не `true`; при упоре в лимит возвращается `truncated: true`. Ошибка на любой странице отменяет весь частичный результат, чтобы не потерять заказы и не создать ложные уведомления.
- Парсер `parseYandexOrders()` понимает нормализованные rich-text поля `title`/`subtitle1`/`subtitle2` (`[{ type: "TEXT", value }]`), выбирает статус из заголовков группы/заказа (или подписей, если заголовок — только номер заказа), товар — из `order.items[].title`, цену — по символу `₽`/`руб`, адрес, срок хранения и прочие детали — из подписей и informers. Завершённые и отменённые заказы отбрасываются.
- Идентификатор: `order.id`, иначе `onClick.params.orderId`, иначе id группы. Ссылка: `https://market.yandex.ru/my/order/<orderId>`.
- Готовность: `READY_RE` по статусу и подписям («Готов к получению», «Доставлен в пункт выдачи», «Можно забрать», «Заберите» и т. п.).
- Ошибки: `401`, `needLogin` или error-ответ с кодом `401`/сообщением об авторизации → `needLogin`; `403`/`429`, капча в заголовке/URL или error-ответ `403`/`429` → `yandex_antibot`; сетевой сбой (`status: 0`) → `yandex_network`; прочие HTTP-коды и `APPHOST_ERROR` → `yandex_http_<код>`; невалидный JSON при `200` → `yandex_bad_response`.

### Добавление нового маркетплейса

1. Создать каталог `markets/<id>/` с `constants.js`, `parse.js`, `interpret.js`, `read.js` и фасад `markets/<id>.js` с интерфейсом адаптера.
2. Добавить его в `markets/index.js`.
3. Добавить идентификатор в `supportedMarkets`, `marketLabels`/`marketFullLabels`/`marketColors` в `BarWidget.qml`, строки в `i18n/*.json` и описание в `manifest.json` (тест `test/core.test.js` проверяет, что реестр, манифест, QML и i18n совпадают).
4. Добавить тесты парсера/интерпретатора в `test/orders.test.js`.
5. Убедиться, что `install.sh` копирует новые файлы (каталоги `markets/` и `lib/` копируются целиком).

## Состояние

Файл: `~/.local/state/omarchy/orders/state.json`, каталог `700`, файл `600`, запись атомарная через временный файл и `rename`.

```json
{
  "version": 1,
  "updatedAt": "2026-12-22T14:44:40.384Z",
  "busy": false,
  "orders": [
    {
      "market": "ozon",
      "id": "ozon-11728532-0401-53431465780",
      "title": "Наушники беспроводные",
      "status": "Можно забирать",
      "detail": "Пункт выдачи, ул. Тверская, 1 · до 25.12",
      "price": "4 990 ₽",
      "url": "https://www.ozon.ru/my/orderdetails/?orderNumber=11728532-0401&postingId=53431465780",
      "ready": true,
      "orderNumber": "11728532-0401",
      "deadlineAt": "2027-01-05T20:59:59.000Z"
    }
  ],
  "providers": {
    "ozon": { "ok": true, "needLogin": false, "error": "", "count": 1, "truncated": false }
  }
}
```

`providers` содержит только опрашиваемые маркетплейсы. `count` равен числу сохранённых заказов этого маркетплейса, `truncated` — `true`, если сайт вернул больше 100 заказов или сообщил, что есть ещё страницы. При ошибке маркетплейса его старые заказы сохраняются, а в `error` пишется код (`ozon_antibot`, `ozon_network`, `wildberries_antibot`, `wildberries_network`, `avito_antibot`, `avito_network`, `yandex_antibot`, `yandex_network`, `Chrome not found`, `profile_busy`, `ozon_http_*`, `wildberries_http_*`, `avito_http_*`, `yandex_http_*`, `yandex_bad_response`, `chrome_*`, `cdp_*`). QML переводит известные коды в понятные сообщения (`cdp_timeout_*` — как таймаут сайта, остальные `chrome_*`/`cdp_*` — как ошибку запуска Chrome).

`deadlineAt` — ISO-время срока хранения заказа (если маркетплейс его отдал): Wildberries берёт ближайший `expiry_dt`, Авито — `expiresAt`/`storageDeadline` и т. п., Ozon и Яндекс Маркет разбирают текст вида «Хранится до 25.12» / «Заберите до 25 декабря» через `lib/deadline.js`. Поле используется напоминаниями и обратным отсчётом в карточке; при отсутствии срока оно пустое.

Список заказов ограничен `MAX_ORDERS_PER_MARKET = 100` для каждого маркетплейса, поэтому один сайт не вытесняет заказы другого. Лимит применяется в `capOrders()` до записи состояния и расчёта уведомлений, при чтении `state.json` и в QML (`sanitizeOrders`). Если у маркетплейса сработал лимит (`truncated`), уведомления «новый заказ» для него подавляются, чтобы заказы, попавшие в видимую часть списка позже, не вызывали повторных уведомлений; смена статуса уже сохранённых заказов продолжает работать.

При смене выбранных маркетплейсов helper создаёт состояние только для включённых; QML дополнительно фильтрует заказы и предупреждения по `selectedMarkets`.

## Опрос и интервал

- `refreshIntervalMin` по умолчанию `30`, `0` отключает автоматический опрос. Допустимый диапазон в манифесте — `0..1440`.
- QML-таймер тикает каждые 30 секунд и не запускает helper, если с `state.updatedAt` прошло меньше интервала. `updatedAt` сохраняется на диске, поэтому перезапуск shell/плагина/системы не сбрасывает отсчёт.
- Helper дополнительно проверяет `pollDue()` под `helper.lock` по `--interval`, переданному QML. Если интервал не истёк и нет `--force`, Chrome не запускается и `updatedAt` не меняется. Будущий `updatedAt` (скачок часов назад) трактуется как «только что обновлено», а не как повод опросить раньше времени.
- Внеплановый опрос возможен только по явному действию: кнопка «Обновить», правый клик по иконке, закрытие окна входа (всё это передаёт `--force`).
- Несколько мониторов создают несколько экземпляров виджета, но `helper.lock` + повторная проверка интервала не дают запустить два опроса или опрос раньше срока.
- Один poll запускает headless Chrome примерно на 10–15 секунд (Ozon: ожидание страницы + 2.5 с; WB: ожидание страницы + 3.5 с, при необходимости повтор с прогревом антибота).
- Настройки меняются через `root.bar.run("omarchy bar set omarchy-russian-orders ...")` и сохраняются в `~/.config/omarchy/shell.json` (секция `bar.layout`).

## Уведомления

`lib/notify.js`:

- локаль выбирается по `LC_ALL`/`LC_MESSAGES`/`LANG` (`ru*` → русский, иначе английский);
- используется `/usr/share/omarchy/bin/omarchy-notification-send` (с `--app-name Orders`, иконкой, приоритетом и `--exec xdg-open <url>`), запасной вариант — `notify-send`;
- текст очищается от управляющих символов, обрезается до 180 символов, экранирует `&`, `<`, `>` и не может начинаться с `-` (иначе `omarchy-notification-send` принял бы название товара за опцию);
- ссылки в уведомлениях разрешены только на `https://ozon.ru`, `https://www.ozon.ru`, `https://wildberries.ru`, `https://www.wildberries.ru`, `https://avito.ru`, `https://www.avito.ru`, `https://market.yandex.ru`;
- новые заказы отправляются только если предыдущее состояние маркетплейса было `ok` (первый запуск не спамит);
- смена статуса: `critical` для готовности к получению, иначе `normal`;
- напоминание о сроке хранения: для готового заказа с `deadlineAt` один раз при пересечении окна 24 часа и один раз — 2 часа до срока (`critical` во втором случае); повторных уведомлений нет, потому что сравнивается `previous.updatedAt` с границей окна;
- `needLogin` отправляется один раз при переходе `needLogin` из `false` в `true`;
- `buildNotifications()` — чистая функция, строящая список событий (её проверяют тесты), а `notifyChanges()` только отправляет события и пишет лог;
- ссылки дополнительно проверяются `safeNotificationUrl()`.

## QML

- `BarWidget.qml` — `BarWidget` из Omarchy, `WidgetButton` и `PopupCard`; i18n через `Commons.Translations`; настройки читаются через `root.setting(key, default)`.
- `OrderCard`, `NoticeBanner`, `MarketOption`, `SettingsPage` — локальные компоненты рядом с `BarWidget.qml`.
- Ссылки заказов дополнительно проверяются в QML (`sanitizeUrl`): только `https://www.ozon.ru/...`, `https://www.wildberries.ru/...`, `https://www.avito.ru/...` и `https://market.yandex.ru/...`.
- `settingsPage` сбрасывается при закрытии попапа. На странице настроек чекбоксы строятся из `marketOptions`; последний включённый маркетплейс заблокирован (`locked`).
- Названия и цвета маркетплейсов задаются словарями `marketLabels`, `marketFullLabels`, `marketColors`; цвета Ozon и Wildberries берутся из токенов темы (`Commons.Color.accent`/`warning`), Авито — фиксированный синий `#4aa8ff`, как на скриншотах, Яндекс Маркета — фирменный красный `#fc3f1d`.
- Путь к состоянию учитывает `OMARCHY_ORDERS_DIR` так же, как helper; приложение более старого состояния по `updatedAt` игнорируется.
- `pollProcess` получает аргументы `--interval` и при необходимости `--force`; `loginProcess` разбирает stdout, показывает ошибку запуска (`loginError`) или занятость (`login_busy`), и запускает `refresh(true)` только если окно входа действительно закрылось.
- Высота списка заказов ограничена `Style.space(240)` с прокруткой; высота попапа ограничена `Style.space(520)`.
- Готовые заказы сортируются выше остальных и по близости `deadlineAt`; в карточке показывается обратный отсчёт (`осталось N дн./ч`), а при сроке меньше суток он подсвечивается как срочный.

## Разработка и отладка

```sh
cd ~/Projects/omarchy-russian-orders
node --test test/
node orders.js state
node orders.js poll --markets ozon,avito --interval 30
node orders.js poll --markets ozon --interval 30 --force
node orders.js login --markets ozon,avito
omarchy plugin validate .
omarchy agent look plugin . --set popupOpen=true
./install.sh
```

Лог helper: `~/.local/state/omarchy/orders/orders.log`. Там фиксируются ошибки маркетплейсов, антибот-диагностика, очистка осиротевших процессов и отправленные уведомления.

`install.sh` после копирования перезапускает shell (`omarchy-restart-shell`), потому что Quickshell кэширует QML по URL плагина и простой `rescanPlugins` не подхватывает изменённый код.

Скриншоты в `docs/screenshots/` сделаны с временно подставленными демонстрационными данными; исходники плагина при этом не меняются.

## Ограничения и риски

- Статусы берутся из внутренних API сайтов маркетплейсов; они могут измениться без предупреждения и сломать парсер. При ошибке парсинга показывается ошибка, а предыдущие заказы сохраняются.
- Автоматизированный доступ к личному кабинету — серая зона по правилам маркетплейсов. Опрос щадящий (один короткий запуск браузера за интервал), но использовать плагин стоит на свой риск.
- Для Ozon при включённом VPN/прокси возможна блокировка антибота; для Wildberries — устаревание `__wbaas`-токена; для Авито — проверка QRATOR по IP или капча, которую нужно пройти в окне входа; для Яндекс Маркета — капча или ошибка AppHost, которую можно пройти/обновить в окне входа.
- Плагин не предназначен для одновременного запуска с другим экземпляром Chrome на том же профиле: helper вернёт `profile_busy` и не будет ломать открытое окно входа. Между собственными helper-процессами (poll/login) конфликт исключён `helper.lock`.
