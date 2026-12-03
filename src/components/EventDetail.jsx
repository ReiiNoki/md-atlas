import { useEffect, useRef } from "react";
import {
  Clock3,
  ExternalLink,
  LoaderCircle,
  MapPin,
  Route,
  Star,
  Users,
  X,
} from "lucide-react";
import { ActivityTypeBadge } from "./ActivityTypeBadge";
import { EventTagBadges } from "./EventTagBadges";
import { MissionImage } from "./MissionImage";
import { StatusBadge } from "./StatusBadge";
import { useLanguage } from "../i18n.jsx";
import { eventMapLocation, eventMapTitle } from "../utils/eventMapLabel";
import { eventActivityType } from "../domain/activityTypes";
import { validCoordinates } from "../domain/geography/mapCenter.js";
import { hasMissionMap, missionMapLink, missionMapEntryLabel } from "../domain/missionMaps.js";
import { openMissionMapUrl } from "../utils/urlState.js";

function openMissionMap(event) {
  // Keep the link's native new-tab behavior and ordinary deep-link URL.
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  openMissionMapUrl(event.currentTarget.href);
}

const formatCoordinate = (value, positive, negative, fallback) => {
  if (typeof value !== "number") return fallback;
  return `${Math.abs(value).toFixed(2)}° ${value >= 0 ? positive : negative}`;
};

