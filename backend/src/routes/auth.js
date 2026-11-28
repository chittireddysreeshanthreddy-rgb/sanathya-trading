import crypto from 'node:crypto';
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { signToken, requireAuth, publicUser } from '../auth/tokens.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_MINUTES = 30;
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

// Simple protection against guessing: max 10 attempts per IP (per action) per 10 minutes
const attempts = new Map();
function tooManyAttempts(key) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < 10 * 60e3);
  list.push(now);
  attempts.set(key, list);
  return list.length > 10;
}

const passwordProblem = (pw) => (pw.length < 6 ? 'Password must be at least 6 characters.' : pw.length > 200 ? 'Password is too long.' : null);

export function authRoutes(store, mailer, appUrl) {
  const router = Router();

  const unavailable = (res) => {
    if (!store) return res.status(503).json({ error: 'Accounts are not set up on this server (MONGODB_URI is missing in backend/.env).' }), true;
    if (!store.ready()) return res.status(503).json({ error: 'Database is not connected — try again in a moment.' }), true;
    return false;
  };

  // GET /api/auth/status -> can people sign in right now? can we send emails?
  router.get('/status', (req, res) => {
    res.json({ configured: Boolean(store), connected: Boolean(store?.ready()), driver: store?.kind || null, email: Boolean(mailer?.configured) });
  });

  // POST /api/auth/register { email, password, name }
  router.post('/register', async (req, res) => {
    if (unavailable(res)) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim().slice(0, 60);
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    const bad = passwordProblem(password);
    if (bad) return res.status(400).json({ error: bad });
    if (tooManyAttempts(`reg:${req.ip}`)) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    try {
      const passwordHash = await bcrypt.hash(password, 10);
      const user = await store.createUser({ email, name, passwordHash });
      res.status(201).json({ token: signToken(user), user: publicUser(user) });
    } catch (err) {
      if (err.code === 11000) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
      console.error('[auth] register failed:', err.message);
      res.status(500).json({ error: 'Could not create the account. Please try again.' });
    }
  });

  // POST /api/auth/login { email, password }
  router.post('/login', async (req, res) => {
    if (unavailable(res)) return;
    if (tooManyAttempts(`login:${req.ip}`)) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    try {
      const user = await store.findUserByEmail(email);
      if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
        return res.status(401).json({ error: 'Wrong email or password.' });
      }
      res.json({ token: signToken(user), user: publicUser(user) });
    } catch (err) {
      console.error('[auth] login failed:', err.message);
      res.status(500).json({ error: 'Could not sign in. Please try again.' });
    }
  });

  // ---------- forgot / reset password ----------

  // POST /api/auth/forgot { email } -> emails a one-time link (same answer whether or not the account exists)
  router.post('/forgot', async (req, res) => {
    if (unavailable(res)) return;
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (tooManyAttempts(`forgot:${req.ip}`)) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    const answer = { ok: true, message: `If an account exists for ${email}, we've sent a password reset link. It expires in ${RESET_MINUTES} minutes.` };
    try {
      const user = await store.findUserByEmail(email);
      if (!user) return res.json(answer);
      const token = crypto.randomBytes(32).toString('hex');
      await store.updateUser(user.id, { resetHash: sha256(token), resetExpires: new Date(Date.now() + RESET_MINUTES * 60e3) });
      const link = `${appUrl}/?reset=${token}`;
      await mailer.send({
        to: user.email,
        subject: 'Reset your Sanathya Trading password',
        text: `Hi ${user.name || 'there'},\n\nSomeone (hopefully you) asked to reset the password for your Sanathya Trading account.\n\nOpen this link to choose a new password (valid for ${RESET_MINUTES} minutes, works once):\n${link}\n\nIf you didn't ask for this, ignore this email — your password won't change.\n`,
        html: `<p>Hi ${user.name || 'there'},</p><p>Someone (hopefully you) asked to reset the password for your <b>Sanathya Trading</b> account.</p><p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#2962ff;color:#fff;border-radius:6px;text-decoration:none">Choose a new password</a></p><p>This link works once and expires in ${RESET_MINUTES} minutes. If you didn't ask for this, ignore this email.</p>`,
      });
      res.json(answer);
    } catch (err) {
      console.error('[auth] forgot failed:', err.message);
      res.status(500).json({ error: 'Could not send the reset email. Please try again later.' });
    }
  });

  // POST /api/auth/reset { token, password } -> sets the new password, signs out other devices, signs you in
  router.post('/reset', async (req, res) => {
    if (unavailable(res)) return;
    if (tooManyAttempts(`reset:${req.ip}`)) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    const token = String(req.body?.token || '');
    const password = String(req.body?.password || '');
    const bad = passwordProblem(password);
    if (bad) return res.status(400).json({ error: bad });
    try {
      const user = token ? await store.findUserByResetHash(sha256(token)) : null;
      if (!user || !user.resetExpires || new Date(user.resetExpires).getTime() < Date.now()) {
        return res.status(400).json({ error: 'This reset link is invalid or has expired. Ask for a new one.' });
      }
      const updated = await store.updateUser(user.id, {
        passwordHash: await bcrypt.hash(password, 10),
        tokenVersion: (user.tokenVersion || 0) + 1,
        resetHash: null,
        resetExpires: null,
      });
      res.json({ token: signToken(updated), user: publicUser(updated) });
    } catch (err) {
      console.error('[auth] reset failed:', err.message);
      res.status(500).json({ error: 'Could not reset the password. Please try again.' });
    }
  });

  // ---------- signed-in account management ----------

  const auth = requireAuth(store);

  // GET /api/auth/me
  router.get('/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

  // PATCH /api/auth/me { name }
  router.patch('/me', auth, async (req, res) => {
    const name = String(req.body?.name ?? '').trim().slice(0, 60);
    try {
      const u = await store.updateUser(req.userId, { name });
      res.json({ user: publicUser(u) });
    } catch (err) {
      console.error('[auth] profile update failed:', err.message);
      res.status(500).json({ error: 'Could not save your profile.' });
    }
  });

  // POST /api/auth/change-password { current, password } -> other devices are signed out
  router.post('/change-password', auth, async (req, res) => {
    if (tooManyAttempts(`change:${req.userId}`)) return res.status(429).json({ error: 'Too many attempts. Please wait a few minutes.' });
    const current = String(req.body?.current || '');
    const password = String(req.body?.password || '');
    if (!(await bcrypt.compare(current, req.user.passwordHash))) return res.status(400).json({ error: 'Your current password is wrong.' });
    const bad = passwordProblem(password);
    if (bad) return res.status(400).json({ error: bad });
    if (current === password) return res.status(400).json({ error: 'The new password must be different.' });
    try {
      const u = await store.updateUser(req.userId, { passwordHash: await bcrypt.hash(password, 10), tokenVersion: (req.user.tokenVersion || 0) + 1 });
      res.json({ token: signToken(u), user: publicUser(u) });
    } catch (err) {
      console.error('[auth] change password failed:', err.message);
      res.status(500).json({ error: 'Could not change the password.' });
    }
  });

  // POST /api/auth/logout-all -> every other device must sign in again; this one gets a fresh token
  router.post('/logout-all', auth, async (req, res) => {
    try {
      const u = await store.updateUser(req.userId, { tokenVersion: (req.user.tokenVersion || 0) + 1 });
      res.json({ token: signToken(u), user: publicUser(u) });
    } catch (err) {
      console.error('[auth] logout-all failed:', err.message);
      res.status(500).json({ error: 'Could not sign out other devices.' });
    }
  });

  // DELETE /api/auth/me { password } -> deletes the account and everything saved in it
  router.delete('/me', auth, async (req, res) => {
    const password = String(req.body?.password || '');
    if (!(await bcrypt.compare(password, req.user.passwordHash))) return res.status(400).json({ error: 'Wrong password.' });
    try {
      await store.deleteUser(req.userId);
      res.json({ ok: true });
    } catch (err) {
      console.error('[auth] delete failed:', err.message);
      res.status(500).json({ error: 'Could not delete the account.' });
    }
  });

  return router;
}
