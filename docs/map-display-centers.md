# Map display centers (local UI snapshot)

`src/features/map/event-display-centers.json` is a derived **display-only** snapshot, not an edit to event locations in `public/data`. It contains no route geometry, icons, navigation, meeting points, ratings or other mission statistics. Both markers and the selected-event camera use the same display position. The detail drawer retains the original business coordinates.

Use the shared offline [map asset refresh](mission-map-framework.md#refresh-generated-map-assets):

```bash
node frontend/scripts/refresh-map-assets.mjs
```

The display-center calculation reuses the same local task cards and published activity details as mission map generation. It matches both Banner ID and Mission GUID, validates finite WGS84 coordinates, de-duplicates exact coordinate pairs per event, then calculates the geometric median in a local metric projection with date-line handling. All points have equal weight; shared portals are not weighted multiple times. The refresh stages the compact runtime table and `scripts/fixtures/event-display-centers-audit.json` alongside the catalog and generated geometry.

Current result: 360 events with complete coordinates; 424 with incomplete coordinates use an estimated center (completeness retained in the snapshot, not displayed in the popup); 2 scheduled events without mission points retain their original positions. Completeness is relative to the saved mission-card steps and published mission count, not a claim about real-world portal coverage. Invalid or missing coordinates are skipped, never replaced with zero. Source and archive SHA-256 and per-event valid-step/unique-point counts are stored for auditing. Changed event coordinates or mission counts invalidate that event's display override until the snapshot is refreshed.

The same table covers Shanghai and the other activities on the ordinary map. Center calculation does not add route layers or request mission geometry. The separate [mission map mode](mission-map-framework.md) loads geometry and badges for the selected activity on demand. The browser bundles only the runtime tuples (`[centerLng, centerLat, originalLng, originalLat, missionCount]`), not provenance, the mission-card source, or all event detail files.

One distribution deserves separate data review: `mdas-missionday-at-sea-f883` moves about 928 km from its original location. This is the result of its existing multi-location mission points, not a corrected address or recommended gathering place. No source data was changed or outlier silently removed.

Validation: `npm --prefix frontend run check`, `node frontend/scripts/check-map-browser.mjs`, plus desktop/mobile prototype interactions and ordinary-map marker/camera checks. Activity popups show only title and location/date; center-calculation explanations were removed at the user's request. Do not hand-edit the generated centers. No commit, push, or deployment is implied.
