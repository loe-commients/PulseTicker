import { config, KNOWN_CRYPTO_MAP } from '../config.js';
import { cache } from '../utils/cache.js';

const COINGECKO_BASE = 'https://api.coingecko.com/api/v3';
const YAHOO_HOSTS = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];

export const VALID_CHART_RANGES = ['1D', '1W', '1M', '3M', '1Y'];
export const VALID_CHART_STYLES = ['line', 'candle'];

const RANGE_TTL_MS = {
  '1D': () => config.priceCacheTtlMs,
  '1W': () => 2 * 60 * 1000,
  '1M': () => 5 * 60 * 1000,
  '3M': () => 5 * 60 * 1000,
  '1Y': () => 5 * 60 * 1000,
};

const COINGECKO_DAYS = {
  '1D': 1,
  '1W': 7,
  '1M': 30,
  '3M': 90,
  '1Y': 365,
};

const YAHOO_PARAMS = {
  '1D': { range: '1d', intervalLine: '5m', intervalCandle: '5m' },
  '1W': { range: '5d', intervalLine: '15m', intervalCandle: '15m' },
  '1M': { range: '1mo', intervalLine: '1d', intervalCandle: '1d' },
  '3M': { range: '3mo', intervalLine: '1d', intervalCandle: '1d' },
  '1Y': { range: '1y', intervalLine: '1d', intervalCandle: '1wk' },
};

function cgHeaders() {
  const headers = {
    Accept: 'application/json',
    'User-Agent': config.userAgent,
  };
  if (config.keys.coingecko) {
    headers['x-cg-demo-api-key'] = config.keys.coingecko;
  }
  return headers;
}

function downsample(points, maxPoints = 300) {
  if (points.length <= maxPoints) return points;
  const step = (points.length - 1) / (maxPoints - 1);
  const out = [];
  for (let i = 0; i < maxPoints - 1; i += 1) {
    out.push(points[Math.round(i * step)]);
  }
  out.push(points[points.length - 1]);
  return out;
}

function computeStats(points, style, { currentOverride = null, startOverride = null } = {}) {
  if (!points.length) {
    return {
      currentPrice: null,
      startPrice: null,
      change: null,
      changePct: null,
      high: null,
      low: null,
    };
  }

  let high = -Infinity;
  let low = Infinity;

  for (const pt of points) {
    if (style === 'candle') {
      if (pt.h > high) high = pt.h;
      if (pt.l < low) low = pt.l;
    } else {
      if (pt.p > high) high = pt.p;
      if (pt.p < low) low = pt.p;
    }
  }

  const first = points[0];
  const last = points[points.length - 1];
  const fallbackStart = style === 'candle' ? first.o : first.p;
  const fallbackCurrent = style === 'candle' ? last.c : last.p;

  const startPrice = Number.isFinite(startOverride) && startOverride > 0 ? startOverride : fallbackStart;
  const currentPrice =
    Number.isFinite(currentOverride) && currentOverride > 0 ? currentOverride : fallbackCurrent;

  const change = Number.isFinite(startPrice) && Number.isFinite(currentPrice)
    ? currentPrice - startPrice
    : null;
  const changePct =
    change !== null && startPrice > 0 ? (change / startPrice) * 100 : null;

  return {
    currentPrice,
    startPrice,
    change,
    changePct,
    high: Number.isFinite(high) ? high : null,
    low: Number.isFinite(low) ? low : null,
  };
}

async function fetchCoinGeckoChart({ symbol, coingeckoId, range, style, force }) {
  const id = coingeckoId || KNOWN_CRYPTO_MAP.get(symbol)?.coingeckoId;
  if (!id) {
    throw new Error(`No CoinGecko ID available for ${symbol}. Try re-adding it from search.`);
  }

  const days = COINGECKO_DAYS[range] || 1;
  const ttlMs = (RANGE_TTL_MS[range] || RANGE_TTL_MS['1D'])();
  const cacheKey = `chart:cg:${id}:${range}:${style}`;

  const result = await cache.getOrFetch(
    cacheKey,
    ttlMs,
    async () => {
      if (style === 'candle') {
        const params = new URLSearchParams({ vs_currency: 'usd', days: String(days) });
        const res = await fetch(
          `${COINGECKO_BASE}/coins/${encodeURIComponent(id)}/ohlc?${params.toString()}`,
          {
            headers: cgHeaders(),
            signal: AbortSignal.timeout(config.timeouts.apiMs),
          }
        );
        if (res.status === 429) throw new Error('CoinGecko rate limited (HTTP 429)');
        if (!res.ok) throw new Error(`CoinGecko chart error (HTTP ${res.status})`);
        const raw = await res.json();
        const points = (Array.isArray(raw) ? raw : [])
          .filter(
            (row) =>
              Array.isArray(row) &&
              row.length >= 5 &&
              row.slice(0, 5).every((v) => typeof v === 'number' && Number.isFinite(v))
          )
          .map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: null }));

        if (!points.length) throw new Error(`No candle data returned for ${symbol}`);

        return {
          symbol,
          type: 'crypto',
          range,
          style: 'candle',
          currency: 'USD',
          source: 'CoinGecko',
          points: downsample(points, 180),
          stats: computeStats(points, 'candle'),
          updatedAt: new Date().toISOString(),
        };
      }

      const params = new URLSearchParams({ vs_currency: 'usd', days: String(days) });
      const res = await fetch(
        `${COINGECKO_BASE}/coins/${encodeURIComponent(id)}/market_chart?${params.toString()}`,
        {
          headers: cgHeaders(),
          signal: AbortSignal.timeout(config.timeouts.apiMs),
        }
      );
      if (res.status === 429) throw new Error('CoinGecko rate limited (HTTP 429)');
      if (!res.ok) throw new Error(`CoinGecko chart error (HTTP ${res.status})`);
      const json = await res.json();

      const priceRows = Array.isArray(json.prices) ? json.prices : [];
      const volRows = Array.isArray(json.total_volumes) ? json.total_volumes : [];
      const volByTs = new Map();
      for (const row of volRows) {
        if (Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[1])) {
          volByTs.set(row[0], row[1]);
        }
      }

      const points = priceRows
        .filter((row) => Array.isArray(row) && Number.isFinite(row[0]) && Number.isFinite(row[1]))
        .map(([t, p], idx) => {
          const v = volByTs.has(t)
            ? volByTs.get(t)
            : volRows[idx] && Number.isFinite(volRows[idx][1])
              ? volRows[idx][1]
              : null;
          return { t, p, v };
        });

      if (!points.length) throw new Error(`No price history returned for ${symbol}`);

      return {
        symbol,
        type: 'crypto',
        range,
        style: 'line',
        currency: 'USD',
        source: 'CoinGecko',
        points: downsample(points, 300),
        stats: computeStats(points, 'line'),
        updatedAt: new Date().toISOString(),
      };
    },
    { force }
  );

  return { ...result.value, stale: result.stale };
}

