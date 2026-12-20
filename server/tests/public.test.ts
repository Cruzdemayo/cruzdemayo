import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, login, resetDb, seedUsers } from './helpers.js';
import { peruDateOf } from '../src/time.js';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const state: any = {};

function nextDate(days = 1) {
  return peruDateOf(new Date(Date.now() + days * 24 * 3600 * 1000));
}

beforeAll(async () => {
  await resetDb();
  await seedUsers();
  state.gerencia = await login('gerencia@test.pe', 'Gerencia123!');
  state.boleteria = await login('boleteria@test.pe', 'Boleteria123!');
  state.despacho = await login('despacho@test.pe', 'Despacho123!');
  state.caja = await login('caja@test.pe', 'Caja123!');

  const mkDest = async (code: string, city: string, dep: string) => {
    const r = await request(app).post('/api/destinations').set(auth(state.gerencia)).send({ code, city, department: dep, province: dep, district: city, terminalAddress: `Terminal ${city}` });
    expect(r.status).toBe(201);
    return r.body;
  };
  state.dest = {
    LIM: await mkDest('LIM', 'Lima', 'Lima'),
    PIS: await mkDest('PIS', 'Pisco', 'Ica'),
    ICA: await mkDest('ICA', 'Ica', 'Ica'),
  };
  const d = state.dest;
  const route = await request(app).post('/api/routes').set(auth(state.gerencia)).send({
    code: 'LIM-ICA', name: 'Lima → Ica', direction: 'IDA', originDestinationId: d.LIM.id,
    stops: [
      { destinationId: d.LIM.id, etaMinutes: 0, etdMinutes: 0, dwellMinutes: 0, allowsBoarding: true, allowsAlighting: false, fareFromOrigin: 0 },
      { destinationId: d.PIS.id, etaMinutes: 120, etdMinutes: 130, dwellMinutes: 10, allowsBoarding: true, allowsAlighting: true, fareFromOrigin: 45 },
      { destinationId: d.ICA.id, etaMinutes: 240, etdMinutes: 240, dwellMinutes: 0, allowsBoarding: false, allowsAlighting: true, fareFromOrigin: 70 },
    ],
    createReturn: true, returnCode: 'ICA-LIM', returnName: 'Ica → Lima',
  });
  expect(route.status).toBe(201);
  state.routeIda = route.body.route;
  state.routeReg = route.body.returnRoute;

  const vehicle = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({ plate: 'WEB-101', capacity: 20, gpsDeviceId: 'GPS-WEB', seatLayout: JSON.stringify({ rows: 5, cols: 4, disabled: [20] }) });
  expect(vehicle.status).toBe(201);
  state.vehicle = vehicle.body;
  const vehicle2 = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({ plate: 'WEB-102', capacity: 20 });
  state.vehicle2 = vehicle2.body;
  const driver = await request(app).post('/api/drivers').set(auth(state.despacho)).send({ dni: '41234567', name: 'Luis Chofer', licenseNumber: 'L-1' });
  state.driver = driver.body;

  state.tomorrow = nextDate(1);
  const sched = await request(app).post('/api/trips/schedule').set(auth(state.despacho)).send({
    routeId: state.routeIda.id, departureTimes: ['08:00'], startDate: state.tomorrow, endDate: state.tomorrow, recurrence: 'DIARIO',
    vehicleId: state.vehicle.id, driverId: state.driver.id,
  });
  expect(sched.status).toBe(201);
  state.trip = sched.body.trips[0];
  const schedReg = await request(app).post('/api/trips/schedule').set(auth(state.despacho)).send({
    routeId: state.routeReg.id, departureTimes: ['10:00'], startDate: state.tomorrow, endDate: state.tomorrow, recurrence: 'DIARIO',
    vehicleId: state.vehicle2.id, driverId: state.driver.id,
  });
  expect(schedReg.status).toBe(201);
  state.tripReg = schedReg.body.trips[0];
});

