import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import { config, KNOWN_CRYPTO, KNOWN_CRYPTO_MAP, KNOWN_STOCKS, KNOWN_STOCK_MAP } from './config.js';
import { getCoinDeskDataNews } from './sources/coindeskData.js';
import { getChartData, VALID_CHART_RANGES, VALID_CHART_STYLES } from './sources/charts.js';
import { getCryptoPrices, getTrendingCrypto, searchCrypto } from './sources/coingecko.js';
import { getFinnhubCompanyNews, getStockQuotes, searchStocks } from './sources/finnhub.js';
import { getMarketauxNews } from './sources/marketaux.js';
import { getAllRssNews } from './sources/rss.js';
import { buildAssetMatchers, deduplicateAndSort, matchAssetsForArticle } from './utils/articles.js';
import { cache } from './utils/cache.js';
import {
  firstParam,
  normalizeCoinId,
  normalizeSymbol,
  sanitizeName,
  sanitizeSearchQuery,
} from './utils/sanitize.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, '..', 'public');

const app = express();

if (config.trustProxy) {
  app.set('trust proxy', 1);
}

app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  })
);

if (config.allowedOrigins.length > 0) {
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || config.allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
    })
  );
}

app.use(
  '/api/',
  rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a moment and try again.' },
  })
);

function parseKeyValueParam(raw, valueSanitizer) {
  const map = new Map();
  if (!raw) return map;
  for (const pair of raw.split(',')) {
    const idx = pair.indexOf(':');
    if (idx <= 0) continue;
    const sym = normalizeSymbol(pair.slice(0, idx));
    const val = valueSanitizer(pair.slice(idx + 1));
    if (sym && val) map.set(sym, val);
  }
  return map;
}

function parseAssetParams(query) {
  const rawAssets = firstParam(query.assets);
  const typeMap = parseKeyValueParam(firstParam(query.types), (v) =>
    v === 'crypto' || v === 'stock' ? v : null
  );
  const nameMap = parseKeyValueParam(firstParam(query.names), (v) => sanitizeName(v));
  const idMap = parseKeyValueParam(firstParam(query.cryptoIds), (v) => normalizeCoinId(v));

  const seen = new Set();
  const assets = [];

  for (const part of rawAssets.split(',')) {
    const symbol = normalizeSymbol(part);
    if (!symbol || seen.has(symbol)) continue;
    seen.add(symbol);

    const knownCrypto = KNOWN_CRYPTO_MAP.get(symbol);
    const knownStock = KNOWN_STOCK_MAP.get(symbol);
    const inferredType = typeMap.get(symbol) || (knownCrypto && !knownStock ? 'crypto' : 'stock');

    assets.push({
      symbol,
      type: inferredType,
      name: nameMap.get(symbol) || knownCrypto?.name || knownStock?.name || symbol,
      coingeckoId: idMap.get(symbol) || knownCrypto?.coingeckoId || null,
    });

    if (assets.length >= config.maxWatchlistAssets) break;
  }

  return assets;
}

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    uptimeSec: Math.round(process.uptime()),
    cache: cache.stats(),
    configuredSources: {
      coingeckoDemoKey: Boolean(config.keys.coingecko),
      finnhub: Boolean(config.keys.finnhub),
      marketaux: Boolean(config.keys.marketaux),
      coindeskData: Boolean(config.keys.coindeskData),
    },
  });
});

