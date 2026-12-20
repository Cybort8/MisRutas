# AGENTS.md — MisRutas

Mobile-first PWA for manually entering Costa Caribe addresses, optimizing stop order, and opening stops in Waze. No backend: all state is in `localStorage`. UI copy and code comments are in Spanish (es-CO).

## Commands

- `npm ci` (a `package-lock.json` exists) then `npm run dev` — Vite, usually http://localhost:5173.
- `npm run build` runs `tsc --noEmit && vite build`. This is the **only** typecheck: there is no `test`, `lint`, `format`, or `typecheck` script. Run it before calling a change done.
- `npm run preview` serves `dist/` (e.g. `npm run preview -- --host 127.0.0.1 --port 4173`). Deploy is static `dist/` (Vercel/Netlify/Cloudflare); PWA install needs HTTPS.
- `tsconfig.json` sets `strict`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, `noUncheckedSideEffectImports` — unused imports/variables fail the build.

## Verification (no unit tests)

- There are no test files or test runner. Functional checks are manual in a mobile browser via `playwright-cli`; Chromium is already installed (`playwright-cli install-browser chromium`).
- `localStorage` keys: `misrutas.v1` (routes + dark mode) and `misrutas.geo.v1` (geocode cache; keys trimmed and lowercased). Seed/inspect these to test deterministic flows without network calls.
- PWA uses `registerType: 'autoUpdate'`, so an old service worker can mask a rebuilt `dist/`. When browser-testing a new build, unregister service workers and reload before asserting. Workbox caches OSM tiles `CacheFirst` (`osm-tiles`) and Nominatim/OSRM `NetworkFirst` (`geo-api`).

## Domain quirks that are easy to break

- **Nominatim allows ~1 req/s.** `GEO_DELAY_MS = 1100` is exported from `src/services/geocoding.ts` and shared with bulk geocoding and the fallback retry. Never fire back-to-back geocode requests: repeated probing from one IP returns `net::ERR_FAILED` even when the same URL answers 200 once.
- **Exact house numbers usually don't geocode here.** `geocodeOne` retries only queries containing `#`, reduced to street + last two comma parts (e.g. `Calle 63, Soledad, Atlántico`), and sets `approximate: true`. Defaults are `countrycodes=co` and viewbox `-76.2,12.8,-72.0,7.5` (Costa Caribe).
- **Map pins are draggable:** `MapView` → `onMoveStop` → `setStopCoords` writes new lat/lng and clears `approximate`. Don't drop that flag when refactoring stop updates. `StopCard` shows the "aproximado" badge.
- **OSRM demo rejects >99 coordinates** (`400 TooBig`). `src/services/routeOptimizer.ts` skips OSRM above 99 geocoded stops and falls back to local nearest-neighbor + 2-opt; keep the cap.
- Route state mutations go through the `useRoute` hook; `storage.ts` owns persistence. Reuse those instead of reimplementing storage or stop updates.
