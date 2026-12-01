// Explicit, offline frontend asset generation; never fetches or edits business data.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { validMapPoint } from "../src/domain/geography/mapCenter.js";
import { prepareMissionMap } from "../src/domain/missionMapResource.js";

const root = new URL("../", import.meta.url);
const read = async (path) => JSON.parse(await readFile(new URL(path, root), "utf8"));
const catalogPath = "src/domain/mission-map-catalog.json";
const current = await read(catalogPath);
const generatedPrefix = "prototypes/mission-maps/";
const catalog = Object.fromEntries(Object.entries(current).filter(([, config]) => !config.asset.startsWith(generatedPrefix)));
const { events } = await read("public/data/archive.json");
const byEvent = new Map();
for (const card of await read("../data-tools/data/mission_cards.json")) {
  if (!byEvent.has(card.banner_id)) byEvent.set(card.banner_id, new Map());
  const byGuid = byEvent.get(card.banner_id);
  if (byGuid.has(card.mission_id)) throw new Error(`Duplicate task card: ${card.mission_id}`);
  byGuid.set(card.mission_id, card);
}

const assets = [];
const withoutPoints = [];
for (const event of events) {
  if (Object.hasOwn(catalog, event.id)) continue;
  const detail = await read(`public/${event.detailPath}`);
  const cards = byEvent.get(event.id);
  const missions = detail.missions.map(({ id }) => {
    const card = cards?.get(id);
    if (!card) throw new Error(`Published task lacks a local card: ${event.id}/${id}`);
    const steps = card.step_list.filter(({ longitude, latitude }) => validMapPoint([longitude, latitude]));
    return { id, points: steps.map(({ longitude, latitude }) => [longitude, latitude]),
      portalNames: steps.map(({ poi_title }) => poi_title ?? null), stepIndices: steps.map(({ step_index }) => step_index),
      missingPoints: Math.max(0, card.step_count - steps.length), icon: null };
  });
  if (!missions.some(({ points }) => points.length)) { withoutPoints.push(event.id); continue; }
  const filename = /^data\/events\/([\w-]+\.json)$/.exec(event.detailPath)?.[1];
  if (!filename) throw new Error(`Unexpected detail path: ${event.detailPath}`);
  const asset = `${generatedPrefix}${filename}`;
  const resource = { eventId: event.id, missions };
  prepareMissionMap(event.id, "recorded-steps", resource, detail);
  assets.push([asset, resource]);
  catalog[event.id] = { asset, geometry: "recorded-steps", sources: [
    { label: "Bannergress", url: `https://bannergress.com/banner/${encodeURIComponent(event.id)}` },
  ] };
}
if (new Set(assets.map(([asset]) => asset)).size !== assets.length) throw new Error("Duplicate map asset path");
// Validate the entire input before replacing any UI assets. Leave existing custom maps intact.
await mkdir(new URL(`public/${generatedPrefix}`, root), { recursive: true });
for (const [asset, resource] of assets) await writeFile(new URL(`public/${asset}`, root), JSON.stringify(resource) + "\n");
await writeFile(new URL(catalogPath, root), '{\n' + Object.entries(catalog).map(([id, config]) => `  ${JSON.stringify(id)}: ${JSON.stringify(config)}`).join(',\n') + '\n}\n');
console.log({ enabled: Object.keys(catalog).length, generated: assets.length, withoutPoints });