app.get('/api/news', async (req, res) => {
  const assets = parseAssetParams(req.query);
  const force = firstParam(req.query.force) === 'true';

  if (assets.length === 0) {
    return res.json({
      articles: [],
      sources: [],
      warnings: [],
      updatedAt: new Date().toISOString(),
    });
  }

  const cryptoAssets = assets.filter((a) => a.type === 'crypto');
  const stockAssets = assets.filter((a) => a.type === 'stock');
  const cryptoSymbols = cryptoAssets.map((a) => a.symbol);
  const stockSymbols = stockAssets.map((a) => a.symbol);

  const [rssRes, finnhubRes, marketauxRes, cdDataRes] = await Promise.allSettled([
    getAllRssNews({
      stockSymbols,
      includeCrypto: cryptoAssets.length > 0,
      includeStock: stockAssets.length > 0,
      force,
    }),
    getFinnhubCompanyNews(stockSymbols, { force }),
    getMarketauxNews(assets),
    getCoinDeskDataNews(cryptoSymbols, { force }),
  ]);

  const rawArticles = [];
  const warnings = [];

  if (rssRes.status === 'fulfilled') {
    rawArticles.push(...rssRes.value.articles);
    warnings.push(...rssRes.value.warnings);
  } else {
    warnings.push({ source: 'RSS Feeds', reason: rssRes.reason?.message || 'Unavailable' });
  }

  if (finnhubRes.status === 'fulfilled') {
    rawArticles.push(...finnhubRes.value.articles);
    warnings.push(...finnhubRes.value.warnings);
  } else {
    warnings.push({ source: 'Finnhub News', reason: finnhubRes.reason?.message || 'Unavailable' });
  }

  if (marketauxRes.status === 'fulfilled') {
    rawArticles.push(...marketauxRes.value.articles);
    warnings.push(...marketauxRes.value.warnings);
  } else {
    warnings.push({ source: 'Marketaux', reason: marketauxRes.reason?.message || 'Unavailable' });
  }

  if (cdDataRes.status === 'fulfilled' && cdDataRes.value) {
    rawArticles.push(...cdDataRes.value.value);
    if (cdDataRes.value.stale) {
      warnings.push({
        source: 'CoinDesk Data API',
        reason: cdDataRes.value.error?.message || 'Serving cached copy',
      });
    }
  } else if (cdDataRes.status === 'rejected') {
    warnings.push({
      source: 'CoinDesk Data API',
      reason: cdDataRes.reason?.message || 'Unavailable',
    });
  }

  // Match general-feed headlines strictly against the user's watchlist
  const matchers = buildAssetMatchers(assets);
  const relevantArticles = rawArticles
    .map((article) => {
      const matchedAssets = matchAssetsForArticle(article, matchers);
      return matchedAssets.length > 0 ? { ...article, matchedAssets } : null;
    })
    .filter(Boolean);

  const articles = deduplicateAndSort(relevantArticles);
  const sources = [...new Set(articles.map((a) => a.source))].sort();

  res.json({
    articles,
    sources,
    warnings,
    meta: {
      assetCount: assets.length,
      finnhubEnabled: Boolean(config.keys.finnhub),
      marketauxEnabled: Boolean(config.keys.marketaux),
    },
    updatedAt: new Date().toISOString(),
  });
});

app.get('/api/prices', async (req, res) => {
  const assets = parseAssetParams(req.query);
  const force = firstParam(req.query.force) === 'true';

  if (assets.length === 0) {
    return res.json({ prices: {}, warnings: [], updatedAt: new Date().toISOString() });
  }

  const cryptoAssets = assets.filter((a) => a.type === 'crypto');
  const stockSymbols = assets.filter((a) => a.type === 'stock').map((a) => a.symbol);

  const [cgRes, fhRes] = await Promise.allSettled([
    getCryptoPrices(cryptoAssets, { force }),
    getStockQuotes(stockSymbols, { force }),
  ]);

  const prices = {};
  const warnings = [];

  if (cgRes.status === 'fulfilled') {
    Object.assign(prices, cgRes.value);
  } else if (cryptoAssets.length > 0) {
    warnings.push({
      source: 'CoinGecko Prices',
      reason: cgRes.reason?.message || 'Unavailable',
    });
  }

  if (fhRes.status === 'fulfilled') {
    Object.assign(prices, fhRes.value.prices);
    warnings.push(...fhRes.value.warnings);
  } else if (stockSymbols.length > 0 && config.keys.finnhub) {
    warnings.push({
      source: 'Finnhub Quotes',
      reason: fhRes.reason?.message || 'Unavailable',
    });
  }

  res.json({ prices, warnings, updatedAt: new Date().toISOString() });
});

