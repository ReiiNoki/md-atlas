import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expandAnalytics, filterEvents, INITIAL_FILTERS } from "../src/domain/archive.js";
import { EVENT_TAG_IDS, knownEventTags } from "../src/domain/eventTags.js";

const publicRoot = new URL("../public/", import.meta.url);
const archive = JSON.parse(await readFile(new URL("data/archive.json", publicRoot), "utf8"));
const analyticsPayload = JSON.parse(
  await readFile(new URL("data/analytics-v2.json", publicRoot), "utf8"),
);
const legacyAnalytics = JSON.parse(await readFile(new URL("data/analytics.json", publicRoot), "utf8"));
const searchIndex = JSON.parse(
  await readFile(new URL("data/search-index.json", publicRoot), "utf8"),
);
const officialMissions = JSON.parse(
  await readFile(new URL("data/official-missions.json", publicRoot), "utf8"),
);
const officialMissionSearchIndex = JSON.parse(
  await readFile(new URL("data/official-mission-search-index.json", publicRoot), "utf8"),
);

test("generated archive metadata matches event summaries", () => {
  assert.equal(archive.meta.eventCount, archive.events.length);
  assert.ok(archive.meta.missionCount > archive.meta.eventCount);
  assert.ok(archive.meta.yearRange.min <= archive.meta.yearRange.max);
});

test("compact analytics carries only event IDs and missions and matches the archive", () => {
  const analytics = expandAnalytics(analyticsPayload);
  assert.deepEqual(analyticsPayload.eventFields, ["id", "missions"]);
  assert.deepEqual(analytics.events.map(({ id }) => id), archive.events.map(({ id }) => id));
  assert.ok(analytics.events.every((event) => Object.keys(event).length === 2));
  assert.equal(
    analytics.events.reduce((total, event) => total + event.missions.length, 0),
    archive.meta.missionCount,
  );
  const firstMissionEvent = analytics.events.find((event) => event.missions.length);
  assert.ok(firstMissionEvent);
  assert.equal(typeof firstMissionEvent.missions[0].title, "string");
  assert.equal("authorFaction" in firstMissionEvent.missions[0], true);
});

test("old URL still serves legacy rows with the same 15,000+ mission records as the compact URL", () => {
  assert.deepEqual(legacyAnalytics.eventFields,
    ["id", "year", "city", "country", "countryCode", "region", "missionDayType", "missionCount", "missions"]);
  assert.deepEqual(legacyAnalytics.missionFields, analyticsPayload.missionFields);
  assert.deepEqual(legacyAnalytics.events.map(([id, , , , , , , , missions]) => [id, missions]), analyticsPayload.events);
  assert.throws(() => expandAnalytics(legacyAnalytics), /Invalid analytics payload/);
});

test("compact analytics rejects malformed rows", () => {
  const [id, missions] = analyticsPayload.events.find(([, rows]) => rows.length);
  const single = { ...analyticsPayload, events: [[id, missions]] };
  assert.throws(() => expandAnalytics({ ...single, events: [[id, missions], [id, missions]] }), /event row/);
  assert.throws(() => expandAnalytics({ ...single, missionFields: [...single.missionFields].reverse() }), /Invalid analytics payload/);
  assert.throws(() => expandAnalytics({ ...single, events: [[id, [["truncated"]]]] }), /mission row/);
});

test("every event has its published detail file without depending on maintenance tools", async () => {
  let missionCount = 0;
  for (const event of archive.events) {
    const filename = `${Buffer.from(event.id, "utf8").toString("base64url")}.json`;
    assert.equal(event.detailPath, `data/events/${filename}`);
    const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
    assert.equal(detail.id, event.id);
    assert.equal(event.address, detail.address);
    assert.equal(detail.missionCount, event.missionCount);
    assert.deepEqual(detail.tags, event.tags);
    if (event.tags) assert.deepEqual(knownEventTags(event), event.tags);
    assert.ok(Array.isArray(detail.missions));
    if (!(event.status === "scheduled" && detail.missions.length === 0)) {
      assert.equal(detail.missions.length, event.missionCount);
    }
    missionCount += detail.missions.length;
  }
  assert.equal(missionCount, archive.meta.missionCount);
});

test("archive list averages match independent valid samples from published details", async () => {
  for (const event of [...archive.events, ...officialMissions.events]) {
    const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
    for (const [source, average, count] of [
      ["distanceMeters", "averageMissionDistanceMeters", "missionDistanceSampleCount"],
      ["timeMilliseconds", "averageMissionTimeMilliseconds", "missionTimeSampleCount"],
    ]) {
      const samples = detail.missions.map((mission) => mission[source]).filter((value) => typeof value === "number" && Number.isFinite(value) && value >= 0);
      assert.equal(event[count], samples.length, `${event.id}: ${count}`);
      if (!samples.length) assert.equal(event[average], null, `${event.id}: ${average}`);
      else {
        const expected = samples.reduce((total, value) => total + value, 0) / samples.length;
        assert.ok(Number.isFinite(event[average]) && event[average] >= 0);
        assert.ok(Math.abs(event[average] - expected) <= Math.max(1, expected) * 1e-12, `${event.id}: ${average}`);
      }
    }
  }
});

