import { Router } from 'express';
import { z } from 'zod';
import { prisma, serializableTx } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam, parse } from '../http.js';
import { getRouteStops, resolveSegment } from '../services/fares.js';
import { assertSeatFree, parseLayout } from '../services/seats.js';
import { ticketPrintHtml } from '../services/ticketPrint.js';
import { normalizeDocument, normalizeDiscount, applyDiscount, generateDiscountCode, DISCOUNT_LABEL } from '../services/discounts.js';
import { branchWhere, resolveBranchId, assertWriteAccess, assertBranchAccess, tripWhere } from '../services/scope.js';
import { compactDate, peruDateOf, peruNow } from '../time.js';
import { randomBytes } from 'node:crypto';

export const salesRouter = Router();
salesRouter.use(authRequired);

const saleSchema = z.object({
  tripId: z.number().int().positive(),
  buyerName: z.string().max(120).optional().nullable(),
  buyerDoc: z.string().max(20).optional().nullable(),
  items: z
    .array(
      z.object({
        seatNumber: z.number().int().min(1),
        originStopId: z.number().int().positive(),
        destinationStopId: z.number().int().positive(),
        passengerName: z.string().min(2).max(120),
        passengerDoc: z.string().min(4).max(20),
        docType: z.enum(['DNI', 'CE', 'PASAPORTE']).optional(),
        sip: z.string().max(20).optional().nullable(),
        discountType: z.enum(['NINGUNO', 'POLICIA', 'HIJO_POLICIA']).optional(),
      }),
    )
    .min(1)
    .max(10),
  payment: z.object({
    method: z.enum(['EFECTIVO', 'TARJETA', 'YAPE', 'PLIN', 'TRANSFERENCIA']),
    reference: z.string().max(60).optional().nullable(),
  }),
});

