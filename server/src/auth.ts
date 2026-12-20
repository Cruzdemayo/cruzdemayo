import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from './env.js';
import { HttpError } from './errors.js';
import { prisma } from './db.js';

export type Role = 'GERENCIA' | 'BOLETERIA' | 'CAJA' | 'DESPACHO_GPS' | 'PASAJERO';

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  branchId?: number | null;
  username?: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(user, env.jwtSecret, { expiresIn: '12h' });
}

export function authRequired(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return next(new HttpError(401, 'Token requerido'));
  let payload: AuthUser;
  try {
    payload = jwt.verify(header.slice(7), env.jwtSecret) as AuthUser;
  } catch {
    return next(new HttpError(401, 'Token invalido o vencido'));
  }
  // Validate against the database: a removed or disabled account loses every access immediately,
  // and role changes apply without waiting for the token to expire.
  prisma.user
    .findUnique({ where: { id: payload.id }, select: { id: true, email: true, name: true, role: true, active: true, branchId: true, username: true } })
    .then((user) => {
      if (!user || !user.active) return next(new HttpError(401, 'Sesion no valida. Vuelve a iniciar sesion'));
      req.user = { id: user.id, email: user.email, name: user.name, role: user.role as Role, branchId: user.branchId, username: user.username };
      next();
    })
    .catch(next);
}

export function allow(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'No autenticado'));
    if (!roles.includes(req.user.role)) return next(new HttpError(403, 'No tiene permiso para esta operacion'));
    next();
  };
}

/** Role groups per central. */
export const GERENCIA = allow('GERENCIA');
export const BOLETERIA = allow('GERENCIA', 'BOLETERIA', 'CAJA');
export const DESPACHO = allow('GERENCIA', 'DESPACHO_GPS');
export const CARGO = allow('GERENCIA', 'BOLETERIA', 'DESPACHO_GPS', 'CAJA');
