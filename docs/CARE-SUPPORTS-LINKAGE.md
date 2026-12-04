# Care supports "If checked, show" linkage

Care supports items (`system_configs` rows with category `CARE_PLAN_OPTION`) can reveal other items when they are checked. For example, checking **Biting Risk** reveals **Did you attempt to prevent it?** and **Would you like to file a report?**.

Standalone "support items" (follow-up questions) are ordinary care supports items. Any item can be a link target.

## Storage

A trigger item keeps its links in `metadata.showWhenCheckedItemIds` (an array of item ids). No migration is needed. An item with no links has an empty array, or no array at all if it hasn't been saved since this change (for example, seeded rows).

## API

`POST /system-config` and `PATCH /system-config/:id` take an optional top-level `showWhenCheckedItemIds: string[]` (UUIDs). It is also read from `metadata.showWhenCheckedItemIds`, but the top-level field takes precedence.

- On create, the item stores exactly the ids it is given (none if the field is omitted).
- On update, the array replaces the existing links. `[]` clears them. If you omit it, the links stay as they are.
- Rejected with 400:
  - a link from an item to itself
  - ids that are unknown, deleted, or belong to another organization
  - links that would make a loop (A shows B, B shows A, including indirect loops)
  - using the field on any category other than `CARE_PLAN_OPTION`
- When an item is deleted, it is removed from every other item's links.

`GET /system-config?category=CARE_PLAN_OPTION` (admin) and `GET /system-config/lookup?category=CARE_PLAN_OPTION` (DSP / care coordinator) return the links in `metadata`. Clients use them to hide linked items until their trigger is checked.

## Shift documentation

`computeDocumentationStatus` matches shift checklist items to catalog items by label. An item stays hidden while all of its triggers that are on the shift are unchecked. A hidden item does not make documentation incomplete, even when it is required. A trigger counts as checked when its status is anything other than `PENDING` or `SKIPPED`. A linked item whose triggers are not on the shift is validated as usual. Answers already saved for a hidden item are never deleted by the backend.
