import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useLanguage } from "../../i18n.jsx";
import { getMissionMap } from "../../domain/missionMaps.js";
import { MissionMapDetailMismatch, prepareMissionMap } from "../../domain/missionMapResource.js";
import { readStaticJson } from "../../data/staticJson.js";
import { useEventDetail } from "../../data/useEventDetail.jsx";
import { eventMapTitle } from "../../utils/eventMapLabel.js";
import { loadBannergressBadges } from "./bannergressBadges.js";
import { MapSelectionSummary } from "./MapSelectionSummary.jsx";
import { missionBounds, portalFeatures, routeFeatures, ROUTE_MIN_ZOOM } from "./missionRoutePreview.js";
import { BASEMAP_COORDINATES_CHANGED } from "./basemaps.js";

const labels = {
  zh: { title: "任务地图", note: "任务均为任意顺序；虚线仅为来源点序连线，不是必走顺序或步行导航。", incomplete: "虚线仅连接资料中相邻的已知点位，缺失处断开。不代表必走顺序或步行导航。", fit: "查看全部任务", hide: "隐藏路径", show: "显示路径", choose: "选择任务", all: "全部任务", loading: "正在加载任务图标与点位…", error: "任务图层加载失败", retry: "重试", zoom: "放大到城市后显示任务图标", icon: "原始图标暂不可用", intel: "在 Intel 查看", collapse: "收起面板", expand: "展开面板", close: "退出任务地图", missing: "个点位坐标缺失", pointList: "Portal 列表", unnamedPoint: "未命名点位" },
  en: { title: "Mission map", note: "All missions are any-order. Dashed lines follow published portal order, not required order or walking directions.", incomplete: "Dashed lines connect adjacent recorded points and break at missing coordinates. Not required order or walking directions.", fit: "Fit all missions", hide: "Hide paths", show: "Show paths", choose: "Choose mission", all: "All missions", loading: "Loading mission icons and portals…", error: "Mission layer could not load", retry: "Retry", zoom: "Zoom into the city to see mission icons", icon: "Original icon unavailable", intel: "Open in Intel", collapse: "Collapse panel", expand: "Expand panel", close: "Exit mission map", missing: "point coordinates missing", pointList: "Portal list", unnamedPoint: "Unnamed point" },
  ja: { title: "ミッション地図", note: "すべてのミッションは順不同。破線は公開地点順の模式線で、必須順序や徒歩案内ではありません。", incomplete: "破線は記録上の隣接地点を結び、座標が欠落した箇所では途切れます。必須順序や徒歩案内ではありません。", fit: "全ミッションを表示", hide: "線を隠す", show: "線を表示", choose: "ミッションを選択", all: "全ミッション", loading: "ミッションを読み込み中…", error: "読み込みに失敗しました", retry: "再試行", zoom: "都市まで拡大するとアイコンを表示", icon: "元の画像なし", intel: "Intel で開く", collapse: "パネルを畳む", expand: "パネルを開く", close: "ミッション地図を終了", missing: "地点の座標が欠落", pointList: "ポータル一覧", unnamedPoint: "名称不明の地点" },
};

const PORTAL_LAYER = "preview-selected-portals";
const PATH_LAYER = "preview-paths";
const SELECTABLE_LAYERS = [PORTAL_LAYER, PATH_LAYER];
const MISSION_MAP_FIT = { missionMapFit: true };
const pointName = (title, fallback) => typeof title === "string" && title.trim() ? title.trim() : fallback;

