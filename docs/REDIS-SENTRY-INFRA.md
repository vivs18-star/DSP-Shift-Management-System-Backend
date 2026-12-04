# ElastiCache Redis and Sentry — testing, staging, production

Issue #1048. This is the AWS and GitHub configuration that the API Redis cache
(`ioredis`, fail-open) and the API / frontend Sentry clients expect. Application
code is not part of it.

Rollout order is **testing → staging → production**. Do not start the next
stage until `scripts/infra/verify.sh <stage>` and the manual Sentry checks pass
for the current one.

| Stage | ECS cluster / service (deploy target) | Secret | Log group | Redis group | Key prefix |
|-------|----------------------------------------|--------|-----------|-------------|------------|
| testing | `rivergrand-cluster-testing` / `rivergrand-api-testing-service` | `testing/rivergrand/secrets` | `/ecs/rivergrand-api-testing` | `rivergrand-redis-testing` | `rg:testing:` |
| staging | `rivergrand-cluster-staging` / `rivergrand-api-staging-service` | `staging/rivergrand/secrets` | `/ecs/rivergrand-api-staging` | `rivergrand-redis-staging` | `rg:staging:` |
| production | `rivergrand-cluster` / `rivergrand-api-service` | `production/rivergrand/secrets` | `/ecs/rivergrand-api` | `rivergrand-redis-production` | `rg:production:` |

Production uses the **live** service the deploy workflow targets for `main`
(see `.INFRASTRUCTURE.md`). `rivergrand-api-prod-service` in
`rivergrand-cluster-production` is an unused copy scaled to 0. If production is
ever cut over to it, run the scripts with
`RG_PROD_ECS_CLUSTER=rivergrand-cluster-production RG_PROD_ECS_SERVICE=rivergrand-api-prod-service`.
Both services must be in `vpc-0706c7402cae5f76c`.

## What is in the repo

| Path | Purpose |
|------|---------|
| `infra/redis/` | Terraform: subnet group, security group, `allkeys-lru` parameter group, auth token, replication group. One Terraform workspace per stage. |
| `infra/redis/stages/*.tfvars` | Per-stage size: testing 1 × `cache.t4g.micro`; staging primary + replica `cache.t4g.micro`; production primary + replica `cache.t4g.small`, Multi-AZ. |
| `scripts/infra/redis-apply.sh` | Resolves the stage's ECS task SG, runs `terraform apply`, merges the `REDIS_*` keys into the stage secret, forces a new ECS deployment. |
| `scripts/infra/sentry-secret.sh` | Merges the API `SENTRY_DSN` into the stage secret and forces a new deployment. Refuses production until the BAA gate is confirmed. |
| `scripts/infra/verify.sh` | Automated checks: secret keys, encryption / AUTH / cluster mode, SG ingress, private endpoint, Redis connect log, no HIPAA warning, no `*.map` in the frontend bucket. |

Prerequisites: Terraform ≥ 1.5, AWS CLI v2, `jq`, and credentials in
`us-west-2` that can manage ElastiCache, EC2 security groups, Secrets Manager
and ECS. The `rivergrand-gha-deploy` role used by CI cannot (it only has ECR,
ECS deploy and `PassRole`), so these scripts are run by someone with infra
access, e.g. `AWS_PROFILE=503cm-temp`. Run them with `bash` (or
`chmod +x scripts/infra/*.sh` once).

Terraform state contains the auth token. It is git-ignored and local by
default; keep it on an encrypted disk or move it to an encrypted S3 backend
before sharing it.

## 1. ElastiCache Redis

What Terraform creates per stage (`infra/redis/main.tf`):

- **Replication group** `rivergrand-redis-<stage>`: Redis OSS 7.x, cluster mode
  disabled (the client is one `ioredis` connection, not a cluster client),
  port `6379`, encryption in transit (`required`), encryption at rest, AUTH
  token, no snapshots (`snapshot_retention_limit = 0`; it is a cache).