async function fetchYahooJson(symbol, yRange, yInterval) {
  let lastError = null;
  const params = new URLSearchParams({
    range: yRange,
    interval: yInterval,
    includePrePost: 'false',
    events: 'div,splits',
  });

  for (const host of YAHOO_HOSTS) {
    const url = `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?${params.toString()}`;
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(config.timeouts.apiMs),
      });
      if (res.status === 429) {
        lastError = new Error('Yahoo Finance rate limited (HTTP 429)');
        continue;
      }
      if (res.status === 404) {
        throw new Error(`No stock chart found for ${symbol}`);
      }
      if (!res.ok) {
        lastError = new Error(`Yahoo Finance chart error (HTTP ${res.status})`);
        continue;
      }
      return await res.json();
    } catch (err) {
      lastError = err;
      if (String(err?.message || '').includes('No stock chart found')) throw err;
    }
  }

  throw lastError || new Error(`Stock chart unavailable for ${symbol}`);
}

async function fetchStockChart({ symbol, range, style, force }) {
  const cfg = YAHOO_PARAMS[range] || YAHOO_PARAMS['1D'];
  const interval = style === 'candle' ? cfg.intervalCandle : cfg.intervalLine;
  const ttlMs = (RANGE_TTL_MS[range] || RANGE_TTL_MS['1D'])();
  const cacheKey = `chart:yf:${symbol}:${range}:${style}`;

  const result = await cache.getOrFetch(
    cacheKey,
    ttlMs,
    async () => {
      const json = await fetchYahooJson(symbol, cfg.range, interval);
      const entry = json?.chart?.result?.[0];
      if (!entry) {
        const msg = json?.chart?.error?.description || `No chart data returned for ${symbol}`;
        throw new Error(msg);
      }

      const meta = entry.meta || {};
      const timestamps = Array.isArray(entry.timestamp) ? entry.timestamp : [];
      const quote = entry.indicators?.quote?.[0] || {};
      const opens = Array.isArray(quote.open) ? quote.open : [];
      const highs = Array.isArray(quote.high) ? quote.high : [];
      const lows = Array.isArray(quote.low) ? quote.low : [];
      const closes = Array.isArray(quote.close) ? quote.close : [];
      const volumes = Array.isArray(quote.volume) ? quote.volume : [];

      const points = [];
      for (let i = 0; i < timestamps.length; i += 1) {
        const sec = timestamps[i];
        const c = closes[i];
        if (!Number.isFinite(sec) || !Number.isFinite(c)) continue;
        const v = Number.isFinite(volumes[i]) ? volumes[i] : null;

        if (style === 'candle') {
          const o = opens[i];
          const h = highs[i];
          const l = lows[i];
          if (!Number.isFinite(o) || !Number.isFinite(h) || !Number.isFinite(l)) continue;
          points.push({ t: sec * 1000, o, h, l, c, v });
        } else {
          points.push({ t: sec * 1000, p: c, v });
        }
      }

      if (!points.length) {
        throw new Error(`No chart data returned for ${symbol}`);
      }

      const currentOverride = Number.isFinite(meta.regularMarketPrice)
        ? meta.regularMarketPrice
        : null;
      const startOverride =
        range === '1D' && Number.isFinite(meta.chartPreviousClose)
          ? meta.chartPreviousClose
          : null;

      return {
        symbol,
        type: 'stock',
        range,
        style,
        currency: String(meta.currency || 'USD').toUpperCase(),
        source: 'Yahoo Finance',
        points: downsample(points, style === 'candle' ? 180 : 300),
        stats: computeStats(points, style, { currentOverride, startOverride }),
        updatedAt: new Date().toISOString(),
      };
    },
    { force }
  );

  return { ...result.value, stale: result.stale };
}

export async function getChartData({
  symbol,
  type = 'stock',
  coingeckoId = null,
  range = '1D',
  style = 'line',
  force = false,
}) {
  if (type === 'crypto') {
    return fetchCoinGeckoChart({ symbol, coingeckoId, range, style, force });
  }
  return fetchStockChart({ symbol, range, style, force });
}
