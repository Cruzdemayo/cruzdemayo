import { Router } from 'express';
import { prisma } from '../db.js';
import { asyncHandler, HttpError } from '../errors.js';
import { audit } from '../audit.js';
import { authRequired, allow } from '../auth.js';
import { escapeHtml } from '../services/printShared.js';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

function resolveWebRoot(): string {
  const candidates = [
    process.env.WEB_ROOT ? resolve(process.env.WEB_ROOT) : '',
    resolve(process.cwd(), '../web'),
    resolve(process.cwd(), 'web'),
    resolve(__dirname, '../../web'),
    resolve(__dirname, '../../../web'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(join(c, 'public-site', 'index.html')) || existsSync(join(c, 'dist', 'index.html'))) return c;
  }
  return candidates[1];
}

const webRoot = resolveWebRoot();
const logoDataUri = () => {
  const logoPath = join(webRoot, 'public-site', 'assets', 'logo.png');
  if (existsSync(logoPath)) return `data:image/png;base64,${readFileSync(logoPath).toString('base64')}`;
  return '';
};

const A4_CSS = `
@page { size: A4 portrait; margin: 10mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: Arial, Helvetica, sans-serif; color: #102b42; background: #eef1f2; font-size: 11.5px; line-height: 1.45; }
.sheet { width: 210mm; min-height: 297mm; max-width: 100%; margin: 10px auto; background: #fff; padding: 12mm 12mm 10mm; box-shadow: 0 6px 22px rgba(9, 42, 72, .18); position: relative; display: flex; flex-direction: column; }
.brand { display: flex; align-items: center; gap: 12px; border-bottom: 3px solid #0c677f; padding-bottom: 8px; margin-bottom: 10px; }
.brand img { height: 46px; width: auto; max-width: 230px; object-fit: contain; }
.brand .company { margin-left: auto; text-align: right; font-size: 10px; color: #45596b; line-height: 1.4; }
.brand .company b { display: block; color: #092a48; font-size: 11.5px; }
.doc-title { font-size: 16px; font-weight: 800; color: #092a48; margin: 4px 0 2px; letter-spacing: .01em; }
.doc-sub { font-size: 10.5px; color: #5b6d7b; margin: 0 0 10px; }
.badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 10px; font-weight: 700; background: #dcfce7; color: #166534; }
.badge.warn { background: #fef3c7; color: #92400e; }
.badge.bad { background: #fee2e2; color: #991b1b; }
.badge.info { background: #d9f5f2; color: #0b6664; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #c9d3da; padding: 5px 7px; text-align: left; vertical-align: top; }
th { background: #eef5f6; color: #092a48; font-size: 10px; text-transform: uppercase; letter-spacing: .04em; }
td.k { width: 30%; color: #526575; background: #f8fafb; font-weight: 600; }
.total-row td { background: #f1f8f8; font-weight: 700; }
.right { text-align: right; }
.small { font-size: 10px; color: #5b6d7b; }
.mono { font-family: Consolas, 'Courier New', monospace; }
.section-title { font-size: 12px; font-weight: 800; color: #0c4d69; margin: 12px 0 5px; padding-left: 7px; border-left: 3px solid #149c98; }
.signatures { display: flex; gap: 30px; margin-top: 34px; }
.signatures > div { flex: 1; border-top: 1px solid #7c8b97; text-align: center; padding-top: 4px; font-size: 10px; color: #526575; }
.footer-note { margin-top: auto; padding-top: 8px; border-top: 1px solid #d7dfe4; font-size: 9px; color: #6b7c89; }
@media print {
  body { background: #fff; }
  .sheet { margin: 0; box-shadow: none; width: auto; min-height: auto; padding: 0; max-width: none; }
}
`;

