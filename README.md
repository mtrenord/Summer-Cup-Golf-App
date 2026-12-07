# Summer Cup

Summer Cup is a social golf scoring app. Club members create and join rounds, mark each other’s cards, and track Individual or Ambrose Stableford points. Club administrators maintain the roster, courses, seasons, and registration requests. Club administrators can also search for and import courses through GolfCourseAPI.

This public source snapshot represents Summer Cup Sites version **55**. The historical round import is represented by a no-op migration. Use the Sites source and its original migration history for production releases. See [Maintainer operations](docs/operations.md#source-and-live-configuration) for the relationship between the Sites deployment and GitHub source.

## Start here

| To understand | Read |
| --- | --- |
| The app from sign-in to scoring, including what each screen does | [Architecture and interface](docs/architecture.md) |
| How strokes become points and how to mark another player’s card | [Scoring and rounds](docs/scoring.md) |
| What each request accepts and who can make it | [API and permissions](docs/api.md) |
| How club administrators find, import, link and refresh a GolfCourseAPI tee | [Course integration](docs/golf-course-api.md) |
| How records, accounts, migration history and settings are stored | [Database and migrations](docs/data.md) |
| How to run, test, deploy or troubleshoot the app and registration emails | [Maintainer operations](docs/operations.md) |
| Where to find a function, state variable, CSS rule or command | [Source reference](docs/source-reference.md) |

## Run locally

Use Node.js 24, which provides `node:sqlite`, and run these commands from the repository root.

```sh
npm test
npm run dev
```

Open `http://localhost:5173`. The preview creates a fictional administrator and a fresh in-memory database on each start. For build output, the preview port and the production release workflow, see [Maintainer operations](docs/operations.md).
