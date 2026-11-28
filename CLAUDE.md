# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Secret Santa ("amigo secreto") web app: Node.js + Express 5 backend with SQLite (better-sqlite3), and a vanilla JS (ES modules, no framework or build step) frontend served as static files from `client/`. User-facing text, comments, log messages and commit messages are in Brazilian Portuguese — keep that convention.

## Commands

```bash
nvm use                 # Node 24 (.nvmrc); Node >= 22 is required (better-sqlite3 13 segfaults on older versions)
npm install
npm run dev             # node --watch server.js, port 3333 (PORT)
npm start
npm run lint            # eslint (flat config em eslint.config.js)
npm test                # TEST=1 jest --no-cache
npx jest src/tests/event-api.test.js          # single test file
npx jest src/tests/event-api.test.js -t "nome do teste"   # single test (set TEST=1 if the file doesn't)
./limpabase.sh          # wipes all rows from the SQLite DB
docker compose up -d --build   # production-style run (data/ and logs/ mounted as volumes)
```

Manual integration scripts that hit real providers (need `.env` credentials): `node scripts/test-email.js`, `node scripts/test-sms.js <celular> [assunto] [mensagem]`. `scripts/migrate-json-to-sqlite.js` migrates the legacy JSON data store.

CI (`.github/workflows/node.js.yml`): every push to `main` runs `npm run lint`, `npm audit --omit=dev --audit-level=high` (SCA) and `npm test`, plus a `sast` job with Semgrep (`p/default`, any finding fails; mark reviewed false positives with a `// nosemgrep: <rule-id> -- motivo` comment), and a `dast` job running the OWASP ZAP baseline (passive) against the Docker image (any alert fails; reviewed alerts go in `.zap/rules.tsv` with the reason); if all are green, it deploys over SSH (`git pull` + `docker compose up -d --build`). Pushing to `main` therefore deploys to production. Pull requests to `main` run the same checks without deploying (deploy job is gated on `refs/heads/main`). Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm and GitHub Actions updates.

## Architecture

**Module aliases.** Code imports via `@config`, `@utils/...`, `@models/...`, `@services/...`, `@controllers/...`, `@routes/...`, `@classes/...` (declared in `package.json`; `require('module-alias/register')` runs once, at the top of `server.js` and `src/app.js`, so a new entry point that uses aliases must register it first). Jest does not use module-alias — the same mappings are duplicated in `jest.config.js` `moduleNameMapper`. When adding a new alias, update both.

**Request pipeline** (`src/app.js`): helmet with a strict CSP (scripts/styles only from self and cdn.jsdelivr.net) → `/webhooks` mounted *before* `express.json()` because webhook signature verification needs the raw body → JSON parser → morgan (logs path without query string, since query strings carry tokens) → `accessGate` → rate-limited API routers (`/event`, `/participant`, `/wishlist`, `/address`, `/auth`) → static `client/` (default page `event.html`) → 404 → global error handler. Controllers are async and may throw; errors with status < 500 return their message only if `err.name === 'ValidationError'` (see `src/utils/validation.js`).

