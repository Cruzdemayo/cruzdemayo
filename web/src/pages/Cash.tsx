import { useEffect, useState } from 'react';
import { api, money, peruDateTime, printDoc, todayPeru, type User } from '../api';

export default function Cash({ user }: { user: User }) {
  const [date, setDate] = useState(todayPeru());
  const [summary, setSummary] = useState<any>(null);
  const [sales, setSales] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try {
      const [s, list] = await Promise.all([api(`/cash/summary?date=${date}`), api(`/sales?date=${date}`)]);
      setSummary(s); setSales(list);
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, [date]);

  async function voidSale(id: number) {
    if (!confirm('Anular esta venta y liberar sus asientos?')) return;
    setError(''); setMsg('');
    try {
      await api(`/sales/${id}/void`, { method: 'POST', body: {} });
      setMsg(`Venta ${id} anulada.`);
      await load();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div>
      <h2>Caja y ventas</h2>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}
      <div className="card">
        <div className="row">
          <div className="field"><label>Fecha (hora Peru)</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
        </div>
      </div>
      {summary && (
        <div className="stats">
          <div className="stat"><div className="label">Total recaudado</div><div className="value">{money(summary.total)}</div></div>
          <div className="stat"><div className="label">Ventas pagadas</div><div className="value">{summary.salesCount}</div></div>
          <div className="stat"><div className="label">Ventas anuladas</div><div className="value bad">{summary.voidedCount}</div></div>
          {Object.entries(summary.byMethod).map(([m, v]: any) => (
            <div className="stat" key={m}><div className="label">Por {m} ({v.count})</div><div className="value" style={{ fontSize: 18 }}>{money(v.total)}</div></div>
          ))}
        </div>
      )}
      <div className="card">
        <h3>Ventas del dia ({sales.length})</h3>
        <table>
          <thead><tr><th>Venta</th><th>Hora</th><th>Viaje</th><th>Pasajeros</th><th>Pago</th><th>Total</th><th>Estado</th><th></th></tr></thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s.id}>
                <td className="mono">{s.number}</td>
                <td>{peruDateTime(s.createdAt)}</td>
                <td>{s.trip?.code}<div className="muted">{s.trip?.route?.name}</div></td>
                <td>
                  {s.tickets.map((t: any) => <div key={t.id}>{t.seatNumber} · {t.passengerName} ({t.originName} → {t.destinationName}) {t.status !== 'CONFIRMADO' && <span className="badge bad">{t.status}</span>}</div>)}
                </td>
                <td>{s.payments.map((p: any) => `${p.method}${p.reference ? ` (${p.reference})` : ''}`).join(', ')}</td>
                <td>{money(s.total)}</td>
                <td><span className={`badge ${s.status === 'PAGADO' ? 'ok' : s.status === 'RESERVADO' ? 'warn' : 'bad'}`}>{s.status}</span></td>
                <td>
                  {s.tickets.filter((t: any) => ['CONFIRMADO', 'RESERVADO'].includes(t.status)).map((t: any) => (
                    <button key={t.id} className="btn small ghost" style={{ marginRight: 4 }} onClick={() => printDoc(`/tickets/${t.code}/print`)}>{t.status === 'RESERVADO' ? 'Constancia' : 'Boleto'}</button>
                  ))}
                  {user.role === 'GERENCIA' && s.status === 'PAGADO' && <button className="btn small secondary" onClick={() => voidSale(s.id)}>Anular</button>}
                </td>
              </tr>
            ))}
            {sales.length === 0 && <tr><td colSpan={8} className="muted">Sin ventas registradas en esta fecha.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