test("event summaries expose normalized known statuses", () => {
  const allowedStatuses = new Set(["online", "offline", "partially_offline", "scheduled"]);
  for (const event of archive.events) {
    assert.equal(
      allowedStatuses.has(event.status),
      true,
      `${event.id} has unexpected status ${event.status}`,
    );
  }
});

test("every event has one audited Mission Day type", () => {
  const allowedTypes = new Set(["md-xma", "md-standard", "md-lite"]);
  const counts = Object.create(null);
  for (const event of archive.events) {
    assert.equal(
      allowedTypes.has(event.missionDayType),
      true,
      `${event.id} has unexpected Mission Day type ${event.missionDayType}`,
    );
    counts[event.missionDayType] = (counts[event.missionDayType] ?? 0) + 1;
  }
  assert.equal(Object.values(counts).reduce((total, count) => total + count, 0), archive.events.length);
});

test("archive-only official mission sets stay separate from Mission Day data", async () => {
  assert.equal(officialMissions.meta.eventCount, officialMissions.events.length);
  assert.equal(archive.meta.eventCount, archive.events.length);
  const missionDayIds = new Set(archive.events.map((event) => event.id));
  const typeCounts = Object.create(null);
  let missionCount = 0;
  for (const event of officialMissions.events) {
    assert.equal(missionDayIds.has(event.id), false);
    typeCounts[event.activityType] = (typeCounts[event.activityType] ?? 0) + 1;
    assert.equal(typeof officialMissionSearchIndex[event.id], "string");
    const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
    assert.equal(detail.id, event.id);
    assert.equal(detail.activityType, event.activityType);
    assert.equal(detail.missions.length, event.missionCount);
    missionCount += detail.missions.length;
  }
  const allowedTypes = new Set(["anime_collaboration", "brand_campaign", "goruck", "intel_ops", "special_event"]);
  assert.ok(Object.keys(typeCounts).every((type) => allowedTypes.has(type)));
  assert.equal(missionCount, officialMissions.meta.missionCount);
  assert.equal(
    officialMissions.events.find((event) => event.id === "gr-fredericksburg-scavenger-hunt-ebf6").date,
    null,
  );
});

test("New Taipei Christmasland is a standard MD with a separate audited mosaic label", async () => {
  const id = "新北耶誕城-9203";
  const event = archive.events.find((entry) => entry.id === id);
  assert.ok(event);
  assert.equal(event.title, "新北耶誕城");
  assert.equal(event.date, "2015-12-05");
  assert.equal(event.missionDayType, "md-standard");
  assert.deepEqual(event.tags, ["mosaic-md", "festival"]);
  assert.equal(event.missionCount, 18);
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.equal(detail.missionDayType, event.missionDayType);
  assert.deepEqual(detail.tags, event.tags);
  assert.equal(detail.missions.length, 18);
  assert.equal(detail.missions[0].id, "9b2b06a131b64623a1d9ffc185740394.1c");
  assert.equal(detail.missions[17].id, "4c056361de7e42e4b4419fd8e48fe35e.1c");
  assert.ok(searchIndex[id].includes("新北耶誕城01-18"));
  assert.equal(expandAnalytics(analyticsPayload).events.find((entry) => entry.id === id).missions.length, 18);
  assert.equal(officialMissions.events.some((entry) => entry.id === id), false);
  assert.equal(Object.hasOwn(officialMissionSearchIndex, id), false);
  assert.equal(officialMissions.events.find((entry) => entry.id === "festival-of-lights-2016-b5af").activityType, "special_event");
  assert.equal(archive.events.find((entry) => entry.id === "md-berlin-84b2").missionCount, 24);
});

