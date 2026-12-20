import { useEffect, useState } from 'react';
import { api, money, peruDateTime, printDoc, type User } from '../api';

export default function WebSales({ user }: { user: User }) {
  const [sales, setSales] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [methods, setMethods] = useState<Record<number, string>>({});
  const [refs, setRefs] = useState<Record<number, string>>({});
  const [filter, setFilter] = useState('RESERVADO');

  async function load() {
    setError('');
    try {
      const query = filter ? `?channel=WEB&status=${filter}` : '?channel=WEB';
      setSales(await api(`/sales${query}`));
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, [filter]);

  async function confirmSale(s: any) {
    setError(''); setMsg('');
    try {
      const r = await api(`/sales/${s.id}/confirm`, { method: 'POST', body: { method: methods[s.id] || 'EFECTIVO', reference: refs[s.id] || null } });
      setMsg(`Reserva ${r.number} confirmada como PAGADA. Boletos validados: ${r.tickets.map((t: any) => t.code).join(', ')}.`);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  async function cancelSale(s: any) {
    if (!confirm(`Cancelar la reserva ${s.number} y liberar sus asientos?`)) return;
    setError(''); setMsg('');
    try {
      await api(`/sales/${s.id}/cancel`, { method: 'POST', body: {} });
      setMsg(`Reserva ${s.number} cancelada. Asientos liberados.`);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div>
      <h2>Reservas web</h2>
      <p className="muted">Reservas creadas por pasajeros en la web publica. Confirme el pago al recibirlo en agencia para validar los boletos; mientras tanto los asientos quedan bloqueados.</p>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      <div className="card">
        <div className="row">
          <div className="field"><label>Estado</label>
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="RESERVADO">Pendientes de pago</option>
              <option value="PAGADO">Pagadas</option>
              <option value="ANULADO">Anuladas</option>
              <option value="">Todas las reservas web</option>
            </select>
          </div>
          <button className="btn secondary small" onClick={load}>Actualizar</button>
          <span className="muted">Operador: {user.name}</span>
        </div>
      </div>

      <div className="card">
        <h3>Reservas web ({sales.length})</h3>
        <table>
          <thead><tr><th>Reserva</th><th>Pasajero</th><th>Viaje</th><th>Asientos</th><th>Total</th><th>Estado</th><th>Acciones</th></tr></thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s.id}>
                <td className="mono">{s.number}<div className="muted">{peruDateTime(s.createdAt)}</div></td>
                <td>{s.buyerName || '-'}<div className="muted">{s.buyerDoc || ''}</div></td>
                <td>{s.trip?.route?.name}<div className="muted">{s.trip ? peruDateTime(s.trip.departureAt) : ''} · {s.trip?.vehicle?.plate || 'sin bus'}</div></td>
                <td>
                  {s.tickets.map((t: any) => (
                    <div key={t.id}>{t.seatNumber} · {t.passengerName} <span className="muted">({t.originName} → {t.destinationName})</span>
                      <button className="btn small ghost" style={{ marginLeft: 4 }} onClick={() => printDoc(`/tickets/${t.code}/print`)}>{t.code}</button>
                    </div>
                  ))}
                </td>
                <td>{money(s.total)}</td>
                <td><span className={`badge ${s.status === 'PAGADO' ? 'ok' : s.status === 'RESERVADO' ? 'warn' : 'bad'}`}>{s.status}</span></td>
                <td>
                  {s.status === 'RESERVADO' && (
                    <div className="flex" style={{ gap: 4 }}>
                      <select value={methods[s.id] || 'EFECTIVO'} onChange={(e) => setMethods({ ...methods, [s.id]: e.target.value })}>
                        {['EFECTIVO', 'TARJETA', 'YAPE', 'PLIN', 'TRANSFERENCIA'].map((m) => <option key={m}>{m}</option>)}
                      </select>
                      <input placeholder="Referencia" value={refs[s.id] || ''} onChange={(e) => setRefs({ ...refs, [s.id]: e.target.value })} style={{ width: 100 }} />
                      <button className="btn small" onClick={() => confirmSale(s)}>Confirmar pago</button>
                      <button className="btn small ghost" onClick={() => cancelSale(s)}>Cancelar</button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
            {sales.length === 0 && <tr><td colSpan={7} className="muted">Sin reservas web en este estado.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
