import Parser from 'rss-parser';
import { config, GENERAL_RSS_FEEDS, PER_TICKER_RSS_TEMPLATES } from '../config.js';
import { createArticle } from '../utils/articles.js';
import { cache } from '../utils/cache.js';

const parser = new Parser({
  timeout: config.timeouts.rssMs,
  headers: {
    'User-Agent': config.userAgent,
    Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
  },
});

async function fetchFeed(feedDef, forcedAssets = [], { force = false } = {}) {
  return cache.getOrFetch(
    `rss:${feedDef.id}`,
    config.cacheTtlMs,
    async () => {
      const parsed = await parser.parseURL(feedDef.url);
      const items = Array.isArray(parsed.items) ? parsed.items : [];
      return items
        .slice(0, 30)
        .map((item) =>
          createArticle({
            title: item.title,
            snippet: item.contentSnippet || item.summary || item.content || '',
            url: item.link || item.guid,
            source: feedDef.name,
            sourceType: 'rss',
            assetType: feedDef.assetType,
            matchedAssets: forcedAssets,
            publishedAt: item.isoDate || item.pubDate || null,
          })
        )
        .filter(Boolean);
    },
    { force }
  );
}

export async function getAllRssNews({ stockSymbols = [], includeCrypto = true, includeStock = true, force = false } = {}) {
  const jobs = [];

  for (const feed of GENERAL_RSS_FEEDS) {
    if (feed.assetType === 'crypto' && !includeCrypto) continue;
    if (feed.assetType === 'stock' && !includeStock) continue;
    jobs.push({
      label: feed.name,
      promise: fetchFeed(feed, [], { force }),
    });
  }

  const tickerTargets = stockSymbols.slice(0, config.maxPerTickerRssAssets);
  for (const symbol of tickerTargets) {
    for (const tpl of PER_TICKER_RSS_TEMPLATES) {
      jobs.push({
        label: `${tpl.name} (${symbol})`,
        promise: fetchFeed(
          {
            id: `${tpl.id}:${symbol}`,
            name: tpl.name,
            assetType: tpl.assetType,
            url: tpl.buildUrl(symbol),
          },
          [symbol],
          { force }
        ),
      });
    }
  }

  const settled = await Promise.allSettled(jobs.map((j) => j.promise));
  const articles = [];
  const warningMap = new Map();

  settled.forEach((result, i) => {
    const label = jobs[i].label;
    if (result.status === 'fulfilled') {
      articles.push(...result.value.value);
      if (result.value.stale) {
        warningMap.set(label, result.value.error?.message || 'Serving cached copy');
      }
    } else {
      warningMap.set(label, result.reason?.message || 'Feed unavailable');
    }
  });

  const warnings = [...warningMap.entries()].map(([source, reason]) => ({ source, reason }));
  return { articles, warnings };
}