**Data layer.** `SQLiteDataSource` (`src/classes/sqliteDataSource.js`) stores each record as a JSON document in a `(id TEXT PRIMARY KEY, data TEXT)` table; filters use `json_extract`, and optional JSON-field indexes are declared per model (e.g. participants index `emailMessageId`, `smsMessageId`). Models (`src/models/*`) are singleton `BasicModel` instances over tables `events`, `participants`, `wishlist`. `get(id)`/`find(filter)` always return arrays. `update()` merges fields into the existing document and accepts `{ onlyIf }`, a predicate evaluated inside a transaction — used for atomic state transitions (e.g. claiming `event_drawn` so a draw can't run twice). There are no schema migrations: adding a field just means writing it into the document. With `TEST` set, the DB is `:memory:`; otherwise `DB_FILE` or `data/secretsanta.db`.

**Domain model.** An event stores `host` (participant id), `participants` (array of participant ids, excluding the host), `adminToken`, `event_drawn` (timestamp) and `participants_drawn` (`[{friend, receiver}]` ids). Participants carry `eventId`, `editToken` and email/SMS delivery tracking fields. A wishlist record's id is the participant's id.

**Token-based access instead of user accounts.**
- Organizer panel (`painel.html`, `/event/:id/organizer/*`) requires the `X-Admin-Token` header matching the event's admin token (`OrganizerController.requireOrganizer`). Legacy `?draw=` links on `GET /event/:id` redirect to the panel.
- Participants/wishlists are reached through secret links sent by email/SMS (`editToken`).
- `GET /event/:id` returns only `toPublicEvent` fields; the panel view never exposes who drew whom or wishlist contents. Preserve these information boundaries when changing responses.
- `accessGate` (`src/middlewares/accessGate.js`) is an optional site-wide password (`ACCESS_GATE_ENABLED`/`ACCESS_PASSWORD`), deny-by-default with an explicit allowlist of public pages/prefixes. New public pages or API prefixes must be added to `PUBLIC_PAGES`/`PUBLIC_PREFIXES`, and new API prefixes also to the JSON-404 regex in `app.js`.

**Draw and notifications.** `drawService` performs the draw and dispatches messages per channel, toggled by `NOTIFY_EMAIL` (default on) and `NOTIFY_SMS`. Email (Resend, `utils/emailSender.js`) and SMS (SMS Gateway for Android, `utils/smsSender.js`) go through tracked services (`services/notificationService.js`, `services/smsNotificationService.js`) that:
- send via an in-process sequential promise queue (rate limit for Resend; per-number spacing for SMS) — sends are fire-and-forget from the request; tests `await notifications.idle()` to wait for them;
- record status on the participant document and update it from signed webhooks (`/webhooks/resend`, `/webhooks/sms`) or by polling the provider when the panel loads (`refreshPendingStatuses`), with a status rank so late events don't regress status;
- enforce resend cooldowns exposed to the panel.

The channel-independent part (participant fields `<prefix>Status/Kind/SentTo/SentAt/UpdatedAt/Error/MessageId/CheckedAt`, monotonic status, polling, panel view, cooldown) lives once in `services/deliveryTracker.js` (`createDeliveryTracker`); each channel service keeps only its queues, provider calls, status mapping and webhook parsing, and passes its real differences as options (SMS ignores failure-over-failure and compares phones without the `55` country code). The field names are stored data and indexed — don't rename them. Both webhook routes share `webhookHandler` in `webhookController.js` (503 no secret / 401 bad signature / 400 bad JSON).
Message bodies come from `src/templates/` rendered by `utils/template.js`. Links in messages use `APP_URL` only (never the request's Host header); `server.js` refuses to start without it. After the draw, changing a participant's email/phone in the panel sends a notice to the old contact (unless the last send to it failed), so the organizer can't silently redirect someone's draw message to themselves. On shutdown `server.js` waits (up to 30s, `stop_grace_period` 40s in compose) for the send queues to drain; a send stuck in `sending` for 5+ min can be resent immediately.

**Config.** All env vars are read in `src/config/index.js` (the reference for `.env`). Many intervals are zeroed when `TEST` is set.

**Frontend.** Vanilla JS ES modules, no framework and no build step — edit files directly. Each page loads one module from `client/assets/js/pages/` (`event.js`, `panel.js`, `wishlist.js`, `crud-wishlist.js`), which imports shared code from `client/assets/js/lib/` (`dom.js` element builder `h()` + `safeUrl`, `api.js` fetch wrappers, `ui.js` native `<dialog>`/toast/logout, `format.js`, `suggestions.js`). Render user/server data only via `h()`/`textContent` (never `innerHTML`) — links go through `safeUrl`. Styling is a single hand-written design system in `client/assets/css/style.css` (CSS tokens, light/dark via `data-theme` set by the classic `theme.js` in `<head>`); icons from bootstrap-icons, fonts (Plus Jakarta Sans, Fraunces) and flatpickr from jsDelivr. `login.js` is a classic script. CSP forbids inline scripts, so all JS lives in files under `/assets/`.

## Tests

Jest + supertest API tests in `src/tests/`. Each test file sets `process.env.TEST` before requiring `../app`, so it runs against an in-memory DB. `jest.setup.js` forces `NOTIFY_EMAIL/SMS/WHATSAPP=false` and disables the access gate before loading `.env` (dotenv does not override existing vars), so a local `.env` can neither send real messages nor put tests behind the password; tests that exercise sending override the `NOTIFY_*` env vars at the top of the file and `jest.mock` the sender util (`../utils/emailSender`, `../utils/smsSender`) — see `organizer-api.test.js` and `sms-tracking.test.js`.
