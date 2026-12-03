import { citySearchAliases, countrySearchAliases, normalizeCountryCode } from "./geography/locations.js";
import { eventActivityType } from "./activityTypes.js";
import { eventTagSearchTerms, knownEventTags } from "./eventTags.js";

export const INITIAL_FILTERS = {
  query: "",
  year: "all",
  region: "all",
  country: "all",
  missionDayType: "all",
  eventTag: "all",
  status: "all",
};

export function createQueryMatcher(query) {
  const normalized = query.trim().toLocaleLowerCase();
  if (!normalized) return () => true;
  return (event, indexedText = event.searchText) => [
    ...citySearchAliases(event.countryCode, event.city),
    ...countrySearchAliases(event.countryCode, event.country),
    event.title,
    ...eventTagSearchTerms(event),
    indexedText,
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase()
    .includes(normalized);
}

export function matchesQuery(event, query, indexedText) {
  return createQueryMatcher(query)(event, indexedText);
}

export function filterEvents(
  events,
  filters,
  deferredQuery = filters.query,
  searchIndex = null,
) {
  const matches = createQueryMatcher(deferredQuery);
  return events.filter((event) => {
    if (filters.year !== "all" && String(event.year) !== filters.year) return false;
    if (filters.region !== "all" && event.region !== filters.region) return false;
    if (
      filters.country !== "all" &&
      normalizeCountryCode(event.countryCode, event.country) !== filters.country
    ) return false;
    if (
      filters.missionDayType !== "all" &&
      eventActivityType(event) !== filters.missionDayType
    ) return false;
    if ((filters.eventTag ?? "all") !== "all" && !knownEventTags(event).includes(filters.eventTag)) return false;
    if (filters.status !== "all" && event.status !== filters.status) return false;
    return matches(event, searchIndex?.[event.id] ?? event.searchText);
  });
}

export function sortEventsByDate(events, direction = "desc") {
  const multiplier = direction === "asc" ? 1 : -1;
  return events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const aDate = typeof a.event.date === "string" ? a.event.date : "";
      const bDate = typeof b.event.date === "string" ? b.event.date : "";
      if (!aDate && !bDate) return a.index - b.index;
      if (!aDate) return 1;
      if (!bDate) return -1;
      return multiplier * aDate.localeCompare(bDate) || a.index - b.index;
    })
    .map(({ event }) => event);
}

/** Unique country filter options with event counts, most active first. */
export function countEventsByCountry(events) {
  const counts = new Map();
  for (const event of events) {
    const code = normalizeCountryCode(event.countryCode, event.country);
    if (!code) continue;
    const entry = counts.get(code) ?? { code, country: event.country, count: 0 };
    entry.count += 1;
    counts.set(code, entry);
  }
  return [...counts.values()].sort(
    (a, b) => b.count - a.count || a.code.localeCompare(b.code),
  );
}

const ANALYTICS_MISSION_FIELDS = ["id", "title", "author", "authorFaction", "rating",
  "completions", "distanceMeters", "timeMilliseconds", "offline"];

export function expandAnalytics(data) {
  if (!Array.isArray(data?.events) || !Array.isArray(data.eventFields) ||
      data.eventFields.length !== 2 || data.eventFields[0] !== "id" || data.eventFields[1] !== "missions" ||
      !Array.isArray(data.missionFields) || data.missionFields.length !== ANALYTICS_MISSION_FIELDS.length ||
      !ANALYTICS_MISSION_FIELDS.every((field, index) => field === data.missionFields[index])) {
    throw new TypeError("Invalid analytics payload");
  }
  const seen = new Set();
  const events = data.events.map((row) => {
    if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string" ||
        !row[0] || seen.has(row[0]) || !Array.isArray(row[1])) throw new TypeError("Invalid analytics event row");
    const [id, missionRows] = row;
    seen.add(id);
    const missions = missionRows.map((mission) => {
      if (!Array.isArray(mission) || mission.length !== ANALYTICS_MISSION_FIELDS.length) throw new TypeError("Invalid analytics mission row");
      const [id, title, author, authorFaction, rating, completions, distanceMeters, timeMilliseconds, offline] = mission;
      return { id, title, author, authorFaction, rating, completions, distanceMeters, timeMilliseconds, offline };
    });
    return { id, missions };
  });
  return { events };
}
