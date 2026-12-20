import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam, parse } from '../http.js';

export const routesRouter = Router();
routesRouter.use(authRequired);

const stopSchema = z.object({
  destinationId: z.number().int().positive(),
  etaMinutes: z.number().int().min(0),
  etdMinutes: z.number().int().min(0),
  dwellMinutes: z.number().int().min(0).default(0),
  allowsBoarding: z.boolean().default(true),
  allowsAlighting: z.boolean().default(true),
  fareFromOrigin: z.number().min(0),
});

const routeSchema = z.object({
  code: z.string().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/),
  name: z.string().min(3).max(150),
  direction: z.enum(['IDA', 'REGRESO']),
  originDestinationId: z.number().int().positive(),
  stops: z.array(stopSchema).min(2),
  createReturn: z.boolean().optional(),
  returnCode: z.string().min(2).max(20).regex(/^[A-Za-z0-9_-]+$/).optional(),
  returnName: z.string().min(3).max(150).optional(),
});

function validateStops(originDestinationId: number, stops: z.infer<typeof stopSchema>[]) {
  if (stops[0].destinationId !== originDestinationId) throw new HttpError(400, 'La primera escala debe ser el destino origen de la ruta');
  const ids = new Set<number>();
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    if (ids.has(s.destinationId)) throw new HttpError(400, 'No se puede repetir un destino en la misma ruta');
    ids.add(s.destinationId);
    if (s.etaMinutes > s.etdMinutes) throw new HttpError(400, `Escala ${i + 1}: la hora estimada de llegada no puede ser mayor que la de salida`);
    if (i === 0 && s.etaMinutes !== 0) throw new HttpError(400, 'La primera escala debe tener etaMinutes = 0');
    if (i > 0) {
      const prev = stops[i - 1];
      if (s.etaMinutes < prev.etdMinutes) throw new HttpError(400, `Escala ${i + 1}: la llegada no puede ser anterior a la salida de la escala previa`);
      if (s.etdMinutes - s.etaMinutes < s.dwellMinutes) throw new HttpError(400, `Escala ${i + 1}: el tiempo de permanencia no cabe entre llegada y salida`);
    }
  }
  if (stops[0].fareFromOrigin !== 0) throw new HttpError(400, 'La primera escala debe tener tarifa acumulada 0');
  for (let i = 1; i < stops.length; i++) {
    if (stops[i].fareFromOrigin <= stops[i - 1].fareFromOrigin) throw new HttpError(400, `Escala ${i + 1}: la tarifa acumulada debe ser mayor que la anterior`);
  }
  if (stops[1].allowsAlighting === false) throw new HttpError(400, 'La segunda escala debe permitir bajar pasajeros');
}

/** Build the reverse-direction stops from a forward route. */
function reverseStops(stops: z.infer<typeof stopSchema>[]) {
  const n = stops.length;
  const leg: number[] = [];
  for (let i = 1; i < n; i++) leg[i] = stops[i].etaMinutes - stops[i - 1].etdMinutes;
  const total = stops[n - 1].fareFromOrigin;
  const out: z.infer<typeof stopSchema>[] = [];
  for (let j = 0; j < n; j++) {
    const src = stops[n - 1 - j];
    const eta = j === 0 ? 0 : out[j - 1].etdMinutes + leg[n - j];
    out.push({
      destinationId: src.destinationId,
      etaMinutes: eta,
      etdMinutes: eta + (j === n - 1 ? 0 : src.dwellMinutes),
      dwellMinutes: j === n - 1 ? 0 : src.dwellMinutes,
      allowsBoarding: j === n - 1 ? false : true,
      allowsAlighting: j === 0 ? false : true,
      fareFromOrigin: Math.round((total - src.fareFromOrigin) * 100) / 100,
    });
  }
  return out;
}

async function assertDestinations(stops: { destinationId: number }[]) {
  const ids = [...new Set(stops.map((s) => s.destinationId))];
  const found = await prisma.destination.findMany({ where: { id: { in: ids } } });
  if (found.length !== ids.length) throw new HttpError(400, 'Una o mas escalas no existen');
  const inactive = found.find((d) => !d.active);
  if (inactive) throw new HttpError(400, `El destino ${inactive.code} esta inactivo`);
}

