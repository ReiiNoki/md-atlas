// UI-only local asset. No network, business-data writes or data-tools pipeline.
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { validMapPoint } from "../src/domain/geography/mapCenter.js";
const root = new URL("../", import.meta.url);
const bytes = await readFile(new URL("../data-tools/data/mission_cards.json", root));
const eventId = "md-shanghai-09d6";
const detail = JSON.parse(await readFile(new URL("public/data/events/bWQtc2hhbmdoYWktMDlkNg.json", root)));
const cards = JSON.parse(bytes).filter((m) => m.banner_id === eventId);
const badges = JSON.parse(await readFile(new URL("public/prototypes/shanghai-2016-badges.json", root)));
if (badges.eventId !== eventId || badges.missions.length !== 36 || new Set(badges.missions.map((m) => m.id)).size !== 36) throw new Error("Invalid badge identities");
const icons = new Map(badges.missions.map((m) => [m.id, m.icon]));
const missions = detail.missions.map((mission) => {
  const matches = cards.filter((m) => m.mission_id === mission.id);
  if (matches.length !== 1) throw new Error(`Missing/duplicate card ${mission.id}`);
  const card = matches[0];
  const steps = card.step_list.filter((s) => validMapPoint([s.longitude, s.latitude]));
  const icon = icons.get(mission.id);
  if (!icon || !icon.startsWith("https://lh3.googleusercontent.com/")) throw new Error(`Missing original badge: ${mission.id}`);
  return { id: mission.id, index: mission.index, title: mission.title, type: null, icon,
    points: steps.map((s) => [s.longitude, s.latitude]), portalNames: steps.map((s) => s.poi_title),
    stepIndices: steps.map((s) => s.step_index), missingPoints: card.step_count - steps.length };
});
if (missions.length !== 36) throw new Error("Expected 36 Shanghai 2016 missions");
await writeFile(new URL("public/prototypes/shanghai-2016-missions.json", root), JSON.stringify({ eventId, prototype: true,
  source: { banner: "https://bannergress.com/banner/md-shanghai-09d6", attribution: "Bannergress", inputSha256: createHash("sha256").update(bytes).digest("hex"), badges: badges.source, meaning: "Original badges and known point locations; schematic lines connect adjacent saved steps only and break at missing coordinates. Not required order or navigation." }, missions }, null, 2) + "\n");
console.log({ missions: missions.length, points: missions.reduce((n, m) => n + m.points.length, 0), missing: missions.reduce((n, m) => n + m.missingPoints, 0) });
