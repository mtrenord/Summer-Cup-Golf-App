# API and permissions

The Worker expects identities established by Sites. The platform supplies a site-scoped ChatGPT subject and verified email. The browser calls same-origin endpoints. Application roles come from the roster in D1.

## HTTP routes

| Method and path | Caller | Result and side effects |
| --- | --- | --- |
| `GET /`, `GET /app.js`, `GET /course-tools.js`, `GET /ambrose-ui.js`, `GET /style.css` | Anyone who can reach the Site | Embedded assets with their content types, `Cache-Control: no-cache` and `X-Content-Type-Options: nosniff`. The public shell loads before club data. |
| `GET /course-api`, `POST /course-api` | Active club administrators. | Looks up courses and tees, previews or applies local imports and refreshes, and supports confirmed upstream writes. |
| `GET /state` | Authenticated identity | Member snapshot or limited registration status. The request may link an active unlinked roster entry with a matching verified email. The first authorised member read can seed courses. |
| `POST /action` | Authenticated identity. An active member is required except when registering. | Validates a JSON command, saves it and returns an ID when applicable. |
| `POST /mcp` | Sites MCP connection. Tool calls require an active club admin. | JSON-RPC discovery, tool schemas and registration email status, claims or delivery acknowledgements. |
| `/signin-with-chatgpt`, `/signout-with-chatgpt` | Browser top-level navigation | Sites owns these routes. The app provides a link or navigation to them. |

App JSON responses use `Cache-Control: no-store`. Error bodies contain `{error}`. Missing identity yields **401** for club endpoints. An inactive player receives **403** on writes, and an unregistered identity receives **403** for member-only commands. Validation, conflicts and unexpected Worker errors become **400**. visible D1 errors are replaced by a generic database message. An unrecognised route with an authenticated identity returns **404**.

`POST /action` requires `Content-Type: application/json` and a request body shorter than 65,536 characters. If the browser supplies an `Origin` header, it must match the request URL’s origin. `/mcp` uses its own protocol and authorization boundary.

[Worker route and validation code](../worker.mjs) · [Browser request adapter](../app.js)

## Course commands

The `op` query parameter selects the operation. Admin GET commands are `access`, `search` with `q`, `details` with `id`, and `nearby` with `latitude` and `longitude`. The server returns **403** for a visitor, regular member or inactive administrator.

Admin POST commands include `preview` and `save` for a local course, and `provider-draft`, `provider-review` and `provider-apply` for upstream writes. The retired submission and review commands return **404** for administrators. Saves validate the local revision and the provider preview. An upstream confirmation is single use, expires after ten minutes, and is tied to the reviewing administrator. Course-specific errors preserve their response status, such as **409** for a stale preview or **429** for a rate limit. [Course integration](golf-course-api.md)

## State response

A member snapshot contains `me`, the current player ID, and arrays named `players`, `courses`, `seasons`, and `rounds`. `defaultCourse` is omitted when the setting is missing and can be null when it was cleared. The selected default season carries `default: true`.

- Roster entries expose `id`, `name`, `hcp`, `admin`, and `active`. Only administrators receive the roster `email` field and the pending `registrations` array. A pending entry contains `id`, `email`, `name`, `hcp` and `submitted`.
- Course, round, and season entries include their stored body plus the record ID and revision. The Worker removes the round’s correction journal from responses and can include `unjoinedCards` for round history when legacy invitations have no scores.
- Non-members receive `{registration: "unregistered", email}` or `{registration: "pending", email}`. Inactive players receive only `{registration: "inactive"}`. These are successful state reads for rendering the correct access view.

## Registration and profiles

All commands carry an `action` field. Most successful mutations return `{}`. A new round, course or season, or a saved course or season edit, returns `{id}`. The browser refreshes state after writing to read the canonical result.

| Action | Input fields | Caller, validation and result |
| --- | --- | --- |
| `register` | `name`, `hcp` | A signed-in identity without an active roster profile can submit. Identity fields come from Sites. The name is trimmed to 1–120 characters, and handicap is a whole number from −18 to 54. A duplicate subject is a no-op. An already-registered member’s call returns success without inserting. |
| `approveRegistration` | `id` | Active admin. Creates an active member or links an eligible active, unlinked non-admin roster entry by email. Once matched, the request is removed. |
| `player` | `email`, `name`, `hcp` | Active admin. Normalizes the email, validates the name and handicap, and creates an active non-admin player. Duplicate emails are rejected. |
| `profile` | `player`, `name`, `hcp`, `originalName`, `originalHcp`, boolean `grantAdmin` | Active member for their own profile, active admin for other profiles. Only an admin can grant admin access to another user. Optional `email` and `originalEmail` update the roster email. Optional boolean `active` and `originalActive` change account status. Both optional pairs require admin access. Saves compare the submitted original values against storage and preserve the linked subject. |
| `displayName` | `name` | Standalone action that updates the signed-in player. The current Profile form uses `profile`. |
| `handicap` | `player`, `hcp` | Standalone action for the target player or an administrator. The current Profile form uses `profile`. |

