import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam, parse } from '../http.js';

export const destinationsRouter = Router();
destinationsRouter.use(authRequired);

const terminalSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  city: z.string().min(2).max(80),
  address: z.string().max(200).optional().nullable(),
  active: z.boolean().optional(),
});

destinationsRouter.get(
  '/terminals',
  asyncHandler(async (_req, res) => {
    res.json(await prisma.terminal.findMany({ orderBy: { name: 'asc' } }));
  }),
);

destinationsRouter.post(
  '/terminals',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const data = parse(terminalSchema, req.body);
    const dup = await prisma.terminal.findUnique({ where: { code: data.code } });
    if (dup) throw new HttpError(409, 'Ya existe un terminal con ese codigo');
    const terminal = await prisma.terminal.create({ data });
    await audit(req.user, 'CREAR', 'Terminal', terminal.id, data);
    res.status(201).json(terminal);
  }),
);

destinationsRouter.patch(
  '/terminals/:id',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(terminalSchema.partial(), req.body);
    const terminal = await prisma.terminal.update({ where: { id }, data });
    await audit(req.user, 'ACTUALIZAR', 'Terminal', id, data);
    res.json(terminal);
  }),
);

const destinationSchema = z.object({
  code: z.string().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/, 'solo letras, numeros, guion y guion bajo'),
  city: z.string().min(2).max(100),
  department: z.string().min(2).max(100),
  province: z.string().min(2).max(100),
  district: z.string().min(2).max(100),
  terminalAddress: z.string().max(250).optional().nullable(),
  terminalId: z.number().int().positive().optional().nullable(),
  lat: z.number().min(-90).max(90).optional().nullable(),
  lng: z.number().min(-180).max(180).optional().nullable(),
  active: z.boolean().optional(),
  notes: z.string().max(500).optional().nullable(),
});

destinationsRouter.get(
  '/destinations',
  asyncHandler(async (req, res) => {
    const includeInactive = req.query.all === '1';
    const list = await prisma.destination.findMany({
      where: includeInactive ? undefined : { active: true },
      include: { terminal: true },
      orderBy: [{ department: 'asc' }, { city: 'asc' }],
    });
    res.json(list);
  }),
);

destinationsRouter.post(
  '/destinations',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const data = parse(destinationSchema, req.body);
    const dup = await prisma.destination.findUnique({ where: { code: data.code.toUpperCase() } });
    if (dup) throw new HttpError(409, 'Ya existe un destino con ese codigo');
    if (data.terminalId) {
      const t = await prisma.terminal.findUnique({ where: { id: data.terminalId } });
      if (!t) throw new HttpError(400, 'Terminal no existe');
    }
    const destination = await prisma.destination.create({ data: { ...data, code: data.code.toUpperCase() }, include: { terminal: true } });
    await audit(req.user, 'CREAR', 'Destination', destination.id, data);
    res.status(201).json(destination);
  }),
);

destinationsRouter.patch(
  '/destinations/:id',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(destinationSchema.partial(), req.body);
    if (data.code) data.code = data.code.toUpperCase();
    if (data.terminalId) {
      const t = await prisma.terminal.findUnique({ where: { id: data.terminalId } });
      if (!t) throw new HttpError(400, 'Terminal no existe');
    }
    const destination = await prisma.destination.update({ where: { id }, data, include: { terminal: true } });
    await audit(req.user, data.active === false ? 'DESACTIVAR' : 'ACTUALIZAR', 'Destination', id, data);
    res.json(destination);
  }),
);
