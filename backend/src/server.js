import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { config } from './config.js';
import { MarketGateway } from './gateway/MarketGateway.js';
import { BinanceAdapter } from './adapters/binanceAdapter.js';
import { TwelveDataAdapter } from './adapters/twelveDataAdapter.js';
import { KiteAdapter } from './adapters/kiteAdapter.js';
import { marketRoutes } from './routes/market.js';
import { kiteAuthRoutes } from './routes/kiteAuth.js';
import { authRoutes } from './routes/auth.js';
import { syncRoutes } from './routes/sync.js';
import { createStore } from './store/index.js';
import { initTokens } from './auth/tokens.js';
import { createMailer } from './auth/mailer.js';
import { startAlertWatcher } from './alerts/alertWatcher.js';

// Log unexpected errors instead of letting one bad response stop the whole server
process.on('unhandledRejection', (err) => console.error('[server] unhandled rejection:', err?.message || err));
process.on('uncaughtException', (err) => console.error('[server] uncaught exception:', err?.message || err));

const binance = new BinanceAdapter();
const twelveData = new TwelveDataAdapter(config.twelveData);
const kite = new KiteAdapter(config.kite);
const gateway = new MarketGateway([binance, twelveData, kite]);

// Accounts + cloud saving
const store = createStore(config);
initTokens(config.jwtSecret);
const mailer = createMailer(config);
if (store) store.connect();

const app = express();
app.use(cors({ origin: config.frontendUrl }));
app.set('trust proxy', 1); // behind Render's proxy: real visitor IPs for the sign-in attempt limits
app.use(express.json({ limit: '5mb' }));

app.use('/api', marketRoutes(gateway));
app.use('/api/kite', kiteAuthRoutes(kite, config.frontendUrl));
app.use('/api/auth', authRoutes(store, mailer, config.appUrl));
let alertWatcher = null;
// new or edited alerts are picked up straight away (otherwise within 30 s)
app.use('/api/sync', syncRoutes(store, (keys) => keys.includes('chartdesk:alerts') && alertWatcher?.reload()));
app.get('/health', (req, res) => res.json({ ok: true }));

// Production: the built website (frontend/dist) is served by this same server, so the site,
// the API and live prices all share one address (e.g. https://sanathya-trading.onrender.com).
const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../frontend/dist');
if (fs.existsSync(path.join(DIST, 'index.html'))) {
  // the service worker and manifest must never be cached, so app updates arrive straight away
  app.use(['/sw.js', '/manifest.webmanifest'], (req, res, next) => {
    res.set('Cache-Control', 'no-cache');
    next();
  });
  app.use(express.static(DIST, { index: false, maxAge: '7d', setHeaders: (res, file) => file.endsWith('.html') && res.set('Cache-Control', 'no-cache') }));
  // every other page address opens the app (e.g. /?reset=… links)
  app.get(/^\/(?!api\/|socket\.io\/).*/, (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST, 'index.html'));
  });
  console.log('[server] serving the website from frontend/dist');
}

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: config.frontendUrl } });
gateway.attachSocket(io);
alertWatcher = startAlertWatcher({ store, gateway, mailer, appUrl: config.appUrl });

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${config.port} is already in use — the backend is probably already running in another window.\n`);
    process.exit(1);
  }
  console.error('[server]', err.message);
});

server.listen(config.port, () => {
  console.log(`Backend running on http://localhost:${config.port}`);
  for (const p of gateway.status()) {
    console.log(`  ${p.enabled ? '✓' : '✗'} ${p.name.padEnd(13)} ${p.note}`);
  }
  console.log(
    store
      ? `  ${store.kind === 'memory' ? '!' : '✓'} Accounts      ${store.kind === 'memory' ? 'in-memory (testing only)' : 'MongoDB — connecting…'}`
      : '  ✗ Accounts      Add MONGODB_URI to backend/.env to enable sign-in and cloud saving',
  );
  if (store) {
    console.log(
      mailer.configured
        ? '  ✓ Email         password-reset emails are sent by SMTP'
        : '  ! Email         SMTP not set — password-reset links are printed in this window',
    );
  }
});
