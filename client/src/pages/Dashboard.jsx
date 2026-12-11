// Owner's dashboard: today's home screen plus the business overview.
import React from 'react';
import { useLocation, navigate } from '../core.jsx';
import Analytics from './Analytics.jsx';
import Home from './Home.jsx';

export default function Dashboard() {
  const { query } = useLocation();
  const tab = query.tab === 'overview' ? 'overview' : 'home';
  return (
    <>
      <div className="tabs" role="tablist" aria-label="Dashboard">
        <button role="tab" aria-selected={tab === 'home'} className={tab === 'home' ? 'on' : ''} onClick={() => navigate('/dashboard', { replace: true })}>Home</button>
        <button role="tab" aria-selected={tab === 'overview'} className={tab === 'overview' ? 'on' : ''} onClick={() => navigate('/dashboard?tab=overview', { replace: true })}>Business overview</button>
      </div>
      {tab === 'overview' ? <Analytics /> : <Home />}
    </>
  );
}
