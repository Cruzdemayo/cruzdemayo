import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app, resetDb } from './helpers.js';
import { prisma } from '../src/db.js';

const ADMIN_USER = 'chipanalimanorte';
const ADMIN_PASS = 'chipana010203';
const ADMIN_EMAIL = 'chipanalimanorte@cruzademayo.pe';
const state: any = {};

beforeAll(async () => {
  await resetDb();
  await prisma.user.create({
    data: {
      email: ADMIN_EMAIL,
      username: ADMIN_USER,
      name: 'Administrador General',
      role: 'GERENCIA',
      passwordHash: await bcrypt.hash(ADMIN_PASS, 10),
    },
  });
});

describe('Administrador unico para todos los accesos', () => {
  it('inicia sesion con usuario, correo o campo login (sin distinguir mayusculas)', async () => {
    const byUser = await request(app).post('/api/auth/login').send({ login: ADMIN_USER, password: ADMIN_PASS });
    expect(byUser.status).toBe(200);
    expect(byUser.body.user.role).toBe('GERENCIA');
    expect(byUser.body.user.username).toBe(ADMIN_USER);
    state.token = byUser.body.token;

    const byEmail = await request(app).post('/api/auth/login').send({ email: ADMIN_EMAIL, password: ADMIN_PASS });
    expect(byEmail.status).toBe(200);
    expect(byEmail.body.user.username).toBe(ADMIN_USER);

    const byUsernameField = await request(app).post('/api/auth/login').send({ username: 'Chipanalimanorte', password: ADMIN_PASS });
    expect(byUsernameField.status).toBe(200);

    const badPass = await request(app).post('/api/auth/login').send({ login: ADMIN_USER, password: 'incorrecta' });
    expect(badPass.status).toBe(401);
    const unknown = await request(app).post('/api/auth/login').send({ login: 'otroadmin', password: ADMIN_PASS });
    expect(unknown.status).toBe(401);
    const empty = await request(app).post('/api/auth/login').send({ password: ADMIN_PASS });
    expect(empty.status).toBe(400);
  });

  it('el administrador gestiona todas las areas, la web y las integraciones', async () => {
    const token = state.token;
    const auth = { Authorization: `Bearer ${token}` };
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);

    const integrations = await request(app).get('/api/integrations/status');
    expect(integrations.status).toBe(200);
    expect(integrations.body).toHaveProperty('sutranGps.configured');
    expect(integrations.body).toHaveProperty('mtcHre.configured');
    expect(integrations.body).toHaveProperty('mtcManifest.configured');
    expect(integrations.body).toHaveProperty('gpsIngest.configured');

    const getPaths = [
      '/api/auth/me', '/api/users', '/api/audit', '/api/destinations', '/api/terminals', '/api/vehicles', '/api/drivers',
      '/api/routes', '/api/routes?all=1', '/api/trips', '/api/manifests', '/api/hre', '/api/sales', '/api/cash/summary',
      '/api/dashboard', '/api/shipments', '/api/settings', '/api/complaints', '/api/incidents', '/api/tour-inquiries',
      '/api/sutran/control', '/api/sutran/frames', '/api/sutran/logs',
    ];
    const failures: string[] = [];
    for (const path of getPaths) {
      const res = await request(app).get(path).set(auth);
      if (res.status !== 200) failures.push(`${path} -> ${res.status}`);
    }
    expect(failures).toEqual([]);

    // Service management: the administrator can pause and resume sales on the public website.
    const pause = await request(app).patch('/api/settings').set(auth).send({ salesOpen: false });
    expect(pause.status).toBe(200);
    expect(pause.body.salesOpen).toBe(false);
    const pubClosed = await request(app).get('/api/public/config');
    expect(pubClosed.body.salesOpen).toBe(false);
    const resume = await request(app).patch('/api/settings').set(auth).send({ salesOpen: true });
    expect(resume.status).toBe(200);
    expect(resume.body.salesOpen).toBe(true);
  });

  it('crea accesos por usuario desde el panel y valida duplicados', async () => {
    const auth = { Authorization: `Bearer ${state.token}` };
    const created = await request(app).post('/api/users').set(auth).send({
      email: 'boleteria@cruzademayo.pe', username: 'Boleteria', name: 'Boleteria', role: 'BOLETERIA', password: 'Clave12345',
    });
    expect(created.status).toBe(201);
    expect(created.body.username).toBe('boleteria');
    state.staffId = created.body.id;

    const dupUser = await request(app).post('/api/users').set(auth).send({
      email: 'otro@cruzademayo.pe', username: 'boleteria', name: 'Otro', role: 'CAJA', password: 'Clave12345',
    });
    expect(dupUser.status).toBe(409);

    const login = await request(app).post('/api/auth/login').send({ login: 'boleteria', password: 'Clave12345' });
    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe('BOLETERIA');

    const disabled = await request(app).patch(`/api/users/${state.staffId}`).set(auth).send({ active: false });
    expect(disabled.status).toBe(200);
    const blocked = await request(app).post('/api/auth/login').send({ login: 'boleteria', password: 'Clave12345' });
    expect(blocked.status).toBe(401);
    // A disabled account also loses its existing token immediately.
    const staleToken = await request(app).get('/api/auth/me').set({ Authorization: `Bearer ${login.body.token}` });
    expect(staleToken.status).toBe(401);
  });
});
