import { config } from '../config.js';
import { createArticle, sentimentFromScore } from '../utils/articles.js';
import { cache } from '../utils/cache.js';

const ENDPOINT = 'https://api.marketaux.com/v1/news/all';

// Simple daily call guard to keep Marketaux's free tier (25 req/day) safe.
let dailyBucket = new Date().toISOString().slice(0, 10);
let dailyCount = 0;

function consumeQuota() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dailyBucket) {
    dailyBucket = today;
    dailyCount = 0;
  }
  if (dailyCount >= config.marketauxMaxDaily) return false;
  dailyCount += 1;
  return true;
}

export async function getMarketauxNews(assets) {
  if (!config.keys.marketaux || !assets.length) return { articles: [], warnings: [] };

  const symbols = [...new Set(assets.map((a) => a.symbol))].sort();
  const cacheKey = `marketaux:${symbols.join(',')}`;
  const existing = cache.getEntry(cacheKey);

  // Never bypass Marketaux's long TTL cache with manual refresh buttons.
  if (existing && existing.expiresAt > Date.now()) {
    return { articles: existing.value, warnings: [] };
  }

  if (!consumeQuota()) {
    return {
      articles: existing ? existing.value : [],
      warnings: [
        {
          source: 'Marketaux',
          reason: `Daily free-tier cap reached (${config.marketauxMaxDaily} calls/day); serving cached articles`,
        },
      ],
    };
  }

  try {
    const result = await cache.getOrFetch(cacheKey, config.marketauxCacheTtlMs, async () => {
      const params = new URLSearchParams({
        symbols: symbols.join(','),
        filter_entities: 'true',
        language: 'en',
        api_token: config.keys.marketaux,
      });
      const res = await fetch(`${ENDPOINT}?${params.toString()}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': config.userAgent,
        },
        signal: AbortSignal.timeout(config.timeouts.apiMs),
      });
      if (res.status === 402 || res.status === 429) {
        throw new Error(`Free-tier limit reached (HTTP ${res.status})`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const json = await res.json();
      const rows = Array.isArray(json.data) ? json.data : [];
      const symbolSet = new Set(symbols);

      return rows
        .map((item) => {
          const entities = Array.isArray(item.entities) ? item.entities : [];
          const matchedEntities = entities.filter((e) =>
            symbolSet.has(String(e.symbol || '').toUpperCase())
          );

          const scores = matchedEntities
            .map((e) => e.sentiment_score)
            .filter((s) => typeof s === 'number' && Number.isFinite(s));

          const avgScore = scores.length
            ? scores.reduce((acc, s) => acc + s, 0) / scores.length
            : null;

          const matchedSymbols = matchedEntities.map((e) => String(e.symbol).toUpperCase());
          const hasCrypto = matchedEntities.some(
            (e) => String(e.type || '').toLowerCase() === 'cryptocurrency'
          );
          const hasEquity = matchedEntities.some(
            (e) => String(e.type || '').toLowerCase() !== 'cryptocurrency'
          );
          const assetType = hasCrypto && hasEquity ? 'both' : hasCrypto ? 'crypto' : 'stock';

          return createArticle({
            title: item.title,
            snippet: item.snippet || item.description,
            url: item.url,
            source: item.source || 'Marketaux',
            sourceType: 'api',
            assetType,
            matchedAssets: matchedSymbols,
            publishedAt: item.published_at,
            sentiment: sentimentFromScore(avgScore),
          });
        })
        .filter(Boolean);
    });

    return { articles: result.value, warnings: [] };
  } catch (err) {
    return {
      articles: existing ? existing.value : [],
      warnings: [{ source: 'Marketaux', reason: err.message || 'Unavailable' }],
    };
  }
}
