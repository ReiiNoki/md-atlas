// Build the frontend map from the saved Bannergress response only, without network or MDTrace input.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { prepareMissionMap } from "../src/domain/missionMapResource.js";

const root = new URL("../", import.meta.url);
const eventId = "md-2026-shanghai-eac8";
const bytes = await readFile(new URL("../data-tools/output/research/shanghai-2026-20261128/banner-raw.json", root));
const banner = JSON.parse(bytes);
const detail = JSON.parse(await readFile(new URL("public/data/events/bWQtMjAyNi1zaGFuZ2hhaS1lYWM4.json", root)));
if (banner.id !== eventId) throw new Error("Unexpected Bannergress banner");
const resource = { eventId, prototype: true, source: {
  banner: `https://api.bannergress.com/bnrs/${eventId}`,
  meaning: "Bannergress portal step order schematic, not required order or walking navigation",
  inputSha256: { "banner-raw.json": createHash("sha256").update(bytes).digest("hex") },
}, missions: Object.entries(banner.missions).sort(([a], [b]) => Number(a) - Number(b)).map(([index, mission]) => ({
  id: mission.id, index: Number(index) + 1, title: mission.title, type: mission.type, icon: mission.picture,
  points: mission.steps.map(({ poi }) => [poi.longitude, poi.latitude]),
  portalNames: mission.steps.map(({ poi }) => poi.title),
})) };
prepareMissionMap(eventId, "published-any-order", resource, detail);
await writeFile(new URL("public/prototypes/shanghai-missions.json", root), JSON.stringify(resource) + "\n");
