// Optional Chromium smoke test against Vite preview, --dev or --workers,
// without a framework dependency. Requires Node 22+ and Chrome (CHROME_PATH).
// Multilingual vector fixtures and local fonts exercise actual label rendering offline;
// banner images are blocked deliberately.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { displayCityName } from "../src/domain/geography/locations.js";
import { eventMapLocation } from "../src/utils/eventMapLabel.js";
import { formatAverageMissionDistance, formatAverageMissionTime } from "../src/utils/missionAverages.js";
import { MAP_LABEL_SOURCE } from "../src/features/map/intelMapStyle.js";
import { BASEMAPS } from "../src/features/map/basemaps.js";
import { createBrowserSession, sleep } from "./browser-session.mjs";
import { labelTile } from "./map-browser-fixtures.mjs";
import { BASE_PATH } from "../site.config.js";
import { hasMissionMap } from "../src/domain/missionMaps.js";
import { startWorkersPreview } from "./workers-preview.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dev = process.argv.includes("--dev");
const workers = process.argv.includes("--workers");
assert.ok(!(dev && workers), "Choose only one preview mode.");

if (!dev) assert.ok(existsSync(resolve(root, "dist/index.html")), "Run npm run build first.");

const artifacts = await mkdtemp(join(tmpdir(), "md-atlas-browser-"));
const port = await new Promise((resolve, reject) => {
  const socket = createServer();
  socket.on("error", reject);
  socket.listen(0, "127.0.0.1", () => {
    const port = socket.address().port;
    socket.close(() => resolve(port));
  });
});
const { events } = JSON.parse(await readFile(resolve(root, "public/data/archive.json"), "utf8"));
const firstEvent = events[0];
const missionPanelEvent = events.find(({ id }) => id === "md-shanghai-09d6");
const panelDetailPath = `${BASE_PATH}${missionPanelEvent.detailPath}`;
const panelGeometryPath = `${BASE_PATH}prototypes/shanghai-2016-missions.json`;
const localeEvent = events.find(({ id }) => id === "md-2026-paris-79e4");
const localeDetailPath = `${BASE_PATH}${localeEvent.detailPath}`;
const staleLocaleDetail = JSON.parse(await readFile(resolve(root, "public", localeEvent.detailPath), "utf8"));
const localeBadgeMissionId = staleLocaleDetail.missions.at(-1).id;
const localeBadgeUrl = `https://api.bannergress.com/bnrs/${localeEvent.id}`;
const localeBadgeImage = "https://lh3.googleusercontent.com/md-atlas-smoke-badge.gif";
staleLocaleDetail.missions[0].id = "stale-mission-fixture";
const xmAnomalyRecords = JSON.parse(await readFile(resolve(root, "public/data/xm-anomalies.json"), "utf8"));
const latestXmAnomalyDate = xmAnomalyRecords.map(({ date }) => date).sort().at(-1);
const today = new Date().toISOString().slice(0, 10);
const upcomingMapEvent = events
  .filter(({ date, lat, lng }) => typeof date === "string" && date >= today &&
    Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180)
  .sort((a, b) => a.date.localeCompare(b.date))[0];
const defaultMapEvent = upcomingMapEvent ?? firstEvent;
const recentMapEvents = events
  .filter(({ date, endDate }) => typeof date === "string" && date < today && (endDate ?? date) < today)
  .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2);
assert.equal(recentMapEvents.length, 2, "Expected two past MD fixtures");
// An announced total does not imply that mission records exist yet. Choose
// retry/lifecycle fixtures from their actual published detail payloads.
const missionRows = [];
for (const [index, event] of events.entries()) {
  if (!(event.missionCount > 0)) continue;
  const detail = JSON.parse(await readFile(resolve(root, "public", event.detailPath), "utf8"));
  if (!detail.missions.length) continue;
  missionRows.push(index);
  if (missionRows.length === 2) break;
}
assert.equal(missionRows.length, 2, "Expected two events with real mission details");
const [firstMissionRow, secondMissionRow] = missionRows;
const firstMissionEvent = events[firstMissionRow];
const { events: officialEvents } = JSON.parse(await readFile(resolve(root, "public/data/official-missions.json"), "utf8"));
const officialEvent = officialEvents[0];
assert.ok(officialEvent, "Expected an archive-only deep link fixture");
const firstCityZh = displayCityName(firstEvent.countryCode, firstEvent.city, "zh");
const firstEventMissionCount = firstEvent.missionCount == null
  ? "—"
  : new Intl.NumberFormat("en-US").format(firstEvent.missionCount);
const oldestEvent = events.filter((event) => event.date).sort((a, b) => a.date.localeCompare(b.date))[0];
const longCjkMarkerEvent = events.find((event) => event.date === "2024-08-31" && event.city === "San Vicente de Cañete");
assert.ok(longCjkMarkerEvent, "Expected the long CJK calendar marker fixture");
const longCjkMarkerZh = displayCityName(longCjkMarkerEvent.countryCode, longCjkMarkerEvent.city, "zh");
const defaultMapLocationZh = eventMapLocation(defaultMapEvent, "zh");
const missionLocationZh = eventMapLocation(firstMissionEvent, "zh");
const workerPreview = workers ? await startWorkersPreview(artifacts) : null;
const origin = workerPreview?.origin ?? `http://127.0.0.1:${port}`;
const pageUrl = origin + BASE_PATH;
const server = workers ? null : spawn(process.execPath, [
  resolve(root, "node_modules/vite/bin/vite.js"), ...(dev ? [] : ["preview"]),
  "--host", "127.0.0.1", "--port", String(port), "--strictPort",
], { cwd: root, stdio: "ignore" });
let serverError;
server?.on("error", (error) => { serverError = error; });
server?.on("exit", (code) => { serverError ??= new Error(`Preview exited: ${code}`); });
let cancelledInterceptions = 0;
const browser = createBrowserSession(join(artifacts, "profile"), {
  flags: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  checkServer: () => { if (serverError) throw serverError; },
  onEvent(method, params) {
    if (method !== "Fetch.requestPaused") return;
    void intercept(params).catch((error) => {
      // Views can abort a paused request before the fixture replies.
      if (error.code === -32602 && error.message === "Invalid InterceptionId.") {
        cancelledInterceptions += 1;
      } else errors.push(String(error));
    });
  },
});
const { send, evaluate, waitFor, errors, consoleMessages, browserLogs } = browser;
const failNext = { searchIndex: 0, eventDetail: 0, xmAnomalies: 0 };
const bannerImageAttempts = new Map();
let panelDetailAttempts = 0;
let panelGeometryAttempts = 0;
let failPanelGeometry = false;
let serveStaleLocaleDetail = false;
let localeDetailAttempts = 0;
const rasterHosts = new Map(Object.entries(BASEMAPS).filter(([, provider]) => provider.tiles)
  .map(([id, provider]) => [new URL(provider.tiles[0]).hostname, id]));
