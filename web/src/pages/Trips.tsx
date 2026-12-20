import { useEffect, useState } from 'react';
import { api, peruDateTime, printDoc, tomorrowPeru, type User } from '../api';

function badgeClass(status: string) {
  if (['FINALIZADO', 'ACEPTADO', 'EN_RUTA'].includes(status)) return 'ok';
  if (['CANCELADO', 'RECHAZADO'].includes(status)) return 'bad';
  if (['ABORDANDO', 'OBSERVADO', 'ENVIADO'].includes(status)) return 'warn';
  return '';
}


type VehTemplate = 'una' | 'dos_2_2' | 'dos_2_1' | 'custom';
interface VehFormState {
  id: number | null;
  plate: string;
  capacity: string;
  gpsDeviceId: string;
  brand: string;
  model: string;
  template: VehTemplate;
  lowerRows: string;
  lowerCols: string;
  lowerRear: string;
  upperRows: string;
  upperCols: string;
  upperRear: string;
  disabled: string;
}
const EMPTY_VEH: VehFormState = {
  id: null, plate: '', capacity: '40', gpsDeviceId: '', brand: '', model: '',
  template: 'una', lowerRows: '3', lowerCols: '4', lowerRear: '0', upperRows: '12', upperCols: '4', upperRear: '3', disabled: '',
};

interface DeckDef { name: string; rows: number; cols: number; rear: number }

function programFromForm(f: VehFormState): { layout: any; total: number | null; summary: string } {
  const disabled = f.disabled.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
  if (f.template === 'una') {
    const capacity = Number(f.capacity) || 0;
    const layout = disabled.length ? { rows: Math.ceil(capacity / 4), cols: 4, disabled } : null;
    return { layout, total: null, summary: `1 piso · 2+2 · ${capacity} asientos${disabled.length ? ` · bloqueados ${disabled.join(', ')}` : ''}` };
  }
  let decks: DeckDef[];
  if (f.template === 'dos_2_2') decks = [{ name: 'Piso 1', rows: 3, cols: 4, rear: 0 }, { name: 'Piso 2', rows: 12, cols: 4, rear: 3 }];
  else if (f.template === 'dos_2_1') decks = [{ name: 'Piso 1', rows: 3, cols: 4, rear: 0 }, { name: 'Piso 2', rows: 10, cols: 3, rear: 1 }];
  else decks = [
    { name: 'Piso 1', rows: Number(f.lowerRows) || 0, cols: Number(f.lowerCols) || 0, rear: Number(f.lowerRear) || 0 },
    { name: 'Piso 2', rows: Number(f.upperRows) || 0, cols: Number(f.upperCols) || 0, rear: Number(f.upperRear) || 0 },
  ];
  const total = decks.reduce((a, d) => a + d.rows * d.cols + d.rear, 0);
  const summary = `2 pisos · ${decks.map((d) => `${d.rows}×${d.cols}${d.rear ? ` + ${d.rear} traseros` : ''}`).join(' + ')} = ${total} asientos${disabled.length ? ` · bloqueados ${disabled.join(', ')}` : ''}`;
  return { layout: { decks, disabled }, total, summary };
}

function vehicleProgramSummary(v: any): string {
  if (!v.seatLayout) return `1 piso · 2+2 · ${v.capacity} asientos`;
  try {
    const parsed = JSON.parse(v.seatLayout);
    if (parsed && Array.isArray(parsed.decks)) {
      return `2 pisos · ${parsed.decks.map((d: any) => `${d.rows}×${d.cols}${d.rear ? ` + ${d.rear}` : ''}`).join(' + ')} = ${v.capacity} asientos${parsed.disabled?.length ? ` · bloqueados ${parsed.disabled.join(', ')}` : ''}`;
    }
    if (Array.isArray(parsed)) return `1 piso · bloqueados ${parsed.join(', ')}`;
    return `1 piso · ${parsed.cols || 4} columnas${parsed.disabled?.length ? ` · bloqueados ${parsed.disabled.join(', ')}` : ''}`;
  } catch {
    return `1 piso · ${v.capacity} asientos`;
  }
}

