import React, { useEffect, useState } from 'react';
import { useAuth, useLocation, Link, navigate, matchPath } from './core.jsx';
import { Avatar } from './ui.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Leads from './pages/Leads.jsx';
import Deals from './pages/Deals.jsx';
import Customers from './pages/Customers.jsx';
import Performance from './pages/Performance.jsx';
import Tasks from './pages/Tasks.jsx';
import Projects from './pages/Projects.jsx';
import Invoices, { InvoicePrint } from './pages/Invoices.jsx';
import Quotes, { QuotePrint } from './pages/Quotes.jsx';
import CallDesk from './pages/CallDesk.jsx';
import Meetings from './pages/Meetings.jsx';
import Packages from './pages/Packages.jsx';
import Teams from './pages/Teams.jsx';
import Users from './pages/Users.jsx';
import Settings from './pages/Settings.jsx';
import Roles from './pages/Roles.jsx';
import Lists from './pages/Lists.jsx';
import Expenses from './pages/Expenses.jsx';
import Delivery from './pages/Delivery.jsx';
import { MyDay, Workload } from './pages/Work.jsx';
import { Icon } from './icons.jsx';
import { isNativeApp } from './api.js';
import TopBar from './topbar.jsx';
import Account, { ForcePasswordChange } from './pages/Account.jsx';
import PortalApp from './pages/Portal.jsx';

/** Menu items, each shown only if the signed-in role has one of the listed permissions. */
const NAV = [
  { path: '/dashboard', label: 'Dashboard', perms: ['dashboard.view'], el: Dashboard },
  { path: '/my-day', label: 'My day', perms: ['tasks.view.all', 'tasks.view.assigned', 'delivery.view.all', 'delivery.view.own', 'meetings.view.own', 'meetings.view.all', 'leads.view.own', 'leads.view.all'], el: MyDay },
  { group: 'Sales' },
  { path: '/calls', label: 'Call desk', perms: ['calls.make', 'calls.view.all'], el: CallDesk },
  { path: '/meetings', label: (can) => (can('meetings.view.all') || can('meetings.manage') ? 'Meetings' : 'My meetings'), perms: ['meetings.view.own', 'meetings.view.all', 'meetings.manage', 'calls.make'], el: Meetings },
  { path: '/leads', label: (can) => (can('leads.view.all') ? 'Leads' : 'My leads'), perms: ['leads.view.all', 'leads.view.own'], el: Leads },
  { path: '/deals', label: (can) => (can('deals.view.all') ? 'Deals' : 'My deals'), perms: ['deals.view.all', 'deals.view.own'], el: Deals },
  { path: '/customers', label: (can) => (can('customers.view.all') ? 'Customers' : 'My customers'), perms: ['customers.view.all', 'customers.view.own'], el: Customers },
  { path: '/quotes', label: (can) => (can('quotes.view.all') || can('quotes.manage.all') ? 'Quotations' : 'My quotations'), perms: ['quotes.view.all', 'quotes.view.own', 'quotes.manage.all', 'quotes.manage.own'], el: Quotes },
  { path: '/performance', label: (can) => (can('performance.view.all') ? 'Performance' : 'My performance'), perms: ['performance.view.all', 'performance.view.own'], el: Performance },
  { group: 'Delivery' },
  { path: '/delivery', label: 'Delivery calendar', perms: ['delivery.view.all', 'delivery.view.own'], el: Delivery },
  { path: '/tasks', label: (can) => (can('tasks.view.all') ? 'Tasks' : 'My tasks'), perms: ['tasks.view.all', 'tasks.view.assigned'], el: Tasks },
  { path: '/projects', label: 'Projects', perms: ['projects.view'], el: Projects },
  { path: '/teams', label: 'Teams', perms: ['teams.view.all', 'teams.view.own'], el: Teams },
  { group: 'Billing' },
  { path: '/invoices', label: 'Invoices', perms: ['invoices.view', 'invoices.manage'], el: Invoices },
  { path: '/expenses', label: 'Expenses', perms: ['expenses.view', 'expenses.manage'], el: Expenses },
  { path: '/packages', label: 'Packages', perms: ['packages.view', 'packages.manage'], el: Packages },
  { group: 'Admin' },
  { path: '/workload', label: 'Workload & handover', perms: ['work.reassign'], el: Workload },
  { path: '/users', label: 'People', perms: ['users.view', 'users.manage'], el: Users },
  { path: '/roles', label: 'Roles & access', perms: ['roles.manage'], el: Roles }, // only the super admin has every permission
  { path: '/lists', label: 'Lists', perms: ['settings.manage'], el: Lists },
  { path: '/settings', label: 'Company settings', perms: ['settings.manage'], el: Settings },
];

// Bottom tab bar on phones: the first four of these the person can use, plus "More".
const PHONE_TABS = ['/dashboard', '/my-day', '/calls', '/leads', '/meetings', '/customers', '/delivery', '/tasks', '/deals', '/projects', '/invoices', '/performance'];

