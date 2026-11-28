import { Router } from 'express';

/**
 * Zerodha login flow (needed once per day — Kite tokens expire at 6 AM IST).
 * In the Kite developer console set the Redirect URL to:
 *   http://localhost:5000/api/kite/callback
 */
export function kiteAuthRoutes(kiteAdapter, frontendUrl) {
  const router = Router();

  router.get('/login', (req, res) => {
    try {
      res.redirect(kiteAdapter.getLoginUrl());
    } catch (err) {
      res.status(400).send(err.message);
    }
  });

  router.get('/callback', async (req, res) => {
    const { request_token: requestToken, status } = req.query;
    if (status !== 'success' || !requestToken) {
      return res.redirect(`${frontendUrl}/?kite=failed`);
    }
    try {
      await kiteAdapter.completeLogin(String(requestToken));
      res.redirect(`${frontendUrl}/?kite=connected`);
    } catch (err) {
      console.error('[Kite] login failed:', err.message);
      res.redirect(`${frontendUrl}/?kite=failed`);
    }
  });

  return router;
}
