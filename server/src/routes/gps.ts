import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { env } from '../env.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam, parse } from '../http.js';
import { processPendingFrames, requeueFrame } from '../services/sutranGps.js';
import { formatWall, parseWall, peruNow } from '../time.js';

export const gpsRouter = Router();

const ingestSchema = z.object({
  plate: z.string().min(5).max(10),
  deviceId: z.string().max(60).optional(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  speedKmh: z.number().min(0).max(250),
  direction: z.number().int().min(0).max(360).optional(),
  event: z.enum(['ER', 'PA', 'BP', 'EX']).optional(),
  deviceTime: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/, 'formato yyyy-mm-dd hh:mm:ss'),
});

/** Device -> backend GPS ingestion. Protected with a shared API key. */
gpsRouter.post(
  '/gps/ingest',
  asyncHandler(async (req, res) => {
    if (!env.ingestApiKey) throw new HttpError(503, 'Ingesta GPS no configurada (falta INGEST_API_KEY)');
    if (req.headers['x-api-key'] !== env.ingestApiKey) throw new HttpError(401, 'API key invalida');
    const data = parse(ingestSchema, req.body);
    const plate = data.plate.toUpperCase();
    const vehicle = await prisma.vehicle.findUnique({ where: { plate } });
    if (!vehicle || !vehicle.active) throw new HttpError(422, `Vehiculo ${plate} no registrado o inactivo`);
    if (vehicle.gpsDeviceId && data.deviceId && vehicle.gpsDeviceId !== data.deviceId) {
      throw new HttpError(422, 'El dispositivo GPS no corresponde a la placa');
    }
    const deviceTime = parseWall(data.deviceTime);
    if (!deviceTime) throw new HttpError(422, 'Fecha del dispositivo invalida');
    const nowPeru = peruNow();
    if (deviceTime.getTime() > nowPeru.getTime() + 5 * 60_000) throw new HttpError(422, 'La fecha del dispositivo esta adelantada respecto a la hora de Peru (UTC-5)');
    const dedupeKey = `${plate}|${data.deviceId ?? ''}|${formatWall(deviceTime)}|${data.lat.toFixed(5)}|${data.lng.toFixed(5)}`;
    const exists = await prisma.gpsFrame.findUnique({ where: { dedupeKey } });
    if (exists) {
      res.json({ duplicate: true, id: exists.id, status: exists.status });
      return;
    }
    const frame = await prisma.$transaction(async (tx) => {
      const created = await tx.gpsFrame.create({
        data: {
          vehicleId: vehicle.id,
          plate,
          deviceId: data.deviceId ?? vehicle.gpsDeviceId ?? null,
          lat: data.lat,
          lng: data.lng,
          speedKmh: data.speedKmh,
          direction: data.direction ?? null,
          event: data.event ?? 'ER',
          deviceTime,
          dedupeKey,
          status: 'PENDIENTE',
        },
      });
      if (!vehicle.lastGpsAt || vehicle.lastGpsAt < deviceTime) {
        await tx.vehicle.update({
          where: { id: vehicle.id },
          data: { lastLat: data.lat, lastLng: data.lng, lastSpeedKmh: data.speedKmh, lastEvent: data.event ?? 'ER', lastGpsAt: new Date() },
        });
      }
      return created;
    });
    res.status(201).json({ duplicate: false, id: frame.id, status: frame.status });
  }),
);

gpsRouter.use(authRequired);

gpsRouter.get(
  '/sutran/frames',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const where: any = {};
    if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status;
    if (typeof req.query.plate === 'string' && req.query.plate) where.plate = req.query.plate.toUpperCase();
    const take = Math.min(Number(req.query.limit) || 100, 500);
    const frames = await prisma.gpsFrame.findMany({ where, orderBy: { id: 'desc' }, take });
    res.json(frames);
  }),
);

const controlCache = { lastProcessAt: null as Date | null };

gpsRouter.post(
  '/sutran/process',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const summary = await processPendingFrames();
    controlCache.lastProcessAt = new Date();
    await audit(req.user, 'PROCESAR', 'Sutran', null, summary);
    res.json(summary);
  }),
);

gpsRouter.post(
  '/sutran/frames/:id/retry',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const frame = await requeueFrame(id);
    if (!frame) throw new HttpError(404, 'Trama no encontrada');
    await audit(req.user, 'REINTENTAR', 'GpsFrame', id);
    res.json(frame);
  }),
);

gpsRouter.get(
  '/sutran/logs',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const take = Math.min(Number(req.query.limit) || 50, 200);
    res.json(await prisma.integrationLog.findMany({ orderBy: { id: 'desc' }, take }));
  }),
);

