import crypto from 'node:crypto';
import { KNOWN_CRYPTO_MAP, KNOWN_STOCK_MAP } from '../config.js';
import { canonicalizeUrl, escapeRegex, sanitizeHttpUrl, stripHtml } from './sanitize.js';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'to', 'in', 'on', 'of', 'for', 'and', 'or', 'is', 'are',
  'as', 'at', 'by', 'with', 'from', 'after', 'over', 'into', 'amid', 'its',
  'new', 'that', 'this', 'says', 'will', 'how', 'why', 'what', 'now', 'be',
]);

export function sentimentFromScore(score) {
  if (typeof score !== 'number' || Number.isNaN(score)) return null;
  const rounded = Math.round(score * 100) / 100;
  if (rounded >= 0.15) return { label: 'bullish', score: rounded };
  if (rounded <= -0.15) return { label: 'bearish', score: rounded };
  return { label: 'neutral', score: rounded };
}

export function normalizeDate(raw) {
  if (!raw) return null;
  if (typeof raw === 'number') {
    const ms = raw < 1e12 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function createArticle({
  title,
  snippet,
  url,
  source,
  sourceType = 'rss',
  assetType = 'crypto',
  matchedAssets = [],
  publishedAt = null,
  sentiment = null,
}) {
  const safeUrl = sanitizeHttpUrl(url);
  const cleanTitle = stripHtml(title, 220);
  if (!safeUrl || !cleanTitle) return null;

  const canonicalUrl = canonicalizeUrl(safeUrl);
  const id = crypto
    .createHash('sha256')
    .update(canonicalUrl || cleanTitle.toLowerCase())
    .digest('hex')
    .slice(0, 16);

  return {
    id,
    title: cleanTitle,
    snippet: stripHtml(snippet, 240),
    url: safeUrl,
    source: stripHtml(source || 'Unknown Source', 48),
    sourceType,
    assetType,
    matchedAssets: [...new Set(matchedAssets)],
    publishedAt: normalizeDate(publishedAt),
    sentiment: sentiment || null,
  };
}

/**
 * Builds accurate matchers per watchlist asset to avoid short-ticker false positives.
 */
export function buildAssetMatchers(assets) {
  return assets.map((asset) => {
    const sym = asset.symbol;
    const known = asset.type === 'crypto' ? KNOWN_CRYPTO_MAP.get(sym) : KNOWN_STOCK_MAP.get(sym);
    const terms = new Set();

    if (asset.name && asset.name.length >= 3) {
      terms.add(asset.name.toLowerCase());
    }
    if (known?.name) terms.add(known.name.toLowerCase());
    if (known?.aliases) {
      for (const alias of known.aliases) terms.add(alias.toLowerCase());
    }

    // Remove generic words that cause noisy matches
    terms.delete('strategy');
    terms.delete('block');

    const termPatterns = [...terms]
      .filter((t) => t.length >= 3)
      .map((t) => new RegExp(`\\b${escapeRegex(t)}\\b`, 'i'));

    // Short tickers (<=3 chars) match case-sensitively or with "$" prefix (e.g., "MU" or "$MU")
    const symbolPattern =
      sym.length <= 3
        ? new RegExp(`(?:^|[\\s($.,;:!?'"/\\-])(?:\\$)?${escapeRegex(sym)}(?=[\\s).,;:!?'"/\\-]|$)`)
        : new RegExp(`\\b\\$?${escapeRegex(sym)}\\b`, 'i');

    return { symbol: sym, type: asset.type, symbolPattern, termPatterns };
  });
}

export function matchAssetsForArticle(article, matchers) {
  const haystack = `${article.title} ${article.snippet || ''}`;
  const found = new Set(article.matchedAssets || []);

  for (const m of matchers) {
    if (found.has(m.symbol)) continue;
    const symMatch = m.symbolPattern.test(haystack);
    const nameMatch = m.termPatterns.some((re) => re.test(haystack));
    if (symMatch || nameMatch) {
      found.add(m.symbol);
    }
  }

  return [...found];
}

function titleTokens(title) {
  return new Set(
    String(title || '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
  );
}

function jaccard(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let intersection = 0;
  for (const item of setA) {
    if (setB.has(item)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function mergePair(existing, candidate) {
  const preferred =
    (!existing.sentiment && candidate.sentiment) ||
    (candidate.snippet.length > existing.snippet.length + 30 && existing.sentiment === candidate.sentiment)
      ? candidate
      : existing;
  const secondary = preferred === existing ? candidate : existing;

  const mergedTypes =
    existing.assetType === candidate.assetType ? existing.assetType : 'both';

  return {
    ...preferred,
    assetType: mergedTypes,
    snippet: preferred.snippet || secondary.snippet,
    publishedAt: preferred.publishedAt || secondary.publishedAt,
    sentiment: preferred.sentiment || secondary.sentiment,
    matchedAssets: [...new Set([...existing.matchedAssets, ...candidate.matchedAssets])],
  };
}

export function deduplicateAndSort(articles) {
  const byUrl = new Map();
  for (const art of articles) {
    if (!art) continue;
    const key = canonicalizeUrl(art.url);
    if (byUrl.has(key)) {
      byUrl.set(key, mergePair(byUrl.get(key), art));
    } else {
      byUrl.set(key, art);
    }
  }

  const unique = [];
  const tokenCache = [];

  for (const art of byUrl.values()) {
    const tokens = titleTokens(art.title);
    let dupIndex = -1;

    for (let i = 0; i < unique.length; i += 1) {
      if (jaccard(tokens, tokenCache[i]) >= 0.78) {
        dupIndex = i;
        break;
      }
    }

    if (dupIndex >= 0) {
      unique[dupIndex] = mergePair(unique[dupIndex], art);
      tokenCache[dupIndex] = titleTokens(unique[dupIndex].title);
    } else {
      unique.push(art);
      tokenCache.push(tokens);
    }
  }

  return unique.sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return tb - ta;
  });
}
