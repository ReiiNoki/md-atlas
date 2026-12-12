import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expandAnalytics } from "../src/domain/archive.js";
const root = new URL("../public/", import.meta.url);
const load = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("Darmstadt 2026 is a September Standard MD with 24 original published tasks", async () => {
  const archive = await load("data/archive.json");
  const matches = archive.events.filter((e) => e.id === "md-2026-darmstadt-a42c");
  assert.equal(matches.length, 1);
  const [event] = matches;
  assert.equal(event.title, "MD 2026: Darmstadt");
  assert.equal(event.city, "Darmstadt"); assert.equal(event.countryCode, "DE"); assert.equal(event.region, "EMEA");
  assert.equal(event.date, "2026-09-12"); assert.equal(event.missionDayType, "md-standard"); assert.equal(event.status, "online");
  assert.equal(event.lat, 49.875023); assert.equal(event.lng, 8.657821);
  assert.equal(event.picture, "https://api.bannergress.com/bnrs/pictures/0c001a9f6d3db53b564e39d5cbe6755c");
  assert.equal(event.missionCount, 24); assert.equal(event.averageRating, 89.2658); assert.equal(event.completions, 2543);
  assert.deepEqual(event.tags, ["nl-1331"], "documented meetup only; no inferred science, campus or mosaic theme");
  assert.equal(event.missionDistanceSampleCount, 24); assert.equal(event.missionTimeSampleCount, 24);
  assert.ok(Math.abs(event.averageMissionDistanceMeters - 771.1416666666665) < 1e-8);
  assert.ok(Math.abs(event.averageMissionTimeMilliseconds - 1118288.25) < 1e-6);
  const detail = await load(event.detailPath);
  assert.equal(detail.timezone, "Europe/Berlin"); assert.equal(detail.endDate, event.date);
  assert.equal(detail.onlineMissionCount, 24); assert.equal(detail.offlineMissionCount, 0);
  assert.equal(detail.missions.length, 24);
  assert.deepEqual(detail.missions.map((m) => m.index), Array.from({ length: 24 }, (_, i) => i + 1));
  assert.equal(detail.missions[0].id, "6edc0c8212ff479d8a895ca4f2fa9208.1c");
  assert.equal(detail.missions[0].title, "MD 2026: Darmstadt  TU-Observatory");
  assert.equal(detail.missions[23].id, "40fe7bd0252b4daea878a1338f85aea6.1c");
  assert.equal(detail.missions[23].title, "MD 2026: Darmstadt  h_da College Darmstadt");
  assert.ok(detail.missions.every((m) => m.status === "published" && m.author === "MDNIA03" && m.authorFaction === "ENLIGHTENED" && Number.isFinite(m.rating) && Number.isInteger(m.completions) && m.completions >= 0 && m.timeMilliseconds > 0));
  const analytics = expandAnalytics(await load("data/analytics-v2.json"));
  const stats = analytics.events.find((e) => e.id === event.id);
  for (const key of ["id", "title", "author", "authorFaction", "rating", "completions", "distanceMeters", "timeMilliseconds"]) {
    assert.deepEqual(stats.missions.map((m) => m[key]), detail.missions.map((m) => m[key]));
  }
  const search = await load("data/search-index.json");
  assert.ok(search[event.id].includes("TU-Observatory") && search[event.id].includes("h_da College Darmstadt"));
});
