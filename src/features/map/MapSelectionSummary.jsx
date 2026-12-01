import { useLanguage } from "../../i18n.jsx";
import { eventMapTitle } from "../../utils/eventMapLabel";

export function MapSelectionSummary({ event }) {
  const { formatNumber, t } = useLanguage();
  const title = eventMapTitle(event);
  return <>
    <i aria-hidden="true" />
    <strong title={title}>{title}</strong>
    <span aria-hidden="true">/</span>
    <time>{event.date ?? t("dateUnknown")}</time>
    <span aria-hidden="true">/</span>
    <b>{event.missionCount != null ? `${formatNumber(event.missionCount)} ${t("missions")}` : t("unknownMissionCount")}</b>
    <span aria-hidden="true">/</span>
    <b>{typeof event.averageRating === "number" ? `${event.averageRating.toFixed(1)}%` : t("noRating")}</b>
  </>;
}
