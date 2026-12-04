# Deployment

This repo deploys the NestJS API to AWS ECS Fargate via GitHub Actions.
Three environments map to three branches:

| Branch      | Env name    | ECS service                       | Cluster                       | Public URL                          |
| ----------- | ----------- | --------------------------------- | ----------------------------- | ----------------------------------- |
| `testing`   | testing     | `rivergrand-api-testing-service`  | `rivergrand-cluster-testing`  | https://d3s6f1kpzg8u4o.cloudfront.net |
| `staging`   | staging     | `rivergrand-api-staging-service`  | `rivergrand-cluster-staging`  | https://d1yd32939ptc62.cloudfront.net |
| `main`      | production  | `rivergrand-api-service`          | `rivergrand-cluster` (legacy) | https://dbvaf7lu0v36y.cloudfront.net |

Promotion flow: `testing` → `staging` → `main`. A green `testing` deploy
fast-forwards `staging`; production (`main`) is promoted by hand after sign-off.
These three branches are the only ones `.github/workflows/deploy-aws.yml` and
`docker-entrypoint.sh` know about. A container started with any other
`BRANCH_NAME` exits at once with `Unknown BRANCH_NAME` instead of crash-looping
on an empty secret id.

> Note: live production still runs as `rivergrand-api-service` in the legacy
> `rivergrand-cluster`. `rivergrand-api-prod-service` in
> `rivergrand-cluster-production` is an unused copy scaled to 0 (see
> `.INFRASTRUCTURE.md`). The table above mirrors `deploy-aws.yml`; when one
> changes, change the other.

## Releases (web + mobile)

Releases follow the shared web/mobile process in
[`docs/releases/`](docs/releases/README.md): the weekly release train, the
[release checklist](docs/releases/RELEASE-CHECKLIST.md) required on every
promotion PR, the [compatibility matrix and web-update vs store-build
table](docs/releases/COMPATIBILITY.md), [monitoring](docs/releases/MONITORING.md)
and [rollback / hotfix steps](docs/releases/ROLLBACK-AND-HOTFIX.md).

Mobile builds check `GET /api/health/compatibility?appVersion=<x.y.z>`.
Optional env overrides for a forced upgrade without a code change:
`MOBILE_MIN_SUPPORTED_APP_VERSION`, `MOBILE_LATEST_APP_VERSION`.

## How auth works (no GitHub secrets needed)

We use **GitHub OIDC** to assume an AWS IAM role at deploy time. There are no
long-lived AWS access keys anywhere in repo Secrets. If a workflow on a
feature branch references `AWS_ACCESS_KEY_ID` or similar, it's stale — port
it over to the OIDC pattern in this branch's `deploy-aws.yml`.

The IAM role is `arn:aws:iam::133458266866:role/rivergrand-gha-deploy`. Its
trust policy is scoped to:

- `repo:503cm/RiverGrandAPI:*`
- `repo:503cm/RiverGrandFrontend:*`

It can:

- ECR push/pull on `rivergrand-api`
- ECS describe + register-task-definition + update-service
- iam:PassRole only for `ecsTaskExecutionRole`
- (frontend-side: S3 sync and CloudFront invalidate on the three frontend
  buckets/distributions)

## Runtime config: env vars and secrets

The workflow does **not** inject any env vars into the task definition. The
running task definition is the source of truth. To change runtime config,
register a new task-definition revision (via console or CLI) — don't add
`environment-variables:` to the workflow.

### Plaintext env (in the task definition `environment` block)

| Var                 | Where                                           |
| ------------------- | ----------------------------------------------- |
| `PORT`              | `3000`                                          |
| `NODE_ENV`          | `production`                                    |
| `DB_HOST`           | RDS endpoint                                    |
| `DB_PORT`           | `5432`                                          |
| `DB_USER`           | `rgadmin`                                       |
| `DB_NAME`           | `rivergrand`                                    |
| `JWT_EXPIRES_IN`    | `1d`                                            |
| `FRONTEND_BASE_URL` | per-env CloudFront URL (frontend distribution)  |