- **Parameter group** (`redis7`) with `maxmemory-policy allkeys-lru`, the same
  as local `redis:7-alpine`.
- **Subnet group** with the private subnets of `vpc-0706c7402cae5f76c`
  (subnets that do not auto-assign public IPs; override with `subnet_ids`).
- **Security group** `rivergrand-redis-<stage>`: inbound TCP 6379 **only** from
  that stage's ECS task SG. No CIDR rules, no `0.0.0.0/0`, no bastion rule.
  An egress rule for 6379 to this group is added to the task SG
  (`manage_task_egress`, harmless when the task SG already allows all egress).
- **Auth token**: 64 random alphanumerics (within 16–128, never `@`, `"` or
  `/`, and safe in the entrypoint's `KEY=value` dump). It only goes to
  Terraform state and the stage secret; it is never printed.

Apply (testing first):

```bash
AWS_PROFILE=503cm-temp bash scripts/infra/redis-apply.sh testing --plan   # review
AWS_PROFILE=503cm-temp bash scripts/infra/redis-apply.sh testing          # apply + secret + redeploy
```

If the service has more than one security group, pass the task SG:
`ECS_TASK_SG=sg-... scripts/infra/redis-apply.sh testing`.

Keys the script writes into `<stage>/rivergrand/secrets` (existing keys are
kept):

| Key | Value |
|-----|-------|
| `REDIS_HOST` | primary endpoint hostname (not the reader endpoint, not a URL) |
| `REDIS_PORT` | `6379` |
| `REDIS_PASSWORD` | that cluster's auth token |
| `REDIS_TLS` | `true` |
| `REDIS_KEY_PREFIX` | `rg:<stage>:` (required: `NODE_ENV=production` in every stage, so the code default `rg:${NODE_ENV}:` would collide) |

`REDIS_USER` and `REDIS_TLS_REJECT_UNAUTHORIZED` are removed if present (no ACL
user; certificate verification stays on). `REDIS_PASSWORD` must never be put
in the task definition's plaintext `environment` block.

The script then runs `aws ecs update-service --force-new-deployment` and waits
for the service to be stable. `docker-entrypoint.sh` loads the whole secret on
start, so no image or task-definition change is needed. Redis is not added to
`GET /health`; the ECS HTTP health check stays as it is and Redis being down
must never fail a task.

Expected startup log:

```
Connected to Redis at <host>:6379 [TLS enabled, AUTH enabled]
```

A HIPAA warning about missing TLS or AUTH in staging or production means the
setup failed, even though the process boots.

To debug from the bastion, add a temporary ingress rule from the bastion SG in
the console and **remove it afterwards**; the next `terraform apply` also
reverts drift on the managed rules.

## 2. Sentry

Sentry stays SaaS. Do not run it on ECS. One org, two projects:

| Project | Used by | DSN goes to |
|---------|---------|-------------|
| `rivergrand-api` | API | `SENTRY_DSN` in each `<stage>/rivergrand/secrets` |
| `rivergrand-frontend` | frontend build | GitHub Actions secret `SENTRY_DSN` on `Altis-Software/UnitydspFrontend` |

Environments are `testing`, `staging`, `production`; the workflows send that
tag, so one DSN per project is enough.

### Project settings (both projects)

1. **Settings → Security & Privacy**: turn on *Data Scrubber*, *Use Default
   Scrubbers*, and *Prevent Storing of IP Addresses*. Add `password`, `token`,
   `jwt`, `secret`, `ssn`, `authorization`, `cookie` to *Additional Sensitive
   Fields*.
2. Sign Sentry's **BAA** at the org level before any production event is sent.

### API (AWS)

```bash
SENTRY_DSN='https://<key>@o<org>.ingest.us.sentry.io/<id>' \
  AWS_PROFILE=503cm-temp bash scripts/infra/sentry-secret.sh testing
```

Only `SENTRY_DSN` goes into Secrets Manager. `SENTRY_RELEASE` (git SHA) and
`SENTRY_ENVIRONMENT` (stage) are written onto the task definition by
`.github/workflows/deploy-aws.yml`; the script removes them from the secret if
they were added by hand. `src/instrument.ts` reads `SENTRY_DSN` before Nest
starts, from the variables the entrypoint loads from the secret.

Production is refused unless both gates are confirmed:

```bash
SENTRY_BAA_SIGNED=yes SENTRY_TESTING_EVENT_REVIEWED=yes SENTRY_DSN='...' \
  scripts/infra/sentry-secret.sh production
```

To turn Sentry off for a stage: `scripts/infra/sentry-secret.sh <stage> --remove`.

### Frontend (GitHub Actions, not AWS)

Repository secrets on **`Altis-Software/UnitydspFrontend`** (the API repo does
not need them):

```bash
gh secret set SENTRY_DSN        --repo Altis-Software/UnitydspFrontend   # frontend project DSN -> VITE_SENTRY_DSN
gh secret set SENTRY_AUTH_TOKEN --repo Altis-Software/UnitydspFrontend   # org auth token, scope project:releases
gh secret set SENTRY_ORG        --repo Altis-Software/UnitydspFrontend   # org slug
gh secret set SENTRY_PROJECT    --repo Altis-Software/UnitydspFrontend --body rivergrand-frontend
```

`VITE_SENTRY_ENVIRONMENT` and `VITE_SENTRY_RELEASE` are set by that repo's
`deploy-aws.yml` and are not secrets.

**Source maps.** Hidden source maps are built every time; the Sentry Vite
plugin deletes `dist/**/*.map` only when `SENTRY_AUTH_TOKEN` is set. Confirm
`SENTRY_AUTH_TOKEN` exists (`gh secret list --repo Altis-Software/UnitydspFrontend`)
**before** the first `feat/sentry` frontend deploy, then run
`FRONTEND_BUCKET=<testing bucket> scripts/infra/verify.sh testing` to confirm
no `.map` objects were published.

## 3. Verify

```bash
AWS_PROFILE=503cm-temp FRONTEND_BUCKET=<frontend bucket> scripts/infra/verify.sh testing
```

Automated (`verify.sh`): secret keys and prefix, TLS/at-rest/AUTH/cluster mode,
secret points at this stage's primary endpoint, SG ingress only from the
stage's task SG with no CIDR rules, endpoint resolves to a private IP (or not
at all from outside the VPC), the Redis connect log line, no HIPAA warning, no
`*.map` in the bucket.

