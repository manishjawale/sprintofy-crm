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
  port: Number(env.PORT) || 4000,
  databaseUrl: env.DATABASE_URL || 'postgres://crm:crm@localhost:5432/crm',
  jwtSecret,
  tokenTtlHours: Number(env.TOKEN_TTL_HOURS) || 168,
  tz,
  clientDist: env.CLIENT_DIST || '',
};

/** Today's date (YYYY-MM-DD) in the business time zone. */
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
