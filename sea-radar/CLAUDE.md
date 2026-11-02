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
- `npm run test` — run Playwright browser tests (install Chromium once with `npx playwright install chromium`)

Playwright Test is the only test runner; do not add another test framework.

## Current scope: Sprint 02 / Release R2

Implement US-05…US-08 as specified in `../desc/SPRINT-02.md`. Sprint 01 functionality remains in force: the Dover Strait map, three moving demonstration vessels, vessel selection, and vessel details. Add server-side AISStream snapshot collection and the UI for requesting and displaying the latest attempt's result.

Follow the Sprint 02 contract for the AISStream WebSocket, server-only `AISSTREAM_API_KEY`, `GET /api/snapshot`, message transformation and validation, bounded collection (15 seconds, up to 100 unique vessels), error handling, and exact UI states and text. Keep the API key out of client code, responses, logs, terminal output, screenshots, and delivered files. Never ask the user to paste the key into chat or inspect secret-bearing environment files. `.env.example` may contain only the blank `AISSTREAM_API_KEY=` entry; `.env.local` must remain ignored by Git. Do not expose the app externally.

Demonstration mode must continue working without an AIS key or data connection. Keep real vessel positions as a snapshot between loads; do not imply they move. Do not implement features from later sprints. Automated checks for the detailed collection rules are scheduled for Release R3; do not claim the Sprint 02 Playwright selection tests verify those rules.

## Secrets

Never read, print, display, copy, or otherwise expose secrets, including API keys and environment-file contents. Do not put secrets in source code, logs, screenshots, test output, commits, or delivered files. If a task appears to require inspecting a secret, stop and ask for a safe alternative.
