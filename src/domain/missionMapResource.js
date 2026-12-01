import { validMapPoint } from "./geography/mapCenter.js";

export function prepareMissionMap(eventId, geometry, resource, detail) {
  if (!["recorded-steps", "published-any-order"].includes(geometry) ||
      resource?.eventId !== eventId || detail?.id !== eventId || !Array.isArray(resource.missions) ||
      !Array.isArray(detail.missions) || resource.missions.length !== detail.missions.length) {
    throw new Error("Mission map does not match event detail");
  }
  const published = new Map(detail.missions.map((mission) => [mission.id, mission]));
  const seen = new Set();
  const missions = resource.missions.map((mission) => {
    const { id, points, portalNames, stepIndices, missingPoints, icon } = mission;
    if (!published.has(id) || seen.has(id) || !Array.isArray(points) || !points.every(validMapPoint) ||
        !Array.isArray(portalNames) || portalNames.length !== points.length ||
        (icon != null && (typeof icon !== "string" || !icon.startsWith("https://lh3.googleusercontent.com/"))) ||
        (missingPoints != null && (!Number.isInteger(missingPoints) || missingPoints < 0)) ||
        (geometry === "published-any-order" && mission.type !== "anyOrder") ||
        ((geometry === "recorded-steps" || stepIndices != null) && (!Array.isArray(stepIndices) ||
          stepIndices.length !== points.length || !stepIndices.every((step, i) => Number.isInteger(step) && step > (i ? stepIndices[i - 1] : 0))))) {
      throw new Error(`Invalid mission map row: ${id}`);
    }
    seen.add(id);
    return { ...published.get(id), points, portalNames, stepIndices, missingPoints, icon };
  });
  if (!missions.some((mission) => mission.points.length)) throw new Error("Mission map has no known points");
  return missions;
}