export function MissionRoutePreview({ map, event, onClose, onZoomExit, projectPoint }) {
  const { language } = useLanguage();
  const text = labels[language];
  const { id: eventId } = event;
  const config = useMemo(() => getMissionMap(eventId), [eventId]);
  const detail = useEventDetail(event);
  const eventTitle = eventMapTitle(event);
  const heading = `${eventTitle} · ${text.title}`;
  const [payload, setPayload] = useState(null);
  const [selected, setSelected] = useState(null);
  const [shown, setShown] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const [geometry, setGeometry] = useState(null);
  const [geometryError, setGeometryError] = useState(false);
  const [layerError, setLayerError] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const actions = useRef(null);
  const panel = useRef(null);
  const mapText = useRef(text);

  useEffect(() => {
    // MapLibre-owned DOM changes language in place; geometry and camera stay put.
    mapText.current = text;
    actions.current?.localize();
  }, [text]);

  useEffect(() => {
    const controller = new AbortController();
    let current = true;
    setGeometry(null);
    setGeometryError(false);
    readStaticJson(config.asset, controller.signal, { cache: attempt ? "reload" : undefined }).then((data) => {
      if (!data || typeof data !== "object") throw new Error("Invalid mission geometry");
      if (current) setGeometry(data);
    }).catch((error) => {
      if (current && error.name !== "AbortError") setGeometryError(true);
    });
    return () => { current = false; controller.abort(); };
  }, [config.asset, attempt]);

  useEffect(() => {
    let zoomStart = map.getZoom();
    const startZoom = () => { zoomStart = map.getZoom(); };
    const endZoom = (e) => {
      const zoom = map.getZoom();
      if (!e.missionMapFit && zoom <= ROUTE_MIN_ZOOM - 1 && zoom < zoomStart) onZoomExit(true);
    };
    map.on("zoomstart", startZoom);
    map.on("zoomend", endZoom);
    return () => {
      map.off("zoomstart", startZoom);
      map.off("zoomend", endZoom);
    };
  }, [map, onZoomExit]);

  useEffect(() => {
    setPayload(null); setLayerError(null); setSelected(null); setShown(true); setCollapsed(false);
    if (!geometry || !detail.data) return undefined;
    const controller = new AbortController();
    const markers = [];
    const activityVisibility = [];
    let alive = true, clickFeature, hoverPortal, updateZoom, reproject, frame, portalPopup, activePoint;
    let hoveringPortal = false;
    const clearPortal = () => {
      portalPopup?.remove();
      activePoint = null;
      if (hoveringPortal) map.getCanvas().style.cursor = "";
      hoveringPortal = false;
    };
    const showPortal = (feature, lngLat) => {
      const [lng, lat] = feature.geometry.coordinates;
      const displayLng = lng + 360 * Math.round((lngLat.lng - lng) / 360);
      const title = feature.properties.title;
      const key = JSON.stringify([displayLng, lat, title]);
      if (key === activePoint?.key && portalPopup?.isOpen()) return;
      portalPopup ??= new maplibregl.Popup({ closeButton: false, offset: 10, className: "mission-route-point-popup" });
      portalPopup.setLngLat([displayLng, lat]).setText(pointName(title, mapText.current.unnamedPoint));
      if (!portalPopup.isOpen()) portalPopup.addTo(map);
      activePoint = { key, title };
    };
    const padding = () => {
      const box = map.getContainer().getBoundingClientRect();
      const rect = panel.current?.getBoundingClientRect();
      return box.width > 760 ? { top: 65, bottom: 65, left: (rect?.right ?? box.left + 400) - box.left + 25, right: 85 }
        : { top: Math.min((rect?.bottom ?? box.top + 200) - box.top + 24, box.height - 120), bottom: 55, left: 40, right: 55 };
    };
    const install = () => {
      try {
        const missions = prepareMissionMap(eventId, config.geometry, geometry, detail.data);
        for (const layer of ["mission-points", "mission-selected"]) {
          if (map.getLayer(layer)) {
            activityVisibility.push([layer, map.getLayoutProperty(layer, "visibility") ?? "visible"]);
            map.setLayoutProperty(layer, "visibility", "none");
          }
        }
        const attribution = config.sources.filter(({ required }) => required).map(({ label, url }) => {
          const link = document.createElement("a");
          link.href = url;
          if (link.protocol !== "https:") return "";
          link.target = "_blank";
          link.rel = "noreferrer";
          link.textContent = label;
          return link.outerHTML;
        }).filter(Boolean).join(" · ");
        map.addSource("preview-routes", { type: "geojson", data: routeFeatures(missions, projectPoint), ...(attribution ? { attribution } : {}) });
        map.addSource("preview-portals", { type: "geojson", data: portalFeatures(missions, projectPoint) });
        map.addLayer({ id: PATH_LAYER, type: "line", source: "preview-routes", minzoom: ROUTE_MIN_ZOOM,
          paint: { "line-color": "#42d6df", "line-width": 1.5, "line-opacity": 0.55, "line-dasharray": [2, 2] } });
        map.addLayer({ id: PORTAL_LAYER, type: "circle", source: "preview-portals", minzoom: ROUTE_MIN_ZOOM,
          filter: ["==", ["get", "id"], ""], paint: { "circle-radius": 5, "circle-color": "#ffd600", "circle-stroke-color": "#061923", "circle-stroke-width": 2 } });
        const choose = (id, fly = false) => {
          clearPortal();
          const mission = missions.find((m) => m.id === id);
          setSelected(mission ?? null);
          map.setPaintProperty(PATH_LAYER, "line-color", ["case", ["==", ["get", "id"], id], "#ffd600", "#42d6df"]);
          map.setPaintProperty(PATH_LAYER, "line-opacity", id ? ["case", ["==", ["get", "id"], id], 1, 0.2] : 0.55);
          map.setPaintProperty(PATH_LAYER, "line-width", id ? ["case", ["==", ["get", "id"], id], 2.5, 1.5] : 1.5);
          map.setFilter(PORTAL_LAYER, ["==", ["get", "id"], id]);
          markers.forEach(({ mission, element, marker }) => {
            const active = mission.id === id;
            element.classList.toggle("is-selected", active);
            element.setAttribute("aria-pressed", String(active));
            // Leave the first Portal exposed underneath its mission badge.
            marker.setOffset(active ? [0, -30] : [0, 0]);
          });
          if (fly && mission?.points.length) {
            if (map.getContainer().clientWidth <= 760) {
              if (panel.current?.contains(document.activeElement)) panel.current.querySelector(".mission-route-preview__toggle")?.focus();
              setCollapsed(true);
            }
            map.fitBounds(missionBounds([mission], projectPoint), { padding: padding(), maxZoom: 15.5, duration: 500 }, MISSION_MAP_FIT);
          }
        };
        const updateBadgeTitle = ({ element, mission }) => {
          const title = `${mission.index}. ${mission.title}`;
          element.title = element.firstElementChild ? title : `${title} — ${mapText.current.icon}`;
        };
        const renderBadge = (badge, icon) => {
          const { element } = badge;
          const showPlaceholder = () => { element.textContent = "◇"; updateBadgeTitle(badge); };
          if (!icon) { showPlaceholder(); return; }
          const image = document.createElement("img");
          image.alt = ""; image.width = 40; image.height = 40; image.referrerPolicy = "no-referrer";
          image.addEventListener("error", () => {
            if (alive && image.parentNode === element) showPlaceholder();
          }, { once: true });
          element.replaceChildren(image);
          updateBadgeTitle(badge);
          image.src = icon;
        };
        for (const mission of missions.filter((m) => m.points.length)) {
          const element = document.createElement("button"); element.type = "button"; element.className = "mission-route-icon";
          element.setAttribute("aria-label", mission.title); element.setAttribute("aria-pressed", "false"); element.dataset.missionId = mission.id;
          element.addEventListener("click", (e) => { e.stopPropagation(); choose(mission.id, true); });
          const marker = new maplibregl.Marker({ element }).setLngLat(projectPoint(mission.points[0])).addTo(map);
          const badge = { marker, element, mission };
          renderBadge(badge, mission.icon);
          markers.push(badge);
        }
        reproject = () => {
          clearPortal();
          map.getSource("preview-routes").setData(routeFeatures(missions, projectPoint));
          map.getSource("preview-portals").setData(portalFeatures(missions, projectPoint));
          for (const { marker, mission } of markers) marker.setLngLat(projectPoint(mission.points[0]));
        };
        map.on(BASEMAP_COORDINATES_CHANGED, reproject);
        updateZoom = () => {
          const hidden = map.getZoom() < ROUTE_MIN_ZOOM;
          if (hidden) clearPortal();
          markers.forEach(({ element }) => { element.hidden = hidden; });
        };
        map.on("zoom", updateZoom); updateZoom();
        hoverPortal = (e) => {
          const portal = e.features?.[0];
          if (!portal) return;
          hoveringPortal = true;
          map.getCanvas().style.cursor = "pointer";
          showPortal(portal, e.lngLat);
        };
        clickFeature = (e) => {
          const portal = e.features?.find((feature) => feature.layer.id === PORTAL_LAYER);
          if (portal) { showPortal(portal, e.lngLat); return; }
          const id = e.features?.[0]?.properties?.id;
          if (id) choose(id, true);
        };
        map.on("mousemove", PORTAL_LAYER, hoverPortal);
        map.on("mouseleave", PORTAL_LAYER, clearPortal);
        map.on("click", SELECTABLE_LAYERS, clickFeature);
        const fit = () => { choose(""); map.fitBounds(missionBounds(missions, projectPoint), { padding: padding(), maxZoom: 12.5, duration: 600 }, MISSION_MAP_FIT); };
        actions.current = { fit, choose, toggle: (visible) => {
          if (!visible) clearPortal();
          for (const layer of SELECTABLE_LAYERS) map.setLayoutProperty(layer, "visibility", visible ? "visible" : "none");
        }, localize: () => {
          markers.forEach(updateBadgeTitle);
          if (activePoint && portalPopup?.isOpen()) {
            portalPopup.setText(pointName(activePoint.title, mapText.current.unnamedPoint));
          }
        } };
        setPayload(missions);
        frame = requestAnimationFrame(() => { if (alive) fit(); });
        const missing = new Set(missions.filter((mission) => !mission.icon).map(({ id }) => id));
        if (missing.size) {
          // Badges are optional: leave geometry and controls usable if the API is unavailable.
          void loadBannergressBadges(eventId, missing, controller.signal).then((badges) => {
            if (!alive || !badges.size) return;
            for (const badge of markers) {
              const icon = badges.get(badge.mission.id);
              if (icon) renderBadge(badge, icon);
            }
          }).catch(() => { /* Preserve placeholders on network failure or cancellation. */ });
        }
      } catch (error) { setLayerError(error instanceof MissionMapDetailMismatch ? "detail-mismatch" : "layer"); }
    };
    install();
    return () => {
      alive = false; controller.abort(); cancelAnimationFrame(frame); actions.current = null;
      if (updateZoom) map.off("zoom", updateZoom);
      if (reproject) map.off(BASEMAP_COORDINATES_CHANGED, reproject);
      if (clickFeature) map.off("click", SELECTABLE_LAYERS, clickFeature);
      if (hoverPortal) {
        map.off("mousemove", PORTAL_LAYER, hoverPortal);
        map.off("mouseleave", PORTAL_LAYER, clearPortal);
      }
      clearPortal();
      markers.forEach(({ marker }) => marker.remove());
      if (map.getStyle()) {
        for (const [layer, visibility] of activityVisibility) if (map.getLayer(layer)) map.setLayoutProperty(layer, "visibility", visibility);
        for (const id of SELECTABLE_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
        for (const id of ["preview-portals", "preview-routes"]) if (map.getSource(id)) map.removeSource(id);
      }
    };
  }, [map, eventId, config, geometry, detail.data, projectPoint]);

  const error = geometryError || layerError || detail.status === "error";
  const retry = () => {
    if (layerError === "detail-mismatch") detail.refresh();
    else if (detail.status === "error") detail.retry();
    if (geometryError || layerError) setAttempt((value) => value + 1);
  };
  const select = (id) => { actions.current?.choose(id, true); if (!id) actions.current?.fit(); };
  return <section ref={panel} className="mission-route-preview" aria-label={heading} data-event-id={eventId} data-paths-shown={shown} data-selected-mission={selected?.id ?? ""}>
    <header className="selection-strip">
      <button type="button" className="mission-route-preview__toggle" aria-expanded={!collapsed} aria-controls="mission-map-options" title={collapsed ? text.expand : text.collapse} onClick={() => setCollapsed((value) => !value)}>
        <MapSelectionSummary event={event} />
        {collapsed ? <ChevronDown size={17} aria-hidden="true" /> : <ChevronUp size={17} aria-hidden="true" />}
      </button>
      <button type="button" className="mission-route-preview__close" onClick={onClose} aria-label={text.close} title={text.close}><X size={17} /></button>
    </header>
    <div id="mission-map-options" className="mission-route-preview__body" hidden={collapsed}>
      <strong className="mission-route-preview__subtitle">{text.title}</strong>
      <p className="mission-route-preview__note">{config.geometry === "published-any-order" ? text.note : text.incomplete}</p>
      {error ? <div role="alert">{text.error} <button type="button" onClick={retry}>{text.retry}</button></div> : !payload ? <p role="status">{text.loading}</p> : <>
        <div className="mission-route-preview__actions">
          <button onClick={() => actions.current?.fit()}>{text.fit}</button>
          <button aria-pressed={shown} onClick={() => { actions.current?.toggle(!shown); setShown(!shown); }}>{shown ? text.hide : text.show}</button>
        </div>
        <label><span>{text.choose}</span><select value={selected?.id ?? ""} onChange={(e) => select(e.target.value)}>
          <option value="">{text.all}</option>{payload.map((m) => <option key={m.id} value={m.id}>{m.index}. {m.title}</option>)}
        </select></label>
        {selected ? <div className="mission-route-preview__selection"><b>{selected.title}</b><span>{selected.rating?.toFixed(1) ?? "—"}% · {selected.distanceMeters ?? "—"} m</span>{selected.missingPoints ? <span>{selected.missingPoints} {text.missing}</span> : null}<a href={selected.intelUrl} target="_blank" rel="noreferrer">{text.intel}</a>{selected.points.length ? <><strong>{text.pointList}</strong><ul className="mission-route-preview__portals" aria-label={text.pointList}>{selected.portalNames.map((name, index) => <li key={index}>{pointName(name, text.unnamedPoint)}</li>)}</ul></> : null}</div> : <small>{text.zoom}</small>}
      </>}
    </div>
  </section>;
}
