import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { branchWhere, resolveBranchId, assertWriteAccess, assertBranchAccess, tripWhere } from '../services/scope.js';
import { intParam, parse } from '../http.js';
import { getRouteStops, resolveSegment } from '../services/fares.js';
import { occupiedSeats, parseLayout } from '../services/seats.js';
import { compactDate, peruDateOf, peruInstant, peruStampOf } from '../time.js';

export const tripsRouter = Router();
tripsRouter.use(authRequired);

const tripInclude = {
  route: { include: { stops: { orderBy: { stopOrder: 'asc' as const }, include: { destination: true } } } },
  branch: { select: { id: true, code: true, name: true, city: true } },
  vehicle: true,
  driver: true,
  secondDriver: true,
  originDestination: true,
  destinationDestination: true,
  manifests: { orderBy: { id: 'desc' as const }, take: 1 },
  hreDocs: { orderBy: { id: 'desc' as const }, take: 1 },
  _count: { select: { tickets: true, sales: true } },
};

async function arrivalFor(routeId: number, departureAt: Date): Promise<Date> {
  const stops = await getRouteStops(routeId);
  const last = stops[stops.length - 1];
  return new Date(departureAt.getTime() + last.etdMinutes * 60_000);
}

async function createTrip(data: { routeId: number; departureAt: Date; vehicleId?: number | null; driverId?: number | null; secondDriverId?: number | null; notes?: string | null; branchId?: number | null }) {
  const route = await prisma.route.findUnique({ where: { id: data.routeId }, include: { stops: true } });
  if (!route) throw new HttpError(404, 'Ruta no encontrada');
  if (!route.active) throw new HttpError(400, 'La ruta esta inactiva');
  if (route.stops.length < 2) throw new HttpError(400, 'La ruta no tiene escalas suficientes');
  if (data.vehicleId) {
    const v = await prisma.vehicle.findUnique({ where: { id: data.vehicleId } });
    if (!v || !v.active) throw new HttpError(400, 'Vehiculo no existe o esta inactivo');
  }
  const stops = [...route.stops].sort((a, b) => a.stopOrder - b.stopOrder);
  const first = stops[0];
  const last = stops[stops.length - 1];
  const code = `${route.code}-${peruStampOf(data.departureAt)}`;
  const dup = await prisma.trip.findUnique({ where: { code } });
  if (dup) throw new HttpError(409, `Ya existe un viaje programado con codigo ${code}`);
  return prisma.trip.create({
    data: {
      code,
      branchId: data.branchId ?? null,
      routeId: route.id,
      direction: route.direction,
      departureAt: data.departureAt,
      estimatedArrivalAt: new Date(data.departureAt.getTime() + last.etdMinutes * 60_000),
      originDestinationId: first.destinationId,
      destinationDestinationId: last.destinationId,
      vehicleId: data.vehicleId ?? null,
      driverId: data.driverId ?? null,
      secondDriverId: data.secondDriverId ?? null,
      notes: data.notes ?? null,
    },
    include: tripInclude,
  });
}

tripsRouter.get(
  '/trips',
  asyncHandler(async (req, res) => {
    const where: any = { ...tripWhere(req.user) };
    if (typeof req.query.date === 'string' && req.query.date) {
      const day = req.query.date; // YYYY-MM-DD (Peru)
      const start = peruInstant(day, '00:00');
      const end = new Date(start.getTime() + 24 * 3600 * 1000);
      where.departureAt = { gte: start, lt: end };
    }
    if (typeof req.query.routeId === 'string' && req.query.routeId) where.routeId = Number(req.query.routeId);
    if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status;
    if (typeof req.query.direction === 'string' && req.query.direction) where.direction = req.query.direction;
    const trips = await prisma.trip.findMany({ where, include: tripInclude, orderBy: { departureAt: 'asc' }, take: 300 });
    res.json(trips);
  }),
);

tripsRouter.get(
  '/trips/:id',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const trip = await prisma.trip.findUnique({
      where: { id },
      include: {
        ...tripInclude,
        tickets: { where: { status: 'CONFIRMADO' }, orderBy: [{ seatNumber: 'asc' }] },
        sales: { include: { payments: true, tickets: true }, orderBy: { id: 'desc' } },
        manifests: { orderBy: { id: 'desc' } },
        hreDocs: { orderBy: { id: 'desc' } },
      },
    });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    assertBranchAccess(req.user, trip.branchId);
    res.json(trip);
  }),
);

