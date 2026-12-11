import React, { useEffect, useRef, useState } from 'react';
import { TONE, fmtDate, relDay, initials } from './lib.js';

export const Pill = ({ v, label }) => (v ? <span className={`pill ${TONE[v] ?? ''}`}>{label || v}</span> : null);

export function Due({ date, done }) {
  if (!date) return <span className="mut">—</span>;
  const r = relDay(date);
  const late = !done && r.endsWith('overdue');
  const today = !done && r === 'today';
  return (
    <span className={`due ${late ? 'late' : today ? 'today' : ''}`}>
      {fmtDate(date)}{!done && <small> {r}</small>}
    </span>
  );
}

export const Avatar = ({ name }) => <span className="av" title={name} aria-label={name}>{initials(name)}</span>;
export const Avatars = ({ people = [], max = 4 }) => (
  <span className="avs">
    {people.slice(0, max).map((p) => <Avatar key={p.id} name={p.name} />)}
    {people.length > max && <span className="av more">+{people.length - max}</span>}
    {!people.length && <span className="mut">Unassigned</span>}
  </span>
);

/** Horizontal bar rows: [{label, value, text, tone}] */
export function Bars({ rows, empty = 'No data yet.' }) {
  if (!rows.length) return <p className="none">{empty}</p>;
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="bars">
      {rows.map((r) => (
        <div className={`bar ${r.tone || ''}`} key={r.label}>
          <span>{r.label}</span>
          <span className="bt"><i style={{ width: `${(r.value / max) * 100}%` }} /></span>
          <span className="bv">{r.text}</span>
        </div>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, wide }) {
  const ref = useRef();
  useEffect(() => {
    const prev = document.activeElement;
    const f = ref.current?.querySelector('input:not([type=checkbox]):not([type=range]), select, textarea');
    (f || ref.current)?.focus();
    const esc = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = ''; prev?.focus?.(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="ov" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`box ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref} tabIndex={-1}>
        <div className="dh"><h2>{title}</h2><button type="button" className="btn ghost sm" onClick={onClose}>Close</button></div>
        {children}
      </div>
    </div>
  );
}

export const Field = ({ label, required, wide, children, hint }) => (
  <label className={`fld ${wide ? 'wide' : ''}`}>
    <span>{label}{required && ' *'}</span>
    {children}
    {hint && <small className="mut">{hint}</small>}
  </label>
);

export function Select({ value, onChange, options, placeholder = '—', ...rest }) {
  return (
    <select value={value ?? ''} onChange={(e) => onChange(e.target.value)} {...rest}>
      {placeholder !== null && <option value="">{placeholder}</option>}
      {options.map((o) => {
        const [v, l] = Array.isArray(o) ? o : typeof o === 'object' ? [o.value, o.label] : [o, o];
        return <option key={v} value={v}>{l}</option>;
      })}
    </select>
  );
}

/** Searchable checkbox list for picking several people. */
export function PeoplePicker({ people, value, onChange, label = 'people' }) {
  const [q, setQ] = useState('');
  const shown = people.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()) || (p.title || '').toLowerCase().includes(q.toLowerCase()));
  const toggle = (id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);
  return (
    <div className="picker">
      <input type="search" placeholder={`Search ${label}…`} value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${label}`} />
      <div className="plist">
        {shown.map((p) => (
          <label key={p.id} className={value.includes(p.id) ? 'on' : ''}>
            <input type="checkbox" checked={value.includes(p.id)} onChange={() => toggle(p.id)} />
            <Avatar name={p.name} />
            <span>{p.name}<small>{p.title || p.role_label || ''}</small></span>
          </label>
        ))}
        {!shown.length && <p className="none">No one matches.</p>}
      </div>
      <small className="mut">{value.length} selected</small>
    </div>
  );
}

export const Empty = ({ title, children, action }) => (
  <div className="empty"><h2>{title}</h2><p>{children}</p>{action}</div>
);
export const Loading = () => <p className="none" aria-busy="true">Loading…</p>;
export const ErrorNote = ({ error, retry }) => error ? (
  <div className="err" role="alert">{error.message}{retry && <button className="btn ghost sm" onClick={retry}>Try again</button>}</div>
) : null;

export function PageHead({ title, sub, children }) {
  return (
    <div className="vh">
      <div className="t"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="acts">{children}</div>}
    </div>
  );
}

/** A button that asks for a second click before running a destructive action. */
export function ConfirmButton({ onConfirm, children = 'Delete', className = 'btn ghost danger' }) {
  const [sure, setSure] = useState(false);
  useEffect(() => { if (!sure) return; const t = setTimeout(() => setSure(false), 4000); return () => clearTimeout(t); }, [sure]);
  return <button type="button" className={className} onClick={() => (sure ? onConfirm() : setSure(true))}>{sure ? 'Click again to confirm' : children}</button>;
}
