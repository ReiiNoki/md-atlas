import { messages } from "../i18n/messages.js";

// Labels supplement (never replace) md-standard / md-xma / md-lite.
export const EVENT_TAG_MESSAGES = Object.freeze({
  "mosaic-md": "eventTagMosaicMd",
  food: "eventTagFood",
  festival: "eventTagFestival",
  art: "eventTagArt",
  acg: "eventTagAcg",
  "historical-figures": "eventTagHistoricalFigures",
  "war-remembrance": "eventTagWarRemembrance",
  religion: "eventTagReligion",
  "city-history": "eventTagCityHistory",
  nature: "eventTagNature",
  "special-activity": "eventTagSpecialActivity",
  "nl-1331": "eventTagNl1331",
});
export const EVENT_TAG_IDS = Object.freeze(Object.keys(EVENT_TAG_MESSAGES));
const aliases = {
  "mosaic-md": ["拼图MD", "拼圖 MD", "拼圖MD"],
  festival: ["節慶民俗"],
  art: ["藝術主題"],
  acg: ["动漫", "動漫", "anime", "comics", "games"],
  "historical-figures": ["歷史名人"],
  "war-remembrance": ["戰爭與歷史紀念"],
  religion: ["宗教主題"],
  "city-history": ["城市歷史"],
  "special-activity": ["特別活動", "special event"],
  "nl-1331": ["NL1331", "NL-1331 聯動", "NL‑1331"],
};
const searchTerms = Object.fromEntries(Object.entries(EVENT_TAG_MESSAGES).map(([tag, key]) => [
  tag, [tag, ...Object.values(messages).map((language) => language[key]), ...(aliases[tag] ?? [])],
]));

export function knownEventTags(event) {
  return Array.isArray(event?.tags)
    ? [...new Set(event.tags.filter((tag) => Object.hasOwn(EVENT_TAG_MESSAGES, tag)))]
    : [];
}

export function eventTagLabel(tag, t) {
  return Object.hasOwn(EVENT_TAG_MESSAGES, tag) ? t(EVENT_TAG_MESSAGES[tag]) : t("unknown");
}

export function eventTagSearchTerms(event) {
  return knownEventTags(event).flatMap((tag) => searchTerms[tag]);
}
