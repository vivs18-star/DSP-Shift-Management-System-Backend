# DSP Offline Bundle (RG-MOB-05)

Backend contract for the mobile app's offline client & care plan cache.

## Endpoint

`GET /offline-sync/bundle` — JWT required, role **DSP**, `WORK.canView`.

Scoping is enforced server-side from the token (`id`, `org_id`). The endpoint
accepts no client ids. Only clients with an active (non-deleted)
`caregiver_patient` assignment to the signed-in DSP, in the DSP's organization,
are returned. Other roles get `403`; no token gets `401`.

## Response (`data`)

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Bundle shape version. Drop the local cache when it changes. |
| `syncedAt` | Server ISO timestamp. Store it and show it as "Last synced". |
| `staleAfterSeconds` | Show a stale-data indicator once `now - syncedAt` is greater than this (24h). |
| `dspId` | Owner of the bundle. Clear the cache if a different user signs in. |
| `clients[]` | Assigned clients (see below). |
| `offlineUnavailable[]` | `{ key, label, reason }` features to label "Not available offline". |

Each client has: `id`, `firstName`, `lastName`, `address`, `buildingNumber`,
`apartmentNumber`, `county`, `phone`, `primaryContactName`,
`primaryContactPhone`, `notes`, `carePlan[]` (`id`, `label`, `category`,
`actionable`), `emergencyPlans[]`, `updatedAt`.

`emergencyPlans[]` holds global plans plus plans assigned to that client.
Draft form submissions are left out.

- FORM plans: `instructions` = `{ data, schema, templateVersion }`, readable offline.
- DOCUMENT plans: `document` = file metadata with `availableOffline: false`.
  The PDF must be opened online.

## Mobile client responsibilities

1. When online (on app start, on reconnect, on pull-to-refresh): call the
   endpoint and replace the whole local cache in one write.
2. Persist the cache in on-device storage so it survives an app restart.
3. Offline: read from the cache and show the offline banner and `syncedAt`.
   Show the stale indicator after `staleAfterSeconds`.
4. Disable and label each feature listed in `offlineUnavailable`.
5. On sign-out, or when the `dspId` changes, delete the cache.

## Airplane-mode validation

The server side is covered by `src/modules/offline-sync/offline-sync.service.spec.ts`:
assignment scoping, required fields, emergency plan selection, and the
empty-assignment case. On-device checks for the mobile team to record:

1. Sign in online and open the client list, so the bundle downloads.
2. Turn on airplane mode, force-quit, and reopen the app. The client and the
   emergency plan can still be read, and "Last synced" is shown.
3. Offline features are disabled and labeled.
4. Turn airplane mode off. The bundle refreshes and `syncedAt` is updated.
