import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expandAnalytics } from "../src/domain/archive.js";
const root = new URL("../public/", import.meta.url);
const load = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const archive = await load("data/archive.json");
const analytics = expandAnalytics(await load("data/analytics-v2.json"));
const expected = [
  ["md-2026-guangzhou-5ebf", "NIAMission02", "ENLIGHTENED", 77.4629, 4730, 666.9375, 1011321.5416666666,
    [84.47,87.68,92.63,73.39,92.08,89,77.3,76.99,83.17,62.82,84.55,75.22,64.21,63.46,74.36,70.37,59.22,62.3,92.73,91.26,87.38,84.13,80.39,50],
    [329,333,332,167,330,331,289,169,159,112,167,180,143,150,160,159,135,164,152,147,143,195,173,111]],
  ["md-2026-bellevue-9c3a", "NIAMission01", "RESISTANCE", 97.5522, 602, 219.61111111111111, 468975.8333333333,
    [100,100,100,83.33,97.44,97.56,97.3,96.88,97.37,92.31,100,93.75,100,100,100,100,100,100],
    [15,17,18,22,64,61,59,61,63,63,26,21,22,19,16,17,19,19]],
  ["ultraman-md-2026-8aa2", "NIAMission01", "RESISTANCE", 100, 248, 173.86666666666667, 324298.5,
    Array(12).fill(100), [21,22,23,21,20,19,22,20,18,18,22,22]],
];
for (const [id, author, faction, rating, completions, distance, time, ratings, counts] of expected) {
  test(`${id}: verified 2026-12-07 ratings and mission counters, not attendance`, async () => {
    const event = archive.events.find((e) => e.id === id);
    const detail = await load(event.detailPath);
    assert.equal(event.missionCount, ratings.length);
    assert.equal(event.averageRating, rating);
    assert.equal(event.completions, completions, "sum of mission counters, not unique attendance");
    assert.equal(event.missionDayType, "md-standard");
    assert.equal(event.missionDistanceSampleCount, ratings.length);
    assert.equal(event.missionTimeSampleCount, ratings.length);
    assert.ok(Math.abs(event.averageMissionDistanceMeters - distance) < 1e-8);
    assert.ok(Math.abs(event.averageMissionTimeMilliseconds - time) < 1e-6);
    assert.deepEqual(detail.missions.map((m) => m.rating), ratings);
    assert.deepEqual(detail.missions.map((m) => m.completions), counts);
    assert.deepEqual(detail.missions.map((m) => m.index), Array.from({ length: ratings.length }, (_, i) => i + 1));
    assert.ok(detail.missions.every((m) => m.author === author && m.authorFaction === faction && m.timeMilliseconds > 0));
    const stats = analytics.events.find((e) => e.id === id);
    for (const key of ["id", "title", "author", "authorFaction", "rating", "completions", "distanceMeters", "timeMilliseconds"]) {
      assert.deepEqual(stats.missions.map((m) => m[key]), detail.missions.map((m) => m[key]));
    }
  });
}
test("the 54 verified recent Intel records remain complete as other events are added", () => {
  assert.equal(expected.reduce((total, row) => total + row[7].length, 0), 54);
  for (const [id, , , rating, completions, , , ratings] of expected) {
    const event = archive.events.find((entry) => entry.id === id);
    assert.equal(event.missionCount, ratings.length);
    assert.equal(event.missionTimeSampleCount, ratings.length);
    assert.equal(event.averageRating, rating);
    assert.equal(event.completions, completions);
  }
  assert.deepEqual(archive.events.find((e) => e.id === "ultraman-md-2026-8aa2").tags, ["acg"]);
  assert.equal(archive.events.find((e) => e.id === "md-2026-shanghai-eac8").averageRating, 90.7805);
});
