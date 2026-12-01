# Summer Cup

Summer Cup is a social golf scoring app. Club members create and join rounds, mark each other’s cards, and track Stableford points. Club administrators maintain the roster, courses, seasons, and registration requests.

This guide covers the public source snapshot of Summer Cup Sites version **40**, built from Sites commit `8adbd55876ab2a6d12793ff791a1d868c91720ff`. It includes the locked-novelty overlay and hole navigation.

This repository is a public source snapshot for review and local development. The historical round import is represented by a no-op migration. Use the Sites source and its original migration history for production releases. See [Maintainer operations](docs/operations.md#source-and-live-configuration) for the source comparison.

## Start here

| To understand | Read |
| --- | --- |
| The app from sign-in to scoring, including what each screen does | [Architecture and interface](docs/architecture.md) |
| How strokes become points and how to mark another player’s card | [Scoring and rounds](docs/scoring.md) |
| What each request accepts and who can make it | [API and permissions](docs/api.md) |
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