Manual, per stage:

- [ ] Dashboard, roles, system config and the visit queue return the same data
      as before. Blocking 6379 (e.g. remove the ingress rule briefly) does not
      500 the API; reads come from Postgres and the log shows a throttled warning.
- [ ] Keys in Redis start with `rg:<stage>:` (`redis-cli --tls -a ... --scan --count 20` from a task or the bastion).
- [ ] An intentional API 500 shows in `rivergrand-api` with environment
      `<stage>` and release = that deploy's git SHA. A 400 does not. The event
      has no `Authorization` or cookie value.
- [ ] A frontend exception in the production build shows in
      `rivergrand-frontend` with the same release SHA; user context is id and
      role only.
- [ ] `GET /health` creates no Sentry events.
- [ ] Testing only, before production: review a testing event and confirm it
      has no names, notes, addresses or tokens.

Then repeat for staging, then production (production `SENTRY_DSN` only after
the BAA is signed and the testing event was reviewed).

## Rollback

- Sentry: `scripts/infra/sentry-secret.sh <stage> --remove`.
- Redis: remove the `REDIS_*` keys from the secret and force a deployment (the
  API falls back to `localhost:6379` and serves from Postgres), then
  `terraform -chdir=infra/redis workspace select <stage> && terraform -chdir=infra/redis destroy -var-file=stages/<stage>.tfvars -var=ecs_task_security_group_id=sg-...`.
