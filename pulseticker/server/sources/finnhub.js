import { config } from '../config.js';
import { createArticle } from '../utils/articles.js';
import { cache } from '../utils/cache.js';

const BASE_URL = 'https://finnhub.io/api/v1';

async function fetchFinnhub(path) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      Accept: 'application/json',
      'X-Finnhub-Token': config.keys.finnhub,
      'User-Agent': config.userAgent,
    },
    signal: AbortSignal.timeout(config.timeouts.apiMs),
  });
  if (res.status === 429) throw new Error('Rate limited (HTTP 429)');
  if (res.status === 401 || res.status === 403) throw new Error('Invalid or unauthorized API key');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

export async function getStockQuotes(symbols, { force = false } = {}) {
  if (!config.keys.finnhub || !symbols.length) return { prices: {}, warnings: [] };

  const prices = {};
  const warnings = [];
  const targets = symbols.slice(0, 15);

  const settled = await Promise.allSettled(
    targets.map((symbol) =>
      cache.getOrFetch(
        `fh:quote:${symbol}`,
        config.priceCacheTtlMs,
        () => fetchFinnhub(`/quote?symbol=${encodeURIComponent(symbol)}`),
        { force }
      )
    )
  );

  let rateLimited = false;
  let failed = 0;

  settled.forEach((entry, idx) => {
    const symbol = targets[idx];
    if (entry.status === 'fulfilled') {
      const q = entry.value.value;
      if (q && typeof q.c === 'number' && q.c > 0) {
        prices[symbol] = {
          price: q.c,
          change24h: typeof q.dp === 'number' ? q.dp : null,
          currency: 'USD',
          source: 'Finnhub',
          updatedAt: new Date().toISOString(),
        };
      }
      if (entry.value.stale) failed += 1;
    } else {
      failed += 1;
      if (String(entry.reason?.message || '').includes('429')) rateLimited = true;
    }
  });

  if (failed > 0) {
    warnings.push({
      source: 'Finnhub Quotes',
      reason: rateLimited ? 'Rate limited (HTTP 429)' : `${failed} ticker quote(s) unavailable`,
    });
  }

  return { prices, warnings };
}

export async function getFinnhubCompanyNews(symbols, { force = false } = {}) {
  if (!config.keys.finnhub || !symbols.length) return { articles: [], warnings: [] };

  const to = new Date();
  const from = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const fromStr = isoDate(from);
  const toStr = isoDate(to);
  const targets = symbols.slice(0, 10);

  const settled = await Promise.allSettled(
    targets.map((symbol) =>
      cache.getOrFetch(
        `fh:news:${symbol}:${toStr}`,
        config.cacheTtlMs,
        async () => {
          const rows = await fetchFinnhub(
            `/company-news?symbol=${encodeURIComponent(symbol)}&from=${fromStr}&to=${toStr}`
          );
          if (!Array.isArray(rows)) return [];
          return rows
            .slice(0, 18)
            .map((item) =>
              createArticle({
                title: item.headline,
                snippet: item.summary,
                url: item.url,
                source: item.source || 'Finnhub',
                sourceType: 'api',
                assetType: 'stock',
                matchedAssets: [symbol],
                publishedAt: item.datetime,
              })
            )
            .filter(Boolean);
        },
        { force }
      )
    )
  );

  const articles = [];
  const warnings = [];
  let failCount = 0;
  let lastReason = '';

  for (const res of settled) {
    if (res.status === 'fulfilled') {
      articles.push(...res.value.value);
      if (res.value.stale) {
        failCount += 1;
        lastReason = res.value.error?.message || 'Serving cached data';
      }
    } else {
      failCount += 1;
      lastReason = res.reason?.message || 'Request failed';
    }
  }

  if (failCount > 0) {
    warnings.push({
      source: 'Finnhub News',
      reason: `${lastReason} (${failCount} ticker${failCount > 1 ? 's' : ''})`,
    });
  }

  return { articles, warnings };
}

export async function searchStocks(query) {
  if (!config.keys.finnhub) return [];
  const cacheKey = `fh:search:${query.toLowerCase()}`;
  const result = await cache.getOrFetch(cacheKey, 5 * 60 * 1000, async () => {
    const data = await fetchFinnhub(`/search?q=${encodeURIComponent(query)}`);
    const rows = Array.isArray(data.result) ? data.result : [];
    return rows
      .filter((r) => {
        const sym = String(r.symbol || '');
        return sym && !sym.includes(':') && ['Common Stock', 'ETP', 'ADR', 'REIT'].includes(r.type);
      })
      .slice(0, 8)
      .map((r) => ({
        symbol: String(r.symbol).toUpperCase(),
        name: String(r.description || r.symbol),
        type: 'stock',
        coingeckoId: null,
      }));
  });
  return result.value;
}
