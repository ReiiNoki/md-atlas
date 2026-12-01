import { geometricMapCenter } from "../../domain/geography/mapCenter.js";

export const PREVIEW_EVENT_ID = "md-2026-shanghai-eac8";
export const ROUTE_MIN_ZOOM = 9.5;

export function routeFeatures(missions) {
  const features = missions.flatMap(({ id, points, stepIndices }) => {
    const segments = [];
    let segment = [];
    points.forEach((point, index) => {
      if (index && stepIndices && stepIndices[index] !== stepIndices[index - 1] + 1) {
        segments.push(segment);
        segment = [];
      }
      segment.push(point);
    });
    segments.push(segment);
    return segments.filter((coordinates) => coordinates.length >= 2).map((coordinates) => ({
      type: "Feature", properties: { id }, geometry: { type: "LineString", coordinates },
    }));
  });
  return { type: "FeatureCollection", features };
}

export function portalFeatures(missions) {
  return { type: "FeatureCollection", features: missions.flatMap((m) => m.points.map((point, index) => ({
    type: "Feature", properties: { id: m.id, title: m.portalNames[index] }, geometry: { type: "Point", coordinates: point },
  }))) };
}

export function missionDisplayCenter(missions) {
  return geometricMapCenter(missions.flatMap((m) => m.points));
}

export function missionBounds(missions) {
  const points = missions.flatMap((m) => m.points);
  return [[Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))],
    [Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))]];
}
