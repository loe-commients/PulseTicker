import { config } from '../config.js';
import { createArticle } from '../utils/articles.js';
import { cache } from '../utils/cache.js';

const ENDPOINT = 'https://data-api.coindesk.com/news/v1/article/list';

/**
 * Optional paid adapter for CoinDesk Data (formerly CryptoCompare).
 * CoinDesk Data retired its free API tier on May 21, 2026.
 * Returns null cleanly when COINDESK_DATA_API_KEY is not set.
 */
export async function getCoinDeskDataNews(cryptoSymbols, { force = false } = {}) {
  if (!config.keys.coindeskData || !cryptoSymbols.length) {
    return null;
  }

  const key = `coindeskdata:news:${cryptoSymbols.slice().sort().join(',')}`;
  const result = await cache.getOrFetch(
    key,
    config.cacheTtlMs,
    async () => {
      const params = new URLSearchParams({
        lang: 'EN',
        limit: '30',
        categories: cryptoSymbols.join(','),
      });
      const res = await fetch(`${ENDPOINT}?${params.toString()}`, {
        headers: {
          Accept: 'application/json',
          Authorization: `Apikey ${config.keys.coindeskData}`,
          'User-Agent': config.userAgent,
        },
        signal: AbortSignal.timeout(config.timeouts.apiMs),
      });
      if (res.status === 429) throw new Error('Rate limited (HTTP 429)');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const items = json.Data || json.data || [];

      return items
        .map((item) => {
          const rawSentiment = String(item.SENTIMENT || item.sentiment || '').toLowerCase();
          const sentiment =
            rawSentiment === 'positive'
              ? { label: 'bullish', score: null }
              : rawSentiment === 'negative'
                ? { label: 'bearish', score: null }
                : rawSentiment === 'neutral'
                  ? { label: 'neutral', score: null }
                  : null;

          return createArticle({
            title: item.TITLE || item.title,
            snippet: item.BODY || item.SUBTITLE || item.body,
            url: item.URL || item.url,
            source: item.SOURCE_DATA?.NAME || item.source || 'CoinDesk Data',
            sourceType: 'api',
            assetType: 'crypto',
            publishedAt: item.PUBLISHED_ON || item.published_on,
            sentiment,
          });
        })
        .filter(Boolean);
    },
    { force }
  );

  return result;
}
