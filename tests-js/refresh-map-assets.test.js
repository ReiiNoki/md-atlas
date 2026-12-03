import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { refreshMapAssets } from "../scripts/refresh-map-assets.mjs";

const eventId = "md-台北";
const customId = "md-custom";
const scheduledId = "md-scheduled";
const archive = "public/data/archive.json";
const catalog = "src/domain/mission-map-catalog.json";
const centers = "src/features/map/event-display-centers.json";
const audit = "scripts/fixtures/event-display-centers-audit.json";
const geometryDir = "public/prototypes/mission-maps";
const oldGeometry = `${geometryDir}/removed.json`;
const customAsset = "prototypes/custom.json";
const work = ".tmp/map-assets-refresh";
const filename = (id) => `${Buffer.from(id).toString("base64url")}.json`;
const detailPath = (id) => `data/events/${filename(id)}`;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "md-atlas-maps-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cardsPath = join(root, "cards.json");
  const read = (path) => readFile(join(root, path), "utf8");
  const json = async (path) => JSON.parse(await read(path));
  async function write(path, data) {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, JSON.stringify(data) + "\n");
  }
  const step = (longitude, latitude, step_index, poi_title) => ({ longitude, latitude, step_index, poi_title });
  const event = (id, missionCount) => ({ id, missionCount, detailPath: detailPath(id), lng: 120, lat: 25 });
  const custom = { [customId]: { asset: customAsset, geometry: "published-any-order",
    sources: [{ label: "Fixture", url: "https://example.test/custom", required: true }] } };
  const card = { banner_id: eventId, mission_id: "a", step_count: 3,
    step_list: [step(121, 25, 1, "First"), step(null, null, 2, "Missing"), step(121, 25, 3, "Third")] };
  for (const [path, data] of [
    ["cards.json", [card, { banner_id: customId, mission_id: "b", step_count: 1, step_list: [step(122, 26, 1, "Local")] }]],
    [archive, { events: [event(eventId, 1), event(customId, 1), event(scheduledId, 18)] }],
    [`public/${detailPath(eventId)}`, { id: eventId, missions: [{ id: "a" }] }],
    [`public/${detailPath(customId)}`, { id: customId, missions: [{ id: "b" }] }],
    [`public/${detailPath(scheduledId)}`, { id: scheduledId, missions: [] }],
    [`public/${customAsset}`, { eventId: customId, missions: [{ id: "b", type: "anyOrder", points: [[50, 10]], portalNames: ["Custom"] }] }],
    [catalog, { generated: ["removed"], custom }],
    [centers, { removed: true }], [audit, { removed: true }],
    [oldGeometry, { eventId: "removed" }],
  ]) await write(path, data);
  return { root, cardsPath, read, write, json, custom,
    snapshot: () => Promise.all([catalog, centers, audit, oldGeometry].map(read)) };
}

