# Sprintofy CRM

A complete CRM for an IT services and digital marketing agency (websites, digital marketing, custom software, mobile apps). It covers:

**Lead → Deal → Customer (with packages) → Project & tasks → Invoices & payments → Customer portal**, plus expenses, a CEO dashboard with projections, and an **Android app**.

- **Frontend:** React 19 + Vite. Plain CSS, no UI library.
- **Backend:** Node.js 20+ and Express, with a JSON REST API.
- **Database:** PostgreSQL 14+ (16 in the Docker setup).
- **Sign-in:** password plus a 6-digit code sent by email. A sign-in lasts 7 days.
- **Mobile:** a Flutter app in `mobile/` (the Capacitor build of the web app still works too).
- **Hosting:** a single VPS, using Docker Compose with automatic HTTPS from Caddy, or PM2 + Nginx.

---

## Modules

| Module | What it does |
|---|---|
| **CEO dashboard** — *Business overview* tab | Filters: this month / last month / quarter / financial year (Apr–Mar) / last 12 months / custom dates, by service and by salesperson. Shows revenue, expenses, **net profit and margin**, cash collected, MRR and its growth, one-time sales, new customers, leads and conversion, win rate, pipeline and overdue. **Charts:** revenue vs expenses vs profit by month, MRR trend, leads and new customers, the sales funnel, leads by source, revenue by service, expenses by category, top customers, and the sales team. **6-month projection** from contracted retainers, the weighted pipeline and scheduled costs, with what-if sliders (new MRR per month, pipeline success %, extra monthly cost). |
| **CEO dashboard** — *Today* tab | Today's follow-ups, overdue tasks and overdue invoices. What hasn't been billed yet, team workload, and packages ending soon. |
| **Expenses** | One-off expenses (with GST, vendor, payment mode and optional project) plus **recurring costs** such as salaries, rent and tools, which are recorded for each month in one click and never twice. Expenses feed profit and projections. |
| **Roles & access** (super admin) | Create any role (for example "SEO Executive" or "Accounts") and switch each of about 50 permissions on or off. **Per-person access:** give one person an extra permission or take one away without changing their role. Changes apply immediately. |
| **Lists** (super admin) | Services, lead sources, expense categories, payment modes, industries and lost reasons. You can add, rename (old records update too), switch off (hidden from new records, history kept) or delete unused items. Adding a service makes it appear everywhere: packages, leads, deals, projects and reports. |
| **Leads** | Every enquiry with its source, service, budget and owner. Each lead has a next follow-up date, and the team logs calls, WhatsApp messages and meetings against it. Filters: due today, overdue, unassigned. One click turns a lead into a deal or a customer. Leads can also come in automatically from your website form. |
| **Call desk** (telecallers) | A calling queue: **Due now** (call-backs whose time has come), **New** (never called), **Later**, **Meetings booked**, and the unassigned **Pool** (take 10/25, or call one and it becomes yours). Tap the number to call (opens the phone dialler in the app), a timer runs, then log the outcome in one tap: Meeting booked, Interested, Call back, No answer, Busy, Switched off, Not interested, Wrong number. Unanswered calls come back automatically in 3 hours; call-backs have quick times (1 hour, this evening, tomorrow 11 am) or a custom time. **Book a meeting for sales** right from the call: pick the salesperson (their day is shown and clashes are flagged), time, client visit / office / video / phone, address or link, and a brief; the lead is handed over to the salesperson. Not interested / wrong number close the lead with a reason. Telecallers see only their own leads and the pool. **Managers:** see any telecaller's queue, **import calling lists** from CSV (duplicates by phone number skipped, shared round-robin), **distribute the pool**, the **telecalling report** (calls, connect rate, talk time, meetings booked / done / no-show, conversions, queue health, calls per day, outcomes) and the full call log. |
| **Meetings** | The sales calendar, grouped by day: today, upcoming, needs update (past meetings without an outcome) and past. Each meeting shows the client, time, map / join link / number, who booked it and the telecaller's brief, with Call and WhatsApp buttons. Salespeople reschedule, cancel, or record **how it went** (lead becomes Qualified, Follow-up or Lost), then jump straight to sending a quotation. No-shows and cancellations go back to the telecaller's queue to rebook. Salespeople can also book their own meetings. |
| **Deals** | Qualified → Proposal sent → Negotiation → Won / Lost, shown as a board or a list. A won deal can become a customer with packages chosen. |
| **Customers** | Contact details, GSTIN and account manager. **Packages:** one or more per customer, each one-time, monthly, or monthly + one-time, with a price that can be changed for that customer. Each customer page also shows projects, invoices, notes and portal logins. |
| **Packages** | The service catalogue, defined by the super admin. Examples: Business Website (one-time), SEO Starter (monthly), Website + AMC (monthly + one-time). |
| **My day** | One list per person of tasks, delivery work, meetings and follow-ups: overdue first, then today by priority, then the next 7 days. |
| **Workload & handover** | Managers see what each person has due and who is heavy or free, and can move ticked items to someone else. When a person leaves, **Hand over** (also offered when you deactivate them) moves their open tasks, delivery plan, meetings, leads, calling queue, deals, quotations, customers, projects and team places, to one person or a different one per kind. Finished work stays under the old name, and every move is logged. |
| **Delivery calendar** | Each package can list what it delivers: for example 1 reel per day (on chosen weekdays), 3 posts per week, 1 report per month. Active customer packages turn these into a day / week / month calendar. Choose a person and team per line from the customer's page (**Delivery**). Work moves **Pending → Created → Approved or Not approved → Posted**, which closes it. Progress shows done, pending, waiting for approval and overdue by person, team and customer. Customers see a read-only calendar in their portal. Managers see and approve everything; others see work given to them or their team, and their own customers. |
| **Projects & tasks** | Projects are linked to a customer and a package. A task can go to one or more people, or to a whole team. "Show to customer" puts the task in their portal. Comments can be marked internal, which hides them from the customer. |
| **Quotations** | Priced proposals for a **lead or a customer**: add catalogue packages or custom items, each one-time or monthly, set a discount % and GST, and the quote shows one-time, monthly and first-bill totals. Draft → Sent → Accepted / Rejected, with a validity date (expired quotes are flagged). Print or save as PDF. Customers **accept or decline in their portal**; staff can also record the answer. One click turns an accepted quote into a **draft invoice** and, optionally, adds the quoted packages to the customer so monthly billing continues without double-billing. Sending a quote moves its deal to *Proposal sent*. Sales see and edit only their own quotes. |
| **Invoices** | **Run monthly billing** creates draft invoices for every active monthly package not yet billed, plus any one-time fees not yet invoiced, and nothing is billed twice. Invoices show GST, can be printed or saved as PDF, and record partial or full payments (UPI, bank transfer, cheque and other modes). |
| **Customer portal** | Customers sign in to see their services, project progress, the tasks you shared with them, and their invoices. They can also comment on tasks. They never see internal tasks, internal comments, other customers, or draft invoices. |
| **Performance** | Each salesperson sees their target vs won value, win rate, pipeline, new leads and conversions, overdue follow-ups, new customers and new MRR. Managers see the leaderboard. |
| **Teams, people & roles, company settings** | Teams are optional. People get a role. Company settings hold your invoice header, GSTIN, bank/UPI details, invoice and quotation prefixes, GST %, payment terms, quote validity and default quotation terms. |

