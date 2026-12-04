# Coordinator Guide — Preparing and Distributing Field Testing Round 1

This page is for the person running the round. Testers don't need it.

## 1. Environment

- Use the **testing** environment (deployed from the `testing` branch, see [DEPLOYMENT.md](../../DEPLOYMENT.md)). Never use production for field testing.
- Confirm the API is up: `GET <api-testing-url>/api/health` returns a healthy response.
- Confirm the PWA at `<pwa-testing-url>` loads on an iPhone and an Android phone and can sign in.
- Confirm web push is configured for the environment (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`) and email (SMTP settings) so notification and password reset cases can pass.
- Freeze deployments to the testing environment during the test window where possible. If one is needed, tell testers (see KI-007).

## 2. Test data

Create, in a dedicated test organization (or clearly named test records):

- At least one **test client** per pair of DSP / Family testers, with a test address the DSP can reach (for geofenced clock in), a care plan with checklist items, and an emergency plan.
- A **test shift** per DSP tester per session, scheduled inside the test window, assigned to that DSP and that test client.
- At least one **form** assigned to the DSP or to the shift (name it in the tester's sheet for DSP-09).
- Family portal settings for the test client turned on for the sections you want tested (e.g. monthly usage).

All names should be obviously fake (e.g. "Test Client Alpha"). No real client information.

## 3. Test accounts

Create accounts through the admin app with the right role in the test organization:

| Role | Purpose | Notes |
|------|---------|-------|
| `DSP` | DSP testers | One per tester. Assign to the tester's test client(s) and test shift(s). |
| `FAMILY` | Family testers | One per tester. Link to exactly one test client. |
| `ADMIN` (or `CARE_COORDINATOR`) | Coordinator | Used to reply to chat (DSP-11), send notifications (DSP-10, FAM-08) and review submitted shifts. |

- The local seeded accounts in the main [README](../../README.md#seeded-users) (`superadmin@503cm.com`, `admin@503cm.com`, `dsp@503cm.com`) are for local development only. Don't hand them to testers. Give every tester their own account.
- Set a temporary password per account. Send email and password to each tester **separately from the package**, by direct email or text. Never put credentials in these documents or the defect tracker.
- Sign in once with every account on a phone before sending, to confirm it works and lands on the right screen.

## 4. Fill in the package

- Replace every `<placeholder>` in [ACCESS-INSTRUCTIONS.md](./ACCESS-INSTRUCTIONS.md) section 1 (per tester, or with a separate per-tester sheet: role, test clients, test shifts, form name).
- Add the mobile defects from the PWA audit to [KNOWN-ISSUES.md](./KNOWN-ISSUES.md) using the next free KI numbers, and remove the `KI-0xx` placeholder row.
- Set up the defect tracker or inbox named in ACCESS-INSTRUCTIONS.

## 5. Send it

Send each tester:
1. The whole `docs/mobile-field-testing/` package (as links or PDFs).
2. Their filled-in test details (section 1 of ACCESS-INSTRUCTIONS).
3. Their credentials, in a separate message.

In the covering message, repeat the online-only notice: *this round needs a reliable connection; assigned client details and emergency care plans are not yet approved for offline use.*

## 6. Ready-to-distribute check

- [ ] Health check passes on the testing environment.
- [ ] PWA installs and signs in on iPhone (Safari) and Android (Chrome).
- [ ] Every tester account signs in and lands on the right screen.
- [ ] Every DSP tester has a test shift in the window with a reachable test client.
- [ ] Every Family tester is linked to one test client and sees only that client.
- [ ] Push notifications and password reset emails arrive.
- [ ] All placeholders filled in; credentials sent separately.
- [ ] Known issues register updated with the audit's mobile defects.

## 7. During and after the round

- Watch the defect inbox. Triage new reports daily, add confirmed defects to KNOWN-ISSUES.md, and tell testers about Critical and High items.
- Clean up test incident reports and family issue reports (marked "FIELD TEST – NOT REAL") so nobody acts on them.
- At the end, disable or delete the tester accounts and collect the results sheets.