export default function Trips({ user }: { user: User }) {
  const canManage = user.role === 'GERENCIA' || user.role === 'DESPACHO_GPS';
  const [date, setDate] = useState(tomorrowPeru());
  const [trips, setTrips] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [routes, setRoutes] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  const [drivers, setDrivers] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const [sched, setSched] = useState({ routeId: '', departureTimes: '08:00', startDate: tomorrowPeru(), endDate: tomorrowPeru(), recurrence: 'DIARIO', daysOfWeek: '', vehicleId: '', driverId: '', secondDriverId: '' });
  const [assign, setAssign] = useState({ vehicleId: '', driverId: '', secondDriverId: '', status: '' });
  const [vehForm, setVehForm] = useState<VehFormState>({ ...EMPTY_VEH });
  const [drvForm, setDrvForm] = useState({ dni: '', name: '', licenseNumber: '' });

  async function loadCatalogs() {
    const [r, v, d] = await Promise.all([api('/routes'), api('/vehicles'), api('/drivers')]);
    setRoutes(r); setVehicles(v); setDrivers(d);
  }
  async function loadTrips() {
    try {
      const t = await api(`/trips?date=${date}`);
      setTrips(t);
    } catch (e: any) { setError(e.message); }
  }
  async function openTrip(id: number) {
    try {
      const t = await api(`/trips/${id}`);
      setSelected(t);
      setAssign({ vehicleId: t.vehicleId ? String(t.vehicleId) : '', driverId: t.driverId ? String(t.driverId) : '', secondDriverId: t.secondDriverId ? String(t.secondDriverId) : '', status: t.status });
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { loadCatalogs().catch((e) => setError(e.message)); }, []);
  useEffect(() => { loadTrips(); }, [date]);

  async function schedule(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMsg('');
    try {
      const body: any = {
        routeId: Number(sched.routeId),
        departureTimes: sched.departureTimes.split(',').map((s) => s.trim()).filter(Boolean),
        startDate: sched.startDate, endDate: sched.endDate, recurrence: sched.recurrence,
        vehicleId: sched.vehicleId ? Number(sched.vehicleId) : null, driverId: sched.driverId ? Number(sched.driverId) : null, secondDriverId: sched.secondDriverId ? Number(sched.secondDriverId) : null,
      };
      if (sched.recurrence === 'SEMANAL' && sched.daysOfWeek.trim()) body.daysOfWeek = sched.daysOfWeek.split(',').map((n) => Number(n.trim()));
      const res = await api('/trips/schedule', { method: 'POST', body });
      setMsg(`Viajes creados: ${res.created}. Omitidos por ya existir: ${res.skipped}.`);
      await loadTrips();
    } catch (e: any) { setError(e.message); }
  }

  async function saveAssign(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMsg('');
    try {
      await api(`/trips/${selected.id}`, {
        method: 'PATCH',
        body: {
          vehicleId: assign.vehicleId ? Number(assign.vehicleId) : null,
          driverId: assign.driverId ? Number(assign.driverId) : null,
          secondDriverId: assign.secondDriverId ? Number(assign.secondDriverId) : null,
          ...(assign.status ? { status: assign.status } : {}),
        },
      });
      setMsg('Viaje actualizado');
      await openTrip(selected.id); await loadTrips();
    } catch (e: any) { setError(e.message); }
  }

  async function docAction(action: 'manifest' | 'hre' | 'send-manifest' | 'send-hre' | 'close') {
    if (!selected) return;
    setError(''); setMsg('');
    try {
      if (action === 'manifest') { await api(`/trips/${selected.id}/manifest`, { method: 'POST', body: {} }); setMsg('Manifiesto generado'); }
      if (action === 'hre') { await api(`/trips/${selected.id}/hre`, { method: 'POST', body: {} }); setMsg('Hoja de ruta generada'); }
      if (action === 'send-manifest' && selected.manifests[0]) {
        const r = await api(`/manifests/${selected.manifests[0].id}/send`, { method: 'POST' });
        setMsg(`Manifiesto: estado oficial ${r.status}${r.officialCode ? ` (${r.officialCode})` : ''}`);
      }
      if (action === 'send-hre' && selected.hreDocs[0]) {
        const r = await api(`/hre/${selected.hreDocs[0].id}/send`, { method: 'POST' });
        setMsg(`Hoja de ruta: estado oficial ${r.status}${r.officialCode ? ` (${r.officialCode})` : ''}`);
      }
      if (action === 'close') {
        const r = await api(`/trips/${selected.id}/close`, { method: 'POST', body: {} });
        setMsg(`Viaje cerrado. Boletos: ${r.summary.tickets}. Ingresos: S/ ${r.summary.revenue.toFixed(2)}.`);
      }
      await openTrip(selected.id); await loadTrips();
    } catch (e: any) { setError(e.message); }
  }

  function applyTemplate(template: VehTemplate) {
    setVehForm((prev) => {
      const next = { ...prev, template };
      if (template === 'dos_2_2') next.capacity = '63';
      if (template === 'dos_2_1') next.capacity = '43';
      if (template === 'custom') next.capacity = String(programFromForm({ ...next, template: 'custom' }).total ?? 0);
      return next;
    });
  }

  function editVehicle(v: any) {
    setError(''); setMsg('');
    const next: VehFormState = { ...EMPTY_VEH, id: v.id, plate: v.plate, capacity: String(v.capacity), gpsDeviceId: v.gpsDeviceId || '', brand: v.brand || '', model: v.model || '' };
    if (v.seatLayout) {
      try {
        const parsed = JSON.parse(v.seatLayout);
        if (parsed && Array.isArray(parsed.decks) && parsed.decks.length) {
          const d0 = parsed.decks[0] || {};
          const d1 = parsed.decks[1] || {};
          next.template = 'custom';
          next.lowerRows = String(d0.rows ?? 3); next.lowerCols = String(d0.cols ?? 4); next.lowerRear = String(d0.rear ?? 0);
          next.upperRows = String(d1.rows ?? 0); next.upperCols = String(d1.cols ?? 0); next.upperRear = String(d1.rear ?? 0);
          if (parsed.decks.length === 2) {
            const is22 = d0.rows === 3 && d0.cols === 4 && (d0.rear ?? 0) === 0 && d1.rows === 12 && d1.cols === 4 && (d1.rear ?? 0) === 3;
            const is21 = d0.rows === 3 && d0.cols === 4 && (d0.rear ?? 0) === 0 && d1.rows === 10 && d1.cols === 3 && (d1.rear ?? 0) === 1;
            if (is22) next.template = 'dos_2_2';
            if (is21) next.template = 'dos_2_1';
          }
          next.disabled = Array.isArray(parsed.disabled) ? parsed.disabled.join(', ') : '';
        } else if (Array.isArray(parsed)) {
          next.disabled = parsed.join(', ');
        } else if (parsed && typeof parsed === 'object') {
          next.disabled = Array.isArray(parsed.disabled) ? parsed.disabled.join(', ') : '';
        }
      } catch { /* keep single deck template */ }
    }
    setVehForm(next);
    setMsg(`Editando ${v.plate}: ajusta el programa de asientos y guarda los cambios.`);
  }

  async function addVehicle(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMsg('');
    try {
      const program = programFromForm(vehForm);
      const capacity = program.total ?? Number(vehForm.capacity);
      const body = {
        plate: vehForm.plate,
        capacity,
        gpsDeviceId: vehForm.gpsDeviceId || null,
        brand: vehForm.brand || null,
        model: vehForm.model || null,
        seatLayout: program.layout ? JSON.stringify(program.layout) : null,
      };
      const editing = vehForm.id;
      if (editing) await api(`/vehicles/${editing}`, { method: 'PATCH', body });
      else await api('/vehicles', { method: 'POST', body });
      setVehForm({ ...EMPTY_VEH });
      setMsg(editing ? 'Vehiculo actualizado: el nuevo programa de asientos ya rige para sus viajes.' : 'Vehiculo registrado'); await loadCatalogs();
    } catch (e: any) { setError(e.message); }
  }
  async function addDriver(e: React.FormEvent) {
    e.preventDefault(); setError(''); setMsg('');
    try {
      await api('/drivers', { method: 'POST', body: { dni: drvForm.dni, name: drvForm.name, licenseNumber: drvForm.licenseNumber || null } });
      setDrvForm({ dni: '', name: '', licenseNumber: '' });
      setMsg('Conductor registrado'); await loadCatalogs();
    } catch (e: any) { setError(e.message); }
  }

  const vehProgram = programFromForm(vehForm);
  return (
    <div>
      <h2>Programacion de viajes</h2>
      {error && <div className="error">{error}</div>}
      {msg && <div className="success">{msg}</div>}

      {canManage && (
        <form className="card" onSubmit={schedule}>
          <h3>Programar viajes (diario, semanal, mensual o recurrente por rango)</h3>
          <div className="row">
            <div className="field"><label>Ruta / sentido</label>
              <select value={sched.routeId} onChange={(e) => setSched({ ...sched, routeId: e.target.value })} required>
                <option value="">Seleccione...</option>
                {routes.map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name} [{r.direction}]</option>)}
              </select>
            </div>
            <div className="field"><label>Horarios de salida (HH:MM, separados por coma)</label><input value={sched.departureTimes} onChange={(e) => setSched({ ...sched, departureTimes: e.target.value })} required style={{ width: 200 }} /></div>
            <div className="field"><label>Desde</label><input type="date" value={sched.startDate} onChange={(e) => setSched({ ...sched, startDate: e.target.value })} required /></div>
            <div className="field"><label>Hasta</label><input type="date" value={sched.endDate} onChange={(e) => setSched({ ...sched, endDate: e.target.value })} required /></div>
            <div className="field"><label>Recurrencia</label>
              <select value={sched.recurrence} onChange={(e) => setSched({ ...sched, recurrence: e.target.value })}>
                <option value="DIARIO">DIARIO</option><option value="SEMANAL">SEMANAL</option><option value="MENSUAL">MENSUAL</option>
              </select>
            </div>
            {sched.recurrence === 'SEMANAL' && <div className="field"><label>Dias (1=lun ... 7=dom)</label><input value={sched.daysOfWeek} onChange={(e) => setSched({ ...sched, daysOfWeek: e.target.value })} placeholder="1,3,5" style={{ width: 90 }} /></div>}
          </div>
          <div className="row" style={{ marginTop: 10 }}>
            <div className="field"><label>Vehiculo (opcional)</label>
              <select value={sched.vehicleId} onChange={(e) => setSched({ ...sched, vehicleId: e.target.value })}>
                <option value="">(sin asignar)</option>
                {vehicles.filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.plate} · {v.capacity} asientos</option>)}
              </select>
            </div>
            <div className="field"><label>Conductor (opcional)</label>
              <select value={sched.driverId} onChange={(e) => setSched({ ...sched, driverId: e.target.value })}>
                <option value="">(sin asignar)</option>
                {drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name} ({d.dni})</option>)}
              </select>
            </div>
            <div className="field"><label>Segundo conductor / relevo</label>
              <select value={sched.secondDriverId} onChange={(e) => setSched({ ...sched, secondDriverId: e.target.value })}>
                <option value="">(ninguno)</option>
                {drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name} ({d.dni})</option>)}
              </select>
            </div>
            <button className="btn">Programar</button>
          </div>
        </form>
      )}

      <div className="split">
        <div className="card">
          <div className="flex" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
            <h3 style={{ margin: 0 }}>Viajes del dia</h3>
            <div className="flex"><label className="muted">Fecha:</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          </div>
          <table>
            <thead><tr><th>Codigo</th><th>Ruta</th><th>Salida</th><th>Vehiculo</th><th>Boletos</th><th>Estado</th></tr></thead>
            <tbody>
              {trips.map((t) => (
                <tr key={t.id} onClick={() => openTrip(t.id)} style={{ cursor: 'pointer', background: selected?.id === t.id ? '#fff1f2' : undefined }}>
                  <td className="mono">{t.code}</td>
                  <td>{t.route.name} <span className={`badge ${t.direction === 'IDA' ? 'info' : 'warn'}`}>{t.direction}</span></td>
                  <td>{peruDateTime(t.departureAt)}</td>
                  <td>{t.vehicle?.plate || <span className="muted">sin asignar</span>}</td>
                  <td>{t._count?.tickets ?? 0}</td>
                  <td><span className={`badge ${badgeClass(t.status)}`}>{t.status}</span></td>
                </tr>
              ))}
              {trips.length === 0 && <tr><td colSpan={6} className="muted">No hay viajes programados para esta fecha.</td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Detalle del viaje</h3>
          {!selected && <p className="muted">Seleccione un viaje de la lista.</p>}
          {selected && (
            <div>
              <div className="flex" style={{ marginBottom: 8 }}>
                <b className="mono">{selected.code}</b>
                <span className={`badge ${badgeClass(selected.status)}`}>{selected.status}</span>
                <span className="muted">{selected.route.name}</span>
              </div>
              <p className="muted">
                Salida {peruDateTime(selected.departureAt)} · Llegada estimada {peruDateTime(selected.estimatedArrivalAt)} ·{' '}
                {selected.originDestination.city} → {selected.destinationDestination.city}
              </p>

              {canManage && selected.status !== 'FINALIZADO' && (
                <form onSubmit={saveAssign} style={{ marginBottom: 10 }}>
                  <div className="row">
                    <div className="field"><label>Vehiculo</label>
                      <select value={assign.vehicleId} onChange={(e) => setAssign({ ...assign, vehicleId: e.target.value })}>
                        <option value="">(sin asignar)</option>
                        {vehicles.filter((v) => v.active).map((v) => <option key={v.id} value={v.id}>{v.plate} · {v.capacity}</option>)}
                      </select>
                    </div>
                    <div className="field"><label>Conductor</label>
                      <select value={assign.driverId} onChange={(e) => setAssign({ ...assign, driverId: e.target.value })}>
                        <option value="">(sin asignar)</option>
                        {drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </div>
                    <div className="field"><label>Relevo</label>
                      <select value={assign.secondDriverId} onChange={(e) => setAssign({ ...assign, secondDriverId: e.target.value })}>
                        <option value="">(ninguno)</option>
                        {drivers.filter((d) => d.active).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    </div>
                    <div className="field"><label>Estado</label>
                      <select value={assign.status} onChange={(e) => setAssign({ ...assign, status: e.target.value })}>
                        {['PROGRAMADO', 'ABORDANDO', 'EN_RUTA', 'FINALIZADO', 'CANCELADO'].map((s) => <option key={s}>{s}</option>)}
                      </select>
                    </div>
                    <button className="btn small">Guardar</button>
                  </div>
                </form>
              )}

              <h3>Documentacion</h3>
              <div className="row" style={{ marginBottom: 8 }}>
                <button className="btn small secondary" onClick={() => docAction('manifest')} disabled={!canManage}>Generar manifiesto</button>
                <button className="btn small secondary" onClick={() => docAction('hre')} disabled={!canManage}>Generar Hoja de Ruta</button>
                {selected.manifests[0] && (
                  <>
                    <button className="btn small ghost" onClick={() => docAction('send-manifest')} disabled={!canManage || selected.manifests[0].status === 'ACEPTADO'}>Enviar manifiesto</button>
                    <span className={`badge ${badgeClass(selected.manifests[0].status)}`}>Manifiesto {selected.manifests[0].number}: {selected.manifests[0].status}</span>
                  </>
                )}
                {selected.hreDocs[0] && (
                  <>
                    <button className="btn small ghost" onClick={() => docAction('send-hre')} disabled={!canManage || selected.hreDocs[0].status === 'ACEPTADO'}>Enviar Hoja de Ruta</button>
                    <button className="btn small ghost" onClick={() => printDoc(`/hre/${selected.hreDocs[0].id}/print`)}>Imprimir Hoja de Ruta</button>
                    <span className={`badge ${badgeClass(selected.hreDocs[0].status)}`}>HRE {selected.hreDocs[0].number}: {selected.hreDocs[0].status}</span>
                  </>
                )}
              </div>
              {selected.manifests[0] && selected.manifests[0].officialCode && <p className="muted">Codigo oficial manifiesto: <b>{selected.manifests[0].officialCode}</b></p>}
              {selected.hreDocs[0] && selected.hreDocs[0].officialCode && <p className="muted">Codigo oficial HRE: <b>{selected.hreDocs[0].officialCode}</b></p>}

              <h3>Pasajeros confirmados ({selected.tickets.length})</h3>
              <table>
                <thead><tr><th>Asiento</th><th>Pasajero</th><th>Tramo</th><th>Tarifa</th><th>Boleto</th></tr></thead>
                <tbody>
                  {selected.tickets.map((t: any) => (
                    <tr key={t.id}>
                      <td><b>{t.seatNumber}</b></td>
                      <td>{t.passengerName}<div className="muted">{t.passengerDoc}</div></td>
                      <td>{t.originName} → {t.destinationName}</td>
                      <td>S/ {t.fare.toFixed(2)}</td>
                      <td><button className="btn small ghost" onClick={() => printDoc(`/tickets/${t.code}/print`)}>{t.code}</button></td>
                    </tr>
                  ))}
                  {selected.tickets.length === 0 && <tr><td colSpan={5} className="muted">Sin pasajes vendidos.</td></tr>}
                </tbody>
              </table>

              {canManage && selected.status !== 'FINALIZADO' && (
                <div style={{ marginTop: 12 }}>
                  <button className="btn" onClick={() => docAction('close')}>Cerrar viaje y registrar auditoria</button>
                </div>
              )}
              {selected.status === 'FINALIZADO' && <p className="success" style={{ marginTop: 10 }}>Viaje finalizado el {selected.closedAt ? peruDateTime(selected.closedAt) : ''}.</p>}
            </div>
          )}
        </div>
      </div>

      {canManage && (
        <div className="split">
          <form className="card" onSubmit={addVehicle}>
            <h3>{vehForm.id ? `Programar asientos · ${vehForm.plate}` : 'Registrar vehiculo'}</h3>
            <div className="row">
              <div className="field"><label>Placa</label><input value={vehForm.plate} onChange={(e) => setVehForm({ ...vehForm, plate: e.target.value })} required style={{ width: 110 }} /></div>
              <div className="field"><label>Capacidad</label><input type="number" value={vehForm.template === 'una' ? vehForm.capacity : String(vehProgram.total ?? '')} readOnly={vehForm.template !== 'una'} onChange={(e) => setVehForm({ ...vehForm, capacity: e.target.value })} required style={{ width: 80 }} /></div>
              <div className="field"><label>Dispositivo GPS</label><input value={vehForm.gpsDeviceId} onChange={(e) => setVehForm({ ...vehForm, gpsDeviceId: e.target.value })} style={{ width: 130 }} /></div>
              <div className="field"><label>Marca</label><input value={vehForm.brand} onChange={(e) => setVehForm({ ...vehForm, brand: e.target.value })} style={{ width: 110 }} /></div>
              <div className="field"><label>Modelo</label><input value={vehForm.model} onChange={(e) => setVehForm({ ...vehForm, model: e.target.value })} style={{ width: 110 }} /></div>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <div className="field"><label>Programa de asientos (bus 3D)</label>
                <select value={vehForm.template} onChange={(e) => applyTemplate(e.target.value as VehTemplate)} style={{ minWidth: 290 }}>
                  <option value="una">Un piso · 2+2 (capacidad libre)</option>
                  <option value="dos_2_2">Dos pisos 2+2 · 12 + 51 = 63 (Económico)</option>
                  <option value="dos_2_1">Dos pisos 2+1 VIP · 12 + 31 = 43 (VIP)</option>
                  <option value="custom">Dos pisos · personalizado por piso</option>
                </select>
              </div>
              <div className="field"><label>Asientos bloqueados (separados por coma)</label><input value={vehForm.disabled} onChange={(e) => setVehForm({ ...vehForm, disabled: e.target.value })} placeholder="ej.: 4, 12" style={{ width: 190 }} /></div>
              {vehForm.id && <button type="button" className="btn ghost small" onClick={() => setVehForm({ ...EMPTY_VEH })}>Cancelar edicion</button>}
            </div>
            {vehForm.template === 'custom' && (
              <div className="row" style={{ marginTop: 10 }}>
                {([
                  ['Piso 1', 'lowerRows', 'lowerCols', 'lowerRear'],
                  ['Piso 2', 'upperRows', 'upperCols', 'upperRear'],
                ] as const).map(([label, fr, fc, frear]) => (
                  <div key={label} className="card" style={{ padding: 10, marginBottom: 0 }}>
                    <b style={{ fontSize: 12 }}>{label}</b>
                    <div className="row" style={{ marginTop: 6 }}>
                      <div className="field"><label>Filas</label><input type="number" min={1} max={20} value={vehForm[fr]} onChange={(e) => setVehForm({ ...vehForm, [fr]: e.target.value })} style={{ width: 64 }} /></div>
                      <div className="field"><label>Columnas</label><input type="number" min={1} max={5} value={vehForm[fc]} onChange={(e) => setVehForm({ ...vehForm, [fc]: e.target.value })} style={{ width: 64 }} /></div>
                      <div className="field"><label>Traseros</label><input type="number" min={0} max={5} value={vehForm[frear]} onChange={(e) => setVehForm({ ...vehForm, [frear]: e.target.value })} style={{ width: 64 }} /></div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            <p className="muted" style={{ marginTop: 8 }}>Programa: {vehProgram.summary}. Los numeros de asiento se asignan en orden: primero el Piso 1 y luego el Piso 2. Columnas 4 = pasillo 2+2; columnas 3 = pasillo 2+1; columnas 2 = 1+1.</p>
            <button className="btn small" style={{ marginTop: 8 }}>{vehForm.id ? 'Guardar cambios' : 'Agregar'}</button>
            <div style={{ marginTop: 12 }}>
              {vehicles.length ? (
                <table>
                  <thead><tr><th>Placa</th><th>Cap.</th><th>Programa de asientos</th><th></th></tr></thead>
                  <tbody>
                    {vehicles.map((v) => (
                      <tr key={v.id}>
                        <td><b>{v.plate}</b></td>
                        <td>{v.capacity}</td>
                        <td>{vehicleProgramSummary(v)}</td>
                        <td><button type="button" className="btn small secondary" onClick={() => editVehicle(v)}>Editar asientos</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="muted">Sin vehiculos registrados.</p>}
            </div>
          </form>
          <form className="card" onSubmit={addDriver}>
            <h3>Registrar conductor</h3>
            <div className="row">
              <div className="field"><label>DNI</label><input value={drvForm.dni} onChange={(e) => setDrvForm({ ...drvForm, dni: e.target.value })} required style={{ width: 110 }} /></div>
              <div className="field"><label>Nombre completo</label><input value={drvForm.name} onChange={(e) => setDrvForm({ ...drvForm, name: e.target.value })} required /></div>
              <div className="field"><label>Licencia</label><input value={drvForm.licenseNumber} onChange={(e) => setDrvForm({ ...drvForm, licenseNumber: e.target.value })} style={{ width: 130 }} /></div>
              <button className="btn small">Agregar</button>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>Conductores: {drivers.map((d) => d.name).join(', ') || 'sin conductores'}</p>
          </form>
        </div>
      )}
    </div>
  );
}
