# Maintainer operations

## Source and live configuration

| Item | Maintainer reference |
| --- | --- |
| Sites | Check the currently deployed source revision and release status before each publish. [Live Summer Cup](https://social-golf-club-scorecards.stripyroadrunner256.chatgpt.site) |
| GitHub | The public `main` branch carries the application source and maintainer guides. Sites has its own source history and production data migrations. [GitHub main](https://github.com/mtrenord/Summer-Cup-Golf-App/tree/main) |
| D1 | The Site’s `DB` binding persists application data across deployments. [Database and migrations](data.md) |
| Course integration | Configure `GOLF_COURSE_API_KEY` in Sites runtime secrets. [Course integration](golf-course-api.md#configure-verify-and-troubleshoot) |
| Email | The linked **Email Summer Cup admins about registrations** task runs hourly in the Australia/Sydney timezone. Its configuration and Gmail connection are managed in Sites. |

Follow the source and migration state of the live Site when preparing a production change.

## Local development and tests

Use Node.js 24 with built-in `node:sqlite`. The package defines three scripts and has no npm dependencies.

| Command | Result |
| --- | --- |
| `npm run dev` | Builds the Worker, creates an in-memory database, applies journaled migrations, and starts the preview server on port 5173. The preview assumes a fictional admin identity. Opening the preview after a source change requires a restart to rebuild assets. |
| `npm run dev -- --port 5174` | Sets a different port. The adapter also accepts `PORT` when no flag is supplied. |
| `npm run build` | Writes `dist/server/index.js`, embeds the browser assets and course seed, and copies the hosting manifest and migration files under `dist/.openai`. |
| `npm test` | Rebuilds and runs the integration checks using local SQLite and a small browser VM fixture. |

Local data resets when the server stops. The local adapter uses synthetic credentials for the Worker, so keep the preview in a development environment. The test adapter checks role enforcement, card rules and conflicts, signup and linking, course and profile changes, inactive accounts, email queue claims, and mocked GolfCourseAPI search, imports, refreshes and provider writes. It exercises sampled browser markup and handlers in a VM. Hosted authorization, real device geolocation, scheduled task connectivity and Gmail delivery require their own checks.

[Package scripts](../package.json) · [Build](../build.mjs) · [Local adapter](../dev.mjs) · [Integration tests](../verify.mjs)

## Publish through Sites

1. Start from the active Site’s source revision. Keep its existing project ID, D1 binding, MCP capability, and audience. Store runtime secrets through Sites and keep credentials in the provider’s configuration.
2. Run `npm test` and inspect `dist/server/index.js` and `dist/.openai`. Review any new migration in journal order and keep applied migrations immutable.
3. Commit and push the exact source revision intended for the release. Package the built Worker and hosting metadata from that same commit.
4. Save a Site version tied to that commit. Publish the saved version to the existing Site. Confirm deployment reports success and check the published version and affected flow.
5. For registration email changes, verify the queue read, linked schedule, and actual outcome through the authenticated Site tools and the configured Gmail account. Use an authorized registration or a local fixture for testing.

Build output is generated and ignored by Git. Source comments, the README, and this guide are maintained in the repository. Documentation changes can be reviewed without a production release.

## Registration alerts

### Walkthrough from request to approval

1. A signed-in, unregistered visitor selects **Register now**, enters a display name and handicap, and submits. The browser posts `register`. The Worker uses the verified email and subject supplied by Sites.
2. D1 creates one pending request. A duplicate subject does not create a new row. The insert trigger queues one alert per current active administrator. The visitor’s refreshed state shows **Registration pending approval**.
3. The hourly task checks `registration_email_status`, then claims up to ten available rows with `claim_registration_email_alerts`. The returned address is the admin’s current roster email. The message includes a link to Summer Cup and a unique subject reference, with no applicant details.
4. The task searches Gmail **Sent** for that exact recipient and subject. If it finds the email, it records the existing send. Otherwise it sends using the connected Gmail account and calls `record_registration_email_sent` after success. An uncertain result remains pending. Its 30-minute claim can expire before a later run checks Sent again.
5. An administrator opens **Admin → Pending registrations** and selects **Approve**. The Worker creates or links the roster member and removes the pending request in one batch after verifying the match. The applicant’s next successful refresh opens **Rounds**. An alert queued before approval remains eligible for processing.

The code controls the queue, message content and authorization. The schedule and Gmail connection are live configuration managed outside the repo. A Gmail Sent entry or successful send acknowledgement confirms submission to Gmail. Arrival in the recipient’s inbox requires separate verification.

## Where do I change this?

| Change | Start here |
| --- | --- |
| Ambrose group rules, reassignment and standings | [Server rules](../ambrose.mjs), [Ambrose screens](../ambrose-ui.js), and the season table in [app.js](../app.js). |
| Handicap shots or Stableford formula | `shots`, `result` and the displays that use `totals` in [app.js](../app.js). |
| Novelty names, usage rules and button states | `nNames`, `usedNoveltyHole`, `showNoveltyUse` and `scoreView` in [app.js](../app.js), validation in `updateCard` in [worker.mjs](../worker.mjs), and the novelty styles in [style.css](../style.css). Keep client and server rules aligned. |
| Default course or season | `setupView`, `defaultSnapshot`, and the Admin forms in [app.js](../app.js). The Worker validates default changes and `getState` projects them to the browser. |
| Roster linking, administrator rights or access | `currentPlayer`, `approveRegistration` and the `profile` action in [worker.mjs](../worker.mjs). See [the account lifecycle](data.md#account-lifecycle). |
| Who gets registration emails | The [0005 trigger](../drizzle/0005_registration_email_alerts.sql) controls which administrators are queued. Use a new migration to change the trigger. `pendingEmailAlerts` rechecks eligibility in [worker.mjs](../worker.mjs). |
| Registration email text or schedule | `registrationEmailTool` in [worker.mjs](../worker.mjs) builds the subject and body. Adjust the cadence or Gmail workflow in the linked Sites task. Retain a unique subject reference for retries. |
| GolfCourseAPI admin search, import and refresh | [Server integration](../golf-courses.mjs) and [browser dialogs](../course-tools.js). See [Course integration](golf-course-api.md). |
| Player Help | `helpView` in [app.js](../app.js) contains the in-app guidance. Update the matching section when a visible workflow changes. |

## Troubleshooting

| Symptom | First check | Follow through |
| --- | --- | --- |
| Missing registration email | Confirm that a new request exists in **Pending registrations** or was recently approved, and check that the intended admin was active when submitted. | Read `registration_email_status`, or inspect the relevant queue row through authorized D1 access. Check the linked task’s last run and whether its result matches that run. Check Gmail **Sent** using the unique subject reference, then confirm receipt separately. An active claim can make pending rows temporarily unavailable. |
| Player sees **Player account inactive** | Open **Admin → Update player profile** and check **Active player**. | Reactivate the profile if appropriate. If the player reaches registration instead, compare their verified sign-in email and roster link. Read [account lifecycle](data.md#account-lifecycle) before creating a duplicate entry. |
| **This card changed** or a rejected score save | Let the app reload saved state, then review the selected player and hole. | Another save may have changed the target card version. Reapply the intended change after checking the latest value. See [round and card actions](api.md#round-and-card-actions). |
| Course edits differ on an existing scorecard | Compare the round’s saved course snapshot with the current course record. | Existing scorecards use saved par and indexes. New rounds use the edited course. The distance dialog can use the current course’s green coordinates. |
| Scoring stays paused | Check the connection and wait for the saved state to reload. | Dismissing a banner clears the message. Reconnect or retry state loading to restore score entry. See [selection and refresh](architecture.md#selection-and-refresh). |
