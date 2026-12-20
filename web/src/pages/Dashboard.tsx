import { useEffect, useState } from 'react';
import { api, money } from '../api';

export default function Dashboard() {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/dashboard').then(setData).catch((e) => setError(e.message));
  }, []);

  if (error) return <div className="error">{error}</div>;
  if (!data) return <p className="muted">Cargando...</p>;

  return (
    <div>
      <h2>Panel general</h2>
      <p className="muted">Operacion del dia {data.date} (hora Peru)</p>
      <div className="stats">
        <div className="stat"><div className="label">Destinos activos</div><div className="value">{data.destinations}</div></div>
        <div className="stat"><div className="label">Rutas activas</div><div className="value">{data.routes}</div></div>
        <div className="stat"><div className="label">Viajes programados hoy</div><div className="value">{data.tripsToday}</div></div>
        <div className="stat"><div className="label">Viajes en ruta</div><div className="value">{data.tripsEnRuta}</div></div>
        <div className="stat"><div className="label">Ventas de hoy</div><div className="value">{money(data.salesTodayTotal)}</div></div>
        <div className="stat"><div className="label">Boletos vendidos hoy</div><div className="value">{data.ticketsToday}</div></div>
        <div className="stat"><div className="label">Vehiculos activos</div><div className="value">{data.vehicles}</div></div>
        <div className="stat"><div className="label">Conductores activos</div><div className="value">{data.drivers}</div></div>
        <div className="stat"><div className="label">Tramas GPS pendientes</div><div className="value warn">{data.gpsPending}</div></div>
        <div className="stat"><div className="label">Tramas GPS rechazadas</div><div className="value bad">{data.gpsRejected}</div></div>
        <div className="stat"><div className="label">Envios Cargo abiertos</div><div className="value">{data.openShipments}</div></div>
      </div>
      <div className="card">
        <h3>Centrales conectadas a la misma plataforma</h3>
        <p className="muted">1. Gerencia y Administracion &nbsp;|&nbsp; 2. Recepcion, Boleteria y Caja &nbsp;|&nbsp; 3. Despacho, Flota y Centro de Control GPS</p>
      </div>
    </div>
  );
}
