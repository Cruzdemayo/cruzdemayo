import { Router } from 'express';
import { prisma } from '../db.js';
import { asyncHandler } from '../errors.js';
import { authRequired } from '../auth.js';
import { peruInstant, peruDateOf } from '../time.js';

export const dashboardRouter = Router();
dashboardRouter.use(authRequired);

dashboardRouter.get(
  '/dashboard',
  asyncHandler(async (_req, res) => {
    const today = peruDateOf(new Date());
    const start = peruInstant(today, '00:00');
    const end = new Date(start.getTime() + 24 * 3600 * 1000);
    const [destinations, routes, vehicles, drivers, tripsToday, tripsEnRuta, salesToday, ticketsToday, shipments, pendingFrames, rejectedFrames] = await Promise.all([
      prisma.destination.count({ where: { active: true } }),
      prisma.route.count({ where: { active: true } }),
      prisma.vehicle.count({ where: { active: true } }),
      prisma.driver.count({ where: { active: true } }),
      prisma.trip.count({ where: { departureAt: { gte: start, lt: end } } }),
      prisma.trip.count({ where: { status: 'EN_RUTA' } }),
      prisma.sale.aggregate({ where: { createdAt: { gte: start, lt: end }, status: 'PAGADO' }, _sum: { total: true }, _count: true }),
      prisma.ticket.count({ where: { createdAt: { gte: start, lt: end }, status: 'CONFIRMADO' } }),
      prisma.shipment.count({ where: { status: { in: ['REGISTRADO', 'EN_TRANSITO'] } } }),
      prisma.gpsFrame.count({ where: { status: { in: ['PENDIENTE', 'ERROR_ENVIO'] } } }),
      prisma.gpsFrame.count({ where: { status: 'RECHAZADA' } }),
    ]);
    res.json({
      date: today,
      destinations,
      routes,
      vehicles,
      drivers,
      tripsToday,
      tripsEnRuta,
      salesTodayCount: salesToday._count,
      salesTodayTotal: Math.round((salesToday._sum.total ?? 0) * 100) / 100,
      ticketsToday,
      openShipments: shipments,
      gpsPending: pendingFrames,
      gpsRejected: rejectedFrames,
    });
  }),
);
