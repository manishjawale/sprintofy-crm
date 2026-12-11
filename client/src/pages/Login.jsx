import React, { useEffect, useState } from 'react';
import { useAuth } from '../core.jsx';
import { post, isNativeApp, getServer, setServer } from '../api.js';

export default function Login() {
  const { login, verifyCode } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState(null); // set once the code has been emailed
  const [code, setCode] = useState('');
  const [wait, setWait] = useState(0);
  const [info, setInfo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const native = isNativeApp();
  const [server, setSrv] = useState(getServer());
  const [editServer, setEditServer] = useState(native && !getServer());

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(''); setInfo('');
    if (native) {
      const url = setServer(/^https?:\/\//.test(server) ? server : `https://${server}`);
      if (!url) { setError('Enter your CRM address, e.g. crm.sprintofy.com'); setBusy(false); return; }
    }
    try {
      const next = await login(email, password);
      if (next) { setStep(next); setWait(next.resend_in); setCode(''); setBusy(false); }
    } catch (err) { setError(err.message); setBusy(false); }
  };

  const verify = async (value) => {
    setBusy(true); setError(''); setInfo('');
    try { await verifyCode(step.challenge, value); } catch (err) { setError(err.message); setCode(''); setBusy(false); }
  };

  const typed = (value) => {
    const digits = value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    if (digits.length === 6 && !busy) verify(digits);
  };

  const resend = async () => {
    setError(''); setInfo('');
    try { const r = await post('/auth/login/resend', { challenge: step.challenge }); setWait(r.resend_in); setStep({ ...step, dev_code: r.dev_code }); setInfo('A new code is on its way.'); }
    catch (err) { setError(err.message); }
  };

  return (
    <div className="login">
      <aside className="lart" aria-hidden="true">
        <div className="brand"><span className="tab">CRM</span><span>Sprintofy</span></div>
        <div>
          <h2>Every lead, project and rupee in one place.</h2>
          <p>Sales, delivery, billing and your customers, working from the same page.</p>
        </div>
        <small>Protected by an email code at every sign-in.</small>
      </aside>
      {step ? (
        <form className="lbox" onSubmit={(e) => { e.preventDefault(); verify(code); }}>
          <h1>Check your email</h1>
          <p className="mut">We sent a 6-digit code to <b>{step.email}</b>. It works for {Math.round(step.expires_in / 60)} minutes.</p>
          {step.dev_code && <p className="notice static">Email is not set up yet. Your code is <b>{step.dev_code}</b></p>}
          <label className="fld"><span>Sign-in code</span>
            <input className="otp" inputMode="numeric" autoComplete="one-time-code" autoFocus value={code} onChange={(e) => typed(e.target.value)} placeholder="••••••" />
          </label>
          {error && <div className="err" role="alert">{error}</div>}
          {info && <p className="ok small" role="status">{info}</p>}
          <button className="btn red" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Verify and sign in'}</button>
          <div className="lrow">
            <button type="button" className="lnk" onClick={() => { setStep(null); setError(''); setBusy(false); }}>← Back</button>
            <button type="button" className="lnk" disabled={wait > 0} onClick={resend}>{wait > 0 ? `Resend in ${wait}s` : 'Resend code'}</button>
          </div>
          <p className="mut small">You stay signed in for 7 days.</p>
        </form>
      ) : (
        <form className="lbox" onSubmit={submit}>
          <h1>Welcome back</h1>
          <p className="mut">Sign in to your workspace.</p>
          {native && (editServer ? (
            <label className="fld"><span>CRM address</span>
              <input type="url" inputMode="url" autoCapitalize="off" placeholder="crm.sprintofy.com" required value={server} onChange={(e) => setSrv(e.target.value)} />
            </label>
          ) : <p className="mut small">Server: {server} · <button type="button" className="lnk" onClick={() => setEditServer(true)}>change</button></p>)}
          <label className="fld"><span>Work email</span>
            <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <label className="fld"><span>Password</span>
            <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          {error && <div className="err" role="alert">{error}</div>}
          <button className="btn red" disabled={busy}>{busy ? 'Please wait…' : 'Continue'}</button>
          <p className="mut small">Forgot your password? Ask your admin to reset it.</p>
        </form>
      )}
    </div>
  );
}
