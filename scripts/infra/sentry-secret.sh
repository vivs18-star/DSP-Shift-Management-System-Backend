#!/usr/bin/env bash
# Add (or remove) the API Sentry DSN in one stage's Secrets Manager JSON
# (issue #1048). SENTRY_RELEASE / SENTRY_ENVIRONMENT are NOT stored here:
# .github/workflows/deploy-aws.yml writes them onto the task definition.
#
# Usage:
#   SENTRY_DSN='https://<key>@o<org>.ingest.us.sentry.io/<project>' \
#     scripts/infra/sentry-secret.sh <testing|staging|production> [--no-deploy]
#   scripts/infra/sentry-secret.sh <stage> --remove [--no-deploy]
#
# The DSN is read from the environment (never argv) so it does not land in
# shell history or `ps`. Use the rivergrand-api project DSN, not the frontend.
#
# Production is gated: set SENTRY_BAA_SIGNED=yes and SENTRY_TESTING_EVENT_REVIEWED=yes
# only after Sentry's BAA is signed and a testing event was checked for PHI.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

STAGE="${1:-}"
shift || true
REMOVE=0
DEPLOY=1
for arg in "$@"; do
  case "${arg}" in
    --remove) REMOVE=1 ;;
    --no-deploy) DEPLOY=0 ;;
    *) die "Unknown option ${arg}" ;;
  esac
done

rg_stage "${STAGE}"

if [ "${REMOVE}" = "1" ]; then
  echo "📝 Removing SENTRY_DSN from ${RG_SECRET_ID}..."
  rg_merge_secret 'del(.SENTRY_DSN)'
else
  [ -n "${SENTRY_DSN:-}" ] || die "Set SENTRY_DSN (the rivergrand-api project DSN) in the environment."
  [[ "${SENTRY_DSN}" =~ ^https://[^@[:space:]]+@[^/[:space:]]+/[0-9]+$ ]] \
    || die "SENTRY_DSN does not look like a Sentry DSN (https://<key>@<host>/<project-id>)."

  if [ "${RG_STAGE}" = "production" ]; then
    if [ "${SENTRY_BAA_SIGNED:-}" != "yes" ] || [ "${SENTRY_TESTING_EVENT_REVIEWED:-}" != "yes" ]; then
      die "Production Sentry stays dark until the BAA is signed and a testing event was reviewed. Set SENTRY_BAA_SIGNED=yes and SENTRY_TESTING_EVENT_REVIEWED=yes once both are true."
    fi
  fi

  export SENTRY_DSN
  echo "📝 Writing SENTRY_DSN into ${RG_SECRET_ID}..."
  rg_merge_secret '
    . + { SENTRY_DSN: env.SENTRY_DSN }
    | del(.SENTRY_RELEASE, .SENTRY_ENVIRONMENT)
  '
fi

if [ "${DEPLOY}" = "1" ]; then
  rg_force_deploy
else
  echo "ℹ️  Skipped the ECS rollout. Tasks pick up the change on their next start."
fi
