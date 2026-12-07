# Database and migrations

Production uses the Cloudflare D1 binding `env.DB`. The local development and test adapters use Node’s SQLite in memory. There is no application R2 binding. The [hosting manifest](../.openai/hosting.json) also declares the Site’s MCP capability for its registration email tools.

## Tables and relationships

| Table | Fields | What it stores |
| --- | --- | --- |
| `players` | `id`, unique `email`, unique nullable `subject`, `name`, `hcp`, `admin`, `active` | The club roster, linked platform identity and access flags. Round cards use the roster ID. `active` defaults to 1 and permits only 0 or 1. |
| `records` | `id`, `kind`, JSON `body`, `revision` | Courses, seasons, and rounds, indexed by kind. The row revision makes edits conditional on the revision the caller read. |
| `settings` | `k`, nullable integer `value` | Default course and season IDs and seed markers. A null default course leaves new-round course selection blank. |
| `registrations` | Autoincrement `id`, unique `subject`, unique `email`, `name`, `hcp`, `submitted` | Pending requests from a verified ChatGPT identity. The timestamp is Unix seconds. Approval removes the request once a matching player is linked. |
| `registration_email_alerts` | `registration_id`, `admin_id`, `submitted`, optional `claim`, `claim_until`, `sent` | One row per registration and admin. The combined key prevents duplicates. The admin ID references `players.id`. Registration IDs remain in the email queue after approval removes the original pending request. |
| `golf_course_catalog` | `provider_id`, JSON `body`, `refreshed` | Normalized shared provider metadata and available tees. Facility coordinates live here. |
| `golf_course_requests` | Provider ID, tee key, request and resolution status, optional local course ID | Historical course requests and decisions retained from the previous workflow. |
| `golf_course_cache` | `key`, JSON `body`, expiry | Cached searches and course details, subscription checks and short-lived provider write previews. |
| `golf_course_limits` | `scope`, minute bucket, count | Shared administrator and upstream request counters. Older visitor counters may be present until cache cleanup. |

The `queue_registration_email_alerts` trigger inserts alert rows for administrators who are active when a registration is inserted. The send task checks the recipient’s current active/admin status and obtains their current roster email when it claims rows. The claim is a temporary random token. `claim_until` and `sent` use Unix seconds.

## JSON record bodies

### Course

`{name, holes}` represents an ordered set of 18 holes. Each hole has `par`, `si` and `metres`. Optional `latitude` and `longitude` represent the centre of the green in decimal degrees. The bundled [course seed](../geelong-courses.json) also uses a `source` provenance field. Imported records also carry `provider` and `tee` metadata, including the provider baseline for comparing manual edits with a later refresh. Local manual edits preserve this metadata. See [Course integration](golf-course-api.md).

The Worker’s seed marker is `geelong-courses-2`. Fresh seed installs consider every bundled course. Installations with the older `geelong-courses-1` marker consider the additional Blue tee course. A case-insensitive, trimmed name check avoids replacing a matching stored course. The seed and marker are written together on D1.

### Season

`{name, minimum, holes}` sets the display name, minimum number of qualifying cards, and minimum played holes for each qualifying card. The Worker adds `default` to the response. When no explicit season is set, the oldest season record is the default.

An Ambrose season also stores `format: "ambrose"`, `standings` (`fixed` or `rotating`), the `novelties` switch, `minimumDrives`, `extraPutt` and an array of fixed teams with stable IDs. The Worker interprets legacy season bodies as `format: "individual"` and adds the field to the state response. Editing an existing season persists the field.

### Round and cards

`{creator, stamp, closed, course, season, start, cards, corrections?}` stores the round creator’s player ID, creation time in Unix seconds, closure state, course snapshot, season ID, starting hole, and each player’s card. `cards` is keyed by player ID. Scoring uses the round course snapshot. The distance dialog uses the current course record for the green when that course exists.

Each card has `hcp`, `status`, `scores`, and `version`. `scores` is keyed by hole number, and each value is `{raw, flags}`. Stored card status values are `invited`, `playing`, `finished`, `withdrawn`, and `no-show`. An older invited card on an open round is treated as playing. Adjusted strokes and points are calculated by the browser.

`corrections`, when present, contains entries with player ID, editor ID, hole, reason, before and after score, and a millisecond epoch timestamp. It stays in the round body and is omitted from browser state. Routine profile changes and deactivation preserve the player ID and historical cards.

An Ambrose round records `format`, its `ambrose` rules and `groups` keyed by group ID. A group stores its snapshot name, member IDs and round handicaps, and its stable season team ID for fixed standings. The card map uses the group IDs for Ambrose rounds. Group cards track the last editor per hole and whether scoring has started. New teams store selected tee shots as a hole-to-player map in `drives`. The round snapshot holds the mixed-team setting, drive minimum and optional fourth putt. Older size-limited rounds still use their saved `teamSize`. The group roster determines the handicap and drive requirements. Reviewed group changes record the editor, reason, time and before/after membership and handicap. The Worker omits the review journal from member state.

## Account lifecycle

The Worker looks up the stable platform subject first. A verified email may link an active roster entry when its subject is null and no registration by that subject or email awaits review. A pending applicant can be approved as a new player or assigned to an eligible existing roster entry. Linking preserves the existing player’s name, handicap and history.

An administrator can update the roster email, deactivate a player or, when editing another player, grant administrator access. A roster email change keeps the existing subject link. Deactivation blocks state access to club records and blocks writes and new-round selection. Reactivating the account restores access and leaves its historical cards intact. The last active administrator is protected.

## Migration history

[The migration journal](../drizzle/meta/_journal.json) records the order, IDs, timestamps and breakpoint metadata. Applied SQL and its journal entries are retained as historical records.

| Migration | Effect |
| --- | --- |
| [0000 club](../drizzle/0000_club.sql) | Creates the roster, JSON record store and settings table, with an index on record kind. |
| [0001 registrations](../drizzle/0001_registrations.sql) | Adds pending registration requests with unique identity and email values. |
| [0002 historical round](../drizzle/0002_barwon_blue_20261127.sql) | The Sites migration conditionally imports a recorded round. This public snapshot retains the migration slot as a no-op. |
| [0003 green coordinates](../drizzle/0003_barwon_blue_greens.sql) | Adds the Blue tee course’s green coordinates to matching course records and increments their revisions. |
| [0004 player status](../drizzle/0004_player_active.sql) | Adds the constrained active flag and defaults existing and new entries to active. |
| [0005 registration emails](../drizzle/0005_registration_email_alerts.sql) | Adds the email queue and registration-insert trigger. Existing pending requests do not create new alerts at installation. |
| [0006 GolfCourseAPI](../drizzle/0006_golf_course_api.sql) | Adds the provider catalogue, request queue, cache, request counters and unique linked-tee index. |
