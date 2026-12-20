import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam, parse } from '../http.js';
import { randomBytes } from 'node:crypto';
import { compactDate, peruNow } from '../time.js';

/** CRUZ DE MAYO CARGO: shipments module that shares users, trips, vehicles and destinations. */
export const cargoRouter = Router();
cargoRouter.use(authRequired);

const createSchema = z.object({
  senderName: z.string().min(3).max(120),
  senderDoc: z.string().max(20).optional().nullable(),
  receiverName: z.string().min(3).max(120),
  receiverDoc: z.string().max(20).optional().nullable(),
  originDestinationId: z.number().int().positive(),
  destinationDestinationId: z.number().int().positive(),
  tripId: z.number().int().positive().optional().nullable(),
  vehicleId: z.number().int().positive().optional().nullable(),
  description: z.string().min(2).max(300),
  weightKg: z.number().positive(),
  declaredValue: z.number().min(0).default(0),
  freight: z.number().min(0),
});

cargoRouter.get(
  '/shipments',
  allow('GERENCIA', 'BOLETERIA', 'CAJA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const where: any = {};
    if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status;
    if (typeof req.query.tripId === 'string' && req.query.tripId) where.tripId = Number(req.query.tripId);
    const list = await prisma.shipment.findMany({
      where,
      include: { originDestination: true, destinationDestination: true, trip: true, vehicle: true },
      orderBy: { id: 'desc' },
      take: 200,
    });
    res.json(list);
  }),
);

cargoRouter.post(
  '/shipments',
  allow('GERENCIA', 'BOLETERIA', 'CAJA'),
  asyncHandler(async (req, res) => {
    const data = parse(createSchema, req.body);
    if (data.originDestinationId === data.destinationDestinationId) throw new HttpError(400, 'Origen y destino deben ser diferentes');
    const [o, d] = await Promise.all([
      prisma.destination.findUnique({ where: { id: data.originDestinationId } }),
      prisma.destination.findUnique({ where: { id: data.destinationDestinationId } }),
    ]);
    if (!o || !d) throw new HttpError(400, 'Destino de origen o destino no existe');
    if (data.tripId) {
      const trip = await prisma.trip.findUnique({ where: { id: data.tripId } });
      if (!trip) throw new HttpError(400, 'Viaje no existe');
      if (['FINALIZADO', 'CANCELADO'].includes(trip.status)) throw new HttpError(409, 'El viaje no admite carga');
    }
    const shipment = await prisma.shipment.create({
      data: {
        ...data,
        trackingCode: `CDM-${compactDate(peruNow())}-${randomBytes(3).toString('hex').toUpperCase()}`,
        userId: req.user!.id,
      },
      include: { originDestination: true, destinationDestination: true, trip: true },
    });
    await audit(req.user, 'REGISTRAR', 'Shipment', shipment.id, { trackingCode: shipment.trackingCode, freight: shipment.freight });
    res.status(201).json(shipment);
  }),
);

const patchSchema = z.object({
  status: z.enum(['REGISTRADO', 'EN_TRANSITO', 'ENTREGADO', 'CANCELADO']),
  tripId: z.number().int().positive().nullable().optional(),
  vehicleId: z.number().int().positive().nullable().optional(),
});

cargoRouter.patch(
  '/shipments/:id',
  allow('GERENCIA', 'DESPACHO_GPS', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(patchSchema, req.body);
    const current = await prisma.shipment.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'Envio no encontrado');
    if (current.status === 'ENTREGADO' && data.status !== 'ENTREGADO') throw new HttpError(409, 'Un envio entregado no puede cambiar de estado');
    if (current.status === 'CANCELADO' && data.status !== 'CANCELADO') throw new HttpError(409, 'Un envio cancelado no puede reactivarse');
    const shipment = await prisma.shipment.update({
      where: { id },
      data: { ...data, deliveredAt: data.status === 'ENTREGADO' ? new Date() : undefined },
      include: { originDestination: true, destinationDestination: true, trip: true, vehicle: true },
    });
    await audit(req.user, `ESTADO_${data.status}`, 'Shipment', id, data);
    res.json(shipment);
  }),
);
