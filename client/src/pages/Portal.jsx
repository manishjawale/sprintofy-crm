// Customer portal: what a customer sees when they sign in.
import React, { useState } from 'react';
import { useAuth, useFetch, useToast, useLocation, Link, matchPath } from '../core.jsx';
import { post } from '../api.js';
import { BILLING, inr, fmtDate, fmtDateTime } from '../lib.js';
import { Pill, Due, Modal, Loading, ErrorNote, PageHead, Empty, Avatar } from '../ui.jsx';
import { InvoicePrint } from './Invoices.jsx';
import { QuoteDocument, QuotePrint, quoteStatus, priceLine } from './Quotes.jsx';
import Account from './Account.jsx';
import { PortalDelivery } from './Delivery.jsx';

const NAV = [['/overview', 'Overview'], ['/tasks', 'Work updates'], ['/delivery', 'Calendar'], ['/quotes', 'Quotations'], ['/invoices', 'Invoices'], ['/account', 'Account']];

export default function PortalApp() {
  const { user, logout } = useAuth();
  const { path } = useLocation();
  const print = matchPath('/invoices/:id/print', path);
  if (print) return <InvoicePrint id={print.id} portal />;
  const qprint = matchPath('/quotes/:id/print', path);
  if (qprint) return <QuotePrint id={qprint.id} portal />;
  const quote = matchPath('/quotes/:id', path);
  const page = quote ? <PortalQuote id={quote.id} /> : path.startsWith('/quotes') ? <PortalQuotes /> : path.startsWith('/tasks') ? <PortalTasks /> : path.startsWith('/delivery') ? <PortalDelivery /> : path.startsWith('/invoices') ? <PortalInvoices /> : path.startsWith('/account') ? <Account /> : <Overview />;
  return (
    <div className="portal">
      <header className="ptop">
        <div className="brand"><span className="tab">Client</span><span>Sprintofy</span></div>
        <nav aria-label="Portal">
          {NAV.map(([p, l]) => <Link key={p} to={p} aria-current={path.startsWith(p) || (p === '/overview' && path === '/') ? 'page' : undefined}>{l}</Link>)}
        </nav>
        <div className="acts"><span className="who"><Avatar name={user.name} /><span>{user.name}<small>{user.customer_name}</small></span></span><button className="btn ghost sm" onClick={logout}>Sign out</button></div>
      </header>
      <main className="main">{page}</main>
    </div>
  );
}

function Overview() {
  const { user } = useAuth();
  const { data, error, reload } = useFetch('/portal/overview');
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (!data) return <Loading />;
  const active = data.packages.filter((p) => p.status === 'Active');
  const monthly = active.reduce((s, p) => s + p.monthly_price, 0);
  const live = data.projects.filter((p) => p.status !== 'Completed');
  return (
    <>
      <PageHead title={`Hello, ${user.name.split(' ')[0]}`} sub={`Here's where everything stands for ${data.customer.name}.`} />
      <div className="kpis">
        <div className="kpi"><span className="l">Active services</span><b>{active.length}</b><span>{monthly ? `${inr(monthly)}/month + GST` : 'no monthly plan'}</span></div>
        <div className="kpi"><span className="l">Projects in progress</span><b>{live.length}</b><span>{data.projects.length - live.length} completed</span></div>
        {data.quotes_pending > 0 && <Link className="kpi lnkcard" to="/quotes"><span className="l">Quotations to review</span><b>{data.quotes_pending}</b><span>awaiting your reply</span></Link>}
        <div className="kpi"><span className="l">Balance due</span><b className={data.billing.overdue ? 'red' : ''}>{inr(data.billing.outstanding)}</b><span>{data.billing.overdue ? `${data.billing.overdue} invoice${data.billing.overdue > 1 ? 's' : ''} overdue` : 'nothing overdue'}</span></div>
      </div>

      <h2 className="sec">Your projects</h2>
      {!data.projects.length ? <p className="none">No projects yet.</p> : (
        <div className="pg">
          {data.projects.map((p) => (
            <article key={p.id} className="pcard" data-s={p.status}>
              <div className="dh"><b className="pn">{p.name}</b><Pill v={p.status} /></div>
              <span className="mut small">{p.service}</span>
              <div className="prog" role="progressbar" aria-valuenow={p.progress} aria-valuemin={0} aria-valuemax={100} aria-label="Progress"><i style={{ width: `${p.progress}%` }} /></div>
              <dl className="meta">
                <dt>Progress</dt><dd>{p.progress}%</dd>
                {p.task_count > 0 && <><dt>Tasks</dt><dd>{p.task_done} of {p.task_count} done</dd></>}
                {p.due_date && <><dt>Target date</dt><dd><Due date={p.due_date} done={p.status === 'Completed'} /></dd></>}
                {p.manager_name && <><dt>Project manager</dt><dd>{p.manager_name}</dd></>}
              </dl>
              {p.task_count > 0 && <Link className="btn ghost sm" to={`/tasks?project_id=${p.id}`}>See updates</Link>}
            </article>
          ))}
        </div>
      )}

      <div className="grid sec">
        <div className="panel">
          <h3>Your services</h3>
          {data.packages.length ? (
            <ul className="list">
              {data.packages.map((p) => (
                <li key={p.id}><span>{p.name}<small>{BILLING[p.billing_type]} · since {fmtDate(p.start_date)}</small></span>
                  <span className="acts small">{p.billing_type !== 'monthly' && <span>{inr(p.one_time_price)} one-time</span>}{p.billing_type !== 'one_time' && <b>{inr(p.monthly_price)}/mo</b>}<Pill v={p.status} /></span></li>
              ))}
            </ul>
          ) : <p className="none">No services yet.</p>}
        </div>
        <div className="panel">
          <h3>Latest updates <Link to="/tasks">All</Link></h3>
          {data.recent_tasks.length ? (
            <ul className="list">{data.recent_tasks.map((t) => <li key={t.id}><span>{t.title}<small>{t.project_name} · {fmtDateTime(t.updated_at)}</small></span><Pill v={t.status} /></li>)}</ul>
          ) : <p className="none">Updates from our team will appear here.</p>}
        </div>
        {data.account_manager && (
          <div className="panel">
            <h3>Your account manager</h3>
            <p className="pp"><Avatar name={data.account_manager.name} /><span><b>{data.account_manager.name}</b><small>{[data.account_manager.phone, data.account_manager.email].filter(Boolean).join(' · ')}</small></span></p>
          </div>
        )}
      </div>
    </>
  );
}

