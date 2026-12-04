# Workflow Checklist — Mobile Field Testing Round 1

Use this list for every test session. Tick each box as you go. Copy it into your notes or print it.

> **Online-only round.** Every step below assumes a reliable connection. Assigned client details and emergency care plans are **not yet an approved offline feature** (KI-001). Keep a reliable connection for the whole session.

Result codes: **P** = Pass, **F** = Fail, **B** = Blocked, **K** = Known issue (write the KI-ID from [KNOWN-ISSUES.md](./KNOWN-ISSUES.md)).

## Tester header

| Field | Value |
| ----- | ----- |
| Tester name | |
| Role (DSP / Family) | |
| Phone model and OS version | |
| Browser (Safari / Chrome) and version, installed to Home Screen? | |
| Connection (Wi-Fi / 4G / 5G) | |
| Session date and start time (with time zone) | |

## A. Before the session

- [ ] I have read the online-only notice in [README.md](./README.md).
- [ ] I have read [KNOWN-ISSUES.md](./KNOWN-ISSUES.md).
- [ ] I have the app link, my test account email and password (sent separately) and my test client name.
- [ ] I know my role (DSP or Family), my test client(s) and my test shift time(s).
- [ ] My phone meets the requirements in [ACCESS-INSTRUCTIONS.md](./ACCESS-INSTRUCTIONS.md#2-what-you-need).
- [ ] My battery is at 20% or more and I have a charger.
- [ ] Location is on. Low Data Mode / Data Saver is off.
- [ ] I am on reliable Wi-Fi or strong mobile data, and a web page loads in a few seconds.
- [ ] The app is installed on my Home Screen — **COM-07** (or I am using the browser and have noted that).
- [ ] I wrote down: phone model, OS version, browser and version, installed or browser.

## B. Start of session

- [ ] I wrote down the session start time and my connection type (Wi-Fi / 4G / 5G).
- [ ] I signed in (test case **COM-01**).
- [ ] I allowed location, notifications, camera and microphone when asked.

## C. DSP workflow (DSP testers)

Run in this order. Test case IDs are in [TEST-CASES.md](./TEST-CASES.md).

- [ ] Dashboard and assigned shifts load — **DSP-01**
- [ ] Open the assigned test shift and view client details — **DSP-02**
- [ ] Clock in with location — **DSP-03**
- [ ] Complete the shift care plan checklist — **DSP-04**
- [ ] View the emergency plan while online — **DSP-15**
- [ ] Add a text shift note — **DSP-05**
- [ ] Add photo evidence — **DSP-06**
- [ ] Add voice evidence — **DSP-07**
- [ ] File a test incident / behavior report — **DSP-08**
- [ ] Fill in and submit an assigned form — **DSP-09**
- [ ] Receive and open a notification — **DSP-10**
- [ ] Send and receive a chat message — **DSP-11**
- [ ] Clock out — **DSP-12**
- [ ] Submit the shift — **DSP-13**
- [ ] Check the submitted shift appears in history — **DSP-14**

## D. Family workflow (Family testers)

- [ ] Portal home shows my assigned test client — **FAM-01**
- [ ] View the current shift — **FAM-02**
- [ ] View previous shifts and page through them — **FAM-03**
- [ ] Open a shift's details — **FAM-04**
- [ ] Add or edit a freeform note on a shift — **FAM-05**
- [ ] Report an issue — **FAM-06**
- [ ] See my reported issues — **FAM-07**
- [ ] Receive and open a notification — **FAM-08**
- [ ] Confirm I cannot see other clients' information — **FAM-09**
- [ ] View monthly hours (if shown) — **FAM-10**
- [ ] Chat with the DSP or coordinator — **FAM-11**

## E. General mobile checks (everyone)

- [ ] Rotate the phone on two screens — **COM-03**
- [ ] Keyboard does not hide fields or buttons — **COM-04**
- [ ] Leave the app in the background, come back — **COM-05**
- [ ] Forgot password (optional, once per tester; skip if the coordinator says email is off, KI-010) — **COM-06**
- [ ] Sign out and sign back in — **COM-02**

## F. After the session

- [ ] I recorded Pass / Fail / Blocked / Known issue for every test case I ran.
- [ ] For every Fail I filled in a report using [DEFECT-REPORT-TEMPLATE.md](./DEFECT-REPORT-TEMPLATE.md), with:
  - [ ] Test case ID
  - [ ] Steps to reproduce
  - [ ] What I expected and what happened
  - [ ] Screenshot or screen recording (test data only)
  - [ ] Phone model, OS version, browser and version, installed or browser
  - [ ] Date and time (with time zone)
  - [ ] Connection type and strength at the time
- [ ] Screenshots have personal data cropped or blurred.
- [ ] I checked each Fail against [KNOWN-ISSUES.md](./KNOWN-ISSUES.md) and referenced the KI-ID if it matched.
- [ ] DSP: any test shift I started is clocked out and submitted.
- [ ] I signed out of the app.
- [ ] I sent this checklist, my results and reports to the place listed in ACCESS-INSTRUCTIONS section 1.

---

## Coordinator setup

Do this before sending the package. The full guide is [COORDINATOR-GUIDE.md](./COORDINATOR-GUIDE.md); this is the short tick list. Staging is `https://d1yd32939ptc62.cloudfront.net`.

- [ ] `GET <api-url>/api/health` returns OK (staging: `https://d1yd32939ptc62.cloudfront.net/api/health`).
- [ ] The front-end address opens on a phone and shows the sign-in screen.
- [ ] Email sending works on the environment (sign-in codes and invite links arrive).
      If not, set temporary passwords by hand and turn off two-factor for the
      test accounts (see KI-010).
- [ ] One test client per tester group exists, with an address, a care plan
      checklist and an approved emergency plan. Test data only.
- [ ] One **DSP** account per DSP tester (role DSP, never Admin or Super Admin),
      assigned to the test client.
- [ ] One **Family** account per Family tester (role Family or Designated
      Representative), linked to the test client.
- [ ] A scheduled shift for today for each DSP tester, with the test client.
- [ ] Family sessions are timed to overlap a DSP tester's running shift.
- [ ] Decide whether DSP-15 includes a test emergency activation, and warn the
      staff who will receive the alert.
- [ ] Each tester gets their access details in a private message, plus the
      `docs/mobile-field-testing/` package.
- [ ] The seeded accounts `superadmin@503cm.com` and `admin@503cm.com` are
      **not** handed out. `dsp@503cm.com` is for the coordinator's own dry
      run only; its password resets whenever the seeder runs (KI-018).
- [ ] Dry run: the coordinator runs COM-07, COM-01 and DSP-01 to DSP-15 once on
      one phone before the round starts.
