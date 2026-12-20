const SYMBOL_RE = /^[A-Z0-9.\-]{1,12}$/;
const COINGECKO_ID_RE = /^[a-z0-9\-]{1,64}$/;
const SAFE_NAME_RE = /[^a-zA-Z0-9 .&'()\-/+]/g;

const HTML_ENTITIES = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&#8217;': "'",
  '&#8216;': "'",
  '&#8220;': '"',
  '&#8221;': '"',
  '&#8211;': '-',
  '&#8212;': '-',
  '&#8230;': '...',
};

export function firstParam(value) {
  if (Array.isArray(value)) return String(value[0] ?? '');
  return value === undefined || value === null ? '' : String(value);
}

export function normalizeSymbol(raw) {
  const cleaned = String(raw || '').trim().toUpperCase();
  return SYMBOL_RE.test(cleaned) ? cleaned : null;
}

export function normalizeCoinId(raw) {
  const cleaned = String(raw || '').trim().toLowerCase();
  return COINGECKO_ID_RE.test(cleaned) ? cleaned : null;
}

export function sanitizeName(raw, maxLen = 40) {
  return String(raw || '')
    .replace(SAFE_NAME_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeSearchQuery(raw) {
  return String(raw || '')
    .replace(/[^a-zA-Z0-9 .&\-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&(?:[a-z]+|#\d+|#x[0-9a-f]+);/gi, (entity) => {
      const lower = entity.toLowerCase();
      if (HTML_ENTITIES[lower]) return HTML_ENTITIES[lower];
      if (lower.startsWith('&#x')) {
        const code = Number.parseInt(lower.slice(3, -1), 16);
        return Number.isFinite(code) && code > 31 && code < 0x110000 ? String.fromCodePoint(code) : '';
      }
      if (lower.startsWith('&#')) {
        const code = Number.parseInt(lower.slice(2, -1), 10);
        return Number.isFinite(code) && code > 31 && code < 0x110000 ? String.fromCodePoint(code) : '';
      }
      return entity;
    });
}

export function stripHtml(raw, maxLen = 240) {
  if (!raw) return '';
  const withoutTags = String(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ');
  const decoded = decodeHtmlEntities(withoutTags)
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (decoded.length <= maxLen) return decoded;
  return `${decoded.slice(0, maxLen - 1).trimEnd()}…`;
}

export function sanitizeHttpUrl(raw) {
  if (!raw) return null;
  try {
    const parsed = new URL(String(raw).trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function canonicalizeUrl(raw) {
  const safe = sanitizeHttpUrl(raw);
  if (!safe) return '';
  const parsed = new URL(safe);
  parsed.hash = '';
  parsed.hostname = parsed.hostname.replace(/^www\./i, '').toLowerCase();
  const dropPrefixes = ['utm_', 'fbclid', 'gclid', 'mc_', 'ncid', 'ocid', 'guccounter', 'guce_', 'ref'];
  for (const key of [...parsed.searchParams.keys()]) {
    if (dropPrefixes.some((p) => key.toLowerCase().startsWith(p))) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  return parsed.href;
}

export function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
