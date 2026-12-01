// Only consume badge URLs for the requested banner and known mission GUIDs.
export function bannergressBadges(eventId, missionIds, payload) {
  const badges = new Map();
  if (payload?.id !== eventId || !payload.missions || typeof payload.missions !== "object") return badges;
  for (const row of Object.values(payload.missions)) {
    if (missionIds.has(row?.id) && typeof row.picture === "string" && row.picture.startsWith("https://lh3.googleusercontent.com/")) {
      badges.set(row.id, row.picture);
    }
  }
  return badges;
}

export async function loadBannergressBadges(eventId, missionIds, signal) {
  const response = await fetch(`https://api.bannergress.com/bnrs/${encodeURIComponent(eventId)}`, {
    credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
  });
  if (!response.ok) return new Map();
  return bannergressBadges(eventId, missionIds, await response.json());
}
