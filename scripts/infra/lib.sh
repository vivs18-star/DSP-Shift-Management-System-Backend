#!/usr/bin/env bash
# Shared helpers for the Redis / Sentry infra scripts (issue #1048).
# Source this file; do not run it directly.
#
# Stage map. Production points at the LIVE service (rivergrand-api-service in
# the legacy rivergrand-cluster), the same target .github/workflows/deploy-aws.yml
# deploys `main` to. rivergrand-api-prod-service in rivergrand-cluster-production
# is an unused copy scaled to 0 (see .INFRASTRUCTURE.md, Known drift).

set -euo pipefail

export AWS_REGION="${AWS_REGION:-us-west-2}"
export AWS_DEFAULT_REGION="${AWS_REGION}"

RG_REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RG_TF_DIR="${RG_REPO_ROOT}/infra/redis"

die() {
  echo "❌ $*" >&2
  exit 1
}

# rg_stage <stage>: validates the stage and exports
#   RG_STAGE, RG_ECS_CLUSTER, RG_ECS_SERVICE, RG_SECRET_ID, RG_LOG_GROUP,
#   RG_KEY_PREFIX, RG_REPLICATION_GROUP_ID, RG_DB_INSTANCE
rg_stage() {
  local stage="${1:-}"
  case "${stage}" in
    testing)
      RG_ECS_CLUSTER="rivergrand-cluster-testing"
      RG_ECS_SERVICE="rivergrand-api-testing-service"
      RG_LOG_GROUP="/ecs/rivergrand-api-testing"
      RG_DB_INSTANCE="rivergrand-testing"
      ;;
    staging)
      RG_ECS_CLUSTER="rivergrand-cluster-staging"
      RG_ECS_SERVICE="rivergrand-api-staging-service"
      RG_LOG_GROUP="/ecs/rivergrand-api-staging"
      RG_DB_INSTANCE="rivergrand-staging"
      ;;
    production)
      RG_ECS_CLUSTER="${RG_PROD_ECS_CLUSTER:-rivergrand-cluster}"
      RG_ECS_SERVICE="${RG_PROD_ECS_SERVICE:-rivergrand-api-service}"
      RG_LOG_GROUP="/ecs/rivergrand-api"
      # Live production database (not the unused rivergrand-production copy;
      # see .INFRASTRUCTURE.md, Known drift).
      RG_DB_INSTANCE="${RG_PROD_DB_INSTANCE:-rivergrand-db}"
      ;;
    *)
      die "Unknown stage '${stage}'. Use testing, staging or production."
      ;;
  esac
  RG_STAGE="${stage}"
  RG_SECRET_ID="${stage}/rivergrand/secrets"
  RG_KEY_PREFIX="rg:${stage}:"
  RG_REPLICATION_GROUP_ID="rivergrand-redis-${stage}"
  export RG_STAGE RG_ECS_CLUSTER RG_ECS_SERVICE RG_SECRET_ID RG_LOG_GROUP \
    RG_KEY_PREFIX RG_REPLICATION_GROUP_ID RG_DB_INSTANCE
}

# rg_task_security_group: prints the security group attached to the stage's
# ECS service tasks (awsvpc network configuration).
rg_task_security_group() {
  local sgs
  sgs=$(aws ecs describe-services \
    --cluster "${RG_ECS_CLUSTER}" \
    --services "${RG_ECS_SERVICE}" \
    --query 'services[0].networkConfiguration.awsvpcConfiguration.securityGroups' \
    --output text)
  if [ -z "${sgs}" ] || [ "${sgs}" = "None" ]; then
    die "No awsvpc security group found on ${RG_ECS_CLUSTER}/${RG_ECS_SERVICE}."
  fi
  # shellcheck disable=SC2086
  set -- ${sgs}
  if [ "$#" -ne 1 ]; then
    die "Service ${RG_ECS_SERVICE} has $# security groups (${sgs}). Pass the task SG explicitly with ECS_TASK_SG=sg-..."
  fi
  echo "$1"
}

# rg_merge_secret <jq-filter>: reads the stage secret JSON, applies the jq
# filter (which may read values through env.*), and writes it back.
# Values never touch argv or stdout; the temp file is 0600 and removed on exit.
rg_merge_secret() {
  local filter="$1"
  local tmp
  umask 077
  tmp="$(mktemp)"
  # shellcheck disable=SC2064
  trap "rm -f '${tmp}'" EXIT

  aws secretsmanager get-secret-value \
    --secret-id "${RG_SECRET_ID}" \
    --query SecretString \
    --output text \
    | jq "${filter}" > "${tmp}"

  jq -e 'type == "object"' "${tmp}" > /dev/null || die "Merged secret is not a JSON object; nothing written."

  aws secretsmanager put-secret-value \
    --secret-id "${RG_SECRET_ID}" \
    --secret-string "file://${tmp}" \
    --query VersionId --output text > /dev/null

  rm -f "${tmp}"
  trap - EXIT
  echo "✅ Updated ${RG_SECRET_ID}"
}

# rg_force_deploy: rolls the stage's ECS service so tasks re-export the secret.
rg_force_deploy() {
  echo "🔁 Forcing a new deployment of ${RG_ECS_CLUSTER}/${RG_ECS_SERVICE}..."
  aws ecs update-service \
    --cluster "${RG_ECS_CLUSTER}" \
    --service "${RG_ECS_SERVICE}" \
    --force-new-deployment \
    --query 'service.serviceName' --output text > /dev/null
  aws ecs wait services-stable \
    --cluster "${RG_ECS_CLUSTER}" \
    --services "${RG_ECS_SERVICE}"
  echo "✅ ${RG_ECS_SERVICE} is stable."
}
