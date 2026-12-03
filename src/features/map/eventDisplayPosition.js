import positions from "./event-display-centers.json" with { type: "json" };

export function eventDisplayPosition(event) {
  if (Object.hasOwn(positions, event.id)) {
    const [lng, lat, originalLng, originalLat, missionCount] = positions[event.id];
    // A changed activity falls back until its display snapshot is refreshed.
    if (missionCount === event.missionCount && originalLng === event.lng && originalLat === event.lat) {
      return [lng, lat];
    }
  }
  return [event.lng, event.lat];
}
