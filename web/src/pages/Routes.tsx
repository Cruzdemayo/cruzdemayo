import { useEffect, useState } from 'react';
import { api, type User } from '../api';

interface StopRow { destinationId: string; etaMinutes: string; etdMinutes: string; dwellMinutes: string; allowsBoarding: boolean; allowsAlighting: boolean; fareFromOrigin: string }

const newStop = (): StopRow => ({ destinationId: '', etaMinutes: '0', etdMinutes: '0', dwellMinutes: '0', allowsBoarding: true, allowsAlighting: true, fareFromOrigin: '0' });

export default function RoutesPage({ user }: { user: User }) {
  const canEdit = user.role === 'GERENCIA';
  const [routes, setRoutes] = useState<any[]>([]);
  const [destinations, setDestinations] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [form, setForm] = useState({ code: '', name: '', direction: 'IDA', originDestinationId: '', createReturn: true, returnCode: '', returnName: '' });
  const [stops, setStops] = useState<StopRow[]>([newStop(), newStop()]);

  async function load() {
    try {
      const [r, d] = await Promise.all([api(`/routes${canEdit ? '?all=1' : ''}`), api('/destinations')]);
      setRoutes(r);
      setDestinations(d);
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  function setStop(i: number, patch: Partial<StopRow>) {
    setStops((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMsg('');
    const body: any = {
      code: form.code, name: form.name, direction: form.direction, originDestinationId: Number(form.originDestinationId),
      stops: stops.map((s) => ({
        destinationId: Number(s.destinationId), etaMinutes: Number(s.etaMinutes), etdMinutes: Number(s.etdMinutes), dwellMinutes: Number(s.dwellMinutes),
        allowsBoarding: s.allowsBoarding, allowsAlighting: s.allowsAlighting, fareFromOrigin: Number(s.fareFromOrigin),
      })),
      createReturn: form.createReturn,
      returnCode: form.returnCode || undefined,
      returnName: form.returnName || undefined,
    };
    try {
      const res = await api('/routes', { method: 'POST', body });
      setMsg(`Ruta ${res.route.code} creada${res.returnRoute ? ` y ruta de regreso ${res.returnRoute.code}` : ''}.`);
      setForm({ code: '', name: '', direction: 'IDA', originDestinationId: '', createReturn: true, returnCode: '', returnName: '' });
      setStops([newStop(), newStop()]);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  async function toggle(r: any) {
    setError(''); setMsg('');
    try {
      await api(`/routes/${r.id}`, { method: 'PATCH', body: { active: !r.active } });
      await load();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div>
      <h2>Rutas, sentidos y escalas</h2>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      {canEdit && (
        <form className="card" onSubmit={submit}>
          <h3>Crear ruta (ida o regreso) con escalas comerciales</h3>
          <div className="row">
            <div className="field"><label>Codigo</label><input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} required style={{ width: 120 }} placeholder="LIM-ICA" /></div>
            <div className="field"><label>Nombre</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required placeholder="Lima → Ica" /></div>
            <div className="field"><label>Sentido</label>
              <select value={form.direction} onChange={(e) => setForm({ ...form, direction: e.target.value })}>
                <option value="IDA">IDA</option><option value="REGRESO">REGRESO</option>
              </select>
            </div>
            <div className="field"><label>Destino origen</label>
              <select value={form.originDestinationId} onChange={(e) => setForm({ ...form, originDestinationId: e.target.value })} required>
                <option value="">Seleccione...</option>
                {destinations.map((d) => <option key={d.id} value={d.id}>{d.city} ({d.code})</option>)}
              </select>
            </div>
          </div>

          <table style={{ marginTop: 12 }}>
            <thead><tr><th>#</th><th>Destino / escala</th><th>Llegada (min)</th><th>Salida (min)</th><th>Permanencia</th><th>Vende desde</th><th>Vende hacia</th><th>Tarifa acumulada S/</th><th></th></tr></thead>
            <tbody>
              {stops.map((s, i) => (
                <tr key={i}>
                  <td>{i + 1}</td>
                  <td>
                    <select value={s.destinationId} onChange={(e) => { setStop(i, { destinationId: e.target.value }); if (i === 0) setForm((f) => ({ ...f, originDestinationId: e.target.value })); }} required>
                      <option value="">Seleccione...</option>
                      {destinations.map((d) => <option key={d.id} value={d.id}>{d.city} ({d.code})</option>)}
                    </select>
                  </td>
                  <td><input type="number" min={0} value={s.etaMinutes} onChange={(e) => setStop(i, { etaMinutes: e.target.value })} style={{ width: 75 }} required /></td>
                  <td><input type="number" min={0} value={s.etdMinutes} onChange={(e) => setStop(i, { etdMinutes: e.target.value })} style={{ width: 75 }} required /></td>
                  <td><input type="number" min={0} value={s.dwellMinutes} onChange={(e) => setStop(i, { dwellMinutes: e.target.value })} style={{ width: 75 }} /></td>
                  <td><input type="checkbox" checked={s.allowsBoarding} onChange={(e) => setStop(i, { allowsBoarding: e.target.checked })} /></td>
                  <td><input type="checkbox" checked={s.allowsAlighting} onChange={(e) => setStop(i, { allowsAlighting: e.target.checked })} /></td>
                  <td><input type="number" min={0} step="0.01" value={s.fareFromOrigin} onChange={(e) => setStop(i, { fareFromOrigin: e.target.value })} style={{ width: 90 }} required /></td>
                  <td>{i >= 2 && <button type="button" className="btn small ghost" onClick={() => setStops(stops.filter((_, idx) => idx !== i))}>Quitar</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ marginTop: 8 }}>
            <button type="button" className="btn secondary small" onClick={() => setStops([...stops, newStop()])}>+ Agregar escala</button>
            <span className="muted">Los minutos se cuentan desde la salida. La tarifa del tramo = tarifa acumulada de llegada - tarifa acumulada de origen.</span>
          </div>

          <div className="row" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--line)' }}>
            <label className="flex"><input type="checkbox" checked={form.createReturn} onChange={(e) => setForm({ ...form, createReturn: e.target.checked })} /> Crear tambien la ruta de regreso con las escalas invertidas</label>
            {form.createReturn && (
              <>
                <div className="field"><label>Codigo regreso (opcional)</label><input value={form.returnCode} onChange={(e) => setForm({ ...form, returnCode: e.target.value })} placeholder="auto: CODIGO-R" style={{ width: 150 }} /></div>
                <div className="field"><label>Nombre regreso (opcional)</label><input value={form.returnName} onChange={(e) => setForm({ ...form, returnName: e.target.value })} style={{ width: 220 }} /></div>
              </>
            )}
          </div>
          <div style={{ marginTop: 12 }}><button className="btn">Crear ruta</button></div>
        </form>
      )}

      <div className="card">
        <h3>Rutas registradas ({routes.length})</h3>
        <table>
          <thead><tr><th>Codigo</th><th>Ruta</th><th>Sentido</th><th>Escalas</th><th>Tarifa total</th><th>Viajes</th><th>Estado</th>{canEdit && <th></th>}</tr></thead>
          <tbody>
            {routes.map((r) => (
              <tr key={r.id}>
                <td className="mono">{r.code}</td>
                <td><b>{r.name}</b></td>
                <td><span className={`badge ${r.direction === 'IDA' ? 'info' : 'warn'}`}>{r.direction}</span></td>
                <td>
                  {r.stops.map((s: any) => (
                    <div key={s.id} className="muted">
                      {s.stopOrder}. {s.destination.city} · llega {s.etaMinutes}' / sale {s.etdMinutes}' · S/ {s.fareFromOrigin.toFixed(2)}
                      {!s.allowsBoarding && ' · no vende desde aqui'}
                      {!s.allowsAlighting && ' · no vende hacia aqui'}
                    </div>
                  ))}
                </td>
                <td>{r.stops.length ? `S/ ${r.stops[r.stops.length - 1].fareFromOrigin.toFixed(2)}` : '-'}</td>
                <td>{r._count?.trips ?? '-'}</td>
                <td>{r.active ? <span className="badge ok">ACTIVA</span> : <span className="badge">INACTIVA</span>}</td>
                {canEdit && <td><button className="btn small ghost" onClick={() => toggle(r)}>{r.active ? 'Desactivar' : 'Activar'}</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
