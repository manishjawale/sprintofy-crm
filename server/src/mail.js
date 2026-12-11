// Outgoing email (sign-in codes). Configured with SMTP_* settings.
import nodemailer from 'nodemailer';
import { config } from './config.js';
import { HttpError } from './util.js';

const { smtp } = config;
const transport = smtp.host
  ? nodemailer.createTransport({
    host: smtp.host, port: smtp.port, secure: smtp.secure,
    auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  })
  : null;

// Returns the code only when it may be shown on the sign-in screen (development without SMTP).
export async function sendLoginCode(user, code, minutes) {
  if (!transport) {
    // Development only: without SMTP the code is printed here. Never do this in production.
    if (config.isProd) throw new HttpError(503, 'Email is not set up on the server. Ask your administrator.');
    console.log(`[dev] Sign-in code for ${user.email}: ${code}`);
    return config.isDev ? code : undefined;
  }
  try {
    await transport.sendMail({
      from: smtp.from,
      to: user.email,
      subject: `${code} is your Sprintofy CRM sign-in code`,
      text: `Hello ${user.name},\n\nYour sign-in code is ${code}. It works for ${minutes} minutes.\n\nIf you did not try to sign in, change your password now.\n`,
    });
  } catch (err) {
    console.error('Could not send the sign-in code:', err.message);
    throw new HttpError(502, 'Could not send the sign-in email. Try again in a minute.');
  }
}
