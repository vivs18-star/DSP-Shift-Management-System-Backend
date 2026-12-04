# Release checklist

Copy this checklist into the description of every release PR (promotion PR
into `staging` or `development-aws`, and every hotfix PR). A release is not
merged until every section is filled in.

```markdown
## Release checklist

**Release:** <train date or hotfix id>   **Environment:** testing / staging / production
**Release owner:** @<github-handle>      **Backup owner:** @<github-handle>

### 1. Scope and classification
| PR | Title | Type (backend only / web update / store build) |
| --- | --- | --- |
| #  |       |                                                |

Deployment path for this release (highest type wins):
- [ ] Backend only
- [ ] Hosted web update (no store build)
- [ ] Store build required — mobile version: <x.y.z> (build <n>)

### 2. Compatibility check
- [ ] `API_VERSION` in `src/common/constants/api-compatibility.ts` bumped if the API contract changed
- [ ] `docs/releases/COMPATIBILITY.md` matrix updated
- [ ] `GET /api/health/compatibility?appVersion=<v>` checked for every native build still in the stores — results:
- [ ] No breaking change for supported builds, or `MIN_SUPPORTED_APP_VERSION` raised and a store build is live
- [ ] Database migrations are backward compatible with the previous backend release (rollback safe)

### 3. Test evidence
- [ ] CI green on the PR (unit + build): <link>
- [ ] e2e suite (`npm run test:e2e`): <link or output>
- [ ] Manual regression suite (web): <link to notes / screenshots>
- [ ] Manual regression suite (iOS + Android, if store build or web update): <link>

### 4. Deployment decision
- [ ] **GO** / **NO-GO** — decided by @<owner> on <date>
- Rollback plan: <previous task definition revision / previous web build / previous store build>
- [ ] Release notes written (`docs/releases/notes/mobile-<version>.md` for mobile releases)

### 5. Post-release
- [ ] Sentry checked 1 h and 24 h after deploy (no new crash / error spikes)
- [ ] Health check `GET /api/health` reports the expected `buildVersion` and `apiVersion`
```

## Regression suite

The same suite is used for web and mobile releases.

### Automated (this repo)

| Suite | Command | Covers |
| --- | --- | --- |
| Unit tests | `npm test` | Services, utils, compatibility policy |
| e2e: app boot | `npm run test:e2e -- app.e2e-spec` | Application boots and responds |
| e2e: admin time | `npm run test:e2e -- admin-time` | Admin time entry flows |
| e2e: DSP match | `npm run test:e2e -- dsp-match` | DSP matching |
| e2e: system config | `npm run test:e2e -- system-config-hierarchy` | Configuration hierarchy |
| e2e: admin client | `npm run test:e2e -- unity-admin-client` | Admin client management |

### Manual matrix (web, iOS, Android)

Run each row on web (latest Chrome + Safari), iOS (oldest supported and
latest OS) and Android (oldest supported and latest OS). Record pass/fail per
platform in the checklist's test evidence.

| # | Scenario |
| --- | --- |
| 1 | Log in, log out, password reset email |
| 2 | Session survives app background / resume and token refresh |
| 3 | Clock in / clock out, including geofence prompt and location permission |
| 4 | Shift list, shift detail, shift notes and summaries |
| 5 | File / photo upload and download (camera and gallery on mobile) |
| 6 | Chat: send, receive, attachments, push/real-time updates |
| 7 | Client checklist and background flows |
| 8 | Offline / poor network: error messaging and retry |
| 9 | Compatibility prompt: an old build sees "update required"; a build between minimum and latest sees "update available" |
| 10 | Web deploy mid-session: `X-App-Version` change triggers the reload prompt |
