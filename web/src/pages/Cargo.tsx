import { useEffect, useState } from 'react';
import { api, money, peruDateTime, type User } from '../api';

const EMPTY = { senderName: '', senderDoc: '', receiverName: '', receiverDoc: '', originDestinationId: '', destinationDestinationId: '', tripId: '', description: '', weightKg: '', declaredValue: '0', freight: '' };

export default function Cargo({ user }: { user: User }) {
  const canRegister = ['GERENCIA', 'BOLETERIA', 'CAJA'].includes(user.role);
  const canMove = ['GERENCIA', 'DESPACHO_GPS', 'BOLETERIA'].includes(user.role);
  const [list, setList] = useState<any[]>([]);
  const [destinations, setDestinations] = useState<any[]>([]);
  const [trips, setTrips] = useState<any[]>([]);
  const [form, setForm] = useState<any>(EMPTY);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    try {
      const [s, d, t] = await Promise.all([api('/shipments'), api('/destinations'), api('/trips')]);
      setList(s); setDestinations(d); setTrips(t.filter((x: any) => !['FINALIZADO', 'CANCELADO'].includes(x.status)));
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMsg('');
    try {
      const res = await api('/shipments', {
        method: 'POST',
        body: {
          senderName: form.senderName, senderDoc: form.senderDoc || null, receiverName: form.receiverName, receiverDoc: form.receiverDoc || null,
          originDestinationId: Number(form.originDestinationId), destinationDestinationId: Number(form.destinationDestinationId),
          tripId: form.tripId ? Number(form.tripId) : null, description: form.description, weightKg: Number(form.weightKg),
          declaredValue: Number(form.declaredValue || 0), freight: Number(form.freight),
        },
      });
      setMsg(`Envio registrado con codigo ${res.trackingCode}`);
      setForm(EMPTY);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  async function move(id: number, status: string) {
    setError(''); setMsg('');
    try {
      await api(`/shipments/${id}`, { method: 'PATCH', body: { status } });
      await load();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div>
      <h2>CRUZ DE MAYO CARGO</h2>
      <p className="muted">Modulo de mercaderias y encomiendas. Comparte usuarios, destinos, viajes, vehiculos y seguridad con el ERP principal.</p>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      {canRegister && (
        <form className="card" onSubmit={save}>
          <h3>Registrar envio</h3>
          <div className="row">
            <div className="field"><label>Remitente</label><input value={form.senderName} onChange={(e) => setForm({ ...form, senderName: e.target.value })} required /></div>
            <div className="field"><label>Doc. remitente</label><input value={form.senderDoc} onChange={(e) => setForm({ ...form, senderDoc: e.target.value })} style={{ width: 110 }} /></div>
            <div className="field"><label>Destinatario</label><input value={form.receiverName} onChange={(e) => setForm({ ...form, receiverName: e.target.value })} required /></div>
            <div className="field"><label>Doc. destinatario</label><input value={form.receiverDoc} onChange={(e) => setForm({ ...form, receiverDoc: e.target.value })} style={{ width: 110 }} /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="field"><label>Origen</label>
              <select value={form.originDestinationId} onChange={(e) => setForm({ ...form, originDestinationId: e.target.value })} required>
                <option value="">Seleccione...</option>{destinations.map((d) => <option key={d.id} value={d.id}>{d.city}</option>)}
              </select>
            </div>
            <div className="field"><label>Destino</label>
              <select value={form.destinationDestinationId} onChange={(e) => setForm({ ...form, destinationDestinationId: e.target.value })} required>
                <option value="">Seleccione...</option>{destinations.map((d) => <option key={d.id} value={d.id}>{d.city}</option>)}
              </select>
            </div>
            <div className="field"><label>Viaje (opcional)</label>
              <select value={form.tripId} onChange={(e) => setForm({ ...form, tripId: e.target.value })}>
                <option value="">(sin viaje)</option>
                {trips.map((t) => <option key={t.id} value={t.id}>{t.code} · {t.route.name} · {peruDateTime(t.departureAt)}</option>)}
              </select>
            </div>
            <div className="field"><label>Descripcion</label><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required style={{ width: 200 }} /></div>
            <div className="field"><label>Peso kg</label><input type="number" step="0.1" value={form.weightKg} onChange={(e) => setForm({ ...form, weightKg: e.target.value })} required style={{ width: 80 }} /></div>
            <div className="field"><label>Valor declarado</label><input type="number" step="0.01" value={form.declaredValue} onChange={(e) => setForm({ ...form, declaredValue: e.target.value })} style={{ width: 100 }} /></div>
            <div className="field"><label>Flete S/</label><input type="number" step="0.01" value={form.freight} onChange={(e) => setForm({ ...form, freight: e.target.value })} required style={{ width: 90 }} /></div>
            <button className="btn">Registrar</button>
          </div>
        </form>
      )}

      <div className="card">
        <h3>Envios ({list.length})</h3>
        <table>
          <thead><tr><th>Codigo</th><th>Remitente</th><th>Destinatario</th><th>Tramo</th><th>Carga</th><th>Viaje</th><th>Flete</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            {list.map((s) => (
              <tr key={s.id}>
                <td className="mono">{s.trackingCode}</td>
                <td>{s.senderName}</td>
                <td>{s.receiverName}</td>
                <td>{s.originDestination.city} → {s.destinationDestination.city}</td>
                <td>{s.description}<div className="muted">{s.weightKg} kg</div></td>
                <td>{s.trip?.code || '-'}</td>
                <td>{money(s.freight)}</td>
                <td><span className={`badge ${s.status === 'ENTREGADO' ? 'ok' : s.status === 'CANCELADO' ? 'bad' : s.status === 'EN_TRANSITO' ? 'warn' : ''}`}>{s.status}</span></td>
                <td>
                  {canMove && s.status === 'REGISTRADO' && <button className="btn small secondary" onClick={() => move(s.id, 'EN_TRANSITO')}>Despachar</button>}{' '}
                  {canMove && s.status === 'EN_TRANSITO' && <button className="btn small" onClick={() => move(s.id, 'ENTREGADO')}>Entregar</button>}{' '}
                  {user.role === 'GERENCIA' && ['REGISTRADO', 'EN_TRANSITO'].includes(s.status) && <button className="btn small ghost" onClick={() => move(s.id, 'CANCELADO')}>Cancelar</button>}
                </td>
              </tr>
            ))}
            {list.length === 0 && <tr><td colSpan={9} className="muted">Sin envios registrados.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
