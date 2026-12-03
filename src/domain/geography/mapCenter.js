export const validCoordinates = (lng, lat) => Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90;
export const validMapPoint = (point) => Array.isArray(point) && point.length === 2 && validCoordinates(point[0], point[1]);
const longitudeDelta = (value) => ((value + 180) % 360 + 360) % 360 - 180;

// Map display position only, not a meeting point or navigation waypoint.
// De-duplicate shared portals and minimize distance in a local metric projection.
export function geometricMapCenter(coordinates) {
  const unique = [...new Map(coordinates
    .filter(validMapPoint)
    .map((point) => [JSON.stringify(point), point])).values()];
  if (!unique.length) return null;
  const origin = unique[0];
  const metersPerDegree = Math.PI * 6371008.8 / 180;
  const xScale = metersPerDegree * Math.max(1e-8, Math.cos(origin[1] * Math.PI / 180));
  const points = unique.map(([lng, lat]) => [longitudeDelta(lng - origin[0]) * xScale, (lat - origin[1]) * metersPerDegree]);
  let center = points.reduce(([x, y], p) => [x + p[0] / points.length, y + p[1] / points.length], [0, 0]);
  for (let i = 0; i < 1000; i += 1) {
    let weight = 0, x = 0, y = 0, coincident = false;
    for (const point of points) {
      const distance = Math.hypot(point[0] - center[0], point[1] - center[1]);
      if (distance < 1e-7) { coincident = true; continue; }
      weight += 1 / distance; x += point[0] / distance; y += point[1] / distance;
    }
    if (!weight) break;
    const target = [x / weight, y / weight];
    // Modified Weiszfeld step also handles a median coinciding with a portal.
    const residual = weight * Math.hypot(target[0] - center[0], target[1] - center[1]);
    const blend = coincident ? Math.min(1, 1 / residual) : 0;
    const next = target.map((value, axis) => (1 - blend) * value + blend * center[axis]);
    const movement = Math.hypot(next[0] - center[0], next[1] - center[1]);
    center = next;
    if (movement < 0.001) break;
  }
  const lng = origin[0] + center[0] / xScale;
  return [lng >= -180 && lng <= 180 ? lng : longitudeDelta(lng), origin[1] + center[1] / metersPerDegree];
}
