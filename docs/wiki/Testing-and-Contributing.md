# Testing and contributing

Run `npm ci` from the repository root with a supported Node.js version. Read
the [repository guidance](../../AGENTS.md) before changing code.

| Change | Checks from the repository root |
| --- | --- |
| Planner or assistant runtime | `npm run typecheck` and `npm test` |
| Next.js API routes | `npm run typecheck:web` and the relevant tests under `tests/` or `tests/web/` |
| Editor state, map, or browser integration helpers | `npm run typecheck:web` and `npm run test:web` |
| Editor interactions in a local browser | `npm run test:e2e:editor-local` |
| Production web build | `npm run build:web` |
| Code lint | `npm run lint` |
| PX4 simulation | `npm run test:sim` or `npm run test:e2e:sim` with Docker |

For Playwright, install Chromium with `npx playwright install chromium` if
it is not available. The managed local browser suites use fake assistant
endpoints and do not make paid model calls. The
[simulation guide](../SIMULATION.md#verification--testing) lists the Python
runner checks. The README describes the opt-in
[full simulator verification](../../README.md#full-simulator-verification)
that uses real MapTiler tiles and OpenRouter.

Keep planner assertions in [`tests/`](../../tests/), editor and client
assertions in [`tests/web/`](../../tests/web/), and browser journeys in
[`tests/e2e/`](../../tests/e2e/). Browser backup fixtures live in
[`public/fixtures/`](../../public/fixtures/). Update the relevant wiki page
when user-facing behavior changes.

[Wiki home](Home.md)
