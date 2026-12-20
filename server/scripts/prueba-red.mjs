// Prueba de red de extremo a extremo contra el servidor de produccion local.
// Uso: cd server && node scripts/prueba-red.mjs
// Requiere el frontend compilado (cd web && npm run build). Usa una base temporal
// prisma/prueba-red.db que se elimina al terminar; nunca toca dev.db.
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const serverDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const webDir = resolve(serverDir, '../web');
const PORT = Number(process.env.SMOKE_PORT || 4199);
const BASE = `http://127.0.0.1:${PORT}`;
const DB_FILE = resolve(serverDir, 'prisma', 'prueba-red.db');
const env = {
  ...process.env,
  PORT: String(PORT),
  DATABASE_URL: 'file:./prueba-red.db',
  DB_PROVIDER: 'sqlite',
  JWT_SECRET: 'prueba-red-secret',
  INGEST_API_KEY: 'prueba-red-ingest',
  CORS_ORIGIN: '*',
  SUTRAN_GPS_API_URL: '',
  SUTRAN_GPS_TOKEN: '',
  MTC_HRE_API_URL: '',
  MTC_HRE_TOKEN: '',
  MTC_MANIFEST_API_URL: '',
  MTC_MANIFEST_TOKEN: '',
};

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}

function cleanupDb() {
  for (const f of [DB_FILE, `${DB_FILE}-journal`]) {
    try { if (existsSync(f)) rmSync(f); } catch { /* ignore */ }
  }
}

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: serverDir, env, stdio: 'pipe', shell: process.platform === 'win32', ...opts });
}