const createSchema = z.object({
  routeId: z.number().int().positive(),
  departureAt: z.string().datetime(),
  vehicleId: z.number().int().positive().optional().nullable(),
  driverId: z.number().int().positive().optional().nullable(),
  secondDriverId: z.number().int().positive().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  branchId: z.number().int().positive().optional().nullable(),
});

tripsRouter.post(
  '/trips',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const data = parse(createSchema, req.body);
    const branchId = resolveBranchId(req.user, data.branchId ?? null);
    const trip = await createTrip({ ...data, branchId, departureAt: new Date(data.departureAt) });
    await audit(req.user, 'CREAR', 'Trip', trip.id, { code: trip.code });
    res.status(201).json(trip);
  }),
);

const scheduleSchema = z.object({
  routeId: z.number().int().positive(),
  departureTimes: z.array(z.string().regex(/^\d{2}:\d{2}$/)).min(1).max(12),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recurrence: z.enum(['DIARIO', 'SEMANAL', 'MENSUAL']),
  daysOfWeek: z.array(z.number().int().min(1).max(7)).optional(),
  vehicleId: z.number().int().positive().optional().nullable(),
  driverId: z.number().int().positive().optional().nullable(),
  secondDriverId: z.number().int().positive().optional().nullable(),
  branchId: z.number().int().positive().optional().nullable(),
});

tripsRouter.post(
  '/trips/schedule',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const data = parse(scheduleSchema, req.body);
    const branchId = resolveBranchId(req.user, data.branchId ?? null);
    if (data.startDate > data.endDate) throw new HttpError(400, 'La fecha final debe ser mayor o igual a la inicial');
    const route = await prisma.route.findUnique({ where: { id: data.routeId } });
    if (!route) throw new HttpError(404, 'Ruta no encontrada');
    const start = new Date(`${data.startDate}T00:00:00Z`);
    const end = new Date(`${data.endDate}T00:00:00Z`);
    const dates: string[] = [];
    for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
      const dateStr = d.toISOString().slice(0, 10);
      const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
      if (data.recurrence === 'SEMANAL') {
        const days = data.daysOfWeek?.length ? data.daysOfWeek : [new Date(`${data.startDate}T00:00:00Z`).getUTCDay() || 7];
        if (!days.includes(dow)) continue;
      }
      if (data.recurrence === 'MENSUAL') {
        const dayOfMonth = start.getUTCDate();
        const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
        if (d.getUTCDate() !== Math.min(dayOfMonth, lastDay)) continue;
      }
      dates.push(dateStr);
      if (dates.length > 186) throw new HttpError(400, 'El rango genera demasiados dias; reduzca el periodo');
    }
    const existing = await prisma.trip.findMany({ where: { routeId: route.id, departureAt: { gte: peruInstant(data.startDate, '00:00'), lt: new Date(peruInstant(data.endDate, '00:00').getTime() + 24 * 3600 * 1000) } }, select: { code: true } });
    const existingCodes = new Set(existing.map((e) => e.code));
    const created: any[] = [];
    const skipped: string[] = [];
    for (const date of dates) {
      for (const time of data.departureTimes) {
        const departureAt = peruInstant(date, time);
        const code = `${route.code}-${compactDate(new Date(departureAt.getTime() - 5 * 3600 * 1000))}-${time.replace(':', '')}`;
        if (existingCodes.has(code)) {
          skipped.push(code);
          continue;
        }
        const trip = await createTrip({
          routeId: route.id,
          branchId,
          departureAt,
          vehicleId: data.vehicleId ?? null,
          driverId: data.driverId ?? null,
          secondDriverId: data.secondDriverId ?? null,
        });
        existingCodes.add(code);
        created.push(trip);
        await audit(req.user, 'CREAR', 'Trip', trip.id, { code: trip.code, scheduled: true });
      }
    }
    await audit(req.user, 'PROGRAMAR', 'Trip', route.id, { route: route.code, created: created.length, skipped: skipped.length, recurrence: data.recurrence });
    res.status(201).json({ created: created.length, skipped: skipped.length, trips: created });
  }),
);

