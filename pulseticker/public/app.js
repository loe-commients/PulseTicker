import { fetchChart, fetchNews, fetchPrices, fetchTrending, searchAssets } from './api.js';
import { createChartController, formatChartPrice } from './chart.js';
import {
  loadAutoRefresh,
  loadChartPrefs,
  loadShowCharts,
  loadTheme,
  loadWatchlist,
  saveAutoRefresh,
  saveChartPrefs,
  saveShowCharts,
  saveTheme,
  saveWatchlist,
  STARTER_ASSETS,
} from './store.js';
import {
  formatChange,
  refreshRelativeTimes,
  renderArticles,
  renderEmptyWatchlist,
  renderSearchResults,
  renderSkeletons,
  renderWarnings,
  renderWatchlist,
} from './ui.js';

const POLL_SECONDS = 60;

const state = {
  watchlist: loadWatchlist(),
  selectedAsset: 'ALL',
  prices: {},
  articles: [],
  pendingArticles: [],
  highlightIds: new Set(),
  warnings: [],
  sources: [],
  autoRefresh: loadAutoRefresh(),
  countdown: POLL_SECONDS,
  loading: false,
  theme: loadTheme(),
  showCharts: loadShowCharts(),
  chartAsset: null,
  chartPrefs: loadChartPrefs(),
  chartData: null,
  chartLoading: false,
  chartError: null,
  filters: {
    type: 'all',
    source: 'all',
    range: 'all',
    keyword: '',
  },
};

let chartRequestId = 0;

const dom = {
  lastUpdated: document.getElementById('lastUpdated'),
  nextRefresh: document.getElementById('nextRefresh'),
  toggleCharts: document.getElementById('toggleCharts'),
  toggleAutoRefresh: document.getElementById('toggleAutoRefresh'),
  manualRefresh: document.getElementById('manualRefresh'),
  themeToggle: document.getElementById('themeToggle'),
  watchlistCount: document.getElementById('watchlistCount'),
  allCount: document.getElementById('allCount'),
  allAssetsBtn: document.getElementById('allAssetsBtn'),
  watchlistItems: document.getElementById('watchlistItems'),
  assetSearch: document.getElementById('assetSearch'),
  searchResults: document.getElementById('searchResults'),
  trendingSection: document.getElementById('trendingSection'),
  trendingChips: document.getElementById('trendingChips'),
  warningsBanner: document.getElementById('warningsBanner'),
  filterType: document.getElementById('filterType'),
  filterSource: document.getElementById('filterSource'),
  filterRange: document.getElementById('filterRange'),
  filterKeyword: document.getElementById('filterKeyword'),
  chartPanel: document.getElementById('chartPanel'),
  chartSymbol: document.getElementById('chartSymbol'),
  chartName: document.getElementById('chartName'),
  chartTypeBadge: document.getElementById('chartTypeBadge'),
  chartPrice: document.getElementById('chartPrice'),
  chartChange: document.getElementById('chartChange'),
  chartExternalLink: document.getElementById('chartExternalLink'),
  closeChartBtn: document.getElementById('closeChartBtn'),
  chartAssetStrip: document.getElementById('chartAssetStrip'),
  chartRanges: document.getElementById('chartRanges'),
  chartStyles: document.getElementById('chartStyles'),
  chartCanvas: document.getElementById('chartCanvas'),
  chartTooltip: document.getElementById('chartTooltip'),
  chartOverlay: document.getElementById('chartOverlay'),
  statStart: document.getElementById('statStart'),
  statHigh: document.getElementById('statHigh'),
  statLow: document.getElementById('statLow'),
  statSource: document.getElementById('statSource'),
  statUpdated: document.getElementById('statUpdated'),
  feedHeading: document.getElementById('feedHeading'),
  articleCount: document.getElementById('articleCount'),
  newArticlesWrap: document.getElementById('newArticlesWrap'),
  loadNewArticles: document.getElementById('loadNewArticles'),
  feedContainer: document.getElementById('feedContainer'),
};

