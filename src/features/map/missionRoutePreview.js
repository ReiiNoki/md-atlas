export const ROUTE_MIN_ZOOM = 9.5;
const identity = (point) => point;

export function routeFeatures(missions, projectPoint = identity) {
  const features = missions.flatMap(({ id, points, stepIndices }) => {
    const segments = [];
    let segment = [];
    points.forEach((point, index) => {
      if (index && stepIndices && stepIndices[index] !== stepIndices[index - 1] + 1) {
        segments.push(segment);
        segment = [];
      }
      segment.push(projectPoint(point));
    });
    segments.push(segment);
    return segments.filter((coordinates) => coordinates.length >= 2).map((coordinates) => ({
      type: "Feature", properties: { id }, geometry: { type: "LineString", coordinates },
    }));
  });
  return { type: "FeatureCollection", features };
}

export function portalFeatures(missions, projectPoint = identity) {
  return { type: "FeatureCollection", features: missions.flatMap((m) => m.points.map((point, index) => ({
    type: "Feature", properties: { id: m.id, title: m.portalNames[index] }, geometry: { type: "Point", coordinates: projectPoint(point) },
  }))) };
}

export function missionBounds(missions, projectPoint = identity) {
  const points = missions.flatMap((m) => m.points.map(projectPoint));
  return [[Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1]))],
    [Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))]];
}
