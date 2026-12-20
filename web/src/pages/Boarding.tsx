import { useEffect, useState } from 'react';
import { api, peruDateTime, printDoc, todayPeru, type User } from '../api';

function badgeClass(status: string, boardedAt?: string | null) {
  if (status === 'ABORDADO' || (status === 'CONFIRMADO' && boardedAt)) return 'ok';
  if (status === 'ANULADO' || status === 'RESERVADO') return 'warn';
  return 'info';
}

export default function Boarding({ user }: { user: User }) {
  const canManageTrip = user.role === 'GERENCIA' || user.role === 'DESPACHO_GPS';
  const [date, setDate] = useState(todayPeru());
  const [trips, setTrips] = useState<any[]>([]);
  const [tripId, setTripId] = useState('');
  const [data, setData] = useState<any>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadTrips(keepSelection = true) {
    try {
      const list = await api(`/trips?date=${date}`);
      setTrips(list);
      if (!keepSelection || !list.some((t: any) => String(t.id) === tripId)) {
        const first = list.find((t: any) => !['CANCELADO'].includes(t.status));
        setTripId(first ? String(first.id) : '');
        if (!first) setData(null);
      }
    } catch (e: any) { setError(e.message); }
  }

  async function loadBoarding(id = tripId) {
    if (!id) { setData(null); return; }
    try {
      const d = await api(`/trips/${id}/boarding`);
      setData(d);
    } catch (e: any) { setError(e.message); }
  }

  useEffect(() => { loadTrips(false); }, [date]);
  useEffect(() => {
    loadBoarding(tripId);
    if (!tripId) return;
    const timer = setInterval(() => loadBoarding(tripId), 6000);
    return () => clearInterval(timer);
  }, [tripId]);

  async function board(ticketCode: string) {
    setError(''); setMsg(''); setBusy(true);
    try {
      await api(`/tickets/${encodeURIComponent(ticketCode)}/board`, { method: 'POST', body: {} });
      setMsg(`Embarque registrado para el boleto ${ticketCode}.`);
      setCode('');
      await loadBoarding(); await loadTrips();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  async function unboard(ticketCode: string) {
    setError(''); setMsg('');
    try {
      await api(`/tickets/${encodeURIComponent(ticketCode)}/unboard`, { method: 'POST', body: {} });
      setMsg(`Embarque deshecho para el boleto ${ticketCode}.`);
      await loadBoarding();
    } catch (e: any) { setError(e.message); }
  }

  async function changeStatus(status: string) {
    if (!data) return;
    setError(''); setMsg('');
    try {
      await api(`/trips/${data.trip.id}`, { method: 'PATCH', body: { status } });
      setMsg(`Viaje ${data.trip.code}: estado ${status}.`);
      await loadBoarding(); await loadTrips();
    } catch (e: any) { setError(e.message); }
  }

  async function closeTrip() {
    if (!data) return;
    setError(''); setMsg('');
    try {
      const r = await api(`/trips/${data.trip.id}/close`, { method: 'POST', body: {} });
      setMsg(`Viaje cerrado. Boletos: ${r.summary.tickets}. Ingresos: S/ ${Number(r.summary.revenue).toFixed(2)}.`);
      await loadBoarding(); await loadTrips();
    } catch (e: any) { setError(e.message); }
  }

  const s = data?.summary;

  return (
    <div>
      <h2>Salidas y embarques en tiempo real</h2>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <div className="row">
          <div className="field"><label>Fecha (hora Peru)</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field"><label>Viaje del dia</label>
            <select value={tripId} onChange={(e) => setTripId(e.target.value)} style={{ minWidth: 420 }}>
              <option value="">Seleccione un viaje...</option>
              {trips.map((t) => (
                <option key={t.id} value={t.id}>{peruDateTime(t.departureAt)} · {t.route.name} [{t.direction}] · {t.vehicle?.plate || 'sin bus'} · {t.status}</option>
              ))}
            </select>
          </div>
          <button className="btn secondary small" onClick={() => { loadTrips(); loadBoarding(); }}>Actualizar</button>
          <span className="muted">Se actualiza cada 6 s · Operador: {user.name}</span>
        </div>
        {trips.length === 0 && <p className="muted" style={{ marginTop: 8 }}>No hay viajes programados para esta fecha.</p>}
      </div>

      {data && (
        <>
          <div className="stats">
            <div className="stat"><div className="label">Estado del viaje</div><div className="value" style={{ fontSize: 18 }}>{data.trip.status}</div></div>
            <div className="stat"><div className="label">Capacidad</div><div className="value">{s.capacity}</div></div>
            <div className="stat"><div className="label">Boletos pagados</div><div className="value">{s.sold}</div></div>
            <div className="stat"><div className="label">Pasajeros abordados</div><div className="value ok">{s.boarded}</div></div>
            <div className="stat"><div className="label">Por abordar</div><div className="value warn">{s.pendingBoarding}</div></div>
            <div className="stat"><div className="label">Reservas por pagar</div><div className="value bad">{s.pendingPayment}</div></div>
          </div>

          <div className="card">
            <div className="flex" style={{ justifyContent: 'space-between' }}>
              <div>
                <b className="mono">{data.trip.code}</b> · {data.trip.route.name} · {data.trip.originDestination.city} → {data.trip.destinationDestination.city} · Salida {peruDateTime(data.trip.departureAt)} · Bus {data.trip.vehicle?.plate || 'sin asignar'}
              </div>
              <div className="flex">
                {canManageTrip && data.trip.status === 'PROGRAMADO' && <button className="btn small" onClick={() => changeStatus('ABORDANDO')}>Abrir embarque</button>}
                {canManageTrip && ['PROGRAMADO', 'ABORDANDO'].includes(data.trip.status) && <button className="btn small secondary" onClick={() => changeStatus('EN_RUTA')}>Iniciar ruta</button>}
                {canManageTrip && !['FINALIZADO', 'CANCELADO'].includes(data.trip.status) && <button className="btn small ghost" onClick={closeTrip}>Cerrar viaje</button>}
              </div>
            </div>
            <form className="row" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); if (code.trim()) board(code.trim().toUpperCase()); }}>
              <div className="field"><label>Escanear o escribir codigo de boleto (T-...)</label>
                <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="T-20261220-A1B2C3" style={{ width: 240 }} />
              </div>
              <button className="btn" disabled={busy || !code.trim()}>Registrar embarque</button>
              <span className="muted">Solo se permite abordar boletos pagados (CONFIRMADO). Las reservas web pendientes deben confirmarse en "Reservas web".</span>
            </form>
          </div>

          <div className="card">
            <h3>Manifiesto de embarque ({data.tickets.length})</h3>
            <table>
              <thead><tr><th>Asiento</th><th>Pasajero</th><th>Tramo</th><th>Estado</th><th>Embarque</th><th>Acciones</th></tr></thead>
              <tbody>
                {data.tickets.map((t: any) => (
                  <tr key={t.id}>
                    <td><b>{t.seatNumber}</b></td>
                    <td>{t.passengerName}<div className="muted">{t.passengerDoc}</div></td>
                    <td>{t.originName} → {t.destinationName}<div className="muted">S/ {t.fare.toFixed(2)}</div></td>
                    <td>
                      <span className={`badge ${badgeClass(t.status, t.boardedAt)}`}>
                        {t.status === 'RESERVADO' ? 'RESERVA POR PAGAR' : t.boardedAt ? 'ABORDADO' : 'POR ABORDAR'}
                      </span>
                    </td>
                    <td>{t.boardedAt ? peruDateTime(t.boardedAt) : '-'}</td>
                    <td>
                      {t.boardable && <button className="btn small" disabled={busy} onClick={() => board(t.code)}>Abordar</button>}{' '}
                      {t.boardedAt && data.trip.status !== 'FINALIZADO' && <button className="btn small ghost" onClick={() => unboard(t.code)}>Deshacer</button>}{' '}
                      <button className="btn small ghost" onClick={() => printDoc(`/tickets/${t.code}/print`)}>Imprimir</button>
                    </td>
                  </tr>
                ))}
                {data.tickets.length === 0 && <tr><td colSpan={6} className="muted">Sin boletos vendidos para este viaje.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
