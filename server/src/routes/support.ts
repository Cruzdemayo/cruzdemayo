import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam, parse } from '../http.js';
import { salesOpen, setSetting } from '../services/settings.js';

export const supportRouter = Router();
supportRouter.use(authRequired);

supportRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    res.json({ salesOpen: await salesOpen() });
  }),
);

supportRouter.patch(
  '/settings',
  allow('GERENCIA'),
  asyncHandler(async (req, res) => {
    const data = parse(z.object({ salesOpen: z.boolean() }), req.body);
    await setSetting('salesOpen', String(data.salesOpen));
    await audit(req.user, data.salesOpen ? 'ABRIR_VENTAS' : 'PAUSAR_VENTAS', 'Setting', null, data);
    res.json({ salesOpen: await salesOpen() });
  }),
);

// ---------- Libro de Reclamaciones ----------

supportRouter.get(
  '/complaints',
  allow('GERENCIA', 'BOLETERIA'),
  asyncHandler(async (_req, res) => {
    res.json(await prisma.complaint.findMany({ orderBy: { id: 'desc' }, take: 200 }));
  }),
);

const complaintPatch = z.object({
  status: z.enum(['RECIBIDO', 'EN_REVISION', 'RESPUESTA_PREPARADA', 'RESPONDIDO', 'CERRADO']).optional(),
  response: z.string().max(4000).optional(),
});

supportRouter.patch(
  '/complaints/:id',
  allow('GERENCIA', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(complaintPatch, req.body);
    const existing = await prisma.complaint.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, 'Reclamo no encontrado');
    const item = await prisma.complaint.update({
      where: { id },
      data: {
        status: data.status ?? undefined,
        providerResponse: data.response ?? undefined,
        respondedAt: data.status === 'RESPONDIDO' ? new Date() : undefined,
      },
    });
    await audit(req.user, 'ACTUALIZAR', 'Complaint', id, { code: item.code, status: item.status });
    res.json(item);
  }),
);

// ---------- Incidentes ----------

supportRouter.get(
  '/incidents',
  allow('GERENCIA', 'BOLETERIA'),
  asyncHandler(async (_req, res) => {
    res.json(await prisma.incident.findMany({ orderBy: { id: 'desc' }, take: 200 }));
  }),
);

const incidentPatch = z.object({
  status: z.enum(['RECIBIDO', 'EN_REVISION', 'CERRADO']).optional(),
  notes: z.string().max(4000).optional(),
});

supportRouter.patch(
  '/incidents/:id',
  allow('GERENCIA', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(incidentPatch, req.body);
    const existing = await prisma.incident.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, 'Incidente no encontrado');
    const item = await prisma.incident.update({
      where: { id },
      data: { status: data.status ?? undefined, adminNotes: data.notes ?? undefined },
    });
    await audit(req.user, 'ACTUALIZAR', 'Incident', id, { code: item.code, status: item.status });
    res.json(item);
  }),
);

// ---------- Consultas de tours internacionales ----------

supportRouter.get(
  '/tour-inquiries',
  allow('GERENCIA', 'BOLETERIA'),
  asyncHandler(async (_req, res) => {
    res.json(await prisma.tourInquiry.findMany({ orderBy: { id: 'desc' }, take: 200 }));
  }),
);

supportRouter.patch(
  '/tour-inquiries/:id',
  allow('GERENCIA', 'BOLETERIA'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(z.object({ status: z.enum(['PENDIENTE_CONTACTO', 'CONTACTADO', 'CERRADO']) }), req.body);
    const existing = await prisma.tourInquiry.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, 'Consulta no encontrada');
    const item = await prisma.tourInquiry.update({ where: { id }, data });
    await audit(req.user, 'ACTUALIZAR', 'TourInquiry', id, { code: item.code, status: item.status });
    res.json(item);
  }),
);
