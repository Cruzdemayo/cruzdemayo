import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, login, MockServer, resetDb, seedUsers, startMockServer } from './helpers.js';
import { env } from '../src/env.js';
import { processPendingFrames } from '../src/services/sutranGps.js';
import { formatWall, peruDateOf, peruNow } from '../src/time.js';

const state: any = {};

beforeAll(async () => {
  await resetDb();
  await seedUsers();
  state.gerencia = await login('gerencia@test.pe', 'Gerencia123!');
  state.boleteria = await login('boleteria@test.pe', 'Boleteria123!');
  state.despacho = await login('despacho@test.pe', 'Despacho123!');
  state.caja = await login('caja@test.pe', 'Caja123!');
});

afterAll(async () => {
  env.sutran.apiUrl = '';
  env.sutran.token = '';
  env.mtc.hreUrl = '';
  env.mtc.hreToken = '';
  env.mtc.manifestUrl = '';
  env.mtc.manifestToken = '';
});

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('Flujo operativo completo (17 pasos)', () => {
  it('1. crea destinos y terminales dinamicamente', async () => {
    const term = await request(app).post('/api/terminals').set(auth(state.gerencia)).send({ code: 'TER-LIM', name: 'Terminal Lima Norte', city: 'Lima', address: 'Av. Tupac Amaru 100' });
    expect(term.status).toBe(201);
    state.terminal = term.body;

    const cities: [string, string, string, string, number, number][] = [
      ['LIM', 'Lima', 'Lima', 'Lima', -12.0464, -77.0428],
      ['PIS', 'Pisco', 'Ica', 'Pisco', -13.71, -76.2032],
      ['ICA', 'Ica', 'Ica', 'Ica', -14.0678, -75.7286],
      ['NAZ', 'Nazca', 'Ica', 'Nazca', -14.827, -74.935],
      ['AQP', 'Arequipa', 'Arequipa', 'Arequipa', -16.3989, -71.535],
      ['TAC', 'Tacna', 'Tacna', 'Tacna', -18.0146, -70.2536],
    ];
    state.dest = {};
    for (const [code, city, department, district, lat, lng] of cities) {
      const res = await request(app)
        .post('/api/destinations')
        .set(auth(state.gerencia))
        .send({ code, city, department, province: department, district, lat, lng, terminalId: code === 'LIM' ? term.body.id : null, terminalAddress: `Terminal ${city}` });
      expect(res.status).toBe(201);
      state.dest[code] = res.body;
    }
    // Desactivar Tacna: no aparece en la lista activa, si con all=1
    const off = await request(app).patch(`/api/destinations/${state.dest.TAC.id}`).set(auth(state.gerencia)).send({ active: false });
    expect(off.status).toBe(200);
    const activeList = await request(app).get('/api/destinations').set(auth(state.boleteria));
    expect(activeList.body.map((d: any) => d.code)).not.toContain('TAC');
    expect(activeList.body).toHaveLength(5);
    const allList = await request(app).get('/api/destinations?all=1').set(auth(state.gerencia));
    expect(allList.body).toHaveLength(6);
    // Permisos: boleteria no puede crear destinos
    const denied = await request(app).post('/api/destinations').set(auth(state.boleteria)).send({ code: 'X1', city: 'X', department: 'X', province: 'X', district: 'X' });
    expect(denied.status).toBe(403);
  });

  it('2-4. crea ruta de ida con escalas y ruta de regreso', async () => {
    const d = state.dest;
    const stops = [
      { destinationId: d.LIM.id, etaMinutes: 0, etdMinutes: 0, dwellMinutes: 0, allowsBoarding: true, allowsAlighting: false, fareFromOrigin: 0 },
      { destinationId: d.PIS.id, etaMinutes: 180, etdMinutes: 195, dwellMinutes: 15, allowsBoarding: true, allowsAlighting: true, fareFromOrigin: 45 },
      { destinationId: d.ICA.id, etaMinutes: 240, etdMinutes: 255, dwellMinutes: 15, allowsBoarding: true, allowsAlighting: true, fareFromOrigin: 70 },
      { destinationId: d.NAZ.id, etaMinutes: 360, etdMinutes: 370, dwellMinutes: 10, allowsBoarding: true, allowsAlighting: true, fareFromOrigin: 110 },
      { destinationId: d.AQP.id, etaMinutes: 600, etdMinutes: 600, dwellMinutes: 0, allowsBoarding: false, allowsAlighting: true, fareFromOrigin: 160 },
    ];
    // Validacion: tarifa no creciente debe fallar
    const bad = await request(app)
      .post('/api/routes')
      .set(auth(state.gerencia))
      .send({ code: 'BAD', name: 'Lima → Arequipa', direction: 'IDA', originDestinationId: d.LIM.id, stops: stops.map((s, i) => (i === 2 ? { ...s, fareFromOrigin: 40 } : s)) });
    expect(bad.status).toBe(400);

    const res = await request(app)
      .post('/api/routes')
      .set(auth(state.gerencia))
      .send({ code: 'LIM-AQP', name: 'Lima → Arequipa', direction: 'IDA', originDestinationId: d.LIM.id, stops, createReturn: true, returnCode: 'AQP-LIM', returnName: 'Arequipa → Lima' });
    expect(res.status).toBe(201);
    state.routeIda = res.body.route;
    state.routeReg = res.body.returnRoute;
    expect(state.routeIda.stops.map((s: any) => s.destination.code)).toEqual(['LIM', 'PIS', 'ICA', 'NAZ', 'AQP']);
    expect(state.routeReg.direction).toBe('REGRESO');
    expect(state.routeReg.pairId).toBe(state.routeIda.id);
    expect(state.routeReg.stops.map((s: any) => s.destination.code)).toEqual(['AQP', 'NAZ', 'ICA', 'PIS', 'LIM']);
    expect(state.routeReg.stops[4].fareFromOrigin).toBe(160);
    expect(state.routeReg.stops[0].allowsBoarding).toBe(true);
    expect(state.routeReg.stops[4].allowsAlighting).toBe(true);
    // boleteria no crea rutas
    expect((await request(app).post('/api/routes').set(auth(state.boleteria)).send({})).status).toBe(403);
  });

  it('5-7. registra flota, conductores y programa viajes de ida y regreso', async () => {
    const v = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({
      plate: 'ABC-123', type: 'BUS', brand: 'Volvo', capacity: 40, gpsDeviceId: 'GPS-001', seatLayout: JSON.stringify({ rows: 10, cols: 4, disabled: [40] }),
    });
    expect(v.status).toBe(201);
    state.vehicle = v.body;
    const v2 = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({ plate: 'DEF-456', capacity: 40 });
    expect(v2.status).toBe(201);
    state.vehicle2 = v2.body;

    const d1 = await request(app).post('/api/drivers').set(auth(state.despacho)).send({ dni: '40123456', name: 'Carlos Quispe', licenseNumber: 'Q12345678', licenseExpiresAt: '2027-12-31T00:00:00.000Z' });
    const d2 = await request(app).post('/api/drivers').set(auth(state.despacho)).send({ dni: '40987654', name: 'Luis Mamani', licenseNumber: 'M87654321' });
    expect(d1.status).toBe(201);
    expect(d2.status).toBe(201);
    state.driver1 = d1.body;
    state.driver2 = d2.body;

    const tomorrow = peruDateOf(new Date(Date.now() + 24 * 3600 * 1000));
    state.tomorrow = tomorrow;
    const sched = await request(app).post('/api/trips/schedule').set(auth(state.despacho)).send({
      routeId: state.routeIda.id, departureTimes: ['08:00', '20:00'], startDate: tomorrow, endDate: tomorrow, recurrence: 'DIARIO',
      vehicleId: state.vehicle.id, driverId: state.driver1.id, secondDriverId: state.driver2.id,
    });
    expect(sched.status).toBe(201);
    expect(sched.body.created).toBe(2);
    state.trip = sched.body.trips[0];

    const schedReg = await request(app).post('/api/trips/schedule').set(auth(state.despacho)).send({
      routeId: state.routeReg.id, departureTimes: ['10:00'], startDate: tomorrow, endDate: tomorrow, recurrence: 'DIARIO', vehicleId: state.vehicle2.id, driverId: state.driver1.id,
    });
    expect(schedReg.status).toBe(201);
    state.tripReg = schedReg.body.trips[0];
    expect(state.tripReg.direction).toBe('REGRESO');

    // Reprogramar el mismo horario no duplica
    const again = await request(app).post('/api/trips/schedule').set(auth(state.despacho)).send({
      routeId: state.routeIda.id, departureTimes: ['08:00', '20:00'], startDate: tomorrow, endDate: tomorrow, recurrence: 'DIARIO',
    });
    expect(again.body.created).toBe(0);
    expect(again.body.skipped).toBe(2);

    // Semanal: solo el dia indicado
    const dow = new Date(`${tomorrow}T00:00:00Z`).getUTCDay() || 7;
    const weekly = await request(app).post('/api/trips/schedule').set(auth(state.despacho)).send({
      routeId: state.routeReg.id, departureTimes: ['22:00'], startDate: tomorrow, endDate: peruDateOf(new Date(Date.now() + 8 * 24 * 3600 * 1000)), recurrence: 'SEMANAL', daysOfWeek: [dow],
    });
    expect(weekly.status).toBe(201);
    expect(weekly.body.created).toBe(2); // dos ocurrencias del mismo dia de semana

    // Asignar vehiculo y conductores (y validar cruce de vehiculo)
    const assign = await request(app).patch(`/api/trips/${state.trip.id}`).set(auth(state.despacho)).send({ vehicleId: state.vehicle.id, driverId: state.driver1.id, secondDriverId: state.driver2.id, status: 'ABORDANDO' });
    expect(assign.status).toBe(200);
    expect(assign.body.vehicle.plate).toBe('ABC-123');
    expect(assign.body.driver.dni).toBe('40123456');
    expect(assign.body.secondDriver.dni).toBe('40987654');

    const listed = await request(app).get(`/api/trips?date=${tomorrow}`).set(auth(state.boleteria));
    expect(listed.status).toBe(200);
    expect(listed.body.length).toBeGreaterThanOrEqual(3);
  });

  it('8. consulta distribucion de asientos y tarifa por tramo', async () => {
    const stops = state.routeIda.stops;
    const seats = await request(app).get(`/api/trips/${state.trip.id}/seats?originStopId=${stops[0].id}&destinationStopId=${stops[2].id}`).set(auth(state.boleteria));
    expect(seats.status).toBe(200);
    expect(seats.body.capacity).toBe(40);
    expect(seats.body.fare).toBe(70);
    expect(seats.body.occupied).toEqual([]);
    expect(seats.body.layout.disabled).toContain(40);
  });

  it('9-11. vende pasajes por tramos, impide superposicion, procesa pago e imprime boleto', async () => {
    const stops = state.routeIda.stops;
    const sell = (payload: any) => request(app).post('/api/sales').set(auth(state.boleteria)).send(payload);
    const item = (seat: number, from: number, to: number, name: string, doc: string) => ({ seatNumber: seat, originStopId: stops[from].id, destinationStopId: stops[to].id, passengerName: name, passengerDoc: doc });

    // Venta 1: asiento 12, Lima -> Ica (70)
    const s1 = await sell({ tripId: state.trip.id, buyerName: 'Juan Perez', buyerDoc: '12345678', items: [item(12, 0, 2, 'Juan Perez', '12345678')], payment: { method: 'EFECTIVO' } });
    expect(s1.status).toBe(201);
    expect(s1.body.total).toBe(70);
    expect(s1.body.payments[0].amount).toBe(70);
    expect(s1.body.tickets[0].code).toMatch(/^T-/);
    state.sale1 = s1.body;
    state.ticket1 = s1.body.tickets[0];

    // Asiento 12 ocupado para tramos superpuestos
    expect((await sell({ tripId: state.trip.id, items: [item(12, 0, 1, 'Otro Uno', '11111111')], payment: { method: 'EFECTIVO' } })).status).toBe(409);
    expect((await sell({ tripId: state.trip.id, items: [item(12, 0, 4, 'Otro Dos', '22222222')], payment: { method: 'EFECTIVO' } })).status).toBe(409);
    expect((await sell({ tripId: state.trip.id, items: [item(12, 1, 3, 'Otro Tres', '33333333')], payment: { method: 'EFECTIVO' } })).status).toBe(409);

    // Venta 2: mismo asiento 12, tramo Ica -> Arequipa (90), no se superpone
    const s2 = await sell({ tripId: state.trip.id, buyerName: 'Rosa Huaman', items: [item(12, 2, 4, 'Rosa Huaman', '44444444')], payment: { method: 'YAPE', reference: 'YP-001' } });
    expect(s2.status).toBe(201);
    expect(s2.body.total).toBe(90);

    // Venta 3: asiento 5, Lima -> Arequipa (160), tarjeta
    const s3 = await sell({ tripId: state.trip.id, items: [item(5, 0, 4, 'Pedro Torres', '55555555')], payment: { method: 'TARJETA', reference: 'POS-123' } });
    expect(s3.status).toBe(201);
    expect(s3.body.total).toBe(160);

    // Validaciones: asiento bloqueado, tramo invertido, asiento fuera de capacidad, viaje inexistente
    expect((await sell({ tripId: state.trip.id, items: [item(40, 0, 2, 'Bloqueado', '66666666')], payment: { method: 'EFECTIVO' } })).status).toBe(400);
    expect((await sell({ tripId: state.trip.id, items: [item(7, 3, 1, 'Invertido', '77777777')], payment: { method: 'EFECTIVO' } })).status).toBe(400);
    expect((await sell({ tripId: state.trip.id, items: [item(41, 0, 2, 'Excede', '88888888')], payment: { method: 'EFECTIVO' } })).status).toBe(400);
    expect((await sell({ tripId: 999999, items: [item(9, 0, 2, 'Sin viaje', '99999999')], payment: { method: 'EFECTIVO' } })).status).toBe(404);
    // Dos asientos superpuestos en la misma venta
    expect((await sell({ tripId: state.trip.id, items: [item(20, 0, 3, 'Ana Ruiz', '10101010'), item(20, 2, 4, 'Beto Ruiz', '20202020')], payment: { method: 'EFECTIVO' } })).status).toBe(409);
    // Permisos: despacho no vende
    expect((await request(app).post('/api/sales').set(auth(state.despacho)).send({ tripId: state.trip.id, items: [item(21, 0, 1, 'X', '12121212')], payment: { method: 'EFECTIVO' } })).status).toBe(403);

    // Asientos ocupados del tramo Lima -> Arequipa
    const seats = await request(app).get(`/api/trips/${state.trip.id}/seats?originStopId=${stops[0].id}&destinationStopId=${stops[4].id}`).set(auth(state.boleteria));
    expect(seats.body.occupied).toEqual([5, 12]);

    // Caja del dia
    const today = peruDateOf(new Date());
    const caja = await request(app).get(`/api/cash/summary?date=${today}`).set(auth(state.caja));
    expect(caja.status).toBe(200);
    expect(caja.body.total).toBe(320);
    expect(caja.body.salesCount).toBe(3);
    expect(caja.body.byMethod.EFECTIVO.total).toBe(70);
    expect(caja.body.byMethod.YAPE.total).toBe(90);
    expect(caja.body.byMethod.TARJETA.total).toBe(160);

    // Imprimir boleto
    const print = await request(app).get(`/api/tickets/${state.ticket1.code}/print`).set(auth(state.boleteria));
    expect(print.status).toBe(200);
    expect(print.headers['content-type']).toContain('text/html');
    expect(print.text).toContain(state.ticket1.code);
    expect(print.text).toContain('Juan Perez');
    expect(print.text).toContain('Asiento');
  });

  it('12. genera manifiesto de pasajeros y valida que sin MTC no se marque enviado', async () => {
    const m = await request(app).post(`/api/trips/${state.trip.id}/manifest`).set(auth(state.despacho)).send({});
    expect(m.status).toBe(201);
    expect(m.body.status).toBe('GENERADO');
    expect(m.body.passengerCount).toBe(3);
    const payload = JSON.parse(m.body.payloadJson);
    expect(payload.pasajeros).toHaveLength(3);
    expect(payload.placa).toBe('ABC-123');
    expect(payload.conductores).toHaveLength(2);
    state.manifest = m.body;

    // Sin configuracion MTC: 503 y el documento sigue GENERADO
    const send = await request(app).post(`/api/manifests/${m.body.id}/send`).set(auth(state.despacho));
    expect(send.status).toBe(503);
    const after = await request(app).get(`/api/manifests/${m.body.id}`).set(auth(state.despacho));
    expect(after.body.status).toBe('GENERADO');
    expect(after.body.sentAt).toBeNull();
  });

  it('13. registra Hoja de Ruta Electronica y la envia al servicio MTC configurado', async () => {
    const h = await request(app).post(`/api/trips/${state.trip.id}/hre`).set(auth(state.despacho)).send({});
    expect(h.status).toBe(201);
    expect(h.body.status).toBe('GENERADO');
    const payload = JSON.parse(h.body.payloadJson);
    expect(payload.placa).toBe('ABC-123');
    expect(payload.numeroComunicacionGps).toBe('GPS-001');
    expect(payload.conductores.map((c: any) => c.turno)).toEqual(['PRINCIPAL', 'RELEVO']);
    expect(payload.ruta.escalas).toHaveLength(5);
    state.hre = h.body;

    // Sin URL MTC: no se envia
    expect((await request(app).post(`/api/hre/${h.body.id}/send`).set(auth(state.despacho))).status).toBe(503);

    const mock: MockServer = await startMockServer();
    try {
      env.mtc.hreUrl = mock.url;
      env.mtc.hreToken = 'mtc-test-token';
      mock.respond(() => ({ status: 200, body: { aceptado: true, codigo: 'HRE-2026-0001', mensaje: 'Registrado' } }));
      const sent = await request(app).post(`/api/hre/${h.body.id}/send`).set(auth(state.despacho));
      expect(sent.status).toBe(200);
      expect(sent.body.status).toBe('ACEPTADO');
      expect(sent.body.officialCode).toBe('HRE-2026-0001');
      expect(mock.calls[0].headers.authorization).toBe('Bearer mtc-test-token');
      expect(mock.calls[0].body.placa).toBe('ABC-123');

      // Manifiesto: observado y luego aceptado
      env.mtc.manifestUrl = mock.url;
      env.mtc.manifestToken = 'mtc-test-token';
      mock.respond(() => ({ status: 200, body: { estado: 'OBSERVADO', codigo: 'OBS-1', mensaje: 'Revisar conductor' } }));
      const obs = await request(app).post(`/api/manifests/${state.manifest.id}/send`).set(auth(state.despacho));
      expect(obs.body.status).toBe('OBSERVADO');
      mock.respond(() => ({ status: 200, body: { estado: 'ACEPTADO', codigo: 'MAN-2026-0001' } }));
      const acc = await request(app).post(`/api/manifests/${state.manifest.id}/send`).set(auth(state.despacho));
      expect(acc.body.status).toBe('ACEPTADO');
      expect(acc.body.officialCode).toBe('MAN-2026-0001');

      // Imprimir hoja de ruta
      const print = await request(app).get(`/api/hre/${h.body.id}/print`).set(auth(state.despacho));
      expect(print.status).toBe(200);
      expect(print.text).toContain(h.body.number);
      expect(print.text).toContain('ABC-123');
    } finally {
      env.mtc.hreUrl = '';
      env.mtc.hreToken = '';
      env.mtc.manifestUrl = '';
      env.mtc.manifestToken = '';
      await mock.close();
    }
  });

  it('14-16. recibe GPS, transmite a SUTRAN, gestiona confirmaciones, rechazos y reintentos', async () => {
    const ingest = (over: any = {}) =>
      request(app)
        .post('/api/gps/ingest')
        .set('x-api-key', env.ingestApiKey)
        .send({ plate: 'ABC-123', deviceId: 'GPS-001', lat: -12.05, lng: -77.05, speedKmh: 55, direction: 120, event: 'ER', deviceTime: formatWall(new Date(peruNow().getTime() - 10000)), ...over });

    // Seguridad de la ingesta
    expect((await request(app).post('/api/gps/ingest').send({})).status).toBe(401);
    expect((await ingest({ plate: 'ZZZ-999' })).status).toBe(422);
    expect((await ingest({ deviceTime: formatWall(new Date(peruNow().getTime() + 3600_000)) })).status).toBe(422);
    expect((await ingest({ deviceId: 'OTRO-GPS' })).status).toBe(422);
    expect((await ingest({ lat: 200 })).status).toBe(400);

    const f1 = await ingest();
    expect(f1.status).toBe(201);
    expect(f1.body.status).toBe('PENDIENTE');
    const dup = await ingest();
    expect(dup.body.duplicate).toBe(true);
    expect(dup.body.id).toBe(f1.body.id);

    // Tramas: una normal y una de exceso de velocidad
    const f2 = await ingest({ lat: -12.1, lng: -77.1, speedKmh: 98, event: 'EX', deviceTime: formatWall(new Date(peruNow().getTime() - 8000)) });
    expect(f2.status).toBe(201);

    const mock = await startMockServer();
    try {
      // Sin configuracion: no se procesa nada y las tramas siguen pendientes
      const notConfigured = await processPendingFrames();
      expect(notConfigured.configured).toBe(false);
      expect(notConfigured.processed).toBe(0);

      env.sutran.apiUrl = mock.url;
      env.sutran.token = 'sutran-test-token';
      env.sutran.maxAttempts = 3;

      // Primer intento: el servicio responde 500 -> ERROR_ENVIO con reintento programado
      mock.respond(() => ({ status: 500, body: { mensaje: 'servicio caido' } }));
      const r1 = await processPendingFrames();
      expect(r1.processed).toBe(2);
      expect(r1.accepted).toBe(0);
      expect(r1.retryScheduled).toBe(2);

      let ctrl = await request(app).get('/api/sutran/control').set(auth(state.despacho));
      expect(ctrl.status).toBe(200);
      expect(ctrl.body.counts.accepted).toBe(0);
      expect(ctrl.body.counts.retrying).toBe(2);
      expect(ctrl.body.lastConfirmation).toBeNull();
      expect(ctrl.body.services.sutranGps.configured).toBe(true);
      // Inmediatamente despues no se reintenta (backoff)
      expect((await processPendingFrames()).processed).toBe(0);

      // Segundo intento (simulando paso del backoff): el servicio confirma con CRC
      mock.respond(() => ({ status: 200, body: [{ crc: 'CRC-0001' }, { crc: 'CRC-0002' }] }));
      const r2 = await processPendingFrames(new Date(Date.now() + 3600_000));
      expect(r2.accepted).toBe(2);
      const lastCall = mock.calls[mock.calls.length - 1];
      expect(lastCall.headers['access-token']).toBe('sutran-test-token');
      expect(Array.isArray(lastCall.body)).toBe(true);
      expect(lastCall.body[0]).toMatchObject({ plate: 'ABC-123', event: 'ER', speed: 55 });
      expect(lastCall.body[0].geo).toHaveLength(2);
      expect(lastCall.body[0].time_device).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);

      ctrl = await request(app).get('/api/sutran/control').set(auth(state.despacho));
      expect(ctrl.body.counts.accepted).toBe(2);
      expect(ctrl.body.counts.pending).toBe(0);
      expect(ctrl.body.lastConfirmation.plate).toBe('ABC-123');
      expect(ctrl.body.alerts.some((a: any) => a.event === 'EX')).toBe(true);
      expect(ctrl.body.vehicles.find((v: any) => v.plate === 'ABC-123').lastGpsAt).not.toBeNull();

      // Trama rechazada por el servicio (error por trama)
      const f3 = await ingest({ lat: -12.2, lng: -77.2, deviceTime: formatWall(new Date(peruNow().getTime() - 5000)) });
      mock.respond(() => ({ status: 200, body: [{ error: 'PLACA_NO_PADRON', mensaje: 'Placa no registrada en el padron' }] }));
      const r3 = await processPendingFrames();
      expect(r3.rejected).toBe(1);
      const frames = await request(app).get('/api/sutran/frames?status=RECHAZADA').set(auth(state.despacho));
      expect(frames.body).toHaveLength(1);
      expect(frames.body[0].id).toBe(f3.body.id);
      expect(frames.body[0].sutranCode).toBe('PLACA_NO_PADRON');
      expect(frames.body[0].sutranMessage).toContain('padron');

      // Reintento manual de la trama rechazada y aceptacion
      const retry = await request(app).post(`/api/sutran/frames/${f3.body.id}/retry`).set(auth(state.despacho));
      expect(retry.status).toBe(200);
      expect(retry.body.status).toBe('PENDIENTE');
      mock.respond(() => ({ status: 200, body: [{ crc: 'CRC-0003' }] }));
      expect((await processPendingFrames(new Date(Date.now() + 7200_000))).accepted).toBe(1);

      // Token rechazado (401): pasa a RECHAZADA sin agotar intentos
      const f4 = await ingest({ lat: -12.3, lng: -77.3, deviceTime: formatWall(new Date(peruNow().getTime() - 4000)) });
      mock.respond(() => ({ status: 401, body: { mensaje: 'token invalido' } }));
      const r4 = await processPendingFrames();
      expect(r4.rejected).toBe(1);
      const f4row = await request(app).get(`/api/sutran/frames?status=RECHAZADA`).set(auth(state.despacho));
      expect(f4row.body.some((f: any) => f.id === f4.body.id && f.sutranCode === 'HTTP_401')).toBe(true);

      // Historial de integracion con trazabilidad
      const logs = await request(app).get('/api/sutran/logs').set(auth(state.despacho));
      expect(logs.status).toBe(200);
      expect(logs.body.length).toBeGreaterThanOrEqual(4);
      expect(logs.body[0]).toHaveProperty('requestJson');
      expect(logs.body[0]).toHaveProperty('responseJson');
    } finally {
      env.sutran.apiUrl = '';
      env.sutran.token = '';
      await mock.close();
    }
  });

  it('17. cierra el viaje, audita operaciones y controla el modulo CARGO', async () => {
    const close = await request(app).post(`/api/trips/${state.trip.id}/close`).set(auth(state.despacho)).send({});
    expect(close.status).toBe(200);
    expect(close.body.trip.status).toBe('FINALIZADO');
    expect(close.body.summary.tickets).toBe(3);
    expect(close.body.summary.revenue).toBe(320);

    // No se vende mas en un viaje finalizado
    const stops = state.routeIda.stops;
    const afterClose = await request(app).post('/api/sales').set(auth(state.boleteria)).send({
      tripId: state.trip.id, items: [{ seatNumber: 30, originStopId: stops[0].id, destinationStopId: stops[1].id, passengerName: 'Tarde', passengerDoc: '31313131' }], payment: { method: 'EFECTIVO' },
    });
    expect(afterClose.status).toBe(409);

    // Auditoria
    const audit = await request(app).get('/api/audit?entity=Trip&limit=50').set(auth(state.gerencia));
    expect(audit.status).toBe(200);
    const actions = audit.body.map((a: any) => a.action);
    expect(actions).toContain('CREAR');
    expect(actions).toContain('CERRAR');
    expect(actions).toContain('ESTADO_ABORDANDO');
    const allAudit = await request(app).get('/api/audit?limit=500').set(auth(state.gerencia));
    expect(allAudit.body.some((a: any) => a.action === 'VENDER' && a.entity === 'Sale')).toBe(true);
    expect(allAudit.body.some((a: any) => a.action === 'ENVIAR' && a.entity === 'HreDocument')).toBe(true);
    expect((await request(app).get('/api/audit').set(auth(state.boleteria))).status).toBe(403);

    // CRUZ DE MAYO CARGO: registro, transito y entrega sobre el mismo viaje/vehiculo
    const shipment = await request(app).post('/api/shipments').set(auth(state.boleteria)).send({
      senderName: 'Maria Lopez', senderDoc: '45678912', receiverName: 'Jose Diaz', receiverDoc: '78945612',
      originDestinationId: state.dest.LIM.id, destinationDestinationId: state.dest.ICA.id, tripId: state.tripReg.id, vehicleId: state.vehicle2.id,
      description: 'Caja de repuestos', weightKg: 12.5, declaredValue: 500, freight: 35,
    });
    expect(shipment.status).toBe(201);
    expect(shipment.body.trackingCode).toMatch(/^CDM-/);
    expect(shipment.body.status).toBe('REGISTRADO');
    const transit = await request(app).patch(`/api/shipments/${shipment.body.id}`).set(auth(state.despacho)).send({ status: 'EN_TRANSITO' });
    expect(transit.status).toBe(200);
    const delivered = await request(app).patch(`/api/shipments/${shipment.body.id}`).set(auth(state.despacho)).send({ status: 'ENTREGADO' });
    expect(delivered.body.status).toBe('ENTREGADO');
    expect(delivered.body.deliveredAt).not.toBeNull();
    expect((await request(app).patch(`/api/shipments/${shipment.body.id}`).set(auth(state.despacho)).send({ status: 'EN_TRANSITO' })).status).toBe(409);

    // Panel general
    const dash = await request(app).get('/api/dashboard').set(auth(state.gerencia));
    expect(dash.status).toBe(200);
    expect(dash.body.destinations).toBe(5);
    expect(dash.body.routes).toBe(2);
    expect(dash.body.salesTodayTotal).toBe(320);
  });
});

describe('Autenticacion', () => {
  it('rechaza credenciales invalidas y tokens ausentes', async () => {
    expect((await request(app).post('/api/auth/login').send({ email: 'gerencia@test.pe', password: 'mala' })).status).toBe(401);
    expect((await request(app).get('/api/destinations')).status).toBe(401);
    expect((await request(app).get('/api/destinations').set('Authorization', 'Bearer token-falso')).status).toBe(401);
    const me = await request(app).get('/api/auth/me').set(auth(state.despacho));
    expect(me.body.user.role).toBe('DESPACHO_GPS');
  });
});
