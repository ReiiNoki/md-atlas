import { useCallback, useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import mapWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { Layers, LocateFixed, Minus, Plus } from "lucide-react";
import { applyMapLanguage, createIntelMapStyle, intelMapStyle } from "./intelMapStyle";
import { attachBasemapSwitcher, BASEMAP_COORDINATES_CHANGED, BASEMAPS, DEFAULT_BASEMAP, readBasemapPreference, storeBasemapPreference } from "./basemaps.js";
import { useLanguage } from "../../i18n.jsx";
import { eventMapLocation, eventMapTitle } from "../../utils/eventMapLabel";
import { RetryableLazyView } from "../../shared/ui/RetryableLazyView";
import { hasMissionMap, missionMapLink } from "../../domain/missionMaps.js";
import { openMissionMapUrl } from "../../utils/urlState.js";
import { eventDisplayPosition } from "./eventDisplayPosition.js";
import { validCoordinates } from "../../domain/geography/mapCenter.js";

// MapLibre 6 ships its worker separately; let Vite bundle its imports and
// resolve the URL for both root and subdirectory deployments.
maplibregl.setWorkerUrl(mapWorkerUrl);

const loadMissionPanel = () => import("./MissionRoutePreview.jsx")
  .then(({ MissionRoutePreview }) => ({ default: MissionRoutePreview }));

function MissionMapPanel({ map, event, closeMissionMap, projectPoint }) {
  const [epoch, setEpoch] = useState(0);
  return (
    <div className="mission-map-panel">
      <RetryableLazyView load={loadMissionPanel} epoch={epoch}
        onRetry={() => setEpoch((value) => value + 1)}
        render={(Panel) => <Panel map={map} event={event} onClose={() => closeMissionMap()} onZoomExit={closeMissionMap} projectPoint={projectPoint} />}
      />
    </div>
  );
}

function toGeoJson(events, selectedId, projectPoint) {
  return {
    type: "FeatureCollection",
    features: events
      .filter(({ lng, lat }) => validCoordinates(lng, lat))
      .map((event) => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: projectPoint(eventDisplayPosition(event)) },
        properties: {
          id: event.id,
          title: event.title,
          city: event.city,
          country: event.country,
          countryCode: event.countryCode,
          address: event.address ?? "",
          date: event.date ?? "—",
          selected: event.id === selectedId,
        },
      })),
  };
}

function createPopupContent(properties, language) {
  const content = document.createElement("div");
  content.className = "mission-map-popup__body";
  const title = document.createElement("strong");
  const meta = document.createElement("span");
  title.textContent = eventMapTitle(properties);
  title.title = eventMapTitle(properties);
  meta.textContent = `${eventMapLocation(properties, language)} / ${properties.date}`;
  content.append(title, meta);
  return content;
}

function addEventLayers(map, events, selectedId, projectPoint) {
  map.addSource("mission-days", {
    type: "geojson",
    data: toGeoJson(events, selectedId, projectPoint),
  });

  map.addLayer({
    id: "mission-points",
    type: "circle",
    source: "mission-days",
    filter: ["!=", ["get", "selected"], true],
    paint: {
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 2, 2.4, 8, 4.2, 14, 6],
      "circle-color": "#42d6df",
      "circle-opacity": 0.78,
      "circle-stroke-color": "#193b41",
      "circle-stroke-width": 1,
    },
  });

  map.addLayer({
    id: "mission-selected",
    type: "circle",
    source: "mission-days",
    filter: ["==", ["get", "selected"], true],
    paint: {
      "circle-radius": 8,
      "circle-color": "#f2c14e",
      "circle-opacity": 0.38,
      "circle-stroke-color": "#f2c14e",
      "circle-stroke-width": 2,
    },
  });
}

