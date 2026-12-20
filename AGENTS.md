# By Appointment Only

- Не изменяйте, не переименовывайте и не удаляйте `.github/workflows/hexlet-check.yml`. Имя репозитория тоже сохраните: интеграция Hexlet зависит от обоих имён. Правки CI проекта вносите в `.github/workflows/check.yml`.
- Пользовательские сценарии и границы MVP — в [README.md](./README.md). При изменении правил бронирования, HTTP или поведения при отказе сверяйтесь с [критериями спецификации #11](https://github.com/bigKingPenguin/ai-for-developers-project-386/issues/11).

## Команды из корня репозитория

- После клонирования выполните `mise trust`, `mise install --locked`, затем `mise run deps` (npm-зависимости frontend и контракта, Go-модули и браузер Playwright). Разовые команды запускайте через `mise exec -- …`, чтобы использовать закреплённые версии инструментов.
- `mise run check` запускает те же проверки, что и CI. По отдельности: `mise run lint:go` (включает gofmt), `mise run lint:web`, `mise run typecheck` (Vue, конфигурация Vite и тесты).
- Используйте Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`, `test:` и т. д.). Исключение — автоматически создаваемые merge-коммиты со стандартным сообщением `Merge pull request …`; на коммиты реализации и squash-коммиты правило распространяется. Установите Git-хуки для текущего клона: `mise exec -- hk install --mise`. `commit-msg` проверяет формат сообщения, а `pre-commit` запускает только lint и typecheck.
- Каждый коммит реализации должен содержать ссылку на соответствующий GitHub Issue в формате `(#номер)`, например `feat: добавить просмотр каталога (#12)`.
- `mise daemons start` запускает Vite на порту `5173` и Go-сервер с собранным frontend на `8080`. Если изменения видны только на `5173`, выполните `mise daemons restart server`: команда пересоберёт Go-бинарник и `frontend/dist/`. Остановка обоих процессов — `mise daemons stop`.

## Изменение API-контракта

Порядок согласован в [ADR о контракте TypeSpec](docs/adr/0004-typespec-api-contract.md).

- Меняйте HTTP-контракт только в TypeSpec (точка входа `contract/main.tsp`). После изменения из корня запускайте `mise run api:generate`. Коммитьте `contract/openapi.yaml`, `frontend/src/api/generated/` и `backend/internal/api/generated/api.gen.go` вместе с исходником. Ручные правки сгенерированных файлов запрещены.
- В Vue используйте сгенерированный SDK без ручных копий моделей и HTTP-запросов. В Go реализуйте сгенерированный интерфейс обработчиков; бизнес-логику держите вне сгенерированных файлов.

`mise run check` проверяет контракт тремя независимыми способами:

1. **Актуальность артефактов.** [`mise run api:check`](contract/generate.mjs) без предварительного `api:generate` генерирует во временном каталоге и сравнивает пути и байты. Отсутствующий, изменённый или лишний файл должен вызвать ошибку без правок рабочего дерева.
2. **Использование SDK.** Vue-тесты [каталога и доступности](frontend/tests/catalog.test.ts), [управления](frontend/tests/manage.test.ts) и [подтверждения](frontend/tests/confirmation.test.ts) подменяют модуль сгенерированного SDK и проверяют, какие функции вызывают компоненты.
3. **Ответы настоящего сервера.** Прямые HTTP-тесты [каталога](frontend/tests/catalog-http.test.ts), [создания типа](frontend/tests/create-type-http.test.ts), [доступности](frontend/tests/availability-http.test.ts), [бронирования](backend/appointment_http_test.go) и [предстоящих встреч](backend/upcoming_http_test.go) обращаются к Go с файловой SQLite без SDK и проверяют ответы и сохранённое состояние.

## Smoke test

- `mise run test` собирает frontend и Go-бинарник перед запуском Go-тестов и Vitest. Для запуска только HTTP smoke test: `mise run build && mise exec -- npm --prefix frontend test -- tests/smoke.test.ts`. Запускать dev daemons не требуется.
- Тест запускает `./build/server` из корня репозитория, чтобы сервер нашёл `frontend/dist` по относительному пути. Порт, назначенный ОС, тест читает из **первой строки stdout** (`Listening on http://127.0.0.1:<port>`), затем проверяет HTML title `By Appointment Only`. При изменении этой строки или заголовка страницы обновите тест.

## Agent skills

### implement-spec в этом репозитории

- Если интеграционная ветка и PR уже существуют, продолжайте работу в них. Не создавайте дублирующие интеграционные ветки и PR.
- Перед продолжением реализации проверяйте фактически выполненные тикеты и критерии, даже если связанные issue ещё открыты до мержа.
- Для каждой реализации используйте TDD и завершайте цикл итоговым `code-review` скиллом.
- В каждом отдельном `git worktree` сначала проверяйте наличие зависимостей; при отсутствии готовьте их штатно: `mise trust`, `mise install --locked`, `mise run deps`.
- Создавайте worktree только в пределах текущих ограничений `external_directory`; не ослабляйте ограничения безопасности.
- После каждого успешно реализованного, проверенного и интегрированного тикета сразу push в интеграционную ветку.

### Issue tracker

Задачи и спецификации ведём в GitHub Issues. См. [правила работы с трекером](docs/agents/issue-tracker.md).

### Triage labels

При разборе задач используйте [таблицу меток](docs/agents/triage-labels.md).

### Domain docs

У сервиса бронирования один предметный контекст. См. [правила работы с глоссарием и архитектурными решениями](docs/agents/domain.md).
