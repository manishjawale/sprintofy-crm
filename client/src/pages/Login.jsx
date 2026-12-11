import React, { useState } from 'react';
import { useAuth } from '../core.jsx';
import { isNativeApp, getServer, setServer } from '../api.js';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const native = isNativeApp();
  const [server, setSrv] = useState(getServer());
  const [editServer, setEditServer] = useState(native && !getServer());

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    if (native) {
      const url = setServer(/^https?:\/\//.test(server) ? server : `https://${server}`);
      if (!url) { setError('Enter your CRM address, e.g. crm.sprintofy.com'); setBusy(false); return; }
    }
    try { await login(email, password); } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <div className="login">
      <form className="lbox" onSubmit={submit}>
        <div className="brand"><span className="tab">CRM</span><span>Sprintofy</span></div>
        <h1>Sign in</h1>
        <p className="mut">Sales, delivery and management in one place.</p>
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
        <button className="btn red" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="mut small">Forgot your password? Ask your admin to reset it.</p>
      </form>
    </div>
  );
}
