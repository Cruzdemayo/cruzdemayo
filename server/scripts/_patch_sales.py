p='server/src/routes/sales.ts'
s=open(p,encoding='utf-8').read()

# imports
s=s.replace(
"import { ticketPrintHtml } from '../services/ticketPrint.js';\n",
"import { ticketPrintHtml } from '../services/ticketPrint.js';\nimport { normalizeDocument, normalizeDiscount, applyDiscount, generateDiscountCode, DISCOUNT_LABEL } from '../services/discounts.js';\nimport { branchWhere, resolveBranchId, assertWriteAccess, assertBranchAccess, tripWhere } from '../services/scope.js';\n")

# saleSchema items add docType, sip, discountType
old_schema = """      z.object({
        seatNumber: z.number().int().min(1),
        originStopId: z.number().int().positive(),
        destinationStopId: z.number().int().positive(),
        passengerName: z.string().min(2).max(120),
        passengerDoc: z.string().min(4).max(20),
      }),"""
new_schema = """      z.object({
        seatNumber: z.number().int().min(1),
        originStopId: z.number().int().positive(),
        destinationStopId: z.number().int().positive(),
        passengerName: z.string().min(2).max(120),
        passengerDoc: z.string().min(4).max(20),
        docType: z.enum(['DNI', 'CE', 'PASAPORTE']).optional(),
        sip: z.string().max(20).optional().nullable(),
        discountType: z.enum(['NINGUNO', 'POLICIA', 'HIJO_POLICIA']).optional(),
      }),"""
assert old_schema in s
s=s.replace(old_schema,new_schema,1)

# POST /sales handler: after resolve segment, normalize and compute fare
old_loop = """        const seg = resolveSegment(stops, item.originStopId, item.destinationStopId);
        const key = `${item.seatNumber}:${seg.from.stopOrder}`;
        // Same seat may be sold twice only for non-overlapping segments.
        const overlapInRequest = lines.some((l) => l.seatNumber === item.seatNumber && l.originOrder < seg.to.stopOrder && seg.from.stopOrder < l.destinationOrder);
        if (overlapInRequest) throw new HttpError(409, `El asiento ${item.seatNumber} esta repetido en un tramo superpuesto`);
        void key;
        await assertSeatFree(tx as any, trip.id, item.seatNumber, seg.from.stopOrder, seg.to.stopOrder);
        seenSeats.add(String(item.seatNumber));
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
        });
        total += seg.fare;"""
new_loop = """        const seg = resolveSegment(stops, item.originStopId, item.destinationStopId);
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
        total += fare;"""
assert old_loop in s
s=s.replace(old_loop,new_loop,1)

# ticket create include doc fields (already spread lines)
# trip branch access + branchId
old_trip = """      const trip = await tx.trip.findUnique({ where: { id: data.tripId }, include: { vehicle: true, route: true } });
      if (!trip) throw new HttpError(404, 'Viaje no encontrado');"""
new_trip = """      const trip = await tx.trip.findUnique({ where: { id: data.tripId }, include: { vehicle: true, route: true, branch: true } });
      if (!trip) throw new HttpError(404, 'Viaje no encontrado');
      assertBranchAccess(req.user, trip.branchId);"""
assert old_trip in s
s=s.replace(old_trip,new_trip,1)

# sale create branchId
old_sale = """      const sale = await tx.sale.create({
        data: {
          number: code('V'),
          tripId: trip.id,
          buyerName: data.buyerName ?? null,
          buyerDoc: data.buyerDoc ?? null,
          total,
          userId: req.user!.id,"""
new_sale = """      const sale = await tx.sale.create({
        data: {
          number: code('V'),
          tripId: trip.id,
          branchId: trip.branchId ?? resolveBranchId(req.user, null),
          buyerName: data.buyerName ?? null,
          buyerDoc: data.buyerDoc ?? null,
          total,
          userId: req.user!.id,"""
assert old_sale in s
s=s.replace(old_sale,new_sale,1)

# tickets create include doc fields (lines already have them, spread)
old_tickets = "tickets: { create: lines.map((l) => ({ ...l, code: code('T'), tripId: trip.id })) },"
new_tickets = "tickets: { create: lines.map((l) => ({ ...l, code: code('T'), tripId: trip.id })) },"
s=s.replace(old_tickets,new_tickets,1)

# GET /sales filter branch
old_getsales = """    const where: any = {};
    if (typeof req.query.date === 'string' && req.query.date) {"""
new_getsales = """    const where: any = { ...branchWhere(req.user) };
    if (typeof req.query.date === 'string' && req.query.date) {"""
assert old_getsales in s
s=s.replace(old_getsales,new_getsales,1)

# GET /sales/:id branch access
old_getsaleid = """    const sale = await prisma.sale.findUnique({ where: { id }, include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada');
    res.json(sale);"""
new_getsaleid = """    const sale = await prisma.sale.findUnique({ where: { id }, include: { tickets: true, payments: true, trip: { include: { route: true, vehicle: true } } } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, sale.branchId);
    res.json(sale);"""
assert old_getsaleid in s
s=s.replace(old_getsaleid,new_getsaleid,1)

# void branch access
old_void = """    const sale = await prisma.sale.findUnique({ where: { id }, include: { trip: true } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada');"""
new_void = """    const sale = await prisma.sale.findUnique({ where: { id }, include: { trip: true } });
    if (!sale) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, sale.branchId);"""
assert old_void in s
s=s.replace(old_void,new_void,1)

# confirm branch access
old_confirm = """    const existing = await prisma.sale.findUnique({ where: { id }, include: { trip: true } });
    if (!existing) throw new HttpError(404, 'Venta no encontrada');"""
new_confirm = """    const existing = await prisma.sale.findUnique({ where: { id }, include: { trip: true } });
    if (!existing) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, existing.branchId);"""
assert old_confirm in s
s=s.replace(old_confirm,new_confirm,1)

# cancel branch access
old_cancel = """    const existing = await prisma.sale.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, 'Venta no encontrada');"""
new_cancel = """    const existing = await prisma.sale.findUnique({ where: { id } });
    if (!existing) throw new HttpError(404, 'Venta no encontrada');
    assertBranchAccess(req.user, existing.branchId);"""
assert old_cancel in s
s=s.replace(old_cancel,new_cancel,1)

# cash summary filter by branch
old_cash = """    const payments = await prisma.payment.findMany({ where: { createdAt: range, sale: { status: 'PAGADO' } } });"""
new_cash = """    const payments = await prisma.payment.findMany({ where: { createdAt: range, sale: { status: 'PAGADO', ...(req.user?.branchId ? { branchId: req.user.branchId } : {}) } } });"""
assert old_cash in s
s=s.replace(old_cash,new_cash,1)

open(p,'w',encoding='utf-8',newline='').write(s)
print('sales.ts patched')
PYEOF