export function EventDetail({
  event,
  open,
  onClose,
  compact = false,
  loading = false,
  loadError = false,
  onRetryDetail,
}) {
  const { formatNumber, language, t } = useLanguage();
  const panelRef = useRef(null);
  const previousOpenRef = useRef(false);
  const restoreFocusRef = useRef(null);

  useEffect(() => {
    if (open && !previousOpenRef.current) {
      restoreFocusRef.current = document.activeElement;
      panelRef.current?.focus();
    } else if (!open && previousOpenRef.current) {
      const trigger = restoreFocusRef.current;
      if (trigger?.isConnected) trigger.focus();
      restoreFocusRef.current = null;
    }
    previousOpenRef.current = open;
  }, [open]);

  useEffect(
    () => () => {
      const trigger = restoreFocusRef.current;
      if (trigger?.isConnected) trigger.focus();
    },
    [],
  );

  useEffect(() => {
    if (!open) return undefined;
    const closeOnEscape = (keyboardEvent) => {
      if (keyboardEvent.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose, open]);

  if (!event) return null;
  const missions = event.missions ?? [];
  const coordinatesAvailable = validCoordinates(event.lng, event.lat);
  const mapTitle = eventMapTitle(event);
  const mixedTitle = /\p{Script=Han}/u.test(mapTitle) && /[A-Za-z]/.test(mapTitle);

  return (
    <aside
      ref={panelRef}
      tabIndex={-1}
      className={`detail-panel ${open ? "is-open" : ""}`}
      aria-label={t("eventDossier")}
      aria-labelledby="event-detail-title"
      aria-hidden={!open}
      inert={!open}
    >
      <div className="detail-panel__heading">
        <div className="detail-panel__identity">
          <span className="section-code">{compact ? t("selectedEvent") : t("eventDossier")}</span>
          <h2 id="event-detail-title" title={mapTitle}>
            {mixedTitle ? mapTitle.split(/(\p{Script=Han}+)/u).map((part, index) =>
              /\p{Script=Han}/u.test(part)
                ? <span className="detail-panel__han" key={index}>{part}</span>
                : part,
            ) : mapTitle}
          </h2>
          <p title={eventMapLocation(event, language)}>{eventMapLocation(event, language)}</p>
        </div>
        <div className="detail-actions">
          {event.url ? (
            <a
              className="icon-button detail-actions__banner"
              href={event.url}
              target="_blank"
              rel="noreferrer"
              aria-label={event.status === "scheduled" ? t("viewOfficialSchedule") : t("viewBanner")}
              title={event.status === "scheduled" ? t("viewOfficialSchedule") : t("viewBanner")}
            >
              {event.status === "scheduled" ? (
                <ExternalLink size={18} aria-hidden="true" />
              ) : (
                <img src={`${import.meta.env.BASE_URL}bannergress-logo.png`} alt="" aria-hidden="true" />
              )}
            </a>
          ) : (
            <span className="icon-button detail-actions__banner is-disabled" role="img" aria-label={t("bannerUnavailable")} title={t("bannerUnavailable")}>
              <img src={`${import.meta.env.BASE_URL}bannergress-logo.png`} alt="" aria-hidden="true" />
            </span>
          )}
          {coordinatesAvailable ? (
            <a
              className="icon-button detail-actions__map"
              href={`https://www.google.com/maps?q=${event.lat},${event.lng}`}
              target="_blank"
              rel="noreferrer"
              aria-label={t("openInMap")}
              title={t("openInMap")}
            >
              <MapPin size={18} strokeWidth={1.45} />
            </a>
          ) : null}
        </div>
        <button
          className="icon-button icon-button--quiet"
          type="button"
          aria-label={t("closeDetails")}
          title={t("closeDetails")}
          onClick={onClose}
        >
          <X size={19} strokeWidth={1.3} />
        </button>
      </div>

      <div className="detail-panel__body" key={event.id}>
      {hasMissionMap(event.id) ? <a className="command-button mission-map-entry" data-mission-map-entry href={missionMapLink(event.id, import.meta.env.BASE_URL)} onClick={openMissionMap}><Route size={16} />{missionMapEntryLabel(language)}</a> : null}
      <div className="detail-art">
        <MissionImage event={event} eager={open} retryable placeholderVariant="detail" />
        {event.picture ? (
          <a
            className="detail-art__open"
            href={event.picture}
            target="_blank"
            rel="noreferrer"
          >
            {t("viewOriginalImage")}
          </a>
        ) : null}
      </div>

      <dl className="event-facts">
        <div>
          <dt>{t("date")}</dt>
          <dd>{event.date ?? t("dateUnknown")}</dd>
        </div>
        <div>
          <dt>{t("region")}</dt>
          <dd>{event.region}</dd>
        </div>
        <div>
          <dt>{t("activityType")}</dt>
          <dd className="activity-badges">
            <ActivityTypeBadge type={eventActivityType(event)} />
            <EventTagBadges event={event} />
          </dd>
        </div>
        <div>
          <dt>{t("missionCount")}</dt>
          <dd>
            {event.missionCount != null
              ? formatNumber(event.missionCount)
              : t("unknownMissionCount")}
          </dd>
        </div>
        <div>
          <dt>{t("status")}</dt>
          <dd>
            <StatusBadge status={event.status} />
          </dd>
        </div>
        <div>
          <dt>{t("averageRating")}</dt>
          <dd className="fact-rating">
            <Star size={13} fill="currentColor" />
            {typeof event.averageRating === "number"
              ? `${event.averageRating.toFixed(1)}%`
              : t("noRating")}
          </dd>
        </div>
        <div>
          <dt>{t("completions")}</dt>
          <dd>{event.completions != null ? formatNumber(event.completions) : t("noRating")}</dd>
        </div>
        <div>
          <dt>{t("coordinates")}</dt>
          <dd className="event-facts__coordinates">
            <span>{formatCoordinate(event.lat, "N", "S", t("noRating"))},</span>{" "}
            <span>{formatCoordinate(event.lng, "E", "W", t("noRating"))}</span>
          </dd>
        </div>
      </dl>

      {!compact ? (
        <div className="mission-list" aria-busy={loading}>
          <div className="mission-list__header">
            <span>
              {t("missionListHeading", {
                count:
                  event.missionCount != null
                    ? formatNumber(event.missionCount)
                    : t("unknownMissionCount"),
              })}
            </span>
            <span>{t("rating")}</span>
          </div>
          {loading ? (
            <div className="detail-loading" role="status">
              <LoaderCircle size={18} /> {t("loadingMissions")}
            </div>
          ) : null}
          {loadError ? (
            <div className="detail-loading detail-loading--error" role="alert">
              <span>{t("missionDetailsLoadFailed")}</span>
              {onRetryDetail ? (
                <button className="command-button" type="button" onClick={onRetryDetail}>
                  {t("retry")}
                </button>
              ) : null}
            </div>
          ) : null}
          {!loading && !loadError && !missions.length ? (
            <div className="detail-loading">{t("missionDetailsPending")}</div>
          ) : null}
          {!loading && !loadError
            ? missions.map((mission) => {
                const MissionRow = mission.intelUrl ? "a" : "div";
                const linkProps = mission.intelUrl
                  ? { href: mission.intelUrl, target: "_blank", rel: "noreferrer" }
                  : {};
                return (
                  <MissionRow className="mission-row" {...linkProps} key={mission.id}>
                    <span className="mission-row__index">
                      {String(mission.index).padStart(2, "0")}
                    </span>
                    <span className="mission-row__main">
                      <strong title={mission.title}>{mission.title}</strong>
                      <small>
                        {mission.distanceText ? (
                          <>
                            <Route size={11} /> {mission.distanceText}
                          </>
                        ) : null}
                        {mission.timeText ? (
                          <>
                            <Clock3 size={11} /> {mission.timeText}
                          </>
                        ) : null}
                        {mission.completions != null ? (
                          <>
                            <Users size={11} /> {formatNumber(mission.completions)}
                          </>
                        ) : null}
                      </small>
                    </span>
                    <span className="mission-row__rating">
                      <Star size={11} fill="currentColor" />
                      {typeof mission.rating === "number" ? mission.rating.toFixed(1) : "—"}
                    </span>
                  </MissionRow>
                );
              })
            : null}
        </div>
      ) : null}
      </div>
    </aside>
  );
}
