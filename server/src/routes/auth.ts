import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow, signToken, type AuthUser, type Role } from '../auth.js';
import { parse } from '../http.js';
import { branchWhere, resolveBranchId } from '../services/scope.js';

export const authRouter = Router();

// Simple in-memory brute-force protection: lock an IP+identifier after repeated failures.
const failures = new Map<string, { count: number; first: number }>();
const MAX_FAILURES = 8;
const WINDOW_MS = 10 * 60_000;

function throttleKey(req: any, identifier: string) {
  return `${req.ip || req.socket?.remoteAddress || 'local'}|${identifier}`;
}
function assertNotThrottled(key: string) {
  const entry = failures.get(key);
  if (entry && Date.now() - entry.first < WINDOW_MS && entry.count >= MAX_FAILURES) {
    throw new HttpError(429, 'Demasiados intentos fallidos. Espere unos minutos antes de volver a intentar');
  }
  if (entry && Date.now() - entry.first >= WINDOW_MS) failures.delete(key);
}
function registerFailure(key: string) {
  const entry = failures.get(key);
  if (!entry) failures.set(key, { count: 1, first: Date.now() });
  else entry.count++;
  if (failures.size > 1000) failures.clear();
}

// One login accepts username, email or the generic "login" field.
const loginSchema = z
  .object({
    login: z.string().trim().min(1).max(120).optional(),
    email: z.string().trim().min(1).max(120).optional(),
    username: z.string().trim().min(1).max(120).optional(),
    password: z.string().min(1),
  })
  .refine((d) => Boolean(d.login || d.email || d.username), { message: 'Indica tu usuario o correo', path: ['login'] });

authRouter.post(
  '/auth/login',
  asyncHandler(async (req, res) => {
    const data = parse(loginSchema, req.body);
    const identifier = String(data.login ?? data.email ?? data.username ?? '').trim().toLowerCase();
    const key = throttleKey(req, identifier);
    assertNotThrottled(key);
    const user = await prisma.user.findFirst({
      where: { OR: [{ email: identifier }, { username: identifier }] },
      include: { branch: { select: { id: true, code: true, name: true, city: true } } },
    });
    if (!user || !user.active || !(await bcrypt.compare(data.password, user.passwordHash))) {
      registerFailure(key);
      throw new HttpError(401, 'Usuario o clave incorrectos');
    }
    failures.delete(key);
    const payload: AuthUser = { id: user.id, email: user.email, name: user.name, role: user.role as Role, branchId: user.branchId ?? null, username: user.username };
    await audit(payload, 'LOGIN', 'User', user.id);
    res.json({
      token: signToken(payload),
      user: { ...payload, branch: user.branch, branchId: user.branchId ?? null },
    });
  }),
);

authRouter.get('/auth/me', authRequired, (req, res) => res.json({ user: req.user }));

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{4,32}$/, 'Usuario invalido: use de 4 a 32 letras, numeros, punto, guion o guion bajo');

const userSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2),
  password: z.string().min(8),
  role: z.enum(['GERENCIA', 'BOLETERIA', 'CAJA', 'DESPACHO_GPS']),
  username: usernameSchema.optional().nullable(),
  branchId: z.number().int().positive().optional().nullable(),
});

const userSelect = { id: true, email: true, name: true, username: true, role: true, active: true, branchId: true, branch: true, createdAt: true } as const;

authRouter.get(
  '/users',
  authRequired,
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({ where: branchWhere(req.user), select: userSelect, orderBy: { id: 'asc' } });
    res.json(users);
  }),
);

authRouter.post(
  '/users',
  authRequired,
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const data = parse(userSchema, req.body);
    const email = data.email.toLowerCase();
    const username = data.username ? data.username.toLowerCase() : null;
    const branchId = resolveBranchId(req.user, data.branchId ?? null);
    if (branchId) {
      const branch = await prisma.branch.findUnique({ where: { id: branchId } });
      if (!branch) throw new HttpError(400, 'Sede no encontrada');
    }
    const exists = await prisma.user.findFirst({ where: { OR: [{ email }, ...(username ? [{ username }] : [])] } });
    if (exists) throw new HttpError(409, exists.email === email ? 'El correo ya esta registrado' : 'El usuario ya esta registrado');
    const user = await prisma.user.create({
      data: { email, username, name: data.name, role: data.role, branchId, passwordHash: await bcrypt.hash(data.password, 10) },
      select: userSelect,
    });
    await audit(req.user, 'CREAR', 'User', user.id, { email: user.email, username: user.username, role: user.role, branchId });
    res.status(201).json(user);
  }),
);

const userPatchSchema = z.object({
  name: z.string().min(2).optional(),
  role: z.enum(['GERENCIA', 'BOLETERIA', 'CAJA', 'DESPACHO_GPS']).optional(),
  active: z.boolean().optional(),
  password: z.string().min(8).optional(),
  username: usernameSchema.optional().nullable(),
  branchId: z.number().int().positive().nullable().optional(),
});

authRouter.patch(
  '/users/:id',
  authRequired,
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const data = parse(userPatchSchema, req.body);
    const target = await prisma.user.findUnique({ where: { id } });
    if (!target) throw new HttpError(404, 'Usuario no encontrado');
    if (req.user!.branchId && target.branchId !== req.user!.branchId) throw new HttpError(403, 'No tiene acceso a usuarios de otra sede');
    if (id === req.user!.id && data.active === false) throw new HttpError(400, 'No puede desactivar su propia cuenta');
    const patch: any = { ...data };
    if (data.password) patch.passwordHash = await bcrypt.hash(data.password, 10);
    delete patch.password;
    if (data.branchId !== undefined) patch.branchId = resolveBranchId(req.user, data.branchId);
    if (typeof data.username === 'string') {
      patch.username = data.username.toLowerCase();
      const dup = await prisma.user.findFirst({ where: { username: patch.username, NOT: { id } } });
      if (dup) throw new HttpError(409, 'El usuario ya esta registrado');
    }
    const user = await prisma.user.update({
      where: { id },
      data: patch,
      select: userSelect,
    });
    await audit(req.user, 'ACTUALIZAR', 'User', user.id, { fields: Object.keys(data) });
    res.json(user);
  }),
);

authRouter.get(
  '/branches',
  authRequired,
  asyncHandler(async (req, res) => {
    const branches = await prisma.branch.findMany({ where: branchWhere(req.user, 'id'), orderBy: { id: 'asc' } });
    res.json(branches);
  }),
);

authRouter.get(
  '/audit',
  authRequired,
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const take = Math.min(Number(req.query.limit) || 100, 500);
    const entity = typeof req.query.entity === 'string' ? req.query.entity : undefined;
    const logs = await prisma.auditLog.findMany({ where: entity ? { entity } : undefined, orderBy: { id: 'desc' }, take });
    res.json(logs);
  }),
);
