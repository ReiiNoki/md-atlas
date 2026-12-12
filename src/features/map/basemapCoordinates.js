import coverage from "./gcj-coverage.json" with { type: "json" };

const radians = Math.PI / 180;
const axis = 6378245;
const eccentricity = 0.006693421622965943;

// Natural Earth's simplified outline is only an approximate coverage guard.
export function isMainlandPosition([longitude, lat]) {
  const lng = wrapLongitude(longitude);
  if (lng < 72 || lng > 138 || lat < 17 || lat > 56) return false;
  return coverage.some((ring) => {
    let inside = false;
    for (let i = 1; i < ring.length; i += 1) {
      const [x, y] = ring[i - 1];
      const [nextX, nextY] = ring[i];
      if ((y > lat) !== (nextY > lat) && lng < x + (nextX - x) * (lat - y) / (nextY - y)) inside = !inside;
    }
    return inside;
  });
}

const wrapLongitude = (lng) => ((lng + 180) % 360 + 360) % 360 - 180;

export function toGcj02([lng, lat]) {
  if (!isMainlandPosition([lng, lat])) return [lng, lat];
  const x = wrapLongitude(lng) - 105, y = lat - 35;
  const wave = (a, b) => (a + b) * 2 / 3;
  const common = wave(20 * Math.sin(6 * x * Math.PI), 20 * Math.sin(2 * x * Math.PI));
  const dLat = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
    + common + wave(20 * Math.sin(y * Math.PI), 40 * Math.sin(y * Math.PI / 3))
    + wave(160 * Math.sin(y * Math.PI / 12), 320 * Math.sin(y * Math.PI / 30));
  const dLng = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
    + common + wave(20 * Math.sin(x * Math.PI), 40 * Math.sin(x * Math.PI / 3))
    + wave(150 * Math.sin(x * Math.PI / 12), 300 * Math.sin(x * Math.PI / 30));
  const sin = Math.sin(lat * radians);
  const magic = 1 - eccentricity * sin * sin;
  const root = Math.sqrt(magic);
  return [lng + dLng * root / (axis * Math.cos(lat * radians) * radians),
    lat + dLat * magic * root / (axis * (1 - eccentricity) * radians)];
}

export function fromGcj02(point) {
  let [lng, lat] = point;
  for (let i = 0; i < 3; i += 1) {
    const [x, y] = toGcj02([lng, lat]);
    lng += point[0] - x;
    lat += point[1] - y;
  }
  return [lng, lat];
}
