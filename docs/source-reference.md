# Source reference

Use this index to find the implementation. The linked source comments explain the rules in place. The [architecture guide](architecture.md) maps user-facing controls, and the [API guide](api.md) lists command fields and authorization.

## First-party files

| File | Purpose and entry point |
| --- | --- |
| [`index.html`](../index.html) | Public HTML shell. Served by the Worker at the root and loads the styles and deferred browser script. |
| [`app.js`](../app.js) | Browser rendering, form dispatch, view state, scoring calculations and client-side synchronization. |
| [`ambrose-ui.js`](../ambrose-ui.js) | Ambrose setup, reassignment, group leaderboard and group scorecard views. |
| [`ambrose.mjs`](../ambrose.mjs) | Ambrose season validation, group handicaps and guarded group reassignment. |
| [`course-tools.js`](../course-tools.js) | Admin course search, tee imports and refresh, and provider-write confirmation dialogs. |
| [`golf-courses.mjs`](../golf-courses.mjs) | Server-side GolfCourseAPI client, course catalogue, caches and request limits. |
| [`style.css`](../style.css) | Shared components, responsive layouts and interaction states for the shell and generated views. |
| [`worker.mjs`](../worker.mjs) | Authenticated HTTP and MCP endpoints, validation, and D1 persistence. |
| [`geelong-courses.json`](../geelong-courses.json) | Bundled regional course seed with provenance, ordered holes and optional green coordinates. Loaded by the build and first member state request. |
| [`build.mjs`](../build.mjs) | Build entry point. Embeds the seed and public assets with the Worker, then copies the hosting metadata and migrations. |
| [`dev.mjs`](../dev.mjs) | Local HTTP entry point. Starts the built Worker with in-memory SQLite and a synthetic preview identity. |
| [`verify.mjs`](../verify.mjs) | Integration-test entry point. Runs the built Worker and selected browser functions with fictional fixtures. |
| [`package.json`](../package.json) | Declares the package as private and ESM. Defines dev, build and test commands. |
| [`.openai/hosting.json`](../.openai/hosting.json) | Binds the Sites project, Cloudflare D1 and MCP capability. R2 is unset. |
| [`.gitignore`](../.gitignore) | Keeps generated dist output, Python cache and local SQLite files out of Git. |
| [`drizzle/0000_club.sql`](../drizzle/0000_club.sql) | Defines the initial roster, record store and settings. |
| [`drizzle/0001_registrations.sql`](../drizzle/0001_registrations.sql) | Adds registration requests with unique subject and address. |
| [`drizzle/0002_barwon_blue_20261127.sql`](../drizzle/0002_barwon_blue_20261127.sql) | Reserves the historical round migration slot in the public snapshot. |
| [`drizzle/0003_barwon_blue_greens.sql`](../drizzle/0003_barwon_blue_greens.sql) | Updates green coordinates and the revision of the matching course. |
| [`drizzle/0004_player_active.sql`](../drizzle/0004_player_active.sql) | Adds the active-player flag and its binary constraint. |
| [`drizzle/0005_registration_email_alerts.sql`](../drizzle/0005_registration_email_alerts.sql) | Defines the alert outbox and trigger for new registrations. |
| [`drizzle/0006_golf_course_api.sql`](../drizzle/0006_golf_course_api.sql) | Defines the course catalogue, tee request queue, cache and rate limits. |
| [`drizzle/meta/_journal.json`](../drizzle/meta/_journal.json) | Specifies migration order and statement breakpoint metadata for Sites and local SQLite. |

The [README](../README.md) links to the maintained guides. The build does not include this documentation in the assets it serves.