test("seven audited mosaic MDs retain independent types and intersect with real data filters", async () => {
  const expected = [
    ["新北耶誕城-9203", "2015-12-05", "md-standard", 18],
    ["milan-mission-day-e60a", "2015-12-13", "md-xma", 24],
    ["md-aegis-nova-brooklyn-ny-1862", "2016-05-29", "md-xma", 42],
    ["niantic-mission-day-moscow-7106", "2016-06-26", "md-xma", 24],
    ["niantic-mission-day-sydney-a4d6", "2016-06-26", "md-xma", 24],
    ["md-building-our-singapore-14dc", "2016-09-25", "md-xma", 18],
    ["md-melaka-ce1f", "2017-05-14", "md-standard", 18],
  ];
  const filters = { ...INITIAL_FILTERS, eventTag: "mosaic-md" };
  const tagged = filterEvents(archive.events, filters);
  assert.deepEqual(tagged.map((event) => event.id).sort(), expected.map(([id]) => id).sort());
  assert.equal(tagged.reduce((count, event) => count + event.missionCount, 0), 168);
  assert.equal(filterEvents(archive.events, { ...filters, missionDayType: "md-xma" }).length, 5);
  assert.equal(filterEvents(archive.events, { ...filters, missionDayType: "md-standard" }).length, 2);
  assert.equal(filterEvents(archive.events, { ...filters, missionDayType: "md-lite" }).length, 0);
  assert.equal(filterEvents(archive.events, { ...filters, year: "2016" }).length, 4);
  for (const [id, date, type, count] of expected) {
    const event = tagged.find((entry) => entry.id === id);
    assert.equal(event.date, date);
    assert.equal(event.missionDayType, type);
    assert.ok(event.tags.includes("mosaic-md"));
    assert.equal(event.missionCount, count);
    const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
    assert.equal(detail.missionDayType, type);
    assert.deepEqual(detail.tags, event.tags);
    assert.equal(detail.missions.length, count);
    assert.equal(officialMissions.events.some((entry) => entry.id === id), false);
  }
  assert.ok(["md-penang-b331", "md-penang-heritage-22d6"].every((id) => !tagged.some((event) => event.id === id)));
});

test("each approved tag has reviewed archive results without reclassifying MDs", () => {
  const examples = {
    "mosaic-md": "新北耶誕城-9203",
    food: "md-penang-b331",
    festival: "新北耶誕城-9203",
    art: "md-2022-glasgow-ad18",
    acg: "missionday-gen-con-f582",
    "historical-figures": "md-2026-shanghai-eac8",
    "war-remembrance": "md-2022-stolpersteine-berlin-0d29",
    religion: "md-2026-hong-kong-63da",
    "city-history": "md-penang-heritage-22d6",
    nature: "md-2024-goyang-0a04",
    "special-activity": "mdas-missionday-at-sea-f883",
    "nl-1331": "md2023-nashville-3478",
  };
  assert.deepEqual(EVENT_TAG_IDS, Object.keys(examples));
  for (const [tag, id] of Object.entries(examples)) {
    const results = filterEvents(archive.events, { ...INITIAL_FILTERS, eventTag: tag });
    assert.ok(results.some((event) => event.id === id), tag);
  }
  const food = filterEvents(archive.events, { ...INITIAL_FILTERS, eventTag: "food" });
  for (const id of ["md-penang-b331", "md-2023-bangkok-d651", "md-2024-macau-local-gourmet-2b86"]) {
    assert.ok(food.some((event) => event.id === id), id);
  }
  for (const id of ["md-penang-heritage-22d6", "md-2025-桃園-6401", "md-2024-台南-d613"]) {
    assert.ok(!food.some((event) => event.id === id), id);
  }
  const sea = archive.events.find((event) => event.id === examples["special-activity"]);
  assert.equal(sea.missionDayType, "md-standard");
  assert.equal(sea.missionCount, 8);
  assert.ok(!officialMissions.events.some((event) => event.id === sea.id));
});

test("NL-1331 marks documented visits, not every anomaly with a Portal", () => {
  const filters = { ...INITIAL_FILTERS, eventTag: "nl-1331" };
  const tagged = new Map(filterEvents(archive.events, filters).map((event) => [event.id, event]));
  for (const id of ["md-frisco-2018-6a88", "md2023-nashville-3478", "md-2026-darmstadt-a42c"]) {
    assert.equal(tagged.get(id)?.missionDayType, "md-standard", id);
  }
  for (const id of ["md-2023-jacksonville-73eb", "md-2025-tucson-0da5", "md2026-denver-ff0a"]) {
    assert.equal(tagged.get(id)?.missionDayType, "md-xma", id);
  }
  for (const id of ["md-2024-seattle-b901", "md-2026-hong-kong-63da", "md-2023-benton-3dfd", "mdas-missionday-at-sea-f883"]) {
    assert.ok(archive.events.some((event) => event.id === id), id);
    assert.equal(tagged.has(id), false, id);
  }
  for (const query of ["1331", "NL1331", "NL-1331 聯動"]) {
    assert.equal(filterEvents([tagged.get("md2023-nashville-3478")], { ...INITIAL_FILTERS, query }).length, 1, query);
  }
});

