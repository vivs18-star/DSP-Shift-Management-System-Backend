# S3 File Storage Flow

## Architecture

A file is split into two places:

- **Bytes in S3** — the PDF / image / document
- **Metadata in Postgres** — the `files` row (`storage_path`, name, size, who it belongs to)

Postgres never stores the PDF/image itself.

Local default is `STORAGE_DRIVER=disk` (`uploads/` on the API host). With `STORAGE_DRIVER=s3`, the same `storage_path` is an S3 object key in the configured bucket (local testing: `altis-home-testing`).

```text
┌──────────────┐
│   Browser    │
└──────┬───────┘
       │  JWT + multipart / JSON
       ▼
┌──────────────┐
│     API      │
│  Nest+Multer │
└──────┬───────┘
       │
       ├── PutObject / GetObject / signed URL ──► ┌─────────────────────┐
       │                                          │         S3          │
       │                                          │ File bytes          │
       │                                          │ Private + AES256    │
       │                                          └─────────────────────┘
       │
       └── INSERT / SELECT files ───────────────► ┌─────────────────────┐
                                                  │     PostgreSQL      │
                                                  │ Metadata only       │
                                                  │ files + pointers    │
                                                  └─────────────────────┘
```

---

## End-to-end: documents (`POST /api/files`)

Used by admin file library, DSP documents, client documents, coordinator files, and **client profile photos** (then the patient row is updated with `profile_image_file_id`).

```text
Browser → API (Multer) → S3 PutObject → INSERT files
Browser → API GET /files/:id → signed URL → browser GET S3
         (fallback: GET /files/:id/download streams through the API)
```

### 1. Upload

The UI posts the file to `POST /api/files` (or `POST /api/files/upload` for the full record).

Multipart fields include:

- `files` — the binary
- `relatedEntityType` — `DSP` | `PATIENT` | `CARE_COORDINATOR` | `USER` | `SHIFT` | `SYSTEM` | `FORM_SUBMISSION`
- `relatedEntityId` — UUID of that record (`SYSTEM` uses the org id)
- optional `documentType`, `clientFileTypeId`, dates, `tags`

Nest receives the upload with Multer (temp file under `uploads/…`). The service:

1. Reads the buffer and checks magic bytes (allowed types only).
2. Deletes the Multer temp file.
3. Builds an S3 key with `buildStorageKey`.
4. `PutObject` to S3 (SSE-S3 **AES256**).
5. Inserts a `files` row. If that insert fails, the S3 object is **deleted** so nothing is orphaned.

### 2. S3 key layout

The original filename is **not** used as the object name. Only the extension is kept. The unique segment is a UUID.

| Related to | `relatedEntityType` | S3 key |
|---|---|---|  
| DSP | `DSP` | `dsp/{orgId}/{dspId}/{uuid}.ext` |
| Client | `PATIENT` | `client/{orgId}/{patientId}/{uuid}.ext` |
| Coordinator | `CARE_COORDINATOR` | `care-coordinators/{id}/{uuid}.ext` |
| User | `USER` | `users/{orgId}/{userId}/{uuid}.ext` |
| Shift | `SHIFT` | `shift/{orgId}/{visitId}/{uuid}.ext` |
| Org system files | `SYSTEM` | `files/{orgId}/system/{uuid}.ext` |
| Form submission | `FORM_SUBMISSION` | `form-submissions/{orgId}/{submissionId}/{uuid}.ext` |
| Anything else | — | `files/{orgId}/misc/{uuid}.ext` |

Example:

```text
dsp/0a9bb9c2-…/e5d28d6f-…/09dd3d44-….pdf
```

That string is stored as `files.storage_path`.

### 3. Postgres `files` row

| Column | Meaning |
|---|---|
| `id` | File record id (what the UI downloads by) |
| `org_id` | Organization |
| `original_filename` | Name the user uploaded |
| `storage_path` | S3 key (or path under `uploads/` on disk) |
| `byte_size` / `mime_type` | Size and type |
| `related_entity_type` / `related_entity_id` | Who it belongs to |
| `uploaded_by_user_id` | Who uploaded it |
| `document_id` + `version_number` + `is_current` | Versions of the same logical document |
| `deleted_at` / `deleted_by` | Soft delete |

pgAdmin shows this metadata only. The bytes live in the bucket.

### 4. Download (documents)

Two API routes; the UI prefers a signed URL:

| Route | What happens |
|---|---|
| `GET /api/files/:id` | JSON with a **signed S3 URL** (`inline`, expires in **900s** / 15 min) |
| `GET /api/files/:id/download` | API **streams** the object through Nest (used if signed URL is missing, not `http(s)`, or CORS fails) |

