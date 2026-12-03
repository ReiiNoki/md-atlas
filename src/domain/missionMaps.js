import catalog from "./mission-map-catalog.json" with { type: "json" };
import { generatedMissionMapAsset } from "./missionMapPaths.js";

const generatedIds = new Set(catalog.generated);
const { custom } = catalog;

export const hasMissionMap = (id) => generatedIds.has(id) || Object.hasOwn(custom, id);

export function getMissionMap(id) {
  if (Object.hasOwn(custom, id)) return custom[id];
  if (!generatedIds.has(id)) return undefined;
  return {
    asset: generatedMissionMapAsset(id),
    geometry: "recorded-steps",
    sources: [{ label: "Bannergress", url: `https://bannergress.com/banner/${encodeURIComponent(id)}` }],
  };
}
export function missionMapLink(id, base = "/", search = "") {
  return `${base}map/${encodeURIComponent(id)}${search}`;
}
export const missionMapEntryLabel = (language) => ({ zh: "查看任务地图", en: "View mission map", ja: "ミッション地図を見る" })[language] ?? "View mission map";