const patchSchema = z.object({
  vehicleId: z.number().int().positive().nullable().optional(),
  driverId: z.number().int().positive().nullable().optional(),
  secondDriverId: z.number().int().positive().nullable().optional(),
  status: z.enum(['PROGRAMADO', 'ABORDANDO', 'EN_RUTA', 'FINALIZADO', 'CANCELADO']).optional(),
  disabledSeats: z.array(z.number().int().min(1)).optional().nullable(),
  notes: z.string().max(500).nullable().optional(),
  routeId: z.number().int().positive().optional(),
  departureAt: z.string().datetime().optional(),
  branchId: z.number().int().positive().nullable().optional(),
});

tripsRouter.patch(
  '/trips/:id',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(patchSchema, req.body);
    const trip = await prisma.trip.findUnique({ where: { id }, include: { route: { include: { stops: { orderBy: { stopOrder: 'asc' } } } } } });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    assertWriteAccess(req.user, trip.branchId);
    if (trip.status === 'FINALIZADO' && data.status && data.status !== 'FINALIZADO') throw new HttpError(409, 'Un viaje finalizado no puede reabrirse');
    if (data.routeId && data.routeId !== trip.routeId) {
      const ticketCount = await prisma.ticket.count({ where: { tripId: id } });
      if (ticketCount > 0) throw new HttpError(409, 'No se puede cambiar la ruta de un viaje con pasajes vendidos o reservados');
      const newRoute = await prisma.route.findUnique({ where: { id: data.routeId }, include: { stops: { orderBy: { stopOrder: 'asc' } } } });
      if (!newRoute || !newRoute.active) throw new HttpError(400, 'Ruta no encontrada o inactiva');
      if (newRoute.stops.length < 2) throw new HttpError(400, 'La ruta no tiene escalas suficientes');
      const stops = [...newRoute.stops].sort((a, b) => a.stopOrder - b.stopOrder);
      const first = stops[0]; const last = stops[stops.length - 1];
      const departureAt = data.departureAt ? new Date(data.departureAt) : trip.departureAt;
      data.departureAt = departureAt.toISOString();
      (data as any).__routePatch = { routeId: newRoute.id, direction: newRoute.direction, originDestinationId: first.destinationId, destinationDestinationId: last.destinationId, estimatedArrivalAt: new Date(departureAt.getTime() + last.etdMinutes * 60_000) };
    }
    if (data.vehicleId) {
      const v = await prisma.vehicle.findUnique({ where: { id: data.vehicleId } });
      if (!v || !v.active) throw new HttpError(400, 'Vehiculo no existe o esta inactivo');
      const clash = await prisma.trip.findFirst({ where: { id: { not: id }, vehicleId: data.vehicleId, status: { in: ['PROGRAMADO', 'ABORDANDO', 'EN_RUTA'] }, departureAt: { lt: trip.estimatedArrivalAt }, estimatedArrivalAt: { gt: trip.departureAt } } });
      if (clash) throw new HttpError(409, `El vehiculo ya esta asignado al viaje ${clash.code} en un horario superpuesto`);
    }
    if (data.driverId) {
      const d = await prisma.driver.findUnique({ where: { id: data.driverId } });
      if (!d || !d.active) throw new HttpError(400, 'Conductor no existe o esta inactivo');
    }
    const targetVehicleId = data.vehicleId !== undefined ? data.vehicleId : trip.vehicleId;
    if (data.disabledSeats && targetVehicleId) {
      const v = await prisma.vehicle.findUnique({ where: { id: targetVehicleId } });
      const bad = data.disabledSeats.find((s) => v && s > v.capacity);
      if (bad) throw new HttpError(400, `El asiento ${bad} excede la capacidad del vehiculo`);
    }
    if (data.status === 'CANCELADO') {
      const paid = await prisma.ticket.count({ where: { tripId: id, status: 'CONFIRMADO' } });
      if (paid > 0) throw new HttpError(409, 'No se puede cancelar un viaje con pasajes vendidos; anule los pasajes primero');
    }
    const routePatch = (data as any).__routePatch;
    delete (data as any).__routePatch;
    const patchData: any = {
      ...data,
      disabledSeats: data.disabledSeats === undefined ? undefined : data.disabledSeats === null ? null : JSON.stringify(data.disabledSeats),
      closedAt: data.status === 'FINALIZADO' ? new Date() : undefined,
    };
    if (data.departureAt) patchData.departureAt = new Date(data.departureAt);
    if (data.branchId !== undefined) patchData.branchId = resolveBranchId(req.user, data.branchId);
    if (routePatch) Object.assign(patchData, routePatch);
    const updated = await prisma.trip.update({
      where: { id },
      data: patchData,
      include: tripInclude,
    });
    await audit(req.user, data.status ? `ESTADO_${data.status}` : 'ACTUALIZAR', 'Trip', id, data);
    res.json(updated);
  }),
);