function brandHeaderHtml(subtitle?: string) {
  const logo = logoDataUri();
  return `<div class="brand">${logo ? `<img src="${logo}" alt="Cruz de Mayo">` : '<b style="font-size:18px;color:#092a48">CRUZ DE MAYO</b>'}
    <div class="company"><b>EMPRESA DE TRANSPORTE Y SERVICIOS CRUZ DE MAYO S.A.C.</b>RUC 20516884577${subtitle ? `<br>${escapeHtml(subtitle)}` : ''}</div></div>`;
}

function peruDateTime(d: Date) {
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

function resolveBranchWhere(user: any) {
  return user?.branchId ? { branchId: user.branchId } : {};
}

export const reportsRouter = Router();

reportsRouter.use(authRequired);
reportsRouter.use(allow('GERENCIA', 'BOLETERIA', 'CAJA'));

reportsRouter.get(
  '/daily',
  asyncHandler(async (req, res) => {
    const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : peruDateTime(new Date());
    const base = new Date(`${date}T00:00:00-05:00`);
    const range = { gte: base, lt: new Date(base.getTime() + 24 * 3600 * 1000) };
    const payments = await prisma.payment.findMany({ where: { ...resolveBranchWhere(req.user), createdAt: range, sale: { status: 'PAGADO' } } });
    const sales = await prisma.sale.findMany({ where: { ...resolveBranchWhere(req.user), createdAt: range }, select: { status: true, total: true } });
    const tickets = await prisma.ticket.findMany({ where: { ...resolveBranchWhere(req.user), trip: { departureAt: range } }, include: { trip: { include: { route: true } } } });
    const buses = await prisma.trip.findMany({ where: { ...resolveBranchWhere(req.user), departureAt: range }, select: { vehicle: { select: { plate: true } }, departureAt: true, status: true, route: { select: { code: true } } } });
    const byMethod: Record<string, { count: number; total: number }> = {};
    for (const p of payments) {
      byMethod[p.method] = byMethod[p.method] ?? { count: 0, total: 0 };
      byMethod[p.method].count++;
      byMethod[p.method].total = Math.round((byMethod[p.method].total + p.amount) * 100) / 100;
    }
    const totalCash = Math.round(payments.reduce((a, p) => a + p.amount, 0) * 100) / 100;
    const html = `${brandHeaderHtml('Liquidaci\\u00f3n Diaria de Caja')}
    <div class="sheet">
      <div class="doc-title">Liquidaci\\u00f3n de Caja - ${escapeHtml(date)}</div>
      <p class="doc-sub">Per\\u00edodo: desde las 00:00 hasta las 23:59 (Per\\u00f3)</p>
      <table>
        <thead><tr><th>M\\u00e9todo</th><th>Cantidad</th><th>Total (S/)</th></tr></thead>
        <tbody>${Object.entries(byMethod).map(([m, d]) => `<tr><td>${m}</td><td>${d.count}</td><td>${d.total}</td></tr>`).join('')}</tbody>
      </table>
      <p class="total-row right"><b>Total recaudado: S/ ${totalCash}</b></p>
      <table>
        <thead><tr><th>Viaje</th><th>Salida</th><th>Pasajeros</th><th>Ingresos</th></tr></thead>
        <tbody>${tickets.map((t) => `<tr><td>${t.trip.route.code}</td><td>${peruDateTime(t.trip.departureAt)}</td><td>${t.passengerName}</td><td>S/ ${t.fare}</td></tr>`).join('')}</tbody>
      </table>
      <p class="footer-note">Documento generado autom\\u00e1ticamente. Verifique los asientos y beneficios aplicados.</p>
    </div>`;
    res.type('html').send(html);
  }),
);

reportsRouter.get(
  '/monthly',
  asyncHandler(async (req, res) => {
    const month = typeof req.query.month === 'string' && req.query.month ? req.query.month : `${new Date().getUTCFullYear()}-${String(new Date().getUTCMonth() + 1).padStart(2, '0')}`;
    const [year, numMonth] = month.split('-').map(Number);
    const start = new Date(Date.UTC(year, numMonth - 1, 1));
    const end = new Date(Date.UTC(year, numMonth, 0));
    const base = new Date(`${month}T00:00:00-05:00`);
    const range = { gte: base, lt: new Date(base.getTime() + 31 * 24 * 3600 * 1000) };
    const payments = await prisma.payment.findMany({ where: { ...resolveBranchWhere(req.user), createdAt: range, sale: { status: 'PAGADO' } } });
    const sales = await prisma.sale.findMany({ where: { ...resolveBranchWhere(req.user), createdAt: range }, select: { status: true, total: true } });
    const tickets = await prisma.ticket.findMany({ where: { ...resolveBranchWhere(req.user), trip: { departureAt: { gte: start, lt: end } } }, include: { trip: { include: { route: true } } } });
    const totalCash = Math.round(payments.reduce((a, p) => a + p.amount, 0) * 100) / 100;
    const byMethod: Record<string, { count: number; total: number }> = {};
    for (const p of payments) {
      byMethod[p.method] = byMethod[p.method] ?? { count: 0, total: 0 };
      byMethod[p.method].count++;
      byMethod[p.method].total = Math.round((byMethod[p.method].total + p.amount) * 100) / 100;
    }
    const html = `${brandHeaderHtml('Liquidaci\\u00f3n Mensual de Caja')}
    <div class="sheet">
      <div class="doc-title">Liquidaci\\u00f3n de Caja - ${escapeHtml(month)}</div>
      <p class="doc-sub">Mes: ${new Date(Date.UTC(year, numMonth - 1, 1)).toLocaleString('es-PE', { month: 'long' })} ${year}</p>
      <table>
        <thead><tr><th>M\\u00e9todo</th><th>Cantidad</th><th>Total (S/)</th></tr></thead>
        <tbody>${Object.entries(byMethod).map(([m, d]) => `<tr><td>${m}</td><td>${d.count}</td><td>${d.total}</td></tr>`).join('')}</tbody>
      </table>
      <p class="total-row right"><b>Total recaudado: S/ ${totalCash}</b></p>
      <table>
        <thead><tr><th>Viaje</th><th>Salida</th><th>Pasajeros</th><th>Ingresos</th></tr></thead>
        <tbody>${tickets.map((t) => `<tr><td>${t.trip.route.code}</td><td>${peruDateTime(t.trip.departureAt)}</td><td>${t.passengerName}</td><td>S/ ${t.fare}</td></tr>`).join('')}</tbody>
      </table>
      <p class="footer-note">Documento generado autom\\u00e1ticamente. Verifique los asientos y beneficios aplicados.</p>
    </div>`;
    res.type('html').send(html);
  }),
);

reportsRouter.post(
  '/backup',
  asyncHandler(async (req, res) => {
    const backupDir = join(process.cwd(), 'server', 'backups');
    // Ensure dir exists
    if (!require('fs').existsSync(backupDir)) require('fs').mkdirSync(backupDir, { recursive: true });
    // Copy dev.db to timestamped file
    const fs = require('fs');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
    const src = join(process.cwd(), 'server', 'dev.db');
    const dst = join(backupDir, `backup-${timestamp}.db`);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dst);
    }
    res.json({ backup: dst, size: fs.existsSync(dst) ? fs.statSync(dst).size : 0 });
  }),
);

reportsRouter.get(
  '/backups',
  asyncHandler(async (req, res) => {
    const fs = require('fs');
    const backupDir = join(process.cwd(), 'server', 'backups');
    if (!fs.existsSync(backupDir)) {
      return res.json({ backups: [] });
    }
    // @ts-ignore
    const files = fs.readdirSync(backupDir).filter((f: string) => f.startsWith('backup-') && f.endsWith('.db')).sort().reverse();
    const backups = files.map((f: string) => ({
      name: f,
      size: fs.statSync(join(backupDir, f)).size,
      date: f.replace('backup-', '').replace('.db', '').replace(/-/g, ':'),
    }));
    res.json({ backups });
  }),
);
