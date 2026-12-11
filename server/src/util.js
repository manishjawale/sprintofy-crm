export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const bad = (msg) => new HttpError(400, msg);
export const forbidden = (msg = 'You do not have permission to do that.') => new HttpError(403, msg);
export const notFound = (what = 'Record') => new HttpError(404, `${what} not found.`);

/** Wrap an async route handler so rejections reach the error middleware. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const STAGES = ['Qualified', 'Proposal sent', 'Negotiation', 'Won', 'Lost'];
export const OPEN_STAGES = STAGES.slice(0, 3);
export const LEAD_STATUSES = ['New', 'Contacted', 'Follow-up', 'Meeting booked', 'Qualified', 'Converted', 'Lost'];
export const BILLING_TYPES = ['one_time', 'monthly', 'monthly_plus_one_time'];
export const SUB_STATUSES = ['Active', 'Paused', 'Cancelled', 'Completed'];
export const INVOICE_STATUSES = ['Draft', 'Sent', 'Partially paid', 'Paid', 'Cancelled'];
export const PROJECT_STATUSES = ['Planning', 'Design', 'Development', 'Testing', 'Ongoing', 'On hold', 'Completed'];
export const TASK_STATUSES = ['To do', 'In progress', 'Review', 'Done'];
export const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
export const NOTE_KINDS = ['Call', 'Email', 'Meeting', 'WhatsApp', 'Note'];
export const ACTIVITY_KINDS = ['Call', 'Email', 'Meeting', 'WhatsApp', 'Note', 'Follow-up'];

/** Round to 2 decimals (money). */
export const money = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Validate and pick fields from a request body.
 * spec: { field: { type, required, max, values, min } }
 * types: string, text, email, enum, number, int, date, bool, intArray, id
 * With partial=true, only fields present in body are returned (for PATCH-style updates).
 */
export function clean(body, spec, { partial = false } = {}) {
  if (!body || typeof body !== 'object') throw bad('Request body must be JSON.');
  const out = {};
  for (const [key, rule] of Object.entries(spec)) {
    const label = rule.label || key.replace(/_/g, ' ');
    const present = Object.prototype.hasOwnProperty.call(body, key);
    let v = body[key];
    if (!present) {
      if (rule.required && !partial) throw bad(`${label} is required.`);
      continue;
    }
    switch (rule.type) {
      case 'string':
      case 'text':
      case 'email': {
        v = v == null ? '' : String(v).trim();
        const max = rule.max || (rule.type === 'text' ? 5000 : 200);
        if (v.length > max) throw bad(`${label} must be at most ${max} characters.`);
        if (rule.required && !v) throw bad(`${label} is required.`);
        if (rule.type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw bad(`${label} is not a valid email.`);
        if (rule.type === 'email') v = v.toLowerCase();
        break;
      }
      case 'enum':
        if ((v === '' || v == null) && !rule.required) { v = rule.nullable ? null : ''; break; }
        if (!rule.values.includes(v)) throw bad(`${label} must be one of: ${rule.values.join(', ')}.`);
        break;
      case 'number':
      case 'int': {
        if (v === '' || v == null) {
          if (rule.required) throw bad(`${label} is required.`);
          v = rule.nullable ? null : 0;
          break;
        }
        v = Number(v);
        if (!Number.isFinite(v)) throw bad(`${label} must be a number.`);
        if (rule.type === 'int' && !Number.isInteger(v)) throw bad(`${label} must be a whole number.`);
        if (rule.min != null && v < rule.min) throw bad(`${label} must be at least ${rule.min}.`);
        if (rule.maxN != null && v > rule.maxN) throw bad(`${label} must be at most ${rule.maxN}.`);
        break;
      }
      case 'id':
        if (v === '' || v == null) {
          if (rule.required) throw bad(`${label} is required.`);
          v = null;
          break;
        }
        v = Number(v);
        if (!Number.isInteger(v) || v < 1) throw bad(`${label} is invalid.`);
        break;
      case 'date':
        if (v === '' || v == null) {
          if (rule.required) throw bad(`${label} is required.`);
          v = null;
          break;
        }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v)) || Number.isNaN(Date.parse(v))) throw bad(`${label} must be a date (YYYY-MM-DD).`);
        break;
      case 'datetime': {
        if (v === '' || v == null) {
          if (rule.required) throw bad(`${label} is required.`);
          v = null;
          break;
        }
        // Must carry a time zone (Z or +05:30) so the moment is unambiguous.
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(String(v)) || Number.isNaN(Date.parse(v))) throw bad(`${label} must be a date and time.`);
        v = new Date(v).toISOString();
        break;
      }
      case 'bool':
        v = v === true || v === 'true' || v === 1;
        break;
      case 'intArray':
        if (!Array.isArray(v)) throw bad(`${label} must be a list.`);
        v = [...new Set(v.map(Number))];
        if (v.some((x) => !Number.isInteger(x) || x < 1)) throw bad(`${label} contains an invalid id.`);
        if (v.length > (rule.maxItems || 200)) throw bad(`${label} has too many items.`);
        break;
      default:
        throw new Error(`Unknown rule type ${rule.type}`);
    }
    out[key] = v;
  }
  return out;
}

export function idParam(req) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) throw notFound();
  return id;
}
