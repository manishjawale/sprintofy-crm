// Quick search (Ctrl/⌘ K) and the light/dark switch.
import React, { useEffect, useRef, useState } from 'react';
import { navigate } from './core.jsx';
import { get, qs } from './api.js';

const THEME_KEY = 'sprintofy-crm-theme';
const savedTheme = () => { try { return localStorage.getItem(THEME_KEY) || ''; } catch { return ''; } };
const applyTheme = (t) => { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; };
applyTheme(savedTheme());

function ThemeToggle() {
  const [theme, setTheme] = useState(savedTheme);
  const dark = theme ? theme === 'dark' : window.matchMedia?.('(prefers-color-scheme: dark)').matches;
  const flip = () => {
    const next = dark ? 'light' : 'dark';
    try { localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
    applyTheme(next); setTheme(next);
  };
  return <button type="button" className="btn ghost sm" onClick={flip} aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'}>{dark ? '☀' : '☾'}</button>;
}

const target = (r) => (r.type === 'customer' ? `/customers/${r.id}` : r.type === 'lead' ? `/leads?open=${r.id}` : `/tasks?open=${r.id}`);

function Search() {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef(null);

  useEffect(() => {
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.current?.focus(); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  useEffect(() => {
    if (q.trim().length < 2) { setRows(null); return undefined; }
    let stale = false;
    const t = setTimeout(() => get(`/search${qs({ q: q.trim() })}`).then((r) => { if (!stale) { setRows(r); setAt(0); } }).catch(() => {}), 220);
    return () => { stale = true; clearTimeout(t); };
  }, [q]);

  const go = (r) => { setOpen(false); setQ(''); input.current?.blur(); navigate(target(r)); };
  const onKey = (e) => {
    if (e.key === 'Escape') { setOpen(false); input.current?.blur(); }
    if (!rows?.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt((at + 1) % rows.length); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setAt((at - 1 + rows.length) % rows.length); }
    if (e.key === 'Enter') { e.preventDefault(); go(rows[at]); }
  };

  return (
    <div className="search">
      <input ref={input} type="search" value={q} placeholder="Search…  (⌘K)" aria-label="Search"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey} />
      {open && rows && (
        <ul className="results">
          {rows.map((r, i) => (
            <li key={`${r.type}${r.id}`}>
              <button type="button" className={i === at ? 'on' : ''} onMouseDown={(e) => e.preventDefault()} onClick={() => go(r)}>
                <span className={`pill ${r.type === 'lead' ? 's' : r.type === 'customer' ? 'g' : 'w'}`}>{r.type}</span>
                <span><b>{r.title}</b><small>{r.sub}</small></span>
              </button>
            </li>
          ))}
          {!rows.length && <li className="none">Nothing matches.</li>}
        </ul>
      )}
    </div>
  );
}

export default function TopBar() {
  return <div className="topbar noprint"><Search /><ThemeToggle /></div>;
}