CORS also always allows the environment's own web origins (testing:
`https://testing.unitydsp.com`, `https://testing.unitydsp.org`; staging and
production likewise — see `ENVIRONMENT_WEB_ORIGINS` in
`src/config/cors.config.ts`), chosen by `APP_ENV` or the image's
`BRANCH_NAME`. Further origins go in an optional plaintext `CORS_ORIGINS`
(comma-separated) on the task definition.

The API's CloudFront distribution and the ALB must not answer CORS on the
API's behalf: forward the `Origin`, `Access-Control-Request-Method` and
`Access-Control-Request-Headers` request headers to the origin (or use an
origin request policy that includes them), allow the `OPTIONS` method, and
leave the `Access-Control-*` response headers untouched — on preflights
(`204`) and on error responses (`4xx`/`5xx`, e.g. a `404 Patient not found`
from `GET /api/patient/:id`) alike. If the cache varies on nothing it must at
least vary on `Origin`, otherwise one origin's `Access-Control-Allow-Origin`
is served to another and the browser blocks the request.

### Secrets (pulled from AWS Secrets Manager via the task `secrets` block)

Each env has its own Secrets Manager entry:

| Env        | Secret name                       |
| ---------- | --------------------------------- |
| testing    | `testing/rivergrand/secrets`      |
| staging    | `staging/rivergrand/secrets`      |
| production | `production/rivergrand/secrets`   |

Currently each secret JSON is dumped into the process env at boot
(`docker-entrypoint.sh`). Existing keys:

- `DATABASE_URL`
- `DB_PASSWORD`
- `JWT_SECRET`
- `SECRET_KEY`

`AI_SERVER_PRINCIPAL_SIGNING_KEY` (a random value of 32+ bytes, unique per
env, **never** the same as `JWT_SECRET`) must also be added to each env's
secret for AI Analytics tool calls to work. Without it the API fails closed
and rejects every service tool call. See `docs/AI-ANALYTICS-AUTH.md`.

File storage keys listed in **File storage (S3)** below **must also be in
each of those three secrets** before `STORAGE_DRIVER=s3` will work.