function PortalTasks() {
  const { query } = useLocation();
  const [project, setProject] = useState(query.project_id || '');
  const { data, error, reload } = useFetch(`/portal/tasks${project ? `?project_id=${project}` : ''}`);
  const projects = useFetch('/portal/overview').data?.projects || [];
  const [openId, setOpenId] = useState(null);
  const rows = data || [];
  return (
    <>
      <PageHead title="Work updates" sub="Tasks our team is working on for you. Open one to see the details or leave a comment." />
      {projects.length > 1 && (
        <div className="tools">
          <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
            <option value="">All projects</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
      )}
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : !rows.length ? <Empty title="No updates yet">When our team shares tasks with you, they appear here.</Empty> : (
        <table className="stack">
          <thead><tr><th>Task</th><th>Project</th><th>Status</th><th>Target date</th><th className="num">Comments</th></tr></thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <td data-l="Task"><button className="lnk" onClick={() => setOpenId(t.id)}>{t.title}</button></td>
                <td data-l="Project">{t.project_name}</td>
                <td data-l="Status"><Pill v={t.status} /></td>
                <td data-l="Target date"><Due date={t.due_date} done={t.status === 'Done'} /></td>
                <td data-l="Comments" className="num">{t.comment_count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {openId && <PortalTask id={openId} onClose={() => { setOpenId(null); reload(); }} />}
    </>
  );
}

function PortalTask({ id, onClose }) {
  const toast = useToast();
  const { data: t, error, reload } = useFetch(`/portal/tasks/${id}`);
  const [body, setBody] = useState('');
  const send = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    try { await post(`/portal/tasks/${id}/comments`, { body }); setBody(''); toast('Comment sent to the team'); reload(); } catch (err) { toast(err.message, 'bad'); }
  };
  return (
    <Modal title={t ? t.title : 'Task'} onClose={onClose} wide>
      <ErrorNote error={error} />
      {!t ? <Loading /> : (
        <>
          <div className="acts"><Pill v={t.status} /><span className="mut">{t.project_name}</span>{t.due_date && <span>Target: <Due date={t.due_date} done={t.status === 'Done'} /></span>}</div>
          {t.description && <p className="sec prewrap">{t.description}</p>}
          <div className="sec">
            <h3>Conversation</h3>
            <ul className="tl">
              {t.comments.map((k) => <li key={k.id}><time>{fmtDateTime(k.created_at)}</time><div><b>{k.from_customer ? 'You' : k.user_name}</b>{!k.from_customer && <span className="mut"> · Sprintofy team</span>}<p className="prewrap">{k.body}</p></div></li>)}
              {!t.comments.length && <p className="none">No messages yet.</p>}
            </ul>
            <form className="logf one" onSubmit={send}>
              <textarea rows={2} placeholder="Ask a question or give feedback…" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Comment" />
              <button className="btn sm red">Send</button>
            </form>
          </div>
        </>
      )}
    </Modal>
  );
}

function PortalInvoices() {
  const { data, error, reload } = useFetch('/portal/invoices');
  const rows = data || [];
  return (
    <>
      <PageHead title="Invoices" sub="Open an invoice to view, print or save it as PDF." />
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : !rows.length ? <Empty title="No invoices yet">Invoices appear here once they are issued.</Empty> : (
        <table className="stack">
          <thead><tr><th>Invoice</th><th>Date</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((i) => (
              <tr key={i.id}>
                <td data-l="Invoice"><Link className="lnk" to={`/invoices/${i.id}/print`}>{i.number}</Link></td>
                <td data-l="Date">{fmtDate(i.issue_date)}</td>
                <td data-l="Due"><Due date={i.due_date} done={i.status === 'Paid'} /></td>
                <td data-l="Total" className="num">{inr(i.total)}</td>
                <td data-l="Balance" className="num">{i.balance > 0 ? <b className={i.is_overdue ? 'red' : ''}>{inr(i.balance)}</b> : '—'}</td>
                <td data-l="Status"><Pill v={i.is_overdue ? 'Overdue' : i.status} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function PortalQuotes() {
  const { data, error, reload } = useFetch('/portal/quotes');
  const rows = data || [];
  return (
    <>
      <PageHead title="Quotations" sub="Proposals we have sent you. Open one to read it, then accept or decline." />
      <ErrorNote error={error} retry={reload} />
      {!data ? <Loading /> : !rows.length ? <Empty title="No quotations yet">When we send you a quotation, it appears here.</Empty> : (
        <table className="stack">
          <thead><tr><th>Quotation</th><th>Date</th><th>Valid until</th><th className="num">Price</th><th className="num">Total</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id}>
                <td data-l="Quotation"><Link className="lnk" to={`/quotes/${q.id}`}>{q.number}</Link>{q.title && <small className="mut blk">{q.title}</small>}</td>
                <td data-l="Date">{fmtDate(q.issue_date)}</td>
                <td data-l="Valid until">{fmtDate(q.valid_until)}</td>
                <td data-l="Price" className="num">{priceLine(q)}</td>
                <td data-l="Total" className="num"><b>{inr(q.total)}</b></td>
                <td data-l="Status"><Pill v={quoteStatus(q)} label={q.status === 'Sent' && !q.is_expired ? 'Awaiting your reply' : undefined} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function PortalQuote({ id }) {
  const toast = useToast();
  const { data: q, error, reload } = useFetch(`/portal/quotes/${id}`);
  const [answer, setAnswer] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  if (error) return <><Link className="back" to="/quotes">← Quotations</Link><ErrorNote error={error} retry={reload} /></>;
  if (!q) return <Loading />;
  const open = q.status === 'Sent' && !q.is_expired;
  const send = async () => {
    setBusy(true);
    try {
      await post(`/portal/quotes/${id}/respond`, { status: answer, note });
      toast(answer === 'Accepted' ? 'Thank you! We have your approval and will be in touch.' : 'Thanks for letting us know.');
      setAnswer(null); reload();
    } catch (e) { toast(e.message, 'bad'); }
    setBusy(false);
  };
  return (
    <>
      <Link className="back" to="/quotes">← Quotations</Link>
      <PageHead title={q.number} sub={`${q.title ? `${q.title} · ` : ''}valid until ${fmtDate(q.valid_until)}`}>
        <Pill v={quoteStatus(q)} />
        <Link className="btn ghost" to={`/quotes/${id}/print`}>Print / PDF</Link>
        {open && <button className="btn ghost" onClick={() => setAnswer('Rejected')}>Decline</button>}
        {open && <button className="btn red" onClick={() => setAnswer('Accepted')}>Accept quotation</button>}
      </PageHead>
      {q.is_expired && <p className="qinfo small">This quotation has expired. Please contact your account manager for an updated one.</p>}
      {q.responded_at && <p className="qinfo small">{q.status} by {q.responded_by} on {fmtDate(q.responded_at.slice(0, 10))}{q.response_note ? ` — “${q.response_note}”` : ''}</p>}
      <QuoteDocument q={q} />
      {open && (
        <div className="acts sec">
          <button className="btn ghost" onClick={() => setAnswer('Rejected')}>Decline</button>
          <button className="btn red" onClick={() => setAnswer('Accepted')}>Accept quotation</button>
        </div>
      )}
      {answer && (
        <Modal title={answer === 'Accepted' ? `Accept ${q.number}?` : `Decline ${q.number}?`} onClose={() => setAnswer(null)}>
          <div className="form">
            {answer === 'Accepted'
              ? <p>You are approving <b>{priceLine(q)}</b>{q.tax_rate > 0 ? ' plus GST' : ''}, first bill {inr(q.total)}, on the terms shown. We will send the invoice and get started.</p>
              : <p className="mut">Let us know why, so we can send a better proposal.</p>}
            <label className="fld"><span>{answer === 'Accepted' ? 'Message (optional)' : 'Reason (optional)'}</span>
              <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={answer === 'Accepted' ? 'Preferred start date, contact person…' : 'Budget, timing, scope…'} /></label>
            <div className="acts"><span className="sp" /><button type="button" className="btn ghost" onClick={() => setAnswer(null)}>Cancel</button>
              <button type="button" className="btn red" disabled={busy} onClick={send}>{busy ? 'Sending…' : answer === 'Accepted' ? 'Yes, accept' : 'Decline quotation'}</button></div>
          </div>
        </Modal>
      )}
    </>
  );
}
