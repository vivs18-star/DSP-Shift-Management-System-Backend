# Test Cases — Mobile Field Testing Round 1

> **Preconditions for every test case:** reliable internet connection, signed in with your test account, using only your assigned test client and test shift. Assigned client details and emergency care plans are **not yet an approved offline feature**, so offline behavior is **not** tested this round (KI-001). Do not test with the connection off. If the connection drops during a case, mark it **Blocked (connectivity)** and run it again once you are back online.

## How to record results

For each case write: **ID**, **Result** (Pass / Fail / Blocked / Known issue), **Time**, and **Notes**. A case passes only if **every** expected result happens. If a failure is already listed in [KNOWN-ISSUES.md](./KNOWN-ISSUES.md), mark the case **Known issue** with the KI-ID instead of Fail. For any other Fail, write a defect report ([DEFECT-REPORT-TEMPLATE.md](./DEFECT-REPORT-TEMPLATE.md)). Test data only: never enter real client information.

Results sheet (copy this table):

| ID | Result | Time | Notes / defect reference |
|----|--------|------|--------------------------|
| COM-01 | | | |

---

## Common (all testers)

### COM-07 — Install and open the app
Run this first, before COM-01.

**Steps**
1. Follow [ACCESS-INSTRUCTIONS.md](./ACCESS-INSTRUCTIONS.md#3-install-the-app-on-your-phone) section 3 to add the app to your Home Screen.
2. Open it from the Home Screen icon.

**Expected**
- The app opens full screen (no browser address bar) and shows the sign-in screen within 10 seconds.
- If you opened the link from an email, Messages or a social app and the app will not install, see KI-017.

### COM-01 — Sign in
**Steps**
1. Open the app from the Home Screen (or the app link in the browser).
2. Enter your test email and password, tap **Sign in**.
3. If asked, enter the 6-digit verification code from your email (codes expire after 10 minutes, KI-012).
4. If asked, set a new password and keep it for the rest of the round.

**Expected**
- You are signed in within about 5 seconds.
- DSP: the DSP dashboard opens and shows your name. No admin menus (users, billing, settings) are visible.
- Family: the Family portal home opens and shows your linked test client. You see no DSP or admin screens (no clock-in, no user lists).
- No error messages; the screen fits the phone width without sideways scrolling.

### COM-01a — Sign in with the wrong password
**Steps**
1. Sign out (if needed). Enter your test email and a wrong password, tap **Sign in**.

**Expected**
- A clear error message says the sign-in failed. You stay on the sign-in screen. No details of the account are shown.
- Then sign in with the correct password (do not try the wrong password more than once).

### COM-02 — Sign out
**Steps**
1. Open the menu and tap **Sign out**.
2. Tap the phone's back button or swipe back.
3. Sign in again.

**Expected**
- You return to the sign-in screen.
- Going back does not show any signed-in screen or data.
- After signing in again, DSP: your completed test shift is still in your history. Family: the Family portal opens for the same client.

### COM-03 — Rotate the screen
**Steps**
1. On the dashboard/portal home and on one detail screen, rotate the phone to landscape and back.

**Expected**
- Content re-flows to fit. Nothing is cut off or overlapping. Data you typed is not lost.

### COM-04 — On-screen keyboard
**Steps**
1. Open any screen with a text field (a shift note, a form, chat, or the family report form). Tap the field.

**Expected**
- The field you are typing in stays visible above the keyboard.
- The Save / Submit / Send button can be reached without closing the keyboard, or by closing it and scrolling.

### COM-05 — Background and resume
**Steps**
1. With the app open, switch to another app for 2 minutes, then come back.

**Expected**
- The app shows the same screen and is still signed in (unless your session expired, in which case you are asked to sign in again with a clear message).
- No unsaved data on a screen you had already saved is lost.

### COM-06 — Forgot password (optional, do once per tester)
**Steps**
1. On the sign-in screen tap **Forgot password**, enter your test email, submit.
2. Open the email and follow the link on your phone. Set a new password. Sign in with it.

**Expected**
- A confirmation message is shown after submitting. The email arrives within 10 minutes.
- The link opens on the phone, the new password is accepted, and sign-in works.

---

## DSP workflow

Preconditions: signed in with a **DSP** test account. Your coordinator has assigned you to one test client, created at least one **scheduled** test shift for you today with that client (with a care plan checklist), and set the client's address so that you can be "on site" (or told you which address to use).

### DSP-01 — Dashboard and assigned shifts
**Steps**
1. After signing in, look at the dashboard.
2. Open the list of your shifts / schedule and find today's test shift.

**Expected**
- The dashboard loads within about 5 seconds.
- Your scheduled test shift for today is listed with the correct client name, date, start and end time. Times are in your local time zone.
- You see only shifts assigned to you.

### DSP-02 — Shift and assigned client details
**Steps**
1. Open your clients / client list.
2. Tap your test shift (or your assigned test client).
3. Open the client details (name, address, care information) and the emergency plan if shown.

**Expected**
- Only the client(s) assigned to you are listed. You cannot see clients that are not assigned to you.
- Shift details (client, time, address) are correct.
- Client details for the **assigned** test client are shown, including the care plan details your coordinator set up.
- Note: these details need a connection. Do not test them offline (KI-001).

### DSP-03 — Clock in with location
**Steps**
1. Make sure Location is on. Go to the test client's address (or the location your coordinator told you to use). Allow location if asked.
2. Tap **Clock in**.
3. Close the app fully (swipe it away) and open it again.

**Expected**
- The app asks for or uses your location.
- The clock-in succeeds and shows a clock-in time within one minute of now. The shift shows as in progress / active (running).
- After reopening the app, it still shows the running shift.
- If you are outside the allowed area, a clear message explains it (write down what it says). See KI-005 and KI-009 for location problems.

### DSP-04 — Shift care plan checklist
**Steps**
1. In the active shift, open the care plan / checklist.
2. Mark at least three items as done, add a comment on one item if the app allows it.
3. Mark one item as not done and give a reason, if the app offers that.
4. Leave the checklist (or the shift screen) and open it again.

**Expected**
- The checklist items for the test client are listed.
- Each change saves without an error (a confirmation, or the item stays ticked).
- After re-opening, your item states and comment are still there.

### DSP-05 — Text shift note
**Steps**
1. In the active shift, add a shift note: "Field test note – <your initials> – <time>". Save.

**Expected**
- The note saves and appears in the shift with the right time.

### DSP-06 — Photo evidence
**Steps**
1. In the active shift, add a photo. Take a picture of a plain object (no people, no documents, nothing personal). Save.

**Expected**
- The camera opens. The photo uploads (progress or confirmation shown) and appears in the shift as a thumbnail.
- If the photo is blurry or blank, the app may warn you; that is expected (KI-016). Write down what it says.

### DSP-07 — Voice evidence
**Steps**
1. In the active shift, record a short voice note (about 10 seconds; say "field test"). Save.

**Expected**
- The microphone is used, recording starts and stops clearly, the voice note saves and can be played back (or shows as transcribed text, if the app does that).

### DSP-08 — Incident / behavior report
**Steps**
1. In the active shift, open the incident (or behavior) report.
2. Fill it in with clearly fake details beginning with "FIELD TEST – NOT REAL". Submit.

**Expected**
- Required fields are marked, and the app won't submit while they are empty.
- The report submits and a confirmation is shown (for example "Incident reported"). It appears on the shift.
- Tell the coordinator you filed a test report so it is not acted on.

### DSP-09 — Form
**Steps**
1. Open a form assigned to you or to the shift (the coordinator names it in your test sheet).
2. Fill in every field with test data, submit.

**Expected**
- All field types display and are usable on the phone (text, dates, choices, signature if present).
- Submitting shows a confirmation. The form shows as submitted.

### DSP-10 — Notifications
**Steps**
1. Ask the coordinator to send you a test notification (or trigger one, e.g. an announcement), or wait for a shift reminder.
2. Open it from the phone's notification and from the in-app notifications list.

**Expected**
- A push notification arrives, including while the app is in the background (Android: Chrome; iPhone: only when the app was installed to the Home Screen, KI-004).
- Tapping it opens the app on the related screen.
- It appears in the in-app list and can be marked as read.

### DSP-11 — Chat
**Steps**
1. Open chat and send a message to the coordinator's test account: "Field test chat – <time>".
2. Ask the coordinator to reply.

**Expected**
- Your message appears straight away and shows as sent. The coordinator confirms it arrived.
- The reply appears without you needing to refresh (or after a pull-to-refresh at most; note which).

### DSP-12 — Clock out
**Steps**
1. In the active shift, tap **Clock out**.

**Expected**
- The app uses your location, records a clock-out time within one minute of now, and shows the total time for the shift.
- If anything required is missing (e.g. notes, checklist), the app tells you clearly what is missing. Fix it before DSP-13.

### DSP-13 — Submit the shift
**Steps**
1. After clocking out, review the shift summary and tap **Submit**.

**Expected**
- The summary shows your notes, evidence, checklist and times.
- The shift moves out of running and shows as submitted / completed / in review (pending approval). You can no longer edit it (or edits are clearly limited, KI-015).

### DSP-14 — Shift history
**Steps**
1. Open your shift history / past shifts.

**Expected**
- The submitted test shift is listed with the right date, time and status, and with the notes, photo and checklist you entered.

### DSP-15 — View the emergency plan (online)
**Steps**
1. In the active shift (run this between DSP-04 and DSP-12), open the client's emergency / risk plan information.
2. **Do not press any button that activates a real emergency alert** unless your coordinator told you that a test activation is planned for your session.

**Expected**
- The emergency plan information for the assigned test client loads while you are online.
- If your coordinator scheduled a test activation: tapping **Emergency** records the activation and your coordinator confirms that staff were notified.

> Emergency care plans are online only in this round. Not being able to see them without a connection is a known limitation (KI-001), not a defect.

---

## Family workflow

Preconditions: signed in with a **Family** (or Designated Representative) test account linked to one test client. The coordinator has arranged for a DSP test shift for that client during the test window (ideally run by a DSP tester at the same time), or told you that only past shifts will be available.

### FAM-01 — Portal home
**Steps**
1. After signing in, look at the portal home.

**Expected**
- The assigned test client's name is shown.
- Only sections the organization has turned on are shown (e.g. monthly hours usage, if enabled).
- No information about any other client is shown. If the portal says "No client assigned", see KI-013.

### FAM-02 — Current shift
**Steps**
1. Open the current shift (while the DSP test shift is in progress).

**Expected**
- The DSP's name, start time, the care plan items done so far and the shift notes made so far are shown.
- If no shift is in progress, a clear "no current shift" style message is shown (not an error).

### FAM-03 — Previous shifts
**Steps**
1. Open previous shifts. Scroll down / go to the next page if there are more than about 10.
2. If there is a filter (current / previous / all), try each option.

**Expected**
- Past test shifts are listed newest first with dates and DSP names, only for your linked client.
- Paging or scrolling loads more without duplicates. Filters change the list as expected.

### FAM-04 — Shift detail
**Steps**
1. Tap one shift in the list.

**Expected**
- The shift detail opens with its date, times, DSP, checklist results and the DSP's notes.
- The back action returns you to the list at the same place.

### FAM-05 — Freeform shift note
**Steps**
1. In a shift detail, add a freeform note: "Family field test note – <time>". Save.
2. Leave the shift and open it again. Edit the note, save.

**Expected**
- The note saves and is still there after re-opening; the edit replaces the old text.
- Your coordinator can see the note from the admin side.

### FAM-06 — Report an issue
**Steps**
1. Open **Report an issue** (or similar). Write "FIELD TEST – NOT REAL – <time>". Submit.

**Expected**
- A confirmation is shown.
- Tell the coordinator so the test ticket is not acted on.

### FAM-07 — Reported issues
**Steps**
1. Open the list of your reported issues.

**Expected**
- The issue from FAM-06 is listed with its date and status.

### FAM-08 — Notifications
**Steps**
1. Ask the coordinator to send a test notification to the Family account.
2. Open it from the phone's notification and from the in-app list.

**Expected**
- Same as DSP-10: it arrives, opens the right screen, and appears in the in-app list.

### FAM-09 — Access limited to the assigned client
**Steps**
1. Look through every screen you can reach.

**Expected**
- You only ever see information about your assigned test client. If you see any other client, log it as a **Critical** defect straight away.

### FAM-10 — Monthly hours
**Steps**
1. Open the client's monthly usage / hours, if shown on your portal.

**Expected**
- Hours used this month are shown and match what your coordinator expects for the test client.
- If your agency has hidden this section, mark the case **Blocked – hidden by settings** (KI-014).

### FAM-11 — Chat with the DSP or coordinator
**Steps**
1. Open chat and send a message: "FIELD TEST – NOT REAL – <time>".

**Expected**
- The message sends and appears in the conversation, and the person you sent it to confirms it arrived.

---

## Coverage map

| Workflow | Test cases |
|----------|-----------|
| Install the app | COM-07 |
| Sign in / out, password reset | COM-01, COM-01a, COM-02, COM-06 |
| Mobile layout and behavior | COM-03, COM-04, COM-05 |
| DSP: dashboard and schedule | DSP-01, DSP-14 |
| DSP: assigned client details | DSP-02 |
| DSP: shift lifecycle (clock in, clock out, submit) | DSP-03, DSP-12, DSP-13 |
| DSP: care plan checklist | DSP-04 |
| DSP: shift documentation | DSP-05, DSP-06, DSP-07 |
| DSP: incident / behavior reporting | DSP-08 |
| DSP: forms | DSP-09 |
| DSP: notifications and chat | DSP-10, DSP-11 |
| DSP: emergency plan (online) | DSP-15 |
| Family: assigned client and portal settings | FAM-01, FAM-09, FAM-10 |
| Family: shift visibility | FAM-02, FAM-03, FAM-04 |
| Family: notes and issue reporting | FAM-05, FAM-06, FAM-07 |
| Family: notifications and chat | FAM-08, FAM-11 |
| Offline (not tested; known limitation) | — see KNOWN-ISSUES KI-001 |