## Course integration

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`golfLocation`](../golf-courses.mjs#L24) | External course coordinates describe the facility, never the centre of a green. | Provider course summaries and details. |
| [`golfHole`](../golf-courses.mjs#L43) | Retain the original yardage and distinguish metres supplied by the provider from a conversion. | Normalizes provider par, index and distance values. |
| [`golfBudget`](../golf-courses.mjs#L98) | Atomic per-minute budgets are shared across Worker instances. | Administrator and upstream request limits. |
| [`golfUpstream`](../golf-courses.mjs#L111) | The caller supplies only a fixed API operation, encoded provider ID and validated parameters. | Every server request to the course provider. |
| [`golfPaid`](../golf-courses.mjs#L170) | The API contract exposes entitlement through a 403 on proximity, rather than an account endpoint. | Subscription-gated nearby search and upstream edits. |
| [`golfDraft`](../golf-courses.mjs#L204) | The draft retains local overrides by comparing the saved course to its last provider snapshot. | Local import, link and refresh comparison. |
| [`golfVersion`](../golf-courses.mjs#L244) | Import checks both the local revision and the provider snapshot reviewed in the form. | Review snapshot checks before saving or sending. |
| [`golfProviderInput`](../golf-courses.mjs#L278) | Only fields writable in the OpenAPI contract are forwarded. The provider owns facility coordinates. | Validates the payload before creating a provider preview. |

## Course dialogs

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`openCourseTools`](../course-tools.js#L65) | Own the dialog's temporary navigation, preview and busy state without modifying a scorecard. | Admin search, import, link, refresh and upstream review entry point. |
| [`showCourseProviderActions`](../course-tools.js#L246) | Discover paid controls after the editor renders. The server also checks every upstream write. | Course editor actions after subscription discovery. |

## Browser state and helpers

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`$`](../app.js#L4) | Find a permanent shell element or an element in the currently rendered view by ID. | Shell, view updates and focus management. |
| [`esc`](../app.js#L6) | Escape data inserted into HTML text, quoted attribute values, or generated button actions. | Markup helpers, views and modal content. |
| [`nameOf`](../app.js#L13) | Resolve roster IDs as numbers or string keys from round cards. Use an empty label for missing entries. | Roster names in scoring, leaderboards, history and the header. |
| [`round`](../app.js#L15) | Read the selected round from the latest server snapshot using rid. | Round selection, score editing and round views. |
| [`card`](../app.js#L17) | Read pid’s card in the selected round. Scoring and scorecard views require a valid selection. | Scoring, scorecards and join version lookup. |
| [`today`](../app.js#L19) | Format a stored epoch timestamp in the Australian date format using the browser’s timezone. | Round list, scorecard, registration review and history. |
| [`button`](../app.js#L21) | Build a native button from a trusted inline action, with an escaped label and optional disabled state. | View renderers that build non-submit controls. |
| [`section`](../app.js#L23) | Wrap prepared HTML in a titled panel and escape the heading. | Page renderers. |
| [`options`](../app.js#L25) | Build options from records with id and name fields. Match string and numeric IDs for forms. | Roster, course and season pickers. |
| [`courseOptions`](../app.js#L274) | Keep existing local course IDs while grouping imported tees in the round picker. | Groups imported tees in the new-round course picker. |
| [`input`](../app.js#L41) | Render a required labelled field. The caller supplies the field name, type and trusted extra attributes. | Registration, profile, round and admin forms. |
| [`form`](../app.js#L45) | Render a form with a stable ID for the central submit handler and its primary submit button. | Screen templates that post through the form dispatcher. |
| [`table`](../app.js#L47) | Wrap prepared rows in a horizontally scrollable table with escaped column headings. | Scorecards and leaderboard helpers. |
| [`row`](../app.js#L49) | Wrap prepared cell HTML in a table row. Callers escape data-bearing values before passing them here. | Scorecards, standings and history. |
| [`admin`](../app.js#L37) | Read the current player’s administrator flag for presentation. The Worker also enforces permissions. | Navigation, profile mode, administrator screens and round permissions. |
| [`manager`](../app.js#L39) | Determine whether the viewer has round-management controls as the creator or a club administrator. | Board participation controls and finished-card editing. |
| [`shots`](../app.js#L139) | Allocate full handicap cycles across 18 holes, then distribute positive extras to low indexes. Apply negative handicap extras to the highest indexes, returning a signed adjustment. | `result` and the scoring header. |
| [`result`](../app.js#L142) | Derive adjusted strokes and Stableford points from the round snapshot and card. Distinguish an absent score from a pickup, which is a scored hole worth zero points. | `totals`, `scoreView` and `cardView`. |
| [`holePointsDisplay`](../app.js#L149) | Give zero points an accessible icon and use a dash for an unscored hole. | Scoring stats and hole rows in the scorecard. |
| [`totals`](../app.js#L154) | Sum an inclusive hole range. Count pickups as played and keep partial numeric stroke totals. | Scoring stats, status review, round and season leaderboards, and history. |
| [`strokes`](../app.js#L160) | Format a stroke total and mark the sum as partial if any hole was picked up. | Scorecard totals, leaderboard and history cells. |
| [`nNames`](../app.js#L303) | Map the stored novelty codes to the names shared by scoring and scorecards. | Novelty buttons and scorecard flag labels. |
| [`participates`](../app.js#L305) | Treat playing and finished members as round participants. A finished player may mark other active cards. | `canScore` and the leaderboard’s **Open scoring** action. |
| [`canScore`](../app.js#L307) | Match the Worker’s scoring rules for active cards and manager corrections to finished cards. | Scoring and scorecard display and `editScore`. |
| [`historyPanels`](../app.js#L565) | Remember disclosure and scroll positions only while the History screen is active. | `draw` saves or clears it, and `historyPanel` restores disclosure state. |

### Browser state fields

| Field | Meaning |
| --- | --- |
| [`state, page, rid, pid, hole, sid`](../app.js#L11) | Last server response, current view, selected round, selected player, one-based hole and selected season. |
| `pending`, `online`, `serial` | Current write lock, connectivity indicator and request generation number. |
| `statusReview` | Pending finish, withdrawal or no-show summary with the prior view and the card version it reviewed. |
| `editing`, `profilePlayer` | Course or season edit snapshot and target ID for the roster profile editor. |
| `cardFromScoring` | Enables **Back to scoring** after scorecard navigation from a hole or points button. |
| `selectedHistory` | Declared in the browser state group and currently has no readers or writers. |
| `historyPanels` | Map of expanded state and scroll offsets by History panel ID. |

## Browser screens and workflows

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`note`](../app.js#L27) | Update the persistent screen-reader status region and show its dismiss button only while a message is present. | Saves, errors, connectivity and dismiss actions. |
| [`dismissMessage`](../app.js#L32) | Clear the banner. Move focus from its disappearing button to the main region without scrolling. | The shell’s **Dismiss message** button. |
| [`api`](../app.js#L51) | Use GET for state and JSON POST for commands. A 401 clears the cached player state and shows sign-in. | `refresh` and `send`. |
| [`loginView`](../app.js#L59) | Replace member navigation and content with the Sites sign-in link when identity is missing. | Startup failure, 401 handling and logged-out rendering. |
| [`registrationView`](../app.js#L65) | Render the inactive, pending, dismissed, or new-registration screen for a non-member state response. | `draw` when a registration status replaces the member snapshot. |
| [`registrationsView`](../app.js#L81) | List pending requests for club administrators and route approvals through the normal save flow. | **Pending registrations** view. |
| [`refresh`](../app.js#L89) | Fetch the canonical state, reject superseded responses, and redraw live views when their data changes. Keep form screens stable during passive polling. A forced refresh reconciles changes after a save. | Startup, the visible-tab timer, reconnect and saves. |
| [`send`](../app.js#L101) | Run one mutation at a time and supersede any earlier read. Fetch authoritative data after success or failure. | Submit dispatch and inline round, card and approval actions. |
| [`offline`](../app.js#L109) | Pause scoring when the connection fails. Show the warning once per outage so dismissal persists. | Browser offline event and failed refresh recovery. |
| [`closeMenu`](../app.js#L116) | Close the native menu disclosure and return focus to its summary when it was open. | Navigation, Escape and menu focus handling. |
| [`go`](../app.js#L127) | Switch between in-app views without a page reload. Record when the selected scorecard came from scoring. | Menu, home, buttons and form-driven transitions. |
| [`openRound`](../app.js#L134) | Select a round and player, reset the hole to that round’s start, and open the requested view. | Round listing and history links. |
| [`moveHole`](../app.js#L136) | Move around the 18-hole sequence with wraparound at holes 1 and 18. | Scoring screen arrows. |
| [`draw`](../app.js#L162) | Render the active view from the current state snapshot. Preserve History disclosure and scroll state across redraws. | Navigation, state refresh and local selection handlers. |
| [`helpView`](../app.js#L185) | Build the player Help topics and append club-management topics for administrators. | **Help** menu view. |
| [`topic`](../app.js#L187) | Turn a Help topic into a native expandable disclosure. | `helpView` accordion content. |
| [`roundsView`](../app.js#L231) | Show open rounds with the appropriate join, resume, or review action and the default season summary. | Home rendering and linked fallback from admin-only registration view. |
| [`playerPicker`](../app.js#L243) | Show eligible active players and preselect the viewer. Store one editable round handicap per selected player. | `setupView`. |
| [`updatePicker`](../app.js#L255) | Filter the starting roster in place while keeping selected rows visible and unselected handicap inputs disabled. | Roster search input and player checkbox events. |
| [`setupView`](../app.js#L286) | Render the new-round form with round defaults and the starting roster controls. | **Create round** view. |
| [`join`](../app.js#L301) | Request a card for the current player and open scoring at the round’s configured start after saving. | **Join round** from round listing or board. |
| [`selectScoringPlayer`](../app.js#L312) | Change the active card while leaving the current round and hole selected. | Scoring player select. |
| [`selectedGreen`](../app.js#L314) | Prefer the current course’s valid green coordinates, falling back to the snapshot if the course is absent. | Distance button visibility and dialog setup. |
| [`greenDistance`](../app.js#L320) | Compute the great-circle distance between two coordinates in decimal degrees, rounded to metres. | Location watch callback in `showGreenDistance`. |
| [`showGreenDistance`](../app.js#L328) | Track device location while the native modal is open, updating its live region with distance or error text. Releasing the watch on close stops updates for both the close button and Escape. | **Distance** button. |
| [`showStrokeIndex`](../app.js#L362) | Show the current hole’s stored stroke index in a modal with an accessible heading. | Info button next to **Shots**. |
| [`usedNoveltyHole`](../app.js#L375) | Find usage on another hole of this card. Asterisk checks the current nine. | `scoreView` and `showNoveltyUse`. |
| [`showNoveltyUse`](../app.js#L381) | Show existing usage without changing the card. Only Go to hole changes the selection. | Locked novelty controls on the scoring screen. |
| [`scoreView`](../app.js#L409) | Render the current hole, selected player, calculated metrics and scoring controls. Used novelty buttons open the usage dialog instead of sending a score edit. | **Score** page rendering. |
| [`step`](../app.js#L422) | Give each stroke stepper button an accessible action name. | `scoreView` stroke decrease and increase buttons. |
| [`editScore`](../app.js#L446) | Convert a scoring control into a replacement score, pickup, novelty toggle or deletion. Send the card version and require a reason when correcting a finished card. | Stroke controls and novelty buttons. |
| [`changeStatus`](../app.js#L462) | Open confirmation for a finish, withdrawal or no-show, remembering the player and reviewed version. | Finish or participation controls. |
| [`statusView`](../app.js#L469) | Show the intended transition, relevant card totals and the cancel and confirmation controls. | **Confirm status** view. |
| [`confirmStatus`](../app.js#L480) | Reject a card that changed since confirmation opened. Save the status change and return to the leaderboard. | The action button on the confirmation screen. |
| [`cardView`](../app.js#L486) | Render the selected card’s hole rows, half-round subtotals and total. Editable holes link back to scoring. | Scorecard view from a hole circle, points, board or history. |
| [`boardView`](../app.js#L501) | Rank cards by round points. Show participation actions appropriate to the viewer, card status and round closure. | Round standings from new round, scorecard, scoring, rounds or history. |
| [`seasonView`](../app.js#L516) | Select a season by ID, default or fallback and display its qualification thresholds and full table. | **Season** menu and the home leaderboard shortcut. |
| [`homeSeasonBoard`](../app.js#L522) | Provide the compact points-per-hole summary for the default season on the Rounds screen. | `roundsView`. |
| [`seasonTable`](../app.js#L530) | Aggregate finished cards for the selected season. Qualifying rounds count towards eligibility separately. Rank by the exact points-to-holes ratio, then format the display to two decimal places. | `seasonView` and the compact home leaderboard. |
| [`sizeHistoryLists`](../app.js#L567) | Measure the sixth row to cap tall lists while retaining scrolling. Recalculate after expansion or resize. | Post-render sizing, resize events and History disclosures. |
| [`historyPanel`](../app.js#L579) | Render a keyboard-scrollable region inside a disclosure, restoring the open state when available. | `historyView`. |
| [`historyView`](../app.js#L584) | List the viewer’s finished cards and leaderboards for all closed rounds. | **History** menu view. |
| [`profileView`](../app.js#L593) | Render self-service fields or the administrator’s editor. Original values support conditional updates on save. | **Profile** menu and administrator roster editing. |
| [`defaultSnapshot`](../app.js#L612) | Store the currently configured default course with the form so the server can detect a concurrent change. | Course editor and standalone default course form. |
| [`confirmCourseChange`](../app.js#L616) | Ask before replacing or clearing an existing default. Resolve false on cancel or Escape. | Course and default-course save dispatch. |
| [`recordFields`](../app.js#L631) | Render either season eligibility fields or all 18 course rows, including optional distance and coordinate fields. | Create and edit course or season forms. |
| [`editRecord`](../app.js#L643) | Capture the original course or season record for editing, including its optimistic revision. | Course and season selection controls in Admin. |
| [`editView`](../app.js#L649) | Render the selected course or season editor and its save and cancel actions. | Shared course and season editor. |
| [`adminView`](../app.js#L659) | Group administrator controls into disclosures for roster management, course setup, seasons and defaults. | **Admin** menu view. |
| [`detail`](../app.js#L661) | Group related administrator actions in a native disclosure. | `adminView` form group rendering. |
| [`logout`](../app.js#L675) | Navigate the top-level window to the platform sign-out route so the Sites session can be cleared. | Profile and inactive confirmation screen sign-out button. |

### Browser event entry points

| Handler | Entry point |
| --- | --- |
| [`document.addEventListener('keydown'`](../app.js#L121) | Escape closes the navigation disclosure. |
| [`document.addEventListener('click'`](../app.js#L122) | A click outside closes the disclosure. |
| [`window.addEventListener('resize'`](../app.js#L577) | Resizes the open History scroll regions. |
| [`document.addEventListener('submit'`](../app.js#L678) | Dispatches all forms by form ID, converts browser fields to request values and shows validation errors. |
| [`window.addEventListener('offline'`](../app.js#L745) | Pauses scoring and issues a notification. |
| [`window.addEventListener('online'`](../app.js#L746) | Reloads state on reconnect. |
| [`setInterval(`](../app.js#L747) | Polls every 2.5 seconds with visible, loaded state and no write pending. |
| [`refresh(true).catch`](../app.js#L748) | Starts the initial state load and shows the sign-in view if loading fails before a snapshot exists. |

## Worker

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`check`](../worker.mjs#L4) | Cloudflare Worker for state, mutations and registration-alert MCP tools. build.mjs prepends the course seed and HTTP assets. The hosting manifest binds D1 as env.DB. Throw a user-facing validation error so the request boundary can translate it into a response. | Request and action validation. |
| [`integer`](../worker.mjs#L6) | Validate a whole number in the caller’s inclusive range and return it unchanged. | Handicaps, thresholds, start and scoring values. |
| [`label`](../worker.mjs#L8) | Trim required names and correction reasons and enforce the shared length limit. | Names, creation, registration and correction reasons. |
| [`loginEmail`](../worker.mjs#L10) | Normalize roster email addresses and reject values outside the supported format and length. | New roster records and administrator email updates. |
| [`response`](../worker.mjs#L16) | Return JSON with caching disabled so identity-specific responses are never reused. | App HTTP results and MCP protocol envelopes. |
| [`currentPlayer`](../worker.mjs#L19) | Resolve the platform subject first. Match by verified email only when linking an active unlinked roster entry. Return an inactive sentinel for a matching disabled email without linking it. | App request routing and MCP tool authorization. |
| [`bySubject`](../worker.mjs#L21) | Look up the stable per-Site identity. An already linked account keeps its link if its roster email changes. | `currentPlayer` resolution before and after conditional linking. |
| [`approveRegistration`](../worker.mjs#L30) | Apply approval in one D1 batch. Create a member or link an eligible existing profile, then remove the request only after a verified match. | The administrator approval action. |
| [`getRecord`](../worker.mjs#L43) | Load a specific record kind, deserialize its body, and return the row’s authoritative ID and revision. | Course and season checks and the round update retry path. |
| [`create`](../worker.mjs#L48) | Insert a JSON-backed record and return its assigned database ID. | New courses and seasons via `saveClubRecord`. |
| [`preloadCourses`](../worker.mjs#L53) | Seed regional courses on the first member state request. Preserve existing same-name courses and older seed installs. | `getState` on a signed-in member read. |
| [`activateStartingCards`](../worker.mjs#L68) | Treat legacy invited cards in open rounds as playing. Closed rounds retain their stored historical statuses. | State serialization and round mutation. |
| [`getState`](../worker.mjs#L75) | Return the roster, courses, seasons and rounds for rendering. Include roster email and registration details only for admins. | Authenticated member `GET /state`. |
| [`updateCard`](../worker.mjs#L90) | Validate and mutate one card within a round loaded by the caller. Update versions and derive when the round closes. | Round commands handled by `action`. |
| [`saveClubRecord`](../worker.mjs#L143) | Insert a course or season or save an edit only if its submitted record revision still matches. | Standard course and season create and edit actions. |
| [`action`](../worker.mjs#L151) | Dispatch authenticated member commands. Check administrator requirements before reaching club-management cases. | Authenticated member `POST /action`. |
| [`registrationEmailTools`](../worker.mjs#L297) | Describe the Site MCP tools used by the Gmail task. Discovery provides schemas without returning roster data. | MCP tool discovery via `tools/list`. |
| [`pendingEmailAlerts`](../worker.mjs#L316) | Select unsent alerts with recipients who still hold an active administrator role. | Email count and claim queries. |
| [`registrationEmailTool`](../worker.mjs#L319) | Count or lease pending alerts and record successful delivery by claim. The separate task handles Gmail access. | Admin-authorized MCP tool execution. |
| [`registrationEmailMcp`](../worker.mjs#L352) | Serve MCP discovery and tool calls. Verify the active club administrator for each call before accessing alert data. | `POST /mcp`. |
| [`reply`](../worker.mjs#L356) | Echo the JSON-RPC request ID in successful protocol responses and tool results. | `registrationEmailMcp` protocol and tool result formatting. |
| [`fetch`](../worker.mjs#L373) | Worker entry point. Serve embedded assets, route MCP calls, and enforce Site identity on application state and actions. | The Sites Worker runtime, local HTTP adapter and test harness. |

## Build preview and test helpers

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`regionalCourses`](../build.mjs#L4) | Parse the bundled seed once at build time so the Worker can insert it without a filesystem. | Build script and Worker course preloading. |
| [`assets`](../build.mjs#L6) | Associate public paths with their content types and source bytes for the Worker’s asset route. | Build script and Worker public asset route. |

## Local preview helpers

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`prepare`](../dev.mjs#L12) | Adapt Node SQLite statements to the subset of the D1 API used by the Worker. | The preview database binding and each bound statement wrapper. |
| [`DB`](../dev.mjs#L17) | Provide the D1-shaped binding expected by the Worker. Preview batches run each statement in order. | The Worker invoked by the local HTTP server. |

## Test helpers

| Symbol | Role | Entry point or caller |
| --- | --- | --- |
| [`stmt`](../verify.mjs#L15) | Adapt local SQLite statements to D1-shaped results and change metadata. | The SQLite test adapter used by the Worker. |
| [`DB`](../verify.mjs#L17) | Provide the Worker’s local DB binding, including results for statements using RETURNING. | Every Worker request made by the integration tests. |
| [`call`](../verify.mjs#L19) | Invoke the Worker as a fixture identity. Assert the expected success or failure and return the parsed body. | Test scenarios that act as fixture members, applicants and administrators. |
| [`act`](../verify.mjs#L34) | Post a card action against the fixture round with the caller, target player and expected card version. | Actions focused on the first fixture round. |
| [`signupUI`](../verify.mjs#L268) | Evaluate one browser registration action or render expression against the shared VM fixture. | Registration view and transition checks in the browser VM. |
| [`mcp`](../verify.mjs#L362) | Construct a JSON-RPC request with optional fixture identity and return the Worker’s tool result. | Discovery and tool requests in the registration alert tests. |
| [`mcpTool`](../verify.mjs#L375) | Call a named registration-email tool via its JSON-RPC envelope. | Queue, claims and acknowledgement checks. |
| [`mark`](../verify.mjs#L390) | Post a delivery acknowledgement for the claimed fixture registration and recipient. | Delivery acknowledgement cases. |

## CSS components

| Rules | Use |
| --- | --- |
| [`base layout and typography`](../style.css#L1) | Border-box sizing, dark page, panel, heading and base text styles. |
| [`buttons, inputs, labels and disclosures`](../style.css#L3) | Shared native targets and colours, current navigation, pressed and disabled rules. |
| [`.row, table, .scroll, .total`](../style.css#L5) | Wrapping control rows, horizontally scrollable tables and highlighted totals. |
| [`.holegrid and coordinate inputs`](../style.css#L7) | Shrinking tracks and fields for the course editor. |
| [`#login, .controls, .badge, button.link and focus rings`](../style.css#L9) | Legacy sizing and utility styles, link-like buttons and keyboard focus visibility. |
| [`#alert, #alert-message, #alert-dismiss`](../style.css#L12) | A message-only banner, wrapping text and a stable dismiss target. |
| [`header, .home-button, #who, #menu, .hamburger, #nav`](../style.css#L18) | Site header and the layered, keyboard-focusable disclosure menu. |
| [`main scoring layout and .hole-switch`](../style.css#L30) | Compact scoring layout, hole circle and arrow controls. |
| [`#scoring, .player-line, .player-picker, handicap badge`](../style.css#L41) | Scoring card surface, visual player chooser and transparent native select. |
| [`.stepper`](../style.css#L50) | Large + and − controls and tabular strokes display. |
| [`.score-stats, .total-points, .shots-label, .stroke-info`](../style.css#L54) | Equal stat tiles, scorecard shortcut and stroke index info control. |
| [`.quick-score, .round-links and .adjusted`](../style.css#L62) | Par and pickup controls, adjusted-strokes strip and secondary links. |
| [`.novelties and .novelty-lock`](../style.css#L69) | Pressed outline and corner lock for used novelties without changing their layout. |
| [`main primary button, .badge and input accent`](../style.css#L79) | Shared colour adjustments on the dark page. |
| [`.invite-list, .invite-row, .invite-choice, .invite-hcp, .invite-count`](../style.css#L84) | Roster search layout, checked-row highlight and explicit visibility rules. |
| [`.history-list`](../style.css#L97) | History scrolling and sticky header. |
| [`.green-coordinates`](../style.css#L102) | Responsive grid that lets coordinate fields stack and shrink. |
| [`.green-distance, .stroke-index, .novelty-use, .distance-reading, .distance-close`](../style.css#L110) | Modal sizing, backdrop, centred distance reading and accessible close styling. |
| [`480px breakpoint`](../style.css#L118) | Reduces quick-score action padding on compact screens. |
| [`.player-status and .player-status-value`](../style.css#L123) | Checked style, switch thumb and selected status label. |

## Test groups

| Area | Assertion focus |
| --- | --- |
| [`Migration setup`](../verify.mjs#L8) | Apply each migration and verify the active default for an existing player. |
| [`Scoring and access`](../verify.mjs#L24) | Score entry, stale versions, novelty limits, pickups, closure and manager corrections. |
| [`Course and season editing`](../verify.mjs#L62) | Course seed, snapshot stability, conflicts and changes to qualification. |
| [`Finish and withdrawal`](../verify.mjs#L91) | Confirmation pages, refresh and group closure after status changes. |
| [`Shared scoring`](../verify.mjs#L106) | Player selection, separate scores and versions, stroke index modal and permission checks. |
| [`Legacy rounds`](../verify.mjs#L171) | Previously invited cards in open rounds become scoreable. |
| [`Profile editing`](../verify.mjs#L191) | Authorization, email validation, linkage, conflict detection and handicap snapshot preservation. |
| [`Open-round joins`](../verify.mjs#L229) | Discoverability, simultaneous joins, retry and closed-round guard. |
| [`Season settings`](../verify.mjs#L252) | Home board follows the saved default while full standings retain their own selection. |
| [`Registration`](../verify.mjs#L264) | Pending state, repeat submission, approval and linking to an existing roster profile. |
| [`Active roster`](../verify.mjs#L319) | Deactivation, access restrictions, reactivation, preservation of data and the last-admin guard. |
| [`Registration alerts`](../verify.mjs#L358) | Admin-only tool access, duplicate suppression, concurrent claims, expiry and delivery acknowledgement. |
