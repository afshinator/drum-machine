# drum-machine

A local-first drum machine for native iOS/Android and desktop browsers, built with Expo, React Native and React Native Web. The project aims to preserve the approved OneMotion functionality baseline (hand percussion, editable patterns/compositions, offline work, WAV/MIDI export) without copying its interface or assets.

Current status: early P2 tracer-bullet implementation on `main` (scaffold, grid editing, deterministic event planner, local persistence, foreground playback). Native device verification, background playback, exports and the rest of V1 are not implemented yet.

## Requirements

- Node.js 24 (matches CI)
- npm (uses the committed `package-lock.json`)
- For browser tests: Playwright Chromium (`npx playwright install chromium`)

## Install and run

```bash
npm install
npm start            # Expo dev server (press w for web, a for Android, i for iOS)
```

Build and serve the web app locally:

```bash
npm run build:web
npm run serve:web    # serves dist at http://127.0.0.1:4173
```

The web build is host/path-agnostic. Set `EXPO_BASE_PATH` to build for a subpath, for example `EXPO_BASE_PATH=/drum-machine/ npm run build:web`; the included dev server respects the same variable.

## Checks

```bash
npm run typecheck    # strict TypeScript
npm run lint         # Biome checks
npm test             # Jest node + native projects
npm run e2e          # web build + Playwright smoke against root base path
npm run e2e:subpath  # same for /drum-machine/ base path
npm run doctor       # Expo Doctor
npm run ci           # full local sequence; GitHub Actions runs the same script
```

## Project layout

- `src/music/` — canonical musical document, validated edit commands, undo/redo
- `src/planner/` — deterministic nominal event planning
- `src/audio/` — foreground transport and audio engine
- `src/storage/` — local persistence adapters
- `src/presentation/` — projection from state to view data
- `src/ui/` — React Native / React Native Web components and shared styles (`src/ui/styles/`)
- `docs/` — engineering guidance, specification and styling convention
- `tests/e2e/` — Playwright browser tests

## Guidance

- `AGENTS.md` — repository rules and required reading before changes
- `docs/engineering-quality.md` — evidence, review, testing and workflow gates
- `docs/specs/p2-initial-tracer-bullet-spec.md` — approved P2 tracer-bullet specification
- `docs/styling.md` — shared cross-platform styling convention (D118)
- `docs/agents/issue-tracker.md` — GitHub Issues workflow

The owner-supplied living project record is the canonical source for approved decisions, requirements and verification gates; do not duplicate it here.
