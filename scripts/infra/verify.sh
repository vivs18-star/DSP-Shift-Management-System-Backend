#!/usr/bin/env bash
# Post-deploy checks for Redis and Sentry on one stage (issue #1048).
#
# Usage:
#   scripts/infra/verify.sh <testing|staging|production>
#
# Env:
#   FRONTEND_BUCKET=<bucket>   also assert the frontend bucket has no *.map objects
#   SINCE_MINUTES=60           how far back to search the API CloudWatch logs
#
# Never prints secret values. Exits non-zero on the first failed check group.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

rg_stage "${1:-}"
SINCE_MINUTES="${SINCE_MINUTES:-60}"
FAILED=0

pass() { echo "  ✅ $*"; }
fail() { echo "  ❌ $*"; FAILED=1; }

echo "== ${RG_STAGE}: Secrets Manager (${RG_SECRET_ID})"
SECRET_JSON="$(aws secretsmanager get-secret-value --secret-id "${RG_SECRET_ID}" --query SecretString --output text)"
key() { jq -r --arg k "$1" '.[$k] // empty' <<< "${SECRET_JSON}"; }

REDIS_HOST="$(key REDIS_HOST)"
[ -n "${REDIS_HOST}" ] && [[ "${REDIS_HOST}" != *"://"* ]] && pass "REDIS_HOST is a hostname" || fail "REDIS_HOST missing or is a URL"
[[ "${REDIS_HOST}" != *"-ro."* ]] || fail "REDIS_HOST is the reader endpoint; use the primary endpoint"
[ "$(key REDIS_PORT)" = "6379" ] && pass "REDIS_PORT=6379" || fail "REDIS_PORT is not 6379"
[ "$(key REDIS_TLS)" = "true" ] && pass "REDIS_TLS=true" || fail "REDIS_TLS is not true"
PW_LEN="$(key REDIS_PASSWORD | tr -d '\n' | wc -c | tr -d ' ')"
[ "${PW_LEN}" -ge 16 ] && [ "${PW_LEN}" -le 128 ] && pass "REDIS_PASSWORD set (${PW_LEN} chars)" || fail "REDIS_PASSWORD missing or not 16-128 chars"
[ "$(key REDIS_KEY_PREFIX)" = "${RG_KEY_PREFIX}" ] && pass "REDIS_KEY_PREFIX=${RG_KEY_PREFIX}" || fail "REDIS_KEY_PREFIX is not ${RG_KEY_PREFIX}"
[ -z "$(key REDIS_TLS_REJECT_UNAUTHORIZED)" ] && pass "REDIS_TLS_REJECT_UNAUTHORIZED not set" || fail "REDIS_TLS_REJECT_UNAUTHORIZED should be omitted"
if [ -n "$(key SENTRY_DSN)" ]; then
  pass "SENTRY_DSN set"
elif [ "${RG_STAGE}" = "production" ]; then
  echo "  ⚠️  SENTRY_DSN not set (expected until the BAA is signed and a testing event is reviewed)"
else
  fail "SENTRY_DSN not set"
fi
[ -z "$(key SENTRY_RELEASE)$(key SENTRY_ENVIRONMENT)" ] || fail "SENTRY_RELEASE / SENTRY_ENVIRONMENT belong on the task definition, not in the secret"
unset SECRET_JSON

echo "== ${RG_STAGE}: ElastiCache (${RG_REPLICATION_GROUP_ID})"
RG_JSON="$(aws elasticache describe-replication-groups --replication-group-id "${RG_REPLICATION_GROUP_ID}" --query 'ReplicationGroups[0]' --output json)"
[ "$(jq -r '.TransitEncryptionEnabled' <<< "${RG_JSON}")" = "true" ] && pass "encryption in transit" || fail "encryption in transit is off"
[ "$(jq -r '.TransitEncryptionMode // "required"' <<< "${RG_JSON}")" = "required" ] && pass "transit encryption mode required" || fail "transit encryption mode is not required"
[ "$(jq -r '.AtRestEncryptionEnabled' <<< "${RG_JSON}")" = "true" ] && pass "encryption at rest" || fail "encryption at rest is off"
[ "$(jq -r '.AuthTokenEnabled' <<< "${RG_JSON}")" = "true" ] && pass "AUTH token enabled" || fail "AUTH token is off"
[ "$(jq -r '.ClusterEnabled' <<< "${RG_JSON}")" = "false" ] && pass "cluster mode disabled" || fail "cluster mode is enabled"
PRIMARY="$(jq -r '.NodeGroups[0].PrimaryEndpoint.Address // empty' <<< "${RG_JSON}")"
[ "${PRIMARY}" = "${REDIS_HOST}" ] && pass "secret points at this stage's primary endpoint" || fail "REDIS_HOST does not match ${RG_REPLICATION_GROUP_ID} primary endpoint"

