import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, login, resetDb, seedUsers } from './helpers.js';
import { parseLayout, checkLayout, layoutSeatTotal } from '../src/services/seats.js';
import { peruDateOf } from '../src/time.js';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const state: any = {};

const ECONO_DECKS = {
  decks: [
    { name: 'Piso 1', rows: 3, cols: 4, rear: 0 },
    { name: 'Piso 2', rows: 12, cols: 4, rear: 3 },
  ],
  disabled: [],
};
const VIP_DECKS = {
  decks: [
    { name: 'Piso 1', rows: 3, cols: 4, rear: 0 },
    { name: 'Piso 2', rows: 10, cols: 3, rear: 1 },
  ],
  disabled: [4],
};

beforeAll(async () => {
  await resetDb();
  await seedUsers();
  state.gerencia = await login('gerencia@test.pe', 'Gerencia123!');
  state.despacho = await login('despacho@test.pe', 'Despacho123!');
  const mkDest = async (code: string, city: string) => {
    const r = await request(app).post('/api/destinations').set(auth(state.gerencia)).send({ code, city, department: 'Lima', province: 'Lima', district: city, terminalAddress: 'Terminal ' + city });
    expect(r.status).toBe(201);
    return r.body;
  };
  state.dest = { LIM: await mkDest('LIM', 'Lima'), ICA: await mkDest('ICA', 'Ica') };
  const d = state.dest;
  const route = await request(app).post('/api/routes').set(auth(state.gerencia)).send({
    code: 'LIM-ICA', name: 'Lima → Ica', direction: 'IDA', originDestinationId: d.LIM.id,
    stops: [
      { destinationId: d.LIM.id, etaMinutes: 0, etdMinutes: 0, dwellMinutes: 0, allowsBoarding: true, allowsAlighting: false, fareFromOrigin: 0 },
      { destinationId: d.ICA.id, etaMinutes: 240, etdMinutes: 240, dwellMinutes: 0, allowsBoarding: true, allowsAlighting: true, fareFromOrigin: 70 },
    ],
  });
  expect(route.status).toBe(201);
  state.route = route.body.route;

  const driver = await request(app).post('/api/drivers').set(auth(state.despacho)).send({ dni: '44556677', name: 'Chofer Pisos' });
  state.driver = driver.body;

  const bus = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({
    plate: 'ECON63', capacity: 63, brand: 'Scania', model: 'DD2', type: 'INTERPROVINCIAL', gpsDeviceId: 'GPS-ECON', seatLayout: JSON.stringify(ECONO_DECKS),
  });
  expect(bus.status).toBe(201);
  state.econo = bus.body;

  const date = peruDateOf(new Date(Date.now() + 2 * 24 * 3600 * 1000));
  state.date = date;
  const sched = await request(app).post('/api/trips/schedule').set(auth(state.despacho)).send({
    routeId: state.route.id, departureTimes: ['09:30'], startDate: date, endDate: date, recurrence: 'DIARIO', vehicleId: state.econo.id, driverId: state.driver.id,
  });
  expect(sched.status).toBe(201);
  state.trip = sched.body.trips[0];

  const reg = await request(app).post('/api/public/auth/register').send({
    firstName: 'Luz', lastName: 'Pisos', username: 'luzpisos', documentNumber: '55667788', phone: '+51 988777666',
    email: 'luz@example.com', password: 'Clave1234', privacyConsent: true,
  });
  expect(reg.status).toBe(201);
  state.customerToken = reg.body.token;
});

