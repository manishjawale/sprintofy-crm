const env = process.env;

const isProd = env.NODE_ENV === 'production';
const jwtSecret = env.JWT_SECRET || (isProd ? '' : 'dev-only-secret-change-me-dev-only-secret');
if (!jwtSecret || jwtSecret.length < 32) {
  console.error('JWT_SECRET must be set to a random string of at least 32 characters.');
  process.exit(1);
}
const tz = env.APP_TZ || 'Asia/Kolkata';
if (!/^[A-Za-z_]+(\/[A-Za-z_+-]+)*$/.test(tz)) {
  console.error('APP_TZ must be an IANA time zone such as Asia/Kolkata.');
  process.exit(1);
}

export const config = {
  isProd,
  // Lets the sign-in screen show the code while SMTP is not set up. Needs NODE_ENV=development exactly.
  isDev: env.NODE_ENV === 'development',
  port: Number(env.PORT) || 4000,
  databaseUrl: env.DATABASE_URL || 'postgres://crm:crm@localhost:5432/crm',
  jwtSecret,
  // A sign-in lasts this long (7 days), then the person signs in again.
  tokenTtlHours: Number(env.TOKEN_TTL_HOURS) || 168,
  // Email a one-time code after the password. Set OTP_ENABLED=false only if email is broken.
  otpEnabled: String(env.OTP_ENABLED ?? 'true').toLowerCase() !== 'false',
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 587,
    secure: String(env.SMTP_SECURE || '').toLowerCase() === 'true' || Number(env.SMTP_PORT) === 465,
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || env.SMTP_USER || 'Sprintofy CRM <no-reply@localhost>',
  },
  tz,
  clientDist: env.CLIENT_DIST || '',
};

/** Today's date (YYYY-MM-DD) in the business time zone. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
