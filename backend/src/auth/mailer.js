import nodemailer from 'nodemailer';

/**
 * Sends account emails (password reset). Configure SMTP in backend/.env — e.g. Gmail with an App Password:
 *   SMTP_HOST=smtp.gmail.com  SMTP_PORT=465  SMTP_USER=you@gmail.com  SMTP_PASS=<16-letter app password>
 * Without SMTP settings the email is printed in the backend window instead (handy while developing).
 */
export function createMailer(config) {
  const { host, port, user, pass, from } = config.smtp;
  const configured = Boolean(host && user && pass);
  const transport = configured
    ? nodemailer.createTransport({ host, port, secure: port === 465, auth: { user, pass } })
    : null;

  return {
    configured,
    async send({ to, subject, text, html }) {
      if (!transport) {
        console.log('\n================ EMAIL (SMTP not configured — printed here instead) ================');
        console.log(`To: ${to}\nSubject: ${subject}\n\n${text}`);
        console.log('=====================================================================================\n');
        return { printed: true };
      }
      await transport.sendMail({ from: from || user, to, subject, text, html });
      return { sent: true };
    },
  };
}
