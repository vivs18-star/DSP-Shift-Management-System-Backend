# Database backup before a release

Guardian backs up the production database before it promotes any release that
changes it (a release with new files in `src/database/migrations/`). It does
that by running the project's backup workflow, `backup.yml`, and recording the
run before it promotes (issue #1282).

## What the backup is

`scripts/infra/db-backup.sh [stage]` (default `production`) takes a **manual
RDS snapshot** of the stage's instance:

| Stage | Instance |
| --- | --- |
| production | `rivergrand-db` (the live one, not `rivergrand-production`) |
| staging | `rivergrand-staging` |
| testing | `rivergrand-testing` |

The snapshot is named `<instance>-pre-release-<UTC yyyymmdd-hhmmss>-<sha7>` and
tagged `Purpose=pre-release-backup`. The databases live in private subnets of
`rivergrand-vpc`, so a GitHub runner cannot reach them with `pg_dump`; a
snapshot only needs the RDS API, is not expired by the automated-backup
retention window, and restores to a new instance in one command.

The script waits until the snapshot is `available` (up to 2 h) and exits
non-zero otherwise, so the run fails when the copy fails.

## The workflow

`.github/workflows/backup.yml` is CI configuration, so a project admin adds it
(the AI coders may not write under `.github/`). Its content:

```yaml
name: Back up production database

on:
  workflow_dispatch:
    inputs:
      stage:
        description: Database to back up
        type: choice
        options: [production, staging, testing]
        default: production

# One backup at a time per stage.
concurrency:
  group: db-backup-${{ inputs.stage || 'production' }}
  cancel-in-progress: false

env:
  AWS_REGION: us-west-2
  AWS_ROLE_ARN: arn:aws:iam::133458266866:role/rivergrand-gha-deploy

permissions:
  id-token: write
  contents: read

jobs:
  backup:
    name: Snapshot ${{ inputs.stage || 'production' }} database
    runs-on: ubuntu-latest
    timeout-minutes: 150
    steps:
      - name: Checkout
        uses: actions/checkout@v4

      - name: Configure AWS credentials (GitHub OIDC)
        uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ env.AWS_ROLE_ARN }}
          role-session-name: gha-rivergrand-backup-${{ github.run_id }}
          aws-region: ${{ env.AWS_REGION }}

      - name: Snapshot the database
        id: snapshot
        run: bash scripts/infra/db-backup.sh "${{ inputs.stage || 'production' }}"
```

The `rivergrand-gha-deploy` role needs `rds:DescribeDBInstances`,
`rds:CreateDBSnapshot`, `rds:DescribeDBSnapshots` and `rds:AddTagsToResource`
on `arn:aws:rds:us-west-2:133458266866:db:rivergrand-*` and
`arn:aws:rds:us-west-2:133458266866:snapshot:rivergrand-*`.

Then set the project's ship backup in Guardian:

```json
"backup": { "kind": "workflow", "workflow": "backup.yml" }
```

## Restore

Restore to a **new** instance, check it, then point the API at it (or rename):

```bash
aws rds describe-db-snapshots --region us-west-2 \
  --db-instance-identifier rivergrand-db --snapshot-type manual \
  --query 'reverse(sort_by(DBSnapshots,&SnapshotCreateTime))[:5].[DBSnapshotIdentifier,Status]'

aws rds restore-db-instance-from-db-snapshot --region us-west-2 \
  --db-instance-identifier rivergrand-db-restore \
  --db-snapshot-identifier <snapshot-id> \
  --db-subnet-group-name <subnet group of rivergrand-db> \
  --vpc-security-group-ids <security groups of rivergrand-db>

aws rds wait db-instance-available --region us-west-2 \
  --db-instance-identifier rivergrand-db-restore
```

Then set `DB_HOST` on the production task definition to the restored endpoint
and force a new ECS deployment (see [ROLLBACK-AND-HOTFIX.md](./ROLLBACK-AND-HOTFIX.md)).
Old snapshots are not cleaned up automatically yet; delete them with
`aws rds delete-db-snapshot` once a release has settled.
