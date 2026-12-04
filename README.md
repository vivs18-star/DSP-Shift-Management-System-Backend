# RiverGrand API

NestJS backend for the RiverGrand nurse staffing platform. Provides RESTful endpoints for shift management, client/DSP management, RBAC, forms, workflows, notifications, and more.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Framework | NestJS 11 (Express) |
| Language | TypeScript 5.7 |
| Database | PostgreSQL (TypeORM 0.3) |
| Auth | JWT (Passport) |
| Docs | Swagger (available at `/api/docs`) |
| Logging | Winston + daily rotate |
| Runtime | Node.js 20 |
| Container | Docker (multi-stage, `dumb-init`) |
| CI/CD | GitHub Actions → AWS ECS Fargate |

## Prerequisites

- **Node.js** >= 20.19
- **PostgreSQL** >= 14
- **npm** >= 9

## Getting Started

```bash
# 1. Clone and install
git clone https://github.com/503cm/RiverGrandAPI.git
cd RiverGrandAPI
npm install

# 2. Configure environment
cp .env.example .env
# Fill in your local DB credentials, JWT secret, etc.

# 3. Run migrations
npm run migration:up

# 4. Seed initial data
npm run seed:run

# 5. Start in watch mode
npm run start:dev
```

The API runs at `http://localhost:3000` by default. Swagger docs are at `http://localhost:3000/api/docs`.

## Environment Variables

Copy `.env.example` and fill in the values. In AWS deployments, these come from the ECS task definition and Secrets Manager (see `DEPLOYMENT.md`).

