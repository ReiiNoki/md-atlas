import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
const root = new URL("../public/", import.meta.url);
const load = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));

test("Darmstadt real December Intel capture preserves all 24 ratings, counters and durations", async () => {
  const archive = await load("data/archive.json");
  const event = archive.events.find((e) => e.id === "md-2026-darmstadt-a42c");
  const detail = await load(event.detailPath);
  assert.equal(event.date, "2026-09-12", "export month/capture date does not change the actual event date");
  assert.equal(event.averageRating, 89.2658);
  assert.equal(event.completions, 2543, "mission counter sum is not unique attendance");
  assert.equal(event.missionTimeSampleCount, 24);
  assert.deepEqual(detail.missions.map((m) => m.rating), [96.73,96.47,96.77,97.1,96,96.91,97.71,94.59,93.75,80.65,89.47,75.44,94.81,87.18,97.5,85.37,87.5,78.46,66.13,78.48,90.91,95.08,78.46,90.91]);
  assert.deepEqual(detail.missions.map((m) => m.completions), [203,219,204,181,192,228,176,47,39,38,48,69,99,47,51,51,65,84,76,100,110,80,80,56]);
  assert.deepEqual(detail.missions.map((m) => m.timeMilliseconds), [831665,524871,627667,667755,1073497,545227,543041,916579,1224885,3787749,1224195,1135022,1134619,830323,711552,1149110,1275096,1147774,1531303,1217438,807470,1513261,1375783,1043036]);
  assert.ok(detail.missions.every((m) => m.author === "MDNIA03" && m.authorFaction === "ENLIGHTENED"));
  assert.equal(detail.missions[0].distanceMeters, 467.2);
  assert.deepEqual(event.tags, ["nl-1331"]);
  assert.deepEqual(detail.tags, event.tags);
  for (const [id, rating, completions] of [["md-2026-guangzhou-5ebf",77.4629,4730],["md-2026-bellevue-9c3a",97.5522,602],["ultraman-md-2026-8aa2",100,248],["md-2026-shanghai-eac8",90.7805,3649]]) {
    const previous = archive.events.find((e) => e.id === id);
    assert.equal(previous.averageRating, rating);
    assert.equal(previous.completions, completions);
  }
});