## Roles

| | Super admin | Manager | Sales | Telecaller | Operations | Customer |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Call desk: call leads, log calls, book meetings | ✓ | see all, report, import, distribute | | **own queue + pool** | | |
| Meetings calendar | all | all | **own** (record outcome) | booked by them | | |
| Morning dashboard | ✓ | ✓ | | | | |
| Leads | all | all, assign | **own** | | | |
| Deals | all | all | **own** | | | |
| Create customers & choose packages | ✓ | ✓ | ✓ (they become the account manager) | | | |
| See customers | all | all | **own** | | all, without prices | — |
| Give customers portal logins | ✓ | ✓ | own customers | | | |
| Create / edit packages (catalogue) | ✓ | | | | | |
| Quotations | all | all | **own** | | | accept / decline in portal |
| Invoices, billing run, payments | ✓ | ✓ | | | | own (sent ones) |
| Own performance | ✓ | ✓ | ✓ | | | |
| Everyone's performance, set targets | ✓ | ✓ | | | | |
| Projects | manage | manage | | | view | own (progress) |
| Create and assign tasks | ✓ | ✓ | | | | |
| Tasks | all | all | assigned to them | | assigned to them / their team | shared with them |
| Teams | manage | manage | | | own | |
| People & roles, company settings | ✓ | view people | | | | |