const chartController = createChartController(dom.chartCanvas, dom.chartTooltip);

function getChartAssetObj() {
  if (!state.watchlist.length) return null;
  if (state.chartAsset) {
    const found = state.watchlist.find((w) => w.symbol === state.chartAsset);
    if (found) return found;
  }
  if (state.selectedAsset !== 'ALL') {
    const found = state.watchlist.find((w) => w.symbol === state.selectedAsset);
    if (found) return found;
  }
  return state.watchlist[0];
}

function applyTheme(theme) {
  state.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  dom.themeToggle.textContent = theme === 'dark' ? '☀' : '☾';
  saveTheme(theme);
  if (state.showCharts) {
    chartController.redraw();
  }
}

function updateChartToggleUI() {
  dom.toggleCharts.textContent = state.showCharts ? 'Charts: On' : 'Charts: Off';
  dom.toggleCharts.setAttribute('aria-pressed', String(state.showCharts));
  dom.toggleCharts.classList.toggle('btn-active', state.showCharts);
}

function updateChartButtonsUI() {
  for (const btn of dom.chartRanges.querySelectorAll('[data-range]')) {
    btn.classList.toggle('active', btn.dataset.range === state.chartPrefs.range);
  }
  for (const btn of dom.chartStyles.querySelectorAll('[data-style]')) {
    btn.classList.toggle('active', btn.dataset.style === state.chartPrefs.style);
  }
}

function renderChartPanel() {
  updateChartToggleUI();
  updateChartButtonsUI();

  const asset = getChartAssetObj();
  if (!state.showCharts || !asset) {
    dom.chartPanel.classList.add('hidden');
    return;
  }

  state.chartAsset = asset.symbol;
  dom.chartPanel.classList.remove('hidden');

  dom.chartSymbol.textContent = asset.symbol;
  dom.chartName.textContent = asset.name;
  dom.chartTypeBadge.textContent = asset.type === 'crypto' ? 'Crypto' : 'Stock';
  dom.chartTypeBadge.className = `type-badge${asset.type === 'crypto' ? ' crypto' : ''}`;

  const tvSymbol = asset.type === 'crypto' ? `${asset.symbol}USD` : asset.symbol;
  dom.chartExternalLink.href = `https://www.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`;

  // Show quick-switch chips when browsing the combined feed
  if (state.selectedAsset === 'ALL' && state.watchlist.length > 1) {
    dom.chartAssetStrip.replaceChildren();
    for (const w of state.watchlist) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `chip-btn${w.symbol === asset.symbol ? ' active' : ''}`;
      chip.textContent = w.symbol;
      chip.addEventListener('click', () => {
        state.chartAsset = w.symbol;
        loadChart({ force: false });
      });
      dom.chartAssetStrip.appendChild(chip);
    }
    dom.chartAssetStrip.classList.remove('hidden');
  } else {
    dom.chartAssetStrip.classList.add('hidden');
  }

  const dataMatchesAsset =
    state.chartData &&
    state.chartData.symbol === asset.symbol &&
    state.chartData.range === state.chartPrefs.range &&
    state.chartData.style === state.chartPrefs.style;

  if (state.chartLoading && !dataMatchesAsset) {
    dom.chartOverlay.textContent = `Loading ${asset.symbol} chart…`;
    dom.chartOverlay.className = 'chart-overlay';
    chartController.clear();
  } else if (state.chartError && !dataMatchesAsset) {
    dom.chartOverlay.textContent = state.chartError;
    dom.chartOverlay.className = 'chart-overlay error';
    chartController.clear();
  } else {
    dom.chartOverlay.classList.add('hidden');
  }

  const liveStats = dataMatchesAsset ? state.chartData.stats : null;
  const currency = dataMatchesAsset ? state.chartData.currency : 'USD';
  const fallbackQuote = state.prices[asset.symbol];

  const priceVal = liveStats?.currentPrice ?? fallbackQuote?.price ?? null;
  const changeVal = liveStats?.changePct ?? fallbackQuote?.change24h ?? null;

  dom.chartPrice.textContent = priceVal !== null ? formatChartPrice(priceVal, currency) : '—';
  const formattedChange = formatChange(changeVal);
  const suffix = liveStats ? ` (${state.chartPrefs.range})` : '';
  dom.chartChange.textContent = `${formattedChange.text}${suffix}`;
  dom.chartChange.className = `chart-change ${formattedChange.cls}`;

  dom.statStart.textContent = liveStats?.startPrice != null ? formatChartPrice(liveStats.startPrice, currency) : '—';
  dom.statHigh.textContent = liveStats?.high != null ? formatChartPrice(liveStats.high, currency) : '—';
  dom.statLow.textContent = liveStats?.low != null ? formatChartPrice(liveStats.low, currency) : '—';
  dom.statSource.textContent = dataMatchesAsset
    ? `${state.chartData.source}${state.chartData.stale ? ' (cached)' : ''}`
    : asset.type === 'crypto'
      ? 'CoinGecko'
      : 'Yahoo Finance';
  dom.statUpdated.textContent = dataMatchesAsset
    ? new Date(state.chartData.updatedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';

  if (dataMatchesAsset) {
    chartController.setData(state.chartData);
  }
}

