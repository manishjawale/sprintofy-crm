export const STAGES = ['Qualified', 'Proposal sent', 'Negotiation', 'Won', 'Lost'];
export const OPEN_STAGES = STAGES.slice(0, 3);
export const LEAD_STATUSES = ['New', 'Contacted', 'Follow-up', 'Meeting booked', 'Qualified', 'Converted', 'Lost'];
export const OPEN_LEAD_STATUSES = ['New', 'Contacted', 'Follow-up', 'Meeting booked', 'Qualified'];
export const ACTIVITY_KINDS = ['Call', 'Email', 'Meeting', 'WhatsApp', 'Note', 'Follow-up'];
export const BILLING = { one_time: 'One-time', monthly: 'Monthly', monthly_plus_one_time: 'Monthly + one-time' };
export const SUB_STATUSES = ['Active', 'Paused', 'Cancelled', 'Completed'];
export const INVOICE_STATUSES = ['Draft', 'Sent', 'Partially paid', 'Paid', 'Cancelled'];

/** Price text for a package: "₹45,000 one-time", "₹15,000/month", "₹10,000 + ₹12,000/month". */
export function priceText(p) {
  if (!p) return '';
  if (p.billing_type === 'one_time') return `${inr(p.one_time_price)} one-time`;
  if (p.billing_type === 'monthly') return `${inr(p.monthly_price)}/month`;
  return `${inr(p.one_time_price)} + ${inr(p.monthly_price)}/month`;
}
export const thisMonth = () => todayISO().slice(0, 7);
export const monthLong = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const PROJECT_STATUSES = ['Planning', 'Design', 'Development', 'Testing', 'Ongoing', 'On hold', 'Completed'];
export const TASK_STATUSES = ['To do', 'In progress', 'Review', 'Done'];
export const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
export const NOTE_KINDS = ['Call', 'Email', 'Meeting', 'WhatsApp', 'Note'];
export const ROLES = [
  { value: 'admin', label: 'Super admin', help: 'Everything: people, roles, packages, company settings' },
  { value: 'manager', label: 'Manager', help: 'All leads, deals, customers, billing, projects, tasks and teams' },
  { value: 'sales', label: 'Sales', help: 'Own leads, deals and customers; creates customers and picks packages' },
  { value: 'operations', label: 'Operations', help: 'Projects, customer contacts, and tasks assigned to them or their teams' },
];

export const TONE = {
  New: 's', Contacted: 's', 'Follow-up': 'w', 'Meeting booked': 'g', Converted: 'g',
  Scheduled: 's', 'No-show': 'r', telecaller: 'w',
  Interested: 's', 'Call back': 's', 'No answer': 'w', Busy: 'w', 'Switched off': 'w', 'Not interested': 'r', 'Wrong number': 'r',
  Active: 'g', Inactive: '', Paused: 'w', Cancelled: 'r',
  Draft: '', Sent: 's', 'Partially paid': 'w', Paid: 'g', Overdue: 'r', Accepted: 'g', Rejected: 'r', Expired: 'w',
  one_time: '', monthly: 's', monthly_plus_one_time: 'w',
  Qualified: 's', 'Proposal sent': 's', Negotiation: 'w', Won: 'g', Lost: 'r',
  Planning: '', Design: 's', Development: 's', Testing: 'w', Ongoing: 'g', 'On hold': 'r', Completed: '',
  'To do': '', 'In progress': 's', Review: 'w', Done: 'g',
  Low: '', Medium: 's', High: 'w', Urgent: 'r',
  admin: 'r', manager: 'w', sales: 's', operations: 'g', customer: '',
};

const pad = (n) => String(n).padStart(2, '0');
export const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const addDays = (iso, n) => { const d = new Date(`${iso}T00:00:00`); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export const inr = (n) => {
  const v = Math.round(Number(n) || 0);
  return (v < 0 ? '−₹' : '₹') + Math.abs(v).toLocaleString('en-IN');
};
export function inrShort(n) {
  n = Number(n) || 0;
  const sign = n < 0 ? '−' : '';
  const a = Math.abs(n);
  const f = (v, s) => `${sign}₹${(+v.toFixed(v < 10 ? 2 : 1)).toLocaleString('en-IN')}${s}`;
  return a >= 1e7 ? f(a / 1e7, ' Cr') : a >= 1e5 ? f(a / 1e5, ' L') : inr(n);
}
export function fmtDate(iso) {
  if (!iso) return '—';
  const s = String(iso).slice(0, 10);
  const d = new Date(`${s}T00:00:00`);
  const sameYear = s.slice(0, 4) === todayISO().slice(0, 4);
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: sameYear ? undefined : 'numeric' });
}
export const fmtDateTime = (ts) => (ts ? new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export function daysFrom(iso) {
  if (!iso) return null;
  return Math.round((new Date(`${String(iso).slice(0, 10)}T00:00:00`) - new Date(`${todayISO()}T00:00:00`)) / 864e5);
}
export function relDay(iso) {
  const x = daysFrom(iso);
  if (x === null) return '';
  return x === 0 ? 'today' : x === 1 ? 'tomorrow' : x < 0 ? `${-x}d overdue` : `in ${x}d`;
}
export const monthLabel = (ym) => new Date(`${ym}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
export const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');

/* ---- times (device local time; the team works in one time zone) ---- */
export const fmtTime = (ts) => (ts ? new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : '');
const localDay = (t) => `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
/** Value for <input type="datetime-local">. */
export const toLocalInput = (ts) => { const t = new Date(ts); return `${localDay(t)}T${pad(t.getHours())}:${pad(t.getMinutes())}`; };
/** <input type="datetime-local"> value → ISO string with zone. */
export const fromLocalInput = (v) => (v ? new Date(v).toISOString() : null);
/** "Today, 4:00 pm", "Tomorrow, 11:00 am", "Mon 8 Dec, 11:00 am" */
export function whenText(ts) {
  if (!ts) return '';
  const t = new Date(ts), dd = daysFrom(localDay(t));
  const day = dd === 0 ? 'Today' : dd === 1 ? 'Tomorrow' : dd === -1 ? 'Yesterday' : t.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  return `${day}, ${fmtTime(t)}`;
}
/** "5 min ago", "3 h ago", "2 d ago" */
export function ago(ts) {
  if (!ts) return '';
  const m = Math.round((Date.now() - new Date(ts)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} d ago`;
}
export const duration = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}m ${pad(sec % 60)}s` : `${sec || 0}s`);
export const telHref = (phone) => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
export const waHref = (phone) => { const d = String(phone || '').replace(/\D/g, ''); return `https://wa.me/${d.length === 10 ? `91${d}` : d}`; };
