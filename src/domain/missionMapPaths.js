export const GENERATED_MISSION_MAP_PREFIX = "prototypes/mission-maps/";

export function generatedMissionMapAsset(id) {
  // Match the published detail filename: UTF-8 event ID, unpadded base64url.
  const bytes = new TextEncoder().encode(id);
  const base64url = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  return `${GENERATED_MISSION_MAP_PREFIX}${base64url}.json`;
}
