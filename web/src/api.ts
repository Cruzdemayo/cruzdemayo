export interface User {
  id: number;
  email: string;
  name: string;
  role: 'GERENCIA' | 'BOLETERIA' | 'CAJA' | 'DESPACHO_GPS';
  username?: string | null;
}

const TOKEN_KEY = 'cdm_token';
const USER_KEY = 'cdm_user';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getUser(): User | null {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

export function setSession(token: string, user: User) {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

const API_BASE = (import.meta as any).env?.VITE_API_URL || '/interprogrest/api';

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, options: { method?: string; body?: any } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) headers['content-type'] = 'application/json';
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  // A wrong password on the login form keeps its own message; any other 401 means the session expired.
  if (res.status === 401 && path !== '/auth/login') {
    clearSession();
    throw new ApiError(401, 'Sesion vencida. Inicie sesion otra vez.');
  }
  if (!res.ok) {
    const fallback = res.status === 401 ? 'Usuario o clave incorrectos' : `Error HTTP ${res.status}`;
    throw new ApiError(res.status, data?.error || fallback, data?.code);
  }
  return data as T;
}

/** Opens an authenticated printable HTML document in a new tab. */
export async function printDoc(path: string) {
  const res = await fetch(`${API_BASE}${path}`, { headers: { authorization: `Bearer ${getToken() ?? ''}` } });
  if (!res.ok) throw new ApiError(res.status, 'No se pudo generar el documento para impresion');
  const html = await res.text();
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function money(n: number) {
  return `S/ ${Number(n || 0).toFixed(2)}`;
}

/** Peru local date string YYYY-MM-DD for a real instant. */
export function peruDate(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function peruDateTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return new Date(d.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

export function todayPeru(): string {
  return peruDate(new Date());
}

export function tomorrowPeru(): string {
  return peruDate(new Date(Date.now() + 24 * 3600 * 1000));
}