async function waitForServer(timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${BASE}/api/health`);
      if (r.ok) return true;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

async function http(path, { method = 'GET', token, body, headers = {}, redirect = 'follow' } = {}) {
  const h = { ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (token) h.authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: res.status, headers: res.headers, text, data };
}

function peruDateOf(date) {
  return new Date(date.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

let serverProc = null;
try {
  console.log('== Preparando base temporal y compilacion ==');
  if (!existsSync(resolve(webDir, 'dist', 'index.html'))) {
    console.log('AVISO: web/dist no existe; ejecute primero "cd web && npm run build".');
  }
  cleanupDb();
  run('npx', ['prisma', 'db', 'push', '--skip-generate', '--force-reset']);
  run('npx', ['tsx', 'prisma/seed.ts']);

  console.log(`== Iniciando servidor de produccion en ${BASE} ==`);
  serverProc = spawn('npx', ['tsx', 'src/server.ts'], { cwd: serverDir, env, shell: process.platform === 'win32', stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  serverProc.stdout.on('data', (c) => (serverLog += c));
  serverProc.stderr.on('data', (c) => (serverLog += c));
  const ready = await waitForServer();
  check('Servidor HTTP responde /api/health', ready);
  if (!ready) {
    console.error(serverLog);
    throw new Error('El servidor no inicio a tiempo');
  }

  console.log('== 1. Publicacion: web principal y ERP bajo /interprogrest ==');
  const root = await http('/', { redirect: 'manual' });
  check('Raiz redirige a /interprogrest/', root.status === 302 && root.headers.get('location') === '/interprogrest/');
  const site = await http('/interprogrest/');
  check('Web principal sirve index de Cruz de Mayo', site.status === 200 && site.text.includes('Cruz de Mayo') && site.text.includes('Tablero en vivo'));
  const css = await http('/interprogrest/styles.css');
  check('CSS de la web principal carga', css.status === 200 && css.text.includes('live-board'));
  const appjs = await http('/interprogrest/app.js');
  check('JS de la web principal carga', appjs.status === 200 && appjs.text.includes('api/public'));
  const seat3d = await http('/interprogrest/assets/seat3d/seat3d.js');
  check('Visor 3D de asientos carga en la web principal', seat3d.status === 200 && seat3d.text.includes('CDMSeat3D'));
  const seat3dCss = await http('/interprogrest/assets/seat3d/seat3d.css');
  check('Estilos del visor 3D cargan', seat3dCss.status === 200 && seat3dCss.text.includes('.s3d-seat'));
  check('La web principal monta el selector 3D', site.text.includes('seatPicker3D') && appjs.text.includes('CDMSeat3D.mount'));
  const logo = await fetch(`${BASE}/interprogrest/assets/logo.png`);
  check('Logotipo de la web principal carga', logo.status === 200);
  check('El acceso al administrador no es visible en la web publica', !site.text.includes('adminLink') && !site.text.includes('>Administrador<') && !site.text.includes('href="erp/"') && !appjs.text.includes('adminLink'));
  check('El index incluye la seccion de normativa SUTRAN y MTC con logotipos', site.text.includes('id="normativa"') && site.text.includes('assets/regulator/mtc.png') && site.text.includes('assets/regulator/sutran.png') && site.text.includes('normativa.html'));
  const normPage = await http('/interprogrest/normativa.html');
  check('Pagina de normativa SUTRAN y MTC carga', normPage.status === 200 && normPage.text.includes('Reglamento Nacional de Administraci') && normPage.text.includes('Hoja de Ruta Electr') && normPage.text.includes('Fiscafono') && normPage.text.includes('Ley N° 27181'));
  const normCss = await http('/interprogrest/normativa.css');
  check('Estilos de la pagina de normativa cargan', normCss.status === 200 && normCss.text.includes('.nrm-page'));
  const mtcLogo = await fetch(`${BASE}/interprogrest/assets/regulator/mtc.png`);
  const sutranLogo = await fetch(`${BASE}/interprogrest/assets/regulator/sutran.png`);
  check('Logotipos oficiales MTC y SUTRAN cargan', mtcLogo.status === 200 && sutranLogo.status === 200 && (mtcLogo.headers.get('content-type') || '').startsWith('image/png') && (sutranLogo.headers.get('content-type') || '').startsWith('image/png'));
  const erp = await http('/interprogrest/erp/');
  const erpOk = erp.status === 200 && erp.text.includes('<div id="root">');
  check('ERP compilado sirve en /interprogrest/erp/', erpOk);
  const assetMatch = erp.text.match(/src="(\/interprogrest\/erp\/assets\/[^"]+\.js)"/);
  if (assetMatch) {
    const asset = await http(assetMatch[1]);
    check('Bundle JS del ERP carga', asset.status === 200);
  } else {
    check('Bundle JS del ERP carga', false, 'no se encontro el script en el HTML compilado');
  }
  const prefApi = await http('/interprogrest/api/health');
  check('API responde bajo /interprogrest/api', prefApi.status === 200 && prefApi.data?.ok === true);

  console.log('== 2. Datos operativos reales en la base ==');
  const login = await http('/api/auth/login', { method: 'POST', body: { login: 'chipanalimanorte', password: 'chipana010203' } });
  check('Administrador unico inicia sesion con usuario chipanalimanorte', login.status === 200 && Boolean(login.data?.token) && login.data?.user?.role === 'GERENCIA');
  const token = login.data.token;
  // One administrator for every access: the same token is used for taquilla, embarques, control and integrations.
  const boleteria = token;
  const despacho = token;
  const oldStaff = await http('/api/auth/login', { method: 'POST', body: { email: 'gerencia@cruzademayo.pe', password: 'Gerencia123!' } });
  check('Sin accesos separados: el login anterior ya no existe (401)', oldStaff.status === 401);
  const badAdmin = await http('/api/auth/login', { method: 'POST', body: { login: 'chipanalimanorte', password: 'incorrecta' } });
  check('Clave de administrador incorrecta rechazada (401)', badAdmin.status === 401);
  const areaPaths = ['/api/users', '/api/settings', '/api/integrations/status', '/api/sutran/control', '/api/audit', '/api/complaints', '/api/incidents', '/api/tour-inquiries', '/api/vehicles', '/api/routes?all=1', '/api/trips', '/api/cash/summary', '/api/dashboard', '/api/shipments'];
  const areaFail = [];
  for (const p of areaPaths) {
    const r = await http(p, { token });
    if (r.status !== 200) areaFail.push(`${p}:${r.status}`);
  }
  check('Un solo administrador accede a todas las areas e integraciones', areaFail.length === 0, areaFail.join(', '));
  const pause = await http('/api/settings', { method: 'PATCH', token, body: { salesOpen: false } });
  const pubPaused = await http('/api/public/config');
  const resume = await http('/api/settings', { method: 'PATCH', token, body: { salesOpen: true } });
  check('Administrador pausa y reanuda el servicio de la web', pause.status === 200 && pause.data.salesOpen === false && pubPaused.data.salesOpen === false && resume.status === 200 && resume.data.salesOpen === true);

  const d = {};
  for (const [code, city, dep] of [['LIM', 'Lima', 'Lima'], ['CHY', 'Chiclayo', 'Lambayeque'], ['PIS', 'Pisco', 'Ica']]) {
    const r = await http('/api/destinations', { method: 'POST', token, body: { code, city, department: dep, province: dep, district: city, terminalAddress: `Terminal ${city}` } });
    d[code] = r.data;
  }
  check('Destinos creados en la base', Boolean(d.LIM?.id && d.CHY?.id && d.PIS?.id));
  const route = await http('/api/routes', {
    method: 'POST', token, body: {
      code: 'LIM-CHY', name: 'Lima → Chiclayo', direction: 'IDA', originDestinationId: d.LIM.id,
      stops: [
        { destinationId: d.LIM.id, etaMinutes: 0, etdMinutes: 0, dwellMinutes: 0, allowsBoarding: true, allowsAlighting: false, fareFromOrigin: 0 },
        { destinationId: d.PIS.id, etaMinutes: 120, etdMinutes: 130, dwellMinutes: 10, allowsBoarding: true, allowsAlighting: true, fareFromOrigin: 40 },
        { destinationId: d.CHY.id, etaMinutes: 480, etdMinutes: 480, dwellMinutes: 0, allowsBoarding: false, allowsAlighting: true, fareFromOrigin: 95 },
      ],
      createReturn: true, returnCode: 'CHY-LIM', returnName: 'Chiclayo → Lima',
    },
  });
  check('Ruta IDA y REGRESO creadas', route.status === 201 && route.data.route && route.data.returnRoute);
  const decksLayout = JSON.stringify({ decks: [{ name: 'Piso 1', rows: 3, cols: 4, rear: 0 }, { name: 'Piso 2', rows: 12, cols: 4, rear: 3 }], disabled: [40] });
  const badVehicle = await http('/api/vehicles', { method: 'POST', token: despacho, body: { plate: 'RED-BAD', capacity: 50, gpsDeviceId: 'GPS-BAD', seatLayout: decksLayout } });
  check('Programacion de asientos valida la capacidad (400)', badVehicle.status === 400);
  const vehicle = await http('/api/vehicles', { method: 'POST', token: despacho, body: { plate: 'RED-001', capacity: 63, gpsDeviceId: 'GPS-RED', brand: 'Scania', model: 'DD2', seatLayout: decksLayout } });
  check('Vehiculo de 2 pisos (12 + 51 = 63) registrado', vehicle.status === 201 && vehicle.data.capacity === 63);
  const driver = await http('/api/drivers', { method: 'POST', token: despacho, body: { dni: '40111222', name: 'Conductor Prueba Red', licenseNumber: 'L-900' } });
  check('Conductor registrado', driver.status === 201);
  const tomorrow = peruDateOf(new Date(Date.now() + 24 * 3600 * 1000));
  const sched = await http('/api/trips/schedule', { method: 'POST', token: despacho, body: { routeId: route.data.route.id, departureTimes: ['08:00'], startDate: tomorrow, endDate: tomorrow, recurrence: 'DIARIO', vehicleId: vehicle.data.id, driverId: driver.data.id } });
  check('Viaje programado con vehiculo y conductor', sched.status === 201 && sched.data.created === 1);
  const trip = sched.data.trips[0];
  const stops = route.data.route.stops;

  console.log('== 3. Web principal conectada a la base ==');
  const pubRoutes = await http('/api/public/routes');
  check('Catalogo publico lee rutas y destinos', pubRoutes.data.routes.length === 2 && pubRoutes.data.destinations.length >= 3);
  const dep = await http(`/api/public/departures?date=${tomorrow}&originId=${d.LIM.id}&destinationId=${d.CHY.id}`);
  check('Buscador publico devuelve la salida con tarifa real', dep.data.departures.length === 1 && dep.data.departures[0].fare === 95 && dep.data.departures[0].departureTime === '08:00');
  const reg = await http('/api/public/auth/register', { method: 'POST', body: { firstName: 'Pasajero', lastName: 'Web', username: 'pasajeroweb', documentNumber: '45678912', phone: '+51 988777666', email: 'pasajero.web@example.com', password: 'Clave1234', privacyConsent: true } });
  check('Registro de pasajero en la web', reg.status === 201);
  const ct = reg.data.token;
  const seats = await http(`/api/public/trips/${trip.id}/seats?originStopId=${stops[0].id}&destinationStopId=${stops[2].id}`, { token: ct });
  check('Mapa de asientos publico', seats.status === 200 && seats.data.fare === 95 && seats.data.layout.disabled.includes(40));
  check('Mapa publico entrega los 2 pisos programados', seats.data.capacity === 63 && seats.data.layout.decks.length === 2 && seats.data.layout.decks[0].seatCount === 12 && seats.data.layout.decks[1].startNumber === 13 && seats.data.layout.decks[1].seatCount === 51 && seats.data.layout.decks[1].rear === 3);
  const reserve = await http('/api/public/reservations', {
    method: 'POST', token: ct, body: {
      tripId: trip.id, originStopId: stops[0].id, destinationStopId: stops[2].id, phone: '+51 988777666', agency: 'Gran Terminal Terrestre Plaza Norte',
      items: [
        { seatNumber: 12, passengerName: 'Pasajero Web', passengerDoc: '45678912' },
        { seatNumber: 13, passengerName: 'Acompañante Web', passengerDoc: '78945612' },
      ],
    },
  });
  check('Reserva web en tiempo real', reserve.status === 201 && reserve.data.status === 'RESERVADO' && reserve.data.total === 190);
  const reservation = reserve.data;
  const ticketA = reservation.tickets.find((t) => t.seatNumber === 12);
  const ticketB = reservation.tickets.find((t) => t.seatNumber === 13);
  const duality = await http('/api/public/reservations', { method: 'POST', token: ct, body: { tripId: trip.id, originStopId: stops[0].id, destinationStopId: stops[2].id, items: [{ seatNumber: 12, passengerName: 'Duplicado', passengerDoc: '11111111' }] } });
  check('Asiento ocupado rechazado (409)', duality.status === 409);
  const upperRes = await http('/api/public/reservations', { method: 'POST', token: ct, body: { tripId: trip.id, originStopId: stops[0].id, destinationStopId: stops[2].id, items: [{ seatNumber: 63, passengerName: 'Pasajero Piso 2', passengerDoc: '44445555' }] } });
  check('Reserva en el piso superior (asiento 63)', upperRes.status === 201 && upperRes.data.tickets[0].seatNumber === 63);
  const seatsAfter = await http(`/api/public/trips/${trip.id}/seats?originStopId=${stops[0].id}&destinationStopId=${stops[2].id}`, { token: ct });
  check('Ocupacion en vivo incluye el piso superior', seatsAfter.data.occupied.includes(12) && seatsAfter.data.occupied.includes(13) && seatsAfter.data.occupied.includes(63));

  console.log('== 4. Impresion de boleto y pase de embarque ==');
  const printRes = await http(`/api/public/tickets/${ticketA.code}/print`);
  check('Constancia provisional imprimible', printRes.status === 200 && printRes.text.includes('RESERVA - PENDIENTE DE PAGO') && printRes.text.includes('window.print()') && printRes.text.includes('RUC 20516884577'));
  const confirm = await http(`/api/sales/${reservation.id}/confirm`, { method: 'POST', token: boleteria, body: { method: 'EFECTIVO' } });
  check('Pago confirmado en agencia', confirm.status === 200 && confirm.data.status === 'PAGADO');
  const printPaid = await http(`/api/public/tickets/${ticketA.code}/print`);
  check('Boleto valido con pase de embarque', printPaid.text.includes('BOLETO DE VIAJE - VALIDO') && printPaid.text.includes('PASE DE EMBARQUE') && printPaid.text.includes(ticketA.code));
  const board = await http(`/api/tickets/${ticketA.code}/board`, { method: 'POST', token: despacho, body: {} });
  check('Embarque registrado en tiempo real', board.status === 200 && Boolean(board.data.boardedAt));
  const printBoarded = await http(`/api/public/tickets/${ticketA.code}/print`);
  check('Boleto impreso refleja estado ABORDADO', printBoarded.text.includes('BOLETO DE VIAJE - ABORDADO'));
  const staffPrint = await http(`/api/tickets/${ticketB.code}/print`, { token: boleteria });
  check('Impresion desde el ERP (taquilla)', staffPrint.status === 200 && staffPrint.text.includes('PASE DE EMBARQUE') && staffPrint.text.includes('BOLETO DE VIAJE - VALIDO'));

  console.log('== 5. Tablero en vivo y asistente hibrido ==');
  const live = await http(`/api/public/live?date=${tomorrow}`);
  const row = live.data.departures.find((x) => x.id === trip.id);
  check('Tablero en vivo con conteos reales', Boolean(row) && row.sold === 2 && row.boarded === 1 && row.boardingState === 'ABORDANDO', row ? `${row.boarded}/${row.sold} abordados, estado ${row.boardingState}` : 'sin viaje');
  const boarding = await http(`/api/trips/${trip.id}/boarding`, { token: despacho });
  check('Modulo de embarques del ERP', boarding.status === 200 && boarding.data.summary.boarded === 1 && boarding.data.summary.pendingBoarding === 1);
  const asst = await http('/api/public/assistant', { method: 'POST', body: { message: `¿Cuál es el estado de mi boleto ${ticketA.code}?` } });
  check('Asistente hibrido consulta el boleto en vivo', asst.status === 200 && asst.data.intent === 'ticket_status' && asst.data.answer.includes('ABORDADO') && asst.data.reasoning.mode === 'HIBRIDO');
  const asstRoutes = await http('/api/public/assistant', { method: 'POST', body: { message: '¿Qué rutas tienen?' } });
  check('Asistente hibrido lista rutas de la base', asstRoutes.data.answer.includes('Lima') && asstRoutes.data.answer.includes('Chiclayo'));

  console.log('== 6. Atencion al pasajero ==');
  const claim = await http('/api/public/complaints', { method: 'POST', token: ct, body: { type: 'reclamo', date: '2026-12-20', consumerName: 'Pasajero Web', documentNumber: '45678912', phone: '988777666', email: 'pasajero.web@example.com', address: 'Av. Lima 123', serviceDescription: 'Viaje Lima-Chiclayo', amount: 95, detail: 'Prueba de red', request: 'Respuesta', privacyConsent: true } });
  check('Libro de Reclamaciones guarda en base', claim.status === 201 && claim.data.complaint.code?.startsWith('LR-'));
  const claimList = await http('/api/complaints', { token: boleteria });
  check('El ERP lista los reclamos', claimList.status === 200 && claimList.data.length >= 1);

  console.log('\n== RESULTADO ==');
  console.log(`${results.length - failed}/${results.length} comprobaciones aprobadas`);
  if (failed) process.exitCode = 1;
} catch (err) {
  console.error('ERROR EN PRUEBA DE RED:', err?.message || err);
  process.exitCode = 1;
} finally {
  try {
    if (serverProc?.pid) {
      if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(serverProc.pid), '/T', '/F'], { stdio: 'ignore' });
      else serverProc.kill('SIGTERM');
    }
  } catch { /* ignore */ }
  await new Promise((r) => setTimeout(r, 700));
  cleanupDb();
}
