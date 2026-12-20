const WATCHLIST_KEY = 'pulseticker.watchlist.v1';
const THEME_KEY = 'pulseticker.theme.v1';
const AUTOREFRESH_KEY = 'pulseticker.autorefresh.v1';
const SHOW_CHARTS_KEY = 'pulseticker.showcharts.v1';
const CHART_PREFS_KEY = 'pulseticker.chartprefs.v1';

const VALID_RANGES = ['1D', '1W', '1M', '3M', '1Y'];
const VALID_STYLES = ['line', 'candle'];

export const STARTER_ASSETS = [
  { symbol: 'BTC', name: 'Bitcoin', type: 'crypto', coingeckoId: 'bitcoin' },
  { symbol: 'ETH', name: 'Ethereum', type: 'crypto', coingeckoId: 'ethereum' },
  { symbol: 'SOL', name: 'Solana', type: 'crypto', coingeckoId: 'solana' },
  { symbol: 'NVDA', name: 'NVIDIA', type: 'stock', coingeckoId: null },
  { symbol: 'AAPL', name: 'Apple', type: 'stock', coingeckoId: null },
  { symbol: 'MU', name: 'Micron Technology', type: 'stock', coingeckoId: null },
];

export function loadWatchlist() {
  try {
    const raw = localStorage.getItem(WATCHLIST_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item.symbol === 'string' &&
        /^[A-Z0-9.\-]{1,12}$/.test(item.symbol) &&
        (item.type === 'crypto' || item.type === 'stock')
    );
  } catch {
    return [];
  }
}

export function saveWatchlist(list) {
  try {
    localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadTheme() {
  try {
    const theme = localStorage.getItem(THEME_KEY);
    return theme === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function saveTheme(theme) {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage errors
  }
}

export function loadAutoRefresh() {
  try {
    const val = localStorage.getItem(AUTOREFRESH_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function saveAutoRefresh(enabled) {
  try {
    localStorage.setItem(AUTOREFRESH_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

export function loadShowCharts() {
  try {
    return localStorage.getItem(SHOW_CHARTS_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveShowCharts(enabled) {
  try {
    localStorage.setItem(SHOW_CHARTS_KEY, String(enabled));
  } catch {
    // Ignore storage errors
  }
}

export function loadChartPrefs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHART_PREFS_KEY) || '{}');
    return {
      range: VALID_RANGES.includes(parsed?.range) ? parsed.range : '1D',
      style: VALID_STYLES.includes(parsed?.style) ? parsed.style : 'line',
    };
  } catch {
    return { range: '1D', style: 'line' };
  }
}

export function saveChartPrefs(prefs) {
  try {
    localStorage.setItem(CHART_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}
