import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

let cachedLogo: string | null = null;

/** Official Cruz de Mayo logo (same file used by the public index), embedded as a data URI for offline printing. */
export function logoDataUri(): string {
  if (cachedLogo !== null) return cachedLogo;
  const candidates = [
    process.env.WEB_ROOT ? resolve(process.env.WEB_ROOT) : '',
    resolve(process.cwd(), '../web'),
    resolve(process.cwd(), 'web'),
    resolve(__dirname, '../../../web'),
    resolve(__dirname, '../../web'),
  ].filter(Boolean);
  for (const root of candidates) {
    const file = join(root, 'public-site', 'assets', 'logo.png');
    if (existsSync(file)) {
      try {
        cachedLogo = `data:image/png;base64,${readFileSync(file).toString('base64')}`;
        return cachedLogo;
      } catch {
        /* try next */
      }
    }
  }
  cachedLogo = '';
  return cachedLogo;
}

export function escapeHtml(s: unknown) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

export function peruDateTime(instant: Date | string) {
  const d = new Date(instant);
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

export function peruDateTimeLong(instant: Date | string) {
  const months = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const d = new Date(new Date(instant).getTime() - 5 * 3600 * 1000);
  return `${d.getUTCDate()} de ${months[d.getUTCMonth()]} de ${d.getUTCFullYear()}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

/** Shared A4 print stylesheet: every printed document (tickets, HRE, passenger list, cash settlement) uses it. */
export const A4_CSS = `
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
.printbar { width: 210mm; max-width: 100%; margin: 10px auto 0; display: flex; gap: 8px; justify-content: center; }
.printbar button { padding: 10px 18px; border: 0; border-radius: 8px; background: #0c677f; color: #fff; font-weight: 700; font-size: 13px; cursor: pointer; }
.printbar button.alt { background: #fff; color: #0c677f; border: 1px solid #0c677f; }
.avoid-break { break-inside: avoid; }
@media print {
  body { background: #fff; }
  .sheet { margin: 0; box-shadow: none; width: auto; min-height: auto; padding: 0; max-width: none; }
  .printbar { display: none; }
  .page-break { page-break-after: always; break-after: page; }
  .page-break:last-child { page-break-after: auto; break-after: auto; }
}
`;

export function brandHeaderHtml(subtitle?: string) {
  const logo = logoDataUri();
  return `<div class="brand">${logo ? `<img src="${logo}" alt="Cruz de Mayo">` : '<b style="font-size:18px;color:#092a48">CRUZ DE MAYO</b>'}
    <div class="company"><b>EMPRESA DE TRANSPORTE Y SERVICIOS CRUZ DE MAYO S.A.C.</b>RUC 20516884577${subtitle ? `<br>${escapeHtml(subtitle)}` : ''}</div></div>`;
}

export function a4Document(opts: { title: string; body: string; autoPrint?: boolean }) {
  const auto = opts.autoPrint ? `<script>window.addEventListener('load',function(){setTimeout(function(){window.print();},350);});</script>` : '';
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${escapeHtml(opts.title)}</title><style>${A4_CSS}</style></head><body>
${opts.body}
<div class="printbar"><button type="button" onclick="window.print()">Imprimir (A4)</button><button type="button" class="alt" onclick="window.close()">Cerrar</button></div>
${auto}</body></html>`;
}

export function barcodeHtml(code: string) {
  let html = '';
  for (let i = 0; i < code.length; i++) {
    const n = code.charCodeAt(i);
    html += `<i style="display:inline-block;height:30px;width:${(n % 3) + 1}px;margin-right:${(n % 2) + 1}px;background:#111"></i>`;
  }
  return `<div style="height:32px">${html}</div><div class="mono small">${escapeHtml(code)}</div>`;
}
