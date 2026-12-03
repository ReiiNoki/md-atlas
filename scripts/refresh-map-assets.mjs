// Explicit offline refresh of map UI assets. Never writes public/data or data-tools.
import { createHash } from "node:crypto";
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { geometricMapCenter, validMapPoint } from "../src/domain/geography/mapCenter.js";
import { GENERATED_MISSION_MAP_PREFIX, generatedMissionMapAsset } from "../src/domain/missionMapPaths.js";
import { prepareMissionMap } from "../src/domain/missionMapResource.js";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GEOMETRY = `public/${GENERATED_MISSION_MAP_PREFIX.slice(0, -1)}`;
const CATALOG = "src/domain/mission-map-catalog.json";
const CENTERS = "src/features/map/event-display-centers.json";
const AUDIT = "scripts/fixtures/event-display-centers-audit.json";
const OUTPUTS = [GEOMETRY, CATALOG, CENTERS, AUDIT];
const pretty = (value) => JSON.stringify(value, null, 2) + "\n";
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

function indexCards(cards) {
  if (!Array.isArray(cards)) throw new Error("Expected a mission card array");
  const byEvent = new Map();
  for (const card of cards) {
    const { banner_id: bannerId, mission_id: id, step_list: steps, step_count: count } = card ?? {};
    if (typeof bannerId !== "string" || !bannerId || typeof id !== "string" || !id ||
        !Array.isArray(steps) || !Number.isSafeInteger(count) || count < 0) {
      throw new Error(`Invalid mission card: ${bannerId}/${id}`);
    }
    if (!byEvent.has(bannerId)) byEvent.set(bannerId, new Map());
    const byId = byEvent.get(bannerId);
    if (byId.has(id)) throw new Error(`Duplicate mission card: ${bannerId}/${id}`);
    byId.set(id, card);
  }
  return byEvent;
}

