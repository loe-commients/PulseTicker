function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function safeExternalUrl(raw) {
  try {
    const parsed = new URL(String(raw || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function formatPrice(num) {
  if (typeof num !== 'number' || !Number.isFinite(num)) return '—';
  if (num >= 1000) return `$${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  if (num >= 1) return `$${num.toFixed(2)}`;
  if (num >= 0.01) return `$${num.toFixed(4)}`;
  return `$${num.toFixed(6)}`;
}

export function formatChange(pct) {
  if (typeof pct !== 'number' || !Number.isFinite(pct)) return { text: '—', cls: 'change-flat' };
  const arrow = pct > 0 ? '▲' : pct < 0 ? '▼' : '';
  const sign = pct > 0 ? '+' : '';
  const cls = pct > 0 ? 'change-up' : pct < 0 ? 'change-down' : 'change-flat';
  return { text: `${arrow} ${sign}${pct.toFixed(2)}%`.trim(), cls };
}

export function timeAgo(iso) {
  if (!iso) return 'Date n/a';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Date n/a';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString();
}

export function renderWarnings(container, warnings) {
  container.replaceChildren();
  if (!warnings.length) {
    container.classList.add('hidden');
    return;
  }
  const unique = new Map();
  for (const w of warnings) {
    if (w?.source) unique.set(w.source, w.reason || 'Unavailable');
  }
  const label = el('strong', '', 'Source warning: ');
  container.appendChild(label);
  const details = [...unique.entries()].map(([src, reason]) => `${src} (${reason})`).join(' · ');
  container.appendChild(document.createTextNode(details));
  container.classList.remove('hidden');
}

export function renderWatchlist(container, watchlist, prices, selectedAsset, callbacks) {
  container.replaceChildren();

  if (!watchlist.length) {
    container.appendChild(
      el('li', 'watchlist-empty-note', 'No assets yet. Use the search box above to add coins or stocks.')
    );
    return;
  }

  for (const asset of watchlist) {
    const li = el('li', `asset-row${selectedAsset === asset.symbol ? ' active' : ''}`);
    li.setAttribute('role', 'button');
    li.setAttribute('tabindex', '0');
    li.addEventListener('click', () => callbacks.onSelect(asset.symbol));
    li.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        callbacks.onSelect(asset.symbol);
      }
    });

    const info = el('div', 'asset-info');
    const top = el('div', 'asset-top');
    top.appendChild(el('span', 'asset-symbol', asset.symbol));
    top.appendChild(
      el('span', `type-badge${asset.type === 'crypto' ? ' crypto' : ''}`, asset.type === 'crypto' ? 'Crypto' : 'Stock')
    );
    info.appendChild(top);
    info.appendChild(el('span', 'asset-name', asset.name));

    const right = el('div', 'asset-right');
    const priceData = prices[asset.symbol];
    const priceCol = el('div', 'asset-price-col');
    priceCol.appendChild(el('div', 'asset-price', priceData ? formatPrice(priceData.price) : '—'));
    const change = formatChange(priceData?.change24h);
    priceCol.appendChild(el('div', `asset-change ${change.cls}`, change.text));

    const chartBtn = document.createElement('button');
    chartBtn.type = 'button';
    chartBtn.className = 'chart-row-btn';
    chartBtn.setAttribute('aria-label', `View live chart for ${asset.symbol}`);
    chartBtn.title = `View live chart for ${asset.symbol}`;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '15');
    svg.setAttribute('height', '15');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    poly.setAttribute('points', '3 17 9 11 13 15 21 7');
    svg.appendChild(poly);
    chartBtn.appendChild(svg);
    chartBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onChart(asset.symbol);
    });

    const removeBtn = el('button', 'remove-btn', '×');
    removeBtn.type = 'button';
    removeBtn.setAttribute('aria-label', `Remove ${asset.symbol}`);
    removeBtn.title = `Remove ${asset.symbol}`;
    removeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      callbacks.onRemove(asset.symbol);
    });

    right.append(priceCol, chartBtn, removeBtn);
    li.append(info, right);
    container.appendChild(li);
  }
}

export function renderSearchResults(container, results, watchlist, onAdd) {
  container.replaceChildren();
  if (!results.length) {
    container.appendChild(el('div', 'watchlist-empty-note', 'No matching coins or stocks found.'));
    container.classList.remove('hidden');
    return;
  }

  const savedKeys = new Set(watchlist.map((w) => w.symbol));

  for (const item of results) {
    const btn = el('button', 'search-item');
    btn.type = 'button';
    btn.setAttribute('role', 'option');

    const main = el('div', 'search-item-main');
    main.appendChild(el('span', 'search-item-symbol', item.symbol));
    main.appendChild(el('span', 'search-item-name', item.name));

    const rightLabel = savedKeys.has(item.symbol)
      ? el('span', 'type-badge', 'Added')
      : el('span', `type-badge${item.type === 'crypto' ? ' crypto' : ''}`, item.type === 'crypto' ? 'Crypto' : 'Stock');

    btn.append(main, rightLabel);
    btn.addEventListener('click', () => onAdd(item));
    container.appendChild(btn);
  }
  container.classList.remove('hidden');
}

export function renderSkeletons(container, count = 5) {
  container.replaceChildren();
  for (let i = 0; i < count; i += 1) {
    const card = el('div', 'skeleton-card');
    card.setAttribute('aria-hidden', 'true');
    card.append(
      el('div', 'skeleton-line skeleton-sm'),
      el('div', 'skeleton-line skeleton-lg'),
      el('div', 'skeleton-line'),
      el('div', 'skeleton-line skeleton-md')
    );
    container.appendChild(card);
  }
}

export function renderEmptyWatchlist(container, starterAssets, onAdd) {
  container.replaceChildren();
  const box = el('div', 'empty-state');
  box.appendChild(el('h3', '', 'Build your market watchlist'));
  box.appendChild(
    el(
      'p',
      '',
      'Search for any crypto coin (e.g. BTC, ETH, SOL) or stock ticker (e.g. NVDA, AAPL, MU) in the Watchlist panel to stream live prices and news. Or start quickly below:'
    )
  );
  const grid = el('div', 'starter-grid');
  for (const asset of starterAssets) {
    const btn = el('button', 'chip-btn', `+ ${asset.symbol} · ${asset.name}`);
    btn.type = 'button';
    btn.addEventListener('click', () => onAdd(asset));
    grid.appendChild(btn);
  }
  box.appendChild(grid);
  container.appendChild(box);
}

export function renderArticles(container, articles, { highlightIds = new Set(), onAssetClick }) {
  container.replaceChildren();

  if (!articles.length) {
    const box = el('div', 'empty-state');
    box.appendChild(el('h3', '', 'No matching articles'));
    box.appendChild(
      el('p', '', 'Try widening the time range, clearing your keyword filter, or adding another asset.')
    );
    container.appendChild(box);
    return;
  }

  for (const art of articles) {
    const href = safeExternalUrl(art.url);
    if (!href) continue;

    const card = el('article', `article-card${highlightIds.has(art.id) ? ' fade-in' : ''}`);

    const meta = el('div', 'article-meta');
    meta.appendChild(el('span', 'source-pill', art.source));

    const timeEl = el('time', 'article-time', timeAgo(art.publishedAt));
    if (art.publishedAt) {
      timeEl.setAttribute('datetime', art.publishedAt);
      timeEl.title = new Date(art.publishedAt).toLocaleString();
    }
    meta.appendChild(timeEl);

    if (art.sentiment && art.sentiment.label) {
      const sLabel = art.sentiment.label;
      const badge = el('span', `sentiment-badge sentiment-${sLabel}`, sLabel);
      if (typeof art.sentiment.score === 'number') {
        badge.title = `Entity sentiment score: ${art.sentiment.score.toFixed(2)} (-1 to +1)`;
      }
      meta.appendChild(badge);
    }

    const heading = el('h2', 'article-title');
    const titleLink = el('a', '', art.title);
    titleLink.href = href;
    titleLink.target = '_blank';
    titleLink.rel = 'noopener noreferrer';
    heading.appendChild(titleLink);

    card.append(meta, heading);

    if (art.snippet) {
      card.appendChild(el('p', 'article-snippet', art.snippet));
    }

    const footer = el('div', 'article-footer');
    const tagRow = el('div', 'asset-tags');
    for (const sym of art.matchedAssets || []) {
      const tag = el('button', 'asset-tag', `$${sym}`);
      tag.type = 'button';
      tag.addEventListener('click', () => onAssetClick(sym));
      tagRow.appendChild(tag);
    }

    const creditLink = el('a', 'read-link', `Read at ${art.source} ↗`);
    creditLink.href = href;
    creditLink.target = '_blank';
    creditLink.rel = 'noopener noreferrer';

    footer.append(tagRow, creditLink);
    card.appendChild(footer);
    container.appendChild(card);
  }
}

export function refreshRelativeTimes(container) {
  for (const timeEl of container.querySelectorAll('time[datetime]')) {
    const iso = timeEl.getAttribute('datetime');
    timeEl.textContent = timeAgo(iso);
  }
}
