import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SECRET_FILE = path.resolve(__dirname, '../../.jwt-secret');
const TOKEN_LIFETIME = '30d';

let secret = null;

/** Uses JWT_SECRET from .env, otherwise a random secret generated once and kept in backend/.jwt-secret */
export function initTokens(configured) {
  if (configured) {
    secret = configured;
    return;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) secret = fs.readFileSync(SECRET_FILE, 'utf8').trim();
  } catch {
    /* regenerate */
  }
  if (!secret) {
    secret = crypto.randomBytes(48).toString('hex');
    try {
      fs.writeFileSync(SECRET_FILE, secret);
    } catch (err) {
      console.warn('[auth] Could not save .jwt-secret — users will be signed out when the server restarts:', err.message);
    }
  }
}

/** The token carries the user's tokenVersion; bumping it signs out every other device. */
export const signToken = (user) => jwt.sign({ sub: user.id, v: user.tokenVersion || 0 }, secret, { expiresIn: TOKEN_LIFETIME });

export function verifyToken(token) {
  try {
    const p = jwt.verify(token, secret);
    return { userId: p.sub, version: p.v || 0 };
  } catch {
    return null;
  }
}

/** What the browser may see about a user */
export const publicUser = (u) => u && { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt };

/** Express middleware: requires "Authorization: Bearer <token>" and sets req.userId / req.user (full record) */
export function requireAuth(store) {
  return async (req, res, next) => {
    if (!store) return res.status(503).json({ error: 'Accounts are not set up on this server (MONGODB_URI is missing in backend/.env).' });
    if (!store.ready()) return res.status(503).json({ error: 'Database is not connected — try again in a moment.' });
    const header = req.get('authorization') || '';
    const t = verifyToken(header.startsWith('Bearer ') ? header.slice(7) : '');
    if (!t) return res.status(401).json({ error: 'Please sign in again.' });
    const user = await store.findUserById(t.userId).catch(() => null);
    if (!user || (user.tokenVersion || 0) !== t.version) return res.status(401).json({ error: 'Please sign in again.' });
    req.userId = user.id;
    req.user = user;
    next();
  };
}
