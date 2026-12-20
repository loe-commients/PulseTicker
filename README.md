# PulseTicker

A lightweight, self-hosted crypto and stock market news aggregator with a persistent watchlist, live prices, interactive intraday charts, sentiment badges, and automatic 60-second updates.

> **Disclaimer:** News aggregator only. Not financial advice. Headlines, short snippets, and links are credited directly to original publishers; full article text is not scraped or republished.

## Features

- **Persistent Watchlist:** Search and add/remove crypto coins (e.g. `BTC`, `ETH`, `SOL`) and stock tickers (e.g. `NVDA`, `AAPL`, `MU`). Saved in browser `localStorage`.
- **Combined & Per-Asset Feeds:** View news for a single ticker or a merged **"All my assets"** feed sorted newest first, with duplicates removed by canonical URL and near-identical headline matching.
- **Interactive Live Charts:** Built-in HTML5 `<canvas>` charts (`Line` and `Candles`) with volume bars, hover crosshair, High/Low/Start stats, a direct **TradingView ↗** link, and timeframes for **`1m`, `5m`, `10m`, `15m`, `1D`, `1W`, `1M`, `3M`, and `1Y`**.
- **60-Second Auto-Refresh:** Automatically polls for fresh prices, chart data, and new articles every 60 seconds, with a non-jumping **"N new articles"** banner, a manual **Refresh** button, and a **Pause** toggle.
- **Filters & Search:** Filter by asset type (crypto/stocks), source, time range (last hour / 24 hours / 7 days), and headline keyword.
- **Sentiment Badges:** Displays `bullish` / `bearish` / `neutral` badges when a Marketaux API token is configured.
- **Fault Isolation & Security:** Uses `Promise.allSettled()` so one rate-limited or offline source never breaks the rest. API keys stay server-side in `.env`, all external text is sanitized and rendered safely with `textContent`, `helmet` enforces a strict Content Security Policy, and `express-rate-limit` protects `/api/*`.
- **Responsive Dark/Light UI:** Dark mode by default with a light mode toggle, loading skeletons, and mobile-friendly layout.

## Tech Stack

- **Backend:** Node.js (v22+) + Express 5 (`helmet`, `cors`, `dotenv`, `express-rate-limit`, `rss-parser`)
- **Frontend:** Vanilla HTML, CSS, and JavaScript ES modules (zero build step, zero third-party chart scripts)
- **Caching:** Server-side in-memory TTL cache with stale fallback and in-flight request deduplication

## Data Sources

| Source | Category | Key Required? | Free Tier / Notes |
| :--- | :--- | :--- | :--- |
| **Binance Market Data (`data-api.binance.vision`)** | Crypto `1m`–`15m` charts | No | Public market data only; no API key required |
| **Coinbase Exchange API** | Crypto `1m`–`15m` fallback | No | Public candles (`60`/`300`/`900`s, up to 300 candles/request; 10 req/s per IP) |
| **CoinGecko API** | Crypto prices, search, trending, `1D`–`1Y` charts | Optional | Keyless public (~5–15 calls/min) or free **Demo key** (100 calls/min, 10,000/mo) |
| **CoinDesk, Cointelegraph, Decrypt, The Block** | Crypto RSS | No | Primary crypto news headlines & snippets |
| **Finnhub** | Stock quotes, search, company news | Free key (recommended) | 60 calls/min (30/s cap), personal use (candles are paid-only) |
| **Yahoo Finance** | Stock charts (`1m`–`1Y`) & per-ticker RSS | No | Free unofficial chart endpoint (`v8/finance/chart`) + ticker RSS feeds |
| **CNBC, MarketWatch, Seeking Alpha** | Stock RSS | No | Broad market & ticker news feeds |
| **Marketaux** | News + Sentiment | Optional free key | 25 requests/day, 3 articles/request; cached 60 min with daily guard |
| **CoinDesk Data *(formerly CryptoCompare)*** | Crypto News API | Paid only | Free tier retired May 21, 2026; activates only if key is set |

*(Note: `10m` candles are aggregated from `5m` bars. US stock intraday charts reflect the most recent trading session when markets are closed.)*

## Project Structure

