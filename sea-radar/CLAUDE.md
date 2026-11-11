# Sea Radar — project instructions

## Stack

- Node.js 24
- TypeScript 6.x with `strict`
- Next.js (App Router) and React
- Leaflet 1.9.x, loaded only on the client
- OpenStreetMap Standard tiles with `© OpenStreetMap contributors` attribution
- Playwright Test as the only test runner

Keep dependencies minimal. The stack describes the agreed target for this project; use the package manifest and lockfile as the source of truth for what is currently installed.

## Run and verify

Run commands from this directory (`sea-radar`):

- `npm install` — install dependencies
- `npm run dev` — start the development server at `http://localhost:3000` (loopback only)
- `npm run build` — production build
- `npm run start` — serve the production build
- `npm run test` — run all Playwright tests (Node and browser projects) and generate the HTML report
- `npm run test:node` — run only the Node project
- `npx playwright show-report` — open the latest HTML report in a browser
- Install Chromium once if needed: `npx playwright install chromium`

Playwright Test is the only test runner; do not add another test framework.

## Current scope: Sprint 03b / Release R3b

Implement the customer change request in `../desc/SPRINT-03b-CHANGE-REQUEST.md` (B-18…B-21), retaining Sprint 01–03 behavior wherever not changed. The previous R2 rule that displayed the latest attempt as the map data was agreed behavior, not a defect; Sprint 03b explicitly replaces it with two independent states: the currently displayed dataset/source label and the latest-attempt result. Treat this as a requirements change, not a bug fix.

For production UI, preserve the displayed dataset and its source label while loading, on empty results, and on errors. Only a successful non-empty response atomically replaces displayed vessels and source metadata, and stops demo movement. A failed/empty attempt must not clear the selected dataset, stop demo motion, or present old data as fresh. Keep the attempt status separately, with exact Sprint 03b messages and server response timestamps (`collectedAt` for empty/success, `attemptedAt` for errors); missing/unparseable response uses the specified no-time fallback. A missing AISStream key leaves demo data and movement intact. Preserve first-success map recentering; later successes do not recenter. On replacement, retain the selected vessel only if its ID exists in the new set, refreshing its details; otherwise clear selection. Keep neutral icon and “Нет данных” handling for null speed/course. Include the persistent reload hint and panel order from the change request.

Use Playwright Test as the only test runner. Keep Node-only tests for transformer/collector behavior and browser tests for movement and UI contracts; mock `GET /api/snapshot` in browser tests. Expected values and times must be literal contract values, never derived from the implementation. Use `page.clock` for browser behavior and avoid real-time waits such as `waitForTimeout`; browser clocks do not control the server-side collector. Update only the R2 state tests whose expected behavior changed (error/empty preserve the displayed set); leave movement and selection tests unchanged unless a confirmed discrepancy requires otherwise. Cover every B-19 scenario in the change request, including loading, success/empty/error transitions, selected-vessel replacement/removal, null fields, truncation, map view, stopped real-vessel motion, no-body response, and reload hint.

For B-20, run the full test suite, `npx tsc --noEmit`, and `npm run build`. Verify README commands as specified. Live AISStream connectivity must be checked manually only when a key is available; never claim automated tests prove provider availability. Do not inspect or expose secret values. Ensure `.env.local` is not tracked and do not search by printing secret-bearing files; any secret-presence verification must avoid displaying matched values. Record either a successful manual source check or its unavailability.

For B-21, update README with installation/startup on a second laptop, environment variable names without values, verification commands, snapshot-not-monitoring semantics, preservation of the displayed dataset on failure, and known limitations. Do not promise monitoring or “all vessels in the area.”

## Secrets

Never read, print, display, copy, or otherwise expose secrets, including API keys and environment-file contents. Do not put secrets in source code, logs, screenshots, test output, commits, or delivered files. If a task appears to require inspecting a secret, stop and ask for a safe alternative.
