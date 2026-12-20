import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { intParam, parse } from '../http.js';
import { checkLayout } from '../services/seats.js';
import { branchWhere, resolveBranchId, assertWriteAccess } from '../services/scope.js';

export const fleetRouter = Router();
fleetRouter.use(authRequired);

const vehicleSchema = z.object({
  plate: z.string().min(5).max(10).regex(/^[A-Za-z0-9-]+$/, 'placa invalida'),
  type: z.string().min(2).max(30).optional(),
  brand: z.string().max(60).optional().nullable(),
  model: z.string().max(60).optional().nullable(),
  capacity: z.number().int().min(1).max(80),
  seatLayout: z.string().max(1000).optional().nullable(),
  gpsDeviceId: z.string().max(60).optional().nullable(),
  active: z.boolean().optional(),
  branchId: z.number().int().positive().nullable().optional(),
});

fleetRouter.get(
  '/vehicles',
  asyncHandler(async (req, res) => {
    res.json(await prisma.vehicle.findMany({ where: branchWhere(req.user), orderBy: { plate: 'asc' } }));
  }),
);

fleetRouter.post(
  '/vehicles',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const data = parse(vehicleSchema, req.body);
    data.plate = data.plate.toUpperCase();
    const dup = await prisma.vehicle.findUnique({ where: { plate: data.plate } });
    if (dup) throw new HttpError(409, 'Ya existe un vehiculo con esa placa');
    if (data.seatLayout) {
      const layoutError = checkLayout(data.seatLayout, data.capacity);
      if (layoutError) throw new HttpError(400, layoutError);
    }
    const branchId = resolveBranchId(req.user, data.branchId ?? null);
    const vehicle = await prisma.vehicle.create({ data: { ...data, branchId } });
    await audit(req.user, 'CREAR', 'Vehicle', vehicle.id, { plate: vehicle.plate, branchId });
    res.status(201).json(vehicle);
  }),
);

fleetRouter.patch(
  '/vehicles/:id',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(vehicleSchema.partial(), req.body);
    if (data.plate) data.plate = data.plate.toUpperCase();
    const current = await prisma.vehicle.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'Vehiculo no encontrado');
    assertWriteAccess(req.user, current.branchId);
    if (data.branchId !== undefined) data.branchId = resolveBranchId(req.user, data.branchId);
    const nextLayout = data.seatLayout === undefined ? current.seatLayout : data.seatLayout;
    const nextCapacity = data.capacity === undefined ? current.capacity : data.capacity;
    if (nextLayout) {
      const layoutError = checkLayout(nextLayout, nextCapacity);
      if (layoutError) throw new HttpError(400, layoutError);
    } else if (data.capacity !== undefined && current.seatLayout) {
      const layoutError = checkLayout(current.seatLayout, nextCapacity);
      if (layoutError) throw new HttpError(400, layoutError);
    }
    const vehicle = await prisma.vehicle.update({ where: { id }, data });
    await audit(req.user, 'ACTUALIZAR', 'Vehicle', id, data);
    res.json(vehicle);
  }),
);

const driverSchema = z.object({
  dni: z.string().min(8).max(12).regex(/^[0-9]+$/, 'DNI invalido'),
  name: z.string().min(3).max(120),
  licenseNumber: z.string().max(30).optional().nullable(),
  licenseExpiresAt: z.string().datetime().optional().nullable(),
  phone: z.string().max(30).optional().nullable(),
  active: z.boolean().optional(),
  branchId: z.number().int().positive().nullable().optional(),
});

fleetRouter.get(
  '/drivers',
  asyncHandler(async (req, res) => {
    res.json(await prisma.driver.findMany({ where: branchWhere(req.user), orderBy: { name: 'asc' } }));
  }),
);

fleetRouter.post(
  '/drivers',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const data = parse(driverSchema, req.body);
    const dup = await prisma.driver.findUnique({ where: { dni: data.dni } });
    if (dup) throw new HttpError(409, 'Ya existe un conductor con ese DNI');
    const branchId = resolveBranchId(req.user, data.branchId ?? null);
    const driver = await prisma.driver.create({
      data: { ...data, branchId, licenseExpiresAt: data.licenseExpiresAt ? new Date(data.licenseExpiresAt) : null },
    });
    await audit(req.user, 'CREAR', 'Driver', driver.id, { dni: driver.dni, branchId });
    res.status(201).json(driver);
  }),
);

fleetRouter.patch(
  '/drivers/:id',
  allow('GERENCIA', 'DESPACHO_GPS'),
  asyncHandler(async (req, res) => {
    const id = intParam(req.params.id);
    const data = parse(driverSchema.partial(), req.body);
    const current = await prisma.driver.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, 'Conductor no encontrado');
    assertWriteAccess(req.user, current.branchId);
    if (data.branchId !== undefined) data.branchId = resolveBranchId(req.user, data.branchId);
    const driver = await prisma.driver.update({
      where: { id },
      data: { ...data, licenseExpiresAt: data.licenseExpiresAt ? new Date(data.licenseExpiresAt) : undefined },
    });
    await audit(req.user, 'ACTUALIZAR', 'Driver', id, data);
    res.json(driver);
  }),
);
