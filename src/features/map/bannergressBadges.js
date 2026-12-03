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

const BADGE_TTL = 5 * 60_000;
const MAX_BADGE_LOOKUPS = 32;

export function createBannergressBadgeLoader({ request = fetch, now = Date.now } = {}) {
  const cache = new Map();
  return async (eventId, missionIds, signal) => {
    signal?.throwIfAborted();
    if (!missionIds.size) return new Map();
    const key = JSON.stringify([eventId, [...missionIds].sort()]);
    const cached = cache.get(key);
    cache.delete(key);
    if (cached && now() < cached.expires) {
      cache.set(key, cached);
      return new Map(cached.badges);
    }

    const timeout = AbortSignal.timeout(8000);
    const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await request(`https://api.bannergress.com/bnrs/${encodeURIComponent(eventId)}`, {
      credentials: "omit", referrerPolicy: "no-referrer", signal: requestSignal,
    });
    if (!response.ok) return new Map();
    const badges = bannergressBadges(eventId, missionIds, await response.json());
    requestSignal.throwIfAborted();
    // No failed or empty lookups are cached; a later open can try again.
    if (badges.size) {
      cache.set(key, { badges: new Map(badges), expires: now() + BADGE_TTL });
      if (cache.size > MAX_BADGE_LOOKUPS) cache.delete(cache.keys().next().value);
    }
    return badges;
  };
}

export const loadBannergressBadges = createBannergressBadgeLoader();
