import { createServer, type Server } from 'node:http';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/db.js';
import bcrypt from 'bcryptjs';

export const app = createApp();

export async function resetDb() {
  await prisma.complaint.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.tourInquiry.deleteMany();
  await prisma.setting.deleteMany();
  await prisma.integrationLog.deleteMany();
  await prisma.gpsFrame.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.ticket.deleteMany();
  await prisma.sale.deleteMany();
  await prisma.manifest.deleteMany();
  await prisma.hreDocument.deleteMany();
  await prisma.shipment.deleteMany();
  await prisma.trip.deleteMany();
  await prisma.routeStop.deleteMany();
  await prisma.route.deleteMany();
  await prisma.driver.deleteMany();
  await prisma.vehicle.deleteMany();
  await prisma.destination.deleteMany();
  await prisma.terminal.deleteMany();
  await prisma.user.deleteMany();
}

export async function seedUsers() {
  const users = [
    { email: 'gerencia@test.pe', name: 'Gerencia', role: 'GERENCIA', password: 'Gerencia123!' },
    { email: 'boleteria@test.pe', name: 'Boleteria', role: 'BOLETERIA', password: 'Boleteria123!' },
    { email: 'despacho@test.pe', name: 'Despacho', role: 'DESPACHO_GPS', password: 'Despacho123!' },
    { email: 'caja@test.pe', name: 'Caja', role: 'CAJA', password: 'Caja123!' },
  ];
  for (const u of users) {
    await prisma.user.create({ data: { email: u.email, name: u.name, role: u.role, branchId: (u as any).branchId ?? null, passwordHash: await bcrypt.hash(u.password, 10) } });
  }
}

export async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.token;
}

export interface MockCall {
  method: string;
  url: string;
  headers: Record<string, any>;
  body: any;
}

export interface MockServer {
  url: string;
  calls: MockCall[];
  respond: (handler: (call: MockCall, index: number) => { status: number; body: any }) => void;
  close: () => Promise<void>;
}

/** Local HTTP test double that stands in for an official service endpoint during automated tests. */
export async function startMockServer(): Promise<MockServer> {
  const calls: MockCall[] = [];
  let handler: (call: MockCall, index: number) => { status: number; body: any } = () => ({ status: 200, body: {} });
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body: any = raw;
      try {
        body = raw ? JSON.parse(raw) : null;
      } catch {
        /* keep raw */
      }
      const call: MockCall = { method: req.method ?? '', url: req.url ?? '', headers: req.headers as any, body };
      calls.push(call);
      const out = handler(call, calls.length - 1);
      res.writeHead(out.status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out.body));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as any;
  return {
    url: `http://127.0.0.1:${addr.port}/endpoint`,
    calls,
    respond: (h) => {
      handler = h;
    },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