test("Berlin EXO5 and Tottori can be filtered by their reviewed themes without changing MD type", () => {
  for (const [id, eventTag, missionDayType, missionCount] of [
    ["md-exo5-berlin-fd47", "war-remembrance", "md-xma", 24],
    ["mdtt-9c40", "nature", "md-standard", 12],
  ]) {
    const filters = { ...INITIAL_FILTERS, eventTag, missionDayType };
    const event = filterEvents(archive.events, filters).find((entry) => entry.id === id);
    assert.ok(event, id);
    assert.equal(event.missionCount, missionCount);
  }
});

test("the 2026 Denver banner replaces its placeholder without overwriting the 2016 event", async () => {
  const denver = archive.events.find((event) => event.id === "md2026-denver-ff0a");
  assert.equal(archive.events.some((event) => event.id === "scheduled-md-2026-denver"), false);
  assert.equal(denver.date, "2026-09-20");
  assert.equal(denver.missionDayType, "md-xma");
  assert.equal(denver.status, "online");
  assert.equal(denver.missionCount, 24);
  const detail = JSON.parse(await readFile(new URL(denver.detailPath, publicRoot), "utf8"));
  assert.equal(detail.missions.length, 24);
  assert.ok(detail.missions.every((mission) => mission.author === "NIAMission02"));
  assert.ok(detail.missions.every((mission) => mission.authorFaction === "ENLIGHTENED"));
  assert.ok(detail.missions.every((mission) => typeof mission.rating === "number" && mission.rating >= 0 && mission.rating <= 100));
  assert.ok(archive.events.some((event) => event.id === "md-denver-a948" && event.date === "2016-08-28"));
});

test("the 2026 Zhuhai banner replaces its placeholder with published mission details", async () => {
  const id = "md-2026-zhuhai-bd33";
  const matches = archive.events.filter((event) => event.id === id);
  assert.equal(matches.length, 1);
  assert.equal(archive.events.some((event) => event.id === "scheduled-md-2026-zhuhai"), false);
  const [event] = matches;
  assert.equal(event.title, "MD 2026: Zhuhai");
  assert.equal(event.date, "2026-11-07");
  assert.equal(event.year, 2026);
  assert.equal(event.status, "online");
  assert.equal(event.missionDayType, "md-standard");
  assert.equal(event.missionCount, 18);
  assert.equal(event.picture, "https://api.bannergress.com/bnrs/pictures/15f92659a7acee59239e05dabff03924");
  assert.equal(event.lat, 22.259495);
  assert.equal(event.lng, 113.573393);
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.equal(detail.picture, event.picture, "Zhuhai summary and detail must use the same reviewed image");
  assert.equal(detail.missions.length, event.missionCount);
  assert.equal(detail.onlineMissionCount, detail.missions.length);
  assert.equal(detail.offlineMissionCount, 0);
  assert.deepEqual(detail.missions.map((mission) => mission.index), Array.from({ length: event.missionCount }, (_, index) => index + 1));
  assert.equal(new Set(detail.missions.map((mission) => mission.id)).size, event.missionCount);
  assert.ok(detail.missions.every((mission) => mission.status === "published" && mission.title.startsWith("MD 2026: Zhuhai,")));
  assert.ok(detail.missions.every((mission) => mission.author === "NIAMission01" && mission.authorFaction === "RESISTANCE"));
  assert.equal(detail.missions[0].title, "MD 2026: Zhuhai, 九洲城");
  assert.ok(searchIndex[id].includes("九洲城"));
  const counts = detail.missions.map((mission) => mission.completions);
  if (counts.some((count) => count == null)) assert.equal(event.completions, null);
  else assert.equal(event.completions, counts.reduce((total, count) => total + count, 0));
  const statistics = expandAnalytics(analyticsPayload).events.find((entry) => entry.id === id);
  assert.equal(statistics.missions.length, detail.missions.length);
  assert.deepEqual(statistics.missions.map((mission) => mission.id), detail.missions.map((mission) => mission.id));
});

