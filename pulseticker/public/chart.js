function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function formatChartPrice(num, currency = 'USD') {
  if (typeof num !== 'number' || !Number.isFinite(num)) return '—';
  const prefix = currency === 'USD' ? '$' : `${currency} `;
  if (Math.abs(num) >= 1000) {
    return `${prefix}${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (Math.abs(num) >= 1) return `${prefix}${num.toFixed(2)}`;
  if (Math.abs(num) >= 0.01) return `${prefix}${num.toFixed(4)}`;
  return `${prefix}${num.toFixed(6)}`;
}

export function formatVolume(num) {
  if (typeof num !== 'number' || !Number.isFinite(num) || num <= 0) return null;
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return `${Math.round(num)}`;
}

function formatAxisTime(ts, range) {
  const d = new Date(ts);
  if (range === '1D') {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (range === '1W') {
    return d.toLocaleDateString([], { weekday: 'short' }) +
      ' ' +
      d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  if (range === '1Y') {
    return d.toLocaleDateString([], { month: 'short', year: '2-digit' });
  }
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatTooltipTime(ts, range) {
  const d = new Date(ts);
  if (range === '1D' || range === '1W') {
    return d.toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  return d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function getPalette() {
  const cs = getComputedStyle(document.documentElement);
  const read = (name, fallback) => cs.getPropertyValue(name).trim() || fallback;
  return {
    text: read('--text', '#f1f5f9'),
    muted: read('--text-muted', '#94a3b8'),
    border: read('--border', '#1e293b'),
    green: read('--green', '#22c55e'),
    red: read('--red', '#ef4444'),
    accent: read('--accent', '#6366f1'),
    mono: read('--font-mono', 'ui-monospace, monospace'),
    sans: read('--font-sans', 'system-ui, sans-serif'),
  };
}

function hexOrColorWithAlpha(color, alpha) {
  const hex = color.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const num = Number.parseInt(hex[1], 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return color;
}

export function createChartController(canvas, tooltipEl) {
  const ctx = canvas.getContext('2d');
  let currentData = null;
  let hoverIndex = -1;
  let width = 0;
  let height = 0;

  const layout = {
    padLeft: 12,
    padRight: 74,
    padTop: 18,
    padBottom: 28,
  };

  function renderTooltip(point, px, py, data) {
    tooltipEl.replaceChildren();
    tooltipEl.appendChild(el('div', 'ct-time', formatTooltipTime(point.t, data.range)));

    if (data.style === 'candle') {
      const grid = el('div', 'ct-ohlc');
      const entries = [
        ['O', formatChartPrice(point.o, data.currency)],
        ['H', formatChartPrice(point.h, data.currency)],
        ['L', formatChartPrice(point.l, data.currency)],
        ['C', formatChartPrice(point.c, data.currency)],
      ];
      for (const [label, value] of entries) {
        const row = el('div', 'ct-ohlc-item');
        row.append(el('span', 'ct-label', label), el('span', 'ct-val', value));
        grid.appendChild(row);
      }
      tooltipEl.appendChild(grid);
    } else {
      tooltipEl.appendChild(el('div', 'ct-price', formatChartPrice(point.p, data.currency)));
    }

    const volStr = formatVolume(point.v);
    if (volStr) {
      tooltipEl.appendChild(el('div', 'ct-vol', `Vol: ${volStr}`));
    }

    tooltipEl.classList.remove('hidden');

    const tipW = tooltipEl.offsetWidth || 130;
    const tipH = tooltipEl.offsetHeight || 60;
    const placeLeft = px + 14 + tipW > width - layout.padRight;
    const left = placeLeft ? Math.max(8, px - tipW - 14) : Math.min(width - tipW - 8, px + 14);
    const top = clamp(py - tipH / 2, 8, Math.max(8, height - tipH - 8));

    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.top = `${top}px`;
  }

  function hideTooltip() {
    tooltipEl.classList.add('hidden');
  }

  function draw() {
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;

    const targetW = Math.floor(width * dpr);
    const targetH = Math.floor(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    if (!currentData || !Array.isArray(currentData.points) || !currentData.points.length) {
      hideTooltip();
      return;
    }

    const palette = getPalette();
    const { points, style, range, stats, currency } = currentData;
    const n = points.length;

    const plotLeft = layout.padLeft;
    const plotRight = width - layout.padRight;
    const plotTop = layout.padTop;
    const plotBottom = height - layout.padBottom;
    const plotW = Math.max(10, plotRight - plotLeft);
    const plotH = Math.max(10, plotBottom - plotTop);

    let minVal = Infinity;
    let maxVal = -Infinity;
    let maxVol = 0;

    for (const pt of points) {
      if (style === 'candle') {
        if (pt.l < minVal) minVal = pt.l;
        if (pt.h > maxVal) maxVal = pt.h;
      } else {
        if (pt.p < minVal) minVal = pt.p;
        if (pt.p > maxVal) maxVal = pt.p;
      }
      if (typeof pt.v === 'number' && pt.v > maxVol) maxVol = pt.v;
    }

    if (range === '1D' && Number.isFinite(stats?.startPrice)) {
      minVal = Math.min(minVal, stats.startPrice);
      maxVal = Math.max(maxVal, stats.startPrice);
    }

    if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return;

    if (maxVal === minVal) {
      const pad = Math.abs(minVal) * 0.01 || 1;
      minVal -= pad;
      maxVal += pad;
    } else {
      const span = maxVal - minVal;
      minVal -= span * 0.08;
      maxVal += span * 0.08;
    }

    const xAt = (i) => (n === 1 ? plotLeft + plotW / 2 : plotLeft + (i / (n - 1)) * plotW);
    const yAt = (v) => plotTop + ((maxVal - v) / (maxVal - minVal)) * plotH;

    // Horizontal grid + Y-axis labels
    const yTicks = 4;
    ctx.font = `11px ${palette.mono}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (let i = 0; i <= yTicks; i += 1) {
      const ratio = i / yTicks;
      const val = maxVal - ratio * (maxVal - minVal);
      const y = plotTop + ratio * plotH;

      ctx.strokeStyle = hexOrColorWithAlpha(palette.border, 0.8);
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(plotLeft, y);
      ctx.lineTo(plotRight, y);
      ctx.stroke();

      ctx.fillStyle = palette.muted;
      ctx.fillText(formatChartPrice(val, currency), plotRight + 8, y);
    }
    ctx.setLineDash([]);

    // X-axis time labels
    const xTicks = width < 480 ? 3 : 5;
    ctx.font = `11px ${palette.sans}`;
    ctx.fillStyle = palette.muted;
    ctx.textBaseline = 'top';
    for (let i = 0; i < xTicks; i += 1) {
      const idx = n === 1 ? 0 : Math.round((i / (xTicks - 1)) * (n - 1));
      const x = xAt(idx);
      ctx.textAlign = i === 0 ? 'left' : i === xTicks - 1 ? 'right' : 'center';
      ctx.fillText(formatAxisTime(points[idx].t, range), x, plotBottom + 8);
    }

    // Subtle volume histogram along bottom 18%
    if (maxVol > 0) {
      const volMaxH = plotH * 0.18;
      const barW = Math.max(1.5, Math.min(8, (plotW / n) * 0.65));
      for (let i = 0; i < n; i += 1) {
        const pt = points[i];
        if (!Number.isFinite(pt.v) || pt.v <= 0) continue;
        const barH = (pt.v / maxVol) * volMaxH;
        const x = xAt(i) - barW / 2;
        const isUp =
          style === 'candle' ? pt.c >= pt.o : i === 0 || pt.p >= points[i - 1].p;
        ctx.fillStyle = hexOrColorWithAlpha(isUp ? palette.green : palette.red, 0.22);
        ctx.fillRect(x, plotBottom - barH, barW, barH);
      }
    }

    // Reference baseline (previous close on 1D or period start)
    if (Number.isFinite(stats?.startPrice) && stats.startPrice >= minVal && stats.startPrice <= maxVal) {
      const refY = yAt(stats.startPrice);
      ctx.strokeStyle = hexOrColorWithAlpha(palette.muted, 0.45);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(plotLeft, refY);
      ctx.lineTo(plotRight, refY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    const isPositive = (stats?.changePct ?? 0) >= 0;
    const trendColor = isPositive ? palette.green : palette.red;

    if (style === 'candle') {
      const candleW = Math.max(2, Math.min(12, (plotW / n) * 0.68));
      for (let i = 0; i < n; i += 1) {
        const pt = points[i];
        const x = xAt(i);
        const yO = yAt(pt.o);
        const yC = yAt(pt.c);
        const yH = yAt(pt.h);
        const yL = yAt(pt.l);
        const color = pt.c >= pt.o ? palette.green : palette.red;

        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(x, yH);
        ctx.lineTo(x, yL);
        ctx.stroke();

        const top = Math.min(yO, yC);
        const bodyH = Math.max(1.5, Math.abs(yC - yO));
        ctx.fillStyle = color;
        ctx.fillRect(x - candleW / 2, top, candleW, bodyH);
      }
    } else {
      // Area fill
      const gradient = ctx.createLinearGradient(0, plotTop, 0, plotBottom);
      gradient.addColorStop(0, hexOrColorWithAlpha(trendColor, 0.28));
      gradient.addColorStop(1, hexOrColorWithAlpha(trendColor, 0.01));

      ctx.beginPath();
      ctx.moveTo(xAt(0), plotBottom);
      for (let i = 0; i < n; i += 1) {
        ctx.lineTo(xAt(i), yAt(points[i].p));
      }
      ctx.lineTo(xAt(n - 1), plotBottom);
      ctx.closePath();
      ctx.fillStyle = gradient;
      ctx.fill();

      // Main price line
      ctx.beginPath();
      for (let i = 0; i < n; i += 1) {
        const x = xAt(i);
        const y = yAt(points[i].p);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = trendColor;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();

      // Live end-point marker
      const lastX = xAt(n - 1);
      const lastY = yAt(points[n - 1].p);
      ctx.fillStyle = hexOrColorWithAlpha(trendColor, 0.25);
      ctx.beginPath();
      ctx.arc(lastX, lastY, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = trendColor;
      ctx.beginPath();
      ctx.arc(lastX, lastY, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Hover crosshair & tooltip
    if (hoverIndex >= 0 && hoverIndex < n) {
      const pt = points[hoverIndex];
      const hx = xAt(hoverIndex);
      const hy = yAt(style === 'candle' ? pt.c : pt.p);

      ctx.strokeStyle = hexOrColorWithAlpha(palette.accent, 0.7);
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);

      ctx.beginPath();
      ctx.moveTo(hx, plotTop);
      ctx.lineTo(hx, plotBottom);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(plotLeft, hy);
      ctx.lineTo(plotRight, hy);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.arc(hx, hy, 4.5, 0, Math.PI * 2);
      ctx.fill();

      renderTooltip(pt, hx, hy, currentData);
    } else {
      hideTooltip();
    }
  }

  function updateHoverFromPointer(event) {
    if (!currentData || !currentData.points.length) return;
    const rect = canvas.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const plotLeft = layout.padLeft;
    const plotW = Math.max(10, rect.width - layout.padRight - plotLeft);
    const ratio = clamp((localX - plotLeft) / plotW, 0, 1);
    const nextIdx = Math.round(ratio * (currentData.points.length - 1));
    if (nextIdx !== hoverIndex) {
      hoverIndex = nextIdx;
      draw();
    }
  }

  canvas.addEventListener('pointermove', updateHoverFromPointer);
  canvas.addEventListener('pointerdown', updateHoverFromPointer);
  canvas.addEventListener('pointerleave', () => {
    if (hoverIndex !== -1) {
      hoverIndex = -1;
      draw();
    }
  });

  if (typeof ResizeObserver !== 'undefined') {
    const observer = new ResizeObserver(() => draw());
    observer.observe(canvas);
  } else {
    window.addEventListener('resize', () => draw());
  }

  return {
    setData(data) {
      currentData = data;
      hoverIndex = -1;
      draw();
    },
    clear() {
      currentData = null;
      hoverIndex = -1;
      draw();
    },
    redraw() {
      draw();
    },
  };
}
