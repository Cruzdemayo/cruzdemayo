import { a4Document, barcodeHtml, brandHeaderHtml, escapeHtml, peruDateTime } from './printShared.js';

export { escapeHtml };

export interface PrintableTicket {
  code: string;
  seatNumber: number;
  passengerName: string;
  passengerDoc: string;
  docType?: string | null;
  sip?: string | null;
  discountType?: string | null;
  discountPercent?: number | null;
  discountCode?: string | null;
  baseFare?: number | null;
  discountAmount?: number | null;
  originName: string;
  destinationName: string;
  fare: number;
  status: string;
  boardedAt?: Date | string | null;
  sale: { number: string; payments?: { method: string; reference?: string | null }[] };
  trip: {
    code: string;
    departureAt: Date | string;
    direction?: string | null;
    vehicle?: { plate: string | null } | null;
    route?: { name?: string } | null;
  };
}

/** Human label for the ticket lifecycle, based on real stored fields. */
export function ticketStatusLabel(t: { status: string; boardedAt?: Date | string | null }) {
  if (t.status === 'ANULADO') return 'ANULADO';
  if (t.status === 'RESERVADO') return 'RESERVA - PENDIENTE DE PAGO';
  if (t.boardedAt) return 'BOLETO DE VIAJE - ABORDADO';
  return 'BOLETO DE VIAJE - VALIDO';
}

const DOC_LABEL: Record<string, string> = { DNI: 'DNI', CE: 'Carnet de extranjeria', PASAPORTE: 'Pasaporte' };
const BENEFIT_LABEL: Record<string, string> = {
  POLICIA: 'Efectivo policial (40%)',
  HIJO_POLICIA: 'Hijo de policia (30%)',
};

