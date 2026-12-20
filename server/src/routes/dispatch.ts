import { Router } from 'express';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam } from '../http.js';
import { sendHre, sendManifest } from '../services/mtc.js';
import { compactDate, peruDateOf, peruNow } from '../time.js';
import { randomBytes } from 'node:crypto';
import { escapeHtml } from './sales.js';

export const dispatchRouter = Router();
dispatchRouter.use(authRequired);

function docNumber(prefix: string) {
  return `${prefix}-${compactDate(peruNow())}-${randomBytes(2).toString('hex').toUpperCase()}`;
}

function peruDateTime(instant: Date) {
  return new Date(instant.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

async function loadTrip(id: number) {
  const trip = await prisma.trip.findUnique({
    where: { id },
    include: {
      route: { include: { stops: { orderBy: { stopOrder: 'asc' }, include: { destination: true, } } } },
      vehicle: true,
      driver: true,
      secondDriver: true,
      originDestination: { include: { terminal: true } },
      destinationDestination: { include: { terminal: true } },
      tickets: { where: { status: 'CONFIRMADO' }, orderBy: { seatNumber: 'asc' } },
    },
  });
  if (!trip) throw new HttpError(404, 'Viaje no encontrado');
  return trip;
}

function tripHeader(trip: Awaited<ReturnType<typeof loadTrip>>) {
  return {
    codigoViaje: trip.code,
    placa: trip.vehicle?.plate ?? null,
    numeroComunicacionGps: trip.vehicle?.gpsDeviceId ?? null,
    ruta: {
      codigo: trip.route.code,
      nombre: trip.route.name,
      sentido: trip.direction,
      origen: trip.originDestination.city,
      destino: trip.destinationDestination.city,
      escalas: trip.route.stops.map((s) => ({
        orden: s.stopOrder,
        destino: s.destination.city,
        horaEstimadaLlegada: peruDateTime(new Date(new Date(trip.departureAt).getTime() + s.etaMinutes * 60_000)),
        horaEstimadaSalida: peruDateTime(new Date(new Date(trip.departureAt).getTime() + s.etdMinutes * 60_000)),
      })),
    },
    terminalOrigen: trip.originDestination.terminal
      ? { nombre: trip.originDestination.terminal.name, direccion: trip.originDestination.terminal.address ?? trip.originDestination.terminalAddress ?? null }
      : { nombre: trip.originDestination.terminalAddress ?? trip.originDestination.city, direccion: trip.originDestination.terminalAddress ?? null },
    terminalDestino: trip.destinationDestination.terminal
      ? { nombre: trip.destinationDestination.terminal.name, direccion: trip.destinationDestination.terminal.address ?? trip.destinationDestination.terminalAddress ?? null }
      : { nombre: trip.destinationDestination.terminalAddress ?? trip.destinationDestination.city, direccion: trip.destinationDestination.terminalAddress ?? null },
    fechaSalida: peruDateOf(new Date(trip.departureAt)),
    horaSalida: peruDateTime(new Date(trip.departureAt)).slice(11) + ':00',
    horaEstimadaLlegada: peruDateTime(new Date(trip.estimatedArrivalAt)),
    conductores: [trip.driver, trip.secondDriver].filter(Boolean).map((d: any, i) => ({
      dni: d.dni,
      nombre: d.name,
      licencia: d.licenseNumber ?? null,
      turno: i === 0 ? 'PRINCIPAL' : 'RELEVO',
    })),
  };
}

// ---------- Manifiesto de pasajeros ----------

dispatchRouter.post(
  '/trips/:id/manifest',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const trip = await loadTrip(id);
    if (!trip.vehicle) throw new HttpError(400, 'Asigne un vehiculo antes de generar el manifiesto');
    if (trip.tickets.length === 0) throw new HttpError(400, 'El viaje no tiene pasajeros confirmados');
    const header = tripHeader(trip);
    const payload = {
      ...header,
      pasajeros: trip.tickets.map((t) => ({
        documento: t.passengerDoc,
        nombre: t.passengerName,
        asiento: t.seatNumber,
        origen: t.originName,
        destino: t.destinationName,
        tarifa: t.fare,
        boleto: t.code,
      })),
    };
    const manifest = await prisma.manifest.create({
      data: { tripId: id, number: docNumber('MAN'), status: 'GENERADO', passengerCount: trip.tickets.length, payloadJson: JSON.stringify(payload) },
    });
    await audit(req.user, 'GENERAR', 'Manifest', manifest.id, { tripId: id, number: manifest.number, passengers: trip.tickets.length });
    res.status(201).json(manifest);
  }),
);

dispatchRouter.get(
  '/manifests',
  allow('GERENCIA', 'DESPACHO_GPS', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const where = typeof req.query.tripId === 'string' && req.query.tripId ? { tripId: Number(req.query.tripId) } : undefined;
    res.json(await prisma.manifest.findMany({ where, include: { trip: { include: { route: true, vehicle: true } } }, orderBy: { id: 'desc' }, take: 200 }));
  }),
);

dispatchRouter.get(
  '/manifests/:id',
  allow('GERENCIA', 'DESPACHO_GPS', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const manifest = await prisma.manifest.findUnique({ where: { id }, include: { trip: { include: { route: true, vehicle: true } } } });
    if (!manifest) throw new HttpError(404, 'Manifiesto no encontrado');
    res.json(manifest);
  }),
);