describe('Programacion de asientos en dos pisos (bus 3D)', () => {
  it('valida la capacidad contra los asientos programados', async () => {
    const mismatch = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({
      plate: 'BADBUS', capacity: 50, seatLayout: JSON.stringify(ECONO_DECKS),
    });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error).toContain('no coincide con los asientos programados (63)');

    const badJson = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({ plate: 'BADJSON', capacity: 40, seatLayout: '{no-json' });
    expect(badJson.status).toBe(400);

    const badDeck = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({
      plate: 'BADREAR', capacity: 13, seatLayout: JSON.stringify({ decks: [{ rows: 3, cols: 4, rear: 5 }] }),
    });
    expect(badDeck.status).toBe(400);

    const badDisabled = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({
      plate: 'BADDIS', capacity: 12, seatLayout: JSON.stringify({ decks: [{ rows: 3, cols: 4 }], disabled: [13] }),
    });
    expect(badDisabled.status).toBe(400);
  });

  it('interpreta el bus economico (12 + 51) y el VIP (12 + 31) con numeracion correlativa', () => {
    expect(layoutSeatTotal(JSON.stringify(ECONO_DECKS))).toBe(63);
    expect(layoutSeatTotal(JSON.stringify(VIP_DECKS))).toBe(43);
    expect(checkLayout(JSON.stringify(VIP_DECKS), 43)).toBeNull();
    expect(checkLayout(JSON.stringify(VIP_DECKS), 42)).toContain('43');

    const econo = parseLayout(JSON.stringify(ECONO_DECKS), 63);
    expect(econo.decks).toHaveLength(2);
    expect(econo.decks[0]).toMatchObject({ name: 'Piso 1', rows: 3, cols: 4, aisleAfter: 2, rear: 0, startNumber: 1, seatCount: 12 });
    expect(econo.decks[1]).toMatchObject({ name: 'Piso 2', rows: 12, cols: 4, aisleAfter: 2, rear: 3, startNumber: 13, seatCount: 51 });

    const vip = parseLayout(JSON.stringify(VIP_DECKS), 43);
    expect(vip.decks[1]).toMatchObject({ cols: 3, aisleAfter: 1, rear: 1, startNumber: 13, seatCount: 31 });
    expect(vip.disabled).toEqual([4]);

    const legacy = parseLayout(JSON.stringify({ rows: 5, cols: 4, disabled: [20] }), 20);
    expect(legacy.decks).toHaveLength(1);
    expect(legacy.decks[0]).toMatchObject({ cols: 4, aisleAfter: 2, startNumber: 1, seatCount: 20 });
    expect(legacy.disabled).toEqual([20]);

    const fallback = parseLayout(JSON.stringify(ECONO_DECKS), 40);
    expect(fallback.decks).toHaveLength(1);
    expect(fallback.decks[0].seatCount).toBe(40);
  });

  it('reprograma un vehiculo existente y rechaza cambios inconsistentes', async () => {
    const created = await request(app).post('/api/vehicles').set(auth(state.despacho)).send({ plate: 'REPROG1', capacity: 20 });
    expect(created.status).toBe(201);
    const bad = await request(app).patch(`/api/vehicles/${created.body.id}`).set(auth(state.despacho)).send({ capacity: 43, seatLayout: JSON.stringify(ECONO_DECKS) });
    expect(bad.status).toBe(400);
    const ok = await request(app).patch(`/api/vehicles/${created.body.id}`).set(auth(state.despacho)).send({ capacity: 43, seatLayout: JSON.stringify(VIP_DECKS) });
    expect(ok.status).toBe(200);
    expect(layoutSeatTotal(ok.body.seatLayout)).toBe(43);
    const list = await request(app).get('/api/vehicles').set(auth(state.despacho));
    expect(list.body.find((v: any) => v.plate === 'REPROG1').capacity).toBe(43);
  });

  it('entrega el mapa por pisos en la API publica y en la del ERP', async () => {
    const trip = await request(app).get(`/api/trips/${state.trip.id}`).set(auth(state.despacho));
    expect(trip.status).toBe(200);
    const stops = trip.body.route.stops;
    const from = stops[0].id;
    const to = stops[stops.length - 1].id;

    const seats = await request(app).get(`/api/public/trips/${state.trip.id}/seats?originStopId=${from}&destinationStopId=${to}`);
    expect(seats.status).toBe(200);
    expect(seats.body.capacity).toBe(63);
    expect(seats.body.plate).toBe('ECON63');
    expect(seats.body.type).toBe('INTERPROVINCIAL');
    expect(seats.body.layout.decks).toHaveLength(2);
    expect(seats.body.layout.decks[1]).toMatchObject({ startNumber: 13, seatCount: 51, rear: 3 });
    expect(seats.body.fare).toBe(70);

    const erp = await request(app).get(`/api/trips/${state.trip.id}/seats?originStopId=${from}&destinationStopId=${to}`).set(auth(state.despacho));
    expect(erp.status).toBe(200);
    expect(erp.body.layout.decks).toHaveLength(2);
    expect(erp.body.occupied).toEqual([]);
  });

  it('reserva asientos del piso superior (13 y 63) y los refleja ocupados en tiempo real', async () => {
    const trip = await request(app).get(`/api/trips/${state.trip.id}`).set(auth(state.despacho));
    const stops = trip.body.route.stops;
    const from = stops[0].id;
    const to = stops[stops.length - 1].id;
    const reserve = async (seatNumber: number) =>
      request(app).post('/api/public/reservations').set(auth(state.customerToken)).send({
        tripId: state.trip.id, originStopId: from, destinationStopId: to, phone: '+51 988777666', agency: 'Gran Terminal Terrestre Plaza Norte',
        items: [{ seatNumber, passengerName: 'Luz Pisos', passengerDoc: '55667788' }],
      });

    const r13 = await reserve(13);
    expect(r13.status).toBe(201);
    expect(r13.body.tickets[0].seatNumber).toBe(13);
    const r63 = await reserve(63);
    expect(r63.status).toBe(201);
    const again = await reserve(63);
    expect(again.status).toBe(409);
    const outOfRange = await reserve(64);
    expect(outOfRange.status).toBe(400);

    const seats = await request(app).get(`/api/public/trips/${state.trip.id}/seats?originStopId=${from}&destinationStopId=${to}`);
    expect(seats.body.occupied).toEqual([13, 63]);
    expect(seats.body.capacity - seats.body.occupied.length).toBe(61);

    const live = await request(app).get(`/api/public/live?date=${state.date}`);
    expect(live.status).toBe(200);
    const row = live.body.departures.find((d: any) => d.id === state.trip.id);
    expect(row.reserved).toBe(2);
    expect(row.seatsAvailable).toBe(61);
  });
});