async function loadChart({ force = false } = {}) {
  const asset = getChartAssetObj();
  if (!state.showCharts || !asset) {
    renderChartPanel();
    return;
  }

  state.chartAsset = asset.symbol;
  state.chartLoading = true;
  state.chartError = null;
  const reqId = ++chartRequestId;
  renderChartPanel();

  try {
    const data = await fetchChart({
      symbol: asset.symbol,
      type: asset.type,
      coingeckoId: asset.coingeckoId,
      range: state.chartPrefs.range,
      style: state.chartPrefs.style,
      force,
    });
    if (reqId !== chartRequestId) return;
    state.chartData = data;
    state.chartError = null;
  } catch (err) {
    if (reqId !== chartRequestId) return;
    state.chartError = err.message || 'Unable to load chart data.';
  } finally {
    if (reqId === chartRequestId) {
      state.chartLoading = false;
      renderChartPanel();
    }
  }
}

function updateAutoRefreshUI() {
  dom.toggleAutoRefresh.textContent = state.autoRefresh ? 'Auto: On' : 'Auto: Paused';
  dom.toggleAutoRefresh.setAttribute('aria-pressed', String(state.autoRefresh));
  dom.nextRefresh.textContent = state.autoRefresh ? `${state.countdown}s` : 'Off';
}

function updateSourceDropdown() {
  const prev = state.filters.source;
  const allSources = new Set([...state.sources, ...state.articles.map((a) => a.source)]);
  const sorted = [...allSources].sort();

  dom.filterSource.replaceChildren();
  const defaultOpt = document.createElement('option');
  defaultOpt.value = 'all';
  defaultOpt.textContent = 'All sources';
  dom.filterSource.appendChild(defaultOpt);

  for (const name of sorted) {
    const opt = document.createElement('option');
    opt.value = name;
    opt.textContent = name;
    dom.filterSource.appendChild(opt);
  }

  if (sorted.includes(prev)) {
    dom.filterSource.value = prev;
  } else {
    state.filters.source = 'all';
    dom.filterSource.value = 'all';
  }
}

