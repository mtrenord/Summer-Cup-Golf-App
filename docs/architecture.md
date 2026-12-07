# Architecture and interface

Summer Cup uses browser JavaScript, a Cloudflare Worker, and Cloudflare D1. The app renders HTML in the browser. The Worker serves the static shell, authorizes requests and persists changes. Club-wide state is loaded from the Worker and used to calculate the scorecard and standings views.

```mermaid
flowchart LR
    SignIn[ChatGPT sign-in via Sites] --> Browser[Browser shell and app.js]
    Browser -->|GET state and POST actions| Worker[Cloudflare Worker]
    Worker -->|Reads and guarded writes| DB[(Cloudflare D1)]
    DB -->|New request queues admin alerts| Queue[Registration alert rows]
    Task[Hourly scheduled task] -->|Admin-authorized MCP calls| Worker
    Queue -.->|Claimed alerts| Task
    Task -->|Search Sent and send notices| Gmail[Gmail]
```

[HTML shell](../index.html) · [Browser entry point](../app.js) · [Worker](../worker.mjs) · [Hosting manifest](../.openai/hosting.json)

## Browser shell

- **Home, player name and menu.** The Home button calls `go('Rounds')`. The header displays the signed-in roster name once state loads. Menu buttons call `go` to render a view. Escape or a click outside the menu closes its native disclosure.
- **Notifications.** The shell keeps a polite, atomic `role="status"` region mounted. `note` sets the message and toggles the labelled **Dismiss message** button. When dismissal removes a focused button, focus returns to the main region.
- **Main view.** `draw` replaces the contents of `#app` with the selected view. Links and buttons use native controls. Data such as player and course names is escaped before it is interpolated into HTML.
- **Styles.** `style.css` defines the small-screen layout, touch targets, focus indicators, tables, dialogs and state-specific styling. See the [CSS reference](source-reference.md#css-components).

## Screens, controls and requests

| Screen | What the user sees | Handler or state | Request, if any |
| --- | --- | --- | --- |
| Club sign-in | **Sign in with ChatGPT** | `loginView` | Platform-owned sign-in link. The app then requests `GET /state`. |
| Registration | **Register now**, **Not now**, a name and handicap form, a pending status, or an inactive status | `registrationView`, `go`, form `register` | Form sends `register`. Viewing or dismissing the form is local. |
| Rounds | **Create round**, open round leaderboards and join/resume links, **View full standings** | `roundsView`, `openRound`, `join`, `homeSeasonBoard` | **Join round** sends `join`. Other links change views. |
| Create round | Course, season, starting hole, roster search, player checkboxes and per-player round handicaps | `setupView`, `playerPicker`, `updatePicker`, form `newRound` | **Start round** sends `round`. A successful save opens its leaderboard. |
| Scoring | Hole arrows and circle, player picker, handicap, strokes, shots, hole and total points, scoring buttons and novelties | `scoreView`, `moveHole`, `selectScoringPlayer`, `editScore`, `changeStatus` | Stroke changes, **Par**, **Pick up**, **Clear score** and novelty toggles send `score`. **Finish** goes to confirmation. |
| Scoring dialogs | Stroke index beside **Shots**, **Distance** when green coordinates are available, and the hole where a locked novelty was used | `showStrokeIndex`, `selectedGreen`, `showGreenDistance`, `showNoveltyUse` | No app endpoint. The distance dialog uses the browser’s location API until it closes. |
| Scorecard | Score rows and totals, **Back to scoring** or an edit action, **Round leaderboard** | `cardView`, `go` | Local navigation. Editable hole links select that hole before opening scoring. |
| Round leaderboard | Live or final standings, player scorecards and **Manage participation** | `boardView`, `changeStatus`, `join` | **Join round** sends `join`. **Withdraw** and **No-show** go to confirmation. |
| Confirm status | Player, action summary, **Cancel**, confirmation button | `statusReview`, `statusView`, `confirmStatus` | Sends `finish`, `withdraw` or `absent` with the reviewed card version. |
| Season | Season selector, qualification thresholds and points-per-hole standings | `seasonView`, `seasonTable`, `sid` | Local selection and calculation. |
| History | **My finished rounds** and **Final round leaderboards** | `historyView`, `historyPanel`, `sizeHistoryLists` | Local navigation. The panel retains its open state and scroll offset during refresh. |
| My profile | **Display name**, **Social playing handicap**, and **Sign out** | `profileView`, form `profile`, `logout` | Save sends `profile`. sign-out uses the platform route. |
| Admin | Pending registrations, create/edit profiles, courses and seasons, default settings | `adminView`, form dispatch in `app.js` | Sends `player`, `profile`, `course`, `season`, `defaultCourse` or `default`. |
| Edit player profile | Roster email, active switch and admin grant where applicable, name and handicap | `profileView` in administrator mode | `profile` includes original values for conflict checks and changed optional fields. |
| Pending registrations | Applicant details and **Approve** | `registrationsView` | Sends `approveRegistration`. |
| Edit course or season | Relevant fields and **Save changes** | `editRecord`, `editView`, `recordFields` | Sends `course` or `season` with original record revision. |
| Help | Player topics and additional club administration topics when applicable | `helpView` | Local disclosures. |

The server rules for these actions are listed in [API and permissions](api.md).

## Selection and refresh

`rid`, `pid` and `hole` hold the current round, card and hole. Opening a round card from the roster resets the hole to the round’s start. Switching the scoring player changes only `pid`. Opening the scorecard from the hole circle or **Total points** keeps all three selections. **Back to scoring** preserves them, and a scorecard hole link explicitly updates `hole`.

`refresh` requests state on startup, on reconnect, after a save and every 2.5 seconds while the page is visible and no save is in flight. It uses a request generation counter (`serial`) to discard superseded responses. Passive refresh redraws live screens when their data changes. The editable forms stay stable until navigation or a forced refresh.

`send` permits one write at a time. A successful write triggers a forced state refresh. A rejected write shows the error and reloads authoritative values. If the connection fails, `offline` pauses score actions. Reconnect refreshes the saved card before enabling scoring again.

On the scoring screen, the player picker remains a native select, with the player name and chevron rendered over it. A selected novelty exposes `aria-pressed`. A used novelty keeps its label and corner lock. Its contextual description identifies the usage limit. It opens a dialog rather than changing the score. **Go to hole** updates only the selected hole. **Close** and **Escape** return focus to the locked control. Closing the location modal clears its watch. An inactive state transition also closes an open modal and replaces the club views.

## Course discovery and administration

The **Club administration** screen opens the course-search dialog. The Worker’s same-origin course endpoint checks the active administrator role before fetching provider results. Administrators can import directly, link, and refresh with side-by-side hole values. Round setup groups linked tees by the provider course and continues to use the local tee ID. [Course integration](golf-course-api.md)

## Ambrose rounds

The season determines whether round setup opens **Set up groups**. The server validates each roster assignment, saves the group and handicap snapshots, and uses group IDs for the shared cards. The browser reuses the Stableford calculation for group scoring, then displays group scorecards and team or player season standings. [Ambrose scoring guide](scoring.md#ambrose-stableford)