test("Zhuhai uses the reviewed latest MDTrace snapshot without summing historical readings", async () => {
  const event = archive.events.find((entry) => entry.id === "md-2026-zhuhai-bd33");
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.equal(event.date, "2026-11-07", "the collection window must not replace the official event date");
  assert.equal(event.completions, 2756);
  assert.equal(event.averageRating, 75.7295);
  assert.ok(detail.missions.every((mission) => Number.isInteger(mission.completions) && mission.completions >= 0));
  assert.ok(detail.missions.every((mission) => typeof mission.rating === "number" && mission.rating >= 0 && mission.rating <= 100));
  assert.equal(event.completions, detail.missions.reduce((sum, mission) => sum + mission.completions, 0));
  const ratingMean = detail.missions.reduce((sum, mission) => sum + mission.rating, 0) / detail.missions.length;
  assert.ok(Math.abs(event.averageRating - ratingMean) <= 0.00005, "activity rating is an unweighted task mean");
  assert.equal(event.missionTimeSampleCount, detail.missions.length);
  const timeMean = detail.missions.reduce((sum, mission) => sum + mission.timeMilliseconds, 0) / detail.missions.length;
  assert.ok(Math.abs(event.averageMissionTimeMilliseconds - timeMean) < 1e-6);
  assert.equal(event.missionDistanceSampleCount, detail.missions.length);
  assert.ok(Math.abs(event.averageMissionDistanceMeters - 434.8333333333333) < 1e-9);
  const jiuzhoucheng = detail.missions.find((mission) => mission.id === "bcc535cdf0524b13a06b877c9caf8bcb.1c");
  assert.equal(jiuzhoucheng.index, 1, "MDTrace order 6 must not overwrite the Bannergress order");
  assert.equal(jiuzhoucheng.completions, 207);
  assert.equal(jiuzhoucheng.rating, 85.1852);
  assert.equal(jiuzhoucheng.timeMilliseconds, 522549);
});

test("the 2026 Khon Kaen banner replaces only its own placeholder with 24 reviewed missions", async () => {
  const id = "md-2026-khon-kaen-5d27";
  const matches = archive.events.filter((event) => event.id === id);
  assert.equal(matches.length, 1);
  assert.equal(archive.events.some((event) => event.id === "scheduled-md-2026-khon-kaen"), false);
  const [event] = matches;
  assert.equal(event.title, "MD 2026: Khon Kaen");
  assert.equal(event.city, "Khon Kaen");
  assert.equal(event.countryCode, "TH");
  assert.equal(event.date, "2026-11-14");
  assert.equal(event.year, 2026);
  assert.equal(event.status, "online");
  assert.equal(event.missionDayType, "md-standard");
  assert.equal(event.missionCount, 24);
  assert.equal(event.picture, "https://api.bannergress.com/bnrs/pictures/3fbb2d49406d35ca1a13a7bc5a7b7d56");
  assert.equal(event.lat, 16.432336);
  assert.equal(event.lng, 102.824094);
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.equal(detail.picture, event.picture);
  assert.equal(detail.date, detail.endDate);
  assert.equal(detail.timezone, "Asia/Bangkok");
  assert.equal(detail.missions.length, event.missionCount);
  assert.equal(detail.onlineMissionCount, detail.missions.length);
  assert.equal(detail.offlineMissionCount, 0);
  assert.deepEqual(detail.missions.map((mission) => mission.index), Array.from({ length: event.missionCount }, (_, index) => index + 1));
  assert.equal(new Set(detail.missions.map((mission) => mission.id)).size, detail.missions.length);
  assert.ok(detail.missions.every((mission) => mission.author === "NIAMission01" && mission.authorFaction === "RESISTANCE"));
  assert.ok(detail.missions.every((mission) => mission.status === "published" && !mission.offline));
  assert.equal(detail.missions[0].id, "14481a0746034184a571f999810919bd.1c");
  assert.equal(detail.missions[0].title, "MD 2026: KHON KAEN, Central Plaza");
  assert.equal(detail.missions[3].title, "MD 2026: Khon Kaen Train Station", "preserve the original mixed-case title");
  assert.ok(searchIndex[id].includes("Central Plaza") && searchIndex[id].includes("Khon Kaen Train Station"));
  const statistics = expandAnalytics(analyticsPayload).events.find((entry) => entry.id === id);
  assert.equal(statistics.missions.length, detail.missions.length);
  assert.deepEqual(statistics.missions.map((mission) => mission.id), detail.missions.map((mission) => mission.id));
  const completionCounts = detail.missions.map((mission) => mission.completions);
  if (completionCounts.some((count) => count == null)) assert.equal(event.completions, null);
  const noviSad = archive.events.find((entry) => entry.id === "md-novi-sad-novi-sad-f1a1");
  assert.equal(noviSad.date, event.date, "a different activity on the same date must survive independently");
  assert.equal(noviSad.status, "online");
});

