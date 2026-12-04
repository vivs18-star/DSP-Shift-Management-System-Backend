# Known Issues Register — Mobile Field Testing Round 1

Read this before you test. If you hit one of these, **don't** file a new defect: mark the test case **Known issue** and write the KI-ID in your results notes instead. Add a note only if what you saw is different from the description. If the issue looks worse than described here, file a defect and reference the KI-ID.

The coordinator keeps this register up to date during the round. New confirmed defects get the next KI number. Entries KI-002 to KI-018 are known mobile PWA behaviors and gaps recorded before the round; the coordinator confirms them against the PWA audit findings and adds the audit's remaining mobile defects before distribution (see [COORDINATOR-GUIDE.md](./COORDINATOR-GUIDE.md#4-fill-in-the-package)).

**Severity:** Critical (unsafe, data exposure or data loss, blocks a core workflow with no workaround) · High (core workflow broken, workaround exists) · Medium (works but wrong or hard to use) · Low (cosmetic).

**Status:** Open · In progress · Fixed (awaiting retest) · Closed · Accepted limitation.

## Register

| ID | Area | Summary | Severity | Status | Workaround / tester guidance | Source |
|----|------|---------|----------|--------|------------------------------|--------|
| KI-001 | Offline / connectivity | **The app is online-only.** Every screen needs a live connection to the API. Assigned client details and emergency care plans are **not available offline**, and offline access to them is **not an approved feature yet**. Actions started without a connection (clock in/out, notes, evidence uploads, checklist ticks, form submissions, family notes) may fail, hang or be lost. See [KI-001 details](#ki-001-details). | High | Accepted limitation (this round) | Stay on reliable Wi-Fi or strong mobile data. If the connection drops, wait until you are back online, check whether the last action saved, redo it if not, and mark the test **Blocked (connectivity)**. Keep using your organization's approved source for client details and emergency plans during real care. | Ticket scope / PWA audit |
| KI-002 | Connectivity feedback | There is no reliable "you are offline" indicator. When the connection drops, a screen may keep a loading spinner or show a generic error rather than saying the connection was lost. | Medium | Open | Check the phone's signal or Wi-Fi icon when a screen stalls. Reconnect and retry; reopen the screen to confirm what saved. Note the message shown, if any. | Pre-round review (coordinator to confirm against PWA audit) |
| KI-003 | Uploads on mobile data | Photo and voice evidence uploads can take a long time on a weak signal, and there is no automatic retry if the upload is interrupted. | Medium | Open | Upload on good Wi-Fi where possible. Confirm the item appears on the shift after uploading; if not, add it again. | Pre-round review (coordinator to confirm against PWA audit) |
| KI-004 | Push notifications (iPhone) | On iPhone, push notifications only work when the app has been added to the Home Screen and opened from there (iOS 16.4+). In Safari tabs they do not arrive. | Low | Accepted limitation (platform) | Install the app to the Home Screen (ACCESS-INSTRUCTIONS section 3) and allow notifications before running DSP-10 / FAM-08. | Pre-round review (coordinator to confirm against PWA audit) |
| KI-005 | Location (clock in / out) | If location permission is denied, or the phone's location is switched off or inaccurate indoors (GPS unavailable), clock in / out and safe-zone checks can fail, be delayed or be flagged as outside the allowed area. | Medium | Open | Allow location for the app/browser (see KI-009), switch on precise location, and step near a window or outside for a better GPS fix. Record the message shown. | Pre-round review (coordinator to confirm against PWA audit) |
| KI-006 | Session | After the app has been in the background for a long time, the session can expire, and the next action fails until you sign in again. Unsaved text on the open screen may be lost. | Medium | Open | Save notes before leaving the app. If you are sent to the sign-in screen, sign in again and check the last item saved. | Pre-round review (coordinator to confirm against PWA audit) |
| KI-007 | App updates | After a new version is deployed, the installed app may keep showing the old version until it is fully closed and reopened. | Low | Open | If the coordinator announces an update, close the app completely (swipe it away) and open it again. | Pre-round review (coordinator to confirm against PWA audit) |
| KI-008 | Help chat (DSP) | The help chat suggests "How do I clock in offline?" to DSPs. | Low | Open | Ignore the suggestion; offline clock-in is out of scope (KI-001). | Pre-round review |
| KI-009 | Permissions | If Location or Notifications were denied once, the app cannot ask again. | Medium | Open | iPhone: Settings → Safari → Location (and Settings → Notifications). Android: Chrome → ⋮ → Settings → Site settings → the app address → allow. | Pre-round review |
| KI-010 | Sign-in (email) | Email may not be sent on non-production environments (SMTP not wired everywhere), so sign-in codes, password reset and invite emails may not arrive. | High | Open | Coordinator sets a temporary password and keeps two-factor off for test accounts; testers do not use "Forgot password" (skip COM-06) unless the coordinator confirms email works. | Pre-round review |
| KI-011 | Sign-in (rate limit) | Too many sign-in or code attempts are rate-limited and can lock the code step for a while. | Low | Accepted limitation | Stop after two failed tries and contact the coordinator. | Pre-round review |
| KI-012 | Sign-in (codes) | Sign-in and verification codes expire after 10 minutes. | Low | Accepted limitation | Request a new code by signing in again. | Pre-round review |
| KI-013 | Family portal | A Family account not yet linked to a client shows "No client assigned" in the Family portal. | High | Open | Coordinator links the account to the test client, tester signs out and in. | Pre-round review |
| KI-014 | Family portal | Family portal "Monthly hours" may be hidden by the agency's portal settings. | Low | Accepted limitation | Mark FAM-10 **Blocked – hidden by settings**. | Pre-round review |
| KI-015 | DSP shift history | Approved or locked shifts cannot be edited after submit. | Low | Accepted limitation (expected behaviour) | Ask the coordinator to reject the shift if it must be changed. | Pre-round review |
| KI-016 | DSP photos | A blank or blurry photo shows a quality warning. | Low | Accepted limitation (expected behaviour) | Retake the photo. | Pre-round review |
| KI-017 | Install | In-app browsers (opening the link from email, Messages or social apps) may not install the app or keep you signed in. | Medium | Open | Copy the address into Safari (iPhone) or Chrome (Android). | Pre-round review |
| KI-018 | Accounts | The seeded `dsp@503cm.com` password resets whenever the seeder runs on deploy. | Low | Accepted limitation | Testers use their own accounts; the seeded DSP is for the coordinator's dry run only. | Pre-round review |
| KI-0xx | `<area>` | `<mobile defect from the PWA audit or found during the round>` | `<severity>` | `<status>` | `<workaround>` | `<audit / tester / date>` |

## KI-001 details

This round needs a reliable connection. Assigned client details and emergency care plans are **not yet an approved offline feature**. The app and API contain offline-sync pieces (bulk upload of shifts, care plan snapshots and shift evidence), but they have not been approved for field use and are **out of scope** for this round. Without a connection you may see a blank or old client page, an empty emergency plan, or a save error.

- Do not test with airplane mode or in places without signal.
- If you lose signal mid-test: stop, reconnect, reopen the shift, check that your last change is still there, and note "connection lost" in your report.
- Do not rely on the app as your only source of a client's emergency plan in the field. Follow your agency's normal paper or phone procedure.

Keep KI-001 at the top of the register until offline access to assigned client details and emergency care plans is approved.

## Fixed before this round (do not re-report unless it comes back)

These audit items were fixed in the API before the round. If you see one of these behaviours, report it as a **regression** and give the item ID.

| Audit ID | What was fixed |
| -------- | -------------- |
| CRIT-BUG-01 | A clock-in could deduct a client's hours twice |
| CRIT-BUG-03 | A completed shift whose hours deduction kept failing could block later shifts |
| HIGH-BUG-05 | A shift clocked out through sync could skip the completion steps, and approved / locked shifts could be overwritten by a queued edit |
| CRIT-SEC-06 | DSP and Care Coordinator permissions are enforced; DSPs see only their assigned clients |

## Adding an entry (coordinator)

1. Confirm the defect can be reproduced on the testing environment.
2. Give it the next free ID (one higher than the last numbered row, three digits). Never re-use an ID.
3. Fill every column: area, summary, severity, status, workaround (if one exists) and source. Put the defect tracker link in **Source**.
4. Tell the testers about Critical and High entries straight away.
5. When a fix is deployed, set the status to **Fixed (awaiting retest)**, ask a tester to retest, then **Closed**.
