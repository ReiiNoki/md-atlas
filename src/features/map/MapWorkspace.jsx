import { lazy, Suspense, useMemo, useState } from "react";
import { ListFilter } from "lucide-react";
import { useLanguage } from "../../i18n.jsx";
import { MapSelectionSummary } from "./MapSelectionSummary.jsx";
import { EventDetail } from "../../components/EventDetail";
import { EventFeed } from "../../components/EventFeed";
import { ViewLoading } from "../../shared/ui/ViewLoading";

const MissionMap = lazy(() =>
  import("./MissionMap").then((module) => ({ default: module.MissionMap })),
);

const EMPTY_RESULTS = { events: [], selectedEvent: null, missionMapId: null, detailOpen: false };
const ignoreInteraction = () => {};

export function MapWorkspace({
  events: nextEvents,
  selectedEvent: nextSelection,
  onSelect,
  missionMapId: nextMissionMapId,
  onExitMissionMap,
  searchBlocked,
  feedRegion,
  onFeedRegionChange,
  onOpenArchive,
  feedOpen,
  onOpenFeed,
  onCloseFeed,
  detailOpen: nextDetailOpen,
  onCloseDetail,
}) {
  const { t } = useLanguage();
  const next = useMemo(() => ({ events: nextEvents, selectedEvent: nextSelection,
    missionMapId: nextMissionMapId, detailOpen: nextDetailOpen }),
  [nextEvents, nextSelection, nextMissionMapId, nextDetailOpen]);
  const [lastReady, setLastReady] = useState(EMPTY_RESULTS);
  // Keep a consistent presentation while summaries alone cannot match the
  // query. A deep link pending on its first index starts with no results.
  if (!searchBlocked && lastReady !== next) setLastReady(next);
  const { events, selectedEvent, missionMapId, detailOpen } = searchBlocked ? lastReady : next;
  const feedEvents = useMemo(
    () => events.filter((event) => feedRegion === "all" || event.region === feedRegion),
    [events, feedRegion],
  );

  return (
    <>
      <Suspense fallback={<ViewLoading label={t("loadingMap")} />}>
        <MissionMap
          events={events}
          selectedEvent={selectedEvent}
          onSelect={onSelect}
          missionMapId={missionMapId}
          onExitMissionMap={searchBlocked ? ignoreInteraction : onExitMissionMap}
          onCloseDetail={searchBlocked ? ignoreInteraction : onCloseDetail}
        />
      </Suspense>

      {selectedEvent ? (
        <div className="selection-strip">
          <MapSelectionSummary event={selectedEvent} />
        </div>
      ) : null}

      {!feedOpen ? (
        <button
          className="intel-tool-button map-activity-button"
          type="button"
          title={t("activity")}
          aria-label={t("activity")}
          aria-controls="event-feed"
          aria-expanded="false"
          onClick={onOpenFeed}
        >
          <ListFilter size={18} strokeWidth={1.35} />
        </button>
      ) : null}

      <EventFeed
        events={feedEvents}
        region={feedRegion}
        onRegionChange={onFeedRegionChange}
        onSelect={onSelect}
        onOpenArchive={onOpenArchive}
        onClose={onCloseFeed}
        open={feedOpen}
      />

      <EventDetail
        event={selectedEvent}
        open={detailOpen}
        onClose={searchBlocked ? ignoreInteraction : onCloseDetail}
        compact
      />
    </>
  );
}