dispatchRouter.post(
  '/manifests/:id/send',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const updated = await sendManifest(id);
    await audit(req.user, 'ENVIAR', 'Manifest', id, { status: updated.status, officialCode: updated.officialCode });
    res.json(updated);
  }),
);

// ---------- Hoja de Ruta Electronica ----------

async function buildHrePayload(tripId: number) {
  const trip = await loadTrip(tripId);
  if (!trip.vehicle) throw new HttpError(400, 'Asigne un vehiculo antes de generar la hoja de ruta');
  if (!trip.driver) throw new HttpError(400, 'Asigne al menos un conductor antes de generar la hoja de ruta');
  return { ...tripHeader(trip), tripulacion: trip.secondDriver ? [{ dni: trip.secondDriver.dni, nombre: trip.secondDriver.name, rol: 'RELEVO' }] : [] };
}

dispatchRouter.post(
  '/trips/:id/hre',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const payload = await buildHrePayload(id);
    const doc = await prisma.hreDocument.create({
      data: { tripId: id, number: docNumber('HRE'), status: 'GENERADO', payloadJson: JSON.stringify(payload) },
    });
    await audit(req.user, 'GENERAR', 'HreDocument', doc.id, { tripId: id, number: doc.number });
    res.status(201).json(doc);
  }),
);

dispatchRouter.get(
  '/hre',
  allow('GERENCIA', 'DESPACHO_GPS', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const where = typeof req.query.tripId === 'string' && req.query.tripId ? { tripId: Number(req.query.tripId) } : undefined;
    res.json(await prisma.hreDocument.findMany({ where, include: { trip: { include: { route: true, vehicle: true } } }, orderBy: { id: 'desc' }, take: 200 }));
  }),
);

dispatchRouter.get(
  '/hre/:id',
  allow('GERENCIA', 'DESPACHO_GPS', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const doc = await prisma.hreDocument.findUnique({ where: { id }, include: { trip: { include: { route: true, vehicle: true } } } });
    if (!doc) throw new HttpError(404, 'Hoja de ruta no encontrada');
    res.json(doc);
  }),
);

dispatchRouter.post(
  '/hre/:id/send',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const updated = await sendHre(id);
    await audit(req.user, 'ENVIAR', 'HreDocument', id, { status: updated.status, officialCode: updated.officialCode });
    res.json(updated);
  }),
);

dispatchRouter.get(
  '/hre/:id/print',
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const doc = await prisma.hreDocument.findUnique({ where: { id } });
    if (!doc) throw new HttpError(404, 'Hoja de ruta no encontrada');
    const p = JSON.parse(doc.payloadJson);
    const drivers = (p.conductores ?? []).map((d: any) => `${escapeHtml(d.nombre)} (DNI ${escapeHtml(d.dni)}, licencia ${escapeHtml(d.licencia ?? '-')}) - ${d.turno}`).join('<br>');
    const stops = (p.ruta?.escalas ?? []).map((s: any) => `${s.orden}. ${escapeHtml(s.destino)} - llega ${s.horaEstimadaLlegada} / sale ${s.horaEstimadaSalida}`).join('<br>');
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Hoja de Ruta ${escapeHtml(doc.number)}</title>
<style>body{font-family:Arial,sans-serif;margin:24px;font-size:13px}h1{font-size:16px}h2{font-size:13px;margin-bottom:4px}table{border-collapse:collapse;width:100%;margin-bottom:12px}td,th{border:1px solid #444;padding:4px 6px;text-align:left}@media print{button{display:none}}</style></head><body>
<h1>HOJA DE RUTA ELECTRONICA - ${escapeHtml(doc.number)}</h1>
<p><b>Estado:</b> ${doc.status} ${doc.officialCode ? `| Codigo oficial: ${escapeHtml(doc.officialCode)}` : ''}</p>
<p><b>Empresa:</b> Empresa de Transportes y Servicios Cruz de Mayo S.A.C.</p>
<table>
<tr><th>Placa</th><td>${escapeHtml(p.placa ?? '-')}</td><th>N GPS</th><td>${escapeHtml(p.numeroComunicacionGps ?? '-')}</td></tr>
<tr><th>Viaje</th><td>${escapeHtml(p.codigoViaje)}</td><th>Ruta</th><td>${escapeHtml(p.ruta?.nombre ?? '')} (${escapeHtml(p.direccion ?? p.ruta?.sentido ?? '')})</td></tr>
<tr><th>Origen</th><td>${escapeHtml(p.ruta?.origen ?? '')} - ${escapeHtml(p.terminalOrigen?.nombre ?? '')}</td><th>Destino</th><td>${escapeHtml(p.ruta?.destino ?? '')} - ${escapeHtml(p.terminalDestino?.nombre ?? '')}</td></tr>
<tr><th>Fecha salida</th><td>${escapeHtml(p.fechaSalida)} ${escapeHtml(p.horaSalida)}</td><th>Llegada estimada</th><td>${escapeHtml(p.horaEstimadaLlegada)}</td></tr>
<tr><th>Conductores</th><td colspan="3">${drivers || '-'}</td></tr>
<tr><th>Escalas comerciales</th><td colspan="3">${stops || '-'}</td></tr>
</table>
<p>Anote aqui cualquier ocurrencia durante el servicio y la hora de llegada. Al termino del servicio registre esta informacion en el sistema del MTC.</p>
<button onclick="window.print()">Imprimir</button></body></html>`;
    res.type('html').send(html);
  }),
);