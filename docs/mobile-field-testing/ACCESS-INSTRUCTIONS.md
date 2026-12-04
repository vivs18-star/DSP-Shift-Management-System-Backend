# Access Instructions — Mobile Field Testing Round 1

> **Reliable connectivity required.** Stay on good Wi-Fi or a strong mobile data signal (at least 3 bars of 4G/5G) for the whole session. This round does not support offline use. Assigned client details and emergency care plans are **not** available offline yet (known issue KI-001).

## 1. Your test details

Your coordinator fills these in before sending you the package. If anything here still shows `<...>`, contact the coordinator before you start.

| Item | Value |
|------|-------|
| App link (testing environment) | `<pwa-testing-url>` |
| Test window (dates and times) | `<start date/time> – <end date/time> (time zone)` |
| Your role | `DSP` or `Family` |
| Your test account email | Sent to you separately (email or text), never in this document |
| Your temporary password | Sent to you separately |
| Your test client(s) | `<test client name(s)>` |
| Your test shift(s) | `<date/time of the test shift(s) scheduled for you>` |
| Where to report defects | `<defect tracker link or email address>` |
| Coordinator contact | `<name, phone, email>` |
| Urgent problems (cannot sign in, data looks real) | `<name, phone>` |

The test environment holds **test data only**. If you ever see what looks like a real person's information, stop, take no screenshots, and call the urgent contact.

## 2. What you need

**Phone**
- iPhone with iOS 16.4 or newer, using **Safari**, or
- Android phone with Android 10 or newer, using **Chrome** (current version).
- At least 20% battery at the start, and a charger nearby.
- At least 500 MB of free storage.

**Connection**
- Reliable Wi-Fi or mobile data for the whole session.
- Check your connection before you start: open any web page, it should load in a few seconds.

**Permissions** (the app asks for these; choose **Allow**)
- **Location**: needed to clock in and out (DSP).
- **Notifications**: needed for the notification test cases.
- **Camera** and **Microphone**: needed for photo and voice evidence (DSP).

## 3. Install the app on your phone

### iPhone (Safari)
1. Open **Safari** (not Chrome or another browser) and go to the app link from section 1.
2. Tap the **Share** button (square with an arrow pointing up).
3. Scroll down and tap **Add to Home Screen**, then tap **Add**.
4. Close Safari and open **RiverGrand** from your Home Screen.
5. Push notifications on iPhone only work when the app is opened from the Home Screen icon.

### Android (Chrome)
1. Open **Chrome** and go to the app link from section 1.
2. If a banner says **Install app** or **Add to Home screen**, tap it. If not, tap the **⋮** menu (top right), then **Install app** (or **Add to Home screen**).
3. Confirm by tapping **Install**.
4. Open **RiverGrand** from your Home screen or app drawer.

If you cannot install the app, you can test in the browser instead. Write "browser, not installed" in your session notes.

## 4. Sign in for the first time

1. Open the app.
2. Enter the test account email and temporary password you were sent.
3. If the app asks you to change your password, choose a new one and write it down somewhere safe. Do not reuse a personal password.
4. Allow location and notifications when asked.
5. You should land on:
   - **DSP**: the DSP dashboard, showing your assigned shifts.
   - **Family**: the Family portal home, showing your assigned test client.

If you can't sign in after two tries, don't keep trying (the account may lock). Contact the coordinator.

## 5. Forgotten password

1. On the sign-in screen tap **Forgot password**.
2. Enter your test account email.
3. Follow the link in the reset email. If no email arrives within 10 minutes, contact the coordinator.

## 6. During testing

- Follow [WORKFLOW-CHECKLIST.md](./WORKFLOW-CHECKLIST.md) from top to bottom.
- Run only the test cases for your role in [TEST-CASES.md](./TEST-CASES.md).
- If your connection drops during a test, mark that test **Blocked (connectivity)**, reconnect, and run it again. A failure caused by losing connection is known issue KI-001, not a new defect.
- Use only the test clients and test shifts you were given.

## 7. When you finish

- Sign out of the app (menu → **Sign out**).
- Send your results sheet and defect reports to the place listed in section 1.
- Uninstall the app if the coordinator asks you to (long-press the icon → **Remove** / **Uninstall**).
