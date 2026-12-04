# Mobile apps (iOS / Android) — offline data and release process

Epic #954: package the existing React PWA as iOS and Android apps with
Capacitor, and give DSPs a meaningful offline feature: **assigned client
details and emergency care plans**. The admin console stays web-only. The first
audiences are **DSP** and **Family** (Family includes Designated
Representatives / `RESPONSIBLE_PARTY`).

This repository is the API. The Capacitor shell (native projects, icons,
splash screens, store metadata, the encrypted device cache) lives in the
React frontend repository. This document is the contract between the two.

## 1. Offline bundle API

```
GET /api/offline/bundle
Authorization: Bearer <access token>
```

- Roles: `DSP`, `FAMILY`, `RESPONSIBLE_PARTY` (via the Family role mapping in
  `RolesGuard`). Requires `WORK.canView`. Every other role gets `403`.
  The role is read from the database on each call, so a user who has been
  demoted or deactivated stops receiving data even with a valid token.
- Response headers: `Cache-Control: no-store, private`, `Pragma: no-cache`.
  Service workers and HTTP caches must not store this response. Only the
  app's encrypted store keeps it.

Response (`data`):

| Field | Meaning |
|-------|---------|
| `schemaVersion` | Payload shape version (currently `1`). If the app does not recognise it, the app throws away its cache and fetches again. |
| `generatedAt` / `expiresAt` | ISO timestamps. **The device must purge the bundle at `expiresAt`**, whether or not it is online. |
| `ttlSeconds` | `OFFLINE_BUNDLE_TTL_SECONDS`. The default is 12 hours. Values are clamped to 5 minutes–72 hours. |
| `version` | SHA-256 of the clients and plans content. If it has not changed, the cached copy is current. |
| `user` | `{ id, orgId, role }`. The app checks this matches the signed-in user before showing cached data. |
| `clients[]` | Assigned clients: name, phone, primary contact, address, county, status, `medicationSupportRequired`, `emergencyPlanIds`. Admin notes, hours, medication-support tokens and hashes are **never** included. The Unity Admin system client is left out. |
| `emergencyPlans[]` | Plans that apply to those clients: GLOBAL plans plus CLIENTS-scoped plans assigned to them. `clientIds` lists only the caller's own clients. FORM plans include the submission data and template schema. DOCUMENT plans include only `document.fileId` and the file name. |
| `cachePolicy` | The rules the device must follow (see below). |

Scoping:

- DSP / Family: `caregiver_patient` assignments.
- Designated Representative: `responsible_party_patient` links.
- Every result is limited to the caller's organization.

## 2. Device cache rules (frontend / Capacitor)

Cached client data is PHI. The app must:

1. **Encrypt at rest.** Store the bundle only in encrypted storage, for example
   `@capacitor-community/sqlite` with encryption or a secure-storage plugin
   backed by the iOS Keychain / Android Keystore. Never store it in
   `localStorage`, IndexedDB without encryption, or the service-worker cache.
2. **Purge on expiry.** Delete the bundle once `expiresAt` has passed. Do not
   show expired data.
3. **Purge on logout and on auth failure.** Delete it when the user logs out,
   when token refresh fails (`401`), when the server returns `403` for the
   bundle, and when the signed-in user differs from `bundle.user.id`.
4. **Documents by reference only.** Do not keep PDFs/binaries on the device.
   When online, request a signed URL for `document.fileId`
   (`S3_SIGNED_URL_EXPIRES_IN`, 15 minutes by default).
5. **Refresh when online:** at login, when the app comes to the foreground,
   and before `expiresAt`. Replace the cached bundle only when `version`
   changes.
6. **Show the offline state.** Display a banner with the time of the last sync
   (`generatedAt`) whenever cached data is on screen.

Tokens: access tokens use `JWT_EXPIRES_IN` (production `1d`). Keep the
offline TTL no longer than the refresh window, so an offline device cannot
keep PHI past the point where the user would have had to log in again.

## 3. Controlled rollout checklist

- [ ] PWA pilot with testers who have reliable connectivity. Tell them plainly
      that the PWA is **online-only**.
- [ ] Capacitor build of the shared React codebase (iOS + Android); the admin
      console is excluded from the mobile navigation.
- [ ] Offline bundle wired up: encrypted store, expiry purge, logout purge,
      purge on user mismatch.
- [ ] Security review gate: storage encryption, `no-store` headers checked,
      role and assignment scoping checked (a DSP sees only their own clients),
      expiry and revocation tested with the device in airplane mode.
- [ ] Internal TestFlight / Play internal-testing track.
- [ ] Store submission. Timelines are provisional; approval is not guaranteed.
      Apple/Google developer accounts, certificates and provisioning profiles
      are managed by the organization outside this repository.

## 4. Shared release process (web + mobile)

- **API:** unchanged. Merge into `testing` → `staging` → `development-aws`,
  deployed by GitHub Actions to ECS (see `DEPLOYMENT.md`). Migrations run on
  container start.
- **Web (PWA):** unchanged frontend pipeline.
- **Mobile:** built from the same frontend commit as the web release.
  - Marketing version = the web release semver (iOS `CFBundleShortVersionString`
    / Android `versionName`).
  - Build number increases on every store upload (iOS `CFBundleVersion` /
    Android `versionCode`).
  - A mobile release is cut only after the matching API version is deployed to
    production. API changes stay backward compatible with the previous mobile
    release, because store builds roll out slowly and users update late.
  - A breaking change to the offline payload increments `schemaVersion`. Old
    apps then purge their cache and refetch instead of misreading the data.
