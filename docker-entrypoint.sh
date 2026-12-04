#!/bin/bash
set -e

echo "============================================"
echo "Starting container initialization..."
echo "============================================"

echo "📥 Resolving secret ID for branch: ${BRANCH_NAME}..."
case "${BRANCH_NAME}" in
  staging)
    SECRET_ID="staging/rivergrand/secrets"
    ;;
  testing)
    SECRET_ID="testing/rivergrand/secrets"
    ;;
  main)
    SECRET_ID="production/rivergrand/secrets"
    ;;
  *)
    # An unmapped branch used to start with an empty SECRET_ID and crash-loop
    # on the Secrets Manager call. Fail once, loudly, instead.
    echo "❌ Unknown BRANCH_NAME '${BRANCH_NAME}'. Expected one of: main, staging, testing." >&2
    exit 1
    ;;
esac

echo "📥 Fetching secrets from AWS Secrets Manager (${SECRET_ID})..."
# Entire JSON is exported below. File-storage keys (STORAGE_DRIVER, S3_BUCKET,
# AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION) must live in THIS
# per-env secret — not only in production/rivergrand/files-s3. See DEPLOYMENT.md.
SECRET_VALUE=$(aws secretsmanager get-secret-value \
  --region us-west-2 \
  --secret-id "${SECRET_ID}" \
  --query SecretString \
  --output text)

if [ -z "$SECRET_VALUE" ]; then
    echo "❌ Failed to fetch secrets from AWS Secrets Manager"
    exit 1
fi

echo "✅ Fetched secrets from AWS Secrets Manager"

# Export secrets into the process environment (inherited by pm2-runtime and
# its workers) instead of writing them to the app's .env file. Values are
# shell-quoted with jq's @sh, so a value containing spaces, quotes or newlines
# cannot break parsing or inject commands; keys that are not valid identifiers
# are skipped.
echo "📝 Exporting secrets into the process environment..."
EXPORTS=$(echo "$SECRET_VALUE" | jq -r '
  to_entries[]
  | select(.key | test("^[A-Za-z_][A-Za-z0-9_]*$"))
  | "[ -n \"${\(.key)+x}\" ] || export \(.key)=\(.value | if type == "string" then . else tojson end | @sh)"
')
eval "$EXPORTS"
unset EXPORTS SECRET_VALUE

# Do not leave a stale secrets file behind from an older image.
rm -f /app/.env

echo "✅ Environment variables loaded"
echo "============================================"
echo "Running migrations..."
echo "============================================"

cd /app

# HIGH-BUG-01: apply pending migrations exactly once per container, before PM2
# forks its workers. The runner holds a Postgres advisory lock so parallel ECS
# tasks do not race each other. Any failure exits non-zero (set -e plus the
# explicit check) so the task never boots against a stale schema.
if ! npm run --silent migration:up:prod; then
  echo "❌ Database migrations failed; refusing to start the server." >&2
  exit 1
fi
echo "✅ Migrations complete"

# Issue #1285: Guardian's QA logins. The testing deploy passes them as
# GUARDIAN_QA_ACCOUNTS (never on production); the script itself also refuses
# to run on production. A failure is a warning, not a reason to stop serving.
if [ -n "${GUARDIAN_QA_ACCOUNTS:-}" ]; then
  if [ "${BRANCH_NAME}" = "main" ] || [ "${APP_ENV:-}" = "production" ]; then
    echo "⚠️  GUARDIAN_QA_ACCOUNTS is set on production; ignoring it." >&2
  else
    echo "Seeding Guardian QA accounts..."
    if npm run --silent seed:guardian-qa:prod; then
      echo "✅ Guardian QA accounts seeded"
    else
      echo "⚠️  Guardian QA account seeding failed; starting anyway." >&2
    fi
  fi
fi
unset GUARDIAN_QA_ACCOUNTS

echo "============================================"
echo "Starting application..."
echo "============================================"

# Clean start via PM2 cluster mode
echo "Starting server in PM2 cluster mode..."

exec pm2-runtime start ecosystem.config.js