function getFilteredArticles() {
  const now = Date.now();
  const maxAgeMs =
    state.filters.range === '1h'
      ? 60 * 60 * 1000
      : state.filters.range === '24h'
        ? 24 * 60 * 60 * 1000
        : state.filters.range === '7d'
          ? 7 * 24 * 60 * 60 * 1000
          : null;
  const kw = state.filters.keyword.trim().toLowerCase();

  return state.articles.filter((art) => {
    if (state.selectedAsset !== 'ALL' && !(art.matchedAssets || []).includes(state.selectedAsset)) {
      return false;
    }
    if (state.filters.type !== 'all') {
      if (art.assetType !== 'both' && art.assetType !== state.filters.type) return false;
    }
    if (state.filters.source !== 'all' && art.source !== state.filters.source) {
      return false;
    }
    if (maxAgeMs !== null) {
      const ts = art.publishedAt ? Date.parse(art.publishedAt) : NaN;
      if (Number.isNaN(ts) || now - ts > maxAgeMs) return false;
    }
    if (kw) {
      const hay = `${art.title} ${art.snippet} ${art.source} ${(art.matchedAssets || []).join(' ')}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

function updatePendingBanner() {
  const count = state.pendingArticles.length;
  if (count === 0) {
    dom.newArticlesWrap.classList.add('hidden');
    return;
  }
  dom.loadNewArticles.textContent =
    count === 1 ? '1 new article — Click to load' : `${count} new articles — Click to load`;
  dom.newArticlesWrap.classList.remove('hidden');
}

function renderSidebar() {
  const count = state.watchlist.length;
  dom.watchlistCount.textContent = String(count);
  dom.allCount.textContent = String(count);
  dom.allAssetsBtn.classList.toggle('active', state.selectedAsset === 'ALL');

  renderWatchlist(dom.watchlistItems, state.watchlist, state.prices, state.selectedAsset, {
    onSelect: (symbol) => {
      state.selectedAsset = symbol;
      state.chartAsset = symbol;
      renderSidebar();
      renderFeed();
      if (state.showCharts) loadChart({ force: false });
    },
    onChart: (symbol) => {
      state.selectedAsset = symbol;
      state.chartAsset = symbol;
      state.showCharts = true;
      saveShowCharts(true);
      renderSidebar();
      renderFeed();
      loadChart({ force: false });
    },
    onRemove: (symbol) => removeAsset(symbol),
  });
}

function renderFeed() {
  if (!state.watchlist.length) {
    dom.feedHeading.textContent = 'Welcome to PulseTicker';
    dom.articleCount.textContent = '';
    dom.newArticlesWrap.classList.add('hidden');
    renderEmptyWatchlist(dom.feedContainer, STARTER_ASSETS, addAsset);
    return;
  }

  dom.feedHeading.textContent =
    state.selectedAsset === 'ALL' ? 'All my assets' : `${state.selectedAsset} News`;

  if (state.loading && state.articles.length === 0) {
    dom.articleCount.textContent = 'Loading…';
    renderSkeletons(dom.feedContainer, 5);
    return;
  }

  const filtered = getFilteredArticles();
  dom.articleCount.textContent = `${filtered.length} article${filtered.length === 1 ? '' : 's'}`;
  renderArticles(dom.feedContainer, filtered, {
    highlightIds: state.highlightIds,
    onAssetClick: (symbol) => {
      state.selectedAsset = symbol;
      state.chartAsset = symbol;
      renderSidebar();
      renderFeed();
      if (state.showCharts) loadChart({ force: false });
    },
  });
  updatePendingBanner();
}

function addAsset(item) {
  const normalized = {
    symbol: String(item.symbol || '').toUpperCase(),
    name: String(item.name || item.symbol || ''),
    type: item.type === 'crypto' ? 'crypto' : 'stock',
    coingeckoId: item.coingeckoId || null,
  };
  if (!normalized.symbol) return;
  if (state.watchlist.some((w) => w.symbol === normalized.symbol)) {
    dom.searchResults.classList.add('hidden');
    dom.assetSearch.value = '';
    state.selectedAsset = normalized.symbol;
    state.chartAsset = normalized.symbol;
    renderSidebar();
    renderFeed();
    if (state.showCharts) loadChart({ force: false });
    return;
  }
  if (state.watchlist.length >= 20) {
    renderWarnings(dom.warningsBanner, [{ source: 'Watchlist', reason: 'Maximum of 20 assets reached' }]);
    return;
  }

  state.watchlist = [...state.watchlist, normalized];
  if (!state.chartAsset) state.chartAsset = normalized.symbol;
  saveWatchlist(state.watchlist);
  dom.searchResults.classList.add('hidden');
  dom.assetSearch.value = '';
  renderSidebar();
  loadAll({ mode: 'replace', force: false });
}

function removeAsset(symbol) {
  state.watchlist = state.watchlist.filter((w) => w.symbol !== symbol);
  saveWatchlist(state.watchlist);
  delete state.prices[symbol];

  if (state.selectedAsset === symbol) {
    state.selectedAsset = 'ALL';
  }
  if (state.chartAsset === symbol) {
    state.chartAsset = state.watchlist[0]?.symbol || null;
    state.chartData = null;
  }
  if (!state.watchlist.length) {
    state.articles = [];
    state.pendingArticles = [];
    state.warnings = [];
    state.chartData = null;
    renderWarnings(dom.warningsBanner, []);
    dom.lastUpdated.textContent = 'Not updated yet';
  }
  renderSidebar();
  renderChartPanel();
  if (state.watchlist.length) {
    loadAll({ mode: 'replace', force: false });
  } else {
    renderFeed();
  }
}

async function loadAll({ mode = 'replace', force = false } = {}) {
  if (!state.watchlist.length) {
    renderFeed();
    renderChartPanel();
    return;
  }

  if (state.loading && mode === 'poll') return;
  state.loading = true;
  dom.manualRefresh.disabled = true;

  if (mode === 'replace' && state.articles.length === 0) {
    renderFeed();
  }

  try {
    const tasks = [
      fetchNews(state.watchlist, { force }),
      fetchPrices(state.watchlist, { force }),
    ];
    if (state.showCharts) {
      loadChart({ force });
    }

    const [newsResult, priceResult] = await Promise.allSettled(tasks);
    const combinedWarnings = [];

    if (priceResult.status === 'fulfilled') {
      state.prices = { ...priceResult.value.prices };
      combinedWarnings.push(...(priceResult.value.warnings || []));
    } else {
      combinedWarnings.push({
        source: 'Prices',
        reason: priceResult.reason?.message || 'Unable to load prices',
      });
    }

    if (newsResult.status === 'fulfilled') {
      const incoming = newsResult.value.articles || [];
      state.sources = newsResult.value.sources || [];
      combinedWarnings.push(...(newsResult.value.warnings || []));

      if (mode === 'poll' && state.articles.length > 0) {
        const knownIds = new Set([
          ...state.articles.map((a) => a.id),
          ...state.pendingArticles.map((a) => a.id),
        ]);
        const brandNew = incoming.filter((a) => !knownIds.has(a.id));
        if (brandNew.length > 0) {
          state.pendingArticles = [...brandNew, ...state.pendingArticles];
          updatePendingBanner();
        }
      } else {
        state.articles = incoming;
        state.pendingArticles = [];
        state.highlightIds = new Set(incoming.slice(0, 6).map((a) => a.id));
      }
      updateSourceDropdown();
    } else {
      combinedWarnings.push({
        source: 'News Feed',
        reason: newsResult.reason?.message || 'Unable to load news',
      });
    }

    state.warnings = combinedWarnings;
    renderWarnings(dom.warningsBanner, state.warnings);
    dom.lastUpdated.textContent = `Updated ${new Date().toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })}`;
    state.countdown = POLL_SECONDS;
    updateAutoRefreshUI();
  } finally {
    state.loading = false;
    dom.manualRefresh.disabled = false;
    renderSidebar();
    renderChartPanel();
    if (mode !== 'poll' || state.articles.length === 0) {
      renderFeed();
    }
  }
}

async function initTrending() {
  try {
    const data = await fetchTrending();
    const coins = (data.coins || []).slice(0, 6);
    if (!coins.length) return;
    dom.trendingChips.replaceChildren();
    for (const c of coins) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = `+ ${c.symbol}`;
      btn.title = `${c.name} (Trending)`;
      btn.addEventListener('click', () => addAsset(c));
      dom.trendingChips.appendChild(btn);
    }
    dom.trendingSection.classList.remove('hidden');
  } catch {
    // Non-critical widget — fail silently
  }
}

// Event Wiring
dom.themeToggle.addEventListener('click', () => {
  applyTheme(state.theme === 'dark' ? 'light' : 'dark');
});

dom.toggleCharts.addEventListener('click', () => {
  state.showCharts = !state.showCharts;
  saveShowCharts(state.showCharts);
  if (state.showCharts) {
    loadChart({ force: false });
  } else {
    renderChartPanel();
  }
});

dom.closeChartBtn.addEventListener('click', () => {
  state.showCharts = false;
  saveShowCharts(false);
  renderChartPanel();
});

dom.chartRanges.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-range]');
  if (!btn) return;
  state.chartPrefs = { ...state.chartPrefs, range: btn.dataset.range };
  saveChartPrefs(state.chartPrefs);
  loadChart({ force: false });
});

dom.chartStyles.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-style]');
  if (!btn) return;
  state.chartPrefs = { ...state.chartPrefs, style: btn.dataset.style };
  saveChartPrefs(state.chartPrefs);
  loadChart({ force: false });
});

dom.toggleAutoRefresh.addEventListener('click', () => {
  state.autoRefresh = !state.autoRefresh;
  saveAutoRefresh(state.autoRefresh);
  if (state.autoRefresh) state.countdown = POLL_SECONDS;
  updateAutoRefreshUI();
});

dom.manualRefresh.addEventListener('click', () => {
  loadAll({ mode: 'replace', force: true });
});

dom.allAssetsBtn.addEventListener('click', () => {
  state.selectedAsset = 'ALL';
  renderSidebar();
  renderFeed();
  renderChartPanel();
});

dom.loadNewArticles.addEventListener('click', () => {
  const newIds = new Set(state.pendingArticles.map((a) => a.id));
  const mergedMap = new Map();
  for (const a of [...state.pendingArticles, ...state.articles]) {
    if (!mergedMap.has(a.id)) mergedMap.set(a.id, a);
  }
  state.articles = [...mergedMap.values()].sort((a, b) => {
    const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
    const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
    return tb - ta;
  });
  state.pendingArticles = [];
  state.highlightIds = newIds;
  updateSourceDropdown();
  renderFeed();
});

for (const [key, control] of [
  ['type', dom.filterType],
  ['source', dom.filterSource],
  ['range', dom.filterRange],
]) {
  control.addEventListener('change', () => {
    state.filters[key] = control.value;
    state.highlightIds = new Set();
    renderFeed();
  });
}

dom.filterKeyword.addEventListener('input', () => {
  state.filters.keyword = dom.filterKeyword.value;
  state.highlightIds = new Set();
  renderFeed();
});

// Debounced live symbol search
let searchTimer = null;
dom.assetSearch.addEventListener('input', () => {
  clearTimeout(searchTimer);
  const q = dom.assetSearch.value.trim();
  if (!q) {
    dom.searchResults.classList.add('hidden');
    return;
  }
  searchTimer = setTimeout(async () => {
    try {
      const data = await searchAssets(q, 'all');
      renderSearchResults(dom.searchResults, data.results || [], state.watchlist, addAsset);
    } catch {
      dom.searchResults.classList.add('hidden');
    }
  }, 220);
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-wrap')) {
    dom.searchResults.classList.add('hidden');
  }
});

// 1-second tick for countdown & 60s auto-refresh poll
setInterval(() => {
  if (!state.autoRefresh || !state.watchlist.length || state.loading) return;
  state.countdown -= 1;
  if (state.countdown <= 0) {
    state.countdown = POLL_SECONDS;
    loadAll({ mode: 'poll', force: false });
  }
  updateAutoRefreshUI();
}, 1000);

// Keep "time ago" timestamps fresh without re-rendering cards
setInterval(() => {
  refreshRelativeTimes(dom.feedContainer);
}, 30000);

// Boot
applyTheme(state.theme);
updateAutoRefreshUI();
renderSidebar();
renderFeed();
renderChartPanel();
initTrending();
if (state.watchlist.length) {
  loadAll({ mode: 'replace', force: false });
}
