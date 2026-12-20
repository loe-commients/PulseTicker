function buildAssetQuery(assets, { force = false } = {}) {
  const params = new URLSearchParams();
  params.set('assets', assets.map((a) => a.symbol).join(','));
  params.set('types', assets.map((a) => `${a.symbol}:${a.type}`).join(','));
  params.set('names', assets.map((a) => `${a.symbol}:${a.name}`).join(','));
  const cryptoIds = assets
    .filter((a) => a.type === 'crypto' && a.coingeckoId)
    .map((a) => `${a.symbol}:${a.coingeckoId}`);
  if (cryptoIds.length) {
    params.set('cryptoIds', cryptoIds.join(','));
  }
  if (force) params.set('force', 'true');
  return params.toString();
}

async function fetchJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export function fetchNews(assets, opts = {}) {
  return fetchJson(`/api/news?${buildAssetQuery(assets, opts)}`);
}

export function fetchPrices(assets, opts = {}) {
  return fetchJson(`/api/prices?${buildAssetQuery(assets, opts)}`);
}

export function fetchChart({ symbol, type, coingeckoId = null, range = '1D', style = 'line', force = false }) {
  const params = new URLSearchParams({ symbol, type, range, style });
  if (coingeckoId) params.set('coingeckoId', coingeckoId);
  if (force) params.set('force', 'true');
  return fetchJson(`/api/chart?${params.toString()}`);
}

export function searchAssets(query, type = 'all') {
  const params = new URLSearchParams({ q: query, type });
  return fetchJson(`/api/search?${params.toString()}`);
}

export function fetchTrending() {
  return fetchJson('/api/trending');
}
