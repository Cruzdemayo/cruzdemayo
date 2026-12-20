import { useEffect, useState } from 'react';
import { api, peruDateTime, type User } from '../api';

const CLAIM_STATUS = ['RECIBIDO', 'EN_REVISION', 'RESPUESTA_PREPARADA', 'RESPONDIDO', 'CERRADO'];
const INCIDENT_STATUS = ['RECIBIDO', 'EN_REVISION', 'CERRADO'];
const TOUR_STATUS = ['PENDIENTE_CONTACTO', 'CONTACTADO', 'CERRADO'];

export default function Support({ user }: { user: User }) {
  const isGerencia = user.role === 'GERENCIA';
  const [salesOpen, setSalesOpen] = useState<boolean | null>(null);
  const [integrations, setIntegrations] = useState<any>(null);
  const [complaints, setComplaints] = useState<any[]>([]);
  const [incidents, setIncidents] = useState<any[]>([]);
  const [tours, setTours] = useState<any[]>([]);
  const [responses, setResponses] = useState<Record<number, string>>({});
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try {
      const [settings, c, i, t, integ] = await Promise.all([api('/settings'), api('/complaints'), api('/incidents'), api('/tour-inquiries'), api('/integrations/status')]);
      setSalesOpen(settings.salesOpen);
      setComplaints(c); setIncidents(i); setTours(t); setIntegrations(integ);
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function toggleSales() {
    setError(''); setMsg('');
    try {
      const r = await api('/settings', { method: 'PATCH', body: { salesOpen: !salesOpen } });
      setSalesOpen(r.salesOpen);
      setMsg(r.salesOpen ? 'Ventas web habilitadas.' : 'Ventas web pausadas.');
    } catch (e: any) { setError(e.message); }
  }

  async function saveComplaint(c: any, status: string) {
    setError(''); setMsg('');
    try {
      await api(`/complaints/${c.id}`, { method: 'PATCH', body: { status, response: responses[c.id] ?? c.providerResponse ?? '' } });
      setMsg(`Reclamo ${c.code} actualizado.`);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  async function saveIncident(i: any, status: string) {
    setError(''); setMsg('');
    try {
      await api(`/incidents/${i.id}`, { method: 'PATCH', body: { status, notes: notes[i.id] ?? i.adminNotes ?? '' } });
      setMsg(`Incidente ${i.code} actualizado.`);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  async function saveTour(t: any, status: string) {
    setError(''); setMsg('');
    try {
      await api(`/tour-inquiries/${t.id}`, { method: 'PATCH', body: { status } });
      setMsg(`Consulta ${t.code} actualizada.`);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div>
      <h2>Atencion al pasajero (web publica)</h2>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ margin: 0 }}>Servicio de la web e integraciones</h3>
            <p className="muted" style={{ margin: '4px 0 0' }}>Administrador general: un solo acceso gestiona la web publica, el ERP, la sede y las integraciones oficiales.</p>
          </div>
          <span className="badge ok">Sistema operativo</span>
        </div>
        <table style={{ marginTop: 12 }}>
          <thead><tr><th>Servicio</th><th>Funcion</th><th>Estado</th></tr></thead>
          <tbody>
            <tr><td><b>Web publica y ERP</b></td><td>Rutas, salidas, reservas web, boletos, tablero en vivo y taquilla</td><td><span className="badge ok">Activo</span></td></tr>
            {([
              ['SUTRAN GPS', 'Envio de tramas GPS de la flota al organismo oficial', integrations?.sutranGps?.configured],
              ['MTC - Hoja de Ruta Electronica', 'Envio oficial de la HRE del viaje', integrations?.mtcHre?.configured],
              ['MTC - Manifiesto de pasajeros', 'Envio oficial del manifiesto', integrations?.mtcManifest?.configured],
              ['Ingesta GPS de dispositivos', 'Recepcion de tramas GPS con clave de API', integrations?.gpsIngest?.configured],
            ] as [string, string, boolean | undefined][]).map(([name, detail, ok]) => (
              <tr key={name}>
                <td><b>{name}</b></td>
                <td>{detail}</td>
                <td><span className={`badge ${ok ? 'ok' : 'warn'}`}>{integrations === null ? 'Consultando...' : ok ? 'Configurado' : 'Pendiente de credenciales'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted" style={{ margin: '10px 0 0' }}>Las credenciales oficiales se configuran en el servidor (.env). El detalle de tramas, reintentos y logs esta en <a href="/interprogrest/erp/control" style={{ color: '#0c677f', textDecoration: 'underline', fontWeight: 600 }}>Centro de Control SUTRAN</a>.</p>
      </div>

      <div className="card">
        <div className="flex" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ margin: 0 }}>Ventas en la web publica</h3>
            <p className="muted" style={{ margin: '4px 0 0' }}>Estado actual: <b>{salesOpen === null ? '...' : salesOpen ? 'VENTAS ABIERTAS' : 'VENTAS PAUSADAS'}</b></p>
          </div>
          {isGerencia && <button className="btn secondary" onClick={toggleSales}>{salesOpen ? 'Pausar ventas web' : 'Reanudar ventas web'}</button>}
        </div>
      </div>

      <div className="card">
        <h3>Libro de Reclamaciones ({complaints.length})</h3>
        {complaints.map((c) => (
          <article key={c.id} className="card" style={{ marginBottom: 10 }}>
            <div className="flex" style={{ justifyContent: 'space-between' }}>
              <div>
                <b>{c.code} · {String(c.type).toUpperCase()} · {c.consumerName}</b>
                <div className="muted">{peruDateTime(c.createdAt)} · DNI {c.documentNumber} · {c.phone} · {c.email} · S/ {Number(c.amount).toFixed(2)} · Hoja {String(c.correlative).padStart(5, '0')}</div>
              </div>
              <span className={`badge ${c.status === 'RESPONDIDO' || c.status === 'CERRADO' ? 'ok' : 'warn'}`}>{c.status}</span>
            </div>
            <p style={{ margin: '8px 0' }}><b>Servicio:</b> {c.serviceDescription}<br /><b>Detalle:</b> {c.detail}<br /><b>Pedido:</b> {c.request}</p>
            <div className="field"><label>Respuesta al consumidor</label>
              <textarea rows={2} value={responses[c.id] ?? c.providerResponse ?? ''} onChange={(e) => setResponses({ ...responses, [c.id]: e.target.value })} />
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <select id={`claim-status-${c.id}`} defaultValue={c.status}>
                {CLAIM_STATUS.map((s) => <option key={s}>{s}</option>)}
              </select>
              <button className="btn small" onClick={() => saveComplaint(c, (document.getElementById(`claim-status-${c.id}`) as HTMLSelectElement).value)}>Guardar seguimiento</button>
              <a className="btn small ghost" href={`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(`Respuesta ${c.code} · Cruz de Mayo`)}&body=${encodeURIComponent(responses[c.id] ?? c.providerResponse ?? '')}`}>Preparar correo</a>
            </div>
          </article>
        ))}
        {complaints.length === 0 && <p className="muted">Sin hojas de reclamacion registradas.</p>}
      </div>

      <div className="card">
        <h3>Incidentes reportados ({incidents.length})</h3>
        {incidents.map((i) => (
          <article key={i.id} className="card" style={{ marginBottom: 10 }}>
            <div className="flex" style={{ justifyContent: 'space-between' }}>
              <div>
                <b>{i.code} · {i.type} · {i.name}</b>
                <div className="muted">{peruDateTime(i.createdAt)} · {i.phone} {i.email ? `· ${i.email}` : ''} {i.route ? `· ${i.route}` : ''} {i.travelDate ? `· ${i.travelDate}` : ''} {i.reservationCode ? `· Reserva ${i.reservationCode}` : ''}</div>
              </div>
              <span className="badge">{i.status}</span>
            </div>
            <p style={{ margin: '8px 0' }}>{i.detail}</p>
            <div className="field"><label>Notas internas</label>
              <textarea rows={2} value={notes[i.id] ?? i.adminNotes ?? ''} onChange={(e) => setNotes({ ...notes, [i.id]: e.target.value })} />
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <select id={`incident-status-${i.id}`} defaultValue={i.status}>
                {INCIDENT_STATUS.map((s) => <option key={s}>{s}</option>)}
              </select>
              <button className="btn small" onClick={() => saveIncident(i, (document.getElementById(`incident-status-${i.id}`) as HTMLSelectElement).value)}>Guardar seguimiento</button>
            </div>
          </article>
        ))}
        {incidents.length === 0 && <p className="muted">Sin incidentes registrados.</p>}
      </div>

      <div className="card">
        <h3>Consultas de tours internacionales ({tours.length})</h3>
        <table>
          <thead><tr><th>Codigo</th><th>Pasajero</th><th>Pais / origen</th><th>Llegada / viajeros</th><th>Paquete</th><th>Estado</th></tr></thead>
          <tbody>
            {tours.map((t) => (
              <tr key={t.id}>
                <td className="mono">{t.code}<div className="muted">{peruDateTime(t.createdAt)}</div></td>
                <td>{t.name}<div className="muted">{t.email} · {t.phone || '-'}</div></td>
                <td>{t.country}<div className="muted">{t.origin} ({t.region})</div></td>
                <td>{t.arrival}<div className="muted">{t.travellers} viajero(s)</div></td>
                <td>{t.packageLabel}</td>
                <td>
                  <select id={`tour-status-${t.id}`} defaultValue={t.status} onChange={(e) => saveTour(t, e.target.value)}>
                    {TOUR_STATUS.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </td>
              </tr>
            ))}
            {tours.length === 0 && <tr><td colSpan={6} className="muted">Sin consultas de tours.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="muted">Operador: {user.name} ({user.role})</p>
    </div>
  );
}
