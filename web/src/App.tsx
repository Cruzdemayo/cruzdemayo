import { Component, useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { clearSession, getUser, type User } from './api';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Destinations from './pages/Destinations';
import RoutesPage from './pages/Routes';
import Trips from './pages/Trips';
import Sales from './pages/Sales';
import Control from './pages/Control';
import Cash from './pages/Cash';
import Cargo from './pages/Cargo';
import Boarding from './pages/Boarding';
import WebSales from './pages/WebSales';
import Support from './pages/Support';
import Normativa from './pages/Normativa';

class ErrorBoundary extends Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div className="card">
          <div className="error">Ocurrio un error en la pantalla: {this.state.error.message}</div>
          <button className="btn" onClick={() => this.setState({ error: null })}>Reintentar</button>
        </div>
      );
    }
    return this.props.children;
  }
}

const NAV: { to: string; label: string; roles: User['role'][] }[] = [
  { to: '/', label: 'Panel', roles: ['GERENCIA', 'BOLETERIA', 'CAJA', 'DESPACHO_GPS'] },
  { to: '/destinos', label: 'Destinos y terminales', roles: ['GERENCIA', 'DESPACHO_GPS'] },
  { to: '/rutas', label: 'Rutas y escalas', roles: ['GERENCIA', 'DESPACHO_GPS'] },
  { to: '/viajes', label: 'Programacion de viajes', roles: ['GERENCIA', 'DESPACHO_GPS', 'BOLETERIA', 'CAJA'] },
  { to: '/embarques', label: 'Salidas y embarques en vivo', roles: ['GERENCIA', 'BOLETERIA', 'DESPACHO_GPS'] },
  { to: '/boleteria', label: 'Boleteria y venta', roles: ['GERENCIA', 'BOLETERIA', 'CAJA'] },
  { to: '/reservas-web', label: 'Reservas web', roles: ['GERENCIA', 'BOLETERIA', 'CAJA'] },
  { to: '/caja', label: 'Caja y ventas', roles: ['GERENCIA', 'CAJA', 'BOLETERIA'] },
  { to: '/atencion', label: 'Atencion al pasajero', roles: ['GERENCIA', 'BOLETERIA'] },
  { to: '/control', label: 'Centro de Control SUTRAN', roles: ['GERENCIA', 'DESPACHO_GPS'] },
  { to: '/normativa', label: 'Normativa SUTRAN y MTC', roles: ['GERENCIA', 'BOLETERIA', 'CAJA', 'DESPACHO_GPS'] },
  { to: '/carga', label: 'CRUZ DE MAYO CARGO', roles: ['GERENCIA', 'BOLETERIA', 'CAJA', 'DESPACHO_GPS'] },
];

const ROLE_LABEL: Record<string, string> = {
  GERENCIA: 'Gerencia y Administracion',
  BOLETERIA: 'Recepcion y Boleteria',
  CAJA: 'Caja',
  DESPACHO_GPS: 'Despacho, Flota y GPS',
};

export default function App() {
  const [user, setUser] = useState<User | null>(getUser());
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    if (!localStorage.getItem('cdm_user')) setUser(null);
  }, [location.pathname]);

  if (!user) {
    return <Login onLogin={(u) => { setUser(u); navigate('/'); }} />;
  }

  const nav = NAV.filter((n) => n.roles.includes(user.role));

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          CRUZ DE MAYO ERP
          <small>Transporte interprovincial de pasajeros</small>
        </div>
        <nav>
          {nav.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {n.label}
            </NavLink>
          ))}
        </nav>
        <div className="foot">
          <div style={{ fontWeight: 600 }}>{user.name}</div>
          <div>{ROLE_LABEL[user.role]}</div>
          <div style={{ opacity: .8 }}>{user.username ? '@' + user.username : user.email}</div>
          <a href="/interprogrest/" target="_blank" rel="noreferrer" style={{ display: 'block', marginTop: 8, textDecoration: 'underline' }}>Ver web publica ↗</a>
          <button onClick={() => { clearSession(); setUser(null); }}>Cerrar sesion</button>
        </div>
      </aside>
      <main className="main">
        <ErrorBoundary key={location.pathname}>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/destinos" element={<Destinations user={user} />} />
            <Route path="/rutas" element={<RoutesPage user={user} />} />
            <Route path="/viajes" element={<Trips user={user} />} />
            <Route path="/embarques" element={<Boarding user={user} />} />
            <Route path="/boleteria" element={<Sales user={user} />} />
            <Route path="/reservas-web" element={<WebSales user={user} />} />
            <Route path="/caja" element={<Cash user={user} />} />
            <Route path="/atencion" element={<Support user={user} />} />
            <Route path="/control" element={<Control user={user} />} />
            <Route path="/normativa" element={<Normativa />} />
            <Route path="/carga" element={<Cargo user={user} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </main>
    </div>
  );
}
