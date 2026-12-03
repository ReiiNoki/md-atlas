const assetUrl = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\/+/, "")}`;

export async function readStaticJson(path, signal, { cache } = {}) {
  const response = await fetch(assetUrl(path), { signal, cache });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}