```text
pulseticker/
├── package.json
├── .env.example
├── .gitignore
├── README.md
├── server/
│   ├── index.js                # Express 5 server, security middleware, API routes
│   ├── config.js               # Env config, TTLs, RSS feeds, built-in asset catalog
│   ├── utils/
│   │   ├── cache.js            # TTL cache with stale fallback & in-flight dedup
│   │   ├── sanitize.js         # Ticker validation, HTML stripping, URL safety
│   │   └── articles.js         # Schema normalization, asset matching, dedup
│   └── sources/
│       ├── charts.js           # Live intraday & historical crypto/stock charts
│       ├── coingecko.js        # Crypto prices, search, and trending coins
│       ├── coindeskData.js     # Optional CoinDesk Data news adapter
│       ├── finnhub.js          # Stock quotes, search, and company news
│       ├── marketaux.js        # Sentiment-tagged news (60m cache + daily cap)
│       └── rss.js              # Crypto & stock RSS feed loader
└── public/
    ├── index.html              # App layout & disclaimer footer
    ├── styles.css              # Dark/light themes, chart styles, responsive grid
    ├── api.js                  # Thin client for /api/* endpoints
    ├── store.js                # localStorage persistence
    ├── ui.js                   # XSS-safe DOM rendering (textContent only)
    ├── chart.js                # Interactive HTML5 Canvas chart renderer
    └── app.js                  # State, 25s polling loop, filters, chart controls
```

## Quick Start (Local Setup)

### 1. Prerequisites
- **Node.js v22 LTS or newer** (`node -v`)

### 2. Install dependencies
```bash
git clone [https://github.com/](https://github.com/)<your-username>/pulseticker.git
cd pulseticker
npm install
```

### 3. Configure environment variables
Copy `.env.example` to `.env`:

```bash
# macOS / Linux / Git Bash
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

The app runs immediately even with all keys blank (crypto prices, crypto/stock RSS feeds, and live crypto/stock charts work keyless). Add free keys in `.env` to unlock live stock quotes, fuller stock news, and sentiment badges:

| Variable | Purpose | Recommended Value |
| :--- | :--- | :--- |
| `PORT` | Local server port | `3000` |
| `CACHE_TTL_SEC` | News/RSS cache duration (seconds) | `180` *(avoids RSS 429 rate limits)* |
| `PRICE_CACHE_TTL_SEC` | Price & intraday chart cache (seconds) | `20` *(keeps 25s polls fresh)* |
| `MARKETAUX_CACHE_TTL_SEC` | Marketaux cache duration (seconds) | `3600` |
| `FINNHUB_API_KEY` | Live stock quotes, search & company news | Free key from `finnhub.io` |
| `COINGECKO_API_KEY` | Higher CoinGecko rate limits (100/min) | Optional Demo key from `coingecko.com/en/api` |
| `MARKETAUX_API_KEY` | Bullish/bearish/neutral sentiment tags | Optional free key from `marketaux.com` |
| `COINDESK_DATA_API_KEY` | Legacy CryptoCompare feed | Leave blank unless on a paid plan |

### 4. Run the server
```bash
npm start
# Or auto-restart on file edits:
npm run dev
```

Open **`http://localhost:3000`**. Check **`http://localhost:3000/api/health`** to verify server status and active API keys (`configuredSources`).

## Troubleshooting

- **`CoinDesk (Status code 429)`:** The CoinDesk RSS feed temporarily rate-limited your IP. Other feeds keep working normally. Keep `CACHE_TTL_SEC=180` in `.env` and avoid clicking manual **Refresh** repeatedly.
- **Stock prices show `—`:** Confirm `FINNHUB_API_KEY` is saved in `.env` (not `.env.example`), then restart the server—`.env` is only loaded on startup.
- **`EADDRINUSE` on port 3000:** Change `PORT=3001` in `.env` and restart.
- **`EJSONPARSE` on `npm install`:** Confirm `package.json` contains only valid JSON (starting with `{` and ending with `}`).

## Adding More News Sources

1. **General RSS feed:** Append an entry (`id`, `name`, `assetType`, `url`) to `GENERAL_RSS_FEEDS` in `server/config.js`. It is automatically cached, sanitized, deduplicated, and added to the **Source** dropdown.
2. **Per-ticker RSS feed:** Add a template with `buildUrl: (symbol) => '...'` to `PER_TICKER_RSS_TEMPLATES` in `server/config.js`.
3. **JSON API source:** Create an adapter in `server/sources/` using `createArticle()` from `../utils/articles.js` and `cache.getOrFetch()`, then add it to `Promise.allSettled([...])` in `GET /api/news` inside `server/index.js`.

## Deployment (Free Tiers)

Because Express serves both the API and frontend from one port, single-service hosts work cleanly:

- **Render:** Create a **Web Service** from your GitHub repo (`npm install` / `npm start`), add your keys under **Environment Variables**, and set `NODE_ENV=production` and `TRUST_PROXY=true`. Free web services include 750 instance hours/month and sleep after 15 minutes idle.
- **Railway:** Connect your GitHub repo and configure environment variables in **Variables**. The Free plan includes $5/month of usage credits and sleeps services after 5–10 minutes without outbound traffic.
- **Vercel:** Possible via serverless functions (Hobby tier), though you would need to move Express into `api/index.js` and replace the in-memory cache with an external store (e.g. Redis/Upstash).