These are the **default** roles. The super admin can change any of them on **Roles & access**, create new roles, and adjust individual people under **People → Access**, all without touching code. The API checks permissions from the database on every request, and the screens only show what a person can use. The super admin always has full access, and customers only ever see their own portal. To add a brand-new kind of permission in code, add it to `server/src/permissions.js`.

---

## Sign-in codes and sessions

After the password, a 6-digit code is emailed. It works for 10 minutes, allows 5 tries and can be used once. The session then lasts `TOKEN_TTL_HOURS` (default 168 = 7 days), after which the person signs in again. **Sign out** ends the session on the server, **Account → Sign out of all devices** ends every one, and a password change or reset ends the others.

Set these in `.env` **before** deploying, or nobody will be able to sign in:

```
SMTP_HOST=smtp.yourprovider.com
SMTP_PORT=587
SMTP_USER=...
SMTP_PASS=...
MAIL_FROM=Sprintofy CRM <no-reply@yourdomain.com>
```

- In development, leave `SMTP_HOST` empty: the code is printed in the API log.
- If email breaks on the live server, set `OTP_ENABLED=false` and restart to allow password-only sign-in until it is fixed.
- Every person (including portal customers) needs a real email address that receives mail.
- When upgrading, everyone is signed out once.

---

## Flutter app (`mobile/`)

For the team: home dashboard, leads (add, call, WhatsApp, log activity, follow-up date), tasks (move between statuses), meetings and customers. Tabs follow the person's permissions. Customers use the web portal.

```bash
cd mobile
flutter pub get
flutter run                                          # on a connected phone or emulator
flutter build apk --release --dart-define=API_URL=https://crm.yourdomain.com
```

