import test from "node:test";
import assert from "node:assert/strict";
import { INITIAL_FILTERS, filterEvents, matchesQuery } from "../src/domain/archive.js";
import { eventActivityType } from "../src/domain/activityTypes.js";
import { parseUrlState } from "../src/utils/urlState.js";
import { translate } from "../src/i18n/messages.js";
import { loadJsxModules } from "./helpers/load-jsx.mjs";
const [renderer, badges] = await loadJsxModules("/tests-js/helpers/render-jsx.jsx", "/src/components/EventTagBadges.jsx");
const event = { id: "ultraman-md-2026-8aa2", title: "Ultraman MD 2026", missionDayType: "md-standard", tags: ["acg"] };

test("ACG is searchable and filterable without changing the official MD type", () => {
  assert.equal(eventActivityType(event), "md-standard");
  for (const query of ["ACG", "动漫", "comics", "games"]) assert.equal(matchesQuery(event, query), true);
  assert.deepEqual(filterEvents([event], { ...INITIAL_FILTERS, eventTag: "acg", missionDayType: "md-standard" }), [event]);
  assert.deepEqual(filterEvents([event], { ...INITIAL_FILTERS, eventTag: "mosaic-md" }), []);
});

test("ACG badge uses its own localized description, never the mosaic explanation", () => {
  for (const lang of ["zh", "en", "ja"]) {
    for (const key of ["eventTagAcg", "eventTagAcgDescription"]) assert.notEqual(translate(lang, key), key);
  }
  const html = renderer.renderLocalized(badges.EventTagBadges, { event });
  assert.match(html, /event-tag--acg/);
  assert.ok(html.includes(translate("zh", "eventTagAcgDescription")));
  assert.ok(!html.includes(translate("zh", "eventTagMosaicMdDescription")));
});

test("ACG deep links retain their independent tag filter", () => {
  assert.equal(parseUrlState(new URL("https://example.com/archive?tag=acg")).filters.eventTag, "acg");
});
