import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { geometricMapCenter as centerOf } from "../src/domain/geography/mapCenter.js";
import { missionBounds, portalFeatures, routeFeatures } from "../src/features/map/missionRoutePreview.js";
const data = JSON.parse(await readFile(new URL("../public/prototypes/shanghai-missions.json", import.meta.url), "utf8"));

test("Shanghai prototype preserves 18 original badges and explicitly unordered source geometry", () => {
  assert.equal(data.eventId, "md-2026-shanghai-eac8");
  assert.equal(data.missions.length, 18);
  assert.equal(new Set(data.missions.map((m) => m.id)).size, 18);
  assert.deepEqual(data.missions.map((m) => m.index), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.ok(data.missions.every((m) => m.type === "anyOrder" && m.icon.startsWith("https://lh3.googleusercontent.com/") && m.points.length === m.portalNames.length));
  assert.equal(data.source.banner, "https://api.bannergress.com/bnrs/md-2026-shanghai-eac8");
  assert.ok(data.source.meaning.includes("not required order or walking navigation"));
});
test("display center de-duplicates portals, handles coincident points and resists outliers", () => {
  assert.equal(centerOf([]), null);
  assert.deepEqual(centerOf([[121, 31]]), [121, 31]);
  assert.deepEqual(centerOf([[121, 31], [121, 31]]), [121, 31]);
  const symmetric = centerOf([[121, 31], [121.01, 31], [121, 31.01], [121.01, 31.01]]);
  assert.ok(Math.abs(symmetric[0] - 121.005) < 1e-10 && Math.abs(symmetric[1] - 31.005) < 1e-10);
  const points = [[121, 31], [121.01, 31], [121.02, 31], [122, 31]];
  assert.deepEqual(centerOf([...points, ...Array(20).fill(points[0])]), centerOf(points));
  const nearPortal = centerOf([[121, 31], [121.01, 31], [122, 31]]);
  assert.ok(Math.abs(nearPortal[0] - 121.01) < 0.000001);
  assert.equal(nearPortal[1], 31);
  const before = JSON.stringify(data.missions);
  const center = centerOf(data.missions.flatMap(({ points }) => points));
  assert.ok(center.every(Number.isFinite));
  assert.ok(center[0] > 121.4 && center[0] < 121.5 && center[1] > 31.15 && center[1] < 31.25);
  assert.equal(JSON.stringify(data.missions), before, "Display calculation does not mutate source data");
});

test("map geometry preserves source order, longitude/latitude and mission identity", () => {
  const lines = routeFeatures(data.missions), points = portalFeatures(data.missions);
  assert.equal(lines.features.length, 18); assert.equal(points.features.length, 110);
  assert.deepEqual(lines.features[0].geometry.coordinates[0], [121.2675, 31.11705]);
  for (const [i, line] of lines.features.entries()) {
    assert.equal(line.properties.id, data.missions[i].id);
    assert.deepEqual(line.geometry.coordinates, data.missions[i].points);
  }
  const names = data.missions.flatMap((mission) => mission.portalNames.map((title) => ({ id: mission.id, title })));
  assert.deepEqual(points.features.map(({ properties }) => properties), names);
  const bounds = missionBounds(data.missions);
  for (const { geometry: { coordinates: [lng, lat] } } of points.features) {
    assert.ok(lng >= bounds[0][0] && lng <= bounds[1][0] && lat >= bounds[0][1] && lat <= bounds[1][1]);
  }
});
