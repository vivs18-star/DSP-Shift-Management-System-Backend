# Bulk CSV import

Admins and Super Admins can import thousands of DSPs, care coordinators, clients
and responsible parties, with their documents, from CSV files. Every endpoint is
scoped to the caller's organization and checks the same RBAC permission as the
matching "create" screen (Users, Care Coordinators, Clients).

## 1. Download the templates

| Endpoint | Purpose |
|----------|---------|
| `GET /api/bulk-import/templates` | JSON: every template, its columns (required flag, type, description, example) and the import order |
| `GET /api/bulk-import/templates/{entity}` | Downloads `{entity}-import-template.csv` (header row only) |
| `GET /api/bulk-import/templates/{entity}?example=true` | Same, plus one example row |

`entity` is one of `dsp`, `care-coordinator`, `client`, `responsible-party`.

Required columns end with `*` in the template (`firstName*`). Header matching
ignores case, spaces, `_`, `-` and the `*`, so `First Name` and `first_name`
both work. Unknown columns are ignored and reported as warnings, so an export
from the old system can keep extra columns.

Multi-value cells (`documents`, `dspEmails`, `clientPhones`) use `;` as the
separator. Booleans accept `true/false`, `yes/no`, `y/n`, `1/0`. Dates use
`YYYY-MM-DD`. Phones use `+1 503-555-0101` or `+1-503-555-0101`.

## 2. Import in this order

Records link to each other by natural keys, so parents must exist first:

1. **DSPs** — `POST /api/bulk-import/dsp`
2. **Care coordinators** — `POST /api/bulk-import/care-coordinator`
3. **Clients** — `POST /api/bulk-import/client`
   (`dspEmails` → DSPs, `careCoordinatorEmail` → care coordinator)
4. **Responsible parties** — `POST /api/bulk-import/responsible-party`
   (`clientPhones` → clients)

A reference to a record that does not exist yet is a row error.

## 3. Validate, then commit

Each import is a `multipart/form-data` request:

| Field | Content |
|-------|---------|
| `file` | The CSV (UTF-8; a BOM is fine) |
| `documents` | Optional, repeatable: the documents named in the `documents` column (up to 100 files, 25 MB each) |

Query parameters:

- `dryRun=true` validates every row and writes nothing. Run this first.
- `sendInvites=true` (DSPs / responsible parties only) sends the normal invite
  email to each new user. By default users are created with status `INVITED`
  and no email, so the agency can choose when to invite them (re-invite from the
  user list).

The response is a per-row report:

```json
{
  "entity": "dsp", "dryRun": false, "totalRows": 3,
  "valid": 0, "created": 2, "skipped": 1, "failed": 0,
  "warnings": ["Unknown column \"legacyId\" was ignored"],
  "rows": [
    { "row": 2, "status": "created", "identifier": "jane@example.com", "id": "…", "documentsAttached": 1, "errors": [], "warnings": [] },
    { "row": 3, "status": "skipped", "identifier": "sam@example.com", "errors": [], "warnings": ["A record with sam@example.com already exists; row skipped"] }
  ]
}
```

`row` is the line in the CSV with the header as row 1. Each row is saved on its
own, so one bad row never blocks the others. Re-running the same file is safe:
existing records are **skipped**, never overwritten. People are matched on
email, clients on phone number.

A single request accepts up to 5,000 rows. Split larger files and import the
parts one after another.

## 4. Documents

Put the file names in the `documents` column of the row (`id.pdf;cpr.pdf`) and
upload those files in the same request under `documents`. Names are matched
case-insensitively. Each file is stored through the normal files service
(S3 / disk), linked to the new record and tagged `bulk-import`, so it shows up in
the record's Files tab. Files are checked by content type like every other
upload (PDF, images, Office documents).

For document sets bigger than one request, import the rows in batches together
with their documents.
