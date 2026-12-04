#!/usr/bin/env bash
# Take a restorable copy of one stage's database before a release that changes
# it (issue #1282). Run by .github/workflows/backup.yml (workflow_dispatch) and
# usable by hand with the same AWS access.
#
# Usage:
#   scripts/infra/db-backup.sh [testing|staging|production]   # default: production
#
# The copy is a manual RDS snapshot of the stage's instance (production:
# rivergrand-db). The databases sit in private subnets of rivergrand-vpc, so a
# CI runner cannot reach them with pg_dump; a snapshot needs only the RDS API,
# is kept until someone deletes it (automated backups expire, manual snapshots
# do not), and restores with `aws rds restore-db-instance-from-db-snapshot`.
#
# The script waits until the snapshot is `available` and exits non-zero if it
# cannot be created, fails, or never becomes available, so the run fails when
# the copy fails. The snapshot id is written to $GITHUB_OUTPUT (`snapshot_id`)
# and $GITHUB_STEP_SUMMARY when those are set.
#
# Required IAM on the caller: rds:CreateDBSnapshot, rds:DescribeDBSnapshots,
# rds:DescribeDBInstances, rds:AddTagsToResource on the instance and on
# snapshot:rivergrand-*.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

STAGE="${1:-production}"
rg_stage "${STAGE}"

SHA="${GITHUB_SHA:-$(git -C "${RG_REPO_ROOT}" rev-parse HEAD 2>/dev/null || echo manual)}"
SHORT_SHA="$(echo "${SHA}" | tr -cd '[:alnum:]' | cut -c1-7 | tr '[:upper:]' '[:lower:]')"
[ -n "${SHORT_SHA}" ] || SHORT_SHA="manual"
STAMP="$(date -u +%Y%m%d-%H%M%S)"
SNAPSHOT_ID="${RG_DB_INSTANCE}-pre-release-${STAMP}-${SHORT_SHA}"

echo "🔎 Checking RDS instance ${RG_DB_INSTANCE} (${RG_STAGE})..."
STATUS=$(aws rds describe-db-instances \
  --db-instance-identifier "${RG_DB_INSTANCE}" \
  --query 'DBInstances[0].DBInstanceStatus' \
  --output text)
[ -n "${STATUS}" ] && [ "${STATUS}" != "None" ] \
  || die "RDS instance ${RG_DB_INSTANCE} not found."
echo "   status: ${STATUS}"

echo "📸 Creating snapshot ${SNAPSHOT_ID}..."
aws rds create-db-snapshot \
  --db-instance-identifier "${RG_DB_INSTANCE}" \
  --db-snapshot-identifier "${SNAPSHOT_ID}" \
  --tags \
    "Key=Project,Value=rivergrand" \
    "Key=Environment,Value=${RG_STAGE}" \
    "Key=Component,Value=api" \
    "Key=ManagedBy,Value=github-actions" \
    "Key=Purpose,Value=pre-release-backup" \
    "Key=GitSha,Value=${SHORT_SHA}" \
  --query 'DBSnapshot.DBSnapshotIdentifier' \
  --output text > /dev/null

echo "⏳ Waiting for ${SNAPSHOT_ID} to become available..."
# The CLI waiter polls every 30 s for 60 tries (30 min); repeat it so a large
# database gets up to 2 h before the run gives up.
ATTEMPTS=0
until aws rds wait db-snapshot-available --db-snapshot-identifier "${SNAPSHOT_ID}"; do
  ATTEMPTS=$((ATTEMPTS + 1))
  SNAP_STATUS=$(aws rds describe-db-snapshots \
    --db-snapshot-identifier "${SNAPSHOT_ID}" \
    --query 'DBSnapshots[0].Status' \
    --output text || echo unknown)
  case "${SNAP_STATUS}" in
    creating) ;;
    *) die "Snapshot ${SNAPSHOT_ID} is '${SNAP_STATUS}', not available. The backup failed." ;;
  esac
  [ "${ATTEMPTS}" -lt 4 ] || die "Snapshot ${SNAPSHOT_ID} is still creating after 2 h. The backup did not finish."
done

FINAL_STATUS=$(aws rds describe-db-snapshots \
  --db-snapshot-identifier "${SNAPSHOT_ID}" \
  --query 'DBSnapshots[0].Status' \
  --output text)
[ "${FINAL_STATUS}" = "available" ] \
  || die "Snapshot ${SNAPSHOT_ID} ended as '${FINAL_STATUS}'. The backup failed."

echo "✅ Backup ready: ${SNAPSHOT_ID}"
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "snapshot_id=${SNAPSHOT_ID}" >> "${GITHUB_OUTPUT}"
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Database backup"
    echo ""
    echo "- Stage: \`${RG_STAGE}\`"
    echo "- Instance: \`${RG_DB_INSTANCE}\`"
    echo "- Snapshot: \`${SNAPSHOT_ID}\`"
    echo "- Commit: \`${SHA}\`"
  } >> "${GITHUB_STEP_SUMMARY}"
fi