tripsRouter.post(
  '/trips/:id/close',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const trip = await prisma.trip.findUnique({ where: { id }, include: { tickets: { where: { status: 'CONFIRMADO' } }, sales: true } });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    if (trip.originDestinationId === trip.destinationDestinationId) throw new HttpError(400, 'Viaje invalido');
    const pendingShipments = await prisma.shipment.count({ where: { tripId: id, status: { in: ['REGISTRADO', 'EN_TRANSITO'] } } });
    const updated = await prisma.trip.update({ where: { id }, data: { status: 'FINALIZADO', closedAt: new Date() } });
    const summary = { trip: trip.code, tickets: trip.tickets.length, sales: trip.sales.length, revenue: trip.sales.filter((s) => s.status === 'PAGADO').reduce((a, s) => a + s.total, 0), pendingShipments };
    await audit(req.user, 'CERRAR', 'Trip', id, summary);
    res.json({ trip: updated, summary });
  }),
);

tripsRouter.get(
  '/trips/:id/seats',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const originStopId = intParam(String(req.query.originStopId), 'originStopId');
    const destinationStopId = intParam(String(req.query.destinationStopId), 'destinationStopId');
    const trip = await prisma.trip.findUnique({ where: { id }, include: { vehicle: true } });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    if (!trip.vehicle) throw new HttpError(400, 'El viaje aun no tiene vehiculo asignado');
    const stops = await getRouteStops(trip.routeId);
    const seg = resolveSegment(stops, originStopId, destinationStopId);
    const layout = parseLayout(trip.vehicle.seatLayout, trip.vehicle.capacity);
    const tripDisabled: number[] = trip.disabledSeats ? JSON.parse(trip.disabledSeats) : [];
    const disabled = [...new Set([...layout.disabled, ...tripDisabled])].filter((n) => n >= 1 && n <= trip.vehicle!.capacity);
    const occupied = await occupiedSeats(id, seg.from.stopOrder, seg.to.stopOrder);
    res.json({
      tripId: id,
      plate: trip.vehicle.plate,
      brand: trip.vehicle.brand,
      model: trip.vehicle.model,
      type: trip.vehicle.type,
      capacity: trip.vehicle.capacity,
      layout: { ...layout, disabled },
      stops,
      from: seg.from,
      to: seg.to,
      fare: seg.fare,
      occupied,
    });
  }),
);

tripsRouter.get(
  '/trips/:id/boarding',
  allow('GERENCIA', 'BOLETERIA', 'CAJA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const trip = await prisma.trip.findUnique({
      where: { id },
      include: {
        route: { include: { stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } } } },
        vehicle: true,
        driver: true,
        secondDriver: true,
        originDestination: true,
        destinationDestination: true,
        tickets: {
          where: { status: { in: ['CONFIRMADO', 'RESERVADO'] } },
          orderBy: [{ seatNumber: 'asc' }],
        },
      },
    });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    const confirmed = trip.tickets.filter((t) => t.status === 'CONFIRMADO');
    const reserved = trip.tickets.filter((t) => t.status === 'RESERVADO');
    const boarded = confirmed.filter((t) => t.boardedAt);
    res.json({
      trip,
      tickets: trip.tickets.map((t) => ({
        id: t.id,
        code: t.code,
        seatNumber: t.seatNumber,
        passengerName: t.passengerName,
        passengerDoc: t.passengerDoc,
        docType: t.docType,
        sip: t.sip,
        discountType: t.discountType,
        discountPercent: t.discountPercent,
        discountCode: t.discountCode,
        baseFare: t.baseFare,
        discountAmount: t.discountAmount,
        originName: t.originName,
        destinationName: t.destinationName,
        fare: t.fare,
        status: t.status,
        boardedAt: t.boardedAt,
        boardable: t.status === 'CONFIRMADO' && !t.boardedAt,
      })),
      summary: {
        capacity: trip.vehicle?.capacity ?? 0,
        sold: confirmed.length,
        reserved: reserved.length,
        boarded: boarded.length,
        pendingBoarding: confirmed.length - boarded.length,
        pendingPayment: reserved.length,
      },
    });
  }),
);

export { arrivalFor, peruDateOf };