test("the 2026 Novi Sad banner replaces its own placeholder without changing Khon Kaen", async () => {
  const id = "md-novi-sad-novi-sad-f1a1";
  const matches = archive.events.filter((event) => event.id === id);
  assert.equal(matches.length, 1);
  assert.equal(archive.events.some((event) => event.id === "scheduled-md-2026-novi-sad"), false);
  const [event] = matches;
  assert.equal(event.title, "MD Novi Sad Novi Sad", "preserve the Banner's original title");
  assert.equal(event.city, "Novi Sad");
  assert.equal(event.countryCode, "RS");
  assert.equal(event.date, "2026-11-14");
  assert.equal(event.year, 2026);
  assert.equal(event.status, "online");
  assert.equal(event.missionDayType, "md-standard");
  assert.equal(event.missionCount, 18);
  assert.equal(event.picture, "https://api.bannergress.com/bnrs/pictures/7aea039ffe2f5f8409a4343b299b44cb");
  assert.equal(event.lat, 45.265569);
  assert.equal(event.lng, 19.830374);
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.equal(detail.picture, event.picture);
  assert.equal(detail.date, detail.endDate);
  assert.equal(detail.timezone, "Europe/Belgrade");
  assert.equal(detail.missions.length, event.missionCount);
  assert.equal(detail.onlineMissionCount, detail.missions.length);
  assert.equal(detail.offlineMissionCount, 0);
  assert.deepEqual(detail.missions.map((mission) => mission.index), Array.from({ length: event.missionCount }, (_, index) => index + 1));
  assert.equal(new Set(detail.missions.map((mission) => mission.id)).size, detail.missions.length);
  assert.ok(detail.missions.every((mission) => mission.author === "NIAMission02" && mission.authorFaction === "ENLIGHTENED"));
  assert.ok(detail.missions.every((mission) => mission.status === "published" && !mission.offline));
  assert.equal(detail.missions[0].id, "dd77c2a41eff448780fc05bbcba4d8e6.1c");
  assert.equal(detail.missions[0].title, "MD Novi Sad 2026: Memorial Steam Locomotive");
  assert.equal(detail.missions[8].title, "MD Novi Sad: Novi Sad Synagogue", "do not invent a year in a source mission title");
  assert.equal(detail.missions[17].title, "MD Novi Sad 2026: Štrand");
  assert.ok(searchIndex[id].includes("Memorial Steam Locomotive") && searchIndex[id].includes("Štrand"));
  const statistics = expandAnalytics(analyticsPayload).events.find((entry) => entry.id === id);
  assert.deepEqual(statistics.missions.map((mission) => mission.id), detail.missions.map((mission) => mission.id));
  if (detail.missions.some((mission) => mission.completions == null)) assert.equal(event.completions, null);
  const khonKaen = archive.events.find((entry) => entry.id === "md-2026-khon-kaen-5d27");
  assert.equal(khonKaen.date, event.date);
  assert.equal(khonKaen.missionCount, 24);
  assert.equal(khonKaen.status, "online");
});

test("the November 17 IITC import supplies all 42 Khon Kaen and Novi Sad statistics", async () => {
  const expected = [
    ["md-2026-khon-kaen-5d27", 24, 99.1071, 299, 638.6458333333334, 705508.0416666666, 18, 633.6, 911110],
    ["md-novi-sad-novi-sad-f1a1", 18, 99.8017, 719, 398.2055555555555, 835571.4444444445, 30, 168.7, 710331],
  ];
  for (const [id, count, rating, completions, distance, time, firstCount, firstDistance, firstTime] of expected) {
    const event = archive.events.find((entry) => entry.id === id);
    const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
    assert.equal(event.averageRating, rating);
    assert.equal(event.completions, completions, "sum of mission counters, not event attendance");
    assert.equal(event.missionDistanceSampleCount, count);
    assert.equal(event.missionTimeSampleCount, count);
    assert.ok(Math.abs(event.averageMissionDistanceMeters - distance) < 1e-8);
    assert.ok(Math.abs(event.averageMissionTimeMilliseconds - time) < 1e-6);
    assert.ok(detail.missions.every((mission) => Number.isFinite(mission.rating) && mission.rating >= 0 && mission.rating <= 100));
    assert.ok(detail.missions.every((mission) => Number.isInteger(mission.completions) && mission.completions >= 0 && mission.timeMilliseconds > 0));
    assert.equal(detail.missions[0].rating, 100);
    assert.equal(detail.missions[0].completions, firstCount);
    assert.equal(detail.missions[0].distanceMeters, firstDistance);
    assert.equal(detail.missions[0].timeMilliseconds, firstTime);
    const statistics = expandAnalytics(analyticsPayload).events.find((entry) => entry.id === id);
    for (const key of ["id", "rating", "completions", "distanceMeters", "timeMilliseconds"]) {
      assert.deepEqual(statistics.missions.map((mission) => mission[key]), detail.missions.map((mission) => mission[key]));
    }
  }
});

