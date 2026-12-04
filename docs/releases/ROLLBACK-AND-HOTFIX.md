# Rollback and hotfix procedures

## Decide: roll back or hotfix?

| Situation | Action |
| --- | --- |
| Backend regression, previous release is compatible | Roll back the backend |
| Web regression | Redeploy the previous web build |
| Mobile crash/regression fixable in the hosted web bundle | Hotfix as a web update |
| Mobile crash in native code | Halt the store rollout; ship a hotfix store build |
| Breaking API change reached clients | Roll back the backend first, then fix forward |

The release owner makes the call and records it in the release PR or the
incident issue.

## Backend rollback (ECS Fargate)

1. Find the previous task definition revision:
   ```bash
   AWS_PROFILE=503cm-temp aws ecs describe-services --region us-west-2 \
     --cluster rivergrand-cluster --services rivergrand-api-service \
     --query 'services[0].deployments'
   AWS_PROFILE=503cm-temp aws ecs list-task-definitions --region us-west-2 \
     --family-prefix <family> --sort DESC --max-items 5
   ```
2. Point the service back at it:
   ```bash
   AWS_PROFILE=503cm-temp aws ecs update-service --region us-west-2 \
     --cluster rivergrand-cluster --service rivergrand-api-service \
     --task-definition <family>:<previous-revision>
   ```
   (Use `rivergrand-api-testing` / `rivergrand-api-staging` for the other
   environments.)
3. Only if the release ran a migration that the old code cannot work with,
   revert it **once per migration** with `npm run migration:down` against the
   target database (check `npm run migration:show` first). Migrations should
   be written rollback safe so this step is rarely needed. If the data itself
   is damaged, restore the pre-release snapshot instead
   ([DATABASE-BACKUP.md](./DATABASE-BACKUP.md#restore)).
4. Verify `GET /api/health` shows the old `buildVersion`, and Sentry errors
   drop.
5. Revert the offending PR on `testing` and let it ride the promotion chain so
   the branches match production again.

## Web rollback

Redeploy the previous web build from the frontend pipeline (S3 sync of the
previous artefact + CloudFront invalidation). Clients pick it up on their next
reload via the `X-App-Version` check.

## Mobile rollback

Stores cannot un-ship a binary, so:

1. **Halt** the phased release (App Store Connect → pause phased release;
   Google Play → halt staged rollout).
2. If the hosted web bundle can work around the problem, ship that as a web
   update.
3. Otherwise ship a hotfix store build (below). If the broken build must be
   blocked, raise the minimum supported version once the fix is live:
   set `MOBILE_MIN_SUPPORTED_APP_VERSION=<fixed version>` (and
   `MOBILE_LATEST_APP_VERSION`) in the task definition / environment secret
   and force a new ECS deployment. This takes effect without a backend code
   change; later commit the same values to
   `src/common/constants/api-compatibility.ts` and the compatibility matrix.

## Hotfix procedure

1. Open an incident issue labelled `hotfix`, name the owner.
2. Branch from the production branch (`development-aws`), make the smallest
   possible fix, with a test.
3. Open the PR with the [release checklist](./RELEASE-CHECKLIST.md); the
   regression suite may be reduced to the affected scenarios plus login.
4. Promote through `testing` → `staging` → `development-aws` the same day;
   hotfixes skip the weekly train.
5. Mobile hotfix: bump the patch version and build number, request expedited
   review (App Store) if users are blocked, and use a 100 % rollout once
   verified.
6. Write release notes (`notes/mobile-<version>.md`) and merge the fix back
   into `development` / `testing` so it is not lost.
7. Post-incident: short write-up in the incident issue (cause, impact, fix,
   follow-ups).