The last active administrator cannot be deactivated. Roster email validation trims and lowercases the address and accepts the app’s supported email format up to 120 characters. Existing cards keep their captured handicap and player ID as profile values change.

## Course, season and default actions

| Action | Input fields | Caller, validation and result |
| --- | --- | --- |
| `course` | `name`, `holes[18]`, optional edit pair `id` and `revision`, optional default pair `makeDefault` and `expectedDefault` | Active admin. Each hole has integer `par` 2–7, `metres` 1–1500 or null, and a unique `si` 1–18. Optional coordinates are a pair with `latitude` within ±90 and `longitude` within ±180. Editing compares the revision. A combined default change checks the previous course setting in the same batch. |
| `season` | `name`, `minimum`, `holes`, optional edit pair `id` and `revision` | Active admin. `minimum` is the minimum qualifying cards (1–999), and `holes` is the played-hole threshold (1–18). Edits compare the record revision. |
| `defaultCourse` | `id`, `expectedDefault` (course ID or null) | Active admin. The course must exist. Saves only if the previous default still matches. |
| `default` | `id` | Active admin. Sets an existing season as the default. |

## Round and card actions

| Action | Input fields | Caller, validation and result |
| --- | --- | --- |
| `round` | `course`, `season`, `start`, `players:[{id,hcp}]` | Active member. The course and season must exist, the start is 1–18, and at least one valid active roster entry is required. Round handicaps are −18 to 54. Returns the new round ID. |
| `join` | `id` (round), `player`, `version` | Active member joining for themselves while the round is open. A first join supplies version 0. Joining a playing card again preserves the card. |
| `score` | `id`, `player`, `version`, `hole`, `score`, `reason` | An existing round participant can score a playing card on an open round. A round manager can correct a finished card with a non-empty reason of at most 120 characters. `score` is null to clear the hole, or `{raw, flags}` with raw strokes 1–99 or `"P"`. Flags follow the [novelty rules](scoring.md#novelty-limits-and-layout). |
| `finish` | `id`, `player`, `version` | A round participant can finish a playing card on an open round after at least one scored hole. |
| `withdraw` | `id`, `player`, `version` | A round manager or the card owner can withdraw a playing or invited card. Stored hole scores are kept. |
| `absent` | `id`, `player`, `version` | A round manager can mark a playing card that has no scores as no-show. |

The card version protects the editor’s target card. The enclosing record revision protects other cards from a race on the same round. When a round write collides, the Worker reloads and retries, up to five attempts. If the target card’s version has changed, the action fails and the client reloads.

### Ambrose commands

The administrator’s `season` command accepts `format`, and for Ambrose it accepts `standings`, `novelties`, `teams`, `minimumDrives` and `extraPutt`. New fixed teams are supplied with a name and no ID. Keep an existing team’s ID when editing its name. The selected formats lock when a round exists.

The `round` command accepts `seasonRevision` and an array of groups for Ambrose seasons. Each group supplies its `players` IDs plus a `name` for rotating groups or a stable `teamId` for fixed teams. The Worker verifies the roster partition and calculates each handicap from the group’s own lineup. New groups may contain two, three or four players in the same round. Group score commands use the group ID in the existing `player` field and require the selected card version and membership in a playing or finished group in that round. Finished-card corrections retain their administrator or creator and group membership requirements. Finishing a card requires membership in that group and satisfaction of the saved drive quota. `selectDrive` takes the round `id`, group `player`, card `version`, `hole` and either the selected member ID or `null` in `drive`. A selected drive counts once that hole has a score or pickup. Finished-card edits also require a correction `reason`. Late `reassignGroups` commands use `id`, `revision` and an `assignments` object keyed by group ID. Changes to an affected scoring group require an administrator, a reason and `confirmed: true`.

## Registration email tools

`server/discover` advertises MCP version `2026-07-28`. `tools/list` returns tool schemas. Tool failures appear as `isError` results. An unsupported RPC method returns JSON-RPC error code `-32601`.

| Tool | Input | Result |
| --- | --- | --- |
| `registration_email_status` | Empty object | `{pending}` counts unsent alerts for current active administrators. It includes alerts temporarily held by a claim. |
| `claim_registration_email_alerts` | Empty object | `{claim, alerts}`. Reserves up to ten available rows for 30 minutes. Each row contains `registrationId`, `adminId`, `to`, `subject` and `body`. |
| `record_registration_email_sent` | `claim`, `registrationId`, `adminId` | `{sent:true}` when the stored claim matches. Repeated acknowledgement preserves the first sent timestamp. |

All tool calls require an active club administrator. The Worker manages the queue. Gmail delivery runs separately, as described in [Maintainer operations](operations.md#registration-alerts).
