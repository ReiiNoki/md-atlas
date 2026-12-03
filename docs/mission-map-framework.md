# Activity mission maps

The frontend does not generate map geometry for visitors. When an activity map is opened and badges are missing from its local asset, it makes one public Bannergress banner-detail request for that activity, without credentials. It consumes only `id` and `picture` for matching mission GUIDs. Coordinates and controls render independently; failures leave placeholders and exiting cancels the request. Validated, nonempty results are reused for up to five minutes in the same page session for the same event and mission IDs. The in-memory cache is bounded to 32 lookups; aborted, failed and empty lookups do not prevent a later retry. Data maintenance prepares one static JSON asset for each activity that should have a map. The mission panel module, geometry and badges are loaded only after opening an activity's mission map. Its detail data uses the same cache as the archive and calendar; following the dossier link in the current tab preserves the app and reuses already-loaded detail. New-tab links and direct visits still work. When valid geometry and a cached detail disagree on mission identity, retry reloads both resources, bypassing the browser cache; normal opens and geometry-only failures do not discard a valid detail cache. Switching languages updates the panel, badge tooltips and open portal text in place without rebuilding the mission layers, refetching badges, or resetting the selected mission, camera or panel controls.

## Add an activity

1. Prepare an asset such as `public/prototypes/<event-id>-missions.json`, separately from `public/data`. The root has `eventId` and `missions`. Include one row per published mission GUID. Each row has `id`, `points` (`[longitude, latitude]` pairs), and matching `portalNames`. For saved step records, include matching one-based `stepIndices` in original order; use empty arrays for a mission with no coordinates, and `missingPoints` if known. Keep gaps in the indices. At least one mission must have a known point.
2. Copy Bannergress `missions[].picture` by GUID as `icon` (HTTPS `lh3.googleusercontent.com`), or leave it null. No per-image manual audit is required. The UI uses a diamond if the address is absent or the image fails. Do not duplicate metrics; titles, ratings, distances and Intel links come from the activity's existing detail file.
3. The generator adds ordinary recorded-step maps to `generated` in `src/domain/mission-map-catalog.json` as event IDs only. The asset filename is the same unpadded base64url UTF-8 ID as the detail filename, under `public/prototypes/mission-maps/`; geometry and Bannergress sources are derived. For a bespoke asset, add an entry keyed by event ID under `custom`, with `asset` (relative to `public`), `geometry` (`recorded-steps` or `published-any-order` for verified published any-order geometries), and labeled HTTPS `sources`. Mark mandatory credits with `required: true` for the map attribution control. Complete any-order geometries can omit `stepIndices`; ordinary saved records cannot.
4. Run frontend check and browser smoke. Click “View mission map” in the event detail, or open `/map/<event-id>`. Verify assets, line gaps, attribution, mobile selection and cleanup. No map component, translation, or route changes are needed to register an event. Registration enables the feature for that activity; no automatic catalog-wide import is run.

## Current coverage

All 784 Mission Day activities with local task points are registered. Guangzhou and Bellevue scheduled entries have no task points and remain unregistered. Archive-only non-MD mission sets are not part of the activity map. The two Shanghai entries retain their previously verified badge and geometry assets. The other 782 use locally recorded steps and load original badges from Bannergress on demand. There is no bulk API import or request on the ordinary map.

The two Shanghai entries exercise the two supported geometry policies. All lines are schematic, not walking directions or required order. For their current sources see [Shanghai mission maps](shanghai-mission-maps.md).

## Refresh generated map assets

From the outer workspace (omit `frontend/` if already inside it):

```bash
node frontend/scripts/refresh-map-assets.mjs --check-only
node frontend/scripts/refresh-map-assets.mjs
```

The first command validates inputs and computes all outputs without writing. The second publishes them locally. Both read the existing `data-tools/data/mission_cards.json`, archive and each activity detail once. GUIDs and geometry are checked before staging the generated geometry directory, catalog, runtime display centers and audit snapshot. Custom assets outside `public/prototypes/mission-maps/` are validated but not replaced. Byte-identical outputs are left in place; archive metadata changes alone do not rewrite the geometry. Keep the generated directory free of hand-maintained files: replacing it removes stale geometry no longer in the catalog.

This is an explicit local step, not part of Vite build, CI or the business-data pipeline, and it never writes `public/data/` or `data-tools/`. Stop the local dev server before replacing assets (Windows file watchers can lock the geometry directory), and do not run it concurrently with local builds or a business-data refresh. The same-volume replacements are **not** one atomic swap: a rename failure triggers rollback. If interrupted or rollback fails, keep `.tmp/map-assets-refresh/` and inspect `previous/` (displaced originals) and `next/` (staged outputs) before manually restoring the old set or rerunning. The command refuses to overwrite an existing staging directory.