echo "== ${RG_STAGE}: network"
REDIS_SG="$(aws ec2 describe-security-groups --filters "Name=group-name,Values=${RG_REPLICATION_GROUP_ID}" --query 'SecurityGroups[0].GroupId' --output text)"
TASK_SG="${ECS_TASK_SG:-$(rg_task_security_group)}"
CIDR_RULES="$(aws ec2 describe-security-group-rules --filters "Name=group-id,Values=${REDIS_SG}" \
  --query 'SecurityGroupRules[?IsEgress==`false` && (CidrIpv4!=null || CidrIpv6!=null)] | length(@)' --output text)"
[ "${CIDR_RULES}" = "0" ] && pass "no CIDR ingress on ${REDIS_SG}" || fail "${REDIS_SG} has ${CIDR_RULES} CIDR ingress rule(s); only the ECS task SG is allowed"
SOURCES="$(aws ec2 describe-security-group-rules --filters "Name=group-id,Values=${REDIS_SG}" \
  --query 'SecurityGroupRules[?IsEgress==`false`].ReferencedGroupInfo.GroupId' --output text)"
[ "${SOURCES}" = "${TASK_SG}" ] && pass "ingress only from ${TASK_SG}" || fail "ingress sources are '${SOURCES}', expected only ${TASK_SG}"
if command -v getent > /dev/null && [ -n "${REDIS_HOST}" ]; then
  IPS="$(getent ahostsv4 "${REDIS_HOST}" | awk '{print $1}' | sort -u || true)"
  if [ -z "${IPS}" ]; then
    pass "endpoint does not resolve publicly from here"
  else
    for ip in ${IPS}; do
      [[ "${ip}" =~ ^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.) ]] && pass "endpoint resolves to private ${ip}" || fail "endpoint resolves to non-private ${ip}"
    done
  fi
fi

echo "== ${RG_STAGE}: API logs (${RG_LOG_GROUP}, last ${SINCE_MINUTES} min)"
START_MS="$(( ($(date +%s) - SINCE_MINUTES * 60) * 1000 ))"
logs_match() {
  aws logs filter-log-events --log-group-name "${RG_LOG_GROUP}" --start-time "${START_MS}" \
    --filter-pattern "$1" --query 'length(events)' --output text
}
CONNECTED="$(logs_match '"Connected to Redis at" "[TLS enabled, AUTH enabled]"')"
[ "${CONNECTED:-0}" != "0" ] && pass "found 'Connected to Redis at ...:6379 [TLS enabled, AUTH enabled]'" || fail "no 'Connected to Redis ... [TLS enabled, AUTH enabled]' log line"
HIPAA="$(logs_match '"HIPAA" "Redis"')"
[ "${HIPAA:-0}" = "0" ] && pass "no Redis HIPAA warning" || fail "Redis HIPAA warning logged (${HIPAA}x): TLS or AUTH is missing"

if [ -n "${FRONTEND_BUCKET:-}" ]; then
  echo "== ${RG_STAGE}: frontend bucket (${FRONTEND_BUCKET})"
  MAPS="$(aws s3api list-objects-v2 --bucket "${FRONTEND_BUCKET}" \
    --query 'length(Contents[?ends_with(Key, `.map`)] || `[]`)' --output text)"
  [ "${MAPS}" = "0" ] && pass "no *.map objects" || fail "${MAPS} *.map object(s) published; delete them and check SENTRY_AUTH_TOKEN on the frontend repo"
fi

echo
if [ "${FAILED}" = "0" ]; then
  echo "✅ ${RG_STAGE}: automated checks passed. Finish the manual Sentry checks in docs/REDIS-SENTRY-INFRA.md."
else
  echo "❌ ${RG_STAGE}: one or more checks failed."
  exit 1
fi
