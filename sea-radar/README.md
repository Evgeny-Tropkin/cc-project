# Sea Radar

Sea Radar is a Next.js application for displaying a map of vessel positions. It can show a short AISStream snapshot when requested and uses demonstration vessels by default.

## Requirements

- Node.js 24 (see `sea-radar/CLAUDE.md` for the project target)
- npm
- A network connection for dependency installation and OpenStreetMap tiles

## Setup on another computer

1. Copy or clone the project to the computer.
2. From this directory, install dependencies:

   ```sh
   npm install
   ```

3. To request real positions, configure the server-side environment variable `AISSTREAM_API_KEY` in a local `.env.local` file. Set its value privately on the target computer; do not commit the file or share its contents. The application can also run without this variable, but requests for real positions will return a configuration error and the demo data will remain visible.

## Run locally

Start the development server from this directory:

```sh
npm run dev
```

Open <http://localhost:3000> on the same computer. The development server binds to loopback. To serve a production build instead, run:

```sh
npm run build
npm run start
```

Then open <http://localhost:3000>.

## Checks

Run from this directory:

```sh
npm run test
npm run test:node
npx tsc --noEmit
npm run build
```

- `npm run test` runs the full Playwright suite (Node and browser projects).
- `npm run test:node` runs only the Node Playwright project.
- `npx tsc --noEmit` checks TypeScript types without emitting files.
- `npm run build` creates a production build.

## Data behavior and limitations

A real-data request collects a bounded snapshot for the request window; this is not continuous monitoring. The returned sample may be incomplete and must not be interpreted as all vessels in the area.

The displayed dataset and its source label are kept while a request is loading and after an empty result or error. The latest attempt's status is shown separately. Only a non-empty successful response replaces the displayed dataset. Demonstration positions move until such a response is accepted; after a page reload the application starts again with demonstration data. Snapshot collection depends on a correctly configured AISStream key and on the provider being reachable. Automated tests mock the snapshot endpoint and do not establish live provider availability.
