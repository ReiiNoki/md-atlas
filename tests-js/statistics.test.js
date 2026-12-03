import test from "node:test";
import assert from "node:assert/strict";
import { buildBreakdownSlices, buildPublisherSlices, buildStatistics } from "../src/domain/statistics.js";

const chartFields = ({ color, percentage, dashPercentage, offset }) => [color, percentage, dashPercentage, offset];

test("year aggregates retain an untranslated unknown bucket and the same totals", () => {
  const base = { country: "France", countryCode: "FR", region: "EMEA", missionCount: 1,
    missions: [{ id: "m", completions: 3 }] };
  const stats = buildStatistics([
    { ...base, id: "unknown-a", year: null },
    { ...base, id: "dated", year: 2026 },
    { ...base, id: "unknown-b", year: undefined },
  ]);
  assert.deepEqual(stats.years, [
    { year: 2026, events: 1, missions: 1, completions: 3 },
    { year: null, events: 2, missions: 2, completions: 6 },
  ]);
});

test("breakdown slices keep their palette, cumulative offsets and small-slice gap behavior", () => {
  const items = [{ missions: 100 }, { missions: 1, color: "#123456" }, { missions: 99 }];
  assert.deepEqual(buildBreakdownSlices(items, 200).map(chartFields), [
    ["#42d6df", 50, 49.8, 0], ["#123456", 0.5, 0.5, 50], ["#f2c14e", 49.5, 49.3, 50.5],
  ]);
  assert.deepEqual(buildBreakdownSlices(items.slice(0, 1), 0).map(chartFields), [["#42d6df", 0, 0, 0]]);
});

test("publisher slices advance colors per faction and keep the total-based offsets", () => {
  const publishers = [
    { author: "a", faction: "resistance", missions: 100 },
    { author: "b", faction: "enlightened", missions: 80 },
    { author: "c", faction: "resistance", missions: 19 },
    { author: "d", faction: "machina", missions: 1 },
  ];
  const slices = buildPublisherSlices({ publishers, publishedMissionCount: 200 });
  assert.deepEqual(slices.map(({ author }) => author), ["a", "b", "c", "d"]);
  assert.deepEqual(slices.map(chartFields), [
    ["#72a9df", 50, 49.75, 0], ["#63d98b", 40, 39.75, 50],
    ["#5596d2", 9.5, 9.25, 90], ["#687a83", 0.5, 0.5, 99.5],
  ]);
});
