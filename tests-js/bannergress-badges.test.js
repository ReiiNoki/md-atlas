import test from "node:test";
import assert from "node:assert/strict";
import { bannergressBadges } from "../src/features/map/bannergressBadges.js";

const icon = "https://lh3.googleusercontent.com/original-badge";
test("remote badges read only picture URLs for the requested banner and matching missing GUIDs", () => {
  const known = new Set(["a", "b"]);
  const data = { id: "banner", missions: { 0: { id: "a", picture: icon, rating: 99 },
    1: { id: "other", picture: icon }, 2: { id: "b", picture: "https://example.com/unknown" } } };
  assert.deepEqual([...bannergressBadges("banner", known, data)], [["a", icon]]);
  assert.equal(bannergressBadges("other-banner", known, data).size, 0);
  assert.equal(bannergressBadges("banner", known, { id: "banner" }).size, 0);
});