/** Inner content of one A4 ticket sheet. */
export function ticketBodyHtml(t: PrintableTicket) {
  const label = ticketStatusLabel(t);
  const paid = t.status === 'CONFIRMADO' || (t.status !== 'ANULADO' && (t.sale.payments?.length ?? 0) > 0 && t.status !== 'RESERVADO');
  const boarded = Boolean(t.boardedAt);
  const badgeClass = t.status === 'ANULADO' ? 'bad' : t.status === 'RESERVADO' ? 'warn' : 'ok';
  const docType = (t.docType || 'DNI').toUpperCase();
  const benefit = (t.discountType || 'NINGUNO').toUpperCase();
  const baseFare = Number(t.baseFare && t.baseFare > 0 ? t.baseFare : t.fare);
  const discountAmount = Number(t.discountAmount ?? Math.max(0, baseFare - t.fare));
  const discountPercent = Number(t.discountPercent ?? 0);
  const method = t.sale.payments?.length ? t.sale.payments.map((p) => `${p.method}${p.reference ? ` (${p.reference})` : ''}`).join(', ') : paid ? 'PAGADO' : 'PENDIENTE DE PAGO';
  return `${brandHeaderHtml('Boleto de viaje electronico · Formato A4')}
  <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
    <div>
      <div class="doc-title">BOLETO DE VIAJE INTERPROVINCIAL</div>
      <p class="doc-sub">Viaje ${escapeHtml(t.trip.code)} · ${escapeHtml(t.trip.route?.name ?? '')} ${t.trip.direction ? `[${escapeHtml(t.trip.direction)}]` : ''} · Emitido ${peruDateTime(new Date())}</p>
    </div>
    <div style="text-align:right">
      <span class="badge ${badgeClass}">${escapeHtml(label)}</span>
      <div class="mono" style="font-size:15px;font-weight:800;margin-top:5px">${escapeHtml(t.code)}</div>
    </div>
  </div>
  <table>
    <tr><td class="k">Pasajero</td><td colspan="3"><b style="font-size:13px">${escapeHtml(t.passengerName)}</b></td></tr>
    <tr><td class="k">Documento</td><td>${escapeHtml(DOC_LABEL[docType] ?? docType)}: <b>${escapeHtml(t.passengerDoc)}</b></td><td class="k">SIP</td><td>${escapeHtml(t.sip ?? '-')}</td></tr>
    <tr><td class="k">Ruta</td><td>${escapeHtml(t.originName)} &rarr; ${escapeHtml(t.destinationName)}</td><td class="k">Direccion</td><td>${escapeHtml(t.trip.direction ?? '-')}</td></tr>
    <tr><td class="k">Salida</td><td>${peruDateTime(t.trip.departureAt)} (hora Peru)</td><td class="k">Vehiculo</td><td><b>${escapeHtml(t.trip.vehicle?.plate ?? '-')}</b></td></tr>
    <tr><td class="k">Asiento asignado</td><td colspan="3"><span style="display:inline-block;font-size:20px;font-weight:800;color:#092a48;border:2px solid #0c677f;border-radius:8px;padding:1px 12px">${t.seatNumber}</span></td></tr>
  </table>

  <div class="section-title">Precio del pasaje y beneficio</div>
  <table>
    <thead><tr><th>Tarifa base</th><th>Beneficio</th><th>Descuento</th><th>Total del pasaje</th></tr></thead>
    <tbody>
      <tr>
        <td>S/ ${baseFare.toFixed(2)}</td>
        <td>${escapeHtml(BENEFIT_LABEL[benefit] ?? 'Sin descuento')}${t.discountCode ? `<br><span class="mono">Codigo: ${escapeHtml(t.discountCode)}</span>` : ''}</td>
        <td>${discountPercent > 0 ? `- S/ ${discountAmount.toFixed(2)} (${discountPercent}%)` : 'S/ 0.00'}</td>
        <td><b>S/ ${Number(t.fare).toFixed(2)}</b></td>
      </tr>
    </tbody>
  </table>

  <div class="section-title">Pago y control de embarque</div>
  <table>
    <tr><td class="k">Venta</td><td>${escapeHtml(t.sale.number)}</td><td class="k">Pago</td><td>${escapeHtml(method)}</td></tr>
    <tr><td class="k">Embarque</td><td colspan="3">${boarded ? `<span class="badge ok">ABORDADO ${peruDateTime(t.boardedAt!)}</span>` : t.status === 'CONFIRMADO' ? '<span class="badge info">PENDIENTE DE ABORDAR</span>' : t.status === 'RESERVADO' ? '<span class="badge warn">NO ABORDABLE HASTA CONFIRMAR PAGO</span>' : '<span class="badge bad">NO ABORDABLE</span>'}</td></tr>
  </table>

  <div style="display:flex;gap:14px;margin-top:12px" class="avoid-break">
    <div style="flex:0 0 42%;border:1px dashed #7a8b98;border-radius:8px;padding:8px 10px">
      <b style="font-size:12px;color:#092a48">PASE DE EMBARQUE</b>
      <div style="font-size:11px;margin-top:3px">Asiento <b>${t.seatNumber}</b> · ${escapeHtml(t.originName)} &rarr; ${escapeHtml(t.destinationName)}<br>${peruDateTime(t.trip.departureAt)} · Bus ${escapeHtml(t.trip.vehicle?.plate ?? '-')}</div>
      ${barcodeHtml(t.code)}
    </div>
    <div style="flex:1;border:1px solid #c9d3da;border-radius:8px;padding:8px 10px;font-size:10px">
      <b style="color:#092a48">Indicaciones para el viaje</b>
      <div>Preserve este boleto y presente su documento de identidad durante el viaje.</div>
      <div>Llegue al terminal con anticipacion. El embarque solo se realiza en terminales o paraderos autorizados.</div>
      <div>Use el cinturon de seguridad. Si el bus excede los 90 km/h, reportelo a la SUTRAN: Fiscafono 999 382 606.</div>
    </div>
  </div>
  <div class="footer-note">Documento emitido por el sistema de boletos de Cruz de Mayo. El boleto es valido solo en el estado indicado. Los descuentos por efectivo policial (40%) e hijos de policia (30%) requieren la presentacion del SIP y del documento de identidad en el embarque.</div>`;
}

/** One A4 ticket document with the installed printer dialog. */
export function ticketPrintHtml(t: PrintableTicket, opts: { autoPrint?: boolean } = {}) {
  return a4Document({ title: `Boleto ${t.code}`, autoPrint: opts.autoPrint, body: `<div class="sheet">${ticketBodyHtml(t)}</div>` });
}

/** All tickets of a trip, one A4 page per ticket. */
export function ticketsBatchPrintHtml(list: PrintableTicket[], opts: { autoPrint?: boolean } = {}) {
  const sheets = list.map((t) => `<div class="sheet page-break">${ticketBodyHtml(t)}</div>`).join('\n');
  return a4Document({ title: 'Boletos del viaje', autoPrint: opts.autoPrint, body: sheets });
}
