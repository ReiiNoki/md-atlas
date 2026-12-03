import { validMapPoint } from "./geography/mapCenter.js";

export class MissionMapDetailMismatch extends Error {
  constructor() { super("Mission map does not match event detail"); }
}

export function prepareMissionMap(eventId, geometry, resource, detail) {
  if (!["recorded-steps", "published-any-order"].includes(geometry) ||
      resource?.eventId !== eventId || !Array.isArray(resource.missions)) {
    throw new Error("Invalid mission map resource");
  }
  const seen = new Set();
  const missions = resource.missions.map((mission) => {
    const { id, points, portalNames, stepIndices, missingPoints, icon } = mission ?? {};
    if (typeof id !== "string" || !id || seen.has(id) || !Array.isArray(points) || !points.every(validMapPoint) ||
        !Array.isArray(portalNames) || portalNames.length !== points.length ||
        (icon != null && (typeof icon !== "string" || !icon.startsWith("https://lh3.googleusercontent.com/"))) ||
        (missingPoints != null && (!Number.isInteger(missingPoints) || missingPoints < 0)) ||
        (geometry === "published-any-order" && mission.type !== "anyOrder") ||
        ((geometry === "recorded-steps" || stepIndices != null) && (!Array.isArray(stepIndices) ||
          stepIndices.length !== points.length || !stepIndices.every((step, i) => Number.isInteger(step) && step > (i ? stepIndices[i - 1] : 0))))) {
      throw new Error(`Invalid mission map row: ${id}`);
    }
    seen.add(id);
    return { id, points, portalNames, stepIndices, missingPoints, icon };
  });
  if (!missions.some((mission) => mission.points.length)) throw new Error("Mission map has no known points");
  if (detail?.id !== eventId || !Array.isArray(detail.missions) || missions.length !== detail.missions.length) {
    throw new MissionMapDetailMismatch();
  }
  const published = new Map(detail.missions.map((mission) => [mission?.id, mission]));
  if (!missions.every(({ id }) => published.has(id))) throw new MissionMapDetailMismatch();
  return missions.map(({ id, ...mapFields }) => ({ ...published.get(id), ...mapFields }));
}