async function generate(root, cardsPath) {
  const readJson = async (path) => JSON.parse(await readFile(resolve(root, path)));
  const archive = await readFile(resolve(root, "public/data/archive.json"));
  const source = await readFile(cardsPath);
  const sourceSha256 = sha256(source);
  const { events } = JSON.parse(archive);
  const { custom } = await readJson(CATALOG);
  if (!Array.isArray(events) || !events.length) throw new Error("Expected a nonempty published archive");
  if (!custom || typeof custom !== "object" || Array.isArray(custom)) throw new Error("Missing custom map catalog");
  const cards = indexCards(JSON.parse(source));
  const seenEvents = new Set();
  const generatedPaths = new Set();
  const withoutPoints = [];
  const generated = [];
  const centers = Object.create(null);
  const counts = { complete: 0, partial: 0, original: 0 };
  const files = new Map();

  for (const event of events) {
    const { id, detailPath, missionCount, lng, lat } = event ?? {};
    if (typeof id !== "string" || !id || seenEvents.has(id) || !validMapPoint([lng, lat]) ||
        (missionCount !== null && (!Number.isSafeInteger(missionCount) || missionCount < 0))) {
      throw new Error(`Invalid or duplicate archive event: ${id}`);
    }
    seenEvents.add(id);
    const asset = generatedMissionMapAsset(id);
    if (detailPath !== `data/events/${asset.slice(GENERATED_MISSION_MAP_PREFIX.length)}`) {
      throw new Error(`Unexpected detail path: ${detailPath}`);
    }
    const detail = await readJson(`public/${detailPath}`);
    if (detail?.id !== id || !Array.isArray(detail.missions)) throw new Error(`Invalid detail: ${id}`);
    const bespoke = Object.hasOwn(custom, id);
    const seenMissions = new Set();
    const allPoints = [];
    let steps = 0, validSteps = 0, completeMissions = 0;
    const missions = [];
    for (const { id: missionId } of detail.missions) {
      if (typeof missionId !== "string" || !missionId || seenMissions.has(missionId)) {
        throw new Error(`Invalid or duplicate mission: ${id}/${missionId}`);
      }
      seenMissions.add(missionId);
      const card = cards.get(id)?.get(missionId);
      // Custom assets may supply their own geometry, but their center still
      // uses the ordinary local cards, not their bespoke route points.
      if (!card) {
        if (bespoke) continue;
        throw new Error(`Published task lacks a local card: ${id}/${missionId}`);
      }
      const points = [], portalNames = [], stepIndices = [];
      for (const { longitude, latitude, poi_title, step_index } of card.step_list) {
        const point = [longitude, latitude];
        if (!validMapPoint(point)) continue;
        points.push(point);
        portalNames.push(poi_title ?? null);
        stepIndices.push(step_index);
      }
      steps += Math.max(card.step_list.length, card.step_count);
      validSteps += points.length;
      if (points.length && points.length === card.step_list.length && points.length === card.step_count) completeMissions += 1;
      allPoints.push(...points);
      if (!bespoke) missions.push({ id: missionId, points, portalNames, stepIndices,
        missingPoints: Math.max(0, card.step_count - points.length), icon: null });
    }
    const center = geometricMapCenter(allPoints);
    if (!center) {
      if (bespoke) throw new Error(`Custom map has no local display center: ${id}`);
      counts.original += 1;
      withoutPoints.push(id);
      continue;
    }
    const complete = detail.missions.length === missionCount && completeMissions === detail.missions.length;
    counts[complete ? "complete" : "partial"] += 1;
    centers[id] = { center, original: [lng, lat], missionCount,
      uniquePoints: new Set(allPoints.map(JSON.stringify)).size, validSteps, steps, complete };
    if (bespoke) {
      const config = custom[id];
      if (typeof config?.asset !== "string" || !/^[\w-]+(?:[./][\w-]+)*\.json$/.test(config.asset) ||
          config.asset.toLowerCase().startsWith(GENERATED_MISSION_MAP_PREFIX)) throw new Error(`Unsafe custom asset: ${id}`);
      if (!Array.isArray(config.sources) || !config.sources.length || !config.sources.every((source) =>
        typeof source?.label === "string" && source.label.trim() && typeof source.url === "string" &&
        URL.canParse(source.url) && new URL(source.url).protocol === "https:")) throw new Error(`Invalid custom map sources: ${id}`);
      prepareMissionMap(id, config.geometry, await readJson(`public/${config.asset}`), detail);
    } else {
      const caseFoldedAsset = asset.toLowerCase();
      if (generatedPaths.has(caseFoldedAsset)) throw new Error(`Duplicate map asset path: ${asset}`);
      generatedPaths.add(caseFoldedAsset);
      const resource = { eventId: id, missions };
      prepareMissionMap(id, "recorded-steps", resource, detail);
      generated.push(id);
      files.set(`public/${asset}`, JSON.stringify(resource) + "\n");
    }
  }
  for (const id of Object.keys(custom)) {
    if (!seenEvents.has(id)) throw new Error(`Custom map event missing from archive: ${id}`);
  }
  if (!generated.length) throw new Error("Refusing to replace an empty generated map directory");

  const payload = { method: "deduplicated-local-metric-geometric-median-v1", purpose: "Map display only; partial records are estimates, not meeting points or navigation.",
    source: "Bannergress mission cards (existing local snapshot)", sourceSha256,
    archiveSha256: sha256(archive), counts, centers };
  const runtimeRows = Object.entries(centers).map(([id, { center, original, missionCount }]) =>
    `  ${JSON.stringify(id)}: ${JSON.stringify([...center, ...original, missionCount])}`);
  files.set(CATALOG, pretty({ generated, custom }));
  files.set(CENTERS, `{\n${runtimeRows.join(",\n")}\n}\n`);
  files.set(AUDIT, pretty(payload));
  return { files, summary: { enabled: generated.length + Object.keys(custom).length,
    generated: generated.length, withoutPoints, centers: counts } };
}

async function assertDirectory(path) {
  if (!(await lstat(path)).isDirectory()) throw new Error(`Expected a directory, not a link: ${path}`);
}

