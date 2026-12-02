import catalog from "./mission-map-catalog.json" with { type: "json" };

export const MISSION_MAPS = catalog;
export const hasMissionMap = (id) => Object.hasOwn(MISSION_MAPS, id);
export function missionMapLink(id, base = "/", search = "") {
  return `${base}map/${encodeURIComponent(id)}${search}`;
}
export const missionMapEntryLabel = (language) => ({ zh: "查看任务地图", en: "View mission map", ja: "ミッション地図を見る" })[language] ?? "View mission map";
