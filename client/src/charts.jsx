// Small dependency-free SVG charts sized to their container.
import React, { useEffect, useRef, useState } from 'react';
import { inrShort } from './lib.js';

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export function Legend({ items }) {
  return (
    <div className="legend">
      {items.map((s) => <span key={s.label}><i className={s.line ? 'ln' : ''} style={{ background: s.line ? 'none' : s.color, borderColor: s.color, borderStyle: s.dashed ? 'dashed' : 'solid' }} />{s.label}</span>)}
    </div>
  );
}

/**
 * Bars (grouped or stacked) plus lines over shared x labels.
 * bars: [{ label, color, values }], lines: [{ label, color, values, dashed }]
 */
export function ComboChart({ labels, bars = [], lines = [], stacked = false, height = 260, fmt = inrShort, xfmt = (x) => x, emptyText = 'No data for this period.' }) {
  const [ref, W] = useWidth();
  const [hover, setHover] = useState(null);
  const n = labels.length;
  const all = [];
  if (stacked) {
    for (let i = 0; i < n; i++) {
      const pos = bars.reduce((s, b) => s + Math.max(0, b.values[i] || 0), 0);
      const neg = bars.reduce((s, b) => s + Math.min(0, b.values[i] || 0), 0);
      all.push(pos, neg);
    }
  } else bars.forEach((b) => all.push(...b.values.map((v) => v || 0)));
  lines.forEach((l) => all.push(...l.values.map((v) => v || 0)));
  const hasData = all.some((v) => v !== 0);
  const maxV = niceMax(Math.max(0, ...all));
  const minRaw = Math.min(0, ...all);
  const minV = minRaw < 0 ? -niceMax(-minRaw) : 0;
  const narrow = W < 520;
  const padL = narrow ? 44 : 60, padR = 10, padT = 10, padB = 26;
  const iw = Math.max(10, W - padL - padR), ih = height - padT - padB;
  const y = (v) => padT + ih - ((v - minV) / (maxV - minV)) * ih;
  const band = iw / Math.max(1, n);
  const cx = (i) => padL + band * i + band / 2;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => minV + (maxV - minV) * t);
  const groupW = Math.min(band * 0.72, 64);
  const step = narrow && n > 6 ? Math.ceil(n / 6) : 1;

  const onMove = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - padL) / band);
    setHover(i >= 0 && i < n ? i : null);
  };

  return (
    <div className="chart" ref={ref}>
      <Legend items={[...bars.map((b) => ({ ...b })), ...lines.map((l) => ({ ...l, line: true }))]} />
      {W > 0 && (
        <div className="chartbox" style={{ height }}>
          <svg width={W} height={height} role="img" aria-label={`${[...bars, ...lines].map((s) => s.label).join(', ')} by ${labels.length} periods`}
            onMouseMove={onMove} onMouseLeave={() => setHover(null)} onTouchStart={(e) => onMove(e.touches[0] ? { clientX: e.touches[0].clientX, currentTarget: e.currentTarget } : e)}>
            {ticks.map((t, i) => (
              <g key={i}>
                <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} className={t === 0 ? 'zero' : 'grid'} />
                <text x={padL - 6} y={y(t) + 4} textAnchor="end" className="tick">{fmt(t)}</text>
              </g>
            ))}
            {hover !== null && <rect x={padL + band * hover} y={padT} width={band} height={ih} className="hoverband" />}
            {labels.map((lab, i) => {
              if (stacked) {
                let up = 0, down = 0;
                return (
                  <g key={i}>
                    {bars.map((b) => {
                      const v = b.values[i] || 0;
                      const base = v >= 0 ? up : down;
                      const top = base + v;
                      if (v >= 0) up = top; else down = top;
                      const y1 = y(Math.max(base, top)), y2 = y(Math.min(base, top));
                      return <rect key={b.label} x={cx(i) - groupW / 2} y={y1} width={groupW} height={Math.max(0, y2 - y1)} fill={b.color} rx="1.5" />;
                    })}
                  </g>
                );
              }
              const bw = groupW / Math.max(1, bars.length);
              return (
                <g key={i}>
                  {bars.map((b, j) => {
                    const v = b.values[i] || 0;
                    const y1 = y(Math.max(0, v)), y2 = y(Math.min(0, v));
                    return <rect key={b.label} x={cx(i) - groupW / 2 + j * bw + 1} y={y1} width={Math.max(1, bw - 2)} height={Math.max(0, y2 - y1)} fill={b.color} rx="1.5" />;
                  })}
                </g>
              );
            })}
            {lines.map((l) => (
              <g key={l.label}>
                <polyline fill="none" stroke={l.color} strokeWidth="2.5" strokeDasharray={l.dashed ? '6 5' : undefined} strokeLinejoin="round"
                  points={l.values.map((v, i) => `${cx(i)},${y(v || 0)}`).join(' ')} />
                {l.values.map((v, i) => <circle key={i} cx={cx(i)} cy={y(v || 0)} r={hover === i ? 4.5 : 3} fill="var(--bg)" stroke={l.color} strokeWidth="2" />)}
              </g>
            ))}
            {labels.map((lab, i) => (i % step === 0 ? <text key={i} x={cx(i)} y={height - 8} textAnchor="middle" className="tick">{xfmt(lab)}</text> : null))}
          </svg>
          {!hasData && <p className="chartempty">{emptyText}</p>}
          {hover !== null && hasData && (
            <div className="tip" style={{ left: Math.min(Math.max(cx(hover) - 90, 0), W - 180) }}>
              <b>{xfmt(labels[hover], true)}</b>
              {[...bars, ...lines].map((s) => <span key={s.label}><i style={{ background: s.color }} />{s.label}: <b>{fmt(s.values[hover] || 0, true)}</b></span>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Funnel: each step's bar width relative to the first, with step-to-step conversion. */
export function Funnel({ steps }) {
  const first = steps[0]?.value || 0;
  return (
    <div className="funnel">
      {steps.map((s, i) => (
        <div key={s.label} className="fstep">
          <div className="fhead"><span>{s.label}</span><b>{s.value}</b>{i > 0 && <small>{steps[i - 1].value ? `${Math.round((s.value / steps[i - 1].value) * 100)}%` : '—'}</small>}</div>
          <div className="fbar"><i style={{ width: `${first ? Math.max(2, (s.value / first) * 100) : 0}%` }} /></div>
        </div>
      ))}
    </div>
  );
}
