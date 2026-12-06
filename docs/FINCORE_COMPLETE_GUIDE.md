# FinCore — Complete End-to-End Project Guide

> **Educational Simulation Notice:** FinCore is a simulated digital wallet, double-entry ledger, payment-processing, and risk analytics platform built for engineering evaluation across 15 mandatory fintech assessments. **It never processes real funds, collects real banking credentials, or claims PCI-DSS, SOC 2, or banking regulatory compliance.** All customers, balances, MFA codes, payment providers, and notifications are synthetic sandboxes.

---

## Table of Contents

1. [Project Overview & Architecture](#1-project-overview--architecture)
2. [Technology Stack & Design Choices](#2-technology-stack--design-choices)
3. [Repository File Structure](#3-repository-file-structure)
4. [PostgreSQL Data Model & Double-Entry Ledger Invariants](#4-postgresql-data-model--double-entry-ledger-invariants)
5. [Identity, Authentication, RBAC & Security Controls](#5-identity-authentication-rbac--security-controls)
6. [Core Backend Workflows & Service Boundaries](#6-core-backend-workflows--service-boundaries)
7. [FastAPI Risk Analytics & Decimal Calculations](#7-fastapi-risk-analytics--decimal-calculations)
8. [Next.js App Router Frontend](#8-nextjs-app-router-frontend)
9. [REST API Reference & Contracts](#9-rest-api-reference--contracts)
10. [Containerization, Reverse Proxy, Backup & CI/CD](#10-containerization-reverse-proxy-backup--cicd)
11. [Local Setup, Seed Accounts & Verification Results](#11-local-setup-seed-accounts--verification-results)
12. [Mandatory Assessment Traceability (Assessments 01–15)](#12-mandatory-assessment-traceability-assessments-0115)

---

## 1. Project Overview & Architecture

FinCore demonstrates production-grade fintech engineering patterns in a modular monorepo with strict separation of concerns:

- **`frontend/` (`@fincore/web`)**: Next.js 15 App Router UI serving customer banking/wallet workflows and internal support, operations, finance, and platform-admin consoles.
- **`backend/api/` (`@fincore/api`)**: Authoritative Express + TypeScript modular monolith owning all customer profiles, wallets, double-entry journals, transfers, holds, payment intents, signed webhook inbox, refunds/reversals, disputes, reconciliation runs, statements, audit logs, and transactional outbox workers.
- **`backend/risk/`**: Independently deployable Python 3.13 + FastAPI service executing exact `Decimal` financial calculations and configurable velocity/anomaly risk scoring (`RULE_001`–`RULE_007`). It holds **no** database credentials or financial ledger write access.
- **`packages/contracts/` & `packages/config/`**: Shared Zod schemas, role/audit enums, minor-unit money formatters, and shared TypeScript compiler defaults.
- **PostgreSQL + Redis/BullMQ**: PostgreSQL serves as the ACID system of record; Redis + BullMQ handles asynchronous notification delivery with automatic direct-DB fallback when Redis is unavailable.

### High-Level System Architecture

```mermaid
flowchart LR
    U["Browser / User"] -->|"HTTP / HTTPS"| NX["Nginx Reverse Proxy (:80)"]
    NX -->|"Static & SSR UI"| WEB["Next.js App Router (:3000)"]
    NX -->|"/api/v1/*"| API["Express API (:4000)"]
    U -.->|"Local Dev Direct Fetch"| API
    WEB -->|"In-Memory JWT + HttpOnly Cookie + CSRF"| API
    API -->|"ACID Transactions / Knex + pg"| PG["PostgreSQL (System of Record)"]
    API -->|"X-Service-Token + X-Request-ID (3s timeout)"| RISK["FastAPI Risk & Decimal Service (:8000)"]
    API -->|"Transactional Outbox / BullMQ"| REDIS["Redis 7 (Queue Broker)"]
    PG -->|"Outbox Fallback / Poll"| WRK["Outbox Notification Worker"]
    REDIS -->|"BullMQ Consumer"| WRK
    PSP["Sandbox Payment Provider"] -->|"Raw Bytes + HMAC-SHA256 Webhook"| API
```

---

## 2. Technology Stack & Design Choices

| Layer | Technology & Version | Rationale & Key Decisions (`docs/ASSUMPTIONS.md`) |
|---|---|---|
| **Monorepo** | `pnpm` Workspaces (`9.15.4`), Node `22+` (`engines >= 20`) | Single lockfile across `backend/*`, `frontend`, and `packages/*`; shared `@fincore/contracts`. |
| **Frontend** | Next.js `15.5.29` (App Router, `output: 'standalone'`), React `18.3.1`, TypeScript, Tailwind CSS | Responsive SSR/client dashboards; access token kept strictly in JS memory (`A15`); TanStack Query `^5.62.0`. |
| **Core Backend** | Express `4.21.1`, TypeScript `5.6.3`, Zod `4.6.7`, Pino `9.5.0` | Modular monolith keeping ACID multi-table writes (`transfer + journal + entries + hold + audit + outbox`) inside a single DB transaction. |
| **DB & Query Layer** | PostgreSQL (`16-alpine` Compose / `18.7` local), Knex `3.1.0`, `pg` `8.13.1` | SQL-first control for `ORDER BY id FOR UPDATE`, `pg_advisory_xact_lock`, deferred triggers, and append-only triggers (`A5`). |
| **Queue & Async** | BullMQ `5.25.6`, `ioredis` `5.4.1`, `outbox_events` table | Transactional outbox guarantees zero lost events if Redis is offline; worker polls DB cleanly in fallback mode. |
| **Python Analytics** | Python `3.13`, FastAPI `0.165.0`, Starlette `1.10.0`, Pydantic `2.14.4`, Uvicorn `0.54.0` | Exact `Decimal` financial arithmetic (`ROUND_HALF_EVEN` for `INR`) and explainable decision-support scoring (`A10`). |
| **Auth & Crypto** | `bcrypt` `6.0.0` (12 rounds), `jsonwebtoken` `9.0.2`, Node `crypto` | HMAC-SHA256 hashed refresh tokens with reuse-family revocation; raw-byte HMAC webhook verification (`timingSafeEqual`). |
| **Testing** | Vitest `5.1.2`, Supertest `7.0.0`, React Testing Library `16.1.0`, `pytest` `9.2.0`, `httpx` `0.28.1`, Playwright `1.65.1` | Unit, PostgreSQL integration, concurrency stress, RBAC/IDOR security, Python property/benchmark, UI component, and Chromium E2E suites. |
| **Infra & CI/CD** | Docker multi-stage builds, Docker Compose, Nginx, GitHub Actions, Trivy, Gitleaks, `pnpm audit`, `pip-audit` | Automated CI & security scanning across JS, Python, secrets, and container images. |

---

## 3. Repository File Structure

After organizing backend and frontend code cleanly into top-level `backend/` and `frontend/` directories (`ASSUMPTIONS.md` A16), the repository layout is:

```text
FinCore/
├── backend/
│   ├── api/                                # Express + TypeScript Business API & Outbox Worker
│   │   ├── src/
│   │   │   ├── app.ts                      # Express router mount, CORS, Helmet, raw webhook capture, OpenAPI & 404 handler
│   │   │   ├── server.ts                   # HTTP bootstrap & graceful shutdown
│   │   │   ├── worker.ts                   # Outbox / BullMQ notification worker entrypoint
│   │   │   ├── config/                     # Env validation (COOKIE_SECURE, secrets, timeouts) & .env loader
│   │   │   ├── middleware/                 # auth, authorize, step-up, request-id, rate-limit, validate, error
│   │   │   ├── modules/                    # 16 domain modules: auth, customers, wallets, beneficiaries, ledger,
│   │   │   │                               # transfers, payments, webhooks, refunds, disputes, reconciliation,
│   │   │   │                               # risk, statements, notifications, operations, admin, health
│   │   │   ├── infrastructure/             # database (Knex migrations 001-005 + seed), logger, metrics, sandbox-provider, queue
│   │   │   └── shared/                     # state-machine transitions, advisory idempotency helper, errors, HTTP envelopes
│   │   └── tests/                          # unit/, integration/ (ledger, transfers, concurrency, webhooks-refunds, hardening, capstone), security/
│   └── risk/                               # FastAPI + Pydantic Risk Analytics & Financial Calculations
│       ├── app/
│       │   ├── main.py                     # FastAPI app, JSON logging, X-Request-ID propagation, ValueError -> 400
│       │   ├── api/risk_router.py          # /health/*, /api/v1/assess, /rules, /calculate/*
│       │   ├── core/                       # Settings & timing-safe X-Service-Token check
│       │   ├── domain/                     # calculations.py (Decimal math) & rules.py (RULE_001-RULE_007)
│       │   ├── schemas/risk.py             # Strictly typed Pydantic request/response models
│       │   ├── services/risk_service.py    # Rule orchestrator
│       │   └── tests/                      # test_api.py, test_calculations.py, test_risk_rules.py (23 tests)
│       ├── requirements.runtime.txt        # Pinned production-only runtime deps for slim container builds
│       └── requirements.txt                # Runtime + dev/test deps (-r requirements.runtime.txt)
├── frontend/                               # Next.js 15 App Router UI (@fincore/web)
│   ├── src/
│   │   ├── app/
│   │   │   ├── (public)/                   # /login, /register
│   │   │   ├── (customer)/                 # /dashboard, /profile, /wallets, /beneficiaries, /transfers, /payments, /statements, /disputes
│   │   │   └── (operations)/               # /operations, /risk-alerts, /reconciliation, /admin
│   │   ├── components/                     # app-shell.tsx (RBAC nav & role guards), primitives.tsx (StepUpDialog, Card, Table)
│   │   └── lib/                            # api/client.ts (token refresh + CSRF + typed modules), auth/auth-context.tsx, utils/format.ts
│   └── tests/                              # components/ui.test.tsx (Vitest) & e2e/fincore.spec.ts (Playwright)
├── packages/
│   ├── contracts/                          # Shared Zod auth schemas, enums, and BigInt money utilities (no floats)
│   └── config/                             # Shared tsconfig.base.json
├── infra/
│   ├── docker/                             # api.Dockerfile, web.Dockerfile, risk.Dockerfile (hardened non-root multi-stage)
│   ├── nginx/nginx.conf                    # Reverse proxy, security headers, API rate zones, TLS template
│   └── scripts/                            # dev-setup.sh, backup.sh (AES-256-CBC stream encryption), restore.sh (invariant checks)
├── docs/                                   # openapi.yaml (59 paths), Postman collection, architecture/security/runbooks,
│                                           # evidence screenshots (*.png), and assessments/assessment-01.md .. 15.md
├── .github/
│   ├── workflows/                          # ci.yml, security.yml, deploy-staging.yml
│   └── PULL_REQUEST_TEMPLATE.md            # Mandatory fintech/security review checklist
├── docker-compose.yml                      # Full stack (postgres, redis, api, worker, risk, web, nginx)
├── docker-compose.dev.yml                  # Hot-reload overrides exposing local dev ports
├── pnpm-workspace.yaml                     # ['backend/*', 'frontend', 'packages/*']
└── package.json                            # Root scripts & security overrides (postcss, vite)
```

---

## 4. PostgreSQL Data Model & Double-Entry Ledger Invariants

PostgreSQL is the sole source of truth, schema-managed via Knex SQL-first migrations in `backend/api/src/infrastructure/database/migrations/`:

| Migration | Tables & Objects Created | Database-Level Invariants & Constraints |
|---|---|---|
| `001_foundation.ts` | `users`, `roles`, `user_roles`, `sessions`, `refresh_tokens`, `mfa_challenges`, `audit_events` | Seeds all 5 roles; `UNIQUE(email)`; token family/generation tracking; `enforce_audit_immutability` (`BEFORE UPDATE OR DELETE` trigger on `audit_events`). |
| `002_financial_core.ts` | `customer_profiles`, `wallets`, `beneficiaries`, `journal_transactions`, `ledger_entries`, `holds`, `transfers` | Positive `amount_minor > 0` checks; `wallets_customer_no_overdraft_check` (`CUSTOMER` wallets cannot go `< 0` available); `enforce_ledger_immutability`; `enforce_posted_journal_immutability`; `enforce_journal_balance` (`DEFERRABLE INITIALLY DEFERRED` checking `>= 2` entries, single currency, `SUM(DEBIT) == SUM(CREDIT)`). |
| `003_payments_disputes_risk.ts` | `payment_intents`, `provider_events`, `refunds`, `disputes`, `dispute_events`, `reconciliation_runs`, `reconciliation_items`, `reconciliation_exceptions`, `risk_assessments`, `risk_alerts`, `statements`, `idempotency_records`, `outbox_events`, `notification_jobs` | `UNIQUE(provider_name, provider_event_id)` for atomic webhook deduplication; `UNIQUE(actor_id, idempotency_key)` for retry safety. |
| `004_system_accounts_and_hardening.ts` | Synthetic system actor + `SYSTEM_CLEARING`, `SYSTEM_FEE`, `SYSTEM_SUSPENSE` system control wallets (`wallet_type = 'SYSTEM'`) | Allows global zero-sum double-entry (`SYSTEM_CLEARING DEBIT -> CUSTOMER CREDIT`) on sandbox payment captures and refunds while preserving customer non-overdraft guarantees. |
| `005_security_and_ledger_hardening.ts` | Triggers & unique notification index | `enforce_ledger_entry_not_posted` (blocks late `INSERT` into an already `POSTED` journal); `enforce_dispute_event_immutability` (append-only `dispute_events`); `idx_notification_jobs_outbox_channel_unique` (`UNIQUE(outbox_event_id, channel)`). |

### Monetary Integrity Rules
1. **Zero Floating Point:** Monetary amounts are persisted as PostgreSQL `BIGINT` minor units (paise for `INR`, where `100` paise = `₹1.00`). String parsing/formatting in `packages/contracts/src/money.ts` uses `BigInt` integer math and rejects excess decimal digits instead of truncating.
2. **Append-Only Ledger & Compensations:** Historical `ledger_entries`, `POSTED` `journal_transactions`, `dispute_events`, and `audit_events` cannot be updated or deleted at the SQL layer. Mistakes and customer returns are posted strictly as new compensating `REFUND` or `REVERSAL` journals linked to the original transaction.
3. **Projection Parity Verification:** `wallets.ledger_balance_minor` and `wallets.available_balance_minor` update inside the same ACID transaction as ledger entries and holds, verifiable anytime via `GET /api/v1/ledger/reconcile/:walletId` and `GET /api/v1/ledger/invariant-check`.

---

## 5. Identity, Authentication, RBAC & Security Controls

### Role-Based Access Control (5 Roles)

| Role | Primary Capabilities | Restricted Boundaries |
|---|---|---|
| `CUSTOMER` | Own profile, wallets, beneficiaries, transfers (step-up), sandbox payment intents, recipient-return refunds, own statements & CSV export, raise disputes/comments. | Blocked from staff queues, ledger global checks, sending-side transfer pull refunds, and modifying other customers' records (`403` IDOR protection). |
| `SUPPORT_AGENT` | Customer directory read, view & comment/transition disputes (`UNDER_REVIEW`, etc.). | No direct ledger posting, reversals, reconciliation resolution, or role admin. |
| `OPERATIONS_ANALYST` | Operations dashboard, risk alerts assessment/resolution, reconciliation runs & exception resolution, view transfers/wallets/audits/metrics, ledger invariant check. | Cannot mutate user roles/status or freeze customer wallets. |
| `FINANCE_ADMIN` | All financial oversight, `POST /reversals`, `POST /refunds` on payments/transfers, wallet freeze/close (`PATCH /wallets/:id/status` with step-up), DLQ outbox replay. | Explicitly blocked from privilege escalation (`PATCH /admin/users/:id/roles` & `/status` return `403`). |
| `PLATFORM_ADMIN` | Platform config (`GET /admin/config`), user role & status administration (`PATCH /admin/users/:id/{roles,status}` with step-up; self/SYSTEM account mutations blocked), plus full ops visibility. | Audited on every role/status mutation with immediate session invalidation on suspension. |

### Token, Session, Step-Up & Defense-in-Depth Controls
- **Passwords & JWTs:** Passwords hashed via `bcrypt` cost factor `12`. Short-lived JWT access tokens (`15m`) are kept **only in memory** on the frontend (`frontend/src/lib/auth/auth-context.tsx`), never `localStorage`.
- **Rotating Refresh Tokens & Reuse Detection:** 64-byte CSPRNG opaque tokens stored as `HMAC-SHA256` keyed by `REFRESH_TOKEN_SECRET`, tracking `family_id` and `generation`. Presenting an already-used token immediately commits revocation of the entire token family and session plus a `REFRESH_TOKEN_REUSE_DETECTED` audit record before throwing `401`.
- **Cookie + CSRF Double-Submit:** Browsers receive `HttpOnly`, `SameSite=Lax` (`COOKIE_SECURE`, defaulting to `true` in production) refresh cookies alongside `fincore_csrf`; `POST /auth/refresh` requires matching `X-CSRF-Token` when cookie auth is used.
- **Step-Up & SIMULATED MFA:** High-risk mutations (`TRANSFER_CREATE`, `TRANSFER_CONFIRM`, `BENEFICIARY_MANAGE`, `REFUND_ISSUE`, `REVERSAL`, `WALLET_STATUS_CHANGE`, `ADMIN_ROLE_CHANGE`, `ADMIN_STATUS_CHANGE`) enforce `X-Step-Up-Token` (5m TTL) from password reauth (`POST /auth/step-up`) or row-locked **SIMULATED MFA** (`POST /auth/mfa/challenge` + `POST /auth/mfa/verify`, capped at 5 attempts).
- **Middleware & Headers:** `helmet()`, strict `WEB_ORIGIN` CORS, `1 MB` payload cap, `express-rate-limit` on `/auth`, sensitive mutations, and `/webhooks`, `X-Request-ID` correlation across logs/errors/FastAPI, Pino redaction of tokens/passwords/secrets, parameterized Knex queries with allowlisted sort columns, and CSV formula-injection neutralization (`'` prefix on leading `=`, `+`, `-`, `@`, `\t`, `\r`).

---

## 6. Core Backend Workflows & Service Boundaries

### Transfer Concurrency, Idempotency & State Machine

```mermaid
sequenceDiagram
    actor C as Customer
    participant API as Express API
    participant DB as PostgreSQL
    participant RISK as FastAPI Risk

    C->>API: POST /api/v1/transfers (Idempotency-Key + X-Step-Up-Token)
    API->>DB: Begin TX + pg_advisory_xact_lock(userId, key)
    alt Replay with same hash
        DB-->>API: Return cached 200 response
    else Reused key with modified payload
        DB-->>API: Reject 409 IDEMPOTENCY_KEY_REUSED
    else New request
        API->>DB: Lock wallets ORDER BY id ASC FOR UPDATE
        API->>DB: Verify ACTIVE customer wallets (non-SYSTEM) + limits + balance
        API->>DB: Post balanced DEBIT/CREDIT journal + update projection + audit + outbox
        API->>DB: Commit TX
        API--)RISK: Non-blocking POST /api/v1/assess (FAIL_OPEN in non-blocking mode)
        API-->>C: 201 Created Transfer
    end
```

Transfer states transition strictly via `backend/api/src/shared/state-machine.ts`:
`CREATED` / `PENDING_CONFIRMATION` (reserving an active hold on `available_balance_minor`) -> `PROCESSING` -> `COMPLETED` | `CANCELLED` | `FAILED`, and `COMPLETED` -> `PARTIALLY_REFUNDED` | `REFUNDED` | `REVERSED`.

### Payment Intents, Signed Webhooks, Outbox & Reconciliation
1. **Payment Intents & Sandbox Webhooks:** `POST /payment-intents` enforces `Idempotency-Key` and creates a sandbox order reference. Incoming `POST /webhooks/sandbox` captures raw HTTP bytes before JSON parsing, verifies `X-Webhook-Signature` (`t=...,v1=...`) in constant time (`crypto.timingSafeEqual`) with a 5-minute replay window, and deduplicates atomically via `INSERT INTO provider_events ... ON CONFLICT (provider_name, provider_event_id) DO NOTHING`.
   - `payment.captured`: Debits `SYSTEM_CLEARING` and credits the customer wallet atomically. Amount mismatches open an `AMOUNT_MISMATCH` `reconciliation_exceptions` row instead of corrupting the ledger.
   - `payment.failed` / `settlement.failed`: Transitions intent to `FAILED` (or records exception if conflict after capture) with **zero false credits**.
2. **Refunds & Reversals:** Both require `Idempotency-Key`, advisory locking, cumulative refundable amount checks, and `X-Step-Up-Token`. Customers may only initiate a transfer refund from the **destination wallet** (returning funds to sender), blocking sender-pull IDOR (`403`). Staff (`FINANCE_ADMIN` / `PLATFORM_ADMIN`) can issue payment-intent refunds or full transfer reversals (`POST /reversals`).
3. **Transactional Outbox & DLQ Replay:** Outbox dispatcher (`backend/api/src/infrastructure/queue/outbox-dispatcher.ts`) claims `PENDING` events via `FOR UPDATE SKIP LOCKED`, dispatches via BullMQ/Redis or direct DB fallback (`notification_jobs` enforcing per-channel idempotency), uses bounded exponential backoff + jitter up to 5 attempts, and exposes failed dead-letter inspection + safe replay (`GET /admin/outbox/failed`, `POST /admin/outbox/:id/replay` using unique per-generation `jobId`).
4. **Disputes & Reconciliation:** Customers open disputes; Support/Operations append immutable `dispute_events` timeline updates. Reconciliation runs match sandbox settlement records against internal intents, classifying `MATCHED`, `MISSING_INTERNAL`, `MISSING_PROVIDER`, `AMOUNT_MISMATCH`, `DUPLICATE`, or `UNKNOWN`.

---

## 7. FastAPI Risk Analytics & Decimal Calculations

`backend/risk/` runs independently on port `8000` (internal network in Compose), secured by `X-Service-Token` verified with `hmac.compare_digest` (returning `401` on missing/invalid headers), `X-Request-ID` propagation, structured JSON logging, and a global `ValueError -> 400` handler:

- **Financial `Decimal` Endpoints (`backend/risk/app/domain/calculations.py`):**
  - `POST /api/v1/calculate/fee`: Percentage + fixed fee with min/max clamping and currency-specific rounding (`ROUND_HALF_EVEN` for `INR`).
  - `POST /api/v1/calculate/interest`: Simple/periodic minor-unit interest calculations.
  - `POST /api/v1/calculate/pro-rata`: Largest-remainder (Hamilton) allocation ensuring `sum(allocations) == total_minor` with zero penny loss.
  - `POST /api/v1/calculate/statement-summary`: Mixed-currency-guarded opening/credits/debits/closing summary.
  - `POST /api/v1/calculate/reconciliation`: `Decimal`-exact reconciliation batch variance & match breakdown.
- **Risk Rule Engine (`POST /api/v1/assess`, `GET /api/v1/rules`):** Evaluates `RULE_001`–`RULE_007` (high transfer amount, rolling 24h velocity count/volume, repeated recent failures, newly added beneficiary + high amount, rapid beneficiary churn, deviation from customer historical baseline). Scores clamp `0`–`100` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`) and explicitly carry a disclaimer: **decision support only, never proof of fraud**.
- **Timeout & Fallback Policy (`ASSUMPTIONS.md` A10):** Express enforces a `3,000 ms` `AbortController` timeout: `FAIL_OPEN` logs fallback metrics and returns `score: 0` on non-blocking transfer scoring, whereas explicit admin/analyst `FAIL_CLOSED` calls surface `502 RISK_SERVICE_ERROR` or `503 RISK_SERVICE_UNAVAILABLE`.

---

## 8. Next.js App Router Frontend

Located in `frontend/src/`, built with responsive Tailwind CSS, React Query, Lucide icons, and accessible UI primitives (`Button`, `Card`, `Badge`, `AlertBanner`, `EmptyState`, `StepUpDialog` with `Escape`/tab keyboard handling, `AppShell` with skip-to-content link and `allowedRoles` guards):

- **Public Routes:** `/` (landing), `/login` (with one-click synthetic role test buttons in dev), `/register`.
- **Customer Portal Routes:**
  - `/dashboard`: **SIMULATED AVAILABLE BALANCE** / ledger balance summary, active wallets, recent transfers, quick actions.
  - `/wallets`: Create simulated INR wallet, inspect wallet balances & immutable ledger entry credit/debit history.
  - `/beneficiaries`: Add/edit/deactivate customer beneficiaries (step-up gated, excludes `SYSTEM_*` accounts).
  - `/transfers`: Initiate instant or held two-step transfers (`Idempotency-Key` + `StepUpDialog`), confirm or cancel pending transfers.
  - `/payments`: Create sandbox top-up payment intent and emit signed sandbox webhooks (`payment.captured`, `payment.failed`, `settlement.failed`).
  - `/statements`: Generate deterministic period statement snapshot and stream sanitized CSV download (`X-CSRF-Token` / auto token refresh supported).
  - `/disputes`: Raise transaction dispute and review/append timeline events.
  - `/profile`: Inspect/update synthetic customer profile fields and revoke active sessions.
- **Operations / Finance / Admin Routes:**
  - `/operations`: Pending queues, open dispute/risk/recon counters, global double-entry ledger parity check (`SUM DEBITS == SUM CREDITS`), and step-up-gated compensating refund/reversal execution.
  - `/risk-alerts`: Run on-demand transaction risk assessments and investigate/resolve `OPEN` alerts.
  - `/reconciliation`: Trigger settlement batch runs against synthetic provider records and resolve exceptions.
  - `/admin`: Search immutable audit logs, manage user roles & status (`PLATFORM_ADMIN` + step-up), freeze/close wallets, inspect safe config, and replay failed DLQ outbox events.

---

## 9. REST API Reference & Contracts

- **Authoritative Spec:** `docs/openapi.yaml` (OpenAPI 3.1.0, `59` paths, served live at `GET /api/v1/openapi.yaml`).
- **Postman Collection:** `docs/fincore.postman_collection.json` (`7` domain folders with synthetic variable captures and status assertions).
- **Contract Guide:** `docs/API_CONTRACTS.md` (standard `{ data, meta }` / `{ error: { code, message, details, requestId } }` envelopes, pagination `page`/`pageSize` capped at `100`, allowlisted sort columns, canonical error codes `VALIDATION_ERROR`, `STEP_UP_REQUIRED`, `IDEMPOTENCY_KEY_REUSED`, `INSUFFICIENT_FUNDS`, `RISK_SERVICE_ERROR`, `RISK_SERVICE_UNAVAILABLE`, `MISSING_RAW_BODY`).

| Route Prefix | Implemented Endpoints |
|---|---|
| `/api/v1/health`, `/openapi.yaml`, `/metrics` | `GET /health/live`, `GET /health/ready`, `GET /openapi.yaml`, `GET /metrics` (staff) |
| `/api/v1/auth` | `POST /register`, `/login`, `/refresh`, `/logout`, `/step-up`, `/mfa/challenge`, `/mfa/verify`, `GET /me`, `GET /sessions`, `DELETE /sessions/:id` |
| `/api/v1/customers` | `GET /me`, `PATCH /me`, `GET /` (staff), `GET /:id` (owner/staff) |
| `/api/v1/wallets` | `POST /`, `GET /`, `GET /:id`, `GET /:id/balance`, `GET /:id/transactions`, `PATCH /:id/status` |
| `/api/v1/beneficiaries` | `POST /`, `GET /`, `PATCH /:id`, `DELETE /:id` |
| `/api/v1/transfers` | `POST /`, `POST /:id/confirm`, `POST /:id/cancel`, `GET /`, `GET /:id` |
| `/api/v1/payment-intents`, `/webhooks` | `POST /payment-intents`, `GET /payment-intents`, `GET /payment-intents/:id`, `POST /payment-intents/:id/simulate-webhook`, `POST /webhooks/sandbox` |
| `/api/v1/refunds`, `/reversals` | `POST /refunds`, `GET /refunds`, `GET /refunds/:id`, `POST /reversals` |
| `/api/v1/disputes` | `POST /`, `GET /`, `GET /:id`, `POST /:id/events` |
| `/api/v1/statements` | `POST /`, `GET /`, `GET /:id/export` |
| `/api/v1/reconciliation` | `POST /runs`, `GET /runs`, `GET /runs/:id`, `GET /exceptions`, `PATCH /exceptions/:id/resolve` |
| `/api/v1/risk`, `/operations`, `/ledger` | `GET /risk/alerts`, `PATCH /risk/alerts/:id`, `GET /risk/assessments/:id`, `POST /risk/assess`, `GET /operations/dashboard`, `GET /ledger/{invariant-check,journals/:id,reconcile/:walletId}` |
| `/api/v1/admin` | `GET /audit-events`, `GET /users`, `PATCH /users/:id/{roles,status}`, `GET /config`, `GET /outbox/failed`, `POST /outbox/:id/replay` |

---

## 10. Containerization, Reverse Proxy, Backup & CI/CD

### Containers, Networking & Nginx
- **`docker-compose.yml` (`fincore` stack):** Isolates `postgres`, `redis`, `worker`, and `risk` exclusively on private bridge network `fincore-internal` (`internal: true`); only `nginx`, `web`, and `api` attach to `fincore-public`. Sets explicit memory limits, healthchecks, `COOKIE_SECURE`, and `.env` injection.
- **Hardened Multi-Stage Images (`infra/docker/`):**
  - `api.Dockerfile` & `web.Dockerfile`: Build on `node:22-alpine` (`dev` -> `builder` -> `runner`), run `apk update && apk upgrade --no-cache`, strip unused runtime `npm`/`npx`/`corepack` binaries, copy `backend/api` / `frontend` standalone artifacts, run as non-root `USER fincore` under `tini`.
  - `risk.Dockerfile`: Multi-stage `python:3.13-slim` (`builder` installs `requirements.runtime.txt` into `/install`; `runner` runs `apt-get upgrade -y`, strips `pip*`/`setuptools*`/`wheel*`, runs as non-root `fincore`).
- **`infra/nginx/nginx.conf`:** Exposes `/`, `/api/`, `/nginx-health`, security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, HSTS template for TLS), and Nginx rate zones.

### Backup & Restore Scripts
- `infra/scripts/backup.sh`: Streams `pg_dump` through `gzip` directly into `openssl enc -aes-256-cbc -pbkdf2` using `BACKUP_PASSPHRASE` (never leaving unencrypted `.sql.gz` dumps on disk) alongside `.sha256` verification checksums (`chmod 600`).
- `infra/scripts/restore.sh`: Decrypts, restores into an isolated target database, and asserts SQL checks confirming zero unbalanced `POSTED` journals, zero negative `CUSTOMER` balances, and projection-vs-ledger parity.

### GitHub Actions Pipelines (`.github/workflows/`)
- **`ci.yml` (`FinCore CI Pipeline`):**
  1. `lint-typecheck-build`: `pnpm install --frozen-lockfile`, builds `@fincore/contracts`, lints/typechecks/builds API, lints/typechecks/tests/builds Next.js Web.
  2. `api-integration-tests`: Spins up `postgres:16-alpine` & `redis:7-alpine` service containers and executes full API unit/integration/concurrency/security suites.
  3. `python-risk-tests`: Runs Python 3.13 `pytest -v --cov=app` in `backend/risk/`.
  4. `docker-build-check`: Validates `docker compose config` and builds `api`, `web`, and `risk` Dockerfiles via Buildx.
- **`security.yml` (`FinCore Security Scans`):** Runs `pnpm audit --audit-level=high`, `pip-audit -r backend/risk/requirements.txt`, Gitleaks secret scanning over full Git history (`fetch-depth: 0`), and Trivy `CRITICAL,HIGH` container scans across `api`, `web`, and `risk` (`aquasecurity/trivy-action@v0.36.0`).
- **`deploy-staging.yml`:** Manual `workflow_dispatch` validating Compose deployment config for staging and gating production-like rollout via environment approval & rollback steps.

---

## 11. Local Setup, Seed Accounts & Verification Results

### Quick Start Commands

```bash
# 1. Configure environment variables (placeholders only — never commit .env)
cp .env.example .env

# 2. Install workspace dependencies & build shared contracts
pnpm install
pnpm --filter @fincore/contracts run build

# 3. Apply PostgreSQL migrations (001-005) and synthetic seed accounts
pnpm db:migrate
pnpm db:seed

# 4. Run services locally (with PostgreSQL & optional Redis running)
pnpm --filter @fincore/api run dev
uvicorn app.main:app --app-dir backend/risk --host 127.0.0.1 --port 8000 --reload
pnpm --filter @fincore/web run dev
```

### Synthetic Seeded Users (Password: `FinCore@2026!`)

| Role | Synthetic Email | Initial Simulated State |
|---|---|---|
| `CUSTOMER` | `customer1@fincore.test` | Primary INR wallet (`₹50,000.00` initial top-up minus `₹1,000.00` sample transfer = `₹49,000.00`) |
| `CUSTOMER` | `customer2@fincore.test` | Secondary INR wallet (`₹15,000.00` initial top-up + `₹1,000.00` transfer = `₹16,000.00`) |
| `SUPPORT_AGENT` | `support@fincore.test` | Support queue & dispute transitions |
| `OPERATIONS_ANALYST` | `analyst@fincore.test` | Operations console, risk alerts, reconciliation |
| `FINANCE_ADMIN` | `finance@fincore.test` | Refunds, reversals, wallet status control, DLQ replay |
| `PLATFORM_ADMIN` | `admin@fincore.test` | Role/user status admin, audit logs, safe config view |

### Latest Verified Checks (`99bf084` / `a9c4d25` / Local Stack)

- **Workspace Builds & Linting:**
  - `pnpm --filter @fincore/contracts run build` & `typecheck`: **0 errors**
  - `pnpm --filter @fincore/api run typecheck` (covering `src/` and `tests/`), `build`, & `eslint`: **0 errors** (`4` existing warnings)
  - `pnpm --filter @fincore/web run typecheck`, `next lint`, & `next build` (`Next.js 15.5.29`): **0 errors/warnings**, **18/18** routes built
- **Automated Test Suites:**
  - **Express API (`pnpm --filter @fincore/api run test`):** **11/11 files, 38/38 tests passed** (`97.47s` under `backend/api` against PostgreSQL 18.7; `test:coverage` previously recorded `62.29%` overall statement coverage) covering money precision, state machines, webhook HMAC/replay, DB deferred triggers, immutability triggers (`001`–`005`), 10-parallel double-spend & AB/BA deadlock tests, 5x concurrent webhook dedupe, RBAC/IDOR/MFA/CSRF/refresh-reuse revocation, live Risk HTTP proxy, DLQ replay, and Capstone incident recovery.
  - **Python Risk (`cd backend/risk && python -m pytest -v`):** **23/23 tests passed** (`99%` coverage recorded with `--cov=app`), including 10,000-evaluation Decimal/rule benchmark.
  - **Frontend Components (`pnpm --filter @fincore/web run test`):** **6/6 tests passed** (Vitest + React Testing Library).
  - **Playwright Chromium E2E (`frontend/tests/e2e/fincore.spec.ts`):** **2/2 tests passed** (`8.1s`) against live `frontend` + `backend/api` + `backend/risk` + PostgreSQL 18.7; responsive desktop (`1280x800`), mobile (`390x844`), and operations screenshots saved under `docs/evidence/`.
- **Security Audits & GitHub Actions (`https://github.com/pavan2002-veeraveni/fincore`):**
  - Local `pnpm audit --audit-level=high`: **No known vulnerabilities found**
  - Local `python -m pip_audit -r backend/risk/requirements.txt`: **No known vulnerabilities found**
  - GitHub Actions Run `45785655935` (**FinCore CI Pipeline** on `99bf084`): **4/4 jobs `success`** (`lint-typecheck-build`, `api-integration-tests` against `postgres:16-alpine` & `redis:7-alpine`, `python-risk-tests`, `docker-build-check`)
  - GitHub Actions Run `45785655847` (**FinCore Security Scans** on `99bf084`): **5/5 jobs `success`** (`JS & Python Dependency Vulnerability Audit`, `Gitleaks`, and `Trivy` scans across `api`, `web`, and `risk` container images).

### Disclosed Environmental Limitations
- Docker Engine and Redis server are not installed locally on the Windows host (local worker runs cleanly in direct DB fallback mode, while full multi-container Docker builds, Trivy container scans, PostgreSQL 16 + Redis 7 service containers ran cleanly on GitHub Actions Linux runners).
- Live Linux VM staging deployment with domain DNS + TLS (`certbot`), automated runtime OpenAPI schema contract validation, and live timed `backup.sh` → `restore.sh` drill execution on Linux remain external staging tasks beyond the local workstation and GitHub CI runners.

---

## 12. Mandatory Assessment Traceability (Assessments 01–15)

| # | Assessment | Detailed Report | Core Verification Highlight |
|---:|---|---|---|
| 01 | Financial Customer Frontend | [assessment-01.md](assessments/assessment-01.md) | 18 Next.js 15 routes, in-memory JWT, StepUpDialog, 6/6 Vitest, 2/2 Playwright E2E + responsive screenshots |
| 02 | Financial REST APIs | [assessment-02.md](assessments/assessment-02.md) | `/api/v1` modular Express API, `{ data, meta }` / `{ error }` envelopes, Zod 4 validation, 38/38 API tests |
| 03 | Double-Entry Ledger Database | [assessment-03.md](assessments/assessment-03.md) | Migrations `001`–`005`, deferred balance triggers, customer non-overdraft check, append-only SQL triggers |
| 04 | Identity & Authorization | [assessment-04.md](assessments/assessment-04.md) | 5 RBAC roles, IDOR isolation, HMAC refresh rotation & family revocation, CSRF double-submit, row-locked MFA |
| 05 | Python Financial Calculations | [assessment-05.md](assessments/assessment-05.md) | Exact `Decimal` math, `INR` banker's rounding, Hamilton pro-rata, reconciliation batch, 10k-eval benchmark |
| 06 | FastAPI Risk Analytics | [assessment-06.md](assessments/assessment-06.md) | Isolated `backend/risk` service, `X-Service-Token`, `RULE_001`–`RULE_007`, 3s timeout (`FAIL_OPEN` / `FAIL_CLOSED`) |
| 07 | Transfer Consistency Engine | [assessment-07.md](assessments/assessment-07.md) | Advisory idempotency locks, sorted-UUID `FOR UPDATE`, 10-parallel double-spend & deadlock-free tests |
| 08 | Payment & Notification Integrations | [assessment-08.md](assessments/assessment-08.md) | Sandbox adapter, raw-body HMAC webhook, unique inbox dedupe, outbox fallback & DLQ replay |
| 09 | Containerized Financial Stack | [assessment-09.md](assessments/assessment-09.md) | Multi-stage non-root Dockerfiles, private `fincore-internal` Compose network, Buildx CI build pass |
| 10 | Git & Change Governance | [assessment-10.md](assessments/assessment-10.md) | Conventional Commits on `main`, `v0.1.0` tag, PR security checklist, `.gitignore` hygiene (`0` `.env` tracked) |
| 11 | Secure Financial CI/CD | [assessment-11.md](assessments/assessment-11.md) | GitHub Actions CI (4/4 `success`) & Security Scans (5/5 `success` — Trivy, Gitleaks, `pnpm audit`, `pip-audit`) |
| 12 | Ledger & Payment Testing | [assessment-12.md](assessments/assessment-12.md) | Multi-tier automated verification: API (38), Python (23), Frontend (6), Playwright E2E (2) |
| 13 | Financial API Contracts | [assessment-13.md](assessments/assessment-13.md) | OpenAPI 3.1.0 (`59` paths served at `/api/v1/openapi.yaml`), 7-folder Postman collection, `API_CONTRACTS.md` |
| 14 | Secure Deployment & Recovery | [assessment-14.md](assessments/assessment-14.md) | Stream-encrypted `backup.sh`, ledger-invariant-checking `restore.sh`, `/health/*`, `/metrics`, runbooks |
| 15 | Financial Incident Simulation (Capstone) | [assessment-15.md](assessments/assessment-15.md) | Combined concurrent transfers + duplicate webhook + failed settlement + reversal preserving global balance |
