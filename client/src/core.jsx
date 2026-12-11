import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { get, post, getToken, setToken } from './api.js';

/* ---------------- Auth ---------------- */
const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    get('/auth/me').then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  useEffect(() => {
    const out = () => { setToken(null); setUser(null); };
    window.addEventListener('crm:logout', out);
    return () => window.removeEventListener('crm:logout', out);
  }, []);

  const signedIn = (r) => {
    setToken(r.token);
    setUser(r.user);
    navigate('/');
  };
  /** Returns the code step when an emailed code is needed, otherwise signs in. */
  const login = async (email, password) => {
    const r = await post('/auth/login', { email, password });
    if (r.otp_required) return r;
    signedIn(r);
    return null;
  };
  const verifyCode = async (challenge, code) => signedIn(await post('/auth/login/verify', { challenge, code }));
  const logout = async () => {
    await post('/auth/logout').catch(() => {}); // end the session on the server too
    setToken(null); setUser(null); navigate('/');
  };
  const refresh = () => get('/auth/me').then((r) => setUser(r.user));
  const can = useCallback((...perms) => !!user && (user.permissions.includes('*') || perms.some((p) => user.permissions.includes(p))), [user]);

  return <AuthCtx.Provider value={{ user, ready, login, verifyCode, logout, can, refresh }}>{children}</AuthCtx.Provider>;
}
export const useAuth = () => useContext(AuthCtx);

/* ---------------- Tiny router (history API) ---------------- */
const listeners = new Set();
// The offline prototype (demo build) routes with the URL hash; the real app uses normal paths.
const HASH = typeof window !== 'undefined' && !!window.__CRM_HASH_ROUTES__;
const current = () => {
  if (!HASH) return { pathname: location.pathname, search: location.search };
  const h = location.hash.slice(1) || '/'; const i = h.indexOf('?');
  return i < 0 ? { pathname: h, search: '' } : { pathname: h.slice(0, i), search: h.slice(i) };
};
export const hrefFor = (to) => (HASH ? `#${to}` : to);
export function navigate(to, { replace = false } = {}) {
  const c = current();
  if (to === c.pathname + c.search) return;
  if (HASH) { if (replace) location.replace(hrefFor(to)); else location.hash = to; }
  else history[replace ? 'replaceState' : 'pushState']({}, '', to);
  listeners.forEach((l) => l());
  window.scrollTo(0, 0);
}
export function useLocation() {
  const [, force] = useState(0);
  useEffect(() => {
    const f = () => force((n) => n + 1);
    listeners.add(f);
    window.addEventListener('popstate', f);
    if (HASH) window.addEventListener('hashchange', f);
    return () => { listeners.delete(f); window.removeEventListener('popstate', f); window.removeEventListener('hashchange', f); };
  }, []);
  const c = current();
  return { path: c.pathname, query: Object.fromEntries(new URLSearchParams(c.search)) };
}
export function Link({ to, children, className, ...rest }) {
  return (
    <a href={hrefFor(to)} className={className} {...rest}
      onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return; e.preventDefault(); navigate(to); }}>
      {children}
    </a>
  );
}
/** Match "/performance/:id" style patterns. Returns params or null. */
export function matchPath(pattern, path) {
  const a = pattern.split('/').filter(Boolean), b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

/* ---------------- Data hook ---------------- */
export function useFetch(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const load = useCallback(() => {
    if (!path) { setState({ data: null, error: null, loading: false }); return; }
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    get(path)
      .then((data) => n === seq.current && setState({ data, error: null, loading: false }))
      .catch((error) => n === seq.current && setState((s) => ({ data: s.data, error, loading: false })));
  }, [path]);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

/* ---------------- Toasts ---------------- */
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [t, setT] = useState(null);
  const timer = useRef();
  const toast = useCallback((msg, kind = 'ok') => {
    setT({ msg, kind, id: Date.now() });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setT(null), String(msg).length > 60 ? 9000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={toast}>
      {children}
      <div className={`toast ${t ? 'on' : ''} ${t?.kind || ''}`} role="status" aria-live="polite">{t?.msg}</div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/* ---------------- Master lists (services, sources, categories…) ---------------- */
const ListsCtx = createContext(null);
const EMPTY_LISTS = { service: [], lead_source: [], industry: [], lost_reason: [], payment_mode: [], expense_category: [] };

export function ListsProvider({ children }) {
  const { user } = useAuth();
  const [rows, setRows] = useState(null);
  const load = useCallback(() => {
    if (!user || user.role === 'customer') return;
    get('/lookups').then((r) => setRows(r.lists)).catch(() => {});
  }, [user]);
  useEffect(load, [load]);
  const value = { rows: rows || EMPTY_LISTS, reload: load };
  for (const t of Object.keys(EMPTY_LISTS)) value[t] = (rows?.[t] || []).filter((x) => x.is_active).map((x) => x.value);
  return <ListsCtx.Provider value={value}>{children}</ListsCtx.Provider>;
}
/** Active values per list, e.g. useLists().service → ['Website development', …] */
export const useLists = () => useContext(ListsCtx) || { ...EMPTY_LISTS, rows: EMPTY_LISTS, reload() {} };
/** Options for a select that keep the record's current (possibly switched-off) value visible. */
export const withCurrent = (list, current) => (current && !list.includes(current) ? [current, ...list] : list);
