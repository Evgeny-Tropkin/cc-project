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

## Current scope: Sprint 03 / Release R3

Complete US-09 as specified in `../desc/SPRINT-03.md`. Sprint 01 and Sprint 02 functionality remains in force: the Dover Strait map, moving demonstration vessels, selection and vessel details, and AISStream snapshot collection with the UI showing the latest attempt's result. Sprint 03 is an evidence-focused testing and review sprint: do not change production code unless tests confirm a discrepancy with the agreed Sprint 01/02 behavior, and then make only the minimal fix for that discrepancy. No new features, opportunistic refactoring, changes to collection rules, or coverage-driven tests.

Use Playwright Test as the only test runner. Add/use a Node project without a browser for transformer and collector tests, and the browser project for demonstration movement and R2 UI state tests. Tests must use literal expected values defined from `../desc/SPRINT-03.md`, never derive expectations by calling the implementation under test. Use the saved AIS sample and clearly marked synthetic variants for transformer tests. Test the collector through its injected event source and clock; do not use a real WebSocket or globally replace `Date`. Use `page.clock` for browser behavior, never real-time waits such as `waitForTimeout`; browser clocks do not control the server-side collector.

Cover all B-14…B-16 cases and acceptance criteria in `../desc/SPRINT-03.md`, including transformer validation and null handling; collector deduplication, freshness/tie behavior, bounds, timeout, connection/provider/disconnection failures, cancellation, timestamps, and resource cleanup; and demonstration movement/stopping plus the specified R2 UI states. Live AISStream connectivity is not tested automatically. Do not claim tests establish live provider availability. Keep the existing R2 rule that the UI displays the latest attempt's result; it is agreed behavior, not a defect. A zero-defect test result is valid; do not invent code changes.

For B-17, review test outcomes and make only confirmed minimal fixes. Arrange an independent read-only review from a fresh session without author history; it must examine the task, diff against Checkpoint 04, and test results, and report justified findings, verification limitations, and an accept/rework recommendation without editing code or expectations. Record the accepted outcomes, independent findings, limitations, and UI rule status in Checkpoint 05. Keep all existing secret-handling and network exposure restrictions below in force.

## Secrets

Never read, print, display, copy, or otherwise expose secrets, including API keys and environment-file contents. Do not put secrets in source code, logs, screenshots, test output, commits, or delivered files. If a task appears to require inspecting a secret, stop and ask for a safe alternative.
