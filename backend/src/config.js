import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT || 5000),
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:5173',

  twelveData: {
    apiKey: process.env.TWELVE_DATA_API_KEY || '',
    // Requests allowed per minute on your plan (free Basic plan = 8). The backend never goes over this.
    creditsPerMin: Number(process.env.TWELVE_DATA_CREDITS_PER_MIN || 8),
    // Minimum gap between live price polls (they rotate through all live symbols).
    pollMs: Number(process.env.TWELVE_DATA_POLL_MS || 12000),
    // Free plan only streams trial symbols over WebSocket; everything else falls back to polling.
    useWebSocket: (process.env.TWELVE_DATA_USE_WS || 'true') === 'true',
  },

  // Accounts + cloud saving. Use your MongoDB Atlas connection string with the database name
  // "sanathya_trading" (a separate database from your other projects).
  mongoUri: process.env.MONGODB_URI || '',
  // Optional: a fixed secret for sign-in tokens. If empty, one is generated and kept in backend/.jwt-secret
  jwtSecret: process.env.JWT_SECRET || '',
  // Address of the app, used in password-reset links
  appUrl: process.env.APP_URL || process.env.FRONTEND_URL || 'http://localhost:5173',
  // Email for password resets (optional). Without it, reset links are printed in the backend window.
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 465),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || '',
  },
  // 'mongo' (default) or 'memory' (testing only — data is lost when the server stops)
  dbDriver: process.env.DB_DRIVER || 'mongo',

  kite: {
    apiKey: process.env.KITE_API_KEY || '',
    apiSecret: process.env.KITE_API_SECRET || '',
  },
};
