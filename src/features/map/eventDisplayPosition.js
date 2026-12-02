import positions from "./event-display-centers.json" with { type: "json" };

export function eventDisplayPosition(event) {
  const record = positions.centers[event.id];
  // A changed activity falls back until its display snapshot is explicitly refreshed.
  if (record && record.missionCount === event.missionCount &&
      record.original[0] === event.lng && record.original[1] === event.lat) {
    return record.center;
  }
  return [event.lng, event.lat];
}
