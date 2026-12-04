# Unity Mobile Field Testing — Tester Guide (Round 1)

> **This round is online only.**
> You need a reliable mobile data or Wi‑Fi connection for the whole session.
> Assigned client details and emergency care plans are **not yet an approved
> offline feature**. Do not rely on the app to show them without a connection,
> and do not test in places with no signal. If you lose connection during a
> test, stop, reconnect, and note it in your results (see
> [KNOWN-ISSUES.md](./KNOWN-ISSUES.md), item KI-001). Do not log "doesn't work
> offline" as a new defect.
>
> During real care, keep using your organization's approved (paper or other)
> source for client details and emergency plans. This test round does not
> replace it.

This folder is the full RiverGrand Mobile Field Testing Package — Round 1
(RG-MOB-02) to hand to field testers. It covers the main **DSP** and **Family**
workflows of the PWA, with no real client data. Send the tester the whole
folder (except the coordinator guide).

| File | Who uses it | What it is |
| ---- | ----------- | ---------- |
| [README.md](./README.md) | Everyone | This page: online-only notice, access, accounts, device setup, how to report, scope |
| [ACCESS-INSTRUCTIONS.md](./ACCESS-INSTRUCTIONS.md) | Every tester | How to get the app on your phone, sign in, and the device and network you need |
| [WORKFLOW-CHECKLIST.md](./WORKFLOW-CHECKLIST.md) | Every tester (coordinator setup list at the end) | Tick-box checklist for before, during and after a test session |
| [TEST-CASES.md](./TEST-CASES.md) | Every tester | Step-by-step test cases with expected results (COM, DSP and Family) |
| [KNOWN-ISSUES.md](./KNOWN-ISSUES.md) | Testers (read before testing), coordinator (keeps it up to date) | Known issues register: offline limitation and mobile defects. Do not report these again |
| [DEFECT-REPORT-TEMPLATE.md](./DEFECT-REPORT-TEMPLATE.md) | Every tester | What to include when you report a problem |
| [COORDINATOR-GUIDE.md](./COORDINATOR-GUIDE.md) | Test coordinator only | Setting up the environment, test accounts and test data, and sending the package out |

---

## 1. Before you start (5 minutes)

You need:

- A phone you use every day: iPhone (iOS 16 or newer, **Safari**) or Android
  (Android 11 or newer, **Chrome**).
- A reliable connection: 4G/5G with at least 2 bars, or Wi‑Fi. Turn
  **Low Data Mode / Data Saver off** for the session.
- Location (GPS) turned on. Clock-in and safe-zone checks use it.
- Access to the email inbox for your test account (sign-in codes and password
  links are sent there).
- About 60 minutes for DSP testers, 30 minutes for Family testers.

## 2. Your access details

Your coordinator sends you these by direct message or email. **They are never
posted in a group chat or written in this document.**

| Item | Value |
| ---- | ----- |
| App address (open this on your phone) | _sent by your coordinator_ |
| Your sign-in email | _sent by your coordinator_ |
| Your temporary password | _sent by your coordinator_ |
| Your role | DSP **or** Family |
| Assigned test client | _name sent by your coordinator_ (test data only, not a real person) |
| Where to send results | _sent by your coordinator_ |

Environment for this round: **Staging** (API
`https://d1yd32939ptc62.cloudfront.net`, health check
`https://d1yd32939ptc62.cloudfront.net/api/health`). The app address is the
staging front-end, which your coordinator gives you. All data in staging is
test data. **Never enter real client information.**

Rules for accounts:

- Use only the account you were given. Do not share it.
- Never use a Super Admin or Admin account for field testing.
- If you cannot sign in after two tries, stop and contact your coordinator.
  Repeated failures can lock the account for a while.

## 3. Install the app on your phone

The app is a web app (PWA). You open it in the browser, then add it to your
home screen.

**iPhone (Safari)**

1. Open the app address in **Safari** (not Chrome or an in-app browser).
2. Tap the **Share** button, then **Add to Home Screen**, then **Add**.
3. Open the app from the new home-screen icon.

**Android (Chrome)**

1. Open the app address in **Chrome**.
2. Tap **Install app** when offered, or open the **⋮** menu and tap
   **Add to Home screen** / **Install app**.
3. Open the app from the new home-screen icon.

