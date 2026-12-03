import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { geometricMapCenter, validCoordinates, validMapPoint } from "../src/domain/geography/mapCenter.js";
import { eventDisplayPosition } from "../src/features/map/eventDisplayPosition.js";
const rawArchive = await readFile(new URL("../public/data/archive.json", import.meta.url));
const { events } = JSON.parse(rawArchive);
const snapshot = JSON.parse(await readFile(new URL("../scripts/fixtures/event-display-centers-audit.json", import.meta.url)));
const runtime = JSON.parse(await readFile(new URL("../src/features/map/event-display-centers.json", import.meta.url)));

test("map display snapshot matches published activities without replacing business coordinates", () => {
  assert.equal(snapshot.archiveSha256, createHash("sha256").update(rawArchive).digest("hex"));
  assert.deepEqual(runtime, Object.fromEntries(Object.entries(snapshot.centers).map(
    ([id, { center, original, missionCount }]) => [id, [...center, ...original, missionCount]],
  )));
  const before = JSON.stringify(events);
  const counts = { complete: 0, partial: 0, original: 0 };
  for (const event of events) {
    const coordinates = eventDisplayPosition(event);
    assert.ok(validMapPoint(coordinates));
    const row = snapshot.centers[event.id];
    if (row) {
      counts[row.complete ? "complete" : "partial"] += 1;
      assert.deepEqual(coordinates, row.center);
      assert.ok(row.uniquePoints > 0 && row.uniquePoints <= row.validSteps && row.validSteps <= row.steps);
      assert.equal(row.missionCount, event.missionCount);
      assert.deepEqual(row.original, [event.lng, event.lat]);
      if (row.complete) assert.equal(row.validSteps, row.steps);
    } else {
      counts.original += 1;
      assert.deepEqual(coordinates, [event.lng, event.lat]);
    }
  }
  assert.deepEqual(counts, snapshot.counts);
  assert.equal(Object.keys(snapshot.centers).length, counts.complete + counts.partial);
  assert.equal(JSON.stringify(events), before);
});

test("changed or unknown activity metadata uses original location instead of stale computed position", () => {
  const event = events.find((e) => snapshot.centers[e.id]);
  for (const patch of [{ id: "new-event" }, { id: "__proto__" }, { missionCount: event.missionCount + 1 }, { lat: event.lat + 1 }, { lng: event.lng + 1 }]) {
    const updated = { ...event, ...patch };
    assert.deepEqual(eventDisplayPosition(updated), [updated.lng, updated.lat]);
  }
});

test("event coordinates and map points share the same bounds without coercion", () => {
  for (const point of [[0, 0], [-180, -90], [180, 90]]) {
    assert.equal(validCoordinates(...point), true);
    assert.equal(validMapPoint(point), true);
  }
  for (const point of [[181, 0], [0, 91], [NaN, 0], [0, Infinity], [null, 0], [0, undefined], ["1", 0]]) {
    assert.equal(validCoordinates(...point), false);
    assert.equal(validMapPoint(point), false);
  }
  assert.equal(validMapPoint([1, 2, 3]), false);
  assert.equal(validMapPoint(null), false);
});

test("geometric center rejects invalid positions and handles date-line and polar locations", () => {
  assert.equal(geometricMapCenter([[null, 31], [181, 31], [121, 91], [NaN, 31], null]), null);
  const dateline = geometricMapCenter([[179.9, 30], [-179.9, 30]]);
  assert.ok(Math.abs(Math.abs(dateline[0]) - 180) < 1e-8);
  assert.ok(validMapPoint(geometricMapCenter([[1, 90], [2, 90]])));
});
