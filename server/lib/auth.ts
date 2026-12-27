// Passwords hashed with bcrypt; JWT carries the user id and role. Admin-only
// routes re-read the role from the database, so a demoted admin loses access at once.
import bcrypt from "bcryptjs";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import type { PublicUser, Role } from "../../shared/types";
import type { Db } from "../db";
import { HttpError } from "./http";

export interface AuthUser {
  id: string;
  role: Role;
  name: string;
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 10);
export const checkPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

export function signToken(secret: string, u: PublicUser) {
  return jwt.sign({ sub: u.id, role: u.role, name: u.name }, secret, { expiresIn: "7d" });
}

export const toPublic = (r: { id: string; email: string; name: string; role: Role }): PublicUser => ({ id: r.id, email: r.email, name: r.name, role: r.role });

function readToken(req: Request, secret: string): AuthUser | null {
  const h = req.headers.authorization;
  if (!h?.startsWith("Bearer ")) return null;
  try {
    const p = jwt.verify(h.slice(7), secret) as { sub: string; role: Role; name: string };
    return { id: p.sub, role: p.role, name: p.name };
  } catch {
    throw new HttpError(401, "invalid_token", "Your session has expired. Log in again.");
  }
}

export function authMiddleware(secret: string) {
  return {
    /** Sets res.locals.user when a valid token is present; anonymous otherwise. */
    optional(req: Request, res: Response, next: NextFunction) {
      try {
        res.locals.user = readToken(req, secret);
        next();
      } catch {
        res.locals.user = null;
        next();
      }
    },
    required(req: Request, res: Response, next: NextFunction) {
      const u = readToken(req, secret);
      if (!u) throw new HttpError(401, "auth_required", "Log in to do this");
      res.locals.user = u;
      next();
    },
  };
}

export function requireRole(db: Db, role: Role) {
  return async (_req: Request, res: Response, next: NextFunction) => {
    const u = res.locals.user as AuthUser | undefined;
    if (!u) throw new HttpError(401, "auth_required", "Log in to do this");
    const { rows } = await db.query(`SELECT role FROM users WHERE id = $1`, [u.id]);
    if (rows[0]?.role !== role) throw new HttpError(403, "forbidden", `Only ${role}s can do this`);
    next();
  };
}

/** Seed the demo accounts listed in the README. */
export async function seedUsers(db: Db, admin: { email: string; password: string }, fan: { email: string; password: string }) {
  const upsert = async (email: string, password: string, name: string, role: Role) => {
    await db.query(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role = EXCLUDED.role`,
      [email.toLowerCase(), name, await hashPassword(password), role],
    );
  };
  await upsert(admin.email, admin.password, "Match Admin", "admin");
  await upsert(fan.email, fan.password, "Demo Fan", "fan");
}
