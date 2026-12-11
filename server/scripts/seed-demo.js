// Loads sample people, leads, packages, customers, deals, projects, tasks and invoices so you can try the app.
// Every demo account uses the password in DEMO_PASSWORD (default: Demo@12345).
// Refuses to run if the database already has customers or deals, so it never mixes with real data.
import { pool, tx, one } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { addDemoDelivery } from './demo-delivery.js';
import { today } from '../src/config.js';
import { recalc } from '../src/routes/invoices.js';

const d = (offset) => {
  const x = new Date(`${today()}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + offset);
  return x.toISOString().slice(0, 10);
};
const monthStart = (offsetMonths) => {
  const t = today();
  const x = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7) - 1 + offsetMonths, 1));
  return x.toISOString().slice(0, 10);
};

const PEOPLE = [
  ['Priya Sharma', 'priya@demo.sprintofy.local', 'manager', 'Head of Sales', 0],
  ['Vikram Rao', 'vikram@demo.sprintofy.local', 'manager', 'Delivery Head', 0],
  ['Rohan Mehta', 'rohan@demo.sprintofy.local', 'sales', 'Business Development Executive', 800000],
  ['Ananya Iyer', 'ananya@demo.sprintofy.local', 'sales', 'Business Development Executive', 1000000],
  ['Karan Malhotra', 'karan@demo.sprintofy.local', 'sales', 'Sales Executive', 600000],
  ['Sneha Kulkarni', 'sneha@demo.sprintofy.local', 'operations', 'Project Manager', 0],
  ['Arjun Nair', 'arjun@demo.sprintofy.local', 'operations', 'Tech Lead', 0],
  ['Meera Joshi', 'meera@demo.sprintofy.local', 'operations', 'Digital Marketing Lead', 0],
  ['Farhan Shaikh', 'farhan@demo.sprintofy.local', 'operations', 'Flutter Developer', 0],
  ['Divya Reddy', 'divya@demo.sprintofy.local', 'operations', 'UI/UX Designer', 0],
  ['Pooja Patil', 'pooja@demo.sprintofy.local', 'telecaller', 'Telecaller', 0],
  ['Imran Khan', 'imran@demo.sprintofy.local', 'telecaller', 'Telecaller', 0],
];

const PACKAGES = [
  ['Business Website', 'Website development', 'one_time', 45000, 0, 'Up to 8 pages, responsive, contact form, basic on-page SEO', 'Up to 8 pages\nMobile responsive\nContact form + WhatsApp button\nBasic on-page SEO\n1 year hosting'],
  ['E-commerce Website', 'Website development', 'one_time', 150000, 0, 'WooCommerce / Shopify store with payment gateway', 'Up to 200 products\nRazorpay / PayU\nOrder & inventory admin\nShipping integration'],
  ['Website + AMC', 'Website development', 'monthly_plus_one_time', 60000, 3000, 'Business website plus monthly maintenance, backups and small changes', 'Business website\nMonthly backups & updates\n4 hours of changes / month'],
  ['SEO Starter', 'Digital marketing', 'monthly', 0, 15000, '15 keywords, on-page + local SEO, monthly report', '15 target keywords\nGoogle Business Profile\n4 blog posts / month\nMonthly report'],
  ['SEO Growth', 'Digital marketing', 'monthly', 0, 30000, '40 keywords, content and link building', '40 target keywords\n8 blog posts / month\nLink building\nFortnightly report'],
  ['Social Media Management', 'Digital marketing', 'monthly', 0, 20000, 'Instagram + Facebook + LinkedIn, 12 posts a month', '12 posts / month\n4 reels / month\nCommunity management'],
  ['Google Ads Management', 'Digital marketing', 'monthly_plus_one_time', 10000, 12000, 'Campaign setup plus monthly management (ad spend billed separately)', 'Account & conversion setup\nSearch + Performance Max\nWeekly optimisation'],
  ['Mobile App (Flutter)', 'Mobile app', 'one_time', 600000, 0, 'Android + iOS app with admin panel', 'Android + iOS\nAdmin panel\nPush notifications\nStore publishing'],
  ['App Maintenance', 'Mobile app', 'monthly', 0, 15000, 'Bug fixes, OS updates and store compliance', 'Bug fixes\nOS / SDK updates\n6 hours of changes / month'],
  ['Custom Software Development', 'Custom software', 'one_time', 500000, 0, 'Custom web application, priced per scope', 'Requirement study\nDesign & development\nUAT & deployment'],
];

async function main() {
  const has = await one('SELECT (SELECT count(*) FROM deals) + (SELECT count(*) FROM customers) AS n');
  if (Number(has.n) > 0) throw new Error('The database already has customers or deals; demo data not loaded.');
  const hash = await hashPassword(process.env.DEMO_PASSWORD || 'Demo@12345');

  await tx(async (c) => {
    const q = (sql, params) => c.query(sql, params);
    const id = {};
    for (const [name, email, role, title, target] of PEOPLE) {
      const r = await q(`INSERT INTO users (name, email, password_hash, role, title, monthly_target) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [name, email, hash, role, title, target]);
      id[name.split(' ')[0]] = r.rows[0].id;
    }
    const team = async (name, desc, lead, members) => {
      const r = await q('INSERT INTO teams (name, description, lead_id) VALUES ($1,$2,$3) RETURNING id', [name, desc, id[lead]]);
      for (const m of members) await q('INSERT INTO team_members VALUES ($1,$2)', [r.rows[0].id, id[m]]);
      return r.rows[0].id;
    };
    const web = await team('Web & App delivery', 'Websites, custom software and mobile apps', 'Arjun', ['Arjun', 'Farhan', 'Divya', 'Sneha']);
    const mkt = await team('Digital marketing', 'SEO, ads and social media retainers', 'Meera', ['Meera', 'Divya']);

    // Package catalogue
    const pkg = {};
    for (const [name, service, billing, ot, mo, desc, feat] of PACKAGES) {
      const r = await q(`INSERT INTO packages (name, service, billing_type, one_time_price, monthly_price, description, features) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [name, service, billing, ot, mo, desc, feat]);
      pkg[name] = r.rows[0];
    }

    // Leads
    const leads = [
      ['Kavita Desai', 'GreenLeaf Organics', '+91 99870 22314', 'Website', 'Website development', 'Online store with subscriptions', 350000, 'Follow-up', 'Rohan', d(0)],
      ['Sameer Khan', 'UrbanFit Gyms', '+91 98330 76120', 'LinkedIn', 'Mobile app', 'Member app: class booking & payments', 1200000, 'Contacted', 'Ananya', d(1)],
      ['Dr. Neha Gupta', 'CareFirst Clinics', '+91 97690 55018', 'Referral', 'Digital marketing', 'SEO + Google Ads for 3 clinics', 60000, 'New', 'Rohan', d(0)],
      ['Rajesh Pillai', 'Pillai Logistics', '+91 98450 33091', 'Event', 'Custom software', 'Fleet tracking + driver app', 2500000, 'Qualified', 'Ananya', d(3)],
      ['Aisha Fernandes', 'Bloom Interiors', '+91 90040 18872', 'Google Ads', 'Website development', 'Portfolio site with gallery', 60000, 'New', 'Karan', d(-2)],
      ['Manish Agarwal', 'SpiceRoute Restaurants', '+91 98110 60043', 'JustDial / IndiaMART', 'Digital marketing', 'Social media for 4 outlets', 45000, 'Lost', 'Rohan', null],
      ['Pooja Bansal', 'Bansal Dental', '+91 98200 55443', 'Instagram', 'Website development', 'Clinic website + Google profile', 50000, 'Follow-up', 'Karan', d(-1)],
      ['Tom Becker', 'Nordwind GmbH', '+49 151 2345 6789', 'Clutch / Upwork', 'Custom software', 'B2B portal, dedicated team', 4000000, 'Contacted', 'Ananya', d(5)],
      ['Website enquiry', 'Shree Ganesh Traders', '+91 94220 11223', 'Website', 'Multiple / not sure', 'Need website and SEO', 0, 'New', null, d(0)],
    ];
    const leadId = {};
    for (const [name, company, phone, source, service, reqm, budget, status, owner, follow] of leads) {
      const r = await q(`INSERT INTO leads (name, company, phone, source, service, requirement, budget, status, owner_id, next_follow_up, lost_reason, created_by, created_at, last_contacted_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now() - interval '6 days', CASE WHEN $8 <> 'New' THEN now() - interval '2 days' END) RETURNING id`,
        [name, company, phone, source, service, reqm, budget, status, owner ? id[owner] : null, follow, status === 'Lost' ? 'Budget too low' : '', owner ? id[owner] : null]);
      leadId[company] = r.rows[0].id;
      await q(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('lead',$1,$2,'Call',$3)`, [r.rows[0].id, owner ? id[owner] : null, 'Intro call: discussed requirement and budget.']);
    }

    // Customers with packages
    const customers = [
      ['Sharma Jewellers', 'Rakesh Sharma', 'rakesh@sharmajewellers.example', '+91 98200 11001', 'Jaipur', 'Rajasthan', 'Jewellery retail', 'Rohan', [['E-commerce Website', d(-25)], ['SEO Starter', d(-25)]]],
      ['Metro Realty', 'Anil Kapoor', 'anil@metrorealty.example', '+91 98201 77310', 'Mumbai', 'Maharashtra', 'Real estate', 'Karan', [['SEO Growth', monthStart(-2)], ['Google Ads Management', monthStart(-1)]]],
      ['Nexa Fintech', 'Karthik Subramanian', 'karthik@nexa.example', '+91 98400 66721', 'Bengaluru', 'Karnataka', 'Fintech', 'Ananya', [['Custom Software Development', d(-60), 950000]]],
      ['EduSpark', 'Ritika Jain', 'ritika@eduspark.example', '+91 98100 33221', 'Pune', 'Maharashtra', 'Education', 'Ananya', [['Mobile App (Flutter)', d(-75)], ['App Maintenance', d(5)]]],
      ['FreshCart', 'Ritu Bansal', 'ritu@freshcart.example', '+91 98110 23455', 'Delhi', 'Delhi', 'Retail / grocery', 'Rohan', [['Website + AMC', monthStart(-3)], ['Social Media Management', monthStart(-1)]]],
    ];
    const cust = {}, sub = {};
    for (const [name, contact, email, phone, city, state, industry, am, packs] of customers) {
      const r = await q(`INSERT INTO customers (name, contact_name, email, phone, city, state, industry, account_manager_id, created_by, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8, now() - interval '20 days') RETURNING id`, [name, contact, email, phone, city, state, industry, id[am]]);
      cust[name] = r.rows[0].id;
      for (const [pname, start, otOverride] of packs) {
        const p = pkg[pname];
        const s = await q(`INSERT INTO customer_packages (customer_id, package_id, name, service, billing_type, one_time_price, monthly_price, start_date, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [cust[name], p.id, p.name, p.service, p.billing_type, otOverride ?? p.one_time_price, p.monthly_price, start, id[am]]);
        sub[`${name}|${pname}`] = s.rows[0].id;
      }
      await q(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body) VALUES ('customer',$1,$2,'Meeting','Kick-off meeting done; requirements shared.')`, [cust[name], id[am]]);
    }

    await addDemoDelivery(c);

    // Customer portal login for Sharma Jewellers
    await q(`INSERT INTO users (name, email, password_hash, role, customer_id) VALUES ('Rakesh Sharma','client@sharma.demo.sprintofy.local',$1,'customer',$2)`, [hash, cust['Sharma Jewellers']]);

    // Deals
    const deals = [
      ['GreenLeaf Organics – E-commerce store', 'GreenLeaf Organics', 'Website development', 350000, 'Qualified', 'Rohan', d(20), null, null],
      ['UrbanFit Gyms – Member app', 'UrbanFit Gyms', 'Mobile app', 1200000, 'Proposal sent', 'Ananya', d(25), null, null],
      ['CareFirst Clinics – SEO + Google Ads', 'CareFirst Clinics', 'Digital marketing', 720000, 'Negotiation', 'Rohan', d(7), null, null],
      ['Pillai Logistics – Fleet tracking', 'Pillai Logistics', 'Custom software', 2500000, 'Qualified', 'Ananya', d(60), null, null],
      ['Sharma Jewellers – E-commerce + SEO', 'Sharma Jewellers', 'Website development', 330000, 'Won', 'Rohan', null, d(-25), 'Sharma Jewellers'],
      ['Metro Realty – SEO + Ads', 'Metro Realty', 'Digital marketing', 504000, 'Won', 'Karan', null, d(-12), 'Metro Realty'],
      ['Nexa Fintech – Admin dashboard', 'Nexa Fintech', 'Custom software', 950000, 'Won', 'Ananya', null, d(-60), 'Nexa Fintech'],
      ['EduSpark – Learning app', 'EduSpark', 'Mobile app', 780000, 'Won', 'Ananya', null, d(-75), 'EduSpark'],
      ['Lotus Hotels – Booking app', 'Lotus Hotels', 'Mobile app', 1500000, 'Lost', 'Karan', null, d(-20), null],
    ];
    for (const [title, client, service, value, stage, owner, exp, closed, customer] of deals) {
      const r = await q(`INSERT INTO deals (title, client_name, service, value, stage, owner_id, created_by, expected_close, closed_on, customer_id, lost_reason, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$8,$9,$10, now() - interval '30 days') RETURNING id`,
        [title, client, service, value, stage, id[owner], exp, closed, customer ? cust[customer] : null, stage === 'Lost' ? 'Went with a lower bid' : '']);
      await q(`INSERT INTO deal_notes (deal_id, user_id, kind, body) VALUES ($1,$2,'Call','Discovery call: scope, budget and timeline discussed.')`, [r.rows[0].id, id[owner]]);
      if (leadId[client] && stage !== 'Lost') await q(`UPDATE leads SET deal_id = $1 WHERE id = $2`, [r.rows[0].id, leadId[client]]);
    }

    // Projects + tasks
    const projects = [
      ['Sharma Jewellers e-commerce store', 'Sharma Jewellers', 'E-commerce Website', 'Website development', 'Sneha', web, 'Design', 25, d(-24), d(35), 150000],
      ['Sharma Jewellers SEO', 'Sharma Jewellers', 'SEO Starter', 'Digital marketing', 'Meera', mkt, 'Ongoing', 15, d(-24), null, 0],
      ['Metro Realty SEO & Ads', 'Metro Realty', 'SEO Growth', 'Digital marketing', 'Meera', mkt, 'Ongoing', 30, monthStart(-2), null, 0],
      ['Nexa Fintech admin dashboard', 'Nexa Fintech', 'Custom Software Development', 'Custom software', 'Arjun', web, 'Testing', 80, d(-58), d(12), 950000],
      ['EduSpark learning app', 'EduSpark', 'Mobile App (Flutter)', 'Mobile app', 'Arjun', web, 'Development', 45, d(-70), d(60), 600000],
    ];
    const pid = {};
    for (const [name, customer, pname, service, mgr, teamId, status, prog, start, due, budget] of projects) {
      const r = await q(`INSERT INTO projects (name, client_name, customer_id, customer_package_id, service, manager_id, team_id, status, progress, start_date, due_date, budget)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [name, customer, cust[customer], sub[`${customer}|${pname}`], service, id[mgr], teamId, status, prog, start, due, budget]);
      pid[name] = r.rows[0].id;
    }
    const tasks = [
      ['Homepage & product page designs', 'Sharma Jewellers e-commerce store', web, 'High', 'Review', d(2), ['Divya'], true],
      ['Set up WooCommerce + Razorpay', 'Sharma Jewellers e-commerce store', web, 'Medium', 'To do', d(9), ['Farhan', 'Arjun'], true],
      ['Internal: estimate hosting cost', 'Sharma Jewellers e-commerce store', null, 'Low', 'To do', d(4), ['Sneha'], false],
      ['Keyword research & on-page audit', 'Sharma Jewellers SEO', mkt, 'High', 'Done', d(-5), ['Meera'], true],
      ['Google Business Profile optimisation', 'Sharma Jewellers SEO', mkt, 'Medium', 'In progress', d(3), ['Meera'], true],
      ['Launch Google Ads search campaigns', 'Metro Realty SEO & Ads', mkt, 'Urgent', 'To do', d(-1), ['Meera', 'Divya'], true],
      ['Fix UAT bugs (14 open)', 'Nexa Fintech admin dashboard', web, 'Urgent', 'In progress', d(1), ['Arjun', 'Farhan'], true],
      ['Security review sign-off', 'Nexa Fintech admin dashboard', null, 'High', 'Review', d(8), ['Vikram'], false],
      ['Course player screens', 'EduSpark learning app', web, 'Medium', 'To do', d(14), ['Farhan', 'Divya'], true],
      ['Payment gateway integration', 'EduSpark learning app', web, 'High', 'Done', d(-6), ['Farhan'], true],
      ['Send revised proposal to UrbanFit', null, null, 'High', 'To do', d(0), ['Ananya'], false],
    ];
    for (const [title, project, teamId, pri, status, due, people, visible] of tasks) {
      const r = await q(`INSERT INTO tasks (title, project_id, team_id, priority, status, due_date, created_by, completed_at, client_visible)
        VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $5 = 'Done' THEN now() END, $8) RETURNING id`,
        [title, project ? pid[project] : null, teamId, pri, status, due, id.Vikram, visible]);
      for (const p of people) await q('INSERT INTO task_assignees VALUES ($1,$2)', [r.rows[0].id, id[p]]);
      if (title.startsWith('Homepage')) {
        await q(`INSERT INTO task_comments (task_id, user_id, body) VALUES ($1,$2,'Two homepage options are ready for your review.')`, [r.rows[0].id, id.Divya]);
        await q(`INSERT INTO task_comments (task_id, user_id, body, is_internal) VALUES ($1,$2,'Client prefers gold accents — keep option B ready.', true)`, [r.rows[0].id, id.Sneha]);
      }
    }

    // Invoices: one-time fees already billed, last month's retainers billed and paid
    const year = today().slice(0, 4);
    let n = 0;
    const invoice = async (customer, issue, due, status, items, paid) => {
      n++;
      const r = await q(`INSERT INTO invoices (number, customer_id, issue_date, due_date, status, tax_rate, created_by) VALUES ($1,$2,$3,$4,$5,18,$6) RETURNING id`,
        [`INV-${year}-${String(n).padStart(4, '0')}`, cust[customer], issue, due, status, id.Priya]);
      let sort = 0;
      for (const [pname, kind, period, desc, rate] of items) {
        await q(`INSERT INTO invoice_items (invoice_id, customer_package_id, kind, period, description, quantity, rate, amount, sort) VALUES ($1,$2,$3,$4,$5,1,$6,$6,$7)`,
          [r.rows[0].id, sub[`${customer}|${pname}`], kind, period, desc, rate, sort++]);
      }
      if (paid) await q(`INSERT INTO payments (invoice_id, amount, paid_on, mode, reference, recorded_by) VALUES ($1,$2,$3,'UPI','UTR-DEMO',$4)`, [r.rows[0].id, paid.amount, paid.on, id.Priya]);
      await recalc(c, r.rows[0].id);
    };
    const lastMonth = monthStart(-1).slice(0, 7);
    const m3 = monthStart(-3).slice(0, 7), m2 = monthStart(-2).slice(0, 7);
    await invoice('FreshCart', monthStart(-3), monthStart(-3), 'Sent', [['Website + AMC', 'monthly', m3, `Website + AMC — ${m3}`, 3000]], { amount: 3540, on: monthStart(-3) });
    await invoice('FreshCart', monthStart(-2), monthStart(-2), 'Sent', [['Website + AMC', 'monthly', m2, `Website + AMC — ${m2}`, 3000]], { amount: 3540, on: monthStart(-2) });
    await invoice('Metro Realty', monthStart(-2), monthStart(-2), 'Sent', [['SEO Growth', 'monthly', m2, `SEO Growth — ${m2}`, 30000]], { amount: 35400, on: monthStart(-2) });
    await invoice('Sharma Jewellers', d(-24), d(-17), 'Sent', [['E-commerce Website', 'one_time', null, 'E-commerce Website — one-time fee', 150000]], { amount: 88500, on: d(-20) });
    await invoice('Nexa Fintech', d(-58), d(-51), 'Sent', [['Custom Software Development', 'one_time', null, 'Custom Software Development — one-time fee', 950000]], { amount: 1121000, on: d(-40) });
    await invoice('EduSpark', d(-74), d(-67), 'Sent', [['Mobile App (Flutter)', 'one_time', null, 'Mobile App (Flutter) — one-time fee', 600000]], { amount: 708000, on: d(-60) });
    await invoice('Metro Realty', monthStart(-1), d(-3), 'Sent', [
      ['SEO Growth', 'monthly', lastMonth, `SEO Growth — ${lastMonth}`, 30000],
      ['Google Ads Management', 'one_time', null, 'Google Ads Management — one-time fee', 10000],
      ['Google Ads Management', 'monthly', lastMonth, `Google Ads Management — ${lastMonth}`, 12000]], null);
    await invoice('FreshCart', monthStart(-1), d(-10), 'Sent', [
      ['Website + AMC', 'one_time', null, 'Website + AMC — one-time fee', 60000],
      ['Website + AMC', 'monthly', lastMonth, `Website + AMC — ${lastMonth}`, 3000],
      ['Social Media Management', 'monthly', lastMonth, `Social Media Management — ${lastMonth}`, 20000]], { amount: 97940, on: d(-5) });

    // Expenses: monthly fixed costs for the last 3 months + this month, and some one-off costs
    const rec = [
      ['Team salaries', 'Salaries', '', 450000, 0, 1],
      ['Office rent – Baner', 'Office rent', 'Shree Properties', 60000, 10800, 5],
      ['Google Workspace, Figma, GitHub', 'Software & tools', '', 22000, 3960, 10],
      ['AWS + DigitalOcean', 'Hosting & domains', 'AWS', 8000, 1440, 12],
    ];
    for (const [name, cat, vendor, amt, gst, day] of rec) {
      const r = await q(`INSERT INTO recurring_expenses (name, category, vendor, amount, gst_amount, day_of_month, payment_mode, start_date, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,'Bank transfer',$7,$8) RETURNING id`, [name, cat, vendor, amt, gst, day, monthStart(-3), id.Priya]);
      for (const off of [-3, -2, -1]) {
        const period = monthStart(off).slice(0, 7);
        await q(`INSERT INTO expenses (expense_date, category, description, vendor, amount, gst_amount, payment_mode, recurring_id, period, created_by)
          VALUES ($1,$2,$3,$4,$5,$6,'Bank transfer',$7,$8,$9)`, [`${period}-${String(day).padStart(2, '0')}`, cat, name, vendor, amt, gst, r.rows[0].id, period, id.Priya]);
      }
    }
    const oneOff = [
      [d(-40), 'Freelancers / outsourcing', 'Illustrations for EduSpark app', 'Freelancer – Aditi', 35000, 0],
      [d(-22), 'Marketing', 'LinkedIn ads for lead generation', 'LinkedIn', 18000, 3240],
      [d(-15), 'Travel', 'Client visit – Jaipur', 'IndiGo', 12400, 0],
      [d(-8), 'Ad spend (client)', 'Google Ads top-up – Metro Realty', 'Google', 50000, 9000],
      [d(-3), 'Utilities & internet', 'Office internet + electricity', 'ACT / MSEDCL', 9500, 1710],
    ];
    for (const [dt, cat, desc, vendor, amt, gst] of oneOff) {
      await q(`INSERT INTO expenses (expense_date, category, description, vendor, amount, gst_amount, payment_mode, created_by) VALUES ($1,$2,$3,$4,$5,$6,'UPI',$7)`,
        [dt, cat, desc, vendor, amt, gst, id.Priya]);
    }

    // ---- Telecalling: calling lists, call history and meetings booked for sales ----
    const at = (off, hm) => `${d(off)}T${hm}:00+05:30`;
    const mins = (iso, m) => new Date(new Date(iso).getTime() + m * 60000).toISOString();
    const tlead = async (name, company, phone, city, service, source, req_, tele, extra = {}) => {
      const r = await q(`INSERT INTO leads (name, company, phone, city, service, source, requirement, telecaller_id, owner_id, status, call_attempts, last_call_at,
          last_call_outcome, callback_at, next_follow_up, lost_reason, created_by, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) RETURNING id`,
        [name, company, phone, city, service, source, req_, tele ? id[tele] : null, extra.owner ? id[extra.owner] : null, extra.status || 'New', extra.attempts || 0,
          extra.last || null, extra.outcome || '', extra.callback || null, extra.follow || d(0), extra.lost || '', id.Priya, extra.created || at(-(extra.age ?? 2), '10:00')]);
      await q(`INSERT INTO activities (entity_type, entity_id, user_id, kind, body, created_at) VALUES ('lead',$1,$2,'Note',$3,$4)`,
        [r.rows[0].id, id.Priya, source === 'Justdial list' ? 'Imported from a calling list' : `Lead added from ${source}`, extra.created || at(-(extra.age ?? 2), '10:00')]);
      return r.rows[0].id;
    };
    const call = (lead, who, outcome, when, notes = '', dur = 0, callback = null) => q(
      `INSERT INTO calls (lead_id, user_id, outcome, connected, notes, duration_sec, callback_at, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [lead, id[who], outcome, ['Meeting booked', 'Interested', 'Call back', 'Not interested'].includes(outcome), notes, dur, callback, when]);
    const meet = async (lead, rep, booker, start, mode, location, brief, status = 'Scheduled', outcome = '', created = null) => {
      const r = await q(`INSERT INTO meetings (lead_id, starts_at, duration_min, mode, location, brief, assigned_to, booked_by, status, outcome, completed_at, created_at)
        VALUES ($1,$2,60,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
        [lead, start, mode, location, brief, id[rep], id[booker], status, outcome, status === 'Scheduled' ? null : mins(start, 75), created || mins(start, -2 * 24 * 60)]);
      return r.rows[0].id;
    };
    // Unassigned calling pool (imported list)
    const pool = [['Sachin Deshmukh', 'Deshmukh Hardware', '+91 98220 41001', 'Nashik'], ['Kavita Rao', 'Rao Physiotherapy', '+91 98220 41002', 'Pune'],
      ['Manish Agarwal', 'Agarwal Sweets', '+91 98220 41003', 'Jaipur'], ['Neelam Gupta', 'Little Steps Preschool', '+91 98220 41004', 'Indore'],
      ['Harish Menon', 'Menon Interiors', '+91 98220 41005', 'Kochi'], ['Swati Kulkarni', 'Swati Boutique', '+91 98220 41006', 'Kolhapur']];
    for (const [n, co, ph, city] of pool) await tlead(n, co, ph, city, '', 'Justdial list', '', null, { age: 1 });
    // Pooja's queue
    const pNew1 = await tlead('Rahul Bhosale', 'Bhosale Motors', '+91 98500 52001', 'Pune', 'Website development', 'Website form', 'Wants a website with car listings', 'Pooja', { age: 0 });
    await tlead('Anita Desai', 'Desai Dental Care', '+91 98500 52002', 'Mumbai', 'Digital marketing', 'Justdial list', '', 'Pooja', { age: 1 });
    const pDue1 = await tlead('Suresh Patil', 'Patil Agro Exports', '+91 98500 52003', 'Sangli', 'Website development', 'IndiaMART', 'Export catalogue website', 'Pooja',
      { status: 'Follow-up', attempts: 2, last: at(-1, '16:10'), outcome: 'Call back', callback: at(0, '10:30'), age: 4 });
    await call(pDue1, 'Pooja', 'No answer', at(-3, '11:20'), '', 0, at(-3, '14:20'));
    await call(pDue1, 'Pooja', 'Call back', at(-1, '16:10'), 'In a meeting, asked to call tomorrow morning', 45, at(0, '10:30'));
    const pDue2 = await tlead('Meena Iyer', 'Iyer Caterers', '+91 98500 52004', 'Chennai', 'Digital marketing', 'Instagram', 'Instagram ads for wedding season', 'Pooja',
      { status: 'Contacted', attempts: 1, last: at(-1, '12:00'), outcome: 'Busy', callback: at(-1, '15:00'), age: 2 });
    await call(pDue2, 'Pooja', 'Busy', at(-1, '12:00'), '', 0, at(-1, '15:00'));
    const pLater = await tlead('Gaurav Shah', 'Shah Textiles', '+91 98500 52005', 'Surat', 'Custom software', 'Referral', 'Inventory software for 3 godowns', 'Pooja',
      { status: 'Follow-up', attempts: 1, last: at(0, '09:40'), outcome: 'Interested', callback: at(0, '17:30'), age: 3 });
    await call(pLater, 'Pooja', 'Interested', at(0, '09:40'), 'Wants a demo; will confirm partner availability by evening', 180, at(0, '17:30'));
    const pMeet1 = await tlead('Deepak Joshi', 'Joshi Realty', '+91 98500 52006', 'Pune', 'Website development', 'Google Ads', 'Property listing website + leads CRM', 'Pooja',
      { status: 'Meeting booked', owner: 'Rohan', attempts: 2, last: at(-1, '11:15'), outcome: 'Meeting booked', follow: d(1), age: 5 });
    await call(pMeet1, 'Pooja', 'No answer', at(-2, '15:30'));
    const m1 = await meet(pMeet1, 'Rohan', 'Pooja', at(1, '11:00'), 'Client visit', 'Joshi Realty, FC Road, Pune', 'Needs 40-property listing site with enquiry form. Budget around ₹1.5 L. Decision maker: Deepak (owner).', 'Scheduled', '', at(-1, '11:15'));
    await call(pMeet1, 'Pooja', 'Meeting booked', at(-1, '11:15'), 'Owner interested, meeting fixed at their office', 240);
    await q('UPDATE calls SET meeting_id = $1 WHERE lead_id = $2 AND outcome = $3', [m1, pMeet1, 'Meeting booked']);
    const pMeet2 = await tlead('Farah Siddiqui', 'Glow Skin Clinic', '+91 98500 52007', 'Mumbai', 'Digital marketing', 'Facebook', 'SEO + Instagram for 2 clinics', 'Pooja',
      { status: 'Meeting booked', owner: 'Ananya', attempts: 1, last: at(-2, '13:00'), outcome: 'Meeting booked', follow: d(0), age: 3 });
    await meet(pMeet2, 'Ananya', 'Pooja', at(0, '16:00'), 'Video call', 'https://meet.google.com/abc-defg-hij', 'Two clinics in Andheri and Bandra. Wants more appointment bookings. Ask for current ad spend.', 'Scheduled', '', at(-2, '13:00'));
    await call(pMeet2, 'Pooja', 'Meeting booked', at(-2, '13:00'), 'Video call fixed with Ananya', 300);
    // Past meetings: done (qualified), no-show (back in queue), one still awaiting outcome
    const pDone = await tlead('Ashok Kulkarni', 'Kulkarni Classes', '+91 98500 52008', 'Pune', 'Mobile app', 'Website form', 'Student app for test series', 'Pooja',
      { status: 'Qualified', owner: 'Karan', attempts: 1, last: at(-8, '12:00'), outcome: 'Meeting booked', follow: d(2), age: 10 });
    await call(pDone, 'Pooja', 'Meeting booked', at(-8, '12:00'), '', 200);
    await meet(pDone, 'Karan', 'Pooja', at(-6, '15:00'), 'Office visit', 'Sprintofy office', 'Coaching class, 600 students.', 'Done', 'Wants Android app first. Sending quote for ₹3.5 L.', at(-8, '12:00'));
    const pNoShow = await tlead('Vijay Pawar', 'Pawar Electricals', '+91 98500 52009', 'Satara', 'Website development', 'IndiaMART', '', 'Pooja',
      { status: 'Follow-up', attempts: 1, last: at(-5, '11:00'), outcome: 'Meeting booked', callback: at(-1, '18:00'), follow: d(-1), age: 7 });
    await call(pNoShow, 'Pooja', 'Meeting booked', at(-5, '11:00'), '', 150);
    await meet(pNoShow, 'Rohan', 'Pooja', at(-1, '12:00'), 'Client visit', 'Pawar Electricals, Satara', '', 'No-show', 'Shop closed, phone not answered.', at(-5, '11:00'));
    const imPend = await tlead('Neha Kapoor', 'Kapoor Fitness', '+91 98500 53001', 'Delhi', 'Digital marketing', 'Website form', 'Gym marketing', 'Imran',
      { status: 'Meeting booked', owner: 'Rohan', attempts: 1, last: at(-3, '14:00'), outcome: 'Meeting booked', follow: d(-1), age: 4 });
    await call(imPend, 'Imran', 'Meeting booked', at(-3, '14:00'), '', 220);
    await meet(imPend, 'Rohan', 'Imran', at(-1, '17:00'), 'Phone call', '+91 98500 53001', 'Wants 3-month trial of social media.', 'Scheduled', '', at(-3, '14:00'));
    // Imran's queue
    await tlead('Ravi Teja', 'Teja Constructions', '+91 98500 53002', 'Hyderabad', 'Website development', 'Justdial list', '', 'Imran', { age: 1 });
    const imLost = await tlead('Pankaj Jain', 'Jain Traders', '+91 98500 53003', 'Indore', '', 'Justdial list', '', 'Imran',
      { status: 'Lost', attempts: 1, last: at(-2, '10:30'), outcome: 'Not interested', lost: 'Not interested now', age: 3 });
    await call(imLost, 'Imran', 'Not interested', at(-2, '10:30'), 'Already has a vendor', 60);
    const imDue = await tlead('Sunita Reddy', 'Reddy Diagnostics', '+91 98500 53004', 'Hyderabad', 'Digital marketing', 'Google Ads', 'Google Ads for 4 labs', 'Imran',
      { status: 'Contacted', attempts: 2, last: at(-1, '17:00'), outcome: 'Switched off', callback: at(0, '11:00'), age: 3 });
    await call(imDue, 'Imran', 'No answer', at(-2, '12:00'));
    await call(imDue, 'Imran', 'Switched off', at(-1, '17:00'), '', 0, at(0, '11:00'));
    // Older call history so the report has a trend (last two weeks)
    const histOut = ['No answer', 'Busy', 'Not interested', 'Call back', 'No answer', 'Interested', 'Switched off', 'Wrong number', 'Meeting booked', 'No answer'];
    const histLeads = [pDue1, pDue2, imDue, pDone];
    let hi = 0;
    for (let off = -14; off <= -1; off++) {
      for (const who of ['Pooja', 'Imran']) {
        const n = 3 + ((off * (who === 'Pooja' ? 7 : 3)) % 4 + 4) % 4;
        for (let k = 0; k < n; k++) {
          const o = histOut[hi % histOut.length];
          await call(histLeads[hi % histLeads.length], who, o === 'Meeting booked' ? 'Interested' : o, at(off, `${10 + k}:${String((hi * 7) % 60).padStart(2, '0')}`), '', ['No answer', 'Busy', 'Switched off'].includes(o) ? 0 : 60 + (hi % 5) * 40);
          hi++;
        }
      }
    }

    // Quotations in every state, for leads and customers.
    let qn = 0;
    const terms = '50% advance to start the work, balance on delivery.\nMonthly services are billed at the start of each month.\nPrices are exclusive of GST unless shown.';
    const quote = async ({ title, lead, customer, deal, owner, issue, valid, status, discount = 0, items, respondedBy = '', note = '' }) => {
      const number = `QT-${issue.slice(0, 4)}-${String(++qn).padStart(4, '0')}`;
      let who;
      if (customer) {
        const cu = (await q('SELECT * FROM customers WHERE id = $1', [cust[customer]])).rows[0];
        who = { customer_id: cu.id, lead_id: null, client_name: cu.name, contact_name: cu.contact_name, email: cu.email, phone: cu.phone, address: [cu.city, cu.state].filter(Boolean).join(', ') };
      } else {
        const l = (await q('SELECT * FROM leads WHERE id = $1', [leadId[lead]])).rows[0];
        who = { customer_id: null, lead_id: l.id, client_name: l.company, contact_name: l.name, email: l.email || '', phone: l.phone, address: '' };
      }
      const dealRow = deal ? (await q('SELECT id FROM deals WHERE title = $1', [deal])).rows[0] : null;
      const r = await q(`INSERT INTO quotations (number, title, customer_id, lead_id, deal_id, client_name, contact_name, email, phone, address, issue_date, valid_until, status,
          tax_rate, discount_pct, intro, terms, owner_id, created_by, sent_at, responded_at, responded_by, response_note, created_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,18,$14,$15,$16,$17,$17,
          CASE WHEN $13 <> 'Draft' THEN $11::date + interval '10 hours' END,
          CASE WHEN $13 IN ('Accepted','Rejected') THEN $11::date + interval '3 days' END, $18, $19, $11::date) RETURNING id`,
        [number, title, who.customer_id, who.lead_id, dealRow?.id ?? null, who.client_name, who.contact_name, who.email, who.phone, who.address, issue, valid, status,
          discount, `Thank you for the opportunity. Here is our proposal for ${title.toLowerCase()}.`, terms, id[owner], respondedBy, note]);
      const qid = r.rows[0].id;
      let sort = 0, one = 0, mon = 0;
      for (const [pname, kind, desc, rate, details = ''] of items) {
        await q(`INSERT INTO quotation_items (quotation_id, package_id, kind, description, details, quantity, rate, amount, sort) VALUES ($1,$2,$3,$4,$5,1,$6,$6,$7)`,
          [qid, pname ? pkg[pname].id : null, kind, desc, details || (pname ? pkg[pname].features.split('\n').join(' · ') : ''), rate, sort++]);
        if (kind === 'monthly') mon += rate; else one += rate;
      }
      const sub = one + mon, disc = Math.round(sub * discount) / 100, taxable = sub - disc, tax = Math.round(taxable * 18) / 100;
      await q(`UPDATE quotations SET subtotal = $1, discount_amount = $2, one_time_total = $3, monthly_total = $4, tax_amount = $5, total = $6 WHERE id = $7`,
        [sub, disc, one - Math.round(one * discount) / 100, mon - Math.round(mon * discount) / 100, tax, taxable + tax, qid]);
    };
    await quote({ title: 'E-commerce store and SEO', lead: 'GreenLeaf Organics', deal: 'GreenLeaf Organics – E-commerce store', owner: 'Rohan', issue: d(-4), valid: d(11), status: 'Sent',
      items: [['E-commerce Website', 'one_time', 'E-commerce website (WooCommerce)', 150000], [null, 'one_time', 'Subscription boxes module', 45000, 'Weekly / monthly organic boxes with auto-renew'], ['SEO Starter', 'monthly', 'SEO Starter', 15000]] });
    await quote({ title: 'SEO and Google Ads for 3 clinics', lead: 'CareFirst Clinics', deal: 'CareFirst Clinics – SEO + Google Ads', owner: 'Rohan', issue: d(-1), valid: d(14), status: 'Draft', discount: 10,
      items: [['SEO Growth', 'monthly', 'SEO Growth (3 locations)', 30000], ['Google Ads Management', 'one_time', 'Google Ads account and conversion setup', 10000], ['Google Ads Management', 'monthly', 'Google Ads management', 12000]] });
    await quote({ title: 'Social media management', customer: 'Sharma Jewellers', owner: 'Rohan', issue: d(-2), valid: d(8), status: 'Sent',
      items: [['Social Media Management', 'monthly', 'Social Media Management', 20000], [null, 'one_time', 'Festive campaign creatives (Diwali + wedding season)', 18000, '20 static posts, 6 reels']] });
    await quote({ title: 'New website with maintenance', customer: 'Metro Realty', owner: 'Karan', issue: d(-9), valid: d(6), status: 'Accepted', respondedBy: 'Anil Kapoor', note: 'Approved. Please start next week.',
      items: [['Website + AMC', 'one_time', 'Business website (property listings)', 60000], ['Website + AMC', 'monthly', 'Website maintenance (AMC)', 3000]] });
    await quote({ title: 'Member app for gyms', lead: 'UrbanFit Gyms', deal: 'UrbanFit Gyms – Member app', owner: 'Ananya', issue: d(-18), valid: d(-3), status: 'Rejected', respondedBy: 'Ananya Iyer (for the client)', note: 'Budget approved only for Android this year.',
      items: [['Mobile App (Flutter)', 'one_time', 'Member app — Android + iOS', 600000], ['App Maintenance', 'monthly', 'App maintenance', 15000]] });
    await quote({ title: 'Clinic website', lead: 'Bansal Dental', owner: 'Karan', issue: d(-20), valid: d(-5), status: 'Sent',
      items: [['Business Website', 'one_time', 'Clinic website', 45000], [null, 'one_time', 'Google Business Profile setup', 5000]] });
  });
  console.log('Demo data loaded. Demo logins (password', process.env.DEMO_PASSWORD ? 'from DEMO_PASSWORD' : 'Demo@12345', '):');
  console.log('  manager: priya@demo.sprintofy.local   sales: rohan@demo.sprintofy.local   operations: sneha@demo.sprintofy.local');
  console.log('  customer portal: client@sharma.demo.sprintofy.local');
}

main().then(() => pool.end()).catch((e) => { console.error(e.message || e); process.exit(1); });
