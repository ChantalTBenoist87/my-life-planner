# V7 preview branch

For the existing my-life-planner project, use the separate test login and the Vercel Preview environment for v7-preview. Skip the fresh-project SQL. Set SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY for that environment. For assistant testing, set PLANNER_OWNER_EMAIL to the test email in that preview and configure OPENAI_API_KEY in Vercel. Keep all credentials in Vercel settings. The PDF assets unpack during the build.

# My Life Planner V7
## Install a private preview

This package is the complete Vercel application. Start with an empty Supabase preview project and a separate Vercel project. A different Vercel URL alone does **not** isolate your data if it still points at the live Supabase project.

1. **Prepare the preview database.** In a new Supabase project, open SQL Editor. Paste and run the contents of `database/fresh-preview.sql` once. In Authentication → Users, create a confirmed email/password test user. Use that email as the planner owner.
2. **Unzip the package.** On a computer with Node 22 and npm, open a terminal in the folder containing `package.json`. Run `npm test`. No npm application dependencies are required.
3. **Link a new test site.** Run `npx vercel link`, sign in if asked, and create a project such as `my-life-planner-preview`. Select the current directory as the project root. Leave the live project and its domains alone.
4. **Set the preview variables.** In the new Vercel project's Settings → Environment Variables, add the values below with **Preview** selected. Alternatively use `npx vercel env add VARIABLE_NAME preview` for each one. The build generates its public configuration from the first two values. There is no production URL fallback.
5. **Deploy the preview.** From the same folder run `npx vercel deploy` and open the returned URL. The included configuration runs the build and serves the public folder and both API functions. Sign in using the test account. A new account starts empty and can chat immediately after the first sync.
6. **Try it on both devices.** Open the same preview URL on phone and desktop. Follow the short acceptance check below. The browser password form uses your Supabase test user. API keys and the Apple password belong in Vercel settings.

| Variable | Value |
|---|---|
| SUPABASE_URL | Preview project's HTTPS URL, typically https://PROJECT.supabase.co |
| SUPABASE_PUBLISHABLE_KEY | The same project's publishable key or legacy anon key |
| PLANNER_OWNER_EMAIL | Exact email of the confirmed preview user |
| OPENAI_API_KEY | A server-side OpenAI project key with access to the two models in AUDIT.md. Leave unset for planner-only testing. |
| ICLOUD_APPLE_ID | Optional. Apple Account email for the private calendar you want to test. |
| ICLOUD_APP_PASSWORD | Optional. Generate an app-specific password in Apple Account → Sign-In and Security → App-Specific Passwords. A separate test Apple account/calendar is ideal. |

Only the Supabase URL and public key enter the browser configuration. Redeploy the preview after changing values. Apple account instructions are at https://support.apple.com/en-gb/102654.

## Five-minute acceptance check

- **Cloud and sign-in.** Add a task on your phone with today's recommended action date and a deadline next week. Wait for Synced. Open the preview on desktop, verify both dates, rename a chat, then close and reopen the phone browser. The app polls every 10 seconds while visible and on focus. Supabase authentication and allowance checks are separate.
- **Assistant and files.** Attach a sample school letter or screenshot in Assistant. Press Send to transmit it. Check the proposed event time, action date and actual deadline. Discard once and confirm the planner stays unchanged. Repeat and approve. Correct a standing preference, review the proposed profile edit and save it. Search History from another device. A live AI test consumes the preview allowance.
- **Mobile.** Open a long chat in iPhone Safari and in the Home Screen version if you use it. Type with the keyboard open, rotate, switch apps and return. Confirm the composer and Send button stay reachable. Check Today, Planning ahead and the Completed disclosure.
- **Private calendar.** In Today → Calendar, choose Open private calendars, then select one. Check an all-day event, a timed event, a recurring event and an overnight event across a month boundary. Apple events display read-only. To send a planner event to Apple, open its details, choose **Copy to iCloud…**, check its calendar, dates and times, and confirm. Use a test calendar for this check. Repeating an identical copy leaves the first one intact. Later edits and deletions are managed separately in each app. The selected calendar is remembered with the planner. Its event contents stay in session memory. Choosing the blank calendar clears the selection.
- **Safeguards.** Test with a second preview user. Their planner must be separate, and assistant/calendar endpoints must refuse owner-only access. Confirm database row policies and grants in Supabase. In this fresh preview the reservation ledger caps each user at $0.10 per UTC day and $4 total. Confirm denied reservations make no provider call. Never paste keys into a chat or commit them to source control.

## Existing account and rollback

The fresh-preview SQL deliberately creates new objects in one transaction. **Never run it against the existing live database.** This app expects the original `planner_data(user_id,data,updated_at)` table and `reserve_planner_ai(amount)` function. The existing function must return JSON with a boolean `allowed` and a numeric cumulative `total` in millionths of a dollar for allowed reservations. V7 leaves the existing quota ledger and policies in place.

For a future approved production release, first export a JSON backup from More on the currently synced live device. Keep the prior Vercel deployment available. Check the live schema and RPC contract, and configure the existing project's production variables to point to its **existing** Supabase project and owner. Reuse the existing domain so stored sessions and local planner keys remain available. No live migration is part of this release.

To roll back the frontend after an approved rollout, restore the prior Vercel deployment. New fields remain in the JSON snapshot. An older frontend may hide V7 data. Check a fresh backup before deciding whether any data restoration is necessary. Restoring an older JSON backup replaces newer edits.

## Included tests

`npm test` runs the Node regression and API fixture suites. For the browser suite, run `python test/webkit.py` with Python, Pillow, ReportLab, WebKitGTK MiniBrowser and a working display. Set WEBKIT_BROWSER for a non-default executable path. It opens a local synthetic planner and exits automatically. AUDIT.md describes the checks actually run and the remaining live tests.
