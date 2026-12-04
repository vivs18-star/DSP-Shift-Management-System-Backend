# RG-MOB-01 — PWA & Mobile Functionality Audit

Issue: #955 (Phase 0, PWA audit and field-testing readiness).

The React PWA lives in a separate repository, so this repository holds only the
backend half of the audit. This document covers that half and is the place
where testers record results:

1. **Backend audit** (done here, with CI tests): the API contracts each
   critical mobile workflow depends on, checked against the code.
2. **Offline audit (backend side)**: what the API supports for offline use and
   what fails without a connection.
3. **On-device test script** for iOS Safari and Android Chrome. Testers run it
   and fill in the result tables. **These device passes have not been run yet**
   (see [Status](#status)).
4. **Findings**: defects, limitations and open questions, to be filed as
   separate issues instead of fixed under RG-MOB-01.

---

## Status

| Acceptance criterion | State | Where |
| --- | --- | --- |
| Critical DSP workflows exercised on iOS Safari and Android Chrome | **Open: needs a tester with devices** | §3.2, §3.4 |
| Family workflows exercised separately from DSP workflows | **Open: needs a tester with devices.** Backend routing is checked in CI | §3.3, §1.3 |
| Login, session persistence, permissions, role-based routing validated | **Backend done (CI).** Device check open | §1.1–§1.3, §3.1 |
| Defects, outdated screens and mobile limitations written down | **Backend findings recorded.** Screen findings open | §4 |
| Offline results recorded, including what fails with no connection | **Backend side recorded.** Device results open | §2, §3.5 |
| Agreed critical workflows pass QA | **Open** | §3 sign-off |

"Agreed critical workflows" means the following, using the seeded system roles
(SUPERADMIN, ADMIN, DSP, CARE_COORDINATOR, FAMILY, RESPONSIBLE_PARTY) as the
permission reference: login, session persistence, role-based routing, the DSP
dashboard, assigned clients, the shift lifecycle (clock-in, breaks,
clock-out), and the Family portal workflows.

---

## 1. Backend audit

### 1.1 Confirming the PWA is the current product

- Every HTTP response carries `X-App-Version`
  (`src/common/interceptors/app-version.interceptor.ts`). The deploy sets it to
  the git SHA, and CORS exposes it to the browser (`src/main.ts`).
- **Tester check:** in the installed PWA, open any API call in remote devtools
  (Safari Web Inspector for iOS, `chrome://inspect` for Android). Compare
  `X-App-Version` with the latest commit deployed to the same environment
  (testing/staging/production, see `DEPLOYMENT.md`). Write down the PWA build or
  commit shown in the app as well. If the PWA has no visible version, file that
  as a finding.
- CORS allows the `FRONTEND_BASE_URL` origins plus the Capacitor/Ionic WebView
  origins (`capacitor://localhost`, `ionic://localhost`, `http(s)://localhost`).
  A PWA served from an origin missing from `FRONTEND_BASE_URL` fails every call
  with a CORS error.

### 1.2 Login and session persistence

| Behaviour | Code | Test |
| --- | --- | --- |
| `POST /api/auth/login` (email, password, optional `org_id`) returns `token`, `refreshToken`, `user`, `permissions` | `auth.controller.ts`, `auth.service.ts#issueLoginResponse` | `auth.service.spec.ts` › mobile session persistence |
| With 2FA on, login returns `{ requiresOtp, challengeId }`. `POST /api/auth/verify-login-otp` finishes it | `auth.service.ts#startLoginOtpChallenge` | `auth.service.spec.ts` › OTP hardening |
| Access token lasts 24h and refresh token 7d (`JwtTokenService` defaults) | `jwt-token.service.ts` | n/a |
| `POST /api/auth/refresh-token` issues a new access token with the same role, org and `login_key`. The refresh token is **not rotated** | `auth.service.ts#refreshToken` | `auth.service.spec.ts` › refresh keeps role, org and login key |
| Refresh fails with 401 for expired/invalid tokens and for deleted or inactive accounts | `auth.service.ts#refreshToken`, `user.service.ts#assertUserEligibleForJwt` | `auth.service.spec.ts` › rejects…, ends the session… |
| `GET /api/auth/me/permissions` returns the current permission matrix from the DB and 401s inactive users | `auth.service.ts#getMyPermissions` | n/a |
| Rate limits: login 10/min, OTP 10/min, forgot/reset 5/min, other auth routes 30/min | `auth.controller.ts` | n/a |

What this means on a phone:

- A session lasts **at most 7 days from login**, however active the user is,
  because refresh does not rotate the refresh token. After that the DSP must log
  in again, even in the middle of a shift.
- Access tokens are checked without a DB lookup per request
  (`jwt.strategy.ts`). A deactivated user keeps API access until the access
  token expires (up to 24h), unless the PWA calls `me/permissions` or refresh
  first.
- Where the PWA keeps tokens (localStorage, IndexedDB, cookies) decides whether
  iOS evicts the session. See §4 (LIM-03).

### 1.3 Permissions and role-based routing

`JwtAuthGuard` → `RolesGuard` → `PermissionsGuard` run on every protected
controller.

- `RolesGuard` reads the role from the DB, not from the token, so a role change
  applies on the next request.
- RESPONSIBLE_PARTY may call every route FAMILY may call.
- Custom roles may call ADMIN routes. Fine-grained access comes from the RBAC
  matrix in `PermissionsGuard`.
- SUPERADMIN skips `PermissionsGuard`. Every other role, DSP included, needs a
  `role_permissions` row for the module and action.

Mobile routes and their allowed roles. CI checks these against the real
controller metadata in `src/common/guards/roles.guard.mobile-routing.spec.ts`:

| Workflow | Route | DSP | Family / RP | Admin |
| --- | --- | --- | --- | --- |
| DSP dashboard stats | `GET /api/visit/visit-statistics` | ✅ | ❌ | ✅ |
| Active shift on app open | `GET /api/visit/me/active` | ✅ | ❌ | ✅ |
| My shifts | `GET /api/visit` | ✅ (own only) | ❌ | ✅ (org) |
| Assigned clients | `GET /api/patient` | ✅ (assigned only) | ❌ | ✅ |
| Clock-in / clock-out / breaks | `POST /api/visit`, `PUT /api/visit/:id` | ✅ | RBAC only ⚠️ | ✅ |
| Geofence re-check | `POST /api/visit/:id/geofence-check` | ✅ | ❌ | ❌ |
| Offline upload | `POST /api/visit/bulk-upsert` | ✅ | RBAC only ⚠️ | ✅ |
| Offline download | `GET /api/visit/updated/:after` | ✅ | RBAC only ⚠️ | ✅ |
| Admin dashboard | `GET /api/dashboard/stats` | ❌ | RBAC only ⚠️ | ✅ |
| Family context / settings | `GET /api/family-portal/context`, `/portal-settings` | ❌ | ✅ | ❌ |
| Family current / previous shift notes | `GET /api/family-portal/shifts/current`, `/shifts/previous`, `/shifts/:visitId` | ❌ | ✅ | ❌ |
| Family report a note / issues | `POST /api/family-portal/report-note`, `GET /reported-issues` | ❌ | ✅ | ❌ |
| Chat | `/api/chat/*` | ✅ | ✅ | ✅ |
| Profile | `GET/PUT /api/user/me` | ✅ | ✅ (FAMILY slug) | ✅ |

⚠️ "RBAC only": `RolesGuard` lets Family-portal roles through ADMIN routes that
declare `@RequirePermission`, so only the role's permission matrix blocks them.
With the seeded Family matrix (WORK view only, MESSAGES view+create,
SUPPORT_TICKETS view+create) the shift-write and dashboard routes above are
denied. An admin who grants Family more permissions opens those routes as well.
See DEF-01.

The shift lifecycle is a single resource: clock-in, breaks and clock-out are
`POST /api/visit` / `PUT /api/visit/:id` with a `status` (`RUNNING` →
`COMPLETED`) and a `shiftLogs` JSON string of `START`, `LUNCH_START/END`,
`BREAK_START/END`, `ADMIN_START/END` and `END` events. The server builds
`visit_break_intervals` from those logs. A DSP may hold one open shift, or two
when an admin enables 1-to-2 care (`dsp-clock-in-gate.ts`).

---

## 2. Offline audit (backend side)

The API supports deferred sync but cannot help a device that has no
connection. Anything offline must be stored and queued by the PWA. This
repository cannot show whether the PWA has a service worker or an offline queue.
That is the main thing §3.5 checks.

What the API provides for offline use:

| Capability | Endpoint | Notes |
| --- | --- | --- |
| Upload shifts captured offline | `POST /api/visit/bulk-upsert` (multipart, indexed rows + photos) | Each row saves in its own transaction. Results are per row: `saved`, `rejected` (business rule, do not retry) or `failed` (server error, retry). Rejections are stored in `sync_rejections`. |
| Retry the same row without duplicates | `clientVisitId` (device UUID) on each row | Unique per DSP. A retry updates the row instead of inserting. A soft-deleted visit is never brought back. |
| Pull server-side changes | `GET /api/visit/updated/:after` (unix seconds) | Returns `modifiedVisits`, `deletedVisits` and a `syncedAt` watermark. |
| Offline care-plan, evidence and medical-visit rows | `POST /api/shift-care-plan-snapshot/bulk-upsert`, `/api/shift-evidence/bulk-upsert`, `/api/shift-medical-professional-visits/bulk-upsert` | Same pattern. |
| Offline clock-out landing on a completed shift | `visit.service.ts` | Hours and completion side effects run the same as online. |

What fails with no connection, whatever the PWA does:

- Login, OTP, password reset and token refresh. A session that expires
  offline (7-day refresh limit) cannot be renewed until the device is back
  online.
- Live geofence checks (`/visit/:id/geofence-check`) and the clock-in gate
  (open-shift limit, client hours, blackout times). These run when the queued
  row syncs, so a shift recorded offline can be **rejected later**. The DSP
  only learns about it after reconnecting.
- AI features: shift-note generation, rephrase, photo blur/blank detection, AI
  validation, help chat.
- Chat and real-time notifications (Socket.IO). Messages are not queued
  server-side for an offline sender.
- Family portal: every screen reads live data. Nothing in the API is built for
  offline Family use.
- Photo uploads: sent with the sync. Each file is limited to 10 MB.

---

## 3. On-device test script

Run every section on **both** devices. Use one test account per role in the
**testing** environment. Never use production client data.

| Field | iOS Safari | Android Chrome |
| --- | --- | --- |
| Device model / OS version | | |
| Browser version | | |
| Installed as PWA (Add to Home Screen)? | | |
| Environment URL | | |
| `X-App-Version` seen (§1.1) | | |
| PWA build/commit shown in app | | |
| Tester / date | | |

Result values: **Pass**, **Fail** (add a finding ID from §4), **Blocked**, **N/A**.

### 3.1 Login, session, routing (all roles)

| # | Step | Expected | iOS | Android |
| --- | --- | --- | --- | --- |
| L1 | Log in as DSP from the installed PWA | Lands on the DSP dashboard, not admin or Family screens | | |
| L2 | Log in as FAMILY | Lands on the Family portal with only the assigned client | | |
| L3 | Log in as ADMIN on the phone | Admin screens render usably, or an "admin is desktop-only" message (record which) | | |
| L4 | Wrong password 3× | Clear error. No lockout below the rate limit | | |
| L5 | 2FA account: log in, enter the emailed code | Signed in. A wrong code shows an error, and 5 wrong codes lock the account for 15 min | | |
| L6 | Fully close the PWA, reopen after 5 min | Still signed in | | |
| L7 | Leave the PWA in the background for 25h, reopen | Signed in silently (refresh) or a clean login screen. No blank or broken screen | | |
| L8 | Admin deactivates the DSP, DSP reopens the app | Signed out with a clear message within 24h. Write down how long it took | | |
| L9 | DSP opens a Family URL directly (and Family opens a DSP URL) | Redirected or "not allowed". No data shown | | |
| L10 | Log out, press back | No cached private screens shown | | |

### 3.2 DSP workflows

| # | Step | Expected | iOS | Android |
| --- | --- | --- | --- | --- |
| D1 | Dashboard loads | Today's stats match the server (`/visit/visit-statistics`) | | |
| D2 | Assigned clients list | Only clients assigned to this DSP | | |
| D3 | Open a client | Client details, care plan and documents available to DSPs | | |
| D4 | Clock in (allow location) | Shift shows RUNNING. GPS saved. Location prompt works | | |
| D5 | Clock in with location denied | Clear message. Write down whether clock-in is blocked or allowed | | |
| D6 | Clock in to a second client (1-to-2 off) | Refused with the open-shift message | | |
| D7 | Start / end lunch, start / end break | Timer and state are correct. Breaks show on the shift | | |
| D8 | Lock the phone for 10 min during the shift, then unlock | Shift still RUNNING. Timer correct | | |
| D9 | Add notes and a photo (camera and gallery) | Upload succeeds. Photo shown. Write down HEIC behaviour on iOS | | |
| D10 | Clock out with signature and attestation | COMPLETED. Hours deducted. Shift in history | | |
| D11 | Reopen the app after clock-out | No phantom running shift (`/visit/me/active` is empty) | | |
| D12 | Notifications (clock-out reminder, new message) | Write down what arrives with the app open, in the background, and closed | | |

### 3.3 Family workflows (separate pass, separate account)

| # | Step | Expected | iOS | Android |
| --- | --- | --- | --- | --- |
| F1 | Family home (`/family-portal/context`) | Assigned client and portal settings. Nothing from other clients | | |
| F2 | Current shift notes while a DSP is clocked in | Live shift shown if the org allows it | | |
| F3 | Previous shifts, with paging | List and detail open. Notes hidden if the org setting is off | | |
| F4 | Add a freeform note on a shift | Saved, and visible to the admin on that shift | | |
| F5 | Report an issue | Ticket created, and listed under reported issues | | |
| F6 | Chat with the DSP or admin | Messages send and arrive | | |
| F7 | Try a DSP action (e.g. open a clock-in URL) | Refused | | |
| F8 | Log in as RESPONSIBLE_PARTY | Same portal and limits as Family | | |

### 3.4 Mobile-specific checks

| # | Step | Expected | iOS | Android |
| --- | --- | --- | --- | --- |
| M1 | Install to home screen | App icon, name and splash are correct. Opens without the browser bar | | |
| M2 | Rotate the phone | Layout stays usable | | |
| M3 | Small screen (≤ 375 px wide) | No clipped buttons or horizontal scrolling on critical screens | | |
| M4 | Keyboard on forms | Fields are not hidden behind the keyboard | | |
| M5 | Pull-to-refresh / back gesture | No accidental logout or data loss | | |
| M6 | Deploy a new backend during a session | The app sees the `X-App-Version` change and reloads cleanly | | |
| M7 | Screens that look outdated or don't match the current design | List each under §4 as OUT-xx | | |

### 3.5 Offline behaviour

Turn on airplane mode at the stated point. Reconnect at the end of each row
unless the row says otherwise.

| # | Step | Expected (backend contract) | Actual: iOS | Actual: Android |
| --- | --- | --- | --- | --- |
| O1 | Cold-start the installed PWA offline | Write down: app shell loads, or a browser offline page | | |
| O2 | Open dashboard / clients offline | Write down whether cached data shows, and how stale it is | | |
| O3 | Clock in offline, reconnect | Queued. Synced once via `bulk-upsert`. No duplicate shift | | |
| O4 | Breaks and clock-out offline, reconnect | Synced. Breaks and hours correct | | |
| O5 | Whole shift offline with a photo, reconnect | Shift and photo synced | | |
| O6 | Offline shift the server rejects (e.g. a second open shift) | The DSP sees why after sync. Row not retried forever | | |
| O7 | Lose the connection mid-sync | Retry finishes without duplicates (`clientVisitId`) | | |
| O8 | Edit made on the server while the device is offline | Pulled on reconnect (`/visit/updated/:after`) | | |
| O9 | Log in offline | Fails with a clear offline message | | |
| O10 | Family portal offline | Write down what shows (no offline support expected) | | |
| O11 | Chat offline | Write down whether an unsent message is kept or lost | | |
| O12 | Force-close the app while offline sync is pending, reopen online | Queue survives and syncs | | |

### 3.6 Sign-off

| Workflow set | iOS Safari | Android Chrome | QA sign-off (name/date) |
| --- | --- | --- | --- |
| Login / session / routing (§3.1) | | | |
| DSP (§3.2) | | | |
| Family (§3.3) | | | |
| Mobile checks (§3.4) | | | |
| Offline (§3.5) | | | |

---

## 4. Findings

File each finding as its own issue and link it here. IDs: DEF = defect,
LIM = mobile limitation, OUT = outdated screen.

### Backend findings (from the code audit)

| ID | Finding | Impact | Suggested follow-up |
| --- | --- | --- | --- |
| DEF-01 | `RolesGuard` lets FAMILY/RESPONSIBLE_PARTY through every ADMIN route that has `@RequirePermission` (e.g. `POST /visit`, `GET /dashboard/stats`). Only the RBAC matrix stops them. | Granting Family more permissions in Roles & Permissions also opens shift-write and admin endpoints. Safe with the seeded matrix (CI test asserts the current behaviour). | Decide whether Family should ever reach admin routes. If not, add an explicit allow-list. |
| LIM-01 | Refresh tokens are not rotated and expire 7 days after login. | A DSP is logged out on day 7 even when active, possibly mid-shift or offline. | Rotate refresh tokens on use, or use a sliding expiry. |
| LIM-02 | The JWT strategy does not check user status per request. | A deactivated user keeps access for up to 24h (access-token lifetime). | Shorter access tokens, or a cached status check. |
| LIM-03 | Token storage is decided by the PWA. iOS Safari may clear script-writable storage for sites not opened for 7 days, and an installed PWA's storage is separate from Safari's. | Unexpected logouts and lost offline queues on iOS. | Check in §3.1 L7 and §3.5 O12. Document the PWA's storage choice. |
| LIM-04 | Clock-in rules (open-shift limit, hours, blackout, geofence) are only checked when an offline shift syncs. | Offline shifts can be rejected after the fact. | The PWA must show `rejected` sync results to the DSP (§3.5 O6). |
| LIM-05 | No push notification channel (no Web Push / VAPID / FCM in the backend). Notifications go over Socket.IO and email only. | No alerts when the PWA is closed, e.g. clock-out reminders. | Decide whether Web Push is needed for field use. |
| LIM-06 | `GET /visit` for a DSP returns every visit for that DSP, unpaginated. | Slow on phones for long-tenured DSPs. Large offline cache. | Paginate or date-limit the DSP list. |

### Device findings (filled in by testers)

| ID | Device / browser | Screen / step | Finding | Issue link |
| --- | --- | --- | --- | --- |
| | | | | |