| Variable | Description | Required |
|----------|-------------|----------|
| `DATABASE_URL` | Full Postgres connection string | No (individual DB_* vars used if absent) |
| `DB_HOST` | Database host | Yes |
| `DB_PORT` | Database port (default: `5432`) | Yes |
| `DB_NAME` | Database name | Yes |
| `DB_USER` | Database user | Yes |
| `DB_PASSWORD` | Database password | Yes |
| `PORT` | Server port (default: `3000`) | No |
| `JWT_SECRET` | JWT signing key | Yes |
| `JWT_EXPIRES_IN` | Token TTL (e.g. `1d`) | Yes |
| `SECRET_KEY` | General encryption key | Yes |
| `MAIL_PROVIDER` | Outbound mail transport: `smtp` (default) or `graph` | No |
| `MAIL_SENDER_NAME` | Display name on outbound mail (default: `Unity`) | No |
| `MAIL_SENDER_ADDRESS` | Designated sender mailbox (e.g. `noreply@503cm.com`) | Yes when `graph` |
| `SMTP_HOST` | SMTP server host | No |
| `SMTP_PORT` | SMTP server port | No |
| `SMTP_USER` | SMTP auth user | No |
| `SMTP_FROM` | From address for emails (SMTP) | No |
| `SMTP_PASSWORD` | SMTP auth password (Secrets Manager) | No |
| `GRAPH_TENANT_ID` | Entra tenant ID | Yes when `graph` |
| `GRAPH_CLIENT_ID` | Entra app registration (client) ID | Yes when `graph` |
| `GRAPH_CLIENT_CERT_PEM` | Certificate + private key PEM, raw or base64 (Secrets Manager) | Yes when `graph` (or secret) |
| `GRAPH_CLIENT_CERT_PASSWORD` | Passphrase for an encrypted private key (Secrets Manager) | No |
| `GRAPH_CLIENT_SECRET` | Fallback client secret if no certificate (Secrets Manager) | No |
| `FRONTEND_BASE_URL` | Frontend URL (used for CORS, email links) | Yes |
| `CORS_ORIGINS` | Extra comma-separated browser origins allowed by CORS. The deployment's own web origins (e.g. `https://testing.unitydsp.com` / `.org` on testing, picked by `APP_ENV` or `BRANCH_NAME`) are always allowed; preflights get `204` | No |
| `PRIVACY_POLICY_URL` | Public privacy policy URL served by `GET /api/public/app-config` and `GET /api/user/me` (default: `https://unitydsp.com/privacy`) | No |
| `VAPID_PUBLIC_KEY` | Web push VAPID public key | No |
| `VAPID_PRIVATE_KEY` | Web push VAPID private key | No |
| `VAPID_SUBJECT` | Web push VAPID subject (e.g. `mailto:`) | No |
| `LOG_DIR` | Custom log directory path | No |
| `AI_AUDIT_ENABLED` | `false` disables the weekly/monthly AI accuracy audit cron jobs (default: enabled) | No |
| `AI_AUDIT_EMAIL_ENABLED` | `false` disables the audit summary email (sent only when `SMTP_HOST` is set) | No |
| `AI_AUDIT_REPORT_RECIPIENTS` | Comma-separated audit email recipients (default: the org's active admins) | No |
| `OFFLINE_BUNDLE_TTL_SECONDS` | Lifetime of the mobile offline bundle (default `43200`, clamped 300–259200) | No |
| `SHIFT_SUMMARY_URL` | Base URL of the Python AI service | No |
| `SHIFT_SUMMARY_API_KEY` | Shared service key the Python AI service sends as `X-API-Key` | No |
| `AI_SERVER_PRINCIPAL_SIGNING_KEY` | HS256 key for short-lived AI Analytics principal tokens (see `docs/AI-ANALYTICS-AUTH.md`). Unset = no tokens minted, service tool calls rejected. Never reuse `JWT_SECRET`. | Yes for AI Analytics |
| `AI_SERVER_PRINCIPAL_TTL_SECONDS` | Principal token lifetime in seconds (default: `120`) | No |
| `TWILIO_ACCOUNT_SID` | Twilio account SID for workflow Text / Phone Call notifications | No |
| `TWILIO_AUTH_TOKEN` | Twilio auth token | No |
| `TWILIO_MESSAGING_SERVICE_SID` | Twilio messaging service used for SMS (preferred over `TWILIO_FROM_PHONE` for texts) | No |
| `TWILIO_FROM_PHONE` | Twilio phone number used for SMS and required for voice calls | No |

When the Twilio variables are missing, workflow Text and Phone Call deliveries are not attempted: each one is recorded in `workflow_notification_delivery_logs` with status `SKIPPED_NOT_CONFIGURED`, and Phone Call falls back to an in-app "phone follow-up" alert.

## NPM Scripts

### Development

| Script | Description |
|--------|-------------|
| `npm run start:dev` | Start in watch mode (auto-reload) |
| `npm run start:debug` | Start in debug mode with inspector |
| `npm run start` | Start without watch |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run lint` | Lint and auto-fix |
| `npm run format` | Format code with Prettier |

### Database

| Script | Description |
|--------|-------------|
| `npm run migration:up` | Run all pending migrations |
| `npm run migration:down` | Revert the last migration |
| `npm run migration:show` | List migrations and their status |
| `npm run migration:generate` | Auto-generate migration from entity changes |
| `npm run migration:create` | Create a blank migration file |
| `npm run schema:drop` | Drop the entire schema (destructive) |
| `npm run seed:run` | Run all seeders (upserts — safe to re-run) |

### Production (Docker only)

| Script | Description |
|--------|-------------|
| `npm run migration:up:prod` | Run migrations using compiled JS (no ts-node) |
| `npm run seed:run:prod` | Run seeders using compiled JS (no ts-node) |
| `npm run start:prod` | Start from compiled `dist/main.js` |

### Testing

| Script | Description |
|--------|-------------|
| `npm run test` | Run unit tests |
| `npm run test:watch` | Run tests in watch mode |
| `npm run test:cov` | Run tests with coverage |
| `npm run test:e2e` | Run end-to-end tests |

### Mobile field testing

The tester package for the mobile PWA (access instructions, workflow
checklist, DSP and Family test cases, known-issues register, defect report
template and coordinator guide) is in
[`docs/mobile-field-testing/`](docs/mobile-field-testing/README.md). The
current round is online only: assigned client details and emergency care plans
are not yet an approved offline feature.

### Code Generation

```bash
npm run resource:generate --name=yourModuleName
```

Generates a full NestJS resource (module, controller, service, DTOs, entity).

## Seeded Users

After running `npm run seed:run`, these accounts are available locally:

| Email | Password | Role |
|-------|----------|------|
| superadmin@503cm.com | SuperAdmin@123 | SUPERADMIN |
| admin@503cm.com | Admin@123 | ADMIN |
| dsp@503cm.com | DSP@1234 | DSP |

The seeder upserts — re-running it resets passwords to the above values.

### Login rate limit and CI/QA accounts

`POST /api/auth/login` allows 10 sign-ins a minute per client. On the
**testing** environment only (`APP_ENV=testing`, or `BRANCH_NAME=testing` when
`APP_ENV` is unset), accounts listed in `CI_QA_ACCOUNTS` skip that limit so
automated suites (mobile QA tour, web e2e) can sign in repeatedly. The list is
comma-separated, case-insensitive, with `*` as a wildcard; when empty, the
seeded users above and qa/ci/e2e/test/guardian addresses are used. Staging and
production always apply the limit. See `src/config/login-throttle.config.ts`.

## Project Structure

```
src/
├── common/           # Shared utilities, guards, interceptors, filters, decorators
├── config/           # TypeORM, mail, and app configuration
├── database/
│   ├── migrations/   # TypeORM migration files
│   └── seeder/       # Database seeders
├── modules/          # Feature modules (see below)
├── shared/           # Shared services (file upload, mail templates)
├── scripts/          # One-off operational scripts
├── app.module.ts     # Root module
└── main.ts           # Bootstrap entry point
```

### API Modules

| Module | Description |
|--------|-------------|
| `auth` | JWT authentication, login, password reset, change-password |
| `user` | User CRUD, profile management |
| `roles` | RBAC roles and permissions |
| `patient` | Client (patient) management |
| `visit` | Shift/visit lifecycle (create, clock-in, clock-out, submit) |
| `caregiver-patient` | DSP-to-client assignments |
| `care-coordinator` | Care coordinator management |
| `organization` | Multi-tenant organization setup |
| `org-user` | Organization-user associations |
| `dashboard` | Admin/DSP dashboard statistics |
| `form-template` | Form builder templates and versioning |
| `form-folder` | Nested folder organization for forms |
| `form-submission` | Form submission storage |
| `workflow` | Automated workflow engine (triggers, actions, schedules) |
| `notification` | Push notifications, in-app alerts |
| `reminders` | Scheduled reminders |
| `chat` | Real-time messaging (Socket.IO) |
| `tags` | Tagging system for users/clients |
| `shift-care-plan` | Per-shift care plan snapshots and checklists |
| `shift-evidence` | Shift documentation (notes, voice, images) |
| `files` | File upload and management |
| `bulk-import` | CSV import templates and bulk import of DSPs, care coordinators, clients and responsible parties (see `docs/BULK-IMPORT.md`) |
| `audit-logs` | Activity audit trail |
| `ai-audit` | Weekly/monthly audit of AI suggestion, validation-rule and workflow-bot accuracy against human decisions (`/api/ai-audit`) |
| `action-item` | Action center items |
| `human-review` | Human Review Queue: documentation, AI suggestions and validation results held for a person to approve, reject or escalate (`/api/human-review`) |
| `system-config` | System-wide configuration |
| `health` | Health check endpoint (`GET /api/health`; fields are in the envelope's `data`, e.g. `data.status: "ok"`) |
| `offline` | Mobile offline bundle for DSP/Family (`GET /api/offline/bundle`) — see `docs/MOBILE-OFFLINE-AND-RELEASE.md` |

## Documentation

| Document | Description |
|----------|-------------|
| [`DEPLOYMENT.md`](./DEPLOYMENT.md) | CI/CD and AWS deployment |
| [`docs/CLIENT-CHECKLIST-BACKGROUND-FLOW.md`](./docs/CLIENT-CHECKLIST-BACKGROUND-FLOW.md) | Client checklist background flow |
| [`docs/S3-FILE-STORAGE-FLOW.md`](./docs/S3-FILE-STORAGE-FLOW.md) | S3 file storage flow |
| [`docs/mobile-field-testing/`](./docs/mobile-field-testing/README.md) | Mobile field testing package (round 1, online-only): [access instructions](./docs/mobile-field-testing/ACCESS-INSTRUCTIONS.md), [workflow checklist](./docs/mobile-field-testing/WORKFLOW-CHECKLIST.md), [test cases](./docs/mobile-field-testing/TEST-CASES.md), [known issues register](./docs/mobile-field-testing/KNOWN-ISSUES.md), [defect report template](./docs/mobile-field-testing/DEFECT-REPORT-TEMPLATE.md), [coordinator guide](./docs/mobile-field-testing/COORDINATOR-GUIDE.md) |

## Docker

The API uses a multi-stage Docker build:

1. **Builder stage** — installs all deps, compiles TypeScript
2. **Runtime stage** — production deps only, includes AWS CLI and `dumb-init`

The `docker-entrypoint.sh` handles:
- Fetching secrets from AWS Secrets Manager
- Running database migrations once (`npm run migration:up:prod`, under a Postgres advisory lock), before PM2 starts any worker; a failed migration stops the container
- Starting the Node.js application under PM2 (seeders are not run on start)

```bash
# Build locally
docker build -t rivergrand-api .

# Run locally (provide env vars)
docker run -p 3000:3000 --env-file .env rivergrand-api
```

## Deployment

Deployments are automated via GitHub Actions. See `DEPLOYMENT.md` for full details.

| Branch | Environment | Deploys To |
|--------|------------|------------|
| `testing` | Testing | ECS Fargate (`rivergrand-cluster-testing` / `rivergrand-api-testing-service`) |
| `staging` | Staging | ECS Fargate (`rivergrand-cluster-staging` / `rivergrand-api-staging-service`) |
| `main` | Production | ECS Fargate (legacy `rivergrand-cluster` / `rivergrand-api-service`) |

**Promotion flow:** `testing` → `staging` → `main`

Any other branch does **not** deploy, and the container entrypoint refuses to start with an unknown `BRANCH_NAME`. Merge into `testing` to start the deployment chain.

### Key Points

- **Auth:** GitHub OIDC — no long-lived AWS keys in repo secrets
- **Secrets:** Pulled from AWS Secrets Manager at container startup
- **Migrations:** Run once on container start, before PM2 (compiled JS, not ts-node). A failure exits the container non-zero
- **Schema changes:** Always through migrations (`synchronize: false`)
- **API prefix:** All routes are under `/api`

## TypeORM Notes

- `synchronize` is **always `false`** — never enable it, even locally
- Schema changes require a migration: `npm run migration:generate`, review the output, then `npm run migration:up`
- Migrations use `SnakeNamingStrategy` — entity `firstName` maps to column `first_name`
- Connection pool defaults: `max=10`, connection timeout 10s, idle timeout 10s