`GOOGLE_TRANSLATE_API_KEY` (a Google Cloud API key) must also be in each
env's secret for translation, speech-to-text, address suggestions and the DSP
training narration (`POST /api/training/tts`). The key's Google Cloud project
must have the **Cloud Text-to-Speech API** enabled (and the key, if
restricted, must allow it). Without the key, or when Google rejects it,
`POST /api/training/tts` answers `503` with `code`
`TRAINING_TTS_NOT_CONFIGURED` or `TRAINING_TTS_REJECTED` (plus a
`remediation` string naming the setting to fix) and the web app falls
back to the browser voice; the log line says which. After a rejection the API
retries Google after 5 minutes, or at once when the key changes. Empty `text`
is always a `400` and a missing token a `401`, whatever the key's state.
A `503 TRAINING_TTS_REJECTED` on an environment is therefore fixed in Google
Cloud (enable the Cloud Text-to-Speech API for that env's key), not in code.

`GET /api/health` answers `200` with the usual response envelope, so the
health fields are under `data`:
`{ "success": true, "message": "Success", "data": { "status": "ok", "timestamp", "uptime", "buildVersion", "apiVersion" } }`.
Checks should read `data.status`, not a top-level `status`.

To add or rotate a secret:

```bash
AWS_PROFILE=503cm-temp aws secretsmanager get-secret-value \
  --region us-west-2 --secret-id testing/rivergrand/secrets \
  --query SecretString --output text > /tmp/sec.json

# edit /tmp/sec.json...

AWS_PROFILE=503cm-temp aws secretsmanager put-secret-value \
  --region us-west-2 --secret-id testing/rivergrand/secrets \
  --secret-string file:///tmp/sec.json
```

Then **register a new task-definition revision** that adds the new key to
the `secrets:` block referencing the same ARN with the new key suffix
(`...:KEY_NAME::`), and update the service to that revision.

> If the task still uses `docker-entrypoint.sh` to fetch the whole secret
> JSON, new keys in that JSON are exported automatically on the next task
> start (`--force-new-deployment` is enough). The `secrets:` block step
> only applies when ECS injects keys one-by-one instead of the entrypoint dump.

## File storage (S3)

Private buckets (us-west-2, SSE-S3, versioning):

| Env        | Bucket                                          |
| ---------- | ----------------------------------------------- |
| testing    | `rivergrand-files-testing-133458266866`         |
| staging    | `rivergrand-files-staging-133458266866`         |
| production | `rivergrand-files-production-133458266866`      |

IAM user: `rivergrand-files-s3`. A copy of those credentials also lives in
Secrets Manager `production/rivergrand/files-s3`.

**Do not** put `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` only in
`production/rivergrand/files-s3` and assume testing/staging can read them.
Those task roles may not be allowed that secret.

`docker-entrypoint.sh` already dumps `<env>/rivergrand/secrets` into the
process environment. Put **all** of the following in **each** of
`testing/rivergrand/secrets`, `staging/rivergrand/secrets`, and
`production/rivergrand/secrets`:

| Key                     | Value                                                      |
| ----------------------- | ---------------------------------------------------------- |
| `STORAGE_DRIVER`        | `s3`                                                       |
| `AWS_ACCESS_KEY_ID`     | IAM user `rivergrand-files-s3`                             |
| `AWS_SECRET_ACCESS_KEY` | same IAM user                                              |
| `AWS_REGION`            | `us-west-2`                                                |
| `S3_BUCKET`             | **that env’s bucket only** (table above)                   |

Optional: `S3_SIGNED_URL_EXPIRES_IN` (seconds, default `900`).

The API can also accept `S3_BUCKET_TESTING`, `S3_BUCKET_STAGING`, and
`S3_BUCKET_PRODUCTION` (e.g. copied from `files-s3`) and pick one using
`BRANCH_NAME` when `S3_BUCKET` is unset. **The reliable path is one
`S3_BUCKET` per env secret** so testing/staging never depend on the
production `files-s3` secret.

This repo cannot write Secrets Manager. Someone with AWS access must add
the keys (same `get-secret-value` / `put-secret-value` flow as above), then
force a new ECS deployment so tasks boot with the updated JSON.

## Outbound email

`MAIL_PROVIDER` selects the transport. The sender address always comes from
configuration; callers cannot override it, and no personal mailbox should
ever be configured.

| Var                          | `smtp` | `graph` | Source          |
| ---------------------------- | ------ | ------- | --------------- |
| `MAIL_PROVIDER`              | `smtp` (default) | `graph` | task def env |
| `MAIL_SENDER_NAME`           | opt    | opt     | task def env    |
| `MAIL_SENDER_ADDRESS`        | fallback | **required** | task def env |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_FROM` | yes | – | task def env or secret |
| `SMTP_PASSWORD`              | yes    | –       | Secrets Manager |
| `GRAPH_TENANT_ID`            | –      | **required** | task def env |
| `GRAPH_CLIENT_ID`            | –      | **required** | task def env |
| `GRAPH_CLIENT_CERT_PEM`      | –      | **required** (or secret) | Secrets Manager |
| `GRAPH_CLIENT_CERT_PASSWORD` | –      | opt     | Secrets Manager |
| `GRAPH_CLIENT_SECRET`        | –      | fallback | Secrets Manager |

With `MAIL_PROVIDER=graph` the app fails at startup if the tenant, client,
sender mailbox, or a credential (certificate preferred, secret fallback) is
missing. Graph errors are logged with HTTP status and Graph error code only —
never the token, certificate or secret.

### Microsoft Graph setup (production)

Done by a tenant admin, outside this repo:

1. **Create the Entra app registration** (single tenant). Under *API
   permissions* add **Microsoft Graph → Application → `Mail.Send`** and grant
   admin consent.
2. **Upload a certificate** under *Certificates & secrets* (preferred over a
   client secret). Store the PEM containing the certificate **and** private key
   (raw, with `\n` escapes, or base64) as `GRAPH_CLIENT_CERT_PEM` in
   `<env>/rivergrand/secrets`; add `GRAPH_CLIENT_CERT_PASSWORD` if the key is
   encrypted.
3. **Restrict the app to one mailbox with Exchange Online Application RBAC**
   (Exchange Online PowerShell):

   ```powershell
   New-ServicePrincipal -AppId <GRAPH_CLIENT_ID> -ObjectId <enterprise-app-object-id> -DisplayName "Unity Mail Sender"
   New-ManagementScope -Name "Unity Sender Mailbox" `
     -RecipientRestrictionFilter "PrimarySmtpAddress -eq 'noreply@503cm.com'"
   New-ManagementRoleAssignment -App <GRAPH_CLIENT_ID> `
     -Role "Application Mail.Send" -CustomResourceScope "Unity Sender Mailbox"
   Test-ServicePrincipalAuthorization -Identity <GRAPH_CLIENT_ID> -Resource noreply@503cm.com
   ```

   Do **not** also grant tenant-wide `Mail.Send` consent beyond what the RBAC
   assignment needs; remove any unscoped Entra grant once RBAC is in place.
4. Set `MAIL_PROVIDER=graph`, `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID` and
   `MAIL_SENDER_ADDRESS` in the task definition (or the secret), then force a
   new deployment.

## Guardian QA accounts (testing only)

Guardian's QA tours sign in to testing with logins kept in the GitHub
Actions secret **`GDN_TESTING_QA_ACCOUNTS`**: a JSON array of
`{ "email", "password", "name", "role" }`.

- The deploy workflow passes it **only on the `testing` branch** as the
  container env var `GUARDIAN_QA_ACCOUNTS`; on staging and production the
  variable is removed from the task definition. The workflow log redacts it.
- `docker-entrypoint.sh` runs `npm run seed:guardian-qa:prod`
  (`src/scripts/seed-guardian-qa-accounts.ts`) right after the migrations,
  then unsets the variable before PM2 starts.
- Each account is upserted by email with bcrypt hashing: password set to the
  given one, status `ACTIVE`, activated, no forced password change, no 2FA
  (so no emailed code), and a membership in the `Default Organization`.
  `role` is a role slug or name (`ADMIN`, `DSP`, `Care Coordinator`, …); empty
  or unknown means `ADMIN`.
- It runs on every deploy (idempotent), refuses to run when `APP_ENV` is
  `production` or `BRANCH_NAME` is `main`, never logs a password, and a
  failure is logged as a warning without stopping the API.

## Known gaps

- **SMTP must be configured per env.** With `MAIL_PROVIDER=smtp`, code in
  `src/config/mail.config.ts` falls back to `smtp.example.com` if `SMTP_HOST`
  etc. aren't set, which silently breaks password-reset, user-invite, and
  email-alert flows. To fix:
  1. Add `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`
     to each env's Secrets Manager entry.
  2. Add corresponding entries to the `secrets:` block of each task
     definition.
  3. Register new task-def revisions and roll the services.
- The optional `TWILIO_*` vars in `.env.example` are read by workflow
  Text / Phone Call notifications; when unset those deliveries are logged
  as `SKIPPED_NOT_CONFIGURED`.
- **Redis and Sentry infra** (ElastiCache per stage, `REDIS_*` and
  `SENTRY_DSN` secret keys, frontend Sentry GitHub secrets) is provisioned
  with `infra/redis/` and `scripts/infra/`. See
  [docs/REDIS-SENTRY-INFRA.md](docs/REDIS-SENTRY-INFRA.md).

## What if a deploy fails?

1. Check the Actions tab for the run. Most failures fall into:
   - `docker build` errors → fix in code, re-push.
   - "Could not assume role" → trust policy or role-name drift.
   - "Service did not stabilize" → look at ECS task stop reason and
     CloudWatch logs at `/ecs/rivergrand-api-*`.
2. The previous task definition stays running until the new one stabilizes,
   so a failed deploy does not take the API down.

## Manual deploy (emergency)

```bash
# Build + push
AWS_PROFILE=503cm-temp aws ecr get-login-password --region us-west-2 \
  | docker login --username AWS --password-stdin \
    133458266866.dkr.ecr.us-west-2.amazonaws.com

docker build -t 133458266866.dkr.ecr.us-west-2.amazonaws.com/rivergrand-api:manual-$(git rev-parse --short HEAD) .
docker push 133458266866.dkr.ecr.us-west-2.amazonaws.com/rivergrand-api:manual-$(git rev-parse --short HEAD)

# Force a redeploy (uses the same task def, picks up :latest if you tagged it)
AWS_PROFILE=503cm-temp aws ecs update-service \
  --region us-west-2 \
  --cluster rivergrand-cluster-testing \
  --service rivergrand-api-testing-service \
  --force-new-deployment
```
