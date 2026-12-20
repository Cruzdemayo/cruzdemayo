import { Router, type Request } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma, serializableTx } from '../db.js';
import { env } from '../env.js';
import { asyncHandler, HttpError } from '../errors.js';
import { parse, intParam } from '../http.js';
import { audit } from '../audit.js';
import { signToken, type AuthUser } from '../auth.js';
import { getRouteStops, resolveSegment, fareBetween } from '../services/fares.js';
import { assertSeatFree, occupiedSeats, parseLayout, SEAT_BLOCKING_STATUSES } from '../services/seats.js';
import { ticketPrintHtml } from '../services/ticketPrint.js';
import { salesOpen } from '../services/settings.js';
import { answerPublicQuestion } from '../services/assistant.js';
import { compactDate, peruDateOf, peruInstant, peruNow } from '../time.js';
import { randomBytes } from 'node:crypto';

export const publicRouter = Router();

const COMPANY = {
  ruc: '20516884577',
  legalName: 'EMPRESA DE TRANSPORTE Y SERVICIOS CRUZ DE MAYO S.A.C.',
  tradeName: 'Cruz de Mayo',
  type: 'Sociedad Anónima Cerrada',
  status: 'Activo',
  startDate: '2007-09-01',
  whatsappNumber: '51950838517',
  phoneDisplay: '950 838 517',
};

