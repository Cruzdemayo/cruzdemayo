import { useEffect, useState } from 'react';
import { api, peruDateTime, type User } from '../api';

function frameBadge(status: string) {
  if (status === 'ACEPTADA') return 'ok';
  if (status === 'RECHAZADA') return 'bad';
  if (status === 'ERROR_ENVIO') return 'warn';
  return '';
}

export default function Control({ user }: { user: User }) {
  const [data, setData] = useState<any>(null);
  const [frames, setFrames] = useState<any[]>([]);
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const c = await api('/sutran/control');
      setData(c);
      const f = await api(`/sutran/frames?limit=50${filter ? `&status=${filter}` : ''}`);
      setFrames(f);
    } catch (e: any) { setError(e.message); }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 10000);
    return () => clearInterval(timer);
  }, [filter]);

  async function process() {
    setBusy(true); setError(''); setMsg('');
    try {
      const r = await api('/sutran/process', { method: 'POST', body: {} });
      setMsg(
        r.configured
          ? `Procesadas ${r.processed} tramas: ${r.accepted} aceptadas, ${r.rejected} rechazadas, ${r.retryScheduled} en reintento.`
          : 'Servicio SUTRAN no configurado (SUTRAN_GPS_API_URL / SUTRAN_GPS_TOKEN). Las tramas siguen PENDIENTES y no se envio nada.',
      );
      await load();
    } catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function retry(id: number) {
    setError('');
    try {
      await api(`/sutran/frames/${id}/retry`, { method: 'POST', body: {} });
      setMsg(`Trama ${id} devuelta a la cola de envio.`);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  if (!data) return error ? <div className="error">{error}</div> : <p className="muted">Cargando centro de control...</p>;
  const c = data.counts;

  return (
    <div>
      <div className="flex" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <h2 style={{ margin: 0 }}>Centro de Control SUTRAN</h2>
        <div className="flex">
          <span className="muted">Actualizado: {peruDateTime(data.generatedAt)} (hora Peru) · se refresca cada 10 s</span>
          <button className="btn secondary" onClick={process} disabled={busy}>{busy ? 'Procesando...' : 'Procesar tramas pendientes'}</button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="stats">
        <div className="stat"><div className="label">Vehiculos registrados</div><div className="value">{c.vehiclesRegistered}</div></div>
        <div className="stat"><div className="label">Vehiculos en circulacion</div><div className="value">{c.vehiclesInCirculation}</div></div>
        <div className="stat"><div className="label">Vehiculos sin senal</div><div className="value bad">{c.vehiclesNoSignal}</div></div>
        <div className="stat"><div className="label">Vehiculos transmitiendo</div><div className="value ok">{c.vehiclesTransmitting}</div></div>
        <div className="stat"><div className="label">Transmisiones aceptadas</div><div className="value ok">{c.accepted}</div></div>
        <div className="stat"><div className="label">Transmisiones rechazadas</div><div className="value bad">{c.rejected}</div></div>
        <div className="stat"><div className="label">Tramas pendientes</div><div className="value warn">{c.pending}</div></div>
        <div className="stat"><div className="label">Tramas en reintento</div><div className="value warn">{c.retrying}</div></div>
      </div>

      <div className="card">
        <div className="flex" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ margin: 0 }}>Ultima confirmacion oficial</h3>
            {data.lastConfirmation ? (
              <p className="muted" style={{ margin: '4px 0 0' }}>
                Trama #{data.lastConfirmation.frameId} · placa {data.lastConfirmation.plate} · {peruDateTime(data.lastConfirmation.acceptedAt)} · referencia {data.lastConfirmation.sutranRef || '-'}
              </p>
            ) : (
              <p className="muted" style={{ margin: '4px 0 0' }}>Aun no hay tramas confirmadas por SUTRAN. Una trama solo pasa a ACEPTADA con confirmacion explicita del servicio.</p>
            )}
          </div>
          <div>
            <h3 style={{ margin: 0 }}>Estado de servicios externos</h3>
            <div className="flex" style={{ marginTop: 4 }}>
              <span className={`badge ${data.services.sutranGps.configured ? 'ok' : 'warn'}`}>SUTRAN GPS: {data.services.sutranGps.configured ? 'configurado' : 'no configurado'}</span>
              <span className={`badge ${data.services.mtcHre.configured ? 'ok' : 'warn'}`}>MTC HRE: {data.services.mtcHre.configured ? 'configurado' : 'no configurado'}</span>
              <span className={`badge ${data.services.mtcManifest.configured ? 'ok' : 'warn'}`}>MTC Manifiesto: {data.services.mtcManifest.configured ? 'configurado' : 'no configurado'}</span>
              <span className={`badge ${data.services.ingestion.configured ? 'ok' : 'warn'}`}>Ingesta GPS: {data.services.ingestion.configured ? 'configurada' : 'no configurada'}</span>
            </div>
            {(data.services.lastSutranOperation || data.services.lastMtcOperation) && (
              <p className="muted" style={{ margin: '6px 0 0' }}>
                {data.services.lastSutranOperation && <>Ultima operacion SUTRAN: {data.services.lastSutranOperation.status} {data.services.lastSutranOperation.httpStatus ? `(HTTP ${data.services.lastSutranOperation.httpStatus})` : ''} · {peruDateTime(data.services.lastSutranOperation.createdAt)}. </>}
                {data.services.lastMtcOperation && <>Ultima operacion MTC: {data.services.lastMtcOperation.service} {data.services.lastMtcOperation.status} · {peruDateTime(data.services.lastMtcOperation.createdAt)}</>}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="card">
        <h3>Vehiculos y GPS ({data.activeTrips.length} viajes en curso o abordando)</h3>
        <table>
          <thead><tr><th>Placa</th><th>Dispositivo</th><th>Estado GPS</th><th>Ultima posicion</th><th>Velocidad</th><th>Evento</th><th>Ultima senal</th><th>Viaje activo</th></tr></thead>
          <tbody>
            {data.vehicles.map((v: any) => (
              <tr key={v.id}>
                <td><b>{v.plate}</b></td>
                <td className="mono">{v.gpsDeviceId || '-'}</td>
                <td><span className={`badge ${v.state === 'SIN_SENAL' ? 'bad' : v.state === 'DEMORADO' ? 'warn' : 'ok'}`}>{v.state}</span></td>
                <td className="mono">{v.lastLat != null ? `${v.lastLat.toFixed(5)}, ${v.lastLng.toFixed(5)}` : '-'}</td>
                <td>{v.lastSpeedKmh != null ? `${Math.round(v.lastSpeedKmh)} km/h` : '-'}</td>
                <td>{v.lastEvent || '-'}</td>
                <td>{v.lastGpsAt ? `${peruDateTime(v.lastGpsAt)} (hace ${v.ageSec}s)` : 'nunca'}</td>
                <td>{data.activeTrips.filter((t: any) => t.plate === v.plate).map((t: any) => `${t.route} [${t.status}]`).join(', ') || '-'}</td>
              </tr>
            ))}
            {data.vehicles.length === 0 && <tr><td colSpan={8} className="muted">No hay vehiculos registrados.</td></tr>}
          </tbody>
        </table>
      </div>

      {data.alerts.length > 0 && (
        <div className="card">
          <h3>Alertas de velocidad y eventos (ultimas 24 h)</h3>
          <table>
            <thead><tr><th>Trama</th><th>Placa</th><th>Evento</th><th>Velocidad</th><th>Hora dispositivo</th><th>Estado SUTRAN</th></tr></thead>
            <tbody>
              {data.alerts.map((a: any) => (
                <tr key={a.id}>
                  <td>#{a.id}</td><td>{a.plate}</td>
                  <td><span className={`badge ${a.event === 'BP' ? 'bad' : 'warn'}`}>{a.event === 'EX' ? 'Exceso de velocidad' : a.event === 'BP' ? 'Boton de panico' : a.event}</span></td>
                  <td>{Math.round(a.speedKmh)} km/h</td>
                  <td>{a.deviceTime.replace('T', ' ').slice(0, 19)}</td>
                  <td><span className={`badge ${frameBadge(a.status)}`}>{a.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card">
        <div className="flex" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>Tramas GPS</h3>
          <div className="flex">
            <label className="muted">Estado:</label>
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Todas</option>
              {['PENDIENTE', 'ERROR_ENVIO', 'ACEPTADA', 'RECHAZADA'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
        <table>
          <thead><tr><th>#</th><th>Placa</th><th>Fecha dispositivo (Peru)</th><th>Posicion</th><th>Vel.</th><th>Evento</th><th>Estado</th><th>Intentos</th><th>Respuesta SUTRAN</th><th></th></tr></thead>
          <tbody>
            {frames.map((f) => (
              <tr key={f.id}>
                <td>#{f.id}</td>
                <td>{f.plate}</td>
                <td>{f.deviceTime.replace('T', ' ').slice(0, 19)}</td>
                <td className="mono">{f.lat.toFixed(5)}, {f.lng.toFixed(5)}</td>
                <td>{Math.round(f.speedKmh)}</td>
                <td>{f.event}</td>
                <td><span className={`badge ${frameBadge(f.status)}`}>{f.status}</span></td>
                <td>{f.attempts}</td>
                <td>
                  {f.sutranCode ? <span className="mono">{f.sutranCode}</span> : '-'}
                  {f.sutranMessage && <div className="muted">{f.sutranMessage}</div>}
                  {f.acceptedAt && <div className="muted">Aceptada {peruDateTime(f.acceptedAt)}</div>}
                </td>
                <td>{f.status === 'RECHAZADA' || f.status === 'ERROR_ENVIO' ? <button className="btn small secondary" onClick={() => retry(f.id)}>Reintentar</button> : null}</td>
              </tr>
            ))}
            {frames.length === 0 && <tr><td colSpan={10} className="muted">Sin tramas registradas.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Registro de comunicaciones (trazabilidad)</h3>
        <table>
          <thead><tr><th>Fecha</th><th>Servicio</th><th>Operacion</th><th>HTTP</th><th>Estado</th><th>Duracion</th><th>Error</th></tr></thead>
          <tbody>
            {data.logs.map((l: any) => (
              <tr key={l.id}>
                <td>{peruDateTime(l.createdAt)}</td>
                <td>{l.service}</td>
                <td>{l.operation}</td>
                <td>{l.httpStatus ?? '-'}</td>
                <td><span className={`badge ${l.status === 'OK' || l.status === 'ACEPTADO' ? 'ok' : l.status === 'ERROR' || l.status === 'RECHAZADO' ? 'bad' : 'warn'}`}>{l.status}</span></td>
                <td>{l.durationMs != null ? `${l.durationMs} ms` : '-'}</td>
                <td>{l.error || '-'}</td>
              </tr>
            ))}
            {data.logs.length === 0 && <tr><td colSpan={7} className="muted">Sin envios registrados.</td></tr>}
          </tbody>
        </table>
        <p className="muted" style={{ marginTop: 8 }}>Operador: {user.name}. Cada operacion guarda fecha, hora, identificador, solicitud, respuesta y estado.</p>
      </div>
    </div>
  );
}