describe('Web publica + ERP bajo /interprogrest', () => {
  it('sirve la web principal, la API y redirige la raiz', async () => {
    const root = await request(app).get('/');
    expect(root.status).toBe(302);
    expect(root.headers.location).toBe('/interprogrest/');

    const site = await request(app).get('/interprogrest/');
    expect(site.status).toBe(200);
    expect(site.text).toContain('Cruz de Mayo');
    expect(site.text).toContain('Tablero en vivo');
    expect(site.text).toContain('salidas-vivo');

    const css = await request(app).get('/interprogrest/styles.css');
    expect(css.status).toBe(200);
    expect(css.text).toContain('live-board');

    const js = await request(app).get('/interprogrest/app.js');
    expect(js.status).toBe(200);
    expect(js.text).toContain('api/public');

    expect((await request(app).get('/api/health')).status).toBe(200);
    const prefixed = await request(app).get('/interprogrest/api/health');
    expect(prefixed.status).toBe(200);
    expect(prefixed.body.ok).toBe(true);
  });

  it('entrega configuracion y catalogo de rutas/destinos desde la base de datos', async () => {
    const cfg = await request(app).get('/api/public/config');
    expect(cfg.status).toBe(200);
    expect(cfg.body.salesOpen).toBe(true);
    expect(cfg.body.company.ruc).toBe('20516884577');

    const routes = await request(app).get('/api/public/routes');
    expect(routes.status).toBe(200);
    expect(routes.body.routes).toHaveLength(2);
    expect(routes.body.routes.find((r: any) => r.code === 'LIM-ICA').totalFare).toBe(70);
    const cities = routes.body.destinations.map((d: any) => d.city);
    expect(cities).toEqual(expect.arrayContaining(['Lima', 'Pisco', 'Ica']));
  });

  it('registra e inicia sesion cuentas de pasajero con token propio', async () => {
    const reg = await request(app).post('/api/public/auth/register').send({
      firstName: 'Ana', lastName: 'Perez', username: 'anap', documentNumber: '12345678', phone: '+51 999888777',
      email: 'ana@example.com', password: 'Clave1234', privacyConsent: true,
    });
    expect(reg.status).toBe(201);
    expect(reg.body.user.role).toBe('PASAJERO');
    expect(reg.body.user.username).toBe('anap');
    state.customer = reg.body.user;
    state.customerToken = reg.body.token;

    const dup = await request(app).post('/api/public/auth/register').send({
      firstName: 'Ana', lastName: 'Perez', username: 'otra', documentNumber: '87654321', phone: '+51 999888777',
      email: 'ana@example.com', password: 'Clave1234', privacyConsent: true,
    });
    expect(dup.status).toBe(409);

    const byUser = await request(app).post('/api/public/auth/login').send({ login: 'anap', password: 'Clave1234' });
    expect(byUser.status).toBe(200);
    expect(byUser.body.token).toBeTruthy();
    const byEmail = await request(app).post('/api/public/auth/login').send({ login: 'ana@example.com', password: 'Clave1234' });
    expect(byEmail.status).toBe(200);
    expect((await request(app).post('/api/public/auth/login').send({ login: 'anap', password: 'mala' })).status).toBe(401);
    expect((await request(app).post('/api/public/auth/login').send({ login: 'gerencia@test.pe', password: 'Gerencia123!' })).status).toBe(401);

    const me = await request(app).get('/api/public/me').set(auth(state.customerToken));
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Ana Perez');
    // Una cuenta de personal no entra al area de pasajeros.
    expect((await request(app).get('/api/public/me').set(auth(state.gerencia))).status).toBe(403);
    expect((await request(app).get('/api/public/me')).status).toBe(401);
  });

  it('busca salidas por tramo/fecha y muestra el mapa de asientos real', async () => {
    const dep = await request(app).get(`/api/public/departures?date=${state.tomorrow}&originId=${state.dest.LIM.id}&destinationId=${state.dest.ICA.id}`);
    expect(dep.status).toBe(200);
    expect(dep.body.departures).toHaveLength(1);
    const t = dep.body.departures[0];
    expect(t.id).toBe(state.trip.id);
    expect(t.fare).toBe(70);
    expect(t.departureTime).toBe('08:00');
    expect(t.arrivalTime).toBe('12:00');
    expect(t.seatsAvailable).toBe(19);
    expect(t.vehicle.plate).toBe('WEB-101');
    expect(t.boardingState).toBe('PROGRAMADO');

    const reg = await request(app).get(`/api/public/departures?date=${state.tomorrow}&originId=${state.dest.ICA.id}&destinationId=${state.dest.LIM.id}`);
    expect(reg.status).toBe(200);
    expect(reg.body.departures).toHaveLength(1);
    expect(reg.body.departures[0].id).toBe(state.tripReg.id);
    expect(reg.body.departures[0].fare).toBe(70);

    const seats = await request(app).get(`/api/public/trips/${state.trip.id}/seats?originStopId=${state.routeIda.stops[0].id}&destinationStopId=${state.routeIda.stops[2].id}`);
    expect(seats.status).toBe(200);
    expect(seats.body.fare).toBe(70);
    expect(seats.body.capacity).toBe(20);
    expect(seats.body.occupied).toEqual([]);
    expect(seats.body.layout.disabled).toEqual([20]);
  });

  it('crea reserva web, bloquea asientos superpuestos y aparece en la cuenta', async () => {
    const stops = state.routeIda.stops;
    const payload = {
      tripId: state.trip.id, originStopId: stops[0].id, destinationStopId: stops[2].id, phone: '+51 999888777', agency: 'Gran Terminal Terrestre Plaza Norte',
      items: [
        { seatNumber: 3, passengerName: 'Ana Perez', passengerDoc: '12345678' },
        { seatNumber: 4, passengerName: 'Luis Torres', passengerDoc: '44556677' },
      ],
    };
    const res = await request(app).post('/api/public/reservations').set(auth(state.customerToken)).send(payload);
    expect(res.status).toBe(201);
    expect(res.body.status).toBe('RESERVADO');
    expect(res.body.channel).toBe('WEB');
    expect(res.body.total).toBe(140);
    expect(res.body.tickets.every((t: any) => t.status === 'RESERVADO')).toBe(true);
    state.reservation = res.body;
    state.ticket3 = res.body.tickets.find((t: any) => t.seatNumber === 3);
    state.ticket4 = res.body.tickets.find((t: any) => t.seatNumber === 4);

    // Mismo asiento en tramo superpuesto: rechazado.
    const clash = await request(app).post('/api/public/reservations').set(auth(state.customerToken)).send({
      ...payload, items: [{ seatNumber: 3, passengerName: 'Otro', passengerDoc: '11111111' }],
    });
    expect(clash.status).toBe(409);
    const clashSeg = await request(app).post('/api/public/reservations').set(auth(state.customerToken)).send({
      tripId: state.trip.id, originStopId: stops[1].id, destinationStopId: stops[2].id,
      items: [{ seatNumber: 3, passengerName: 'Otro', passengerDoc: '11111111' }],
    });
    expect(clashSeg.status).toBe(409);

    // El asiento queda bloqueado en el mapa publico.
    const seats = await request(app).get(`/api/public/trips/${state.trip.id}/seats?originStopId=${stops[0].id}&destinationStopId=${stops[2].id}`);
    expect(seats.body.occupied).toEqual([3, 4]);
    const dep = await request(app).get(`/api/public/departures?date=${state.tomorrow}&originId=${state.dest.LIM.id}&destinationId=${state.dest.ICA.id}`);
    expect(dep.body.departures[0].seatsAvailable).toBe(17);
    expect(dep.body.departures[0].reserved).toBe(2);

    // Cuenta del pasajero
    const acc = await request(app).get('/api/public/account').set(auth(state.customerToken));
    expect(acc.status).toBe(200);
    expect(acc.body.reservations).toHaveLength(1);
    expect(acc.body.reservations[0].number).toBe(res.body.number);
    expect(acc.body.reservations[0].tickets[0].statusLabel).toContain('Reserva provisional');

    // Consulta y constancia imprimible (sin token, por codigo)
    const pub = await request(app).get(`/api/public/tickets/${state.ticket3.code}`);
    expect(pub.status).toBe(200);
    expect(pub.body.paid).toBe(false);
    expect(pub.body.status).toBe('RESERVADO');
    const imp = await request(app).get(`/api/public/tickets/${state.ticket3.code}/print`);
    expect(imp.status).toBe(200);
    expect(imp.headers['content-type']).toContain('text/html');
    expect(imp.text).toContain('RESERVA - PENDIENTE DE PAGO');
    expect(imp.text).toContain('window.print()');
    expect(imp.text).toContain(state.ticket3.code);
    expect(imp.text).toContain('Ana Perez');
    expect(imp.text).toContain('20516884577');

    // Pausar ventas impide nuevas reservas; el personal puede consultar el estado.
    const pause = await request(app).patch('/api/settings').set(auth(state.gerencia)).send({ salesOpen: false });
    expect(pause.status).toBe(200);
    expect(pause.body.salesOpen).toBe(false);
    const blocked = await request(app).post('/api/public/reservations').set(auth(state.customerToken)).send({
      ...payload, items: [{ seatNumber: 8, passengerName: 'Pausa', passengerDoc: '22222222' }],
    });
    expect(blocked.status).toBe(423);
    expect((await request(app).patch('/api/settings').set(auth(state.boleteria)).send({ salesOpen: true })).status).toBe(403);
    expect((await request(app).patch('/api/settings').set(auth(state.gerencia)).send({ salesOpen: true })).body.salesOpen).toBe(true);
  });

  it('confirma pago, imprime boleto valido, registra embarques en tiempo real y cancela reservas', async () => {
    const rid = state.reservation.id;
    const confirm = await request(app).post(`/api/sales/${rid}/confirm`).set(auth(state.boleteria)).send({ method: 'EFECTIVO' });
    expect(confirm.status).toBe(200);
    expect(confirm.body.status).toBe('PAGADO');
    expect(confirm.body.tickets.every((t: any) => t.status === 'CONFIRMADO')).toBe(true);
    expect(confirm.body.payments).toHaveLength(1);
    expect(confirm.body.payments[0].amount).toBe(140);

    const pub = await request(app).get(`/api/public/tickets/${state.ticket3.code}`);
    expect(pub.body.paid).toBe(true);
    const imp = await request(app).get(`/api/public/tickets/${state.ticket3.code}/print`);
    expect(imp.text).toContain('BOLETO DE VIAJE - VALIDO');
    expect(imp.text).toContain('PENDIENTE DE ABORDAR');
    expect(imp.text).toContain('PASE DE EMBARQUE');

    // Embarque: el despacho registra el abordaje y el viaje pasa a ABORDANDO.
    const board = await request(app).post(`/api/tickets/${state.ticket3.code}/board`).set(auth(state.despacho)).send({});
    expect(board.status).toBe(200);
    expect(board.body.boardedAt).toBeTruthy();
    expect((await request(app).post(`/api/tickets/${state.ticket3.code}/board`).set(auth(state.despacho)).send({})).status).toBe(409);
    // Boleteria tambien puede abordar; caja no.
    expect((await request(app).post(`/api/tickets/${state.ticket4.code}/board`).set(auth(state.caja)).send({})).status).toBe(403);
    expect((await request(app).post(`/api/tickets/${state.ticket4.code}/board`).set(auth(state.boleteria)).send({})).status).toBe(200);

    const tripAfter = await request(app).get(`/api/trips/${state.trip.id}`).set(auth(state.despacho));
    expect(tripAfter.body.status).toBe('ABORDANDO');

    const boarding = await request(app).get(`/api/trips/${state.trip.id}/boarding`).set(auth(state.boleteria));
    expect(boarding.status).toBe(200);
    expect(boarding.body.summary.sold).toBe(2);
    expect(boarding.body.summary.boarded).toBe(2);
    expect(boarding.body.summary.pendingBoarding).toBe(0);
    expect(boarding.body.tickets.find((t: any) => t.code === state.ticket3.code).boardedAt).toBeTruthy();

    // Tablero publico en vivo refleja los datos reales.
    const live = await request(app).get('/api/public/live');
    expect(live.status).toBe(200);
    const row = live.body.departures.find((d: any) => d.id === state.trip.id);
    if (row) {
      expect(row.sold).toBe(2);
      expect(row.boarded).toBe(2);
      expect(['PROGRAMADO', 'EMBARQUE_ABIERTO', 'ABORDANDO', 'EN_RUTA', 'RETRASADO']).toContain(row.boardingState);
    }
    // El viaje es de manana: el tablero de manana debe incluirlo con 2 abordados.
    const liveTomorrow = await request(app).get(`/api/public/live?date=${state.tomorrow}`);
    expect(liveTomorrow.status).toBe(200);
    const rowT = liveTomorrow.body.departures.find((d: any) => d.id === state.trip.id);
    expect(rowT.sold).toBe(2);
    expect(rowT.reserved).toBe(0);
    expect(rowT.boarded).toBe(2);
    expect(liveTomorrow.body.summary.boarded).toBeGreaterThanOrEqual(2);

    const impBoard = await request(app).get(`/api/public/tickets/${state.ticket3.code}/print`);
    expect(impBoard.text).toContain('BOLETO DE VIAJE - ABORDADO');

    // Deshacer embarque
    const un = await request(app).post(`/api/tickets/${state.ticket4.code}/unboard`).set(auth(state.despacho)).send({});
    expect(un.status).toBe(200);
    expect(un.body.boardedAt).toBeNull();
    const boarding2 = await request(app).get(`/api/trips/${state.trip.id}/boarding`).set(auth(state.boleteria));
    expect(boarding2.body.summary.boarded).toBe(1);
    await request(app).post(`/api/tickets/${state.ticket4.code}/board`).set(auth(state.despacho)).send({});

    // Reserva adicional: no se puede abordar sin pagar; al cancelar libera el asiento.
    const stops = state.routeIda.stops;
    const res2 = await request(app).post('/api/public/reservations').set(auth(state.customerToken)).send({
      tripId: state.trip.id, originStopId: stops[0].id, destinationStopId: stops[2].id,
      items: [{ seatNumber: 6, passengerName: 'Sin Pago', passengerDoc: '66666666' }],
    });
    expect(res2.status).toBe(201);
    const unpaidTicket = res2.body.tickets[0];
    expect((await request(app).post(`/api/tickets/${unpaidTicket.code}/board`).set(auth(state.despacho)).send({})).status).toBe(409);
    const cancel = await request(app).post(`/api/sales/${res2.body.id}/cancel`).set(auth(state.boleteria)).send({});
    expect(cancel.status).toBe(200);
    expect(cancel.body.status).toBe('ANULADO');
    expect(cancel.body.tickets[0].status).toBe('ANULADO');
    const seats = await request(app).get(`/api/public/trips/${state.trip.id}/seats?originStopId=${stops[0].id}&destinationStopId=${stops[2].id}`);
    expect(seats.body.occupied).toEqual([3, 4]);

    // Auditoria de las operaciones web y de embarque
    const audit = await request(app).get('/api/audit?limit=500').set(auth(state.gerencia));
    const actions = audit.body.map((a: any) => a.action);
    expect(actions).toEqual(expect.arrayContaining(['RESERVAR_WEB', 'CONFIRMAR_PAGO', 'ABORDAR', 'DESABORDAR', 'CANCELAR_RESERVA']));
  });

  it('asistente hibrido responde con reglas + datos en vivo del sistema', async () => {
    const routes = await request(app).post('/api/public/assistant').send({ message: '¿Qué rutas tienen?' });
    expect(routes.status).toBe(200);
    expect(routes.body.intent).toBe('routes');
    expect(routes.body.reasoning.mode).toBe('HIBRIDO');
    expect(routes.body.answer).toContain('Lima');
    expect(routes.body.answer).toContain('Ica');
    expect(routes.body.sources.some((s: any) => s.type === 'Route')).toBe(true);

    const ticket = await request(app).post('/api/public/assistant').send({ message: `¿Cuál es el estado de mi boleto ${state.ticket3.code}?` });
    expect(ticket.body.intent).toBe('ticket_status');
    expect(ticket.body.answer).toContain('ABORDADO');

    const schedules = await request(app).post('/api/public/assistant').send({ message: '¿Cuándo sale el próximo viaje a Ica?' });
    expect(schedules.body.intent).toBe('schedules');
    expect(schedules.body.reasoning.liveData.length).toBeGreaterThan(0);

    const boarding = await request(app).post('/api/public/assistant').send({ message: '¿Cómo van los embarques de hoy?' });
    expect(boarding.body.intent).toBe('boarding');

    const fallback = await request(app).post('/api/public/assistant').send({ message: 'xyz consulta rara sin sentido' });
    expect(fallback.body.intent).toBe('fallback');
    expect(fallback.body.answer).toContain('950 838 517');
  });

  it('registra Libro de Reclamaciones, incidentes y consultas de tours y el personal les da seguimiento', async () => {
    const claim = (consumerName: string) => ({
      type: 'reclamo', date: '2026-12-20', consumerName, documentNumber: '12345678', phone: '999888777', email: 'cons@example.com',
      address: 'Av. Lima 123', serviceDescription: 'Viaje Lima-Ica', amount: 70, detail: 'El bus salio tarde', request: 'Devolucion parcial', privacyConsent: true,
    });
    const c1 = await request(app).post('/api/public/complaints').set(auth(state.customerToken)).send(claim('Consumidor Uno'));
    expect(c1.status).toBe(201);
    expect(c1.body.complaint.code).toMatch(/^LR-/);
    expect(c1.body.complaint.correlative).toBe(1);
    const c2 = await request(app).post('/api/public/complaints').send(claim('Consumidor Dos'));
    expect(c2.status).toBe(201);
    expect(c2.body.complaint.correlative).toBe(2);
    expect((await request(app).post('/api/public/complaints').send({ ...claim('X'), privacyConsent: false })).status).toBe(400);

    const incident = await request(app).post('/api/public/incidents').set(auth(state.customerToken)).send({
      name: 'Ana Perez', phone: '999888777', email: 'ana@example.com', type: 'Equipaje', route: 'Lima → Ica', travelDate: state.tomorrow, reservationCode: state.reservation.number,
      detail: 'Maleta no encontrada', privacyConsent: true,
    });
    expect(incident.status).toBe(201);
    expect(incident.body.incident.code).toMatch(/^IN-/);

    const tour = await request(app).post('/api/public/tour-inquiries').set(auth(state.customerToken)).send({
      region: 'europa', country: 'España', origin: 'Madrid · MAD', arrival: state.tomorrow, travellers: '2', package: 'cusco-machu-picchu',
    });
    expect(tour.status).toBe(201);
    expect(tour.body.inquiry.code).toMatch(/^TR-/);
    expect((await request(app).post('/api/public/tour-inquiries').send({ region: 'europa', country: 'España', origin: 'Madrid', arrival: state.tomorrow, travellers: '2', package: 'cusco-machu-picchu' })).status).toBe(401);

    // Seguimiento por el personal
    const listClaim = await request(app).get('/api/complaints').set(auth(state.boleteria));
    expect(listClaim.status).toBe(200);
    expect(listClaim.body).toHaveLength(2);
    const updClaim = await request(app).patch(`/api/complaints/${c1.body.complaint.id}`).set(auth(state.boleteria)).send({ status: 'RESPONDIDO', response: 'Estimado cliente, atenderemos su pedido.' });
    expect(updClaim.status).toBe(200);
    expect(updClaim.body.status).toBe('RESPONDIDO');
    expect(updClaim.body.respondedAt).toBeTruthy();

    const listInc = await request(app).get('/api/incidents').set(auth(state.boleteria));
    expect(listInc.body).toHaveLength(1);
    const updInc = await request(app).patch(`/api/incidents/${incident.body.incident.id}`).set(auth(state.boleteria)).send({ status: 'CERRADO', notes: 'Resuelto en terminal' });
    expect(updInc.body.status).toBe('CERRADO');
    expect(updInc.body.adminNotes).toContain('Resuelto');

    const listTours = await request(app).get('/api/tour-inquiries').set(auth(state.boleteria));
    expect(listTours.body).toHaveLength(1);
    const updTour = await request(app).patch(`/api/tour-inquiries/${tour.body.inquiry.id}`).set(auth(state.boleteria)).send({ status: 'CONTACTADO' });
    expect(updTour.body.status).toBe('CONTACTADO');

    expect((await request(app).get('/api/complaints').set(auth(state.despacho))).status).toBe(403);
    expect((await request(app).get('/api/complaints')).status).toBe(401);

    // La cuenta del pasajero muestra sus gestiones
    const acc = await request(app).get('/api/public/account').set(auth(state.customerToken));
    expect(acc.body.complaints).toHaveLength(1);
    expect(acc.body.incidents).toHaveLength(1);
    expect(acc.body.tourInquiries).toHaveLength(1);
  });
});
