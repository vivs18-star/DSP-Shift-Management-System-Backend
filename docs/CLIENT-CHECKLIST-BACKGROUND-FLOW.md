# Client checklist generation

Checklist suggestions are generated from one saved client document (PDF or DOCX). The gateway times out at 60 seconds, so a request never waits that long. Small text documents finish inside the request. Scanned or large documents continue as a background job, and the user keeps working.

Admin and Super Admin with Clients edit access can generate. Results are kept for 7 days.

```text
Browser
  │  POST /ai-assist/client-checklist/generate
  ▼
API
  │  1. validate client + file
  │  2. reuse a running job for the same client + file, or create one
  │  3. probe embedded text (no OCR)
  │
  ├── small text ── wait up to 25s ──► 200 mode=completed (suggestions in the modal)
  │                      │
  │                      └── still running ──► 200 mode=queued
  │
  └── scanned or large text ───────────────► 200 mode=queued
                                              │
                                              ▼
                                    in-process runner (max 2 jobs)
                                      extract text / OCR pages
                                      call AI service
                                      save result
                                              │
                                              ▼
                                    poll GET /jobs/:id
                                    tray + in-app notification + email
```

## Decide inline or background

Before any OCR, the API reads only the document's embedded text.

| Probe result | What happens |
| --- | --- |
| No scanned pages, and 40,000 characters or less | Run while the request waits, up to 25 seconds |
| Any scanned page, or more than 40,000 characters | Return immediately; the job runs in the background |
| Still running when the 25 second wait ends | Same handoff to background |
| File cannot be read during the probe | Treated as a small job and attempted inline |

A job row is created either way. Status moves `queued` → `extracting` → `generating` → `completed` or `failed`.

## Same user, same file

Only one job can be `queued`, `extracting`, or `generating` for the same organization, client, and file. A second Generate (same user or another) joins that job instead of starting OCR again. The second user is added to `notify_user_ids`.

Opening the modal on a document loads its latest job from the last 7 days, running or finished. **Regenerate** starts a new job only after the previous one has finished. **Apply** marks the job reviewed so it leaves the tray.

## Background process

The runner lives in the API process. It does not use a separate queue service.

- At most 2 jobs run at once on each API instance. OCR is the heavy step.
- The runner claims a job with `queued` → `extracting`. Only one instance wins that update.
- While extracting, page progress is saved after each OCR batch (`processed_pages` / `total_pages`).
- A heartbeat is written every 30 seconds.
- Every minute, a sweep picks up work another instance left behind:
  - `extracting` or `generating` with no heartbeat for 3 minutes is re-queued once, then marked failed.
  - `queued` for more than 60 seconds is adopted by this instance.
- A daily job deletes finished jobs older than 7 days. Running jobs are left alone.
- OCR stops after 10 minutes. That limit is inside the job, so it is not the gateway timeout. Text sent to the AI service is also capped per document.

When the job finishes, the result (suggestions, usage, documents used) is stored on the row. Failures store a short message. Upstream and server error details are not stored.

Notifications are sent only when the requester was no longer waiting on the HTTP request (`deliver_in_background`). An inline completion is shown in the modal and does not email.

## Frontend

Polling is every 3 seconds, and only while a job is still running.

- **Modal.** A queued job shows the stage and, during OCR, "page X of Y", plus **Continue in background**. A finished job shows the same suggestion review as before, with **Regenerate**. A failed job shows the error and **Retry**.
- **Tray.** Bottom-right for admins with Clients edit access. Lists jobs the user requested or joined that are running, or finished and not yet reviewed. A toast fires when a running job completes or fails. **Review** opens the client edit page and the modal on that job (`?checklistJob=`).
- **Closed browser.** Completing a background job writes an in-app notification (`CLIENT_CHECKLIST_READY`). Clicking it opens the same client and job. On success it also sends email with a review link only: no client name, filename, or suggestion text.

## Endpoints

All under `ai-assist/client-checklist`, same auth as Generate.

| Method | Path | Use |
| --- | --- | --- |
| POST | `/generate` | Start or join. Body `{ clientId, fileId }`. Returns `{ mode, job }` |
| GET | `/jobs/active` | Tray list for the current user |
| GET | `/jobs/latest?clientId&fileId` | Latest job for one document |
| GET | `/jobs/:id` | Poll one job; includes `result` when completed |
| POST | `/jobs/:id/reviewed` | Hide a finished job from the tray |

`mode` is `completed` or `queued`. `result` is omitted from the tray list.

## Ship note

Apply migration `1792000000000-create-client-checklist-jobs` before using this in an environment. It creates `client_checklist_jobs` and the unique index that blocks a second running job for the same document.
