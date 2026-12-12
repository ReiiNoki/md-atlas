import { fromGcj02, isMainlandPosition, toGcj02 } from "./basemapCoordinates.js";

export const DEFAULT_BASEMAP = "intel";
export const BASEMAP_SOURCE = "atlas-basemap-raster";
export const BASEMAP_COORDINATES_CHANGED = "atlas:basemap-coordinates";
const preferredKey = "md-atlas-basemap";
const credit = (name, url) => `&copy; <a href="${url}">${name}</a>`;

// Same keyless street tiles as bannergress-map-selector. They are informal
// endpoints; let the browser request them directly and honor its CORS rules.
export const BASEMAPS = {
  [DEFAULT_BASEMAP]: { label: "OpenFreeMap" },
  google: {
    label: "Google Maps",
    tiles: ["https://mt0.google.com/vt/lyrs=m&x={x}&y={y}&z={z}"],
    attribution: credit("Google Maps", "https://www.google.com/maps"),
  },
  amap: {
    label: "mapProviderAmap", mainlandOnly: true,
    tiles: ["https://wprd01.is.autonavi.com/appmaptile?style=7&x={x}&y={y}&z={z}&lang=zh_cn"],
    attribution: credit("高德地图", "https://www.amap.com/"),
  },
  tencent: {
    label: "mapProviderTencent", mainlandOnly: true, scheme: "tms",
    tiles: ["https://rt0.map.gtimg.com/realtimerender?z={z}&x={x}&y={y}&type=vector&style=0"],
    attribution: credit("腾讯地图", "https://map.qq.com/"),
  },
};

export function readBasemapPreference() {
  try {
    const id = localStorage.getItem(preferredKey);
    if (Object.hasOwn(BASEMAPS, id)) return id;
  } catch { /* Storage can be disabled. */ }
  return DEFAULT_BASEMAP;
}

export function storeBasemapPreference(id) {
  try { localStorage.setItem(preferredKey, id); } catch { /* Keep the in-memory selection. */ }
}

export function effectiveBasemap(preferred, center, zoom) {
  const provider = BASEMAPS[preferred];
  if (!provider || (provider.mainlandOnly && (zoom < 2 || !isMainlandPosition(center)))) return DEFAULT_BASEMAP;
  return preferred;
}

export function rasterBasemapSource(id) {
  const { tiles, attribution, scheme = "xyz" } = BASEMAPS[id];
  return { type: "raster", tiles, attribution, scheme, tileSize: 256, maxzoom: 18 };
}

export function attachBasemapSwitcher(map, intelLayers, onChange) {
  let preferred = DEFAULT_BASEMAP, active = DEFAULT_BASEMAP, failed = null;
  let timer, source, onData, previousReason = null;
  let switching = false;

  const clearRaster = () => {
    window.clearTimeout(timer);
    if (!source) return;
    source.off("data", onData);
    map.removeLayer(BASEMAP_SOURCE);
    map.removeSource(BASEMAP_SOURCE);
    source = null;
  };
  const sync = () => {
    if (switching) return;
    const position = map.getCenter().toArray();
    const center = active === DEFAULT_BASEMAP ? position : fromGcj02(position);
    const target = failed === preferred ? DEFAULT_BASEMAP : effectiveBasemap(preferred, center, map.getZoom());
    const reason = failed === preferred ? "mapBasemapFailed" : target !== preferred ? "mapBasemapOutsideCoverage" : null;
    if (target === active && reason === previousReason) return;
    previousReason = reason;
    if (target !== active) {
      switching = true;
      const frameChanged = (active === DEFAULT_BASEMAP) !== (target === DEFAULT_BASEMAP);
      clearRaster();
      active = target;
      const raster = active !== DEFAULT_BASEMAP;
      for (const id of intelLayers) map.setLayoutProperty(id, "visibility", raster ? "none" : "visible");
      if (raster) {
        map.addSource(BASEMAP_SOURCE, rasterBasemapSource(active));
        map.addLayer({ id: BASEMAP_SOURCE, type: "raster", source: BASEMAP_SOURCE,
          paint: { "raster-fade-duration": 0 } }, "mission-points");
        source = map.getSource(BASEMAP_SOURCE);
        // Missing/blocked tiles can be silent (e.g. MapLibre skips 404s).
        // If no tile can load, restore OpenFreeMap instead of a blank map.
        onData = (event) => { if (event.tile) window.clearTimeout(timer); };
        source.on("data", onData);
        timer = window.setTimeout(() => { failed = active; sync(); }, 12_000);
      }
      if (frameChanged) {
        const next = raster ? toGcj02(center) : center;
        if (next.some((coordinate, i) => Math.abs(coordinate - position[i]) > 1e-9)) map.jumpTo({ center: next });
        map.fire(BASEMAP_COORDINATES_CHANGED);
      }
      switching = false;
    }
    onChange(active, reason);
  };
  map.on("moveend", sync);
  return {
    project(point) { return active === DEFAULT_BASEMAP ? point : toGcj02(point); },
    select(id) { preferred = id; failed = null; sync(); },
    destroy() { map.off("moveend", sync); clearRaster(); },
  };
}
