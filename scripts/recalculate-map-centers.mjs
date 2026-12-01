// Explicit offline UI-only calculation. Reads local sources; never writes public/data or data-tools.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { geometricMapCenter, validMapPoint } from "../src/domain/geography/mapCenter.js";

const root = new URL("../", import.meta.url);
const source = await readFile(new URL("../data-tools/data/mission_cards.json", root));
const archive = await readFile(new URL("public/data/archive.json", root));
const cards = JSON.parse(source);
const { events } = JSON.parse(archive);
const byPair = new Map();
for (const card of cards) {
  const key = JSON.stringify([card.banner_id, card.mission_id]);
  if (byPair.has(key)) throw new Error(`Duplicate mission card: ${key}`);
  byPair.set(key, card);
}
const centers = {};
const counts = { complete: 0, partial: 0, original: 0 };
for (const event of events) {
  const detail = JSON.parse(await readFile(new URL(`public/${event.detailPath}`, root)));
  const points = [];
  let steps = 0, validSteps = 0, completeMissions = 0;
  for (const mission of detail.missions) {
    const card = byPair.get(JSON.stringify([event.id, mission.id]));
    const rows = card?.step_list ?? [];
    const valid = rows.map((step) => [step.longitude, step.latitude]).filter(validMapPoint);
    steps += Math.max(rows.length, card?.step_count ?? 0);
    validSteps += valid.length;
    if (valid.length && valid.length === rows.length && rows.length === card.step_count) completeMissions += 1;
    points.push(...valid);
  }
  const center = geometricMapCenter(points);
  if (!center) { counts.original += 1; continue; }
  const complete = detail.missions.length === event.missionCount && completeMissions === detail.missions.length;
  counts[complete ? "complete" : "partial"] += 1;
  centers[event.id] = { center, original: [event.lng, event.lat], missionCount: event.missionCount,
    uniquePoints: new Set(points.map(JSON.stringify)).size, validSteps, steps, complete };
}
const payload = { method: "deduplicated-local-metric-geometric-median-v1", purpose: "Map display only; partial records are estimates, not meeting points or navigation.",
  source: "Bannergress mission cards (existing local snapshot)",
  sourceSha256: createHash("sha256").update(source).digest("hex"),
  archiveSha256: createHash("sha256").update(archive).digest("hex"), counts, centers };
await writeFile(new URL("src/features/map/event-display-centers.json", root), JSON.stringify(payload, null, 2) + "\n");
console.log("Map display centers recalculated:", counts);
