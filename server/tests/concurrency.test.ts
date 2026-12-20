import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, login, resetDb, seedUsers } from './helpers.js';

const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

let token = '';
let tripId = 0;
let originStopId = 0;
let destStopId = 0;

beforeAll(async () => {
  await resetDb();
  await seedUsers();
  token = await login('gerencia@test.pe', 'Gerencia123!');
  const a = await request(app).post('/api/destinations').set(auth(token)).send({ code: 'LIM', city: 'Lima', department: 'Lima', province: 'Lima', district: 'Lima' });
  const b = await request(app).post('/api/destinations').set(auth(token)).send({ code: 'ICA', city: 'Ica', department: 'Ica', province: 'Ica', district: 'Ica' });
  const route = await request(app).post('/api/routes').set(auth(token)).send({
    code: 'LIM-ICA', name: 'Lima → Ica', direction: 'IDA', originDestinationId: a.body.id,
    stops: [
      { destinationId: a.body.id, etaMinutes: 0, etdMinutes: 0, dwellMinutes: 0, allowsBoarding: true, allowsAlighting: false, fareFromOrigin: 0 },
      { destinationId: b.body.id, etaMinutes: 240, etdMinutes: 240, dwellMinutes: 0, allowsBoarding: false, allowsAlighting: true, fareFromOrigin: 65 },
    ],
  });
  const vehicle = await request(app).post('/api/vehicles').set(auth(token)).send({ plate: 'CON-001', capacity: 40 });
  const tomorrow = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  const trip = await request(app).post('/api/trips').set(auth(token)).send({ routeId: route.body.route.id, departureAt: tomorrow, vehicleId: vehicle.body.id });
  tripId = trip.body.id;
  originStopId = trip.body.route.stops[0].id;
  destStopId = trip.body.route.stops[1].id;
});

describe('Concurrencia de venta de asientos', () => {
  it('ante 6 ventas simultaneas del mismo asiento solo una se confirma', async () => {
    const attempts = Array.from({ length: 6 }, (_, i) =>
      request(app)
        .post('/api/sales')
        .set(auth(token))
        .send({
          tripId,
          items: [{ seatNumber: 9, originStopId, destinationStopId: destStopId, passengerName: `Pasajero ${i}`, passengerDoc: `1000000${i}` }],
          payment: { method: 'EFECTIVO' },
        }),
    );
    const results = await Promise.all(attempts);
    const codes = results.map((r) => r.status);
    expect(codes.filter((c) => c === 201)).toHaveLength(1);
    expect(codes.filter((c) => c === 409)).toHaveLength(5);

    const trip = await request(app).get(`/api/trips/${tripId}`).set(auth(token));
    const confirmed = trip.body.tickets.filter((t: any) => t.seatNumber === 9 && t.status === 'CONFIRMADO');
    expect(confirmed).toHaveLength(1);
  });

  it('ventas simultaneas de asientos distintos se confirman todas', async () => {
    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        request(app)
          .post('/api/sales')
          .set(auth(token))
          .send({
            tripId,
            items: [{ seatNumber: n, originStopId, destinationStopId: destStopId, passengerName: `Pasajero ${n}`, passengerDoc: `2000000${n}` }],
            payment: { method: 'EFECTIVO' },
          }),
      ),
    );
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201, 201]);
  });
});
