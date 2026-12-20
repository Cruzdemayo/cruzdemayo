import { useEffect, useState } from 'react';
import { api, type User } from '../api';

const EMPTY = { code: '', city: '', department: '', province: '', district: '', terminalAddress: '', terminalId: '', lat: '', lng: '', notes: '' };

export default function Destinations({ user }: { user: User }) {
  const canEdit = user.role === 'GERENCIA';
  const [list, setList] = useState<any[]>([]);
  const [terminals, setTerminals] = useState<any[]>([]);
  const [form, setForm] = useState<any>(EMPTY);
  const [editId, setEditId] = useState<number | null>(null);
  const [termForm, setTermForm] = useState({ code: '', name: '', city: '', address: '' });
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    try {
      const [d, t] = await Promise.all([api(`/destinations${canEdit ? '?all=1' : ''}`), api('/terminals')]);
      setList(d);
      setTerminals(t);
    } catch (e: any) {
      setError(e.message);
    }
  }
  useEffect(() => { load(); }, []);

  function set(k: string, v: any) { setForm((f: any) => ({ ...f, [k]: v })); }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(''); setMsg('');
    const body: any = {
      code: form.code, city: form.city, department: form.department, province: form.province, district: form.district,
      terminalAddress: form.terminalAddress || null, terminalId: form.terminalId ? Number(form.terminalId) : null,
      lat: form.lat === '' ? null : Number(form.lat), lng: form.lng === '' ? null : Number(form.lng), notes: form.notes || null,
    };
    try {
      if (editId) await api(`/destinations/${editId}`, { method: 'PATCH', body });
      else await api('/destinations', { method: 'POST', body });
      setForm(EMPTY); setEditId(null); setMsg('Destino guardado. Ya esta disponible para nuevas rutas sin publicar el sistema.');
      await load();
    } catch (e: any) { setError(e.message); }
  }

  async function toggle(d: any) {
    setError('');
    try {
      await api(`/destinations/${d.id}`, { method: 'PATCH', body: { active: !d.active } });
      await load();
    } catch (e: any) { setError(e.message); }
  }

  function edit(d: any) {
    setEditId(d.id);
    setForm({
      code: d.code, city: d.city, department: d.department, province: d.province, district: d.district,
      terminalAddress: d.terminalAddress ?? '', terminalId: d.terminalId ? String(d.terminalId) : '',
      lat: d.lat ?? '', lng: d.lng ?? '', notes: d.notes ?? '',
    });
  }

  async function saveTerminal(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMsg('');
    try {
      await api('/terminals', { method: 'POST', body: { ...termForm, address: termForm.address || null } });
      setTermForm({ code: '', name: '', city: '', address: '' });
      setMsg('Terminal registrado');
      await load();
    } catch (e: any) { setError(e.message); }
  }

  return (
    <div>
      <h2>Destinos y terminales</h2>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      {canEdit && (
        <form className="card" onSubmit={save}>
          <h3>{editId ? 'Editar destino' : 'Registrar nuevo destino'}</h3>
          <div className="row">
            <div className="field"><label>Codigo interno</label><input value={form.code} onChange={(e) => set('code', e.target.value)} required style={{ width: 110 }} /></div>
            <div className="field"><label>Ciudad / localidad</label><input value={form.city} onChange={(e) => set('city', e.target.value)} required /></div>
            <div className="field"><label>Departamento</label><input value={form.department} onChange={(e) => set('department', e.target.value)} required /></div>
            <div className="field"><label>Provincia</label><input value={form.province} onChange={(e) => set('province', e.target.value)} required /></div>
            <div className="field"><label>Distrito</label><input value={form.district} onChange={(e) => set('district', e.target.value)} required /></div>
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="field"><label>Direccion del terminal</label><input value={form.terminalAddress} onChange={(e) => set('terminalAddress', e.target.value)} style={{ width: 240 }} /></div>
            <div className="field"><label>Terminal asociado</label>
              <select value={form.terminalId} onChange={(e) => set('terminalId', e.target.value)}>
                <option value="">(sin terminal)</option>
                {terminals.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.code})</option>)}
              </select>
            </div>
            <div className="field"><label>Latitud GPS</label><input type="number" step="any" value={form.lat} onChange={(e) => set('lat', e.target.value)} style={{ width: 120 }} /></div>
            <div className="field"><label>Longitud GPS</label><input type="number" step="any" value={form.lng} onChange={(e) => set('lng', e.target.value)} style={{ width: 120 }} /></div>
            <div className="field"><label>Observaciones</label><input value={form.notes} onChange={(e) => set('notes', e.target.value)} style={{ width: 200 }} /></div>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn">{editId ? 'Guardar cambios' : 'Registrar destino'}</button>
            {editId && <button type="button" className="btn ghost" onClick={() => { setEditId(null); setForm(EMPTY); }}>Cancelar</button>}
          </div>
        </form>
      )}

      <div className="card">
        <h3>Destinos registrados ({list.length})</h3>
        <table>
          <thead><tr><th>Codigo</th><th>Ciudad</th><th>Ubicacion</th><th>Terminal</th><th>GPS</th><th>Estado</th>{canEdit && <th></th>}</tr></thead>
          <tbody>
            {list.map((d) => (
              <tr key={d.id}>
                <td className="mono">{d.code}</td>
                <td><b>{d.city}</b><div className="muted">{d.district}, {d.province}, {d.department}</div></td>
                <td>{d.terminalAddress || '-'}</td>
                <td>{d.terminal?.name || '-'}</td>
                <td className="mono">{d.lat != null ? `${d.lat}, ${d.lng}` : '-'}</td>
                <td>{d.active ? <span className="badge ok">ACTIVO</span> : <span className="badge">INACTIVO</span>}</td>
                {canEdit && (
                  <td>
                    <button className="btn small secondary" onClick={() => edit(d)}>Editar</button>{' '}
                    <button className="btn small ghost" onClick={() => toggle(d)}>{d.active ? 'Desactivar' : 'Activar'}</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="split">
        <div className="card">
          <h3>Terminales</h3>
          <table>
            <thead><tr><th>Codigo</th><th>Nombre</th><th>Ciudad</th><th>Direccion</th></tr></thead>
            <tbody>
              {terminals.map((t) => (
                <tr key={t.id}><td className="mono">{t.code}</td><td>{t.name}</td><td>{t.city}</td><td>{t.address || '-'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        {canEdit && (
          <form className="card" onSubmit={saveTerminal}>
            <h3>Registrar terminal</h3>
            <div className="row">
              <div className="field"><label>Codigo</label><input value={termForm.code} onChange={(e) => setTermForm({ ...termForm, code: e.target.value })} required style={{ width: 100 }} /></div>
              <div className="field"><label>Nombre</label><input value={termForm.name} onChange={(e) => setTermForm({ ...termForm, name: e.target.value })} required /></div>
              <div className="field"><label>Ciudad</label><input value={termForm.city} onChange={(e) => setTermForm({ ...termForm, city: e.target.value })} required style={{ width: 120 }} /></div>
              <div className="field"><label>Direccion</label><input value={termForm.address} onChange={(e) => setTermForm({ ...termForm, address: e.target.value })} /></div>
              <button className="btn">Agregar</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