app.get('/api/search', async (req, res) => {
  const q = sanitizeSearchQuery(firstParam(req.query.q));
  const type = firstParam(req.query.type) || 'all';

  if (q.length < 1) {
    return res.json({ results: [], warnings: [] });
  }

  const qLower = q.toLowerCase();
  const warnings = [];
  const results = [];
  const tasks = [];

  if (type === 'all' || type === 'crypto') {
    tasks.push(
      searchCrypto(q).then(
        (items) => results.push(...items),
        (err) => warnings.push({ source: 'CoinGecko Search', reason: err.message || 'Unavailable' })
      )
    );
  }

  if ((type === 'all' || type === 'stock') && config.keys.finnhub) {
    tasks.push(
      searchStocks(q).then(
        (items) => results.push(...items),
        (err) => warnings.push({ source: 'Finnhub Search', reason: err.message || 'Unavailable' })
      )
    );
  }

  await Promise.all(tasks);

  // Merge in curated local matches so search always works even without keys or on rate limit
  const fallbackPool = [
    ...(type === 'all' || type === 'crypto'
      ? KNOWN_CRYPTO.map((c) => ({ symbol: c.symbol, name: c.name, type: 'crypto', coingeckoId: c.coingeckoId }))
      : []),
    ...(type === 'all' || type === 'stock'
      ? KNOWN_STOCKS.map((s) => ({ symbol: s.symbol, name: s.name, type: 'stock', coingeckoId: null }))
      : []),
  ];

  const fallbackMatches = fallbackPool.filter(
    (item) =>
      item.symbol.toLowerCase().includes(qLower) || item.name.toLowerCase().includes(qLower)
  );

  const seen = new Set();
  const merged = [];
  for (const item of [...fallbackMatches, ...results]) {
    const key = `${item.type}:${item.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
    if (merged.length >= 16) break;
  }

  res.json({ results: merged, warnings });
});

app.get('/api/trending', async (_req, res) => {
  try {
    const coins = await getTrendingCrypto();
    res.json({ coins, warnings: [] });
  } catch (err) {
    res.json({
      coins: KNOWN_CRYPTO.slice(0, 6).map((c) => ({
        symbol: c.symbol,
        name: c.name,
        type: 'crypto',
        coingeckoId: c.coingeckoId,
        change24h: null,
      })),
      warnings: [{ source: 'CoinGecko Trending', reason: err.message || 'Unavailable' }],
    });
  }
});
app.get('/api/chart', async (req, res) => {
  const symbol = normalizeSymbol(firstParam(req.query.symbol));
  if (!symbol) {
    return res.status(400).json({ error: 'Invalid ticker symbol' });
  }

  const rawType = firstParam(req.query.type);
  const knownCrypto = KNOWN_CRYPTO_MAP.get(symbol);
  const knownStock = KNOWN_STOCK_MAP.get(symbol);
  const type =
    rawType === 'crypto' || rawType === 'stock'
      ? rawType
      : knownCrypto && !knownStock
        ? 'crypto'
        : 'stock';

  const coingeckoId = normalizeCoinId(firstParam(req.query.coingeckoId)) || null;
  const rawRange = firstParam(req.query.range).toUpperCase();
  const range = VALID_CHART_RANGES.includes(rawRange) ? rawRange : '1D';
  const rawStyle = firstParam(req.query.style).toLowerCase();
  const style = VALID_CHART_STYLES.includes(rawStyle) ? rawStyle : 'line';
  const force = firstParam(req.query.force) === 'true';

  try {
    const chart = await getChartData({ symbol, type, coingeckoId, range, style, force });
    return res.json(chart);
  } catch (err) {
    return res.status(502).json({ error: err.message || 'Chart data unavailable' });
  }
});

app.use(express.static(publicDir, { extensions: ['html'] }));

app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  return res.sendFile(path.join(publicDir, 'index.html'));
});

app.use((err, req, res, _next) => {
  console.error(`[Server Error] ${req.method} ${req.path}:`, err.message);
  if (req.path.startsWith('/api/')) {
    return res.status(500).json({ error: 'Internal server error' });
  }
  return res.status(500).send('Internal server error');
});

app.listen(config.port, () => {
  console.log(`PulseTicker running at http://localhost:${config.port}`);
});