routesRouter.get(
  '/routes',
  asyncHandler(async (req, res) => {
    const includeInactive = req.query.all === '1';
    const routes = await prisma.route.findMany({
      where: includeInactive ? undefined : { active: true },
      include: {
        origin: true,
        stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } },
        _count: { select: { trips: true } },
      },
      orderBy: { id: 'asc' },
    });
    res.json(routes);
  }),
);

routesRouter.get(
  '/routes/:id',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const route = await prisma.route.findUnique({
      where: { id },
      include: { origin: true, stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } } },
    });
    if (!route) throw new HttpError(404, 'Ruta no encontrada');
    res.json(route);
  }),
);

routesRouter.post(
  '/routes',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const data = parse(routeSchema, req.body);
    const code = data.code.toUpperCase();
    validateStops(data.originDestinationId, data.stops);
    await assertDestinations(data.stops);
    const dup = await prisma.route.findUnique({ where: { code } });
    if (dup) throw new HttpError(409, 'Ya existe una ruta con ese codigo');

    let returnCode = data.returnCode?.toUpperCase();
    let returnStops: z.infer<typeof stopSchema>[] | null = null;
    if (data.createReturn) {
      returnCode = returnCode ?? `${code}-R`;
      const dupR = await prisma.route.findUnique({ where: { code: returnCode } });
      if (dupR) throw new HttpError(409, 'Ya existe una ruta con el codigo de regreso');
      returnStops = reverseStops(data.stops);
      validateStops(returnStops[0].destinationId, returnStops);
    }

    const created = await prisma.$transaction(async (tx) => {
      const route = await tx.route.create({
        data: {
          code,
          name: data.name,
          direction: data.direction,
          originDestinationId: data.originDestinationId,
          stops: { create: data.stops.map((s, i) => ({ ...s, stopOrder: i + 1 })) },
        },
        include: { stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } } },
      });
      if (returnStops && returnCode) {
        const destName = data.stops[data.stops.length - 1].destinationId;
        const ret = await tx.route.create({
          data: {
            code: returnCode,
            name: data.returnName ?? reverseName(data.name),
            direction: data.direction === 'IDA' ? 'REGRESO' : 'IDA',
            originDestinationId: destName === data.originDestinationId ? data.originDestinationId : returnStops[0].destinationId,
            pairId: route.id,
            stops: { create: returnStops.map((s, i) => ({ ...s, stopOrder: i + 1 })) },
          },
          include: { stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } } },
        });
        await tx.route.update({ where: { id: route.id }, data: { pairId: ret.id } });
        return { route, returnRoute: ret };
      }
      return { route, returnRoute: null };
    });

    await audit(req.user, 'CREAR', 'Route', created.route.id, { code, stops: data.stops.length, returnCode: created.returnRoute?.code ?? null });
    res.status(201).json(created);
  }),
);

function reverseName(name: string) {
  const parts = name.split(/\s*(?:→|->|\/)\s*/).filter(Boolean);
  if (parts.length >= 2) return [...parts].reverse().join(' → ');
  return `${name} (regreso)`;
}

const routePatchSchema = z.object({
  name: z.string().min(3).max(150).optional(),
  active: z.boolean().optional(),
});

routesRouter.patch(
  '/routes/:id',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(routePatchSchema, req.body);
    if (data.active === true) {
      const route = await prisma.route.findUnique({ where: { id }, include: { stops: { include: { destination: true } } } });
      if (!route) throw new HttpError(404, 'Ruta no encontrada');
      const inactive = route.stops.find((s) => !s.destination.active);
      if (inactive) throw new HttpError(400, `No se puede activar: el destino ${inactive.destination.code} esta inactivo`);
    }
    const route = await prisma.route.update({ where: { id }, data, include: { stops: { include: { destination: true } } } });
    await audit(req.user, data.active === false ? 'DESACTIVAR' : 'ACTUALIZAR', 'Route', id, data);
    res.json(route);
  }),
);