Frontend `downloadFile(fileId)`:

1. `GET /api/files/:id`
2. If `signedUrl` is an absolute `http(s)` URL → `fetch` S3 directly (no cookies) → blob → browser download
3. Else → `GET /api/files/:id/download` → blob → browser download

The bucket stays **private**. There is no public object URL.

```text
Browser → API → signed URL → S3 GetObject   (normal path)
Browser → API → S3 GetObject → stream       (fallback / profile photos)
```

Access is checked before either path: Admin/SuperAdmin any file in the org; Care Coordinator / DSP only files they own or are assigned to.

---

## End-to-end: your avatar (header + Profile settings)

Not `POST /api/files`. Dedicated user routes. Bytes still go to S3; the pointer is `users.profile_image_file_id`.

```text
Profile settings → POST /api/user/me/profile-image
                 → S3 users/{orgId}/{userId}/{uuid}.jpg
                 → INSERT files
                 → UPDATE users.profile_image_file_id

Header / settings → GET /api/user/me/profile-image/download
                  → users.profile_image_file_id → files.storage_path
                  → API streams from S3
                  → URL.createObjectURL(blob) → <img src="blob:…">
```

### Upload

1. User picks a photo in **Profile settings** (`ProfileImageUpload`).
2. Frontend checks magic bytes (png/jpeg).
3. `POST /api/user/me/profile-image` with field `file`.
4. API `PutObject` at `users/{orgId}/{userId}/{uuid}.ext`.
5. Insert `files` (`related_entity_type = USER`, `document_type = Profile Image`).
6. `UPDATE users SET profile_image_file_id = files.id`.
7. React Query invalidates `myProfileImage`; header and settings refetch.

### Show

1. Header and Profile settings call `useMyProfileImageUrl()`.
2. That hits `GET /api/user/me/profile-image/download` (stream, **not** a signed URL).
3. If `profile_image_file_id` is null → **404 Profile image not found** → UI shows **initials**.
4. If set → stream from S3 → blob URL on `<img>`.

This dump has `profile_image_file_id = NULL` for every user, so the header always 404s until someone uploads a photo.

```mermaid
sequenceDiagram
  participant UI as Profile settings / Header
  participant API as Nest API
  participant S3 as S3
  participant DB as Postgres

  UI->>API: POST /api/user/me/profile-image
  API->>S3: PutObject users/{org}/{user}/{uuid}.jpg
  API->>DB: INSERT files
  API->>DB: UPDATE users.profile_image_file_id
  API-->>UI: { profileImageFileId }

  UI->>API: GET /api/user/me/profile-image/download
  API->>DB: users.profile_image_file_id → files.storage_path
  API->>S3: GetObject
  API-->>UI: image bytes
  UI->>UI: blob URL → img
```

---

## End-to-end: client (patient) photo

Same S3 + `files` model; pointer is `patients.profile_image_file_id`.

### Upload (on client save)

1. Client form keeps the image in React state.
2. After the client exists: `POST /api/files` with `relatedEntityType=PATIENT`, `relatedEntityId={clientId}`, `documentType=Profile Image`.
3. S3 key: `client/{orgId}/{patientId}/{uuid}.ext`.
4. `PUT /api/patient/:id` with `{ profileImageFileId }`.

### Show

1. If `profile_image_file_id` is set: `GET /api/patient/:id/profile-image/download`.
2. API streams from S3 → blob URL → `<img>`.
3. DSP shift cards skip the request when the id is missing.

---

## Versions

`POST /api/files/:id/versions` uploads a new object (new S3 key), inserts a `files` row with the same `document_id`, bumps `version_number`, sets `is_current` on the new row and clears it on the previous current row.

---

## Delete

`DELETE /api/files/:id`:

1. Permission check.
2. **S3 delete first** for every version’s `storage_path`.
3. Soft-delete all versions (`deleted_at`, `deleted_by`).

Profile remove (`DELETE /api/user/me/profile-image`) only clears `users.profile_image_file_id`; it does not delete the S3 object / `files` row.

---

## Disk fallback

When `STORAGE_DRIVER=s3`, GetObject miss falls back to local `uploads/{storage_path}` so older disk files still download. New uploads go only to S3.

---

## Key design principles

- S3 is the source of truth for file bytes.
- Postgres stores metadata, not file contents.
- S3 objects remain private (SSE-S3 AES256).
- Document downloads use short-lived signed URLs (15 min); profile photos stream through the API.
- Failed DB inserts trigger S3 cleanup.
- Keys are scoped by org / resource UUIDs plus a file UUID (original name is metadata only).
- Restart the API after changing `.env` (`S3_BUCKET`, keys). Nest watch does not reload env.