function code(prefix: string) {
  return `${prefix}-${compactDate(peruNow())}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

function peruDateTime(instant: Date | string) {
  const d = new Date(instant);
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

function peruTime(instant: Date | string) {
  return peruDateTime(instant).slice(11, 16);
}

export function publicUser(u: {
  id: number;
  email: string;
  name: string;
  username: string | null;
  documentNumber: string | null;
  phone: string | null;
}) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    username: u.username,
    documentNumber: u.documentNumber,
    phone: u.phone,
    role: 'PASAJERO',
  };
}

async function requireCustomer(req: Request) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'Inicia sesion para continuar');
  let payload: AuthUser;
  try {
    payload = jwt.verify(header.slice(7), env.jwtSecret) as AuthUser;
  } catch {
    throw new HttpError(401, 'Sesion vencida o invalida');
  }
  if (payload.role !== 'PASAJERO') throw new HttpError(403, 'Acceso exclusivo para cuentas de pasajero');
  const user = await prisma.user.findUnique({ where: { id: payload.id } });
  if (!user || !user.active || user.role !== 'PASAJERO') throw new HttpError(401, 'Cuenta no disponible');
  return user;
}

async function optionalCustomer(req: Request) {
  try {
    return await requireCustomer(req);
  } catch {
    return null;
  }
}

// ---------- Configuracion publica ----------

publicRouter.get(
  '/public/config',
  asyncHandler(async (_req, res) => {
    res.json({
      company: COMPANY,
      whatsappNumber: COMPANY.whatsappNumber,
      phoneDisplay: COMPANY.phoneDisplay,
      salesOpen: await salesOpen(),
      erpPath: '/interprogrest/erp/',
      time: new Date().toISOString(),
    });
  }),
);

// ---------- Catalogo: destinos y rutas activas ----------

publicRouter.get(
  '/public/routes',
  asyncHandler(async (_req, res) => {
    const routes = await prisma.route.findMany({
      where: { active: true },
      include: {
        origin: true,
        stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } },
      },
      orderBy: { id: 'asc' },
    });
    const destinationMap = new Map<number, { id: number; code: string; city: string; department: string }>();
    const out = routes
      .filter((r) => r.stops.length >= 2 && r.stops.every((s) => s.destination.active))
      .map((r) => {
        const first = r.stops[0];
        const last = r.stops[r.stops.length - 1];
        for (const s of r.stops) {
          if (s.allowsBoarding || s.allowsAlighting) {
            destinationMap.set(s.destination.id, {
              id: s.destination.id,
              code: s.destination.code,
              city: s.destination.city,
              department: s.destination.department,
            });
          }
        }
        return {
          id: r.id,
          code: r.code,
          name: r.name,
          direction: r.direction,
          origin: { id: first.destination.id, code: first.destination.code, city: first.destination.city },
          destination: { id: last.destination.id, code: last.destination.code, city: last.destination.city },
          originStopId: first.id,
          destinationStopId: last.id,
          stops: r.stops.map((s) => ({
            id: s.id,
            destinationId: s.destinationId,
            city: s.destination.city,
            code: s.destination.code,
            stopOrder: s.stopOrder,
            etaMinutes: s.etaMinutes,
            etdMinutes: s.etdMinutes,
            allowsBoarding: s.allowsBoarding,
            allowsAlighting: s.allowsAlighting,
            fareFromOrigin: s.fareFromOrigin,
          })),
          totalFare: last.fareFromOrigin,
          durationMinutes: last.etdMinutes,
        };
      });
    res.json({
      destinations: [...destinationMap.values()].sort((a, b) => a.city.localeCompare(b.city)),
      routes: out,
      salesOpen: await salesOpen(),
    });
  }),
);

// ---------- Salidas y embarques en tiempo real ----------

type DepartureQuery = { date?: string; originId?: number; destinationId?: number };

export function boardingState(trip: { status: string; departureAt: Date | string }, now = Date.now()) {
  if (trip.status === 'CANCELADO') return 'CANCELADO';
  if (trip.status === 'FINALIZADO') return 'FINALIZADO';
  if (trip.status === 'EN_RUTA') return 'EN_RUTA';
  if (trip.status === 'ABORDANDO') return 'ABORDANDO';
  const dep = new Date(trip.departureAt).getTime();
  if (now >= dep - 120 * 60_000 && now <= dep + 30 * 60_000) return 'EMBARQUE_ABIERTO';
  if (now > dep + 30 * 60_000) return 'RETRASADO';
  return 'PROGRAMADO';
}

async function buildDepartures(query: DepartureQuery, opts: { requireVehicle: boolean; includeCancelled: boolean; includeCounts?: boolean }) {
  const date = query.date || peruDateOf(new Date());
  const start = peruInstant(date, '00:00');
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  const trips = await prisma.trip.findMany({
    where: {
      departureAt: { gte: start, lt: end },
      route: { active: true },
      ...(opts.includeCancelled ? {} : { status: { not: 'CANCELADO' } }),
    },
    include: {
      route: { include: { stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true } } } },
      vehicle: true,
      originDestination: true,
      destinationDestination: true,
    },
    orderBy: { departureAt: 'asc' },
  });

  const ticketRows = trips.length
    ? await prisma.ticket.findMany({
        where: { tripId: { in: trips.map((t) => t.id) }, status: { in: SEAT_BLOCKING_STATUSES } },
        select: { tripId: true, status: true, boardedAt: true },
      })
    : [];

  const now = Date.now();
  const rows: any[] = [];
  for (const trip of trips) {
    if (opts.requireVehicle && !trip.vehicle) continue;
    const stops = trip.route.stops;
    if (stops.length < 2) continue;
    const capacity = trip.vehicle?.capacity ?? 0;
    const layout = parseLayout(trip.vehicle?.seatLayout ?? null, capacity);
    let tripDisabled: number[] = [];
    try {
      tripDisabled = trip.disabledSeats ? JSON.parse(trip.disabledSeats) : [];
    } catch {
      tripDisabled = [];
    }
    const disabled = [...new Set([...layout.disabled, ...tripDisabled])].filter((n) => n >= 1 && n <= capacity);

    let fromStop = stops[0];
    let toStop = stops[stops.length - 1];
    if (query.originId || query.destinationId) {
      if (!query.originId || !query.destinationId) continue;
      const f = stops.find((s) => s.destinationId === query.originId);
      const t = stops.find((s) => s.destinationId === query.destinationId);
      if (!f || !t) continue;
      if (!f.allowsBoarding || !t.allowsAlighting || f.stopOrder >= t.stopOrder) continue;
      fromStop = f;
      toStop = t;
    }

    const fromInfo = {
      id: fromStop.id,
      stopOrder: fromStop.stopOrder,
      etaMinutes: fromStop.etaMinutes,
      etdMinutes: fromStop.etdMinutes,
      allowsBoarding: fromStop.allowsBoarding,
      allowsAlighting: fromStop.allowsAlighting,
      fareFromOrigin: fromStop.fareFromOrigin,
      destinationId: fromStop.destinationId,
      destinationName: fromStop.destination.city,
    };
    const toInfo = {
      id: toStop.id,
      stopOrder: toStop.stopOrder,
      etaMinutes: toStop.etaMinutes,
      etdMinutes: toStop.etdMinutes,
      allowsBoarding: toStop.allowsBoarding,
      allowsAlighting: toStop.allowsAlighting,
      fareFromOrigin: toStop.fareFromOrigin,
      destinationId: toStop.destinationId,
      destinationName: toStop.destination.city,
    };
    let fare = 0;
    try {
      fare = fareBetween(fromInfo, toInfo);
    } catch {
      continue;
    }
    const occupied = capacity
      ? await prisma.ticket.findMany({
          where: {
            tripId: trip.id,
            status: { in: SEAT_BLOCKING_STATUSES },
            originOrder: { lt: toStop.stopOrder },
            destinationOrder: { gt: fromStop.stopOrder },
          },
          select: { seatNumber: true },
        })
      : [];
    const occupiedSeats = [...new Set(occupied.map((t) => t.seatNumber))].sort((a, b) => a - b);
    const blocked = new Set([...occupiedSeats, ...disabled]);
    const ticketCounts = ticketRows.filter((t) => t.tripId === trip.id);
    const sold = ticketCounts.filter((t) => t.status === 'CONFIRMADO').length;
    const reserved = ticketCounts.filter((t) => t.status === 'RESERVADO').length;
    const boarded = ticketCounts.filter((t) => t.status === 'CONFIRMADO' && t.boardedAt).length;
    const arrivalAt = new Date(new Date(trip.departureAt).getTime() + toStop.etaMinutes * 60_000);

    rows.push({
      id: trip.id,
      code: trip.code,
      direction: trip.direction,
      status: trip.status,
      boardingState: boardingState(trip, now),
      boardingOpen: ['EMBARQUE_ABIERTO', 'ABORDANDO'].includes(boardingState(trip, now)),
      route: { id: trip.route.id, code: trip.route.code, name: trip.route.name },
      origin: { id: fromStop.destinationId, city: fromStop.destination.city, code: fromStop.destination.code },
      destination: { id: toStop.destinationId, city: toStop.destination.city, code: toStop.destination.code },
      originStopId: fromStop.id,
      destinationStopId: toStop.id,
      departureAt: trip.departureAt,
      estimatedArrivalAt: arrivalAt,
      departureTime: peruTime(trip.departureAt),
      arrivalTime: peruTime(arrivalAt),
      date,
      vehicle: trip.vehicle ? { plate: trip.vehicle.plate, capacity: trip.vehicle.capacity, brand: trip.vehicle.brand, model: trip.vehicle.model } : null,
      fare,
      capacity,
      occupied: occupiedSeats,
      disabled,
      seatsAvailable: Math.max(0, capacity - blocked.size),
      sold,
      reserved,
      boarded,
      durationMinutes: toStop.etaMinutes - fromStop.etaMinutes,
    });
  }
  return { date, departures: rows };
}

publicRouter.get(
  '/public/departures',
  asyncHandler(async (req, res) => {
    const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
    const originId = req.query.originId !== undefined && req.query.originId !== '' ? Number(req.query.originId) : undefined;
    const destinationId = req.query.destinationId !== undefined && req.query.destinationId !== '' ? Number(req.query.destinationId) : undefined;
    const data = await buildDepartures({ date, originId, destinationId }, { requireVehicle: true, includeCancelled: false });
    res.json({ ...data, salesOpen: await salesOpen(), generatedAt: new Date().toISOString() });
  }),
);

publicRouter.get(
  '/public/live',
  asyncHandler(async (req, res) => {
    const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : peruDateOf(new Date());
    const { departures } = await buildDepartures({ date }, { requireVehicle: false, includeCancelled: true });
    const summary = {
      departures: departures.length,
      boarding: departures.filter((d) => ['EMBARQUE_ABIERTO', 'ABORDANDO'].includes(d.boardingState)).length,
      enRoute: departures.filter((d) => d.boardingState === 'EN_RUTA').length,
      finished: departures.filter((d) => d.boardingState === 'FINALIZADO').length,
      cancelled: departures.filter((d) => d.boardingState === 'CANCELADO').length,
      sold: departures.reduce((a, d) => a + d.sold, 0),
      reserved: departures.reduce((a, d) => a + d.reserved, 0),
      boarded: departures.reduce((a, d) => a + d.boarded, 0),
      seatsAvailable: departures.reduce((a, d) => a + d.seatsAvailable, 0),
    };
    res.json({ date, generatedAt: new Date().toISOString(), salesOpen: await salesOpen(), summary, departures });
  }),
);

// ---------- Mapa de asientos publico ----------

publicRouter.get(
  '/public/trips/:id/seats',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const originStopId = intParam(String(req.query.originStopId ?? ''), 'originStopId');
    const destinationStopId = intParam(String(req.query.destinationStopId ?? ''), 'destinationStopId');
    const trip = await prisma.trip.findUnique({ where: { id }, include: { vehicle: true, route: true } });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    if (!trip.vehicle) throw new HttpError(400, 'El viaje aun no tiene vehiculo asignado');
    if (['CANCELADO', 'FINALIZADO'].includes(trip.status)) throw new HttpError(409, `El viaje esta ${trip.status}`);
    const stops = await getRouteStops(trip.routeId);
    const seg = resolveSegment(stops, originStopId, destinationStopId);
    const layout = parseLayout(trip.vehicle.seatLayout, trip.vehicle.capacity);
    let tripDisabled: number[] = [];
    try {
      tripDisabled = trip.disabledSeats ? JSON.parse(trip.disabledSeats) : [];
    } catch {
      tripDisabled = [];
    }
    const disabled = [...new Set([...layout.disabled, ...tripDisabled])].filter((n) => n >= 1 && n <= trip.vehicle!.capacity);
    const occupied = await occupiedSeats(id, seg.from.stopOrder, seg.to.stopOrder);
    res.json({
      tripId: id,
      code: trip.code,
      status: trip.status,
      plate: trip.vehicle.plate,
      brand: trip.vehicle.brand,
      model: trip.vehicle.model,
      type: trip.vehicle.type,
      capacity: trip.vehicle.capacity,
      layout: { ...layout, disabled },
      departureAt: trip.departureAt,
      departureTime: peruTime(trip.departureAt),
      originName: seg.from.destinationName,
      destinationName: seg.to.destinationName,
      fromStopId: seg.from.id,
      toStopId: seg.to.id,
      fare: seg.fare,
      occupied,
      salesOpen: await salesOpen(),
    });
  }),
);

// ---------- Cuenta de pasajero ----------

const registerSchema = z.object({
  firstName: z.string().min(2).max(60),
  lastName: z.string().min(2).max(60),
  username: z.string().regex(/^[a-zA-Z0-9._-]{4,24}$/, 'usuario invalido'),
  documentNumber: z.string().regex(/^[0-9]{8}$/, 'DNI invalido'),
  phone: z.string().regex(/^\+?\d[\d\s()-]{6,19}$/, 'telefono invalido'),
  email: z.string().email(),
  password: z.string().min(8).max(100),
  privacyConsent: z.literal(true),
});

publicRouter.post(
  '/public/auth/register',
  asyncHandler(async (req, res) => {
    const data = parse(registerSchema, req.body);
    const email = data.email.trim().toLowerCase();
    const username = data.username.trim().toLowerCase();
    const duplicate = await prisma.user.findFirst({
      where: { OR: [{ email }, { username }, { documentNumber: data.documentNumber }] },
    });
    if (duplicate) throw new HttpError(409, 'El usuario, correo o DNI ya esta registrado');
    const user = await prisma.user.create({
      data: {
        email,
        name: `${data.firstName.trim()} ${data.lastName.trim()}`,
        username,
        documentNumber: data.documentNumber,
        phone: data.phone.trim(),
        role: 'PASAJERO',
        passwordHash: await bcrypt.hash(data.password, 10),
      },
    });
    await audit(null, 'REGISTRO_WEB', 'User', user.id, { email });
    const payload: AuthUser = { id: user.id, email: user.email, name: user.name, role: 'PASAJERO' };
    res.status(201).json({ token: signToken(payload), user: publicUser(user) });
  }),
);

const loginSchema = z.object({ login: z.string().min(1), password: z.string().min(1) });

publicRouter.post(
  '/public/auth/login',
  asyncHandler(async (req, res) => {
    const data = parse(loginSchema, req.body);
    const login = data.login.trim().toLowerCase();
    const user = await prisma.user.findFirst({
      where: { role: 'PASAJERO', OR: [{ email: login }, { username: login }] },
    });
    if (!user || !user.active || !(await bcrypt.compare(data.password, user.passwordHash))) {
      throw new HttpError(401, 'Usuario/correo o contrasena incorrectos');
    }
    const payload: AuthUser = { id: user.id, email: user.email, name: user.name, role: 'PASAJERO' };
    await audit(payload, 'LOGIN_WEB', 'User', user.id);
    res.json({ token: signToken(payload), user: publicUser(user) });
  }),
);

publicRouter.post('/public/auth/logout', (_req, res) => res.json({ ok: true }));

publicRouter.get(
  '/public/me',
  asyncHandler(async (req, res) => {
    const user = await requireCustomer(req);
    res.json({ user: publicUser(user) });
  }),
);

publicRouter.get(
  '/public/account',
  asyncHandler(async (req, res) => {
    const user = await requireCustomer(req);
    const [reservations, tourInquiries, complaints, incidents] = await Promise.all([
      prisma.sale.findMany({
        where: { userId: user.id },
        include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } },
        orderBy: { id: 'desc' },
        take: 100,
      }),
      prisma.tourInquiry.findMany({ where: { userId: user.id }, orderBy: { id: 'desc' }, take: 50 }),
      prisma.complaint.findMany({ where: { userId: user.id }, orderBy: { id: 'desc' }, take: 50 }),
      prisma.incident.findMany({ where: { userId: user.id }, orderBy: { id: 'desc' }, take: 50 }),
    ]);
    res.json({
      user: publicUser(user),
      reservations: reservations.map((s) => ({
        id: s.id,
        number: s.number,
        status: s.status,
        total: s.total,
        channel: s.channel,
        createdAt: s.createdAt,
        confirmedAt: s.confirmedAt,
        trip: {
          id: s.trip.id,
          code: s.trip.code,
          departureAt: s.trip.departureAt,
          estimatedArrivalAt: s.trip.estimatedArrivalAt,
          status: s.trip.status,
          route: { code: s.trip.route.code, name: s.trip.route.name, direction: s.trip.direction },
          vehicle: s.trip.vehicle ? { plate: s.trip.vehicle.plate } : null,
        },
        payments: s.payments.map((p) => ({ method: p.method, amount: p.amount, reference: p.reference, createdAt: p.createdAt })),
        tickets: s.tickets.map((t) => ({
          code: t.code,
          seatNumber: t.seatNumber,
          passengerName: t.passengerName,
          passengerDoc: t.passengerDoc,
          originName: t.originName,
          destinationName: t.destinationName,
          fare: t.fare,
          status: t.status,
          boardedAt: t.boardedAt,
          statusLabel:
            t.status === 'ANULADO'
              ? 'ANULADO'
              : t.status === 'RESERVADO'
                ? 'Reserva provisional - pendiente de pago en agencia'
                : t.boardedAt
                  ? 'Boleto validado - pasajero abordado'
                  : 'Boleto validado - pendiente de abordar',
        })),
      })),
      tourInquiries,
      complaints,
      incidents,
    });
  }),
);

// ---------- Reserva web (sin pago en linea) ----------

const reservationSchema = z.object({
  tripId: z.number().int().positive(),
  originStopId: z.number().int().positive(),
  destinationStopId: z.number().int().positive(),
  phone: z.string().min(6).max(30).optional(),
  agency: z.string().max(120).optional(),
  items: z
    .array(
      z.object({
        seatNumber: z.number().int().min(1),
        passengerName: z.string().min(2).max(120),
        passengerDoc: z.string().min(4).max(20),
      }),
    )
    .min(1)
    .max(6),
});

publicRouter.post(
  '/public/reservations',
  asyncHandler(async (req, res) => {
    const customer = await requireCustomer(req);
    if (!(await salesOpen())) throw new HttpError(423, 'Las ventas estan pausadas por la agencia. Vuelve a consultar mas tarde.');
    const data = parse(reservationSchema, req.body);

    const result = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findUnique({ where: { id: data.tripId }, include: { vehicle: true, route: true } });
      if (!trip) throw new HttpError(404, 'Viaje no encontrado');
      if (!['PROGRAMADO', 'ABORDANDO'].includes(trip.status)) throw new HttpError(409, `No se pueden reservar pasajes: el viaje esta ${trip.status}`);
      if (!trip.vehicle) throw new HttpError(400, 'El viaje no tiene vehiculo asignado');
      if (new Date(trip.departureAt).getTime() < Date.now() - 30 * 60_000) throw new HttpError(409, 'El viaje ya salio; no se pueden reservar pasajes');

      const stops = await getRouteStops(trip.routeId);
      const layout = parseLayout(trip.vehicle.seatLayout, trip.vehicle.capacity);
      let tripDisabled: number[] = [];
      try {
        tripDisabled = trip.disabledSeats ? JSON.parse(trip.disabledSeats) : [];
      } catch {
        tripDisabled = [];
      }
      const disabled = new Set([...layout.disabled, ...tripDisabled]);
      const lines: any[] = [];
      let total = 0;
      for (const item of data.items) {
        if (item.seatNumber > trip.vehicle.capacity) throw new HttpError(400, `El asiento ${item.seatNumber} no existe en el vehiculo (capacidad ${trip.vehicle.capacity})`);
        if (disabled.has(item.seatNumber)) throw new HttpError(400, `El asiento ${item.seatNumber} esta bloqueado`);
        const seg = resolveSegment(stops, data.originStopId, data.destinationStopId);
        const overlapInRequest = lines.some((l) => l.seatNumber === item.seatNumber && l.originOrder < seg.to.stopOrder && seg.from.stopOrder < l.destinationOrder);
        if (overlapInRequest) throw new HttpError(409, `El asiento ${item.seatNumber} esta repetido en un tramo superpuesto`);
        await assertSeatFree(tx as any, trip.id, item.seatNumber, seg.from.stopOrder, seg.to.stopOrder);
        lines.push({
          seatNumber: item.seatNumber,
          passengerName: item.passengerName,
          passengerDoc: item.passengerDoc,
          originStopId: seg.from.id,
          destinationStopId: seg.to.id,
          originOrder: seg.from.stopOrder,
          destinationOrder: seg.to.stopOrder,
          originName: seg.from.destinationName,
          destinationName: seg.to.destinationName,
          fare: seg.fare,
          status: 'RESERVADO',
          code: code('T'),
          tripId: trip.id,
        });
        total += seg.fare;
      }
      total = Math.round(total * 100) / 100;
      const buyer = await tx.user.findUnique({ where: { id: customer.id } });
      if (data.phone && buyer) await tx.user.update({ where: { id: buyer.id }, data: { phone: data.phone.trim() } });
      return tx.sale.create({
        data: {
          number: code('R'),
          tripId: trip.id,
          buyerName: customer.name,
          buyerDoc: customer.documentNumber,
          total,
          status: 'RESERVADO',
          channel: 'WEB',
          userId: customer.id,
          tickets: { create: lines },
        },
        include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } },
      });
    }, serializableTx());

    await audit({ id: customer.id, email: customer.email, name: customer.name, role: 'PASAJERO' }, 'RESERVAR_WEB', 'Sale', result.id, {
      number: result.number,
      tripId: result.tripId,
      seats: result.tickets.map((t) => t.seatNumber),
      total: result.total,
    });
    res.status(201).json(result);
  }),
);

// ---------- Boleto publico: consulta e impresion ----------

async function loadPrintableTicket(rawCode: string) {
  const ticket = await prisma.ticket.findUnique({
    where: { code: rawCode.toUpperCase() },
    include: { sale: { include: { payments: true } }, trip: { include: { route: true, vehicle: true } } },
  });
  if (!ticket) throw new HttpError(404, 'Boleto no encontrado');
  return ticket;
}

publicRouter.get(
  '/public/tickets/:code',
  asyncHandler(async (req, res) => {
    const t = await loadPrintableTicket(String(req.params.code));
    res.json({
      code: t.code,
      status: t.status,
      paid: t.status === 'CONFIRMADO',
      boarded: Boolean(t.boardedAt),
      boardedAt: t.boardedAt,
      seatNumber: t.seatNumber,
      passengerName: t.passengerName,
      passengerDoc: t.passengerDoc,
      originName: t.originName,
      destinationName: t.destinationName,
      fare: t.fare,
      tripCode: t.trip.code,
      tripStatus: t.trip.status,
      departureAt: t.trip.departureAt,
      estimatedArrivalAt: t.trip.estimatedArrivalAt,
      vehiclePlate: t.trip.vehicle?.plate ?? null,
      saleNumber: t.sale.number,
      payments: t.sale.payments.map((p) => p.method),
    });
  }),
);

publicRouter.get(
  '/public/tickets/:code/print',
  asyncHandler(async (req, res) => {
    const t = await loadPrintableTicket(String(req.params.code));
    res.type('html').send(ticketPrintHtml(t));
  }),
);

// ---------- Libro de Reclamaciones, incidentes y consultas de tours ----------

const complaintSchema = z.object({
  type: z.enum(['reclamo', 'queja']).default('reclamo'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  consumerName: z.string().min(2).max(150),
  documentNumber: z.string().min(4).max(20),
  phone: z.string().min(5).max(30),
  email: z.string().email(),
  address: z.string().min(2).max(200),
  minor: z.boolean().optional(),
  representative: z.string().max(150).optional().nullable(),
  serviceDescription: z.string().min(2).max(300),
  amount: z.number().min(0).max(100000).optional(),
  detail: z.string().min(5).max(3000),
  request: z.string().min(2).max(2000),
  privacyConsent: z.literal(true),
});

publicRouter.post(
  '/public/complaints',
  asyncHandler(async (req, res) => {
    const data = parse(complaintSchema, req.body);
    const customer = await optionalCustomer(req);
    const now = new Date();
    const year = now.getFullYear();
    const count = await prisma.complaint.count({ where: { createdAt: { gte: new Date(Date.UTC(year, 0, 1)) } } });
    const item = await prisma.complaint.create({
      data: {
        code: code('LR'),
        correlative: count + 1,
        type: data.type,
        date: data.date ?? peruDateOf(now),
        consumerName: data.consumerName.trim(),
        documentNumber: data.documentNumber.trim(),
        phone: data.phone.trim(),
        email: data.email.trim().toLowerCase(),
        address: data.address.trim(),
        minor: Boolean(data.minor),
        representative: data.representative?.trim() || null,
        serviceDescription: data.serviceDescription.trim(),
        amount: data.amount ?? 0,
        detail: data.detail.trim(),
        request: data.request.trim(),
        userId: customer?.id ?? null,
        status: 'RECIBIDO',
        providerResponse: '',
      },
    });
    await audit(customer ? { id: customer.id, email: customer.email, name: customer.name, role: 'PASAJERO' } : null, 'REGISTRAR', 'Complaint', item.id, { code: item.code });
    res.status(201).json({ complaint: item });
  }),
);

const incidentSchema = z.object({
  name: z.string().min(2).max(150),
  phone: z.string().min(5).max(30),
  email: z.string().email().optional().or(z.literal('')),
  type: z.string().min(2).max(80),
  route: z.string().max(120).optional().nullable(),
  travelDate: z.string().max(20).optional().nullable(),
  reservationCode: z.string().max(40).optional().nullable(),
  detail: z.string().min(5).max(3000),
  privacyConsent: z.literal(true),
});

publicRouter.post(
  '/public/incidents',
  asyncHandler(async (req, res) => {
    const data = parse(incidentSchema, req.body);
    const customer = await optionalCustomer(req);
    const item = await prisma.incident.create({
      data: {
        code: code('IN'),
        name: data.name.trim(),
        phone: data.phone.trim(),
        email: data.email?.trim().toLowerCase() || null,
        type: data.type.trim(),
        route: data.route?.trim() || null,
        travelDate: data.travelDate || null,
        reservationCode: data.reservationCode?.trim() || null,
        detail: data.detail.trim(),
        userId: customer?.id ?? null,
        status: 'RECIBIDO',
        adminNotes: '',
      },
    });
    await audit(customer ? { id: customer.id, email: customer.email, name: customer.name, role: 'PASAJERO' } : null, 'REGISTRAR', 'Incident', item.id, { code: item.code });
    res.status(201).json({ incident: item });
  }),
);

const TOUR_PACKAGES: Record<string, string> = {
  'arequipa-colca': 'Lima · Arequipa · Cañón del Colca',
  'cusco-machu-picchu': 'Lima · Cusco · Machu Picchu',
  'selva-peruana': 'Lima · Selva peruana',
};

const tourSchema = z.object({
  region: z.enum(['europa', 'latinoamerica', 'norteamerica', 'asia', 'africa', 'oceania', 'otra']),
  country: z.string().min(2).max(80),
  origin: z.string().min(2).max(120),
  arrival: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  travellers: z.enum(['1', '2', '3', '4', '5+']),
  package: z.enum(['arequipa-colca', 'cusco-machu-picchu', 'selva-peruana']),
});

publicRouter.post(
  '/public/tour-inquiries',
  asyncHandler(async (req, res) => {
    const customer = await requireCustomer(req);
    const data = parse(tourSchema, req.body);
    const item = await prisma.tourInquiry.create({
      data: {
        code: code('TR'),
        userId: customer.id,
        name: customer.name,
        email: customer.email,
        phone: customer.phone,
        region: data.region,
        country: data.country.trim(),
        origin: data.origin.trim(),
        arrival: data.arrival,
        travellers: data.travellers,
        package: data.package,
        packageLabel: TOUR_PACKAGES[data.package],
        status: 'PENDIENTE_CONTACTO',
      },
    });
    res.status(201).json({ inquiry: item });
  }),
);

// ---------- Asistente con razonamiento hibrido (reglas + datos en vivo) ----------

const assistantSchema = z.object({ message: z.string().min(1).max(500) });

publicRouter.post(
  '/public/assistant',
  asyncHandler(async (req, res) => {
    const data = parse(assistantSchema, req.body);
    res.json(await answerPublicQuestion(data.message));
  }),
);

publicRouter.use('/public', (_req, res) => res.status(404).json({ error: 'Ruta publica no encontrada' }));
