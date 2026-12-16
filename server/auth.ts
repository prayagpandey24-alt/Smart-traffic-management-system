import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export interface AuthUser {
  id: number;
  fullName: string;
  username: string;
  email: string;
  role: 'admin' | 'operator';
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  authToken?: string;
}

const SESSION_TTL_HOURS = 24;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000).toISOString();

  db.prepare(`DELETE FROM sessions WHERE expires_at < ?`).run(new Date().toISOString());
  db.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)`).run(
    tokenHash,
    userId,
    expiresAt
  );
  return rawToken;
}

export function revokeSession(rawToken: string): void {
  const tokenHash = hashToken(rawToken);
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
}

export function getUserFromToken(rawToken: string): AuthUser | null {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.id, u.full_name, u.username, u.email, u.role, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as
    | {
        id: number;
        full_name: string;
        username: string;
        email: string;
        role: 'admin' | 'operator';
        expires_at: string;
      }
    | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    return null;
  }

  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    role: row.role,
  };
}

export function extractBearerToken(req: Request): string {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return '';
  return authHeader.slice(7).trim();
}

export function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const token = extractBearerToken(req);
  const user = getUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  next();
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  requireAuth(req, res, () => {
    if (!req.user || req.user.role !== 'admin') {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    next();
  });
}

export function hasAdminAccount(): boolean {
  const row = db
    .prepare(`SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'`)
    .get() as { cnt: number };
  return row.cnt > 0;
}

export function getEnvAdminConfig(): { username: string; password: string } | null {
  const password = (process.env.ADMIN_DEFAULT_PASSWORD || '').trim();
  if (!password) return null;
  const username = (process.env.ADMIN_DEFAULT_USERNAME || 'admin').trim();
  return { username, password };
}

export function verifyEnvAdminLogin(identifier: string, password: string): AuthUser | null {
  const envAdmin = getEnvAdminConfig();
  if (!envAdmin) return null;

  const idNorm = identifier.trim().toLowerCase();
  const expectedUser = envAdmin.username.toLowerCase();
  if (idNorm !== expectedUser && idNorm !== `${expectedUser}@metropulse.local`) {
    return null;
  }

  const a = Buffer.from(password, 'utf8');
  const b = Buffer.from(envAdmin.password, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  // Ensure an admin row exists for session/foreign key integrity
  let row = db
    .prepare(`SELECT id, full_name, username, email, role FROM users WHERE username = ?`)
    .get(envAdmin.username) as
    | {
        id: number;
        full_name: string;
        username: string;
        email: string;
        role: 'admin' | 'operator';
      }
    | undefined;

  if (!row) {
    const hash = hashPassword(envAdmin.password);
    const info = db
      .prepare(
        `INSERT INTO users (full_name, username, email, password_hash, role)
         VALUES (?, ?, ?, ?, 'admin')`
      )
      .run('System Administrator', envAdmin.username, `${envAdmin.username}@metropulse.local`, hash);
    row = {
      id: Number(info.lastInsertRowid),
      full_name: 'System Administrator',
      username: envAdmin.username,
      email: `${envAdmin.username}@metropulse.local`,
      role: 'admin',
    };
  }

  return {
    id: row.id,
    fullName: row.full_name,
    username: row.username,
    email: row.email,
    role: 'admin',
  };
}
