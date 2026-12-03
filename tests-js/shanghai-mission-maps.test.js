import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import catalog from "../src/domain/mission-map-catalog.json" with { type: "json" };
import { getMissionMap, hasMissionMap, missionMapLink } from "../src/domain/missionMaps.js";
import { parseUrlState, serializeUrlState } from "../src/utils/urlState.js";
import { portalFeatures, routeFeatures } from "../src/features/map/missionRoutePreview.js";
import { validMapPoint } from "../src/domain/geography/mapCenter.js";
import { explorerReducer, initialExplorerState } from "../src/app/explorerState.js";
import { MissionMapDetailMismatch, prepareMissionMap } from "../src/domain/missionMapResource.js";

const registeredIds = [...catalog.generated, ...Object.keys(catalog.custom)];

test("generic map resource handles non-Shanghai events, missing badges and gaps", () => {
  const detail = { id: "example-event", missions: [{ id: "a", title: "Official title", rating: 80 }, { id: "b" }] };
  const row = { id: "a", points: [[1, 1], [2, 2], [3, 3]], portalNames: ["A", "B", "C"], stepIndices: [1, 3, 4], icon: null, rating: 0 };
  const empty = { id: "b", points: [], portalNames: [], stepIndices: [] };
  const resource = { eventId: detail.id, missions: [row, empty] };
  const missions = prepareMissionMap(detail.id, "recorded-steps", resource, detail);
  assert.equal(missions[0].rating, 80);
  assert.equal(missions[0].icon, null);
  assert.deepEqual(routeFeatures(missions).features.map((f) => f.geometry.coordinates), [[[2, 2], [3, 3]]]);
  assert.throws(() => prepareMissionMap(detail.id, "recorded-steps", { ...resource, missions: [row, row] }, detail));
  const staleDetail = { ...detail, missions: [{ id: "old" }, { id: "b" }] };
  assert.throws(() => prepareMissionMap(detail.id, "recorded-steps", resource, staleDetail), MissionMapDetailMismatch);
  assert.throws(() => prepareMissionMap(detail.id, "recorded-steps", { ...resource, missions: [{ ...row, stepIndices: undefined }, empty] }, staleDetail),
    (error) => /Invalid mission map row/.test(error.message) && !(error instanceof MissionMapDetailMismatch));
});

test("registered mission-map links select their own activity without adding search filters", () => {
  for (const id of registeredIds) {
    const link = new URL(missionMapLink(id), "https://example.test");
    const state = parseUrlState(link);
    assert.equal(state.view, "map"); assert.equal(state.event, id); assert.equal(state.filters.query, "");
    assert.equal(state.missionMapId, id);
    assert.equal(link.pathname, `/map/${encodeURIComponent(id)}`);
    assert.deepEqual(parseUrlState(serializeUrlState(state)), state);
  }
  for (const pathname of ["/map/another-city", "/map/__proto__", "/map/%FF"]) {
    assert.equal(parseUrlState({ pathname }).event, null);
  }
  for (const id of ["another-city", "__proto__", "constructor"]) {
    assert.equal(hasMissionMap(id), false);
    assert.equal(getMissionMap(id), undefined);
  }
});

test("returning from the archive restores explicit mission mode without filtering archive results", () => {
  const id = "md-shanghai-09d6";
  const initial = initialExplorerState({ pathname: missionMapLink(id) });
  const archive = explorerReducer(initial, { type: "view", view: "archive" });
  assert.equal(archive.event, null); assert.equal(archive.filters.query, "");
  assert.equal(serializeUrlState(archive).pathname, "/archive");
  const map = explorerReducer(archive, { type: "view", view: "map" });
  assert.equal(serializeUrlState(map).pathname, missionMapLink(id));
  const normal = explorerReducer(map, { type: "exitMissionMap", fromZoom: true });
  assert.equal(serializeUrlState(normal).pathname, "/");
  assert.equal(serializeUrlState(explorerReducer(map, { type: "exitMissionMap", fromZoom: false })).pathname, `/md/${id}`);
});

test("registered resources match published identities and all activities with known points are enabled", async () => {
  const { events } = JSON.parse(await readFile(new URL("../public/data/archive.json", import.meta.url)));
  const centers = JSON.parse(await readFile(new URL("../src/features/map/event-display-centers.json", import.meta.url)));
  assert.deepEqual([...registeredIds].sort(), Object.keys(centers).sort());
  for (const id of registeredIds) {
    const config = getMissionMap(id);
    const { detailPath } = events.find((event) => event.id === id);
    const data = JSON.parse(await readFile(new URL(`../public/${config.asset}`, import.meta.url)));
    const detail = JSON.parse(await readFile(new URL(`../public/${detailPath}`, import.meta.url)));
    assert.equal(data.eventId, id);
    assert.equal(prepareMissionMap(id, config.geometry, data, detail).length, detail.missions.length);
    assert.ok(config.sources.length && config.sources.every(({ label, url }) => label && new URL(url).protocol === "https:"));
    assert.deepEqual(data.missions.map((m) => m.id), detail.missions.map((m) => m.id));
    assert.ok(data.missions.every((m) => m.points.every(validMapPoint) && m.points.length === m.portalNames.length));
    if (id === "md-2026-shanghai-eac8") {
      assert.deepEqual(config.sources.map(({ label }) => label), ["Bannergress"]);
      assert.equal(data.source.banner, `https://api.bannergress.com/bnrs/${id}`);
      assert.deepEqual(Object.keys(data.source.inputSha256), ["banner-raw.json"]);
      assert.ok(data.missions.every((m) => m.type === "anyOrder" && m.icon));
      assert.equal(routeFeatures(data.missions).features.length, 18);
    } else if (id === "md-shanghai-09d6") {
      assert.ok(data.missions.every((m) => m.type === null && m.icon.startsWith("https://lh3.googleusercontent.com/")));
      const badges = JSON.parse(await readFile(new URL("../scripts/fixtures/shanghai-2016-badges.json", import.meta.url)));
      assert.equal(badges.eventId, id);
      assert.equal(badges.missions.length, 36);
      assert.deepEqual(badges.source.fields, ["missions[].id", "missions[].picture"]);
      assert.deepEqual(badges.missions, data.missions.map(({ id, icon }) => ({ id, icon })));
      assert.equal(data.source.badges.responseSha256, badges.source.responseSha256);
      assert.equal(portalFeatures(data.missions).features.length, 222);
      assert.equal(data.missions.reduce((n, m) => n + m.missingPoints, 0), 15);
      const lines = routeFeatures(data.missions).features;
      assert.ok(lines.length >= 36);
      for (const mission of data.missions) {
        assert.equal(mission.stepIndices.length, mission.points.length);
        const expected = mission.stepIndices.filter((step, i) => i > 0 && step === mission.stepIndices[i - 1] + 1).length;
        const actual = lines.filter((line) => line.properties.id === mission.id).reduce((n, line) => n + line.geometry.coordinates.length - 1, 0);
        assert.equal(actual, expected, `Only consecutive steps are connected for ${mission.id}`);
      }
    } else if (catalog.generated.includes(id)) {
      assert.equal(config.asset, `prototypes/mission-maps/${detailPath.split("/").at(-1)}`);
      assert.deepEqual(config.sources, [{ label: "Bannergress", url: `https://bannergress.com/banner/${encodeURIComponent(id)}` }]);
      assert.equal(config.geometry, "recorded-steps");
      assert.ok(data.missions.every((m) => m.icon === null));
      assert.ok(data.missions.some((m) => m.points.length));
    }
  }
});