test("read-only validation and unified refresh preserve custom assets, drop stale geometry and retain display semantics", async (t) => {
  const f = await fixture(t);
  const previous = await f.snapshot();
  const immutablePaths = ["cards.json", archive, `public/${customAsset}`, ...[eventId, customId, scheduledId].map((id) => `public/${detailPath(id)}`)];
  const immutable = await Promise.all(immutablePaths.map(f.read));
  const expected = { enabled: 2, generated: 1, withoutPoints: [scheduledId], centers: { complete: 1, partial: 1, original: 1 } };
  assert.deepEqual(await refreshMapAssets({ ...f, checkOnly: true }), expected);
  assert.deepEqual(await f.snapshot(), previous);
  await assert.rejects(readdir(join(f.root, ".tmp")), { code: "ENOENT" });

  assert.deepEqual(await refreshMapAssets(f), { ...expected, updated: [geometryDir, catalog, centers, audit] });
  assert.deepEqual(await f.json(catalog), { generated: [eventId], custom: f.custom });
  assert.deepEqual(await readdir(join(f.root, geometryDir)), [filename(eventId)]);
  const map = await f.json(`${geometryDir}/${filename(eventId)}`);
  assert.deepEqual(map, { eventId, missions: [{ id: "a", points: [[121, 25], [121, 25]],
    portalNames: ["First", "Third"], stepIndices: [1, 3], missingPoints: 1, icon: null }] });
  const rows = await f.json(centers);
  assert.deepEqual(rows, { [eventId]: [121, 25, 120, 25, 1], [customId]: [122, 26, 120, 25, 1] });
  const evidence = await f.json(audit);
  assert.deepEqual(evidence.counts, expected.centers);
  assert.equal(evidence.centers[eventId].uniquePoints, 1);
  assert.equal(evidence.centers[eventId].validSteps, 2);
  assert.equal(evidence.sourceSha256, digest(immutable[0]));
  assert.equal(evidence.archiveSha256, digest(immutable[1]));
  assert.deepEqual(await Promise.all(immutablePaths.map(f.read)), immutable);
  assert.deepEqual(await refreshMapAssets({ ...f, move: () => assert.fail("identical outputs must not be replaced") }),
    { ...expected, updated: [] });
  await assert.rejects(readdir(join(f.root, work)), { code: "ENOENT" });
});

test("archive metadata changes update the audit without replacing unchanged geometry", async (t) => {
  const f = await fixture(t);
  await refreshMapAssets(f);
  const current = await f.json(archive);
  await f.write(archive, { ...current, meta: { note: "changed but not map geometry" } });
  const { updated } = await refreshMapAssets(f);
  assert.deepEqual(updated, [audit]);
  assert.equal((await f.json(audit)).archiveSha256, digest(await f.read(archive)));
});

test("an invalid later map or an empty archive fails before moving any old output", async (t) => {
  const f = await fixture(t);
  const previous = await f.snapshot();
  const move = async () => assert.fail("validation should not move published assets");
  await f.write(`public/${detailPath(customId)}`, { id: customId, missions: [{ id: "wrong" }] });
  await assert.rejects(refreshMapAssets({ ...f, move }), /Custom map has no local display center/);
  await f.write(archive, { events: [] });
  await assert.rejects(refreshMapAssets({ ...f, move }), /nonempty published archive/);
  assert.deepEqual(await f.snapshot(), previous);
  await assert.rejects(readdir(join(f.root, work)), { code: "ENOENT" });
});

test("a failed late replacement restores both the previous files and geometry directory", async (t) => {
  const f = await fixture(t);
  const previous = await f.snapshot();
  const move = async (from, to) => {
    if (from === join(f.root, work, "next", centers)) {
      assert.deepEqual(await readdir(join(f.root, geometryDir)), [filename(eventId)]);
      assert.deepEqual((await f.json(catalog)).generated, [eventId]);
      throw new Error("simulated locked destination");
    }
    await rename(from, to);
  };
  await assert.rejects(refreshMapAssets({ ...f, move }), /simulated locked destination/);
  assert.deepEqual(await f.snapshot(), previous);
  assert.deepEqual(await readdir(join(f.root, geometryDir)), ["removed.json"]);
  await assert.rejects(readdir(join(f.root, work)), { code: "ENOENT" });
});

test("a restore failure preserves displaced originals and blocks a second refresh", async (t) => {
  const f = await fixture(t);
  const previous = await f.read(catalog);
  const move = async (from, to) => {
    if (from === join(f.root, work, "next", centers) || from === join(f.root, work, "previous", catalog)) {
      throw new Error("simulated locked destination");
    }
    await rename(from, to);
  };
  await assert.rejects(refreshMapAssets({ ...f, move }), /rollback failed/);
  assert.equal(await f.read(`${work}/previous/${catalog}`), previous);
  await assert.rejects(refreshMapAssets(f), /already active or interrupted/);
  assert.equal(await f.read(`${work}/previous/${catalog}`), previous);
});
