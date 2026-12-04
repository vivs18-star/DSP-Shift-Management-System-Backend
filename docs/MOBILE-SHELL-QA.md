# Mobile shell (iOS / Android) — auth, session & navigation

This API backs the Capacitor-based iOS and Android shell that wraps the web
client. The shell itself lives in the frontend repository; this document covers
the API contract it relies on and the device QA checklist for RG-MOB-04.

## API contract

### CORS

`resolveCorsOrigins()` (`src/config/app.config.ts`) builds the allowlist:

- every entry of `FRONTEND_BASE_URL` (comma-separated),
- the native WebView origins `capacitor://localhost`, `ionic://localhost`,
  `http://localhost`, `https://localhost`,
- any extra entries in `MOBILE_APP_ORIGINS` (comma-separated), e.g. a custom
  Capacitor `server.hostname`.

When `FRONTEND_BASE_URL` is unset (local development) every origin is allowed.

### Sign-in

`POST /api/auth/login` (and `POST /api/auth/verify-login-otp` when 2FA is on)
returns `{ token, refreshToken, user, permissions }`.

- `token` — access token (claim `token_type: "access"`, 24h). Send as
  `Authorization: Bearer <token>`; also used for the socket.io handshake.
- `refreshToken` — refresh token (claim `token_type: "refresh"`, 7 days).
  Store it in secure storage (iOS Keychain / Android Keystore, e.g.
  `@capacitor-community/secure-storage` or equivalent), never in
  `localStorage`. It is **rejected** as a bearer credential on every other
  endpoint and on the notification socket.
- `user.role.slug` and `permissions` (`{ [module]: { canView, canCreate,
  canEdit, canDelete } }`) drive role-based navigation exactly as on the web.
  `GET /api/auth/me/permissions` returns the same map fresh from the database;
  call it after a resume/refresh so navigation reflects permission changes.

### Session lifecycle

`POST /api/auth/refresh-token` with `{ "refreshToken": "<token>" }` returns
`{ token, refreshToken }`. The refresh token is **rotated** on every call —
replace the stored one with the new value.

| Event | Shell behavior |
| --- | --- |
| Cold start | Read refresh token from secure storage → call `refresh-token`. On success store both tokens and load `me/permissions`; on 401 clear storage and show sign-in. |
| Resume (app foregrounded) | If the access token is expired or close to expiry, call `refresh-token`; otherwise continue. |
| API returns 401 | Call `refresh-token` once and retry the request; if refresh also returns 401, clear storage and route to sign-in. |
| Session expiration | Refresh token older than 7 days, user deleted, or account inactive → `refresh-token` returns 401 → sign-in. |
| Sign-out | Delete both tokens from secure storage. |

### External links

Email links (set-password, time-card adjustment, DSP application invites,
checklist notifications) are `https://` URLs built from `FRONTEND_BASE_URL`.
The shell should register those hosts as iOS Universal Links / Android App
Links so they open inside the app when installed and fall back to the browser
otherwise. Links to third-party sites (documents, maps, help pages) should open
in the system browser / in-app browser (`@capacitor/browser`), not inside the
app WebView.

## Device QA checklist

Run on a **physical iPhone** and a **physical Android device**, against the
testing environment.

- [ ] Sign in with email + password (DSP, Admin, Family, Super Admin roles).
- [ ] Sign in with 2FA enabled (OTP email → `verify-login-otp`).
- [ ] Forgot password → OTP → reset → sign in.
- [ ] Cold start after force-quit restores the session without re-entering
      credentials.
- [ ] Resume after >24h in background renews the access token silently.
- [ ] Deactivate the user on the web admin → next resume/refresh signs out.
- [ ] Wait past the refresh window (or revoke) → app routes to sign-in.
- [ ] Navigation menu and visible actions per role match the web app.
- [ ] Permission change on the web is reflected after resume.
- [ ] Set-password / invite email link opens the app (or the browser when the
      app is not installed).
- [ ] Third-party links open in the system / in-app browser.
- [ ] Real-time notifications (socket) connect after sign-in and after refresh.
- [ ] Approved online workflows (clock-in/out, shift forms, messages,
      documents upload/download) complete on both platforms.
