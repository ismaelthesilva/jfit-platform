/* How mail leaves JFit Cloud: { send({ to, subject, text, html }) }. Resend in production; for
 * local trials and tests JFIT_MAILER=console prints it, JFIT_MAILER=file:<path> appends one JSON
 * line per message. Nothing here logs an address. */
import fs from 'node:fs';

export function resendMailer({ apiKey, from, fetchFn = globalThis.fetch }) {
  return {
    async send({ to, subject, text, html }) {
      const r = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
        signal: AbortSignal.timeout(10000)
      });
      // Resend's error body may repeat the address, so only the status is reported.
      if (!r.ok) throw new Error(`resend answered ${r.status}`);
    }
  };
}
export const consoleMailer = (log = console.log) => ({ async send({ to, text }) { log(`mail for ${to}:\n${text}`); } });
export const fileMailer = file => ({ async send(msg) { fs.appendFileSync(file, JSON.stringify(msg) + '\n'); } });

/** The mailer the environment names, or null when it names none. */
export function mailerFrom(env = process.env) {
  const kind = String(env.JFIT_MAILER || '').trim();
  if (kind === 'console') return consoleMailer();
  if (kind.startsWith('file:')) return fileMailer(kind.slice(5));
  if (env.RESEND_API_KEY && env.RESEND_FROM_EMAIL) return resendMailer({ apiKey: env.RESEND_API_KEY, from: env.RESEND_FROM_EMAIL });
  return null;
}

/** The words of the code mail. Plain, short, no links, no tracking. */
export function codeMail(code, { lang = 'en', minutes = 10 } = {}) {
  const t = String(lang).toLowerCase().startsWith('pt')
    ? { subject: `Seu código do JFit: ${code}`, hello: 'Seu código do JFit é:', valid: `O código vale por ${minutes} minutos.`, ignore: 'Se você não pediu este código, pode ignorar este e-mail.' }
    : { subject: `Your JFit code: ${code}`, hello: 'Your JFit code is:', valid: `The code is valid for ${minutes} minutes.`, ignore: 'If you did not ask for this code, you can ignore this e-mail.' };
  return {
    subject: t.subject,
    text: `${t.hello}\n\n${code}\n\n${t.valid}\n${t.ignore}\n`,
    html: `<div style="font-family:sans-serif;max-width:480px;margin:0 auto"><p>${t.hello}</p><p style="font-size:32px;letter-spacing:6px;font-weight:700;margin:16px 0">${code}</p><p style="color:#6b7280;font-size:14px">${t.valid}</p><p style="color:#6b7280;font-size:14px">${t.ignore}</p></div>`
  };
}
