import { Router } from 'express';
import { requireAuth } from '../auth/tokens.js';

// Only the app's own saved settings can be stored (keys start with "chartdesk:")
const KEY_RE = /^chartdesk:[\w:./\- ]{1,200}$/;
const MAX_VALUE = 1024 * 1024; // 1 MB per setting
const MAX_KEYS = 2000;

export function syncRoutes(store, onSaved) {
  const router = Router();
  router.use(requireAuth(store));

  // GET /api/sync -> { items: { key: value } }  everything saved for this account
  router.get('/', async (req, res) => {
    try {
      const all = await store.getAllData(req.userId);
      res.json({ items: Object.fromEntries(Object.entries(all).filter(([k]) => KEY_RE.test(k))) });
    } catch (err) {
      console.error('[sync] load failed:', err.message);
      res.status(500).json({ error: 'Could not load your saved data.' });
    }
  });

  // PUT /api/sync { items: { key: value | null } }  save changes (null = delete)
  router.put('/', async (req, res) => {
    const items = req.body?.items;
    if (!items || typeof items !== 'object' || Array.isArray(items)) return res.status(400).json({ error: 'Nothing to save.' });
    const clean = {};
    for (const [k, v] of Object.entries(items)) {
      if (!KEY_RE.test(k)) continue;
      if (v === null) clean[k] = null;
      else if (typeof v === 'string' && v.length <= MAX_VALUE) clean[k] = v;
    }
    try {
      if ((await store.countData(req.userId)) > MAX_KEYS) return res.status(413).json({ error: 'Too much saved data on this account.' });
      await store.putData(req.userId, clean);
      res.json({ ok: true, saved: Object.keys(clean).length });
      onSaved?.(Object.keys(clean), req.userId);
    } catch (err) {
      console.error('[sync] save failed:', err.message);
      res.status(500).json({ error: 'Could not save your data.' });
    }
  });

  return router;
}