test("the 2026 Putrajaya Banner replaces only its scheduled placeholder with 18 published missions", async () => {
  const id = "md-2026-putrajaya-9457";
  const matches = archive.events.filter((event) => event.id === id);
  assert.equal(matches.length, 1);
  assert.equal(archive.events.some((event) => event.id === "scheduled-md-2026-putrajaya"), false);
  const [event] = matches;
  assert.equal(event.title, "MD 2026: Putrajaya");
  assert.equal(event.city, "Putrajaya");
  assert.equal(event.countryCode, "MY");
  assert.equal(event.date, "2026-11-21");
  assert.equal(event.year, 2026);
  assert.equal(event.status, "online");
  assert.equal(event.missionDayType, "md-standard");
  assert.equal(event.missionCount, 18);
  assert.equal(event.picture, "https://api.bannergress.com/bnrs/pictures/906c0b1f73a39cbfc84b57c0af471036");
  assert.equal(event.lat, 2.912906);
  assert.equal(event.lng, 101.678201);
  assert.equal(event.averageRating, 90.3433);
  assert.equal(event.completions, 936);
  assert.equal(event.missionDistanceSampleCount, 18);
  assert.ok(Math.abs(event.averageMissionDistanceMeters - 282.60555555555555) < 1e-8);
  assert.ok(Math.abs(event.averageMissionTimeMilliseconds - 475015.27777777775) < 1e-6);
  assert.equal(event.missionTimeSampleCount, 18);
  assert.equal(event.tags, undefined, "do not infer a mosaic label from a shared artwork template");
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.equal(detail.timezone, "Asia/Kuala_Lumpur");
  assert.equal(detail.date, detail.endDate);
  assert.equal(detail.picture, event.picture);
  assert.equal(detail.onlineMissionCount, 18);
  assert.equal(detail.offlineMissionCount, 0);
  assert.equal(detail.missions.length, 18);
  assert.deepEqual(detail.missions.map((mission) => mission.index), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.equal(new Set(detail.missions.map((mission) => mission.id)).size, 18);
  assert.ok(detail.missions.every((mission) => mission.status === "published" && !mission.offline));
  assert.ok(detail.missions.every((mission) => mission.author === "NIAMission01" && mission.authorFaction === "RESISTANCE"));
  assert.ok(detail.missions.every((mission) => Number.isFinite(mission.rating) && mission.completions >= 0 && mission.timeMilliseconds > 0));
  assert.equal(detail.missions[0].id, "de53ea4ce0424d798956592a5f76549d.1c");
  assert.equal(detail.missions[0].title, "MD 2026: Putrajaya, China-M'sia Friendship Garden");
  assert.equal(detail.missions[17].id, "2c34f35ad3f3485e8f5b7250b609f8e0.1c");
  assert.equal(detail.missions[17].title, "MD 2026: Putrajaya, Taman Seri Empangan");
  assert.ok(searchIndex[id].includes("China-M'sia Friendship Garden") && searchIndex[id].includes("Taman Seri Empangan"));
  const statistics = expandAnalytics(analyticsPayload).events.find((entry) => entry.id === id);
  assert.deepEqual(statistics.missions.map((mission) => mission.id), detail.missions.map((mission) => mission.id));
  assert.equal(archive.events.find((entry) => entry.id === "md-2026-shanghai-eac8").missionCount, 18);
});

test("Putrajaya's November 22 Intel snapshot keeps source statistics and the original mission order", async () => {
  const event = archive.events.find((entry) => entry.id === "md-2026-putrajaya-9457");
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.deepEqual(detail.missions.map((mission) => mission.rating), [88.57, 100, 88.24, 88, 89.13, 88.46, 82.5, 96.3, 86.67, 96.15, 87.23, 87.5, 94.44, 87.18, 96.15, 87.8, 85.71, 96.15]);
  assert.deepEqual(detail.missions.map((mission) => mission.completions), [55, 31, 52, 40, 72, 35, 63, 46, 71, 43, 83, 40, 34, 77, 46, 73, 30, 45]);
  assert.equal(detail.missions[0].timeMilliseconds, 370834);
  assert.equal(detail.missions[0].distanceMeters, 146.2);
  assert.equal(detail.missions[9].title, "MD 2026: Putrajaya, National Heroes Square");
  assert.equal(detail.missions[9].timeMilliseconds, 443383, "export capture order must not move mission 10 after mission 17");
  const statistics = expandAnalytics(analyticsPayload).events.find((entry) => entry.id === event.id);
  for (const key of ["id", "author", "authorFaction", "rating", "completions", "distanceMeters", "timeMilliseconds"]) {
    assert.deepEqual(statistics.missions.map((mission) => mission[key]), detail.missions.map((mission) => mission[key]));
  }
});

test("the 2026 Shanghai Banner replaces its own placeholder with 18 published missions", async () => {
  const id = "md-2026-shanghai-eac8";
  const matches = archive.events.filter((event) => event.id === id);
  assert.equal(matches.length, 1);
  assert.equal(archive.events.some((event) => event.id === "scheduled-md-2026-shanghai"), false);
  const [event] = matches;
  assert.equal(event.title, "MD 2026: Shanghai");
  assert.equal(event.city, "Shanghai");
  assert.equal(event.countryCode, "CN");
  assert.equal(event.date, "2026-11-29");
  assert.equal(event.year, 2026);
  assert.equal(event.status, "online", "mission publication does not imply the event has already taken place");
  assert.equal(event.missionDayType, "md-standard");
  assert.equal(event.missionCount, 18);
  assert.equal(event.picture, "https://api.bannergress.com/bnrs/pictures/01d5a1e04f146d1d71f53333d3efa0ac");
  assert.equal(event.lat, 31.11705);
  assert.equal(event.lng, 121.2675);
  assert.equal(event.averageRating, 90.7805);
  assert.equal(event.completions, 3649);
  assert.equal(event.missionDistanceSampleCount, 18);
  assert.ok(Math.abs(event.averageMissionDistanceMeters - 481.6666666666667) < 1e-9);
  assert.equal(event.missionTimeSampleCount, 18);
  assert.ok(Math.abs(event.averageMissionTimeMilliseconds - 912472.6111111111) < 1e-6);
  assert.deepEqual(event.tags, ["historical-figures"], "portrait artwork does not establish a mosaic label");
  const detail = JSON.parse(await readFile(new URL(event.detailPath, publicRoot), "utf8"));
  assert.equal(detail.timezone, "Asia/Shanghai");
  assert.equal(detail.date, detail.endDate);
  assert.equal(detail.picture, event.picture);
  assert.equal(detail.onlineMissionCount, 18);
  assert.equal(detail.offlineMissionCount, 0);
  assert.equal(detail.missions.length, 18);
  assert.deepEqual(detail.missions.map((mission) => mission.index), Array.from({ length: 18 }, (_, i) => i + 1));
  assert.equal(new Set(detail.missions.map((mission) => mission.id)).size, 18);
  assert.ok(detail.missions.every((mission) => mission.status === "published" && !mission.offline));
  assert.ok(detail.missions.every((mission) => mission.author === "NIAMission01" && mission.authorFaction === "RESISTANCE"));
  assert.deepEqual(detail.missions.map((mission) => mission.rating), [92.9825, 89.8305, 92.3077, 95.5556, 92.1951, 85.2814, 91.3242, 88.8889, 86.0465, 89.2523, 89.3939, 94.2529, 92.0455, 88.3721, 84.7458, 94.9153, 95.5882, 91.0714]);
  assert.deepEqual(detail.missions.map((mission) => mission.completions), [91, 92, 91, 151, 379, 390, 387, 109, 377, 374, 352, 161, 145, 142, 99, 95, 112, 102]);
  assert.equal(detail.missions.reduce((sum, mission) => sum + mission.completions, 0), 3649, "mission totals are not unique attendance");
  assert.ok(detail.missions.every((mission) => mission.timeMilliseconds > 0));
  assert.equal(detail.missions[0].id, "bbdd727d613f4236b36d7617fae88e8b.1c");
  assert.equal(detail.missions[0].title, "MD 2026: Shanghai, 马相伯故居");
  assert.equal(detail.missions[17].id, "62a14ab9ff7a4361b0416a9c99696bc6.1c");
  assert.equal(detail.missions[17].title, "MD 2026: Shanghai, 李白烈士故居");
  assert.ok(searchIndex[id].includes("马相伯故居") && searchIndex[id].includes("李白烈士故居"));
  const statistics = expandAnalytics(analyticsPayload).events.find((entry) => entry.id === id);
  for (const key of ["id", "title", "author", "authorFaction", "rating", "completions", "distanceMeters", "timeMilliseconds"]) {
    assert.deepEqual(statistics.missions.map((mission) => mission[key]), detail.missions.map((mission) => mission[key]));
  }
  assert.equal(archive.events.find((entry) => entry.id === "md-2026-bellevue-9c3a").status, "online");
  assert.equal(archive.events.find((entry) => entry.id === "md-2026-guangzhou-5ebf").status, "online");
});

test("mission search text is deferred to a complete standalone index", () => {
  assert.deepEqual(Object.keys(searchIndex).sort(), archive.events.map(({ id }) => id).sort());
  for (const event of archive.events) {
    assert.equal("searchText" in event, false);
    assert.equal(typeof searchIndex[event.id], "string");
  }
});

test("event summaries are unique, valid, and do not embed mission details", () => {
  const ids = new Set();
  for (const event of archive.events) {
    assert.ok(event.id);
    assert.equal(ids.has(event.id), false, `duplicate event ${event.id}`);
    ids.add(event.id);
    assert.equal(Array.isArray(event.missions), false);
    assert.match(event.detailPath, /^data\/events\/.+\.json$/);
    assert.ok(Number.isFinite(event.lat) && Math.abs(event.lat) <= 90);
    assert.ok(Number.isFinite(event.lng) && Math.abs(event.lng) <= 180);
  }
});
