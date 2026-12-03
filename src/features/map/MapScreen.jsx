import { useState } from "react";
import { MapWorkspace } from "./MapWorkspace";
import { ViewErrorBoundary, ViewCrashFallback } from "../../shared/ui/ErrorBoundary";
import { initialMapFeedOpen } from "./feedState";

// The workspace unmounts when leaving Map, not while waiting for search.
// Feed region and phone/desktop open state retain their original lifetime.
export function MapScreen({ active, searchBlocked, events, selectedEvent, onSelect, missionMapId, onExitMissionMap, onOpenArchive, panels }) {
  const [feedRegion, setFeedRegion] = useState("all");
  const [feed, setFeed] = useState(() => ({
    version: panels.feedCloseVersion,
    open: initialMapFeedOpen(window.matchMedia?.bind(window)),
  }));
  const feedOpen = feed.version === panels.feedCloseVersion && feed.open;
  const setFeedOpen = (open) => setFeed({ version: panels.feedCloseVersion, open });
  if (!active) return null;
  return (
    <div className="map-workspace" inert={searchBlocked}>
      <ViewErrorBoundary fallback={ViewCrashFallback}>
        <MapWorkspace
          events={events}
          selectedEvent={selectedEvent}
          onSelect={onSelect}
          missionMapId={missionMapId}
          onExitMissionMap={onExitMissionMap}
          searchBlocked={searchBlocked}
          feedRegion={feedRegion}
          onFeedRegionChange={setFeedRegion}
          onOpenArchive={onOpenArchive}
          feedOpen={feedOpen}
          onOpenFeed={() => setFeedOpen(true)}
          onCloseFeed={() => setFeedOpen(false)}
          detailOpen={panels.detailOpen}
          onCloseDetail={panels.closeDetail}
        />
      </ViewErrorBoundary>
    </div>
  );
}
