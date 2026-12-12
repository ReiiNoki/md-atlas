import test from "node:test";
import assert from "node:assert/strict";
import { BASEMAPS, effectiveBasemap, rasterBasemapSource } from "../src/features/map/basemaps.js";
import { fromGcj02, toGcj02 } from "../src/features/map/basemapCoordinates.js";
import { missionBounds, portalFeatures, routeFeatures } from "../src/features/map/missionRoutePreview.js";

const beijing = Object.freeze([116.397, 39.908]);
const overseas = [[135.502, 34.693], [126.978, 37.567], [121.565, 25.034], [2.35, 48.86]];
const near = (actual, expected, tolerance = 1e-7) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} ≉ ${expected}`);

test("street tiles require no SDK key and Tencent uses TMS tile rows", () => {
  assert.deepEqual(Object.keys(BASEMAPS), ["intel", "google", "amap", "tencent"]);
  for (const [id, host] of [["google", "mt0.google.com"], ["amap", "wprd01.is.autonavi.com"], ["tencent", "rt0.map.gtimg.com"]]) {
    const source = rasterBasemapSource(id);
    assert.equal(source.type, "raster");
    assert.equal(source.tileSize, 256);
    assert.equal(source.scheme, id === "tencent" ? "tms" : "xyz");
    assert.equal(new URL(source.tiles[0]).hostname, host);
    assert.ok(["{z}", "{x}", "{y}"].every((placeholder) => source.tiles[0].includes(placeholder)));
    assert.ok(source.attribution.startsWith("&copy;"));
  }
});

test("AMap and Tencent fall back outside mainland coverage; Google remains global", () => {
  for (const id of ["amap", "tencent"]) {
    assert.equal(effectiveBasemap(id, beijing, 2), id);
    assert.equal(effectiveBasemap(id, [beijing[0] + 360, beijing[1]], 10), id);
    assert.equal(effectiveBasemap(id, beijing, 1), "intel");
    for (const point of overseas) assert.equal(effectiveBasemap(id, point, 12), "intel");
  }
  assert.equal(effectiveBasemap("google", overseas[0], 3), "google");
  assert.equal(effectiveBasemap("unknown", beijing, 15), "intel");
});

test("mainland points and world copies round-trip without changing the source geometry", () => {
  const expected = [116.4032434, 39.9094034];
  const result = toGcj02(beijing);
  result.forEach((value, i) => near(value, expected[i], 1e-6));
  fromGcj02(result).forEach((value, i) => near(value, beijing[i]));
  const wrap = toGcj02([beijing[0] + 360, beijing[1]]);
  near(wrap[0], result[0] + 360);
  near(wrap[1], result[1]);
  for (const point of overseas) assert.deepEqual(toGcj02(point), point);
  const points = [beijing, [116.398, 39.91], [116.399, 39.92]];
  const original = structuredClone(points);
  const missions = [{ id: "m1", points, portalNames: ["A", "B", "C"], stepIndices: [1, 2, 4] }];
  assert.deepEqual(routeFeatures(missions, toGcj02).features[0].geometry.coordinates, points.slice(0, 2).map(toGcj02));
  assert.deepEqual(portalFeatures(missions, toGcj02).features[2].geometry.coordinates, toGcj02(points[2]));
  assert.deepEqual(missionBounds(missions, toGcj02), [result, toGcj02(points[2])]);
  assert.deepEqual(points, original);
});
