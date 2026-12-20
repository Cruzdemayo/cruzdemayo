import { useEffect, useMemo, useState } from 'react';
import { api, money, peruDateTime, printDoc, todayPeru, tomorrowPeru, type User } from '../api';
import SeatPicker3D from '../components/SeatPicker3D';

interface PassengerRow { seatNumber: number; passengerName: string; passengerDoc: string }

export default function Sales({ user }: { user: User }) {
  const [date, setDate] = useState(todayPeru());
  const [trips, setTrips] = useState<any[]>([]);
  const [tripId, setTripId] = useState('');
  const [seatInfo, setSeatInfo] = useState<any>(null);
  const [originStopId, setOriginStopId] = useState('');
  const [destinationStopId, setDestinationStopId] = useState('');
  const [passengers, setPassengers] = useState<PassengerRow[]>([]);
  const [buyerName, setBuyerName] = useState('');
  const [buyerDoc, setBuyerDoc] = useState('');
  const [method, setMethod] = useState('EFECTIVO');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<any>(null);

  const sellable = useMemo(() => trips.filter((t) => ['PROGRAMADO', 'ABORDANDO'].includes(t.status) && t.vehicle), [trips]);

  async function loadTrips() {
    try {
      const list = await api(`/trips?date=${date}`);
      setTrips(list);
      setTripId(''); setSeatInfo(null); setPassengers([]);
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { loadTrips(); }, [date]);

  async function loadSeats(trip: string, from: string, to: string) {
    setError('');
    if (!trip || !from || !to) { setSeatInfo(null); return; }
    try {
      const info = await api(`/trips/${trip}/seats?originStopId=${from}&destinationStopId=${to}`);
      setSeatInfo(info);
      setPassengers((prev) => prev.filter((p) => !info.occupied.includes(p.seatNumber) && !info.layout.disabled.includes(p.seatNumber)));
    } catch (e: any) { setError(e.message); setSeatInfo(null); }
  }

  function pickTrip(id: string) {
    setTripId(id); setSeatInfo(null); setPassengers([]); setOriginStopId(''); setDestinationStopId('');
    const t = trips.find((x) => String(x.id) === id);
    if (t) {
      const stops = t.route.stops;
      setOriginStopId(String(stops[0].id));
      setDestinationStopId(String(stops[stops.length - 1].id));
    }
  }
  useEffect(() => { if (tripId) loadSeats(tripId, originStopId, destinationStopId); }, [tripId, originStopId, destinationStopId]);

  function syncSeats(seats: number[]) {
    if (!seatInfo) return;
    const valid = seats.filter((n) => n >= 1 && n <= seatInfo.capacity && !seatInfo.occupied.includes(n) && !seatInfo.layout.disabled.includes(n));
    setPassengers((prev) => {
      const kept = prev.filter((p) => valid.includes(p.seatNumber));
      const added = valid.filter((n) => !kept.some((p) => p.seatNumber === n)).map((n) => ({ seatNumber: n, passengerName: '', passengerDoc: '' }));
      const next = [...kept, ...added].sort((a, b) => a.seatNumber - b.seatNumber);
      return next;
    });
  }

  const total = seatInfo ? passengers.length * seatInfo.fare : 0;

  async function sell(e: React.FormEvent) {
    e.preventDefault(); setError(''); setResult(null);
    try {
      const res = await api('/sales', {
        method: 'POST',
        body: {
          tripId: Number(tripId), buyerName: buyerName || null, buyerDoc: buyerDoc || null,
          items: passengers.map((p) => ({ seatNumber: p.seatNumber, originStopId: Number(originStopId), destinationStopId: Number(destinationStopId), passengerName: p.passengerName, passengerDoc: p.passengerDoc })),
          payment: { method, reference: reference || null },
        },
      });
      setResult(res);
      setPassengers([]); setBuyerName(''); setBuyerDoc(''); setReference('');
      await loadSeats(tripId, originStopId, destinationStopId);
    } catch (e: any) { setError(e.message); }
  }

  const trip = trips.find((t) => String(t.id) === tripId);
  const selectedSeatNumbers = useMemo(() => passengers.map((p) => p.seatNumber).sort((a, b) => a - b), [passengers]);

  return (
    <div>
      <h2>Boleteria y venta de pasajes</h2>
      {error && <div className="error">{error}</div>}
      {result && (
        <div className="success">
          Venta {result.number} registrada por {money(result.total)}. Boletos:{' '}
          {result.tickets.map((t: any) => (
            <button key={t.id} className="btn small secondary" style={{ marginRight: 4 }} onClick={() => printDoc(`/tickets/${t.code}/print`)}>Imprimir {t.code}</button>
          ))}
        </div>
      )}

      <div className="card">
        <div className="row">
          <div className="field"><label>Fecha del viaje</label><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></div>
          <div className="field"><label>Viaje con vehiculo asignado</label>
            <select value={tripId} onChange={(e) => pickTrip(e.target.value)} style={{ minWidth: 320 }}>
              <option value="">Seleccione un viaje...</option>
              {sellable.map((t) => <option key={t.id} value={t.id}>{t.route.name} [{t.direction}] · {peruDateTime(t.departureAt)} · {t.vehicle.plate} · {t.status}</option>)}
            </select>
          </div>
          <button className="btn secondary small" onClick={() => setDate(date === todayPeru() ? tomorrowPeru() : todayPeru())}>Cambiar a {date === todayPeru() ? 'manana' : 'hoy'}</button>
        </div>
        {sellable.length === 0 && <p className="muted" style={{ marginTop: 8 }}>No hay viajes vendibles con vehiculo asignado en esta fecha. Asigne un vehiculo en "Programacion de viajes".</p>}
      </div>

      {trip && (
        <div className="split">
          <div className="card">
            <h3>Asientos del vehiculo {trip.vehicle?.plate}</h3>
            <div className="row" style={{ marginBottom: 10 }}>
              <div className="field"><label>Origen (escala)</label>
                <select value={originStopId} onChange={(e) => { setOriginStopId(e.target.value); }}>
                  {trip.route.stops.map((s: any) => <option key={s.id} value={s.id} disabled={!s.allowsBoarding}>{s.destination.city}{!s.allowsBoarding ? ' (no vende)' : ''}</option>)}
                </select>
              </div>
              <div className="field"><label>Destino (escala)</label>
                <select value={destinationStopId} onChange={(e) => setDestinationStopId(e.target.value)}>
                  {trip.route.stops.map((s: any) => <option key={s.id} value={s.id} disabled={!s.allowsAlighting}>{s.destination.city}{!s.allowsAlighting ? ' (no vende)' : ''}</option>)}
                </select>
              </div>
            </div>
            {seatInfo && (
              <>
                <p className="muted">
                  Tramo {seatInfo.from.destinationName} → {seatInfo.to.destinationName} · Tarifa <b>{money(seatInfo.fare)}</b> · Ocupados en este tramo: {seatInfo.occupied.length ? seatInfo.occupied.join(', ') : 'ninguno'}
                </p>
                <SeatPicker3D
                  info={{ ...seatInfo, fare: seatInfo.fare }}
                  selected={selectedSeatNumbers}
                  onChange={syncSeats}
                  maxSeats={seatInfo.capacity}
                />
                <p className="muted" style={{ marginTop: 10 }}>Gris: vendido en un tramo que se superpone. Rayado: bloqueado. Se puede vender el mismo asiento en tramos que no se superponen (por ejemplo, Ica → Arequipa despues de Lima → Ica).</p>
              </>
            )}
          </div>

          <form className="card" onSubmit={sell}>
            <h3>Pasajeros y pago</h3>
            {passengers.length === 0 && <p className="muted">Seleccione uno o mas asientos en el mapa.</p>}
            {passengers.map((p, idx) => (
              <div key={p.seatNumber} className="row" style={{ marginBottom: 8 }}>
                <span className="pill">Asiento <b>{p.seatNumber}</b></span>
                <div className="field"><label>Nombre del pasajero</label>
                  <input value={p.passengerName} onChange={(e) => setPassengers(passengers.map((x, i) => (i === idx ? { ...x, passengerName: e.target.value } : x)))} required /></div>
                <div className="field"><label>DNI / documento</label>
                  <input value={p.passengerDoc} onChange={(e) => setPassengers(passengers.map((x, i) => (i === idx ? { ...x, passengerDoc: e.target.value } : x)))} required style={{ width: 120 }} /></div>
              </div>
            ))}
            <div className="row" style={{ marginTop: 10 }}>
              <div className="field"><label>Comprador (opcional)</label><input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} /></div>
              <div className="field"><label>Documento comprador</label><input value={buyerDoc} onChange={(e) => setBuyerDoc(e.target.value)} style={{ width: 120 }} /></div>
            </div>
            <div className="row" style={{ marginTop: 10 }}>
              <div className="field"><label>Medio de pago</label>
                <select value={method} onChange={(e) => setMethod(e.target.value)}>
                  {['EFECTIVO', 'TARJETA', 'YAPE', 'PLIN', 'TRANSFERENCIA'].map((m) => <option key={m}>{m}</option>)}
                </select>
              </div>
              <div className="field"><label>Referencia (opcional)</label><input value={reference} onChange={(e) => setReference(e.target.value)} /></div>
            </div>
            <div className="flex" style={{ marginTop: 14, justifyContent: 'space-between' }}>
              <div style={{ fontSize: 18 }}>Total: <b>{money(total)}</b></div>
              <button className="btn" disabled={!seatInfo || passengers.length === 0}>Cobrar y emitir boletos</button>
            </div>
            <p className="muted" style={{ marginTop: 8 }}>Usuario: {user.name} ({user.role})</p>
          </form>
        </div>
      )}
    </div>
  );
}
