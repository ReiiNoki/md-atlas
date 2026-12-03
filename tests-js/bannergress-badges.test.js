import test from "node:test";
import assert from "node:assert/strict";
import { bannergressBadges, createBannergressBadgeLoader } from "../src/features/map/bannergressBadges.js";

const icon = "https://lh3.googleusercontent.com/original-badge";
test("remote badges read only picture URLs for the requested banner and matching missing GUIDs", () => {
  const known = new Set(["a", "b"]);
  const data = { id: "banner", missions: { 0: { id: "a", picture: icon, rating: 99 },
    1: { id: "other", picture: icon }, 2: { id: "b", picture: "https://example.com/unknown" } } };
  assert.deepEqual([...bannergressBadges("banner", known, data)], [["a", icon]]);
  assert.equal(bannergressBadges("other-banner", known, data).size, 0);
  assert.equal(bannergressBadges("banner", known, { id: "banner" }).size, 0);
});

const payload = (id) => ({ id, missions: { 0: { id: "a", picture: icon } } });
const success = (id) => ({ ok: true, json: async () => payload(id) });

test("reopening a map reuses a validated result until expiry, without sharing mutable maps", async () => {
  let requests = 0, time = 0;
  const load = createBannergressBadgeLoader({
    request: async () => { requests += 1; return success("banner"); }, now: () => time,
  });
  const known = new Set(["a", "b"]);
  const badges = await load("banner", known);
  assert.deepEqual([...badges], [["a", icon]]);
  badges.clear();
  time = 299_999;
  assert.deepEqual([...(await load("banner", new Set(["b", "a"])))], [["a", icon]]);
  assert.equal(requests, 1);
  await load("banner", new Set(["a"]));
  assert.equal(requests, 2, "a different mission list is a different lookup");
  time = 300_000;
  await load("banner", known);
  assert.equal(requests, 3, "a hit does not extend the expiry");
});

test("HTTP errors, invalid or empty responses, and aborted lookups do not poison the cache", async () => {
  const controller = new AbortController();
  const outcomes = [
    () => ({ ok: false }), () => success("wrong-banner"),
    () => ({ ok: true, json: async () => { throw new SyntaxError("invalid JSON"); } }),
    () => ({ ok: true, json: async () => { controller.abort(); return payload("banner"); } }),
    () => success("banner"),
  ];
  const load = createBannergressBadgeLoader({ request: async () => outcomes.shift()() });
  const known = new Set(["a"]);
  assert.equal((await load("banner", known)).size, 0);
  assert.equal((await load("banner", known)).size, 0);
  await assert.rejects(load("banner", known), SyntaxError);
  await assert.rejects(load("banner", known, controller.signal), { name: "AbortError" });
  assert.deepEqual([...(await load("banner", known))], [["a", icon]]);
  await assert.rejects(load("banner", known, controller.signal), { name: "AbortError" });
  assert.equal(outcomes.length, 0);
});

test("bounded cache evicts the least recently used lookup", async () => {
  const requests = [];
  const load = createBannergressBadgeLoader({ request: async (url) => {
    const id = new URL(url).pathname.split("/").at(-1);
    requests.push(id);
    return success(id);
  } });
  const known = new Set(["a"]);
  for (let index = 0; index < 32; index += 1) await load(`banner-${index}`, known);
  await load("banner-0", known);
  await load("banner-32", known);
  await load("banner-0", known);
  await load("banner-1", known);
  assert.equal(requests.filter((id) => id === "banner-0").length, 1);
  assert.equal(requests.filter((id) => id === "banner-1").length, 2);
});