export function MissionMap({ events, selectedEvent, onSelect, missionMapId, onExitMissionMap, onCloseDetail }) {
  const { language, t } = useLanguage();
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const popupRef = useRef(null);
  const popupPropertiesRef = useRef(null);
  const languageRef = useRef(language);
  const eventsRef = useRef(events);
  const selectedRef = useRef(selectedEvent);
  const onSelectRef = useRef(onSelect);
  const [mapState, setMapState] = useState("loading");
  const [readyMap, setReadyMap] = useState(null);
  const [preferredBasemap, setPreferredBasemap] = useState(readBasemapPreference);
  const preferredRef = useRef(preferredBasemap);
  const basemap = useRef(null);
  const [{ active, reason }, setBasemapStatus] = useState({ active: DEFAULT_BASEMAP, reason: null });
  const projectPoint = useCallback((point) => basemap.current?.project(point) ?? point, []);
  const selectBasemap = (id) => {
    if (!Object.hasOwn(BASEMAPS, id)) return;
    preferredRef.current = id;
    setPreferredBasemap(id);
    storeBasemapPreference(id);
    basemap.current?.select(id);
  };
  const basemapLabel = (id) => t(BASEMAPS[id].label);
  const preserveCamera = useRef(false);
  const closeMissionMap = useCallback((fromZoom = false) => {
    if (fromZoom) {
      preserveCamera.current = true;
      onCloseDetail();
    }
    onExitMissionMap(fromZoom);
  }, [onCloseDetail, onExitMissionMap]);

  useEffect(() => {
    eventsRef.current = events;
    selectedRef.current = selectedEvent;
    onSelectRef.current = onSelect;
  }, [events, onSelect, selectedEvent]);

  useEffect(() => {
    languageRef.current = language;
    if (mapRef.current) applyMapLanguage(mapRef.current, language);
    if (popupRef.current && popupPropertiesRef.current) {
      popupRef.current.setDOMContent(createPopupContent(popupPropertiesRef.current, language));
    }
  }, [language]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    let map;
    try {
      // MapLibre 6 requires WebGL2. Check before construction: an unsupported
      // GPU can leave a partially initialized Map that cannot be safely used.
      const probe = document.createElement("canvas").getContext("webgl2");
      if (!probe) {
        setMapState("unavailable");
        return undefined;
      }
      probe.getExtension("WEBGL_lose_context")?.loseContext();
      map = new maplibregl.Map({
        container: containerRef.current,
        style: createIntelMapStyle(languageRef.current),
        center: [55, 38],
        zoom: 3,
        minZoom: 2,
        maxZoom: 17,
        // Commit newly shaped labels in their first frame instead of keeping
        // the previous language through incremental placement and fading.
        fadeDuration: 0,
        attributionControl: false,
      });
    } catch {
      setMapState("unavailable");
      return undefined;
    }

    map.addControl(new maplibregl.AttributionControl({ compact: false }), "bottom-right");
    mapRef.current = map;
    // Search/filter rows can resize the workspace without a window resize.
    const resizeObserver = new ResizeObserver(() => map.resize());
    resizeObserver.observe(containerRef.current);

    const openPopup = (event) => {
      map.getCanvas().style.cursor = "pointer";
      const feature = event.features?.[0];
      if (!feature) return;

      popupPropertiesRef.current = feature.properties;
      popupRef.current?.remove();
      popupRef.current = new maplibregl.Popup({
        closeButton: false,
        closeOnClick: false,
        offset: 9,
      })
        .setLngLat(feature.geometry.coordinates)
        .setDOMContent(createPopupContent(feature.properties, languageRef.current))
        .addTo(map);
    };

    const closePopup = () => {
      map.getCanvas().style.cursor = "";
      popupRef.current?.remove();
      popupRef.current = null;
      popupPropertiesRef.current = null;
    };

    const selectPoint = (event) => {
      const id = event.features?.[0]?.properties?.id;
      if (!id) return;
      if (hasMissionMap(id)) {
        closePopup();
        openMissionMapUrl(missionMapLink(id, import.meta.env.BASE_URL, window.location.search));
      } else onSelectRef.current(id);
    };

    let loaded = false;
    const loadTimeout = window.setTimeout(() => setMapState("error"), 15_000);
    map.on("error", () => {
      if (!loaded && !map.loaded()) setMapState("error");
    });

    map.on("load", () => {
      loaded = true;
      window.clearTimeout(loadTimeout);
      setMapState("ready");
      setReadyMap(map);
      applyMapLanguage(map, languageRef.current);
      addEventLayers(map, eventsRef.current, selectedRef.current?.id, projectPoint);
      map.on(BASEMAP_COORDINATES_CHANGED, () => {
        closePopup();
        map.getSource("mission-days").setData(toGeoJson(eventsRef.current, selectedRef.current?.id, projectPoint));
      });
      basemap.current = attachBasemapSwitcher(map, intelMapStyle.layers.filter(({ source }) => source).map(({ id }) => id),
        (active, reason) => setBasemapStatus({ active, reason }));
      basemap.current.select(preferredRef.current);
      ["mission-points", "mission-selected"].forEach((layer) => {
        map.on("mouseenter", layer, openPopup);
        map.on("mouseleave", layer, closePopup);
      });
      map.on("click", ["mission-selected", "mission-points"], selectPoint);

      const selected = selectedRef.current;
      if (validCoordinates(selected?.lng, selected?.lat)) {
        map.flyTo({
          center: projectPoint(eventDisplayPosition(selected)),
          zoom: Math.max(map.getZoom(), 4),
          duration: 800,
        });
      }
    });

    return () => {
      resizeObserver.disconnect();
      window.clearTimeout(loadTimeout);
      popupRef.current?.remove();
      popupRef.current = null;
      popupPropertiesRef.current = null;
      basemap.current?.destroy();
      basemap.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [projectPoint]);

  useEffect(() => {
    const map = mapRef.current;
    const source = map?.getSource("mission-days");
    if (source) source.setData(toGeoJson(events, selectedEvent?.id, projectPoint));
  }, [events, projectPoint, selectedEvent?.id]);

  const selectedId = selectedEvent?.id;
  const [cameraLng, cameraLat] = selectedEvent ? eventDisplayPosition(selectedEvent) : [];
  useEffect(() => {
    const map = mapRef.current;
    if (preserveCamera.current || !map || !selectedId || !validCoordinates(cameraLng, cameraLat)) return;

    map.flyTo({
      center: projectPoint([cameraLng, cameraLat]),
      zoom: Math.max(map.getZoom(), 4),
      duration: 800,
    });
  }, [selectedId, cameraLng, cameraLat, projectPoint]);

  useEffect(() => { preserveCamera.current = false; }, [missionMapId]);

  const locate = () => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      mapRef.current?.flyTo({
        center: projectPoint([coords.longitude, coords.latitude]),
        zoom: 7,
        duration: 800,
      });
    });
  };

  return (
    <div className="mission-map" data-basemap={active}>
      {missionMapId && readyMap && selectedEvent?.id === missionMapId ? <MissionMapPanel key={missionMapId} map={readyMap} event={selectedEvent} closeMissionMap={closeMissionMap} projectPoint={projectPoint} /> : null}
      <div className="mission-map__canvas" ref={containerRef} />
      {mapState !== "ready" ? (
        <div className={`map-state map-state--${mapState}`} role={mapState === "loading" ? "status" : "alert"}>
          {mapState === "unavailable"
            ? t("mapUnavailable")
            : mapState === "error"
              ? t("mapTilesFailed")
              : t("loadingMapTiles")}
        </div>
      ) : null}
      <div className="map-control-dock" onDoubleClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          aria-label={t("zoomInMap")}
          title={t("zoomInMap")}
          onClick={() => mapRef.current?.zoomIn()}
        >
          <Plus size={21} />
        </button>
        <button
          type="button"
          aria-label={t("zoomOutMap")}
          title={t("zoomOutMap")}
          onClick={() => mapRef.current?.zoomOut()}
        >
          <Minus size={21} />
        </button>
        <button
          type="button"
          aria-label={t("locateCurrentPosition")}
          title={t("locateCurrentPosition")}
          onClick={locate}
        >
          <LocateFixed size={20} strokeWidth={1.35} />
        </button>
        <label className="map-basemap-switch" title={`${t("mapBasemap")}: ${basemapLabel(preferredBasemap)}`}>
          <Layers size={20} strokeWidth={1.35} aria-hidden="true" />
          <select aria-label={t("mapBasemap")} value={preferredBasemap} onChange={(event) => selectBasemap(event.target.value)}>
            {Object.keys(BASEMAPS).map((id) => <option key={id} value={id}>{basemapLabel(id)}</option>)}
          </select>
        </label>
        {reason ? <span className="map-basemap-note" role="status">{t(reason)}</span> : null}
      </div>
    </div>
  );
}
