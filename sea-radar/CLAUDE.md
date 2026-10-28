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

## Current scope: Sprint 01 / Release R1

Implement only US-01…US-04 (backlog B-01…B-07): the Dover Strait map, three moving demonstration vessels, vessel selection, and vessel details. Use the bounds, initial view, vessel model, display formats, and movement behavior specified in `../desc/SPRINT-01.md`.

Do not implement real AIS data, server/API scaffolding, a real-data button, or features from later sprints. Keep the app local to the instructor's computer; do not expose it externally. Demonstration mode must work without an AIS key or data connection. Motion is visual/manual verification in this sprint; do not imply the Playwright selection tests verify movement.

## Secrets

Never read, print, display, copy, or otherwise expose secrets, including API keys and environment-file contents. Do not put secrets in source code, logs, screenshots, test output, commits, or delivered files. If a task appears to require inspecting a secret, stop and ask for a safe alternative.
