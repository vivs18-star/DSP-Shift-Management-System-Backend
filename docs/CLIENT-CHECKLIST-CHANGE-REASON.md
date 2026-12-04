# Client checklist change reason ("Why was this change made?")

When an admin saves a client's checklist in Client Edit, the API works out what changed and requires a reason. The reason is stored with the change list and also written to the audit log.

## Save

`PUT /patient/:id` (same endpoint, same permissions as before). There is one new optional body field, `changeReason`.

```jsonc
{
  "carePlanLabels": [
    {
      "id": "…",
      "label": "Cue Bella to take her oral medication",
      "frequencyKind": "DAILY",
      "category": "SUPPORT_NEEDS_ADL_IADL",
      "commentRequired": false,
      "timeRequired": false,
      // Optional audit hints. They are never stored on the item:
      "changeSource": "ai_suggestion",        // item came from Generate Checklist
      "aiOriginal": { "label": "…", "frequencyKind": "ONCE_PER_SHIFT" } // the suggestion as generated
    }
  ],
  "changeReason": "Updated after the new care plan meeting"
}
```

- The server compares `carePlanLabels` with the stored checklist, matching items by `id`. It finds items that were **added**, **removed** or **modified**: text, frequency, interval, times per day, category, shade, the require-note and require-time flags, help text and document link.
- If anything changed and `changeReason` is missing or blank, the save is rejected with **400** and nothing is written:

  ```json
  {
    "success": false,
    "message": "Please enter why this checklist change was made.",
    "code": "CHECKLIST_CHANGE_REASON_REQUIRED",
    "changes": [{ "type": "modified", "summary": "Updated \"…\": frequency Daily → Weekly", "…": "…" }]
  }
  ```

  The frontend can show its single Save popup from this response. List `changes[].summary` under **Changes Made**, add a **Reason** field, then send the same request again with `changeReason`.
- A reason can be up to 1000 characters (`CHECKLIST_CHANGE_REASON_TOO_LONG` above that).
- A save that does not change the checklist does not need a reason, and `changeReason` is ignored.

Each change records a `source`:

| source | meaning |
| --- | --- |
| `previous_value` | Changed or removed an item that was already saved |
| `ai_suggestion` | Item applied from Generate Checklist. With `aiOriginal`, `fields` hold the edits made to the suggestion |
| `manual` | New item added by hand |

## Storage

All of these are written in one transaction with the patient update:

- A row in `client_checklist_change_logs` with org, patient, user, reason, `changes` (jsonb) and `created_at`.
- A row in `audit_logs` with `service_name = client_checklist` and `operation_type = CLIENT_CHECKLIST_CHANGED`. Its `request_body` holds the reason, the `changesMade` list and the full change list.

## History

`GET /patient/:id/checklist-change-history?page=1&limit=20` (Admin and Super Admin with Clients edit access) returns `{ rows, total, page, limit, hasMore }`, newest first. Each row has `reason`, `changesMade`, `changes`, `changedByName` and `createdAt`.

## Ship note

Apply migration `1792600000000-create-client-checklist-change-logs` before deploying.
