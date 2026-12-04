# Offline client cache: security and refresh (RG-MOB-06)

The DSP mobile app may keep client and emergency-plan data on the device so it
works without a connection. This API provides the guarantees that cache relies
on. The device-side rules at the end are requirements for the mobile client.

## Endpoints (DSP only, `CLIENTS` canView)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/offline-cache/key` | Per-session AES-256-GCM key (base64) plus `keyId` and freshness metadata. Store it in secure storage (Keychain / Keystore) only. |
| `GET` | `/offline-cache/snapshot` | Encrypted snapshot of the DSP's **assigned** clients and their **current approved** emergency plans, plus freshness metadata. |
| `POST` | `/auth/logout` | Revokes the session (`login_key`), and the session of an optional `refreshToken` in the body. Returns `clearOfflineCache: true`. |

### Snapshot response

```jsonc
{
  "serverTimestamp": "2026-11-14T12:00:00.000Z",
  "cacheTtlHours": 72,            // OFFLINE_CACHE_TTL_HOURS
  "staleAfterMinutes": 60,        // OFFLINE_CACHE_STALE_MINUTES
  "staleAfter": "…",              // after this, show the data as stale
  "expiresAt": "…",               // after this, never open the data; wipe it
  "accessExpiresAt": "…",         // access token expiry; lock the cache after it
  "keyId": "…",
  "replaceExisting": true,        // replace the whole cache, never merge
  "counts": { "clients": 3, "emergencyPlans": 5 },
  "lastUpdatedAt": "…",           // newest change in the snapshot
  "envelope": { "alg": "aes-256-gcm", "keyId": "…", "iv": "…", "tag": "…", "ciphertext": "…" }
}
```

The decrypted payload is `{ userId, orgId, generatedAt, clients[], emergencyPlans[] }`.
Each client and plan has `lastUpdatedAt`; each plan has `status`, `version`,
`isCurrentApproved: true` and `verifiedAt`. The AES-GCM additional data is the
`keyId`.

## Server-side rules

- **Encryption.** The snapshot is encrypted with AES-256-GCM. The key is derived
  with HMAC-SHA256 from `SECRET_KEY`, the user, the org and the session's
  `login_key`, so each login gets a new key. A key from another DSP or another
  login cannot open the data.
- **Authorization.** Only the DSP role can use these endpoints. The snapshot
  holds only clients with an active `caregiver_patient` assignment for the
  caller in the caller's org. Plan client lists are cut down to those clients.
- **Access expiry and revocation.** The endpoints refuse expired tokens,
  revoked sessions (`auth_revoked_sessions`), sessions without a `login_key`,
  and inactive or deleted users. `POST /auth/refresh-token` refuses revoked
  sessions too, so a logged-out device cannot get a new access token to reopen
  or refresh the cache.
- **Emergency plan lifecycle.** Plans have `status` (`APPROVED`, `SUPERSEDED`,
  `WITHDRAWN`) and a `version` that goes up on each change. To replace a plan,
  create the new one with `supersedesPlanId`: the old plan becomes
  `SUPERSEDED`. To withdraw a plan, `PATCH { status: "WITHDRAWN" }`. Only
  `APPROVED`, non-deleted plans go into the snapshot or reach the emergency
  button.

## Mobile client requirements

1. Store the snapshot only in encrypted form (the envelope as received). Keep the
   key in secure storage only, never next to the data.
2. On each successful connection, fetch `/offline-cache/snapshot` and **replace**
   the cache. Anything missing from the new snapshot (unassigned clients,
   changed or withdrawn plans) must be removed.
3. After `staleAfter`, show a visible "stale — last updated at `serverTimestamp`"
   marker. After `expiresAt`, or after `accessExpiresAt` with no successful
   refresh, do not open the cache. Wipe it.
4. On logout, call `/auth/logout` (when online), then delete the cache and the key.
   On any `401` from these endpoints, delete both.
5. Never label a cached plan as the current approved plan without its
   `verifiedAt` time. Once the data is stale, label it "last verified at …".
