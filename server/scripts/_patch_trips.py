p='server/src/routes/trips.ts'
s=open(p,encoding='utf-8').read()

s=s.replace(
"import { authRequired, allow } from '../auth.js';\n",
"import { authRequired, allow } from '../auth.js';\nimport { branchWhere, resolveBranchId, assertWriteAccess, assertBranchAccess, tripWhere } from '../services/scope.js';\n")

s=s.replace(
"  route: { include: { stops: { orderBy: { stopOrder: 'asc' as const }, include: { destination: true } } } },\n",
"  route: { include: { stops: { orderBy: { stopOrder: 'asc' as const }, include: { destination: true } } } },\n  branch: { select: { id: true, code: true, name: true, city: true } },\n",1)

s=s.replace(
"async function createTrip(data: { routeId: number; departureAt: Date; vehicleId?: number | null; driverId?: number | null; secondDriverId?: number | null; notes?: string | null }) {",
"async function createTrip(data: { routeId: number; departureAt: Date; vehicleId?: number | null; driverId?: number | null; secondDriverId?: number | null; notes?: string | null; branchId?: number | null }) {",1)

s=s.replace(
"  return prisma.trip.create({\n    data: {\n      code,\n      routeId: route.id,",
"  return prisma.trip.create({\n    data: {\n      code,\n      branchId: data.branchId ?? null,\n      routeId: route.id,",1)

s=s.replace(
"    const where: any = {};\n    if (typeof req.query.date === 'string' && req.query.date) {",
"    const where: any = { ...tripWhere(req.user) };\n    if (typeof req.query.date === 'string' && req.query.date) {",1)

old_get = """    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    res.json(trip);"""
new_get = """    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    assertBranchAccess(req.user, trip.branchId);
    res.json(trip);"""
assert old_get in s
s=s.replace(old_get,new_get,1)

# createSchema
s=s.replace(
"  notes: z.string().max(500).optional().nullable(),\n});\n\ntripsRouter.post(\n  '/trips',",
"  notes: z.string().max(500).optional().nullable(),\n  branchId: z.number().int().positive().optional().nullable(),\n});\n\ntripsRouter.post(\n  '/trips',",1)
s=s.replace(
"    const trip = await createTrip({ ...data, departureAt: new Date(data.departureAt) });",
"    const branchId = resolveBranchId(req.user, data.branchId ?? null);\n    const trip = await createTrip({ ...data, branchId, departureAt: new Date(data.departureAt) });",1)

# scheduleSchema
s=s.replace(
"  secondDriverId: z.number().int().positive().optional().nullable(),\n});\n\ntripsRouter.post(\n  '/trips/schedule',",
"  secondDriverId: z.number().int().positive().optional().nullable(),\n  branchId: z.number().int().positive().optional().nullable(),\n});\n\ntripsRouter.post(\n  '/trips/schedule',",1)
s=s.replace(
"    const data = parse(scheduleSchema, req.body);\n    if (data.startDate > data.endDate) throw new HttpError(400, 'La fecha final debe ser mayor o igual a la inicial');\n",
"    const data = parse(scheduleSchema, req.body);\n    const branchId = resolveBranchId(req.user, data.branchId ?? null);\n    if (data.startDate > data.endDate) throw new HttpError(400, 'La fecha final debe ser mayor o igual a la inicial');\n",1)
s=s.replace(
"""        const trip = await createTrip({
          routeId: route.id,
          departureAt,""",
"""        const trip = await createTrip({
          routeId: route.id,
          branchId,
          departureAt,""",1)

# patchSchema
old_patch = """const patchSchema = z.object({
  vehicleId: z.number().int().positive().nullable().optional(),
  driverId: z.number().int().positive().nullable().optional(),
  secondDriverId: z.number().int().positive().nullable().optional(),
  status: z.enum(['PROGRAMADO', 'ABORDANDO', 'EN_RUTA', 'FINALIZADO', 'CANCELADO']).optional(),
  disabledSeats: z.array(z.number().int().min(1)).optional().nullable(),
  notes: z.string().max(500).nullable().optional(),
});"""
new_patch = """const patchSchema = z.object({
  vehicleId: z.number().int().positive().nullable().optional(),
  driverId: z.number().int().positive().nullable().optional(),
  secondDriverId: z.number().int().positive().nullable().optional(),
  status: z.enum(['PROGRAMADO', 'ABORDANDO', 'EN_RUTA', 'FINALIZADO', 'CANCELADO']).optional(),
  disabledSeats: z.array(z.number().int().min(1)).optional().nullable(),
  notes: z.string().max(500).nullable().optional(),
  routeId: z.number().int().positive().optional(),
  departureAt: z.string().datetime().optional(),
  branchId: z.number().int().positive().nullable().optional(),
});"""
assert old_patch in s
s=s.replace(old_patch,new_patch,1)

# patch handler load + branch access
old_begin = """    const trip = await prisma.trip.findUnique({ where: { id } });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    if (trip.status === 'FINALIZADO' && data.status && data.status !== 'FINALIZADO') throw new HttpError(409, 'Un viaje finalizado no puede reabrirse');"""
new_begin = """    const trip = await prisma.trip.findUnique({ where: { id }, include: { route: { include: { stops: { orderBy: { stopOrder: 'asc' } } } } } });
    if (!trip) throw new HttpError(404, 'Viaje no encontrado');
    assertWriteAccess(req.user, trip.branchId);
    if (trip.status === 'FINALIZADO' && data.status && data.status !== 'FINALIZADO') throw new HttpError(409, 'Un viaje finalizado no puede reabrirse');"""
assert old_begin in s
s=s.replace(old_begin,new_begin,1)

# route change logic before vehicle
old_before = """    if (data.vehicleId) {"""
new_before = """    if (data.routeId && data.routeId !== trip.routeId) {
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
    if (data.vehicleId) {"""
assert old_before in s
s=s.replace(old_before,new_before,1)

# disabledSeats target vehicle
s=s.replace(
"    if (data.disabledSeats && trip.vehicleId) {\n      const v = await prisma.vehicle.findUnique({ where: { id: trip.vehicleId } });",
"    const targetVehicleId = data.vehicleId !== undefined ? data.vehicleId : trip.vehicleId;\n    if (data.disabledSeats && targetVehicleId) {\n      const v = await prisma.vehicle.findUnique({ where: { id: targetVehicleId } });",1)

# update data
old_update = """    const updated = await prisma.trip.update({
      where: { id },
      data: {
        ...data,
        disabledSeats: data.disabledSeats === undefined ? undefined : data.disabledSeats === null ? null : JSON.stringify(data.disabledSeats),
        closedAt: data.status === 'FINALIZADO' ? new Date() : undefined,
      },
      include: tripInclude,
    });"""
new_update = """    const routePatch = (data as any).__routePatch;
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
    });"""
assert old_update in s
s=s.replace(old_update,new_update,1)

# boarding mapping doc fields
old_board = """      tickets: trip.tickets.map((t) => ({
        id: t.id,
        code: t.code,
        seatNumber: t.seatNumber,
        passengerName: t.passengerName,
        passengerDoc: t.passengerDoc,
        originName: t.originName,
        destinationName: t.destinationName,
        fare: t.fare,
        status: t.status,
        boardedAt: t.boardedAt,
        boardable: t.status === 'CONFIRMADO' && !t.boardedAt,
      })),"""
new_board = """      tickets: trip.tickets.map((t) => ({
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
      })),"""
assert old_board in s
s=s.replace(old_board,new_board,1)

open(p,'w',encoding='utf-8',newline='').write(s)
print('trips.ts patched')
PYEOF