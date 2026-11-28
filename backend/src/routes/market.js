import { Router } from 'express';

export function marketRoutes(gateway) {
  const router = Router();

  // GET /api/status -> which data providers are configured / logged in
  router.get('/status', (req, res) => {
    res.json({ providers: gateway.status() });
  });

  // GET /api/hotlists?market=crypto -> { gainers, losers, active } (24h)
  router.get('/hotlists', async (req, res) => {
    const market = String(req.query.market || 'crypto');
    if (market !== 'crypto') {
      return res.json({ unsupported: true, note: 'Hotlists for forex, stocks and commodities need a paid Twelve Data plan. Crypto hotlists are free.' });
    }
    try {
      const binance = gateway.adapters.find((a) => a.id === 'BINANCE');
      res.json(await binance.hotlists());
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  // GET /api/symbols?q=btc&market=crypto|forex|stocks|commodities|india
  router.get('/symbols', async (req, res) => {
    try {
      const { q = '', market } = req.query;
      res.json(await gateway.search(String(q), market ? String(market) : undefined));
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  // GET /api/candles?symbol=BINANCE:BTCUSDT&tf=1h&limit=1000[&before=<unix seconds>]
  // `before` returns the page of candles that ends just before that time (used when scrolling into the past)
  router.get('/candles', async (req, res) => {
    try {
      const { symbol, tf = '1h', limit = 1000, before } = req.query;
      const beforeSec = before ? Number(before) : undefined;
      const candles = await gateway.getCandles(String(symbol), String(tf), Number(limit), Number.isFinite(beforeSec) ? beforeSec : undefined);
      res.json({ symbol, tf, candles });
    } catch (err) {
      res.status(400).json({ error: err.message });
    }
  });

  return router;
}