function code(prefix: string) {
  const now = peruNow();
  return `${prefix}-${compactDate(now)}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

salesRouter.post(
  '/sales',
  allow('GERENCIA', 'BOLETERIA', 'CAJA'),
  asyncHandler(async (req, res) => {
    const data = parse(saleSchema, req.body);
    const result = await prisma.$transaction(async (tx) => {
      const trip = await tx.trip.findUnique({ where: { id: data.tripId }, include: { vehicle: true, route: true, branch: true } });
      if (!trip) throw new HttpError(404, 'Viaje no encontrado');
      assertBranchAccess(req.user, trip.branchId);
      if (!['PROGRAMADO', 'ABORDANDO'].includes(trip.status)) throw new HttpError(409, `No se pueden vender pasajes: el viaje esta ${trip.status}`);
      if (!trip.vehicle) throw new HttpError(400, 'El viaje no tiene vehiculo asignado');
      if (new Date(trip.departureAt).getTime() < Date.now() - 30 * 60_000) throw new HttpError(409, 'El viaje ya salio; no se pueden vender pasajes');

      const stops = await getRouteStops(trip.routeId);
      const layout = parseLayout(trip.vehicle.seatLayout, trip.vehicle.capacity);
      const tripDisabled: number[] = trip.disabledSeats ? JSON.parse(trip.disabledSeats) : [];
      const disabled = new Set([...layout.disabled, ...tripDisabled]);

      const seenSeats = new Set<string>();
      const lines: any[] = [];
      let total = 0;
      for (const item of data.items) {
        if (item.seatNumber > trip.vehicle.capacity) throw new HttpError(400, `El asiento ${item.seatNumber} no existe en el vehiculo (capacidad ${trip.vehicle.capacity})`);
        if (disabled.has(item.seatNumber)) throw new HttpError(400, `El asiento ${item.seatNumber} esta bloqueado`);
        const seg = resolveSegment(stops, item.originStopId, item.destinationStopId);
        const key = `${item.seatNumber}:${seg.from.stopOrder}`;
        const overlapInRequest = lines.some((l) => l.seatNumber === item.seatNumber && l.originOrder < seg.to.stopOrder && seg.from.stopOrder < l.destinationOrder);
        if (overlapInRequest) throw new HttpError(409, `El asiento ${item.seatNumber} esta repetido en un tramo superpuesto`);
        void key;
        await assertSeatFree(tx as any, trip.id, item.seatNumber, seg.from.stopOrder, seg.to.stopOrder);
        seenSeats.add(String(item.seatNumber));
        const { docType, doc } = normalizeDocument(item.docType ?? 'DNI', item.passengerDoc);
        const { discountType, discountPercent, sip } = normalizeDiscount(item.discountType ?? 'NINGUNO', item.sip ?? null);
        const { baseFare, discountAmount, fare } = applyDiscount(seg.fare, discountPercent);
        const discountCode = discountType === 'HIJO_POLICIA' ? generateDiscountCode() : null;
        lines.push({
          seatNumber: item.seatNumber,
          passengerName: item.passengerName,
          passengerDoc: doc,
          docType,
          sip,
          discountType,
          discountPercent,
          discountCode,
          baseFare,
          discountAmount,
          originStopId: seg.from.id,
          destinationStopId: seg.to.id,
          originOrder: seg.from.stopOrder,
          destinationOrder: seg.to.stopOrder,
          originName: seg.from.destinationName,
          destinationName: seg.to.destinationName,
          fare,
        });
        total += fare;
      }
      total = Math.round(total * 100) / 100;

      const sale = await tx.sale.create({
        data: {
          number: code('V'),
          tripId: trip.id,
          branchId: trip.branchId ?? resolveBranchId(req.user, null),
          buyerName: data.buyerName ?? null,
          buyerDoc: data.buyerDoc ?? null,
          total,
          userId: req.user!.id,
          tickets: { create: lines.map((l) => ({ ...l, code: code('T'), tripId: trip.id })) },
          payments: { create: { method: data.payment.method, amount: total, reference: data.payment.reference ?? null } },
        },
        include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } },
      });
      return sale;
    }, serializableTx());

    await audit(req.user, 'VENDER', 'Sale', result.id, { number: result.number, total: result.total, tripId: result.tripId, seats: result.tickets.map((t) => t.seatNumber) });
    res.status(201).json(result);
  }),
);

salesRouter.get(
  '/sales',
  asyncHandler(async (req, res) => {
    const where: any = { ...branchWhere(req.user) };
    if (typeof req.query.date === 'string' && req.query.date) {
      const base = new Date(`${req.query.date}T00:00:00-05:00`);
      where.createdAt = { gte: base, lt: new Date(base.getTime() + 24 * 3600 * 1000) };
    }
    if (typeof req.query.tripId === 'string' && req.query.tripId) where.tripId = Number(req.query.tripId);
    if (typeof req.query.status === 'string' && req.query.status) where.status = req.query.status;
    if (typeof req.query.channel === 'string' && req.query.channel) where.channel = req.query.channel;
    const sales = await prisma.sale.findMany({ where, include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } }, orderBy: { id: 'desc' }, take: 200 });
    res.json(sales);
  }),
);

salesRouter.get(
  '/sales/:id',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const sale = await prisma.sale.findUnique({ where: { id }, include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, sale.branchId);
    res.json(sale);
  }),
);

salesRouter.post(
  '/sales/:id/void',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const sale = await prisma.sale.findUnique({ where: { id }, include: { trip: true } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, sale.branchId);
    if (sale.status === 'ANULADO') throw new HttpError(409, 'La venta ya fue anulada');
    if (sale.trip.status === 'FINALIZADO') throw new HttpError(409, 'No se puede anular una venta de un viaje finalizado');
    const updated = await prisma.$transaction(async (tx) => {
      await tx.ticket.updateMany({ where: { saleId: id }, data: { status: 'ANULADO' } });
      return tx.sale.update({ where: { id }, data: { status: 'ANULADO' }, include: { tickets: true, payments: true } });
    });
    await audit(req.user, 'ANULAR', 'Sale', id, { number: sale.number });
    res.json(updated);
  }),
);

salesRouter.get(
  '/tickets/:code/print',
  asyncHandler(async (req, res) => {
    const ticket = await prisma.ticket.findUnique({
      where: { code: req.params.code.toUpperCase() },
      include: { sale: { include: { payments: true } }, trip: { include: { route: true, vehicle: true } } },
    });
    if (!ticket) throw new HttpError(404, 'Boleto no encontrado');
    res.type('html').send(ticketPrintHtml(ticket));
  }),
);

// ---------- Reservas web: confirmar pago / cancelar ----------

const confirmSchema = z.object({
  method: z.enum(['EFECTIVO', 'TARJETA', 'YAPE', 'PLIN', 'TRANSFERENCIA']),
  reference: z.string().max(60).optional().nullable(),
});

salesRouter.post(
  '/sales/:id/confirm',
  allow('GERENCIA', 'BOLETERIA', 'CAJA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(confirmSchema, req.body);
    const existing = await prisma.sale.findUnique({ where: { id }, include: { trip: true } });
    if (!existing) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, existing.branchId);
    if (existing.status !== 'RESERVADO') throw new HttpError(409, 'La venta no es una reserva pendiente de pago');
    if (new Date(existing.trip.departureAt).getTime() < Date.now() - 30 * 60_000) throw new HttpError(409, 'El viaje ya salio; no se puede confirmar el pago');
    const updated = await prisma.$transaction(async (tx) => {
      await tx.payment.create({ data: { saleId: id, method: data.method, amount: existing.total, reference: data.reference ?? null } });
      await tx.ticket.updateMany({ where: { saleId: id, status: 'RESERVADO' }, data: { status: 'CONFIRMADO' } });
      return tx.sale.update({
        where: { id },
        data: { status: 'PAGADO', confirmedAt: new Date() },
        include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } },
      });
    });
    await audit(req.user, 'CONFIRMAR_PAGO', 'Sale', id, { number: existing.number, method: data.method, total: existing.total });
    res.json(updated);
  }),
);

salesRouter.post(
  '/sales/:id/cancel',
  allow('GERENCIA', 'BOLETERIA', 'CAJA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const existing = await prisma.sale.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, existing.branchId);
    if (existing.status !== 'RESERVADO') throw new HttpError(409, 'Solo se pueden cancelar reservas pendientes de pago; use anulacion de venta');
    const updated = await prisma.$transaction(async (tx) => {
      await tx.ticket.updateMany({ where: { saleId: id, status: 'RESERVADO' }, data: { status: 'ANULADO' } });
      return tx.sale.update({ where: { id }, data: { status: 'ANULADO' }, include: { tickets: true, payments: true } });
    });
    await audit(req.user, 'CANCELAR_RESERVA', 'Sale', id, { number: existing.number });
    res.json(updated);
  }),
);

// ---------- Embarque en tiempo real ----------

salesRouter.post(
  '/tickets/:code/board',
  allow('GERENCIA', 'BOLETERIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const code = req.params.code.toUpperCase();
    const ticket = await prisma.ticket.findUnique({ where: { code }, include: { trip: true } });
    if (!ticket) throw new HttpError(404, 'Boleto no encontrado');
    if (ticket.status === 'ANULADO') throw new HttpError(409, 'El boleto esta anulado');
    if (ticket.status === 'RESERVADO') throw new HttpError(409, 'La reserva no tiene pago confirmado; no se puede abordar');
    if (ticket.boardedAt) throw new HttpError(409, 'El pasajero ya fue registrado como abordado');
    if (['FINALIZADO', 'CANCELADO'].includes(ticket.trip.status)) throw new HttpError(409, `El viaje esta ${ticket.trip.status}; no se registra embarque`);
    if (Date.now() > new Date(ticket.trip.departureAt).getTime() + 12 * 3600_000) throw new HttpError(409, 'El viaje ya paso; no se puede registrar el embarque');
    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.ticket.update({ where: { id: ticket.id }, data: { boardedAt: new Date(), boardedBy: req.user!.id } });
      if (ticket.trip.status === 'PROGRAMADO') await tx.trip.update({ where: { id: ticket.tripId }, data: { status: 'ABORDANDO' } });
      return t;
    });
    await audit(req.user, 'ABORDAR', 'Ticket', ticket.id, { code, tripId: ticket.tripId, seat: ticket.seatNumber });
    res.json(updated);
  }),
);

salesRouter.post(
  '/tickets/:code/unboard',
  allow('GERENCIA', 'BOLETERIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const code = req.params.code.toUpperCase();
    const ticket = await prisma.ticket.findUnique({ where: { code }, include: { trip: true } });
    if (!ticket) throw new HttpError(404, 'Boleto no encontrado');
    if (!ticket.boardedAt) throw new HttpError(409, 'El boleto no tiene embarque registrado');
    if (ticket.trip.status === 'FINALIZADO') throw new HttpError(409, 'El viaje esta finalizado');
    const updated = await prisma.ticket.update({ where: { id: ticket.id }, data: { boardedAt: null, boardedBy: null } });
    await audit(req.user, 'DESABORDAR', 'Ticket', ticket.id, { code, tripId: ticket.tripId });
    res.json(updated);
  }),
);

salesRouter.get(
  '/cash/summary',
  asyncHandler(async (req, res) => {
    const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : peruDateOf(new Date());
    const base = new Date(`${date}T00:00:00-05:00`);
    const range = { gte: base, lt: new Date(base.getTime() + 24 * 3600 * 1000) };
    const payments = await prisma.payment.findMany({ where: { createdAt: range, sale: { status: 'PAGADO', ...(req.user?.branchId ? { branchId: req.user.branchId } : {}) } } });
    const byMethod: Record<string, { count: number; total: number }> = {};
    for (const p of payments) {
      byMethod[p.method] = byMethod[p.method] ?? { count: 0, total: 0 };
      byMethod[p.method].count++;
      byMethod[p.method].total = Math.round((byMethod[p.method].total + p.amount) * 100) / 100;
    }
    const sales = await prisma.sale.findMany({ where: { createdAt: range }, select: { status: true, total: true } });
    res.json({
      date,
      byMethod,
      total: Math.round(payments.reduce((a, p) => a + p.amount, 0) * 100) / 100,
      salesCount: sales.filter((s) => s.status === 'PAGADO').length,
      voidedCount: sales.filter((s) => s.status === 'ANULADO').length,
    });
  }),
);

function escapeHtml(s: string) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export { escapeHtml };