const rasterRequests = new Map();
const rasterFixture = "R0lGODlhAQABAIAAAAABAAACAgAh+QQAAAAAACwAAAAAAQABAAACAkQBADs=";
const heldData = new Map();
let corruptDetail = false;
let corruptArchive = null;
function pauseData(path) {
  let release;
  const wait = new Promise((resolve) => { release = resolve; });
  const gate = { wait, release: () => { heldData.delete(path); release(); }, reached: false };
  heldData.set(path, gate);
  return gate;
}
async function intercept({ requestId, request }) {
  const url = new URL(request.url);
  const raster = rasterHosts.get(url.hostname);
  if (raster) {
    rasterRequests.set(raster, url);
    await send("Fetch.fulfillRequest", { requestId, responseCode: 200,
      responseHeaders: [{ name: "Content-Type", value: "image/gif" }, { name: "Access-Control-Allow-Origin", value: "*" }],
      body: rasterFixture });
    return;
  }
  const path = url.pathname;
  if (path === panelDetailPath) panelDetailAttempts += 1;
  if (path === localeDetailPath) {
    localeDetailAttempts += 1;
    if (serveStaleLocaleDetail) {
      await send("Fetch.fulfillRequest", { requestId, responseCode: 200,
        responseHeaders: [{ name: "Content-Type", value: "application/json" }, { name: "Cache-Control", value: "public, max-age=3600" }],
        body: Buffer.from(JSON.stringify(staleLocaleDetail)).toString("base64") });
      return;
    }
  }
  if (path === panelGeometryPath) {
    panelGeometryAttempts += 1;
    if (failPanelGeometry) {
      // Fail both effect runs under development StrictMode until the UI retries.
      await send("Fetch.fulfillRequest", { requestId, responseCode: 503, body: "" });
    } else await send("Fetch.continueRequest", { requestId });
    return;
  }
  const gate = heldData.get(path);
  if (gate) {
    gate.reached = true;
    await gate.wait;
  }
  if (corruptDetail && request.url.endsWith(firstMissionEvent.detailPath)) {
    corruptDetail = false;
    await send('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify({ ...firstMissionEvent, missions: {} })).toString('base64') });
    return;
  }
  if (corruptArchive && request.url.endsWith('/data/archive.json')) {
    const payload = corruptArchive === 'map'
      ? { events: [{ ...firstEvent, title: { invalid: true } }] } : { events: null };
    await send('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify(payload)).toString('base64') });
    return;
  }
  // Keep missing-artwork coverage deterministic even after the last scheduled
  // placeholder is replaced by a real Banner. Do not alter published data or
  // the first two mission fixtures used by detail/retry tests.
  if (request.url.endsWith('/data/archive.json')) {
    const payload = JSON.parse(await readFile(resolve(root, 'public/data/archive.json'), 'utf8'));
    payload.events = payload.events.map((event) => event.id === events[8].id ? { ...event, picture: null } : event);
    await send('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }],
      body: Buffer.from(JSON.stringify(payload)).toString('base64') });
    return;
  }
  if (request.url.endsWith("/data/search-index.json") && failNext.searchIndex > 0) {
    failNext.searchIndex -= 1;
    await send("Fetch.failRequest", { requestId, errorReason: "Failed" });
    return;
  }
  if (request.url.includes("/data/events/") && failNext.eventDetail > 0) {
    failNext.eventDetail -= 1;
    await send("Fetch.failRequest", { requestId, errorReason: "Failed" });
    return;
  }
  if (request.url.endsWith("/data/xm-anomalies.json") && failNext.xmAnomalies > 0) {
    failNext.xmAnomalies -= 1;
    await send("Fetch.failRequest", { requestId, errorReason: "Failed" });
    return;
  }
  if (request.url.includes("/data/")) {
    await send("Fetch.continueRequest", { requestId });
    return;
  }
  let body = labelTile, type = "application/x-protobuf";
  if (request.url.endsWith("/planet")) {
    type = "application/json";
    body = JSON.stringify({
      tilejson: "3.0.0", minzoom: 0, maxzoom: 14,
      tiles: ["https://tiles.openfreemap.org/test/{z}/{x}/{y}.pbf"],
    });
  } else if (request.url.includes("/fonts/")) {
    await send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
    throw new Error("Map labels must not depend on remote font ranges");
  } else if (request.url === localeBadgeImage) {
    type = "image/gif";
    body = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  } else if (request.url.includes("api.bannergress.com")) {
    bannerImageAttempts.set(request.url, (bannerImageAttempts.get(request.url) ?? 0) + 1);
    if (request.url !== localeBadgeUrl) {
      await send("Fetch.failRequest", { requestId, errorReason: "Aborted" });
      return;
    }
    type = "application/json";
    body = JSON.stringify({ id: localeEvent.id, missions: [{ id: localeBadgeMissionId, picture: localeBadgeImage }] });
  }
  await send("Fetch.fulfillRequest", {
    requestId, responseCode: 200,
    responseHeaders: [
      { name: "Content-Type", value: type },
      { name: "Access-Control-Allow-Origin", value: "*" },
    ],
    body: Buffer.from(body).toString("base64"),
  });
}
async function click(selector) {
  assert.ok(await evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`), selector);
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
}
const view = (index) => click(`.intel-tabs button:nth-child(${index})`);
const visible = (selector) => evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
const chooseBasemap = (id) => evaluate(`(() => {
  const select = document.querySelector('.map-basemap-switch select');
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(id)});
  select.dispatchEvent(new Event('change', { bubbles: true }));
})()`);
// Drive the calendar period through its native selects, one control at a time,
// because the month control resolves against the currently active year.
async function setCalendarPeriod(year, month) {
  for (const [index, value] of [[0, String(year)], [1, String(month)]]) {
    await evaluate(`(() => {
      const select = document.querySelectorAll('.calendar-period-control select')[${index}];
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, ${JSON.stringify(value)});
      select.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await waitFor(() => evaluate(`document.querySelectorAll('.calendar-period-control select')[${index}].value === ${JSON.stringify(value)}`), 'calendar period select');
  }
}
try {
  await waitFor(() => fetch(pageUrl).then((r) => r.ok).catch(() => false), "preview startup");
  await browser.open();
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Fetch.enable", { patterns: [{ urlPattern: "*tiles.openfreemap.org/*" }, { urlPattern: "*api.bannergress.com/*" }, { urlPattern: localeBadgeImage }, { urlPattern: "*/data/*" }, { urlPattern: `*${panelGeometryPath}` },
    ...[...rasterHosts.keys()].map((host) => ({ urlPattern: `https://${host}/*` }))] });
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    // MapLibre 6 Worker protocol, observed only in this isolated test browser.
    // Wait for real tile re-layout replies instead of trusting text-field/DOM.
    window.__mapReloads = { sources: [], pending: new Set(), errors: [], aborted: 0 };
    const watched = new WeakSet();
    const originalPost = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message, ...args) {
      const state = window.__mapReloads;
      if (!watched.has(this)) {
        watched.add(this);
        this.addEventListener('message', ({data}) => {
          if (data.type === '<response>' && state.pending.delete(data.id) && data.error) {
            // A newer language can supersede an in-flight glyph/layout request.
            // MapLibre handles AbortError normally; all other errors are fatal.
            if (data.error.name === 'AbortError') state.aborted += 1;
            else state.errors.push(data.error);
          }
        });
      }
      if (message.type === 'RT') {
        state.sources.push(message.data.source);
        state.pending.add(message.id);
      } else if (message.type === '<cancel>') state.pending.delete(message.id);
      return originalPost.call(this, message, ...args);
    };
  ` });
  const mapCssLoaded = () => visible('link[rel="stylesheet"][href*="/MissionMap-"], style[data-vite-dev-id$="/maplibre-gl.css"]');
  for (const [route, selector] of [["calendar", ".calendar-days"], ["data", ".data-view"]]) {
    await send("Page.navigate", { url: pageUrl + route });
    await waitFor(() => visible(selector), `${route} ready without MapLibre CSS`);
    assert.equal(await mapCssLoaded(), false, `${route} cold load does not load MapLibre CSS`);
    if (route === "data") {
      const chartGeometry = () => evaluate(`Array.from(document.querySelectorAll('.data-breakdown-slice, .data-publisher-share-slice'),
        el => ['stroke', 'stroke-dasharray', 'stroke-dashoffset'].map(attr => el.getAttribute(attr)))`);
      const shapes = await chartGeometry();
      assert.ok(shapes.length > 0);
      for (const [language, label] of [["en", "N/A"], ["ja", "不明"], ["zh", "未知"]]) {
        await selectLanguage(language);
        await waitFor(() => evaluate(`document.querySelector('.data-year-row:last-child time')?.textContent === ${JSON.stringify(label)}`), "unknown year label follows language");
        assert.deepEqual(await chartGeometry(), shapes, "Locale changes do not change chart totals, color or geometry");
      }
    }
  }
  await send("Page.navigate", { url: pageUrl });
  const mapReady = () => evaluate("Boolean(document.querySelector('.mission-map canvas')) && !document.querySelector('.map-state')");
  await waitFor(mapReady, "map ready (including bundled Worker)");
  const initialDataRequests = await evaluate(`performance.getEntriesByType('resource').map(({name}) => new URL(name).pathname).filter(path => path.startsWith(${JSON.stringify(`${BASE_PATH}data/`)}))`);
  if (dev) {
    // StrictMode replays the boot request; aborted entries may or may not appear
    // in Resource Timing. Source modules under src/data are not JSON requests.
    assert.ok(initialDataRequests.length >= 1 && initialDataRequests.length <= 2);
    assert.ok(initialDataRequests.every((path) => path === `${BASE_PATH}data/archive.json`));
  } else assert.deepEqual(initialDataRequests, [`${BASE_PATH}data/archive.json`], "Initial map loads only the archive JSON");
  assert.equal(await evaluate(`performance.getEntriesByType('resource').some(({name}) => /MissionRoutePreview(?:[.-]|$)/.test(new URL(name).pathname))`), false, "Ordinary map does not request the mission panel module");
  assert.equal(panelGeometryAttempts, 0);

  await send("Page.navigate", { url: `${pageUrl}md/${missionPanelEvent.id}` });
  await waitFor(() => visible(".detail-panel.is-open .mission-row"), "Shanghai archive detail loaded");
  assert.equal(await mapCssLoaded(), false, "Archive cold load does not load MapLibre CSS");
  const attemptsBeforeMap = panelDetailAttempts;
  assert.ok(attemptsBeforeMap >= 1);
  assert.ok(await evaluate(`(() => {
    const link = document.querySelector('.detail-panel.is-open [data-mission-map-entry]');
    return ['ctrlKey', 'metaKey', 'shiftKey', 'altKey'].every(key => {
      let intercepted;
      document.addEventListener('click', event => {
        intercepted = event.defaultPrevented;
        event.preventDefault(); // Observe native navigation intent without opening extra tabs.
      }, { once: true });
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true }));
      return intercepted === false;
    });
  })()`), "Modified clicks keep native link behavior");
  await evaluate("window.__missionPanelDocument = true");
  const historyBeforeMap = await evaluate("history.length");
  failPanelGeometry = true;
  await click(".detail-panel.is-open [data-mission-map-entry]");
  await waitFor(() => visible(".mission-route-preview [role='alert'] button"), "mission geometry failure can be retried");
  assert.equal(await evaluate("location.pathname"), `${BASE_PATH}map/${missionPanelEvent.id}`);
  assert.equal(await evaluate("history.length"), historyBeforeMap + 1, "One history entry per click");
  assert.equal(await evaluate("window.__missionPanelDocument"), true, "Archive link enters map without reloading the document");
  assert.equal(await mapCssLoaded(), true, "Entering Map loads the vendor stylesheet");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.maplibregl-canvas')).position"), "absolute");
  failPanelGeometry = false;
  await click(".mission-route-preview [role='alert'] button");
  await waitFor(() => visible(".mission-route-preview select"), "mission panel recovered after a geometry failure");
  assert.equal(await evaluate("document.querySelector('.mission-route-preview select').options.length"), 37);
  assert.equal(panelDetailAttempts, attemptsBeforeMap, "Mission panel uses cached archive detail, including after retry");
  assert.ok(await evaluate(`performance.getEntriesByType('resource').some(({name}) => /MissionRoutePreview(?:[.-]|$)/.test(new URL(name).pathname))`));
  await waitFor(() => visible(".mission-route-icon:not([hidden])"), "mission map zoomed to city");
  await evaluate("window.__missionPanelCanvas = document.querySelector('.mission-map canvas')");
  assert.equal(rasterRequests.size, 0, "OpenFreeMap does not request third-party street tiles");
  await click(".mission-route-icon:not([hidden])");
  await waitFor(() => visible(".mission-route-icon.is-selected"), "mission selected before switching basemaps");
  await sleep(600);
  await click(".mission-route-preview__actions button:nth-child(2)");
  await evaluate(`window.__basemapIcon = document.querySelector('.mission-route-icon.is-selected');
    window.__basemapIconRect = window.__basemapIcon.getBoundingClientRect().toJSON();`);
  for (const [id, credit] of [["google", "Google Maps"], ["tencent", "腾讯地图"], ["amap", "高德地图"]]) {
    await chooseBasemap(id);
    await waitFor(async () => rasterRequests.has(id) && await visible(`.mission-map[data-basemap="${id}"]`), `${id} street raster tile requested`);
    await waitFor(() => evaluate(`document.querySelector('.maplibregl-ctrl-attrib')?.textContent.includes(${JSON.stringify(credit)})`), `${id} attribution visible`);
    assert.ok(await evaluate(`(() => {
      const icon = document.querySelector('.mission-route-icon.is-selected');
      const bounds = icon?.getBoundingClientRect();
      return icon === window.__basemapIcon && Math.abs(bounds.x - window.__basemapIconRect.x) < 4 &&
        Math.abs(bounds.y - window.__basemapIconRect.y) < 4 &&
        window.__missionPanelCanvas === document.querySelector('.mission-map canvas') &&
        document.querySelector('.mission-route-preview').dataset.pathsShown === 'false';
    })()`), `${id} preserves the canvas, selected badge, its position and route visibility`);
  }
  for (let step = 0; step < 8 && await visible(".mission-route-preview"); step += 1) {
    await click(".map-control-dock button:nth-child(2)");
    await sleep(450);
  }
  await waitFor(() => evaluate(`location.pathname === ${JSON.stringify(BASE_PATH)} && !document.querySelector('.mission-route-preview, .mission-route-icon')`), "zooming out exits and cleans up the mission map");
  assert.equal(await evaluate("window.__missionPanelCanvas === document.querySelector('.mission-map canvas')"), true);
  assert.equal(await visible(".detail-panel.is-open"), false);
  await evaluate("history.back()");
  await waitFor(() => visible(".detail-panel.is-open .mission-row"), "Back restores the archive dossier");
  assert.equal(await evaluate("location.pathname"), `${BASE_PATH}md/${missionPanelEvent.id}`);
  assert.equal(await evaluate("window.__missionPanelDocument"), true);

  // An ordinary generated mission map fetches missing badge URLs. Changing
  // language must not rebuild its layers, restart the lookup or change camera.
  serveStaleLocaleDetail = true;
  await send("Page.navigate", { url: `${pageUrl}map/${localeEvent.id}` });
  await waitFor(() => visible(".mission-route-preview [role='alert'] button"), "stale mission detail produces a mismatch");
  const staleAttempts = localeDetailAttempts;
  assert.ok(staleAttempts > 0);
  serveStaleLocaleDetail = false;
  await click(".mission-route-preview [role='alert'] button");
  await waitFor(() => visible(".mission-route-icon:not([hidden])"), "retry with fresh detail renders mission icons");
  await waitFor(() => evaluate(`document.querySelector('.mission-map').dataset.basemap === 'intel' &&
    document.querySelector('.map-basemap-switch select')?.value === 'amap' && Boolean(document.querySelector('.map-basemap-note'))`),
    'AMap preference persists and falls back outside mainland coverage');
  await chooseBasemap('intel');
  assert.equal(localeDetailAttempts, staleAttempts + 1, "Mismatch retry replaces the cached detail");
  const cachedBadgeVisible = () => evaluate(`Array.from(document.querySelectorAll('.mission-route-icon img'))
    .some(img => img.src === ${JSON.stringify(localeBadgeImage)} && img.naturalWidth > 0)`);
  await waitFor(cachedBadgeVisible, "validated badge fixture renders");
  const badgeAttempts = bannerImageAttempts.get(localeBadgeUrl);
  assert.ok(badgeAttempts > 0);
  await click(".mission-route-icon:not([hidden])");
  await waitFor(() => visible(".mission-route-icon.is-selected"), "mission selected before language switch");
  await sleep(650); // Wait for the mission-selection camera animation to finish.
  await click(".mission-route-preview__actions button:nth-child(2)");
  await click(".mission-route-preview__toggle");
  await evaluate(`(() => {
    const icon = document.querySelector('.mission-route-icon.is-selected');
    const { x, y } = icon.getBoundingClientRect();
    window.__missionLocale = { icon, x, y, id: icon.dataset.missionId };
  })()`);
  for (const [language, label, fallback] of [
    ["en", "Mission map", "Original icon unavailable"],
    ["ja", "ミッション地図", "元の画像なし"],
    ["zh", "任务地图", "原始图标暂不可用"],
  ]) {
    await selectLanguage(language);
    await waitFor(() => evaluate(`document.querySelector('.mission-route-preview__subtitle')?.textContent === ${JSON.stringify(label)} &&
      document.querySelector('.mission-route-icon.is-selected')?.title.endsWith(${JSON.stringify(fallback)})`), "mission panel and fallback badge translated");
    assert.ok(await evaluate(`(() => {
      const { icon, x, y, id } = window.__missionLocale;
      const panel = document.querySelector('.mission-route-preview');
      const bounds = icon.getBoundingClientRect();
      return icon === document.querySelector('.mission-route-icon.is-selected') &&
        Math.abs(bounds.x - x) <= 1 && Math.abs(bounds.y - y) <= 1 &&
        panel.dataset.selectedMission === id && panel.dataset.pathsShown === 'false' &&
        panel.querySelector('.mission-route-preview__toggle').getAttribute('aria-expanded') === 'false';
    })()`), "Switching language preserves marker identity, camera, selection, visibility and collapse state");
    assert.equal(bannerImageAttempts.get(localeBadgeUrl), badgeAttempts, "No duplicate badge lookup after changing language");
  }
  await click(".mission-route-preview__close");
  await waitFor(() => evaluate("!document.querySelector('.mission-route-preview') && Boolean(document.querySelector('.detail-panel.is-open [data-mission-map-entry]'))"), "ordinary map after closing mission mode");
  await click(".detail-panel.is-open [data-mission-map-entry]");
  await waitFor(cachedBadgeVisible, "reopening mission mode uses cached badge URLs");
  assert.equal(bannerImageAttempts.get(localeBadgeUrl), badgeAttempts, "Reopening the same map does not repeat a successful badge lookup");

  await send("Page.navigate", { url: pageUrl });
  await waitFor(mapReady, "ordinary map before first search");
  const searchPath = `${BASE_PATH}data/search-index.json`;
  const firstSearch = pauseData(searchPath);
  failNext.searchIndex = 1;
  const searchLabel = await evaluate(`(() => {
    window.__searchCanvas = document.querySelector('.mission-map canvas');
    const label = document.querySelector('.selection-strip strong').textContent;
    const input = document.querySelector('#archive-search-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'no-atlas-results-83145');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return label;
  })()`);
  const unchangedSearchMap = () => evaluate(`(() => {
    const map = document.querySelector('.map-workspace');
    return map?.inert === true && map.querySelector('canvas') === window.__searchCanvas &&
      map.querySelector('.selection-strip strong')?.textContent === ${JSON.stringify(searchLabel)};
  })()`);
  await waitFor(async () => firstSearch.reached && await visible('.intel-workspace--map > .view-loading[role="status"]'), "first map search loading");
  assert.equal(await unchangedSearchMap(), true, "Keep the canvas and last complete results while searching");
  firstSearch.release();
  await waitFor(() => visible('.intel-workspace--map > .view-loading[role="alert"] button'), "first map search failure");
  assert.equal(await unchangedSearchMap(), true, "Failure leaves last results in place, but inert");
  const retryMapSearch = pauseData(searchPath);
  await click('.intel-workspace--map > .view-loading button');
  await waitFor(async () => retryMapSearch.reached && await visible('.intel-workspace--map > .view-loading[role="status"]'), "map search retry pending");
  assert.equal(await unchangedSearchMap(), true, "Retry does not remount the map");
  retryMapSearch.release();
  await waitFor(() => evaluate(`!document.querySelector('.map-workspace[inert], .intel-workspace--map > .view-loading, .selection-strip')`), "complete search replaces the previous results");
  assert.equal(await evaluate("document.querySelector('.mission-map canvas') === window.__searchCanvas"), true, "Results update in the original map");

  await send("Page.navigate", { url: pageUrl });
  await waitFor(mapReady, "fresh ordinary map after mission panel and search checks");
  await sleep(1200); // Wait for the initial flyTo animation before hit testing.
  assert.equal(await evaluate("document.querySelector('.selection-strip strong').textContent"), defaultMapEvent.title,
    "Initial map highlights the nearest upcoming activity rather than the latest one");
  assert.equal(await evaluate("document.querySelector('.selection-strip time').textContent"), defaultMapEvent.date);
  assert.equal(await evaluate("location.pathname"), BASE_PATH, "Default highlight is not a resource selection");
  assert.equal(await visible('.detail-panel.is-open'), false, "Default highlight does not open the drawer");

  // This crop excludes translated DOM overlays, controls and the popup. A
  // changed fingerprint therefore comes from the actual WebGL map, not UI text.
  const labelClip = await evaluate(`(() => {
    const r = document.querySelector('.mission-map canvas').getBoundingClientRect();
    window.__smokeCanvas = document.querySelector('.mission-map canvas');
    return { x: r.x + 160, y: r.y + 120, width: r.width - 320, height: 300, scale: 1 };
  })()`);
  async function labelPixels(name) {
    const image = await send("Page.captureScreenshot", { clip: labelClip });
    const bytes = Buffer.from(image.data, "base64");
    await writeFile(join(artifacts, `labels-${name}.png`), bytes);
    return createHash("sha256").update(bytes).digest("hex");
  }
  async function waitForLabelLayout() {
    await waitFor(() => evaluate("window.__mapReloads.sources.length > 0 && window.__mapReloads.pending.size === 0"), "label tile re-layout");
    assert.deepEqual(await evaluate("window.__mapReloads.errors"), []);
    assert.deepEqual(await evaluate("[...new Set(window.__mapReloads.sources)]"), [MAP_LABEL_SOURCE], "Language changes must not reparse the geometry source");
    assert.ok(await evaluate("window.__smokeCanvas === document.querySelector('.mission-map canvas')"));
    await sleep(500); // Allow the renderer to commit the worker result.
  }
  async function selectLanguage(language) {
    const lang = language === "zh" ? "zh-CN" : language;
    await click(".intel-language-button");
    await click(`.intel-language-menu button[lang="${lang}"]`);
  }
  async function switchMapLanguage(language) {
    await evaluate("window.__mapReloads.sources = []");
    await selectLanguage(language);
    await waitForLabelLayout();
  }
  const chinesePixels = await labelPixels("zh");
  await switchMapLanguage("en");
  const englishPixels = await labelPixels("en");
  assert.notEqual(englishPixels, chinesePixels, "English labels must change actual map pixels");
  await switchMapLanguage("ja");
  const japanesePixels = await labelPixels("ja");
  assert.notEqual(japanesePixels, englishPixels, "Japanese labels must change actual map pixels");
  assert.notEqual(japanesePixels, chinesePixels, "Japanese labels must differ from Chinese labels");
  await switchMapLanguage("zh");
  assert.equal(await labelPixels("zh-return"), chinesePixels, "Returning to Chinese must restore the same map view and labels");
  await evaluate("window.__mapReloads.sources = []");
  for (const language of ["en", "ja", "zh", "en"]) await selectLanguage(language);
  await waitForLabelLayout();
  assert.equal(await labelPixels("en-rapid"), englishPixels, "The latest language must win after rapid selections");
  await switchMapLanguage("ja");
  assert.equal(await labelPixels("ja-final"), japanesePixels);
  await switchMapLanguage("zh");
  assert.equal(await labelPixels("zh-final"), chinesePixels);
  const labelReloadAborts = await evaluate("window.__mapReloads.aborted");

  assert.ok(await visible(".event-feed.is-open"), "Event feed starts open");
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.event-feed__rows > button')].map(button => button.dataset.eventId)"),
    recentMapEvents.map(({ id }) => id), "Feed history lists exactly the latest two past MDs");
  assert.equal(await evaluate("document.querySelector('.event-feed__upcoming-card')?.dataset.eventId"), upcomingMapEvent?.id,
    "Feed pins just the nearest upcoming MD above the history");
  assert.equal(await visible(".map-activity-button"), false, "Activity button stays hidden while feed is open");
  await click(".event-feed__close");
  await waitFor(() => visible(".map-activity-button"), "map activity button");
  assert.equal(await visible(".event-feed.is-open"), false, "Close button hides event feed");
  await click(".map-activity-button");
  await waitFor(() => visible(".event-feed.is-open"), "reopened event feed");
  assert.equal(await visible(".map-activity-button"), false, "Reopening feed hides activity button");
  const feedDesktopScreenshot = await send('Page.captureScreenshot');
  await writeFile(join(artifacts, 'feed-desktop.png'), Buffer.from(feedDesktopScreenshot.data, 'base64'));

  const point = await evaluate(`(() => {
    const r = document.querySelector('.mission-map canvas').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
  await waitFor(() => visible(".mission-map-popup__body"), "marker popup");
  assert.equal(await evaluate("document.querySelector('.mission-map-popup__body').children.length"), 2,
    "Activity popup shows only title and location/date, without center-calculation explanation");
  assert.equal(await evaluate("document.querySelector('.mission-map-popup__body strong').textContent"), defaultMapEvent.title,
    "Map center and highlighted marker must be the nearest upcoming activity");
  assert.ok(await evaluate(`document.querySelector('.mission-map-popup__body span').textContent.includes(${JSON.stringify(defaultMapLocationZh)})`));
  assert.equal(await evaluate("document.querySelector('.selection-strip strong').textContent"), defaultMapEvent.title);
  await evaluate("window.__smokeCanvas = document.querySelector('.mission-map canvas')");
  await selectLanguage("en");
  assert.equal(await evaluate("document.querySelector('.mission-map-popup__body strong').textContent"), defaultMapEvent.title);
  assert.ok(await evaluate("window.__smokeCanvas === document.querySelector('.mission-map canvas')"));
  await send("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...point });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...point });
  if (hasMissionMap(defaultMapEvent.id)) {
    // Real Banners now replace every scheduled placeholder. Clicking their
    // city marker opens the existing task-map view, not the compact overview.
    await waitFor(() => visible('.mission-map-panel'), 'city marker opens task map');
    await send('Page.navigate', { url: pageUrl });
    await waitFor(mapReady, 'ordinary map after task-map check');
    // Once the final announced MD is past, the default is a history row,
    // not an upcoming card. Open the same event without inventing future data.
    await click(`.event-feed [data-event-id=${JSON.stringify(defaultMapEvent.id)}]`);
  }
  await waitFor(() => visible(".map-workspace > .detail-panel.is-open"), "marker selection overview");
  if (!defaultMapEvent.picture) {
    await waitFor(() => evaluate(`(() => {
      const image = document.querySelector('.detail-art .mission-image--placeholder img');
      if (!image?.complete || image.naturalWidth !== 660 || image.naturalHeight !== 400) return false;
      const rect = image.getBoundingClientRect();
      const container = image.parentElement.getBoundingClientRect();
      const style = getComputedStyle(image);
      return style.opacity === '1' && style.objectFit === 'contain' && Math.abs(container.width / container.height - 1.65) < .01 &&
        Math.abs(rect.width - container.width) < 1 && Math.abs(rect.height - container.height) < 1 &&
        Math.abs(rect.left - container.left) < 1 && Math.abs(rect.top - container.top) < 1;
    })()`), 'wide detail crop displays at 1.65:1 without stretching or secondary cropping');
    assert.equal(await evaluate("new URL(document.querySelector('.detail-art .mission-image--placeholder img').src).pathname"),
      `${BASE_PATH}event-placeholder-detail.webp`);
  }
  await waitFor(() => evaluate(`(() => {
    const h = document.querySelector('.intel-workspace--map .detail-panel__heading');
    const r = h.getBoundingClientRect();
    const c = h.querySelector('button').getBoundingClientRect();
    const m = h.querySelector('.detail-actions__map').getBoundingClientRect();
    return c.top - r.top <= 4 && Math.abs(r.right - c.right - 17) <= 2 &&
      Math.abs(c.right - m.right) <= 2 && m.top - c.bottom >= 2;
  })()`), "Desktop drawer actions settle after opening without overlapping");
  const desktopDetailScreenshot = await send('Page.captureScreenshot');
  await writeFile(join(artifacts, 'detail-desktop.png'), Buffer.from(desktopDetailScreenshot.data, 'base64'));
  await click(".detail-panel__heading button");
  if (upcomingMapEvent) {
    await click('.event-feed__upcoming-card');
    await waitFor(() => evaluate(`document.querySelector('.detail-panel.is-open #event-detail-title')?.textContent === ${JSON.stringify(upcomingMapEvent.title)}`),
      'pinned upcoming MD opens its detail');
    assert.equal(await evaluate('location.pathname'), `${BASE_PATH}md/${encodeURIComponent(upcomingMapEvent.id)}`);
    await click('.detail-panel__heading button');
  }
  await click(".map-control-dock button:first-child");
  await click(".map-control-dock button:nth-child(2)");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  assert.ok(await evaluate("document.querySelector('.mission-map canvas').getBoundingClientRect().width <= 390"));
  assert.ok(await evaluate(`(() => {
    const feed = document.querySelector('.event-feed').getBoundingClientRect();
    const label = document.querySelector('.event-feed > header > span').getBoundingClientRect();
    const nav = document.querySelector('.event-feed nav').getBoundingClientRect();
    const selection = document.querySelector('.selection-strip').getBoundingClientRect();
    const attribution = document.querySelector('.maplibregl-ctrl-attrib').getBoundingClientRect();
    const rows = document.querySelector('.event-feed__rows');
    const upcoming = document.querySelector('.event-feed__upcoming');
    const recent = document.querySelector('.event-feed__recent');
    return feed.height <= 261 && Math.abs(nav.top - label.top) <= 1 && rows.children.length === 2 &&
      rows.scrollHeight <= rows.clientHeight + 1 && upcoming.getBoundingClientRect().bottom <= recent.getBoundingClientRect().top &&
      feed.top - selection.bottom >= 100 && feed.bottom <= attribution.top;
  })()`), "Compact mobile feed has a single-row header and shows both recent MDs without scrolling");
  assert.ok(await evaluate(`(() => {
    const rows = document.querySelector('.event-feed__rows');
    const pinned = document.querySelector('.event-feed__upcoming');
    const top = pinned.getBoundingClientRect().top;
    rows.scrollTop = rows.scrollHeight;
    const last = rows.lastElementChild.getBoundingClientRect();
    const viewport = rows.getBoundingClientRect();
    return pinned.getBoundingClientRect().top === top && last.top >= viewport.top && last.bottom <= viewport.bottom + 1;
  })()`), "Scrolling past MDs must not move the pinned upcoming section");
  // Cover the supplied phone-sized viewport and narrower phones in all UI
  // languages. Both history rows must fit, and the region tabs cannot wrap.
  for (const [width, height] of [[320, 568], [415, 655]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    for (const language of ['zh', 'en', 'ja']) {
      await selectLanguage(language);
      assert.ok(await evaluate(`(() => {
        const feed = document.querySelector('.event-feed').getBoundingClientRect();
        const header = document.querySelector('.event-feed > header').getBoundingClientRect();
        const nav = document.querySelector('.event-feed nav').getBoundingClientRect();
        const rows = document.querySelector('.event-feed__rows');
        const viewport = rows.getBoundingClientRect();
        const buttons = [...rows.children].map(button => button.getBoundingClientRect());
        const tabs = [...document.querySelectorAll('.event-feed nav button')].map(button => button.getBoundingClientRect());
        return feed.left >= 0 && feed.right <= innerWidth && feed.height <= 261 &&
          nav.top === header.top && tabs.every(tab => tab.top === tabs[0].top && tab.right <= feed.right) &&
          rows.scrollHeight <= rows.clientHeight + 1 && buttons.every(button =>
            button.height >= 44 && button.top >= viewport.top && button.bottom <= viewport.bottom + 1);
      })()`), 'Compact two-row feed fits ' + width + 'px / ' + language);
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await selectLanguage('en');
  await evaluate("document.querySelector('.event-feed__rows').scrollTop = 0");
  const feedMobileScreenshot = await send('Page.captureScreenshot');
  await writeFile(join(artifacts, 'feed-mobile.png'), Buffer.from(feedMobileScreenshot.data, 'base64'));
  assert.ok(await visible(".maplibregl-ctrl-attrib"));
  assert.equal(
    await evaluate("getComputedStyle(document.querySelector('.intel-statusbar')).display"),
    "none",
    "The mobile map gives the workspace the footer's space",
  );
  const workspaceHeight = await evaluate("document.querySelector('.intel-workspace').getBoundingClientRect().height");
  await click(".intel-search-toggle");
  assert.ok(await evaluate(`(() => {
    const search = document.querySelector('.intel-search');
    const close = document.querySelector('.intel-search__close');
    const input = document.querySelector('#archive-search-input');
    const box = search.getBoundingClientRect();
    const workspace = document.querySelector('.intel-workspace').getBoundingClientRect();
    return getComputedStyle(search).display === 'flex' && workspace.height === ${workspaceHeight} &&
      box.width >= innerWidth - 24 && Math.abs((box.left + box.right) / 2 - innerWidth / 2) <= 1 &&
      getComputedStyle(close).display === 'grid' && close.getBoundingClientRect().width >= 44 &&
      input.getBoundingClientRect().width >= 200;
  })()`), "Mobile search is a wide centered overlay with its own close button");
  const mobileSearchScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "map-mobile-search.png"), Buffer.from(mobileSearchScreenshot.data, "base64"));
  await click(".intel-search__close");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.intel-search')).display"), "none");
  await click(".event-feed__close");
  await waitFor(() => visible(".map-activity-button"), "compact mobile activity button");
  await sleep(250);
  const screenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "map-mobile.png"), Buffer.from(screenshot.data, "base64"));
  await view(2);
  await waitFor(() => visible(".event-row"), "archive");
  await waitFor(() => evaluate(`(() => {
    const image = document.querySelector('.event-row__image.mission-image--placeholder img');
    return image?.complete && image.naturalWidth > 0 && getComputedStyle(image).opacity === '1';
  })()`), 'archive thumbnails render the local placeholder instead of no-image text');
  assert.equal(await evaluate("new URL(document.querySelector('.event-row__image.mission-image--placeholder img').src).pathname"),
    `${BASE_PATH}event-placeholder-thumbnail.webp`);
  assert.ok(await evaluate(`(() => {
    const placeholder = document.querySelector('.event-row__image.mission-image--placeholder');
    const image = placeholder.querySelector('img');
    const rect = image.getBoundingClientRect();
    const container = placeholder.getBoundingClientRect();
    return !placeholder.textContent.trim() && Boolean(image.alt) && getComputedStyle(image).objectFit === 'contain' &&
      image.naturalWidth === 480 && image.naturalHeight === 320 && Math.abs(container.width / container.height - 1.5) < .01 &&
      Math.abs(rect.width - container.width) < 1 && Math.abs(rect.height - container.height) < 1 &&
      Math.abs(rect.left - container.left) < 1 && Math.abs(rect.top - container.top) < 1;
  })()`), 'phone thumbnail keeps both subjects with a true 3:2 frame and an accessible label');
  // Derive the expected total from the published data: the archive view lists
  // Mission Day events plus the archive-only official mission sets, so a
  // hardcoded number breaks every time the archive grows.
  const archiveEventCount = String(events.length + officialEvents.length);
  assert.ok(await evaluate(`document.querySelector('.archive-tools strong').textContent.replace(/\\D/g, '').includes(${JSON.stringify(archiveEventCount)})`));
  assert.equal(await evaluate("document.querySelector('.event-row__completions')"), null, 'Archive omits completion totals');
  assert.ok(await evaluate(`document.querySelector('.event-row__count').textContent.includes(${JSON.stringify(firstEventMissionCount)})`));
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  assert.ok(await evaluate(`(() => {
    const image = document.querySelector('.event-row__image.mission-image--placeholder img');
    const frame = image.parentElement.getBoundingClientRect();
    return Math.abs(frame.width / frame.height - 1.5) < .01 && getComputedStyle(image).objectFit === 'contain';
  })()`), 'desktop thumbnail also uses the approved 3:2 crop without secondary cropping');
  assert.ok(await evaluate(`(() => {
    const headers = [...document.querySelectorAll('.event-table__header > span')];
    const row = document.querySelector('.event-row');
    const date = headers[2].getBoundingClientRect();
    const missions = headers[3].getBoundingClientRect();
    const distance = headers[4].getBoundingClientRect(), time = headers[5].getBoundingClientRect();
    const rowDistance = row.querySelector('.event-row__average-distance').getBoundingClientRect();
    const rowTime = row.querySelector('.event-row__average-time').getBoundingClientRect();
    return headers.length === 8 && date.right <= missions.left &&
      missions.right <= distance.left && distance.right <= time.left &&
      Math.abs(distance.left - rowDistance.left) < 1 && Math.abs(distance.width - rowDistance.width) < 1 &&
      Math.abs(time.left - rowTime.left) < 1 && Math.abs(time.width - rowTime.width) < 1 &&
      row.querySelector('.event-row__completions') === null &&
      row.querySelector('.event-row__count').textContent.includes(${JSON.stringify(firstEventMissionCount)}) &&
      document.querySelector('.event-table__body').scrollWidth <= document.querySelector('.event-table__body').clientWidth;
  })()`), "Desktop archive aligns eight columns without completion totals");
  await click(".event-table__date-sort");
  await waitFor(
    () => evaluate(`document.querySelector('.event-row__place strong').textContent === ${JSON.stringify(oldestEvent.city)}`),
    "ascending archive dates",
  );
  assert.equal(await evaluate("document.querySelector('.event-table__date-heading').getAttribute('aria-sort')"), "ascending");
  const archiveAscendingScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "archive-date-ascending-desktop.png"), Buffer.from(archiveAscendingScreenshot.data, "base64"));
  await click(".event-table__date-sort");
  await waitFor(
    () => evaluate(`document.querySelector('.event-row__place strong').textContent === ${JSON.stringify(firstEvent.city)}`),
    "descending archive dates",
  );
  assert.equal(await evaluate("document.querySelector('.event-table__date-heading').getAttribute('aria-sort')"), "descending");
  const archiveMissionsScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "archive-missions-desktop.png"), Buffer.from(archiveMissionsScreenshot.data, "base64"));
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  assert.ok(await evaluate(`(() => {
    const row = document.querySelector('.event-row');
    const missions = row.querySelector('.event-row__count');
    const date = row.querySelector('time').getBoundingClientRect();
    const m = missions.getBoundingClientRect();
    const distance = row.querySelector('.event-row__average-distance').getBoundingClientRect();
    return row.querySelector('.event-row__completions') === null &&
      getComputedStyle(missions.querySelector('small')).display !== 'none' && date.bottom <= m.top && m.bottom <= distance.top;
  })()`), "Mobile archive retains mission counts and averages without a completion row");
  assert.equal(await visible(".event-table__date-sort"), true, "Mobile archive exposes the date sort control");
  await click(".event-table__date-sort");
  await waitFor(
    () => evaluate(`document.querySelector('.event-row__place strong').textContent === ${JSON.stringify(oldestEvent.city)}`),
    "mobile ascending archive dates",
  );
  await click(".event-table__date-sort");
  await waitFor(
    () => evaluate(`document.querySelector('.event-row__place strong').textContent === ${JSON.stringify(firstEvent.city)}`),
    "mobile descending archive dates",
  );
  const archiveMissionsMobileScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "archive-missions-mobile.png"), Buffer.from(archiveMissionsMobileScreenshot.data, "base64"));
  assert.ok(await evaluate(`(() => {
    const footer = document.querySelector('.intel-statusbar').getBoundingClientRect();
    const content = [
      document.querySelector('.intel-statusbar__legal'),
      ...document.querySelectorAll('.intel-statusbar__links a'),
    ].map((element) => element.getBoundingClientRect());
    return content.every((rect) =>
      rect.left >= 0 && rect.right <= innerWidth && rect.top >= footer.top && rect.bottom <= footer.bottom
    );
  })()`), "Legal notices and footer links remain visible in mobile content views");
  assert.equal(
    await evaluate("document.querySelector('.intel-statusbar__links a[href=\"https://t.me/missiondayatlas\"]').href"),
    "https://t.me/missiondayatlas",
  );
  assert.equal(
    await evaluate("document.querySelector('.intel-statusbar__links a[href=\"https://ingress.com/\"]').href"),
    "https://ingress.com/",
  );
  assert.equal(
    await evaluate("document.querySelector('.intel-statusbar__links a[href=\"https://bannergress.com/\"]').href"),
    "https://bannergress.com/",
  );
  assert.equal(
    await evaluate("document.querySelector('.intel-statusbar__links a[href=\"https://github.com/ReiiNoki/md-atlas\"]').href"),
    "https://github.com/ReiiNoki/md-atlas",
  );
  assert.ok(await evaluate(
    "document.querySelector('.intel-statusbar__legal').textContent.includes('not officially affiliated')",
  ));
  assert.ok(await evaluate(
    "document.querySelector('.intel-statusbar__legal').textContent.includes('Mission Day data is sourced from Bannergress') && document.querySelector('.intel-statusbar__legal').textContent.includes('XM Anomaly schedules')",
  ));
  assert.equal(await evaluate("document.querySelector('.event-row__place strong').textContent"), firstEvent.city);
  await selectLanguage("ja");
  assert.equal(await evaluate("document.documentElement.lang"), "ja");
  assert.equal(await evaluate("document.querySelector('.event-row__place strong').textContent"), firstEvent.city);
  assert.ok(await evaluate(
    "document.querySelector('.intel-statusbar__legal').textContent.includes('公式な関係はありません')",
  ));
  await selectLanguage("zh");
  assert.equal(await evaluate("document.querySelector('.event-row__place strong').textContent"), firstCityZh);
  assert.ok(await evaluate(
    "document.querySelector('.intel-statusbar__legal').textContent.includes('无官方关联')",
  ));
  assert.ok(await evaluate(
    "document.querySelector('.intel-statusbar__legal').textContent.includes('数据来源于 Bannergress') && document.querySelector('.intel-statusbar__legal').textContent.includes('XM Anomaly 日程')",
  ));
  // Averages must be visible in the actual archive list, including narrow screens.
  const averageRowSelector = `.event-row:nth-child(${firstMissionRow + 1})`;
  for (const [width, height] of [[1440, 1000], [1024, 768], [390, 844], [320, 568]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    for (const language of ['zh', 'en', 'ja']) {
      await selectLanguage(language);
      await evaluate(`document.querySelector(${JSON.stringify(averageRowSelector)}).scrollIntoView({block:'center'})`);
      await sleep(100);
      assert.equal(await evaluate(`document.querySelector(${JSON.stringify(averageRowSelector + ' .event-row__average-distance b')}).textContent`), formatAverageMissionDistance(firstMissionEvent.averageMissionDistanceMeters, language));
      assert.equal(await evaluate(`document.querySelector(${JSON.stringify(averageRowSelector + ' .event-row__average-time b')}).textContent`), formatAverageMissionTime(firstMissionEvent.averageMissionTimeMilliseconds, language));
      assert.ok(await evaluate(`(() => {
        const row = document.querySelector(${JSON.stringify(averageRowSelector)}), bounds = row.getBoundingClientRect();
        const nodes = [...row.querySelectorAll('.event-row__average, .event-row__average small, .event-row__average b')].filter(node => node.getClientRects().length);
        const metrics = nodes.map(node => node.getBoundingClientRect());
        const body = document.querySelector('.event-table__body');
        return metrics.length >= 4 && metrics.every(r => r.width > 0 && r.height > 0 && r.left >= bounds.left - 1 && r.right <= bounds.right + 1 && r.top >= bounds.top - 1 && r.bottom <= bounds.bottom + 1) && body.scrollWidth <= body.clientWidth + 1;
      })()`), `Average metrics fit the archive row at ${width}px / ${language}`);
      if (language === 'zh') {
        const image = await send('Page.captureScreenshot');
        await writeFile(join(artifacts, `archive-averages-${width}.png`), Buffer.from(image.data, 'base64'));
      }
    }
  }
  // Regression: opening a dossier must not turn a desktop table into cards or
  // clip either average. Exercise both scheduled placeholders and real missions.
  await selectLanguage('zh');
  const archiveGeometry = `(selector) => {
    const row = document.querySelector(selector), table = document.querySelector('.event-table');
    const rect = row.getBoundingClientRect(), body = document.querySelector('.event-table__body');
    const metrics = [...row.querySelectorAll('.event-row__average, .event-row__average small, .event-row__average b')].filter(node => node.getClientRects().length).map(node => node.getBoundingClientRect());
    return { height: rect.height, tableWidth: table.getBoundingClientRect().width, tableRight: table.getBoundingClientRect().right,
      cityWidth: row.querySelector('.event-row__place').getBoundingClientRect().width,
      dataWidths: [...row.querySelectorAll(':scope > time, :scope > .event-row__count, :scope > .event-row__average, :scope > .event-row__rating, :scope > .status')].map(node => node.getBoundingClientRect().width),
      header: getComputedStyle(document.querySelector('.event-table__header')).display,
      scrollTop: body.scrollTop, fits: body.scrollWidth <= body.clientWidth + 1,
      metricsFit: metrics.length >= 4 && metrics.every(r => r.left >= rect.left - 1 && r.right <= rect.right + 1 && r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1) };
  }`;
  for (const [width, height] of [[1920,1080],[1680,1000],[1600,1000],[1520,1000],[1519,1000],[1440,1000],[1280,900],[1100,768],[1024,768],[980,768],[390,844],[320,568]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    for (const selector of ['.event-row', averageRowSelector]) {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`);
      await sleep(100);
      const before = await evaluate(`(${archiveGeometry})(${JSON.stringify(selector)})`);
      await click(selector);
      await waitFor(() => visible('.archive-layout > .detail-panel.is-open'), 'archive drawer opens');
      await sleep(220);
      const after = await evaluate(`(${archiveGeometry})(${JSON.stringify(selector)})`);
      assert.equal(after.header, before.header, `Opening details changes list mode at ${width}px`);
      assert.ok(Math.abs(after.height - before.height) < 2, `Opening details changes row height at ${width}px: ${JSON.stringify({before,after})}`);
      assert.ok(after.fits && after.metricsFit, `Drawer squeezes/clips the list at ${width}px: ${JSON.stringify(after)}`);
      if (width > 760 && width < 1520) {
        assert.ok(Math.abs(after.tableWidth - before.tableWidth) < 1, `Overlay must not narrow the list at ${width}px`);
      }
      if (width >= 1520) {
        assert.equal(after.header, 'grid', 'Wide split layout must retain all table columns');
        assert.ok(after.cityWidth > 0 && after.cityWidth < before.cityWidth - 150, `Open detail should trim city-column whitespace at ${width}px`);
        assert.ok(after.dataWidths.every((value, index) => Math.abs(value - before.dataWidths[index]) < 1), 'Only the city column may become narrower');
        assert.ok(await evaluate("document.querySelector('.event-table').getBoundingClientRect().right <= document.querySelector('.archive-layout > .detail-panel').getBoundingClientRect().left + 1"), 'Wide-screen detail overlaps the table');
      }
      if (selector === averageRowSelector && [1920,1440,1024,390,320].includes(width)) {
        const image = await send('Page.captureScreenshot');
        await writeFile(join(artifacts, `archive-drawer-${width}.png`), Buffer.from(image.data, 'base64'));
      }
      await click('.archive-layout > .detail-panel .detail-panel__heading > button');
      await waitFor(() => evaluate("!document.querySelector('.archive-layout > .detail-panel.is-open')"), 'archive drawer closes');
      const closed = await evaluate(`(${archiveGeometry})(${JSON.stringify(selector)})`);
      assert.ok(Math.abs(closed.tableWidth - before.tableWidth) < 1 && Math.abs(closed.cityWidth - before.cityWidth) < 1, 'Closing detail should restore the original list and city widths');
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await selectLanguage('zh');
  assert.equal(await evaluate("document.querySelector('.event-row__average-distance b').textContent"), formatAverageMissionDistance(firstEvent.averageMissionDistanceMeters, 'zh'));
  assert.equal(await evaluate("document.querySelector('.event-row__average-time b').textContent"), formatAverageMissionTime(firstEvent.averageMissionTimeMilliseconds, 'zh'));
  await click(`.event-row:nth-child(${firstMissionRow + 1})`);
  await waitFor(() => visible(".mission-row"), "mission details");
  await waitFor(() => visible('.detail-art .mission-image--fallback button'), 'failed banner retains its image retry control');
  assert.equal(await visible('.detail-art .mission-image--placeholder'), false, 'Network errors must not masquerade as missing banners');
  const imageAttemptsBeforeRetry = bannerImageAttempts.get(firstMissionEvent.picture) ?? 0;
  await click('.detail-art .mission-image--fallback button');
  await waitFor(() => (bannerImageAttempts.get(firstMissionEvent.picture) ?? 0) > imageAttemptsBeforeRetry, 'image retry re-requests the original banner');
  await waitFor(() => visible('.detail-art .mission-image--fallback button'), 'failed image retry remains recoverable');
  assert.equal(await evaluate("document.querySelector('#event-detail-title').textContent"), firstMissionEvent.title);
  assert.equal(await evaluate("document.querySelector('.detail-panel__identity p').textContent"), missionLocationZh);
  assert.ok(await evaluate(`(() => {
    const heading = document.querySelector('.detail-panel__heading');
    const actions = heading.querySelector('.detail-actions');
    const banner = actions?.querySelector('a.detail-actions__banner');
    const map = actions?.querySelector('.detail-actions__map');
    const close = heading.querySelector('button');
    if (!banner || !map || !close ||
        banner.title !== '查看 Banner' || banner.getAttribute('aria-label') !== banner.title ||
        !banner.querySelector('img[src$="bannergress-logo.png"]')) return false;
    const h = heading.getBoundingClientRect();
    const b = banner.getBoundingClientRect();
    const m = map.getBoundingClientRect();
    const c = close.getBoundingClientRect();
    const han = heading.querySelector('h2 .detail-panel__han');
    return b.top >= h.top && b.bottom <= h.bottom && m.top >= h.top &&
      m.bottom <= h.bottom && b.right <= m.left && Math.abs(c.right - m.right) <= 2 &&
      m.top - c.bottom >= 2 && c.right <= h.right &&
      h.right - c.right >= 11 && h.right - c.right <= 14 &&
      c.top >= h.top && c.top - h.top <= 4 &&
      close.querySelector('svg').getBoundingClientRect().top >= h.top &&
      close.querySelector('svg').getBoundingClientRect().top - h.top <= 6 &&
      (!han || parseFloat(getComputedStyle(han).fontSize) < parseFloat(getComputedStyle(han.parentElement).fontSize));
  })()`), "Detail header keeps mixed-script title balanced and separates the raised close button");
  const detailScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "detail-mobile.png"), Buffer.from(detailScreenshot.data, "base64"));

  // Mission-title matches must not be reported from summary-only data, and a
  // failed index request must recover without reloading or clearing the query.
  failNext.searchIndex = 1;
  await evaluate(`(() => {
    const input = document.querySelector('#archive-search-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(firstEvent.city)});
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(() => visible('.view-loading[role="alert"]'), "search index error");
  assert.equal(await visible('.event-row'), false, "Partial search results must stay hidden");
  assert.ok(await evaluate("document.querySelector('.active-filters strong').textContent.includes('暂不可用')"));
  await click('.view-loading button');
  await waitFor(() => visible('.event-row'), "search index retry");
  assert.ok(await evaluate("document.querySelector('.active-filters strong').textContent.includes('项结果')"));
  await evaluate(`(() => {
    const input = document.querySelector('#archive-search-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(() => visible('.event-row:nth-child(2)'), "clear search");

  await evaluate(`(() => {
    const input = document.querySelector('#archive-search-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'GORUCK');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(
    () => evaluate("document.querySelector('.event-row .activity-type')?.classList.contains('activity-type--goruck')"),
    "GORUCK archive results",
  );
  assert.ok(await evaluate("getComputedStyle(document.querySelector('.activity-type--goruck')).color === 'rgb(126, 219, 149)'"));
  await click('.event-row');
  await waitFor(() => visible('.mission-row'), "GORUCK mission details");
  assert.equal(await evaluate("document.querySelector('.event-facts .activity-type')?.textContent.trim()"), "GORUCK");
  const officialMissionScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "archive-goruck-mobile.png"), Buffer.from(officialMissionScreenshot.data, "base64"));
  await click('.detail-panel__heading button');
  await evaluate(`(() => {
    const input = document.querySelector('#archive-search-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(() => evaluate(`document.querySelector('.event-row:first-child .event-row__place strong')?.textContent === ${JSON.stringify(firstCityZh)}`), "clear GORUCK search");

  failNext.eventDetail = 1;
  await click(`.event-row:nth-child(${secondMissionRow + 1})`);
  await waitFor(() => visible('.detail-loading--error button'), "mission detail error");
  await click('.detail-loading--error button');
  await waitFor(() => visible('.mission-row'), "mission detail retry");
  assert.equal(await visible('.detail-loading--error'), false);
  await click('.detail-panel__heading button');
  await evaluate(`(() => {
    const input = document.querySelector('#archive-search-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '恆春');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  await waitFor(() => evaluate("document.querySelector('.event-row__place strong')?.textContent.includes('屏东')"), "Hengchun archive row");
  await click('.event-row');
  await waitFor(() => evaluate("document.querySelector('#event-detail-title')?.textContent.includes('恆春')"), "mixed-script detail title");
  await sleep(250);
  assert.ok(await evaluate(`(() => {
    const heading = document.querySelector('.detail-panel__heading');
    const han = heading.querySelector('.detail-panel__han');
    const close = heading.querySelector('button');
    const map = heading.querySelector('.detail-actions__map');
    const c = close.getBoundingClientRect();
    const m = map.getBoundingClientRect();
    return han && parseFloat(getComputedStyle(han).fontSize) < parseFloat(getComputedStyle(han.parentElement).fontSize) &&
      Math.abs(c.right - m.right) <= 2 && m.top - c.bottom >= 2;
  })()`), "Han glyphs are optically balanced and header controls align without overlapping");
  const mixedScreenshot = await send('Page.captureScreenshot');
  await writeFile(join(artifacts, 'detail-han-mobile.png'), Buffer.from(mixedScreenshot.data, 'base64'));
  await evaluate(`(() => {
    const input = document.querySelector('#archive-search-input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  failNext.xmAnomalies = 1;
  await view(3);
  await waitFor(() => visible('.view-loading[role="alert"]'), "XM Anomaly calendar error");
  assert.equal(await visible(".calendar-days"), false, "Incomplete calendar data must stay hidden");
  await click('.view-loading button');
  await waitFor(() => visible(".calendar-days"), "calendar data retry");
  // The calendar opens on today, so browse the fixture's month explicitly
  // before checking its localized event marker.
  await setCalendarPeriod(firstEvent.year, Number(firstEvent.date.slice(5, 7)) - 1);
  assert.ok(await evaluate(`document.querySelector('.calendar-days').textContent.includes(${JSON.stringify(firstCityZh)})`), "Localized calendar marker for the newest event");
  assert.equal(await evaluate("document.querySelectorAll('.calendar-type-control button').length"), 3);
  await click(".calendar-type-control button:nth-child(3)");
  await setCalendarPeriod(Number(latestXmAnomalyDate.slice(0, 4)), Number(latestXmAnomalyDate.slice(5, 7)) - 1);
  await click(`.calendar-day[data-date="${latestXmAnomalyDate}"]`);
  await waitFor(() => visible(".calendar-xma-series"), "XM Anomaly series agenda");
  await waitFor(
    () => evaluate("[...document.querySelectorAll('.calendar-xma-series .calendar-xma-logo img')].every((image) => image.complete && image.naturalWidth > 0)"),
    "XM Anomaly calendar logos",
  );
  assert.equal(await evaluate("document.querySelector('.calendar-xma-series__identity h3').textContent"), "Apollo");
  assert.ok(await evaluate(`(() => {
    const heading = document.querySelector('.calendar-heading').getBoundingClientRect();
    const controls = document.querySelector('.calendar-heading__controls').getBoundingClientRect();
    const typeButtons = [...document.querySelectorAll('.calendar-type-control button')];
    return controls.left >= 0 && controls.right <= innerWidth && controls.bottom <= heading.bottom &&
      typeButtons.every((button) => button.getBoundingClientRect().width >= 80) &&
      document.querySelectorAll('.calendar-xma-series').length === 1 &&
      document.querySelectorAll('.calendar-xma-sites li').length === 2 &&
      document.querySelectorAll('.calendar-xma-logo img').length === 1 &&
      document.querySelector('.calendar-day__markers .is-xm-anomaly')?.textContent.trim() === 'Apollo' &&
      [...document.querySelectorAll('.calendar-xma-logo img')]
        .every((image) => image.complete && image.naturalWidth > 0) &&
      !document.querySelector('.calendar-activity-card--xma');
  })()`), "Mobile calendar groups XMA sites under a dedicated series presentation");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  assert.ok(await evaluate(`(() => {
    const marker = document.querySelector('.calendar-day__markers .is-xm-anomaly');
    return marker?.textContent.trim() === 'Apollo' && getComputedStyle(marker.parentElement).display !== 'none';
  })()`), "Desktop calendar labels XM Anomaly dates by series");
  const calendarDesktopScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "calendar-xma-desktop.png"), Buffer.from(calendarDesktopScreenshot.data, "base64"));
  await evaluate(`(() => {
    const year = document.querySelector('.calendar-period-control select');
    year.value = '2024';
    year.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    () => evaluate("document.querySelector('.calendar-day__markers .is-xm-anomaly')?.textContent.trim() === 'Erased Memories'"),
    "long XM Anomaly series marker",
  );
  assert.ok(await evaluate(`(() => {
    const marker = document.querySelector('.calendar-day__markers .is-xm-anomaly');
    const style = getComputedStyle(marker);
    return style.whiteSpace === 'nowrap' && style.overflowX === 'hidden' &&
      style.textOverflow === 'ellipsis' && marker.getBoundingClientRect().height < 20;
  })()`), "Series markers stay on one line and use ellipsis when needed");
  const calendarLongSeriesScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "calendar-xma-single-line-desktop.png"), Buffer.from(calendarLongSeriesScreenshot.data, "base64"));
  await click(".calendar-type-control button:nth-child(1)");
  await evaluate(`(() => {
    const year = document.querySelector('.calendar-period-control select');
    year.value = '2019';
    year.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    () => evaluate("document.querySelector('.calendar-panel__heading > div > span')?.textContent.trim() === '2019'"),
    "six-week calendar year",
  );
  await evaluate(`(() => {
    const month = document.querySelectorAll('.calendar-period-control select')[1];
    month.value = '8';
    month.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    () => evaluate("document.querySelectorAll('.calendar-period-control select')[1]?.value === '8'"),
    "six-week calendar month",
  );
  assert.ok(await evaluate(`(() => {
    const panel = document.querySelector('.calendar-panel');
    const days = document.querySelector('.calendar-days').getBoundingClientRect();
    const cells = [...document.querySelectorAll('.calendar-day')];
    return getComputedStyle(panel).overflowY === 'hidden' && panel.scrollHeight <= panel.clientHeight + 1 &&
      cells.every((cell) => {
        const rect = cell.getBoundingClientRect();
        return rect.top >= days.top - 1 && rect.bottom <= days.bottom + 1;
      });
  })()`), "Six-week months fit without an internal calendar scrollbar");
  const calendarSixWeekScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "calendar-six-week-month-desktop.png"), Buffer.from(calendarSixWeekScreenshot.data, "base64"));
  await evaluate(`(() => {
    const year = document.querySelector('.calendar-period-control select');
    year.value = '2024';
    year.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    () => evaluate("document.querySelector('.calendar-panel__heading > div > span')?.textContent.trim() === '2024'"),
    "CJK marker calendar year",
  );
  await evaluate(`(() => {
    const month = document.querySelectorAll('.calendar-period-control select')[1];
    month.value = '7';
    month.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    () => evaluate(`[...document.querySelectorAll('.calendar-day__markers span')].some((marker) => marker.textContent.trim() === ${JSON.stringify(longCjkMarkerZh)})`),
    "long CJK calendar marker",
  );
  assert.ok(await evaluate(`(() => {
    const marker = [...document.querySelectorAll('.calendar-day__markers span')]
      .find((element) => element.textContent.trim() === ${JSON.stringify(longCjkMarkerZh)});
    const cell = marker.closest('.calendar-day').getBoundingClientRect();
    const rect = marker.getBoundingClientRect();
    const style = getComputedStyle(marker);
    marker.style.width = '24px';
    const ellipsisCanActivate = marker.scrollWidth > marker.clientWidth;
    marker.style.removeProperty('width');
    return style.whiteSpace === 'nowrap' && style.overflowX === 'hidden' &&
      style.textOverflow === 'ellipsis' && ellipsisCanActivate &&
      rect.left >= cell.left && rect.right <= cell.right;
  })()`), "Long CJK marker labels stay inside their date cell with ellipsis");
  const calendarCjkMarkerScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "calendar-ellipsis-marker-desktop.png"), Buffer.from(calendarCjkMarkerScreenshot.data, "base64"));
  await click(".calendar-type-control button:nth-child(3)");
  await evaluate(`(() => {
    const year = document.querySelector('.calendar-period-control select');
    year.value = '2024';
    year.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(
    () => evaluate("document.querySelector('.calendar-panel__heading > div > span')?.textContent.trim() === '2024'"),
    "restore long-series calendar year",
  );
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  await sleep(250);
  const calendarControlsScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "calendar-xma-controls-mobile.png"), Buffer.from(calendarControlsScreenshot.data, "base64"));
  await evaluate("document.querySelector('.calendar-activity-panel').scrollIntoView({ block: 'start' })");
  await sleep(250);
  const calendarScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "calendar-xma-mobile.png"), Buffer.from(calendarScreenshot.data, "base64"));
  await view(4);
  await waitFor(() => visible(".data-dashboard"), "analytics");
  assert.equal(await visible(".data-quality"), false, "Data quality diagnostics are not shown in the dashboard");
  assert.ok(await evaluate(`(() => {
    const row = document.querySelector('.data-year-row');
    const track = row.querySelector('.data-track').getBoundingClientRect();
    const missions = row.querySelector('strong').getBoundingClientRect();
    const events = row.querySelector('span').getBoundingClientRect();
    const bounds = row.getBoundingClientRect();
    return getComputedStyle(row.querySelector('span')).display !== 'none' &&
      track.right <= missions.left && missions.right <= events.left && events.right <= bounds.right + 1;
  })()`), "Mobile yearly analytics show event totals without overlapping mission totals");
  await evaluate("document.querySelector('.data-trend').scrollIntoView({ block: 'start' })");
  await sleep(250);
  const dataMobileScreenshot = await send("Page.captureScreenshot");
  await writeFile(join(artifacts, "data-year-events-mobile.png"), Buffer.from(dataMobileScreenshot.data, "base64"));
  await view(1);
  await waitFor(mapReady, "remounted map");
  assert.deepEqual(errors, []);

  await send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(type, ...args) {
      return type === 'webgl2' ? null : originalGetContext.call(this, type, ...args);
    };
  ` });
  await send("Page.reload", { ignoreCache: true });
  await waitFor(() => visible(".map-state--unavailable"), "WebGL2 fallback");
  assert.ok(await evaluate("document.querySelector('.map-state--unavailable').textContent.includes('WebGL2')"));
  await view(2);
  await waitFor(() => visible(".event-row"), "archive without GPU");
  await click(`.event-row:nth-child(${firstMissionRow + 1})`);
  await waitFor(() => visible(".mission-row"), "mission details without GPU");
  await view(1);
  await waitFor(() => visible(".map-state--unavailable"), "fallback remount");
  assert.deepEqual(errors, []);
  assert.equal(await evaluate("location.pathname"), BASE_PATH);
  assert.equal(
    await evaluate("new URL(document.querySelector('.intel-statusbar__links img[src$=\"telegram-logo.svg\"]').src).pathname"),
    `${BASE_PATH}telegram-logo.svg`,
  );
  assert.equal(
    await evaluate("new URL(document.querySelector('.intel-statusbar__links img[src$=\"ingress-logo.svg\"]').src).pathname"),
    `${BASE_PATH}ingress-logo.svg`,
  );
  assert.equal(
    await evaluate("new URL(document.querySelector('.intel-statusbar__links img[src$=\"bannergress-logo.png\"]').src).pathname"),
    `${BASE_PATH}bannergress-logo.png`,
  );
  // Selection routes must restore their originating map screen and drawer.
  await send('Page.navigate', { url: pageUrl });
  await waitFor(() => visible('.event-feed__rows button'), 'route history map baseline');
  assert.equal(await evaluate("document.querySelector('.selection-strip strong').textContent"), defaultMapEvent.title);
  const expectSelection = (event) => waitFor(() => evaluate(`
    location.pathname === ${JSON.stringify(`${BASE_PATH}md/${encodeURIComponent(event.id)}`)} &&
    document.querySelector('.intel-workspace--map .detail-panel.is-open #event-detail-title')?.textContent === ${JSON.stringify(event.title)}
  `), `selected route ${event.id}`);
  await click('.event-feed__rows button:first-child');
  await expectSelection(recentMapEvents[0]);
  await click('.event-feed__rows button:nth-child(2)');
  await expectSelection(recentMapEvents[1]);
  await evaluate('history.back()');
  await expectSelection(recentMapEvents[0]);
  await evaluate('history.back()');
  await waitFor(() => evaluate(`location.pathname === '${BASE_PATH}' && !document.querySelector('.detail-panel.is-open')`), 'Back to root closes resource drawer');
  await evaluate('history.forward()');
  await expectSelection(recentMapEvents[0]);
  await evaluate('history.forward()');
  await expectSelection(recentMapEvents[1]);

  // Primary navigation must leave the selection route, even with an open drawer.
  for (const [index, path, selector] of [[2, 'archive', '.event-row'], [3, 'calendar', '.calendar-days'], [4, 'data', '.data-dashboard']]) {
    await view(index);
    await waitFor(() => evaluate(`location.pathname === '${BASE_PATH}${path}' && Boolean(document.querySelector(${JSON.stringify(selector)}))`), `page route ${path}`);
  }
  await evaluate('history.back()');
  await waitFor(() => visible('.calendar-days'), 'page Back to calendar');
  assert.equal(await evaluate('location.pathname'), `${BASE_PATH}calendar`);
  await evaluate('history.forward()');
  await waitFor(() => visible('.data-dashboard'), 'page Forward to data');

  const unicodeEvent = events.find(({ id }) => [...id].some((char) => char.codePointAt(0) > 127));
  assert.ok(unicodeEvent, 'Expected a real Unicode BannerGress ID');
  await send('Page.navigate', { url: `${pageUrl}md/${encodeURIComponent(unicodeEvent.id)}?year=2026&country=JP` });
  await waitFor(() => evaluate(`document.querySelector('.detail-panel.is-open #event-detail-title')?.textContent === ${JSON.stringify(unicodeEvent.title)}`), 'Unicode route selects even when filters hide the event');
  await send('Page.reload', { ignoreCache: true });
  await waitFor(() => evaluate(`document.querySelector('.detail-panel.is-open #event-detail-title')?.textContent === ${JSON.stringify(unicodeEvent.title)}`), 'Unicode deep-link refresh');
  assert.equal(await evaluate("new URLSearchParams(location.search).get('country')"), 'JP');
  await send('Page.navigate', { url: `${pageUrl}md/nonexistent-event` });
  await waitFor(() => evaluate(`location.pathname === '${BASE_PATH}archive' && !document.querySelector('.detail-panel.is-open')`), 'unknown ID replaces with archive canonical route');
  await send('Page.navigate', { url: `${pageUrl}invalid-route?year=2026` });
  await waitFor(() => evaluate(`location.pathname === '${BASE_PATH}' && new URLSearchParams(location.search).get('year') === '2026'`), 'invalid route normalizes without dropping filters');

  // Refresh a resource pathname, then exercise discrete history navigation.
  const missionUrl = `${pageUrl}md/${encodeURIComponent(firstMissionEvent.id)}`;
  await send("Page.navigate", { url: missionUrl });
  await waitFor(() => evaluate(`document.querySelector('.intel-workspace--archive #event-detail-title')?.textContent === ${JSON.stringify(firstMissionEvent.title)}`), "archive deep link refresh");
  assert.equal(await evaluate('location.pathname'), `${BASE_PATH}md/${encodeURIComponent(firstMissionEvent.id)}`);
  assert.equal(await visible('.detail-panel.is-open'), true, 'Resource navigation opens details');
  await send('Page.reload', { ignoreCache: true });
  await waitFor(() => visible('.mission-row'), 'resource refresh restores detail loading');
  // Detail and supplemental archive requests finish independently, especially
  // under StrictMode; wait for the table too before clicking its row.
  await waitFor(() => visible(`.event-row:nth-child(${firstMissionRow + 1})`), 'archive table ready after resource refresh');
  await click(`.event-row:nth-child(${firstMissionRow + 1})`);
  await waitFor(() => visible('.mission-row'), "archive detail before calendar reuse");
  const detailRequestsBeforeCalendar = await evaluate(`performance.getEntriesByType('resource').filter(({name}) => name.endsWith(${JSON.stringify(firstMissionEvent.detailPath)})).length`);
  assert.equal(detailRequestsBeforeCalendar, 1);
  await view(3);
  await waitFor(() => visible('.calendar-days'), "history calendar");
  await evaluate(`(() => {
    const year = document.querySelector('.calendar-period-control select:first-of-type');
    const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
    setter.call(year, ${JSON.stringify(String(firstMissionEvent.year))});
    year.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(() => evaluate(`document.querySelector('.calendar-period-control select:first-of-type').value === ${JSON.stringify(String(firstMissionEvent.year))}`), "calendar year selection");
  await evaluate(`(() => {
    const month = document.querySelector('.calendar-period-control select:nth-of-type(2)');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(month, ${JSON.stringify(String(Number(firstMissionEvent.date.slice(5, 7)) - 1))});
    month.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await click(`.calendar-day[aria-label^=${JSON.stringify(firstMissionEvent.date)}]`);
  await waitFor(() => evaluate(`Boolean([...document.querySelectorAll('.calendar-activity-card')].find(card => card.textContent.includes(${JSON.stringify(firstMissionEvent.title)})))`), "calendar agenda for cached event");
  await evaluate(`([...document.querySelectorAll('.calendar-activity-card')].find(card => card.textContent.includes(${JSON.stringify(firstMissionEvent.title)}))).click()`);
  await waitFor(() => visible('.calendar-activity-panel .mission-row'), "calendar reuses archive detail");
  assert.equal(await evaluate(`performance.getEntriesByType('resource').filter(({name}) => name.endsWith(${JSON.stringify(firstMissionEvent.detailPath)})).length`), detailRequestsBeforeCalendar, "Cross-view detail must not refetch");
  await evaluate("history.back()");
  await waitFor(() => visible('.event-row'), "history restores archive");
  assert.equal(await evaluate('location.pathname'), `${BASE_PATH}md/${encodeURIComponent(firstMissionEvent.id)}`);
  assert.equal(await visible('.detail-panel.is-open'), true);
  await evaluate("history.forward()");
  await waitFor(() => visible('.calendar-days'), "history forward restores calendar");
  await evaluate("history.back()");
  await waitFor(() => visible('.event-row'), "history back restores archive again");

  // Search typing replaces; discrete country changes push and clear selection.
  const beforeTyping = await evaluate("history.length");
  for (const text of [firstMissionEvent.city.slice(0, 1), firstMissionEvent.city.slice(0, 2), firstMissionEvent.city]) {
    await evaluate(`(() => {
      const input = document.querySelector('#archive-search-input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(text)});
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await waitFor(() => evaluate(`new URLSearchParams(location.search).get('q') === ${JSON.stringify(text)} && location.pathname === '${BASE_PATH}archive'`), "search replaces and clears explicit selection");
    assert.equal(await evaluate('history.length'), beforeTyping, 'Typing never appends history entries');
  }
  assert.equal(await evaluate("history.length"), beforeTyping);
  await click('.intel-filter-button');
  await waitFor(() => visible('.filter-console'), "history filter console");
  await evaluate(`(() => {
    const country = document.querySelector('.filter-console label:nth-of-type(3) select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(country, ${JSON.stringify(firstMissionEvent.countryCode)});
    country.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(() => evaluate(`new URLSearchParams(location.search).get('country') === ${JSON.stringify(firstMissionEvent.countryCode)}`), "country pushes history");
  await evaluate("history.back()");
  await waitFor(() => evaluate("!new URLSearchParams(location.search).has('country')"), "country history back");
  assert.equal(await evaluate("document.querySelector('.filter-console label:nth-of-type(3) select').value"), 'all');
  await evaluate("history.forward()");
  await waitFor(() => evaluate(`document.querySelector('.filter-console label:nth-of-type(3) select').value === ${JSON.stringify(firstMissionEvent.countryCode)}`), "country history forward");

  // An archive-only URL must survive either order of dataset completion.
  const officialUrl = `${pageUrl}md/${encodeURIComponent(officialEvent.id)}`;
  const mainGate = pauseData(`${BASE_PATH}data/archive.json`);
  await send('Page.navigate', { url: officialUrl });
  await waitFor(() => mainGate.reached, 'paused main archive request');
  await waitFor(() => evaluate("performance.getEntriesByType('resource').some(({name}) => name.endsWith('/data/official-missions.json'))"), 'official archive precedes main archive');
  assert.equal(await evaluate('location.href'), officialUrl, 'No early URL normalization');
  mainGate.release();
  await waitFor(() => evaluate(`document.querySelector('.intel-workspace--archive #event-detail-title')?.textContent === ${JSON.stringify(officialEvent.title)}`), 'official deep link when main finishes last');
  assert.equal(await visible('.detail-panel.is-open'), true, 'Resource refresh opens the drawer');

  const mainFirstGate = pauseData(`${BASE_PATH}data/official-missions.json`);
  await send('Page.navigate', { url: officialUrl });
  await waitFor(() => mainFirstGate.reached, 'main-first official request paused');
  await waitFor(() => visible('.intel-tabs'), 'main archive precedes official archive');
  assert.equal(await evaluate('location.href'), officialUrl);
  const historyBeforeReady = await evaluate('history.length');
  mainFirstGate.release();
  await waitFor(() => evaluate(`document.querySelector('.intel-workspace--archive #event-detail-title')?.textContent === ${JSON.stringify(officialEvent.title)}`), 'official deep link when official finishes last');
  assert.equal(await evaluate('location.href'), officialUrl);
  assert.equal(await evaluate('history.length'), historyBeforeReady, 'Data completion does not append history');

  const officialGate = pauseData(`${BASE_PATH}data/official-missions.json`);
  await send('Page.navigate', { url: officialUrl });
  await waitFor(() => officialGate.reached, 'paused official archive request');
  await waitFor(() => visible('.intel-tabs'), 'main archive ready with official archive pending');
  assert.equal(await evaluate('location.href'), officialUrl, 'Pending official archive preserves selection');
  // A newer user choice must win, not the boot-time official event.
  await view(1);
  await waitFor(() => visible('.event-feed__rows button'), 'map during official load');
  await click('.event-feed__rows button');
  await waitFor(() => evaluate(`location.pathname === ${JSON.stringify(`${BASE_PATH}md/${encodeURIComponent(recentMapEvents[0].id)}`)}`), 'new explicit map choice');
  await view(2);
  officialGate.release();
  await waitFor(() => evaluate(`document.querySelector('.intel-workspace--archive #event-detail-title')?.textContent === ${JSON.stringify(firstEvent.title)}`), 'late official payload cannot override user choice');
  assert.equal(await evaluate('location.pathname'), `${BASE_PATH}archive`, 'Late data does not resurrect the previous resource route');

  // Selecting an archive-only activity and leaving clears only archive state.
  await send('Page.navigate', { url: `${officialUrl}?type=goruck&country=JP` });
  await waitFor(() => visible('.event-table, .empty-state'), 'archive-only filters loaded');
  await view(3);
  await waitFor(() => evaluate(`location.pathname === '${BASE_PATH}calendar'`), 'leaving archive-only state');
  assert.equal(await evaluate("new URLSearchParams(location.search).has('type') || new URLSearchParams(location.search).has('event')"), false);
  assert.equal(await evaluate("new URLSearchParams(location.search).get('country')"), 'JP');
  await evaluate('history.back()');
  await waitFor(() => evaluate(`document.querySelector('.intel-workspace--archive #event-detail-title')?.textContent === ${JSON.stringify(officialEvent.title)}`), 'history restores archive-only deep link and hidden selection');
  assert.equal(await evaluate("new URLSearchParams(location.search).get('type')"), 'goruck');
  assert.equal(await visible('.detail-panel.is-open'), true, 'History restores the resource drawer');
  assert.deepEqual(errors, []);

  // Lightweight screen owners retain only the UI state that historically lived
  // in App. Heavy subtrees must still reset their component-local state.
  await send('Page.navigate', { url: `${pageUrl}archive` });
  await waitFor(() => visible('.archive-pagination select'), 'pagination baseline');
  assert.equal(await evaluate("document.querySelector('.archive-pagination select').value"), '1');
  assert.equal(await evaluate("document.querySelector('.archive-pagination__controls button:first-child').disabled"), true);
  const firstPageCity = await evaluate("document.querySelector('.event-row__place strong').textContent");
  await click('.archive-pagination__controls button:last-child');
  await waitFor(() => evaluate("document.querySelector('.archive-pagination select').value === '2' && document.querySelectorAll('.event-row').length === 60"), 'second page');
  const secondPageCity = await evaluate("document.querySelector('.event-row__place strong').textContent");
  assert.notEqual(secondPageCity, firstPageCity, 'Pagination replaces rows rather than appending them');
  await view(1);
  await waitFor(() => visible('.event-feed'), 'map feed owner');
  await click('.map-activity-button');
  await evaluate("[...document.querySelectorAll('.event-feed nav button')].find(button => button.textContent.trim() === 'APAC').click()");
  const apacRecent = events.filter(({ region, date, endDate }) => region === 'APAC' &&
    typeof date === 'string' && date < today && (endDate ?? date) < today)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 2);
  const apacUpcoming = events.filter(({ region, date }) => region === 'APAC' && typeof date === 'string' && date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.event-feed__rows > button')].map(button => button.dataset.eventId)"),
    apacRecent.map(({ id }) => id), "Region tabs filter past MDs");
  assert.equal(await evaluate("document.querySelector('.event-feed__upcoming-card')?.dataset.eventId"), apacUpcoming?.id,
    "Region tabs also filter the pinned upcoming MD");
  await view(2);
  await waitFor(() => evaluate("document.querySelector('.archive-pagination select')?.value === '2' && document.querySelectorAll('.event-row').length === 60"), 'pagination survives view switch');
  assert.equal(await evaluate("document.querySelector('.event-row__place strong').textContent"), secondPageCity);
  await click('.intel-filter-button');
  await click('.filter-console header button');
  await waitFor(() => evaluate("document.querySelector('.archive-pagination select')?.value === '1' && document.querySelectorAll('.event-row').length === 60"), 'filter reset resets pagination');
  assert.equal(await evaluate("document.querySelector('.event-row__place strong').textContent"), firstPageCity);
  await view(1);
  await waitFor(() => visible('.event-feed nav button.is-active'), 'feed region retained');
  assert.equal(await evaluate("document.querySelector('.event-feed nav button.is-active').textContent.trim()"), 'APAC');
  assert.equal(await visible('.event-feed.is-open'), false, 'Explicit non-map navigation closes the feed');
  await view(3);
  await waitFor(() => visible('.calendar-days'), 'calendar lifecycle baseline');
  const initialCalendarYear = await evaluate("document.querySelector('.calendar-period-control select').value");

  // Real wheel input must be cancellable; listener updates and StrictMode
  // remounts must not accumulate handlers or leave them on detached panels.
  const calendarPeriod = () => evaluate("[...document.querySelectorAll('.calendar-period-control select')].map(select => select.value)");
  const calendarYears = await evaluate("[...document.querySelector('.calendar-period-control select').options].map(option => option.value)");
  assert.ok(calendarYears.length > 1);
  await evaluate(`(() => {
    window.__calendarWheelEvents = [];
    document.addEventListener('wheel', (event) => {
      if (event.target.closest?.('.calendar-panel')) {
        window.__calendarWheelEvents.push({ cancelled: event.defaultPrevented, trusted: event.isTrusted });
      }
    }, { passive: true });
  })()`);
  async function calendarWheel(deltaY) {
    const before = await evaluate('window.__calendarWheelEvents.length');
    const point = await evaluate(`(() => {
      const panel = document.querySelector('.calendar-panel');
      panel.scrollIntoView({ block: 'start' });
      const rect = panel.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + 40 };
    })()`);
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY });
    await waitFor(() => evaluate(`window.__calendarWheelEvents.length > ${before}`), 'native calendar wheel event');
    const event = await evaluate('window.__calendarWheelEvents.at(-1)');
    assert.equal(event.trusted, true, 'CDP must deliver actual browser input');
    return event.cancelled;
  }
  async function wheelListeners(objectId) {
    const { listeners } = await send('DOMDebugger.getEventListeners', { objectId });
    return listeners.filter(({ type }) => type === 'wheel');
  }
  await setCalendarPeriod(initialCalendarYear, 6);
  const { result: panelObject } = await send('Runtime.evaluate', { expression: "document.querySelector('.calendar-panel')" });
  const listeners = await wheelListeners(panelObject.objectId);
  assert.equal(listeners.length, 1, 'Exactly one wheel listener is attached');
  assert.equal(listeners[0].passive, false, 'The month gesture can prevent default scrolling');
  assert.equal(await calendarWheel(5), false, 'Small deltas keep their native behavior');
  assert.deepEqual(await calendarPeriod(), [initialCalendarYear, '6']);
  assert.equal(await calendarWheel(-100), true, 'Handled wheel input prevents scrolling');
  await waitFor(() => evaluate("document.querySelectorAll('.calendar-period-control select')[1].value === '5'"), 'wheel selects previous month');
  await sleep(350);
  assert.deepEqual(await evaluate(`(() => {
    const panel = document.querySelector('.calendar-panel');
    return Array.from({ length: 3 }, () => {
      const event = new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true });
      panel.dispatchEvent(event);
      return event.defaultPrevented;
    });
  })()`), [true, true, true], 'A synchronous burst remains cancelled while locked');
  await waitFor(() => evaluate("document.querySelectorAll('.calendar-period-control select')[1].value === '6'"), 'one month per burst');
  await sleep(350);
  assert.deepEqual(await calendarPeriod(), [initialCalendarYear, '6'], 'The burst must not queue extra month changes');
  assert.equal(await calendarWheel(100), true);
  await waitFor(() => evaluate("document.querySelectorAll('.calendar-period-control select')[1].value === '7'"), 'wheel unlocks after 320ms');
  await sleep(350);
  await setCalendarPeriod(calendarYears.at(-1), 0);
  assert.equal(await calendarWheel(-100), false, 'Lower boundary does not consume the wheel');
  assert.deepEqual(await calendarPeriod(), [calendarYears.at(-1), '0']);
  await setCalendarPeriod(calendarYears[0], 11);
  assert.equal(await calendarWheel(100), false, 'Upper boundary does not consume the wheel');
  assert.deepEqual(await calendarPeriod(), [calendarYears[0], '11']);
  await setCalendarPeriod(calendarYears[0], 0);
  assert.equal(await calendarWheel(-100), true);
  await waitFor(() => evaluate(`document.querySelector('.calendar-period-control select').value === ${JSON.stringify(calendarYears[1])}`), 'wheel crosses the year boundary');
  assert.deepEqual(await calendarPeriod(), [calendarYears[1], '11']);
  assert.equal((await wheelListeners(panelObject.objectId)).length, 1, 'Period updates do not duplicate listeners');
  await view(2); await waitFor(() => visible('.event-row'), 'wheel panel unmounted');
  assert.equal((await wheelListeners(panelObject.objectId)).length, 0, 'Unmount removes the listener from the old panel');
  await send('Runtime.releaseObject', { objectId: panelObject.objectId });
  await view(3); await waitFor(() => visible('.calendar-days'), 'wheel panel remounted');
  const { result: remountedPanel } = await send('Runtime.evaluate', { expression: "document.querySelector('.calendar-panel')" });
  const remountedListeners = await wheelListeners(remountedPanel.objectId);
  assert.equal(remountedListeners.length, 1);
  assert.equal(remountedListeners[0].passive, false);
  await send('Runtime.releaseObject', { objectId: remountedPanel.objectId });
  assert.equal(await evaluate("document.querySelector('.calendar-period-control select').value"), initialCalendarYear);
  const wheelPassiveWarnings = browserLogs.filter(({ text }) => /preventDefault.*passive|passive.*preventDefault/i.test(text));
  assert.deepEqual(wheelPassiveWarnings, [], 'Browser must not report passive-listener interventions');

  await evaluate(`(() => {
    const year = document.querySelector('.calendar-period-control select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(year, year.options[year.options.length - 1].value);
    year.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(() => evaluate(`document.querySelector('.calendar-period-control select').value !== ${JSON.stringify(initialCalendarYear)}`), 'calendar older year');
  await view(2); await waitFor(() => visible('.event-row'), 'calendar unmounted');
  await view(3); await waitFor(() => visible('.calendar-days'), 'calendar remounted');
  assert.equal(await evaluate("document.querySelector('.calendar-period-control select').value"), initialCalendarYear, 'Calendar period resets on unmount');
  assert.equal(await evaluate("document.querySelector('.calendar-type-control button.is-active').getAttribute('aria-pressed')"), 'true');

  // Capture resource/path checks before intentional render failures.
  const resources = await evaluate("performance.getEntriesByType('resource').map(entry => entry.name)");
  const localResources = resources.map((name) => new URL(name)).filter((url) => url.origin === origin);
  assert.ok(localResources.some((url) => url.pathname === `${BASE_PATH}data/archive.json`));
  if (!dev) {
    for (const url of localResources) assert.ok(url.pathname.startsWith(BASE_PATH), `Resource escaped the mount: ${url.pathname}`);
  }
  // Real React boundary wiring, not source matching. Fixtures are intercepted
  // only inside this browser; no published JSON is changed.
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  corruptDetail = true;
  await send('Page.navigate', { url: `${pageUrl}archive` });
  await waitFor(() => visible('.event-row'), 'archive before intentional render failure');
  await click(`.event-row:nth-child(${firstMissionRow + 1})`);
  await waitFor(() => visible('.intel-workspace--archive .view-crash__actions'), 'archive render-error isolation');
  assert.equal(await visible('.intel-tabs'), true, 'Archive crash leaves navigation intact');
  await view(3); await waitFor(() => visible('.calendar-days'), 'another view survives archive render failure');
  corruptArchive = 'map';
  await send('Page.navigate', { url: pageUrl });
  await waitFor(() => visible('.intel-workspace--map .view-crash__actions'), 'map render-error isolation');
  corruptArchive = null;
  assert.equal(await visible('.intel-tabs'), true, 'Map crash leaves navigation intact');
  corruptArchive = 'app';
  await send('Page.navigate', { url: pageUrl });
  await waitFor(() => visible('.boot-screen--error[role="alert"]'), 'top-level render fallback');
  corruptArchive = null;
  assert.ok(await evaluate("document.querySelector('.boot-screen--error button')?.textContent.trim().length > 0"));
  // Reloading clean data must recover the root and keep the mobile default.
  await send('Page.navigate', { url: pageUrl });
  await waitFor(() => visible('.map-state--unavailable'), 'root recovery after render failure');
  assert.equal(await visible('.event-feed.is-open'), false, 'Fresh phone map stays unobstructed');
  await writeFile(join(artifacts, "results.json"), JSON.stringify({
    result: "pass", mode: workers ? "workers" : dev ? "development" : "production", pageUrl, exceptions: errors, cancelledInterceptions, labelReloadAborts, initialDataRequests,
    checks: ["map Worker", "rendered multilingual label pixels, rapid selections and label-only tile re-layout", "popup", "localized cities and language menu without map remount", "marker selection", "zoom controls", "localized legal footer and links", "mobile resize", "four views", "remount", "WebGL2 fallback", "pathname page/resource routing, Unicode filtered deep-link refresh and invalid route/ID normalization", "map A/B/root Back/Forward selection and drawer restoration", "main/official deep links in both completion orders", "new selection supersedes pending boot link", "search replace and country push", "history back/forward", "archive-only state cleanup", "cross-view detail cache", "deferred mission panel, geometry retry, cache reuse, stale detail refresh and zoom exit", "mission map retains geometry, camera and controls on language changes", "cached badges on reopen and stable chart slices across languages", "deferred map CSS and single-link navigation", "map stays mounted while first search loads, fails and retries", "pagination/feed/calendar lifetimes", "real calendar wheel cancellation, throttling, bounds and listener cleanup", "actual map/archive/root render-error isolation"],
    externalTiles: "synthetic multilingual vector tiles", glyphs: "local browser fonts", images: "blocked",
  }, null, 2));
  console.log(`Browser smoke passed. Artifacts: ${artifacts}`);
} catch (error) {
  const body = browser.connected() ? await evaluate("document.body.innerText").catch(String) : "";
  await writeFile(join(artifacts, "errors.json"), JSON.stringify({ message: String(error), errors, consoleMessages, browserLogs, body }, null, 2));
  console.error(`Browser smoke failed. Artifacts: ${artifacts}`);
  throw error;
} finally {
  for (const gate of heldData.values()) gate.release();
  try { await browser.close(); }
  finally {
    if (workerPreview) await workerPreview.stop();
    else server?.kill();
  }
}