- Without `API_URL`, the sign-in screen asks for the CRM address.
- Release builds require HTTPS. Debug builds also allow `http://`, for testing against your computer (`http://10.0.2.2:4000` from the Android emulator, or your computer's Wi-Fi address from a phone).
- Release builds are signed with the debug key until you add your own keystore in `mobile/android/app/build.gradle.kts`.
- iPhone builds need a Mac with the full Xcode and an Apple developer account.

---

## Mobile app (Android APK, Capacitor)

The same React app is packaged as an Android app with **Capacitor**. Staff and customers sign in with the same accounts, and the app talks to your VPS. On phones the app has a bottom tab bar (Home, Leads, Customers, Tasks and More), full-screen forms, and the Android back button works inside the app. The web version keeps working in any browser, and can be installed from Chrome with "Add to Home screen".

**Build the APK without installing anything (GitHub Actions):**
1. Put this project in a GitHub repository.
2. Under Settings → Secrets and variables → Actions, add a variable `CRM_API_URL` = `https://crm.yourdomain.com`.
3. Go to Actions → **Android APK** → Run workflow. After about 10 minutes, download `sprintofy-crm-apk` from the run, then install the debug APK on phones (allow "install unknown apps").
4. **For the team, use a signed release build** so updates install over the old app. Create a keystore once (`keytool -genkey -v -keystore sprintofy.jks -alias sprintofy -keyalg RSA -keysize 2048 -validity 10000`), then add the secrets `ANDROID_KEYSTORE_BASE64` (`base64 -w0 sprintofy.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` and `ANDROID_KEY_PASSWORD`. The workflow then also produces `sprintofy-crm-release.apk`. Keep the keystore safe: you need the same one for every update.

**Or build on your own computer** (Node 20, JDK 17, Android Studio):
```bash
cd client
cp .env.app.example .env.app      # set VITE_API_URL=https://crm.yourdomain.com
npm install
npx cap add android               # first time only
npm run android:apk               # → android/app/build/outputs/apk/debug/app-debug.apk
npm run android:open              # opens Android Studio for signed builds / Play Store bundles
```
- If `VITE_API_URL` is empty, the app asks for the CRM address on the login screen.
- The server must use **HTTPS** (Caddy sets this up automatically). The API already allows the app's origin (`https://localhost`).
- App icon and splash are in `client/resources/`, and app name and ID in `client/capacitor.config.json` (`com.sprintofy.crm`).
- To publish on the Play Store later, open the project in Android Studio and build an App Bundle (.aab) with the same keystore.

---

## Deploy on a VPS (Docker, recommended)

These steps assume Ubuntu 22.04/24.04 with 1–2 GB RAM.

```bash
# 1. Install Docker
curl -fsSL https://get.docker.com | sh

# 2. Put the code on the server
sudo mkdir -p /opt/sprintofy-crm && cd /opt/sprintofy-crm   # copy the project files here

# 3. Configure
cp .env.example .env
nano .env        # DOMAIN, POSTGRES_PASSWORD (openssl rand -hex 24), JWT_SECRET (openssl rand -hex 32)

# 4. Point your domain's DNS A record at the VPS, open ports 80 and 443, then start:
docker compose up -d --build

# 5. Create the super admin (owner) account (8+ characters, letters and numbers).
#    The leading space keeps the password out of shell history. Run it again with a
#    new password to reset a forgotten super admin password.
 docker compose exec -e ADMIN_EMAIL=you@sprintofy.com -e ADMIN_PASSWORD='a-long-password' -e ADMIN_NAME='Your Name' api node scripts/create-admin.js
```

Then sign in at `https://your-domain` and set things up in this order:
1. **Company settings:** invoice details, GSTIN, bank/UPI details.
2. **Lists:** your services, lead sources and expense categories.
3. **Packages:** your service catalogue.
4. **Roles & access:** adjust the default roles or add your own.
5. **People:** add your team.
6. **Teams:** optional.
7. **Expenses → Recurring:** salaries, rent and tools, so profit and projections are real.

After that, leads and customers can start coming in.

- **Testing on the IP before DNS is ready:** set `DOMAIN=:80` and open `http://SERVER-IP`. Switch to the domain before real use, because passwords should only travel over HTTPS.
- **Firewall:** `ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable`.
- **Demo data (test installs only):** `docker compose exec api node scripts/seed-demo.js`. Every demo password is `Demo@12345`. Demo logins: manager `priya@demo.sprintofy.local`, sales `rohan@…`, operations `sneha@…`, customer `client@sharma.demo.sprintofy.local`.

### Website enquiry form → Leads
Set `LEAD_FORM_KEY` (and `LEAD_FORM_ORIGINS` for browser forms) in `.env`, then send the form like this:
```
POST https://crm.example.com/api/public/leads
Headers: Content-Type: application/json, X-Lead-Key: <LEAD_FORM_KEY>
Body: {"name":"…","phone":"…","email":"…","company":"…","service":"Digital marketing","requirement":"…","source":"Website"}
```
New leads arrive unassigned, with a follow-up date of today. The morning dashboard shows them under "unassigned leads". If the key is used from browser JavaScript, anyone can read it. Submissions are rate-limited, and posting from your website's backend (PHP/WordPress) keeps the key private.

### Updating
```bash
cd /opt/sprintofy-crm && git pull     # or upload the new files
docker compose up -d --build          # database migrations run automatically
```
Upgrading from earlier versions is automatic. `002_crm.sql` adds leads, customers, packages and billing. `003_dynamic.sql` adds editable roles (it keeps everyone's current access), lists and expenses.

### Backups
`deploy/backup.sh` saves a gzipped database dump to `backups/` and keeps 14 days of them. Schedule it with cron:
```
30 2 * * * /opt/sprintofy-crm/deploy/backup.sh >> /var/log/crm-backup.log 2>&1
```
Copy the `backups/` folder off the server regularly. To restore: `gunzip -c backups/FILE.sql.gz | docker compose exec -T db psql -U crm -d crm`

> **Note:** `POSTGRES_PASSWORD` is applied only when the database volume is first created.

---

## Deploy without Docker (PM2 + Nginx)

1. Install Node 22, PostgreSQL, Nginx and PM2 (`npm i -g pm2`).
2. Create the database: `sudo -u postgres psql -c "CREATE USER crm PASSWORD 'secret'" -c "CREATE DATABASE crm OWNER crm"`
3. Set up the API:
   ```bash
   cd server && cp .env.example .env    # set NODE_ENV=production, DATABASE_URL, JWT_SECRET
   npm install --omit=dev && npm run db:migrate
   ADMIN_EMAIL=you@sprintofy.com ADMIN_PASSWORD='a-long-password' npm run db:create-admin
   pm2 start ../deploy/ecosystem.config.cjs && pm2 save && pm2 startup
   ```
4. Build the frontend: `cd ../client && npm install && npm run build`
5. Copy `deploy/nginx.conf` into Nginx, set `server_name` and `root`, then run `sudo certbot --nginx -d crm.example.com`.

## Local development
```bash
cd server && cp .env.example .env && npm install
npm run db:migrate && npm run db:demo
ADMIN_EMAIL=admin@local.test ADMIN_PASSWORD='Admin@12345' npm run db:create-admin
npm run dev                                   # API on :4000
cd ../client && npm install && npm run dev    # UI on http://localhost:5173
```
After the first `npm install`, commit the generated `package-lock.json` files.

### Tests
`server/tests/auth.test.mjs` checks sign-in codes and sessions; run it against the same fresh setup with OTP on and `API_LOG` pointing at the API's output. `server/tests/api.test.mjs` needs the API started with `OTP_ENABLED=false`. It runs 311 checks across every role, including dynamic roles and per-person access, lists, expenses, analytics and app CORS. They cover data isolation between sales users and between customers, internal comments, double-billing protection, payment rules, rollback on failed customer creation, password rules and the forced password change, and the full quotation flow (totals, permissions, portal acceptance, conversion to invoice without double billing), and telecalling (queue scoping, call outcomes and call-backs, meeting booking with clash checks and handover, outcomes, import, distribution, reports). To run them, start from a fresh database with demo data and an admin account (`admin@sprintofy.test` / `Admin@12345`), start the API on port 4100 with `LEAD_FORM_KEY=testkey123`, then run `node tests/api.test.mjs`.

---

## Project structure
```
server/
  db/migrations/          001_init.sql … 007_otp_sessions.sql (add 008_… for future changes)
  scripts/                migrate, create-admin, seed-demo
  src/permissions.js      permission catalogue + effective access (roles live in the database)
  src/lookups.js          editable lists (services, sources, categories…)
  src/access.js           row-level rules (own leads / own customers)
  src/routes/             auth, users, roles, lookups, teams, leads, deals, customers, packages, invoices,
                          expenses, analytics, settings, performance, projects, tasks, dashboard, portal, public
client/
  capacitor.config.json   Android app settings;  resources/ app icon + splash
client/src/
  App.jsx                 staff app: role-based menu, phone tab bar, routing
  charts.jsx              SVG charts (no chart library)
  pages/Portal.jsx        customer portal
  pages/                  Dashboard (+ Analytics), Leads, Deals, Customers, Packages, Invoices, Expenses,
                          Projects, Tasks, Performance, Teams, Users, Roles, Lists, Settings, Account, Login
.github/workflows/android-apk.yml   builds the APK in the cloud
deploy/                   backup script, PM2 config, Nginx config
docker-compose.yml
```

## Billing rules
- Monthly packages are billed for a whole calendar month, including the month the package starts. Partial months aren't pro-rated, so untick a customer in the billing run if you want to skip their first month.
- Paused, cancelled and ended packages aren't billed. A package that has already been invoiced can't be deleted, only cancelled.
- Invoices are created as drafts. Customers see an invoice only after it is marked **Sent**. Only notes and the due date can change after sending.
- GST is a single rate per invoice (default 18%, set in company settings). The printed invoice shows GST as one line, not split into CGST/SGST/IGST.

## Browser and device support
- Chrome, Edge, Samsung Internet and Android WebView 80+, Firefox 78+, Safari and iOS 14.5+. Screens adapt from 360px phones to large desktops.
- Invoice and quotation print/PDF works in browsers. Inside the Android app, open them on the website to print.

## Security notes
- Passwords are hashed with scrypt and must have 8+ characters with letters and numbers. Sign-in also needs an emailed code, and sessions expire after `TOKEN_TTL_HOURS` (default 168, which is 7 days).
- People and portal customers created with a temporary password, or whose password an admin reset, must choose their own password at first sign-in.
- The web server sends a Content-Security-Policy, HSTS (on HTTPS) and other security headers. `index.html` is never cached, so updates show after a normal refresh.
- Each IP and email gets 10 failed logins per 15 minutes before login is blocked for that window.
- Roles are checked on every request. Deactivating a person, or marking a customer Inactive, cuts their access immediately.
- All SQL is parameterised, and input is validated on the server.
- The last active super admin can't be removed.