/** Android hardware back button goes back in the app instead of closing it. */
function useAndroidBack() {
  useEffect(() => {
    if (!isNativeApp()) return undefined;
    let handle = null, gone = false;
    import('@capacitor/app').then(({ App: CapApp }) => {
      if (gone) return;
      handle = CapApp.addListener('backButton', ({ canGoBack }) => {
        const sheet = document.querySelector('.sheet-ov');
        if (sheet) { sheet.click(); return; }
        const close = document.querySelector('.ov .dh .btn');
        if (close) { close.click(); return; }
        if (canGoBack) window.history.back(); else CapApp.exitApp();
      });
    }).catch(() => {});
    return () => { gone = true; Promise.resolve(handle).then((h) => h?.remove?.()); };
  }, []);
}

export default function App() {
  const { user, ready, can, logout } = useAuth();
  const { path } = useLocation();
  const [more, setMore] = useState(false);
  useAndroidBack();
  useEffect(() => setMore(false), [path]);
  const isCustomer = user?.role === 'customer';

  const items = user && !isCustomer ? NAV.filter((n) => n.path && can(...n.perms)) : [];
  const preferred = ['/dashboard', '/leads', '/calls', '/tasks'];
  const home = isCustomer ? '/overview' : (preferred.find((h) => items.some((n) => n.path === h)) || items[0]?.path || '/account');
  useEffect(() => {
    if (user && (path === '/' || path === '/login')) navigate(home, { replace: true });
  }, [user, path, home]);

  if (!ready) return <div className="boot">Loading…</div>;
  if (!user) return <Login />;
  if (user.must_change_password) return <ForcePasswordChange />;
  if (isCustomer) return <PortalApp />;

  const print = matchPath('/invoices/:id/print', path);
  if (print && can('invoices.view', 'invoices.manage')) return <InvoicePrint id={print.id} />;
  const qprint = matchPath('/quotes/:id/print', path);
  if (qprint && can('quotes.view.all', 'quotes.view.own', 'quotes.manage.all', 'quotes.manage.own')) return <QuotePrint id={qprint.id} />;

  let Page = null, params = {};
  for (const n of items) {
    const p = matchPath(n.path, path) || matchPath(`${n.path}/:id`, path);
    if (p) { Page = n.el; params = p; break; }
  }
  if (matchPath('/account', path)) Page = Account;

  const tabs = PHONE_TABS.map((p) => items.find((n) => n.path === p)).filter(Boolean).slice(0, 4);

  // Show group headings only when the role has something in that group.
  const menu = [];
  let pendingGroup = null;
  for (const n of NAV) {
    if (n.group) pendingGroup = n;
    else if (items.includes(n)) {
      if (pendingGroup) { menu.push(pendingGroup); pendingGroup = null; }
      menu.push(n);
    }
  }

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><span className="tab">CRM</span><span>Sprintofy</span></div>
        <nav aria-label="Main">
          {menu.map((n) => n.group ? <span key={n.group} className="grp">{n.group}</span> : (
            <Link key={n.path} to={n.path} aria-current={path === n.path || path.startsWith(`${n.path}/`) ? 'page' : undefined}>
              <Icon name={n.path.slice(1)} />{typeof n.label === 'function' ? n.label(can) : n.label}
            </Link>
          ))}
        </nav>
        <div className="me">
          <Link to="/account" className="who" aria-current={path === '/account' ? 'page' : undefined}>
            <Avatar name={user.name} />
            <span>{user.name}<small>{user.role_label}{user.title ? ` · ${user.title}` : ''}</small></span>
          </Link>
          <button className="btn ghost sm" onClick={logout}>Sign out</button>
        </div>
      </aside>
      <nav className="bnav" aria-label="Quick">
        {tabs.map((n) => (
          <Link key={n.path} to={n.path} aria-current={path === n.path || path.startsWith(`${n.path}/`) ? 'page' : undefined}>
            <Icon name={n.path.slice(1)} /><span>{shortLabel(n, can)}</span>
          </Link>
        ))}
        <button type="button" className={more ? 'on' : ''} onClick={() => setMore(!more)} aria-expanded={more}><Icon name="more" /><span>More</span></button>
      </nav>
      {more && (
        <div className="sheet-ov" onClick={() => setMore(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="All sections">
            <div className="sheet-me"><Avatar name={user.name} /><span><b>{user.name}</b><small>{user.role_label}</small></span></div>
            <div className="sheet-grid">
              {items.map((n) => <Link key={n.path} to={n.path}><Icon name={n.path.slice(1)} /><span>{typeof n.label === 'function' ? n.label(can) : n.label}</span></Link>)}
              <Link to="/account"><Icon name="account" /><span>Account</span></Link>
            </div>
            <button className="btn ghost" style={{ width: '100%' }} onClick={logout}>Sign out</button>
          </div>
        </div>
      )}
      <main className="main">
        <TopBar />
        {Page ? <Page params={params} key={path} /> : (
          <div className="empty"><h2>Page not available</h2><p>This page doesn&apos;t exist or your role doesn&apos;t have access to it.</p><Link className="btn" to={home}>Go to start</Link></div>
        )}
      </main>
    </div>
  );
}

const SHORT = { '/delivery': 'Calendar', '/dashboard': 'Home', '/performance': 'Targets', '/calls': 'Calls', '/meetings': 'Meetings' };
function shortLabel(n, can) {
  if (SHORT[n.path]) return SHORT[n.path];
  const l = typeof n.label === 'function' ? n.label(can) : n.label;
  const s = l.replace(/^My /, '');
  return s.charAt(0).toUpperCase() + s.slice(1);
}
