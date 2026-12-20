import { config, KNOWN_CRYPTO_MAP } from '../config.js';
import { cache } from '../utils/cache.js';

const BASE_URL = 'https://api.coingecko.com/api/v3';

function cgHeaders() {
  const headers = {
    Accept: 'application/json',
    'User-Agent': config.userAgent,
  };
  // Per CoinGecko docs: only send x-cg-demo-api-key when a Demo key is configured.
  if (config.keys.coingecko) {
    headers['x-cg-demo-api-key'] = config.keys.coingecko;
  }
  return headers;
}

async function fetchCoinGecko(path) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: cgHeaders(),
    signal: AbortSignal.timeout(config.timeouts.apiMs),
  });
  if (res.status === 429) {
    throw new Error('Rate limited (HTTP 429)');
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export async function getCryptoPrices(cryptoAssets, { force = false } = {}) {
  if (!cryptoAssets.length) return {};

  const pairs = cryptoAssets
    .map((item) => {
      const id = item.coingeckoId || KNOWN_CRYPTO_MAP.get(item.symbol)?.coingeckoId || null;
      return id ? { symbol: item.symbol, id } : null;
    })
    .filter(Boolean);

  if (!pairs.length) return {};

  const idsSorted = [...new Set(pairs.map((p) => p.id))].sort();
  const cacheKey = `cg:prices:${idsSorted.join(',')}`;

  const result = await cache.getOrFetch(
    cacheKey,
    config.priceCacheTtlMs,
    async () => {
      const params = new URLSearchParams({
        ids: idsSorted.join(','),
        vs_currencies: 'usd',
        include_24hr_change: 'true',
      });
      return fetchCoinGecko(`/simple/price?${params.toString()}`);
    },
    { force }
  );

  const raw = result.value || {};
  const prices = {};

  for (const { symbol, id } of pairs) {
    const entry = raw[id];
    if (entry && typeof entry.usd === 'number') {
      prices[symbol] = {
        price: entry.usd,
        change24h: typeof entry.usd_24h_change === 'number' ? entry.usd_24h_change : null,
        currency: 'USD',
        source: 'CoinGecko',
        updatedAt: new Date().toISOString(),
      };
    }
  }

  return prices;
}

export async function searchCrypto(query) {
  const cacheKey = `cg:search:${query.toLowerCase()}`;
  const result = await cache.getOrFetch(cacheKey, 5 * 60 * 1000, async () => {
    const data = await fetchCoinGecko(`/search?query=${encodeURIComponent(query)}`);
    return (data.coins || []).slice(0, 8).map((c) => ({
      symbol: String(c.symbol || '').toUpperCase(),
      name: String(c.name || ''),
      type: 'crypto',
      coingeckoId: String(c.id || ''),
      rank: c.market_cap_rank || null,
    }));
  });
  return result.value.filter((item) => item.symbol && item.coingeckoId);
}

export async function getTrendingCrypto() {
  const result = await cache.getOrFetch('cg:trending', 5 * 60 * 1000, async () => {
    const data = await fetchCoinGecko('/search/trending');
    return (data.coins || []).slice(0, 8).map((entry) => {
      const coin = entry.item || {};
      const changeObj = coin.data?.price_change_percentage_24h;
      const change24h = changeObj && typeof changeObj.usd === 'number' ? changeObj.usd : null;
      return {
        symbol: String(coin.symbol || '').toUpperCase(),
        name: String(coin.name || ''),
        type: 'crypto',
        coingeckoId: String(coin.id || ''),
        rank: coin.market_cap_rank || null,
        change24h,
      };
    });
  });
  return result.value.filter((item) => item.symbol && item.coingeckoId);
}