async function currentOutputMatches(path, destination, files) {
  if (path !== GEOMETRY) return (await readFile(destination)).equals(Buffer.from(files.get(path)));
  const entries = await readdir(destination, { withFileTypes: true });
  if (entries.length !== files.size - (OUTPUTS.length - 1)) return false;
  for (const entry of entries) {
    const contents = files.get(`${path}/${entry.name}`);
    if (!entry.isFile() || contents === undefined ||
        !(await readFile(resolve(destination, entry.name))).equals(Buffer.from(contents))) return false;
  }
  return true;
}

async function planReplacements(root, work, files) {
  const plan = [];
  // Preflight all destinations before moving any of them. Reject linked ancestors.
  for (const path of OUTPUTS) {
    const destination = resolve(root, path);
    for (let parent = dirname(destination); parent !== root; parent = dirname(parent)) await assertDirectory(parent);
    const info = await lstat(destination).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    if (info && !(path === GEOMETRY ? info.isDirectory() : info.isFile())) {
      throw new Error(`Unexpected map output type: ${destination}`);
    }
    if (info && await currentOutputMatches(path, destination, files)) continue;
    const backup = resolve(work, "previous", path);
    await mkdir(dirname(backup), { recursive: true });
    plan.push({ path, destination, backup, staged: resolve(work, "next", path), exists: Boolean(info) });
  }
  return plan;
}

async function replaceOutputs(work, plan, move) {
  try {
    for (const output of plan) {
      if (output.exists) {
        await move(output.destination, output.backup);
        output.saved = true;
      }
      await move(output.staged, output.destination);
      output.installed = true;
    }
  } catch (error) {
    const failures = [];
    for (const output of plan.reverse()) {
      try {
        if (output.installed) await move(output.destination, output.staged);
        if (output.saved) await move(output.backup, output.destination);
      } catch (failure) { failures.push(failure); }
    }
    if (failures.length) {
      const failure = new AggregateError([error, ...failures], `Map refresh rollback failed; keep ${work} for manual recovery`);
      failure.keepWork = true;
      throw failure;
    }
    throw error;
  }
}

export async function refreshMapAssets({ root = ROOT, cardsPath, checkOnly = false, move = rename } = {}) {
  root = resolve(root);
  cardsPath ??= resolve(root, "../data-tools/data/mission_cards.json");
  if (checkOnly) return (await generate(root, cardsPath)).summary;

  const tmp = resolve(root, ".tmp");
  const work = resolve(tmp, "map-assets-refresh");
  await mkdir(tmp, { recursive: true });
  await assertDirectory(tmp);
  // A leftover directory may contain the only old copies. Never overwrite it.
  await mkdir(work).catch((error) => {
    if (error.code === "EEXIST") throw new Error(`Map refresh already active or interrupted: inspect ${work}`);
    throw error;
  });
  let keepWork = false;
  try {
    const { files, summary } = await generate(root, cardsPath);
    const plan = await planReplacements(root, work, files);
    const changed = new Set(plan.map(({ path }) => path));
    if (changed.has(GEOMETRY)) await mkdir(resolve(work, "next", GEOMETRY), { recursive: true });
    for (const [path, contents] of files) {
      const isGeometry = path.startsWith(`${GEOMETRY}/`);
      if (!changed.has(isGeometry ? GEOMETRY : path)) continue;
      const staged = resolve(work, "next", path);
      if (!isGeometry) await mkdir(dirname(staged), { recursive: true });
      await writeFile(staged, contents, { flag: "wx" });
    }
    await replaceOutputs(work, plan, move);
    return { ...summary, updated: [...changed] };
  } catch (error) {
    keepWork = error.keepWork;
    throw error;
  } finally {
    if (!keepWork) await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch((error) => {
      console.warn(`Could not remove map staging directory ${work}: ${error.message}`);
    });
  }
}

if (process.argv[1] && relative(resolve(process.argv[1]), fileURLToPath(import.meta.url)) === "") {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log("Usage: node scripts/refresh-map-assets.mjs [--check-only]\nRefresh map assets offline, or validate inputs without writing with --check-only.");
  } else {
    const checkOnly = args.length === 1 && args[0] === "--check-only";
    if (args.length && !checkOnly) throw new Error("Expected --check-only or no arguments");
    console.log(checkOnly ? "Validated map inputs:" : "Refreshed map assets:", await refreshMapAssets({ checkOnly }));
  }
}
