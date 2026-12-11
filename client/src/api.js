const KEY = 'sprintofy-crm-token';
const SERVER_KEY = 'sprintofy-crm-server';

/** True inside the Android app (Capacitor). */
export const isNativeApp = () => !!(typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

// API address: set at build time with VITE_API_URL (e.g. https://crm.sprintofy.com), or chosen on the login screen in the app.
// On the web it is empty, meaning "same site".
const BUILD_URL = (import.meta.env && import.meta.env.VITE_API_URL) || '';
export const getServer = () => {
  try { return localStorage.getItem(SERVER_KEY) || BUILD_URL; } catch { return BUILD_URL; }
};
export const setServer = (url) => {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  try { clean ? localStorage.setItem(SERVER_KEY, clean) : localStorage.removeItem(SERVER_KEY); } catch { /* ignore */ }
  return clean;
};
export const needsServer = () => isNativeApp() && !getServer();

export const getToken = () => {
  try { return localStorage.getItem(KEY); } catch { return null; }
};
export const setToken = (t) => {
  try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
};

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export async function api(path, { method = 'GET', body } = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${getServer()}/api${path}`, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Check your connection.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && !path.startsWith('/auth/login')) window.dispatchEvent(new Event('crm:logout'));
  if (!res.ok) throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`);
  return data;
}

export const get = (p) => api(p);
export const post = (p, body) => api(p, { method: 'POST', body });
export const put = (p, body) => api(p, { method: 'PUT', body });
export const del = (p) => api(p, { method: 'DELETE' });

/** Build a query string from an object, skipping empty values. */
export const qs = (o) => {
  const s = new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
  return s ? `?${s}` : '';
};