When the app asks, **allow Location** ("While using the app") and
**allow Notifications**. If you said no by mistake, see KI-009 in
[KNOWN-ISSUES.md](./KNOWN-ISSUES.md).

## 4. Sign in

1. Enter your sign-in email and temporary password, then tap **Sign in**.
2. If the app asks for a verification code, check your email and enter the
   6-digit code. Codes expire after 10 minutes.
3. If asked to change your password, choose a new one and keep it for the
   rest of the round.
4. You should land on your home screen: **Shifts / dashboard** for DSPs, the
   **Family portal** for Family users.

## 5. Run the tests

1. Open the test cases for your role in [TEST-CASES.md](./TEST-CASES.md)
   (Common cases plus the DSP or Family section).
2. Work through them in the order of the
   [workflow checklist](./WORKFLOW-CHECKLIST.md). Each case has steps and an
   **Expected** result.
3. For each case, mark **Pass**, **Fail**, **Blocked** or **Known issue** on the
   [workflow checklist](./WORKFLOW-CHECKLIST.md).
4. Before reporting a failure, check [KNOWN-ISSUES.md](./KNOWN-ISSUES.md).
   If it is already listed, mark the case **Known issue** with the KI number.

## 6. How to report a problem

For each failure, send one report using
[DEFECT-REPORT-TEMPLATE.md](./DEFECT-REPORT-TEMPLATE.md), with:

- Test case ID (for example `DSP-04`).
- What you did, what you expected, what happened.
- Phone model, OS version, browser (Safari / Chrome), installed app or browser tab.
- Connection at the time (Wi‑Fi / 4G / 5G, number of bars).
- Date and time (with your time zone).
- A screenshot or screen recording. **Crop out or blur any personal data.**

Safety: this is a test. If you are with a real client and something
real happens, follow your normal agency procedures and call 911 when needed.
Never use the test app for real emergencies.

## 7. Coordinator notes (do this before you send the package)

The full guide is [COORDINATOR-GUIDE.md](./COORDINATOR-GUIDE.md); the short
setup tick list is in
[WORKFLOW-CHECKLIST.md § Coordinator setup](./WORKFLOW-CHECKLIST.md#coordinator-setup).
In short: confirm the environment is healthy, create one account per tester
(DSP or Family role, never Admin), link each Family account to its test client,
create a scheduled test shift for every DSP tester, fill in every
`<placeholder>` in ACCESS-INSTRUCTIONS.md, and send each tester their row of
the access table above in a private message, separately from the documents.

## 8. Scope of this round

**In scope**
- Mobile phones (iOS Safari and Android Chrome), installed as a PWA or used in the browser.
- DSP workflows: sign in, dashboard, assigned shifts, assigned client details, clock in/out (with location), shift care plan checklist, emergency plan (online), shift notes and evidence (text, photo, voice), incident/behavior/emergency reports, forms, notifications, chat, submitting a shift, sign out.
- Family workflows: sign in, portal home (assigned client context), current shift, previous shifts, shift detail, freeform shift notes, reporting an issue, viewing reported issues, monthly hours, notifications, chat, sign out.
- General mobile behavior: install, layout, touch targets, keyboard, orientation, session timeout, performance on a good connection.

**Out of scope**
- Offline use of any kind, including offline access to assigned client details and emergency care plans (not approved yet, see KNOWN-ISSUES KI-001).
- Admin and Super Admin desktop workflows (scheduling, billing, payroll, form building, workflow engine).
- Load or security testing.
- Real client data or real shifts. Use only the test clients and test shifts listed in your test sheet.

### Quick order (testers)

1. Read the online-only notice at the top of this page.
2. Read [KNOWN-ISSUES.md](./KNOWN-ISSUES.md) so you don't report something that is already known.
3. Follow [ACCESS-INSTRUCTIONS.md](./ACCESS-INSTRUCTIONS.md) to get the app and sign in.
4. Work through [WORKFLOW-CHECKLIST.md](./WORKFLOW-CHECKLIST.md). It tells you when to run the test cases.
5. Run the test cases in [TEST-CASES.md](./TEST-CASES.md) for your role and write down Pass / Fail / Blocked / Known issue for each.
6. Report each failure using [DEFECT-REPORT-TEMPLATE.md](./DEFECT-REPORT-TEMPLATE.md).
