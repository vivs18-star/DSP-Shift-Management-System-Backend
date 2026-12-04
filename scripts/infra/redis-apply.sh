#!/usr/bin/env bash
# Provision ElastiCache Redis for one stage and write its REDIS_* keys into
# that stage's Secrets Manager JSON, then roll the ECS service (issue #1048).
#
# Usage:
#   scripts/infra/redis-apply.sh <testing|staging|production> [--plan] [--no-deploy]
#
# Env:
#   ECS_TASK_SG=sg-...   task security group, if the service has more than one
#   AUTO_APPROVE=1       skip the terraform apply prompt
#
# Rollout order is testing -> staging -> production. Run verify.sh for a stage
# before moving to the next one.
#
# Requires: terraform >= 1.5, aws CLI v2, jq, and credentials that can manage
# ElastiCache, EC2 security groups, Secrets Manager and ECS in us-west-2.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

STAGE="${1:-}"
shift || true
PLAN_ONLY=0
DEPLOY=1
for arg in "$@"; do
  case "${arg}" in
    --plan) PLAN_ONLY=1 ;;
    --no-deploy) DEPLOY=0 ;;
    *) die "Unknown option ${arg}" ;;
  esac
done

rg_stage "${STAGE}"
command -v terraform > /dev/null || die "terraform is not installed."
command -v jq > /dev/null || die "jq is not installed."

TASK_SG="${ECS_TASK_SG:-$(rg_task_security_group)}"
echo "🔐 Stage ${RG_STAGE}: ${RG_ECS_CLUSTER}/${RG_ECS_SERVICE}, task SG ${TASK_SG}"

cd "${RG_TF_DIR}"
terraform init -input=false > /dev/null
terraform workspace select "${RG_STAGE}" 2> /dev/null || terraform workspace new "${RG_STAGE}"

TF_ARGS=(-input=false -var-file="stages/${RG_STAGE}.tfvars" -var="ecs_task_security_group_id=${TASK_SG}")

if [ "${PLAN_ONLY}" = "1" ]; then
  terraform plan "${TF_ARGS[@]}"
  exit 0
fi

if [ "${AUTO_APPROVE:-0}" = "1" ]; then
  terraform apply -auto-approve "${TF_ARGS[@]}"
else
  terraform apply "${TF_ARGS[@]}"
fi

export REDIS_HOST REDIS_PORT REDIS_PASSWORD REDIS_KEY_PREFIX
REDIS_HOST="$(terraform output -raw redis_host)"
REDIS_PORT="$(terraform output -raw redis_port)"
REDIS_PASSWORD="$(terraform output -raw redis_password)"
REDIS_KEY_PREFIX="$(terraform output -raw redis_key_prefix)"

[ -n "${REDIS_HOST}" ] || die "Primary endpoint is empty; is cluster mode disabled?"
[ "${REDIS_PORT}" = "6379" ] || die "Unexpected port ${REDIS_PORT}."
[ "${REDIS_KEY_PREFIX}" = "${RG_KEY_PREFIX}" ] || die "Key prefix ${REDIS_KEY_PREFIX} does not match stage ${RG_STAGE}."

echo "📝 Writing REDIS_* keys for ${REDIS_HOST}:${REDIS_PORT} into ${RG_SECRET_ID}..."
# REDIS_USER and REDIS_TLS_REJECT_UNAUTHORIZED are removed: no ACL user, and
# certificate verification stays on (the code default).
rg_merge_secret '
  . + {
    REDIS_HOST: env.REDIS_HOST,
    REDIS_PORT: env.REDIS_PORT,
    REDIS_PASSWORD: env.REDIS_PASSWORD,
    REDIS_TLS: "true",
    REDIS_KEY_PREFIX: env.REDIS_KEY_PREFIX
  }
  | del(.REDIS_USER, .REDIS_TLS_REJECT_UNAUTHORIZED)
'
unset REDIS_PASSWORD

if [ "${DEPLOY}" = "1" ]; then
  rg_force_deploy
  echo "➡️  Next: scripts/infra/verify.sh ${RG_STAGE}"
else
  echo "ℹ️  Skipped the ECS rollout. Tasks pick up the keys on their next start."
fi
