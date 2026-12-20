import 'dotenv/config';

const parsePositiveInt = (value, fallback) => {
  const num = Number.parseInt(value, 10);
  return Number.isFinite(num) && num > 0 ? num : fallback;
};

export const config = {
  port: parsePositiveInt(process.env.PORT, 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  trustProxy: process.env.TRUST_PROXY === 'true' || process.env.NODE_ENV === 'production',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  cacheTtlMs: parsePositiveInt(process.env.CACHE_TTL_SEC, 45) * 1000,
  priceCacheTtlMs: parsePositiveInt(process.env.PRICE_CACHE_TTL_SEC, 45) * 1000,
  marketauxCacheTtlMs: parsePositiveInt(process.env.MARKETAUX_CACHE_TTL_SEC, 3600) * 1000,
  marketauxMaxDaily: parsePositiveInt(process.env.MARKETAUX_MAX_DAILY, 24),
  keys: {
    coingecko: (process.env.COINGECKO_API_KEY || '').trim(),
    finnhub: (process.env.FINNHUB_API_KEY || '').trim(),
    marketaux: (process.env.MARKETAUX_API_KEY || '').trim(),
    coindeskData: (process.env.COINDESK_DATA_API_KEY || '').trim(),
  },
  timeouts: {
    apiMs: 7000,
    rssMs: 8500,
  },
  maxWatchlistAssets: 20,
  maxPerTickerRssAssets: 8,
  userAgent: 'PulseTicker/1.0 (+https://localhost; personal market news aggregator)',
};

export const GENERAL_RSS_FEEDS = [
  {
    id: 'coindesk-rss',
    name: 'CoinDesk',
    assetType: 'crypto',
    url: 'https://www.coindesk.com/arc/outboundfeeds/rss/',
  },
  {
    id: 'cointelegraph-rss',
    name: 'Cointelegraph',
    assetType: 'crypto',
    url: 'https://cointelegraph.com/rss',
  },
  {
    id: 'decrypt-rss',
    name: 'Decrypt',
    assetType: 'crypto',
    url: 'https://decrypt.co/feed',
  },
  {
    id: 'theblock-rss',
    name: 'The Block',
    assetType: 'crypto',
    url: 'https://www.theblock.co/rss.xml',
  },
  {
    id: 'cnbc-top-rss',
    name: 'CNBC',
    assetType: 'stock',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114',
  },
  {
    id: 'cnbc-business-rss',
    name: 'CNBC',
    assetType: 'stock',
    url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10001147',
  },
  {
    id: 'marketwatch-rss',
    name: 'MarketWatch',
    assetType: 'stock',
    url: 'https://feeds.content.dowjones.io/public/rss/mw_topstories',
  },
  {
    id: 'seekingalpha-rss',
    name: 'Seeking Alpha',
    assetType: 'stock',
    url: 'https://seekingalpha.com/market_currents.xml',
  },
];

export const PER_TICKER_RSS_TEMPLATES = [
  {
    id: 'yahoo-finance-rss',
    name: 'Yahoo Finance',
    assetType: 'stock',
    buildUrl: (symbol) =>
      `https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`,
  },
  {
    id: 'seekingalpha-ticker-rss',
    name: 'Seeking Alpha',
    assetType: 'stock',
    buildUrl: (symbol) =>
      `https://seekingalpha.com/api/sa/combined/${encodeURIComponent(symbol)}.xml`,
  },
];

// Built-in catalog used for symbol-to-type resolution, name matching,
// and offline/no-key search fallback.
export const KNOWN_CRYPTO = [
  { symbol: 'BTC', name: 'Bitcoin', coingeckoId: 'bitcoin', aliases: ['bitcoin', 'xbt'] },
  { symbol: 'ETH', name: 'Ethereum', coingeckoId: 'ethereum', aliases: ['ethereum', 'ether'] },
  { symbol: 'SOL', name: 'Solana', coingeckoId: 'solana', aliases: ['solana'] },
  { symbol: 'XRP', name: 'XRP', coingeckoId: 'ripple', aliases: ['ripple', 'xrp ledger'] },
  { symbol: 'BNB', name: 'BNB', coingeckoId: 'binancecoin', aliases: ['binance coin', 'bnb chain'] },
  { symbol: 'ADA', name: 'Cardano', coingeckoId: 'cardano', aliases: ['cardano'] },
  { symbol: 'DOGE', name: 'Dogecoin', coingeckoId: 'dogecoin', aliases: ['dogecoin'] },
  { symbol: 'AVAX', name: 'Avalanche', coingeckoId: 'avalanche-2', aliases: ['avalanche'] },
  { symbol: 'LINK', name: 'Chainlink', coingeckoId: 'chainlink', aliases: ['chainlink'] },
  { symbol: 'DOT', name: 'Polkadot', coingeckoId: 'polkadot', aliases: ['polkadot'] },
  { symbol: 'SUI', name: 'Sui', coingeckoId: 'sui', aliases: ['sui network'] },
  { symbol: 'LTC', name: 'Litecoin', coingeckoId: 'litecoin', aliases: ['litecoin'] },
  { symbol: 'UNI', name: 'Uniswap', coingeckoId: 'uniswap', aliases: ['uniswap'] },
  { symbol: 'ARB', name: 'Arbitrum', coingeckoId: 'arbitrum', aliases: ['arbitrum'] },
  { symbol: 'OP', name: 'Optimism', coingeckoId: 'optimism', aliases: ['optimism'] },
  { symbol: 'POL', name: 'Polygon', coingeckoId: 'polygon-ecosystem-token', aliases: ['polygon', 'matic'] },
  { symbol: 'TON', name: 'Toncoin', coingeckoId: 'the-open-network', aliases: ['toncoin'] },
  { symbol: 'AAVE', name: 'Aave', coingeckoId: 'aave', aliases: ['aave'] },
  { symbol: 'HYPE', name: 'Hyperliquid', coingeckoId: 'hyperliquid', aliases: ['hyperliquid'] },
  { symbol: 'PEPE', name: 'Pepe', coingeckoId: 'pepe', aliases: ['pepe coin'] },
];

export const KNOWN_STOCKS = [
  { symbol: 'NVDA', name: 'NVIDIA', aliases: ['nvidia'] },
  { symbol: 'AAPL', name: 'Apple', aliases: ['apple'] },
  { symbol: 'MSFT', name: 'Microsoft', aliases: ['microsoft'] },
  { symbol: 'MU', name: 'Micron Technology', aliases: ['micron', 'micron technology'] },
  { symbol: 'AMD', name: 'AMD', aliases: ['advanced micro devices'] },
  { symbol: 'TSLA', name: 'Tesla', aliases: ['tesla'] },
  { symbol: 'GOOGL', name: 'Alphabet', aliases: ['alphabet', 'google'] },
  { symbol: 'AMZN', name: 'Amazon', aliases: ['amazon'] },
  { symbol: 'META', name: 'Meta Platforms', aliases: ['meta platforms', 'facebook'] },
  { symbol: 'NFLX', name: 'Netflix', aliases: ['netflix'] },
  { symbol: 'AVGO', name: 'Broadcom', aliases: ['broadcom'] },
  { symbol: 'TSM', name: 'TSMC', aliases: ['tsmc', 'taiwan semiconductor'] },
  { symbol: 'PLTR', name: 'Palantir', aliases: ['palantir'] },
  { symbol: 'COIN', name: 'Coinbase', aliases: ['coinbase'] },
  { symbol: 'MSTR', name: 'Strategy', aliases: ['microstrategy'] },
  { symbol: 'INTC', name: 'Intel', aliases: ['intel'] },
  { symbol: 'JPM', name: 'JPMorgan Chase', aliases: ['jpmorgan', 'jp morgan'] },
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF', aliases: ['s&p 500'] },
  { symbol: 'QQQ', name: 'Invesco QQQ Trust', aliases: ['nasdaq-100', 'nasdaq 100'] },
];

export const KNOWN_CRYPTO_MAP = new Map(KNOWN_CRYPTO.map((c) => [c.symbol, c]));
export const KNOWN_STOCK_MAP = new Map(KNOWN_STOCKS.map((s) => [s.symbol, s]));

