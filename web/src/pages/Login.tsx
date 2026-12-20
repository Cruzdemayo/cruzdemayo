import { useState } from 'react';
import { api, setSession, type User } from '../api';

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api<{ token: string; user: User }>('/auth/login', { method: 'POST', body: { login, password } });
      setSession(res.token, res.user);
      onLogin(res.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-wrap">
      <form className="login-card" onSubmit={submit}>
        <h1>CRUZ DE MAYO ERP</h1>
        <p>Empresa de Transportes y Servicios Cruz de Mayo S.A.C.</p>
        <p><a href="/interprogrest/">← Ir a la web publica de pasajeros</a></p>
        {error && <div className="error">{error}</div>}
        <div className="field" style={{ marginBottom: 10 }}>
          <label>Usuario o correo</label>
          <input type="text" value={login} onChange={(e) => setLogin(e.target.value)} required autoFocus autoComplete="username" placeholder="Ingresa tu usuario o correo" />
        </div>
        <div className="field" style={{ marginBottom: 14 }}>
          <label>Clave</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" placeholder="Ingresa tu clave" />
        </div>
        <button className="btn" disabled={loading}>{loading ? 'Ingresando...' : 'Ingresar'}</button>
        <p className="login-note">Acceso unico de administrador: gestiona la web publica, el ERP, la sede y las integraciones.</p>
      </form>
    </div>
  );
}