gpsRouter.get(
  '/sutran/control',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (_req, res) => {
    const now = Date.now();
    const signalMs = env.gps.signalLossMinutes * 60_000;
    const vehicles = await prisma.vehicle.findMany({ where: { active: true } });
    const activeTrips = await prisma.trip.findMany({
      where: { status: { in: ['ABORDANDO', 'EN_RUTA'] } },
      include: { vehicle: true, route: true },
      orderBy: { departureAt: 'asc' },
    });
    const inCirculationIds = new Set(activeTrips.filter((t) => t.status === 'EN_RUTA' && t.vehicleId).map((t) => t.vehicleId));

    const vehicleRows = vehicles.map((v) => {
      const lastMs = v.lastGpsAt ? new Date(v.lastGpsAt).getTime() : null;
      const ageSec = lastMs === null ? null : Math.floor((now - lastMs) / 1000);
      const state = lastMs === null ? 'SIN_SENAL' : now - lastMs > signalMs ? 'SIN_SENAL' : now - lastMs <= 120_000 ? 'TRANSMITIENDO' : 'DEMORADO';
      return {
        id: v.id,
        plate: v.plate,
        gpsDeviceId: v.gpsDeviceId,
        inCirculation: inCirculationIds.has(v.id),
        state,
        lastLat: v.lastLat,
        lastLng: v.lastLng,
        lastSpeedKmh: v.lastSpeedKmh,
        lastEvent: v.lastEvent,
        lastGpsAt: v.lastGpsAt,
        ageSec,
      };
    });

    const [accepted, rejected, pending, retrying, lastAccepted, alerts, logs, lastMtclog, lastSutranLog, tripRows] = await Promise.all([
      prisma.gpsFrame.count({ where: { status: 'ACEPTADA' } }),
      prisma.gpsFrame.count({ where: { status: 'RECHAZADA' } }),
      prisma.gpsFrame.count({ where: { status: 'PENDIENTE' } }),
      prisma.gpsFrame.count({ where: { status: 'ERROR_ENVIO' } }),
      prisma.gpsFrame.findFirst({ where: { status: 'ACEPTADA' }, orderBy: { acceptedAt: 'desc' } }),
      prisma.gpsFrame.findMany({ where: { OR: [{ speedKmh: { gt: 90 } }, { event: { in: ['BP', 'EX'] } }], receivedAt: { gte: new Date(now - 24 * 3600 * 1000) } }, orderBy: { id: 'desc' }, take: 20 }),
      prisma.integrationLog.findMany({ where: { service: 'SUTRAN_GPS' }, orderBy: { id: 'desc' }, take: 15 }),
      prisma.integrationLog.findFirst({ where: { service: { startsWith: 'MTC_' } }, orderBy: { id: 'desc' } }),
      prisma.integrationLog.findFirst({ where: { service: 'SUTRAN_GPS' }, orderBy: { id: 'desc' } }),
      prisma.trip.count({ where: { status: 'EN_RUTA' } }),
    ]);

    res.json({
      generatedAt: new Date().toISOString(),
      counts: {
        vehiclesRegistered: vehicles.length,
        vehiclesInCirculation: inCirculationIds.size,
        vehiclesNoSignal: vehicleRows.filter((v) => v.state === 'SIN_SENAL').length,
        vehiclesTransmitting: vehicleRows.filter((v) => v.state === 'TRANSMITIENDO' || v.state === 'DEMORADO').length,
        accepted,
        rejected,
        pending,
        retrying,
        tripsEnRuta: tripRows,
      },
      lastConfirmation: lastAccepted
        ? { frameId: lastAccepted.id, plate: lastAccepted.plate, acceptedAt: lastAccepted.acceptedAt, sutranCode: lastAccepted.sutranCode, sutranRef: lastAccepted.sutranRef }
        : null,
      lastFrameAt: lastSutranLog?.createdAt ?? null,
      vehicles: vehicleRows,
      activeTrips: activeTrips.map((t) => ({ id: t.id, code: t.code, status: t.status, plate: t.vehicle?.plate ?? null, route: t.route.name, departureAt: t.departureAt })),
      alerts: alerts.map((a) => ({ id: a.id, plate: a.plate, speedKmh: a.speedKmh, event: a.event, deviceTime: a.deviceTime, status: a.status })),
      logs,
      services: {
        sutranGps: { configured: Boolean(env.sutran.apiUrl && env.sutran.token), urlSet: Boolean(env.sutran.apiUrl), tokenSet: Boolean(env.sutran.token) },
        mtcHre: { configured: Boolean(env.mtc.hreUrl && env.mtc.hreToken) },
        mtcManifest: { configured: Boolean(env.mtc.manifestUrl && env.mtc.manifestToken) },
        ingestion: { configured: Boolean(env.ingestApiKey) },
        lastMtcOperation: lastMtclog ? { service: lastMtclog.service, status: lastMtclog.status, createdAt: lastMtclog.createdAt, error: lastMtclog.error } : null,
        lastSutranOperation: lastSutranLog ? { status: lastSutranLog.status, httpStatus: lastSutranLog.httpStatus, createdAt: lastSutranLog.createdAt, error: lastSutranLog.error } : null,
      },
    });
  }),
);
